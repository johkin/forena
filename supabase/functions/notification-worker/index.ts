import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { sendTelegramNotification, TelegramError, type TelegramInvitation } from "../_shared/telegram.ts";
import { isRotationSchedulePath, notificationLink } from "../_shared/notification-link.ts";

type OutgoingMessage = { subject: string; text: string; url: string; tag: string };
type OutboxPayload = { activityId?: string; personIds?: string[] };

type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type ChannelResult = {
  status: "sent" | "failed" | "skipped";
  providerMessageId: string | null;
  lastError: string | null;
};

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRole) throw new Error("supabase_admin_configuration_missing");
  return createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function sendEmail(to: string, content: OutgoingMessage) {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim();
  if (!apiKey || !from) throw new Error("email_transport_not_configured");

  const link = isRotationSchedulePath(content.url) && notificationLink(content.url, Deno.env.get("SITE_URL")?.trim() ?? "");
  const text = link ? `${content.text}\n\n${link}` : content.text;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: content.subject, text }),
  });
  const body = await response.json().catch(() => null) as { id?: string; message?: string } | null;
  if (!response.ok) throw new Error(body?.message || `resend_${response.status}`);
  return body?.id ?? null;
}

function configureWebPush() {
  const subject = Deno.env.get("VAPID_SUBJECT")?.trim() || "https://forena-johkin.vercel.app";
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim();
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim();
  if (!publicKey || !privateKey) {
    throw new Error(`Supabase saknar ${[!publicKey && "VAPID_PUBLIC_KEY", !privateKey && "VAPID_PRIVATE_KEY"].filter(Boolean).join(" och ")}`);
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

function deliveryError(error: unknown) {
  const candidate = error as { statusCode?: number; message?: string };
  return {
    statusCode: candidate?.statusCode,
    message: (candidate?.message || "unknown_delivery_error").slice(0, 500),
  };
}

async function sendPushNotifications(
  supabase: ReturnType<typeof adminClient>,
  subscriptions: PushSubscriptionRow[],
  content: OutgoingMessage,
  outboxId: string,
): Promise<ChannelResult> {
  if (!subscriptions.length) {
    return { status: "skipped", providerMessageId: null, lastError: "no_active_push_subscription" };
  }

  try {
    configureWebPush();
  } catch (error) {
    console.error("notification_worker.push_configuration_failed", { outboxId, reason: deliveryError(error).message });
    return { status: "failed", providerMessageId: null, lastError: deliveryError(error).message };
  }

  const message = JSON.stringify({
    title: content.subject,
    body: content.text,
    url: content.url,
    tag: content.tag,
  });
  let delivered = 0;
  const errors: string[] = [];

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, message, { TTL: 60 * 60, urgency: "high" });
      delivered += 1;
      await supabase.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", subscription.id);
    } catch (error) {
      const failure = deliveryError(error);
      console.warn("notification_worker.push_delivery_failed", { outboxId, subscriptionId: subscription.id, statusCode: failure.statusCode ?? null });
      errors.push(failure.message);
      if (failure.statusCode === 404 || failure.statusCode === 410) {
        await supabase.from("push_subscriptions").update({ disabled_at: new Date().toISOString() }).eq("id", subscription.id);
      }
    }
  }));

  if (delivered > 0) {
    return {
      status: "sent",
      providerMessageId: null,
      lastError: errors.length ? `${delivered}/${subscriptions.length} enheter nåddes` : null,
    };
  }
  return { status: "failed", providerMessageId: null, lastError: errors[0] ?? "push_delivery_failed" };
}

Deno.serve(async (request: Request) => {
  const runId = crypto.randomUUID();
  const supabase = adminClient();
  const token = request.headers.get("x-forena-cron-token") ?? "";
  const { data: authorized, error: authError } = await supabase.rpc("authorize_notification_worker", { provided_token: token });
  if (authError || authorized !== true) {
    console.warn("notification_worker.unauthorized", { runId, rpcError: authError?.code ?? null });
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: rows, error: claimError } = await supabase.rpc("claim_notification_outbox", { batch_size: 25 });
  if (claimError) {
    console.error("notification_claim_failed", { runId, code: claimError.code, message: claimError.message });
    return Response.json({ error: "Kunde inte hämta notifieringar." }, { status: 500 });
  }
  console.info("notification_worker.batch", { runId, claimed: rows?.length ?? 0 });

  let sent = 0;
  let failed = 0;
  const sentGroups = new Map<string, { organizationId: string; activityId: string; type: string; channel: "push" | "email" | "telegram"; count: number }>();

  const telegramSentAt = new Map<string, number>();
  deliveries: for (const row of rows ?? []) {
    const payload = (row.payload ?? {}) as OutboxPayload;
    const grouped = (payload.personIds?.length ?? 0) > 1;
    const updateClaim = (values: Record<string, unknown>) => {
      const query = supabase.from("notification_outbox").update(values).eq("id", row.id).eq("status", "processing");
      return grouped ? query.eq("payload->personIds", JSON.stringify(payload.personIds)) : query;
    };
    // Re-read the live activity and recipient deadlines after provider lookups,
    // Telegram rate limiting and channel failures, including on every retry.
    const canDeliver = async () => {
      // A withdrawal can cancel a replacement prompt or requeue a shorter
      // sibling list while we hold a snapshot of the original recipients.
      if (grouped || row.type === "rotation_update") {
        const { data: current, error } = await supabase.from("notification_outbox")
          .select("payload").eq("id", row.id).eq("status", "processing").maybeSingle();
        if (error) {
          failed += 1;
          await updateClaim({ status: "failed", last_error: "notification_claim_lookup_failed",
            scheduled_at: new Date(Date.now() + 300_000).toISOString() });
          return false;
        }
        if (!current || (grouped && JSON.stringify(current.payload.personIds) !== JSON.stringify(payload.personIds))) return false;
      }
      if (row.type !== "activity_invitation" && row.type !== "invitation_reminder") return true;
      const { data: deadline, error } = await supabase.rpc("notification_invitation_deadline", { target_outbox_id: row.id });
      if (!error && deadline && Date.parse(deadline) > Date.now()) return true;
      const outcome = error
        ? { status: "failed", last_error: "invitation_deadline_lookup_failed", scheduled_at: new Date(Date.now() + 300_000).toISOString() }
        : { status: "cancelled", last_error: "invitation_deadline_closed" };
      const { error: updateError } = await updateClaim(outcome);
      if (error || updateError) {
        failed += 1;
        console.error("notification_worker.deadline_failed", { runId, outboxId: row.id, code: error?.code ?? updateError?.code });
      }
      return false;
    };
    const attemptedAt = new Date().toISOString();
    let telegramResult: ChannelResult = { status: "skipped", providerMessageId: null, lastError: "telegram_inactive" };
    if (Deno.env.get("TELEGRAM_ENABLED") === "true") {
      const { data: prior, error: priorError } = await supabase.from("notification_deliveries")
        .select("status, provider_message_id").eq("outbox_id", row.id).eq("channel", "telegram").maybeSingle();
      if (priorError) {
        telegramResult = { status: "failed", providerMessageId: null, lastError: "telegram_delivery_lookup_failed" };
      } else if (prior?.status === "sent") {
        telegramResult = { status: "sent", providerMessageId: prior.provider_message_id, lastError: null };
      } else {
        const { data: recipient, error: recipientError } = await supabase.rpc("telegram_recipient", { target_user_id: row.user_id });
        if (recipientError) telegramResult = { status: "failed", providerMessageId: null, lastError: "telegram_recipient_lookup_failed" };
        else if (recipient) {
          try {
            const config = { token: Deno.env.get("TELEGRAM_BOT_TOKEN")?.trim() ?? "", siteUrl: Deno.env.get("SITE_URL")?.trim() ?? "" };
            const { data: frozen, error: lookupError } = await supabase.rpc("telegram_invitation_messages", { target_outbox_id: row.id });
            if (lookupError) throw new Error("telegram_message_lookup_failed");
            const invitations = (frozen ?? []) as TelegramInvitation[];
            let providerMessageId: string | null = null;
            for (const invitation of invitations.length ? invitations : [undefined]) {
              providerMessageId = invitation?.providerMessageId ?? null;
              if (providerMessageId) continue;
              // Keep a private chat below one message/second within this batch.
              const gap = 1100 - (Date.now() - (telegramSentAt.get(recipient) ?? 0));
              if (gap > 0) await new Promise(resolve => setTimeout(resolve, gap));
              if (!await canDeliver()) continue deliveries;
              telegramSentAt.set(recipient, Date.now());
              const content = row.message as OutgoingMessage;
              providerMessageId = await sendTelegramNotification(recipient, invitation?.message.url ?? content.url, config, fetch, invitation, content.text);
              if (invitation) {
                const { error } = await supabase.rpc("record_telegram_invitation", { target_message_id: invitation.id, provider_id: providerMessageId });
                if (error) throw new Error("telegram_message_record_failed");
              }
            }
            telegramResult = { status: "sent", providerMessageId, lastError: null };
          } catch (error) {
            telegramResult = { status: "failed", providerMessageId: null, lastError: "telegram_send_failed" };
            if (error instanceof TelegramError && (error.code === 429 || error.code === 403)) {
              const { error: failureError } = await supabase.rpc("telegram_delivery_failure", { target_chat: recipient,
                retry_seconds: error.code === 429 ? error.retryAfter : 0, blocked: error.code === 403 });
              if (failureError) console.error("notification_worker.telegram_failure_record_failed", { code: failureError.code });
            }
          }
        }
      }
      const { error: recordError } = await supabase.from("notification_deliveries").upsert({
        organization_id: row.organization_id, outbox_id: row.id, user_id: row.user_id,
        channel: "telegram", status: telegramResult.status, provider: "telegram",
        provider_message_id: telegramResult.providerMessageId, attempts: telegramResult.status === "skipped" ? 0 : row.attempts,
        last_error: telegramResult.lastError, attempted_at: attemptedAt, sent_at: telegramResult.status === "sent" ? attemptedAt : null,
      }, { onConflict: "outbox_id,channel" });
      if (recordError) console.error("notification_worker.telegram_record_failed", { code: recordError.code });
    }
    const { data: subscriptionRows, error: subscriptionError } = (telegramResult.status === "sent")
      ? { data: [], error: null }
      : await supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", row.user_id)
      .is("disabled_at", null);
    if (subscriptionError) console.error("notification_worker.subscription_lookup_failed", { runId, outboxId: row.id, code: subscriptionError.code, message: subscriptionError.message });
    if (telegramResult.status !== "sent" && !await canDeliver()) continue;
    const pushResult: ChannelResult = (telegramResult.status === "sent")
      ? { status: "skipped", providerMessageId: null, lastError: "telegram_sent" }
      : subscriptionError
      ? { status: "failed", providerMessageId: null, lastError: "push_subscription_lookup_failed" }
      : await sendPushNotifications(supabase, (subscriptionRows ?? []) as PushSubscriptionRow[], row.message as OutgoingMessage, row.id);
    console.info("notification_worker.push_result", {
      runId, outboxId: row.id, activityId: payload.activityId ?? null, type: row.type,
      activeSubscriptions: subscriptionRows?.length ?? 0, status: pushResult.status,
      reason: pushResult.status === "skipped" ? pushResult.lastError : null,
    });

    await supabase.from("notification_deliveries").upsert({
      organization_id: row.organization_id,
      outbox_id: row.id,
      user_id: row.user_id,
      channel: "push",
      status: pushResult.status,
      provider: "web-push",
      provider_message_id: pushResult.providerMessageId,
      attempts: row.attempts,
      last_error: pushResult.lastError,
      attempted_at: attemptedAt,
      sent_at: pushResult.status === "sent" ? new Date().toISOString() : null,
    }, { onConflict: "outbox_id,channel" });

    let emailResult: ChannelResult = { status: "skipped", providerMessageId: null, lastError: null };
    if (telegramResult.status !== "sent" && pushResult.status !== "sent") {
      try {
        const { data: authUser, error: userError } = await supabase.auth.admin.getUserById(row.user_id);
        if (userError || !authUser.user?.email) throw new Error("recipient_email_missing");
        if (!await canDeliver()) continue;
        emailResult = { status: "sent", providerMessageId: await sendEmail(authUser.user.email, row.message as OutgoingMessage), lastError: null };
      } catch (error) {
        emailResult = { status: "failed", providerMessageId: null, lastError: deliveryError(error).message };
      }
    }
    console.info("notification_worker.delivery_result", {
      runId, outboxId: row.id, activityId: payload.activityId ?? null, type: row.type,
      pushStatus: pushResult.status, emailStatus: emailResult.status,
      emailFailure: emailResult.status === "failed" ? emailResult.lastError : null,
    });

    await supabase.from("notification_deliveries").upsert({
      organization_id: row.organization_id,
      outbox_id: row.id,
      user_id: row.user_id,
      channel: "email",
      status: emailResult.status,
      provider: "resend",
      provider_message_id: emailResult.providerMessageId,
      attempts: emailResult.status === "skipped" ? 0 : row.attempts,
      last_error: emailResult.lastError,
      attempted_at: emailResult.status === "skipped" ? null : attemptedAt,
      sent_at: emailResult.status === "sent" ? new Date().toISOString() : null,
    }, { onConflict: "outbox_id,channel" });

    const deliveredChannel = telegramResult.status === "sent" ? "telegram" : pushResult.status === "sent" ? "push" : emailResult.status === "sent" ? "email" : null;
    if (deliveredChannel) {
      sent += 1;
      await updateClaim({ status: "sent", sent_at: new Date().toISOString(), last_error: null });
      if (payload.activityId && (row.type === "activity_invitation" || row.type === "invitation_reminder")) {
        const key = `${payload.activityId}:${row.type}:${deliveredChannel}`;
        const current = sentGroups.get(key);
        sentGroups.set(key, {
          organizationId: row.organization_id,
          activityId: payload.activityId,
          type: row.type,
          channel: deliveredChannel,
          count: (current?.count ?? 0) + 1,
        });
      }
    } else {
      failed += 1;
      const lastError = emailResult.lastError ?? pushResult.lastError ?? "all_delivery_channels_failed";
      const retryMinutes = Math.min(60, Math.pow(2, Math.max(0, row.attempts - 1)) * 5);
      const exhausted = row.attempts >= 5;
      const { error: updateError } = await updateClaim({
        status: "failed",
        scheduled_at: exhausted ? row.scheduled_at : new Date(Date.now() + retryMinutes * 60_000).toISOString(),
        last_error: lastError,
      });
      if (updateError) {
        console.error("notification_worker.outbox_update_failed", { runId, outboxId: row.id, code: updateError.code, message: updateError.message });
      } else if (exhausted && payload.activityId) {
        const { error: eventError } = await supabase.from("activity_events").insert({
          organization_id: row.organization_id,
          activity_id: payload.activityId,
          event_type: "invitation_delivery_failed",
          recipient_count: 1,
          metadata: { outboxId: row.id, type: row.type, attempts: row.attempts, reason: lastError },
        });
        if (eventError) console.error("notification_worker.failure_event_failed", { runId, outboxId: row.id, code: eventError.code, message: eventError.message });
      }
    }
  }

  for (const group of sentGroups.values()) {
    await supabase.from("activity_events").insert({
      organization_id: group.organizationId,
      activity_id: group.activityId,
      event_type: group.type === "invitation_reminder" ? "reminder_sent" : "invitation_sent",
      channel: group.channel,
      recipient_count: group.count,
      metadata: { provider: group.channel === "telegram" ? "telegram" : group.channel === "push" ? "web-push" : "resend" },
    });
  }

  console.info("notification_worker.complete", { runId, claimed: rows?.length ?? 0, sent, failed });
  return Response.json({ claimed: rows?.length ?? 0, sent, failed, runId });
});

