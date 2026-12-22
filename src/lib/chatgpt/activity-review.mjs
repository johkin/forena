import { createHash, createHmac, randomUUID } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { grantedScopes } from './grant-scopes.mjs';
import { prepareActivityPlan } from './activity-operations.mjs';
import { placeChange, preparePlacePlan, PlaceReviewError } from './activity-place-operations.mjs';

const digest = (plan) => createHash('sha256').update(JSON.stringify(plan)).digest('hex');
const titles = { create: 'Skapa', update: 'Ändra', delete: 'Ta bort eller ställ in' };

function describePlan(plan) {
  if (plan.action === 'places') return plan.preview;
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: plan.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'shortOffset',
  });
  const local = (value) => format.format(new Date(value));
  const fields = plan.fields ?? plan.before;
  const lines = [
    [plan.clubName, plan.teamName, plan.timeZone].join(' · '),
    `Lag ${plan.teamId}`,
    `Titel: ${fields.title}`,
    `Aktivitetstyp: ${plan.typeName ?? fields.activityTypeId}`,
    `Plats: ${fields.location || 'Ingen plats angiven'}`,
    `Beskrivning: ${fields.description || 'Ingen beskrivning'}`,
  ];
  if (plan.before && plan.action === 'update') {
    lines.push(
      `Tidigare titel: ${plan.before.title}`,
      `Tidigare plats: ${plan.before.location}`,
      `Tidigare beskrivning: ${plan.before.description}`,
      `Tidigare aktivitetstyp: ${plan.before.activityTypeId}`,
      `Tidigare tid: ${local(plan.before.startsAt)} – ${local(plan.before.endsAt)}`,
      ...(plan.before.responseDueAt ? [`Tidigare sista svarstid: ${local(plan.before.responseDueAt)}`] : []),
    );
  }
  lines.push(
    `${plan.count} tillfällen. ${
      plan.extent === 'following'
        ? `Detta och följande i serien. Överhoppade: ${plan.skipped}.`
        : plan.recurrence
          ? 'Ny veckoserie.'
          : 'Enskilt tillfälle.'
    }`,
  );
  for (const item of plan.occurrences) {
    const effect = plan.effects?.find((e) => e.id === item.id);
    const verb =
      plan.action === 'delete'
        ? effect.canDelete
          ? 'Ta bort'
          : 'Ställ in och bevara kallelser'
        : titles[plan.action];
    lines.push(
      `${verb} · ${local(item.startsAt)} – ${local(item.endsAt)}${item.gatheringAt ? ' · Samling ' + local(item.gatheringAt) : ''}${item.responseDueAt ? ' · Svara senast ' + local(item.responseDueAt) : ''}${item.id ? ' · ' + item.id : ''}`,
    );
  }
  if (plan.recurrence)
    lines.push(
      `Veckoserie ${plan.recurrence.startsOn} – ${plan.recurrence.endsOn}, veckodagar (mån=1): ${plan.recurrence.rule.weekdays.join(', ')}.`,
    );
  if (plan.action === 'create') lines.push('Förena skapar tillfällena utan kallelser.');
  return { title: titles[plan.action] + ' aktivitet', lines };
}

function savedReview(operation, result) {
  const place = placeChange(operation);
  if (place) {
    const messages = {
      policy: 'Lagets urvalspolicy är sparad.',
      offer: 'Erbjudandet är publicerat.',
      withdraw: 'Erbjudandet har dragits tillbaka. Aktiviteten finns kvar.',
      confirm: 'Platserna är reserverade. Kallelserna följer de godkända tiderna.',
    };
    return { saved: true, message: messages[place.op], activities: [] };
  }
  if (operation === 'create_activity') {
    const activities = result.activities.map((row) => ({ id: row.id, title: row.title ?? 'Aktivitet' }));
    return { saved: true, message: `${activities.length} tillfällen skapades.`, activities };
  }
  if (operation === 'delete_activity') {
    const message =
      typeof result === 'string'
        ? result === 'deleted'
          ? 'Aktiviteten togs bort.'
          : 'Aktiviteten ställdes in.'
        : `${result.deleted} tillfällen togs bort och ${result.cancelled} ställdes in.`;
    return { saved: true, message, activities: [] };
  }
  return { saved: true, message: `${result.count ?? 1} tillfällen ändrades.`, activities: [] };
}

export function createActivityReviews({ secret, origin, namespace, bindings, userClient, authorize }) {
  const key = createHmac('sha256', secret).update('forena-activity-review-v1').digest();
  const resource = origin + '/api/mcp';
  const audience = origin + '/activities/review';
  async function stage(binding, name, args, plan) {
    const token = await new EncryptJWT({
      grantId: binding.grantId,
      clientId: binding.clientId,
      operation: name,
      args,
      digest: digest(plan),
    })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'forena-activity-review' })
      .setSubject(binding.userId)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('30m')
      .setJti(randomUUID())
      .encrypt(key);
    if (token.length > 7000) throw new Error('Förslaget är för långt.');
    return {
      preview: describePlan(plan),
      occurrences: plan.occurrences,
      count: plan.count,
      timeZone: plan.timeZone,
      teamId: plan.teamId,
      reviewUrl: audience + '?proposal=' + token,
      status: 'awaiting_approval',
    };
  }
  async function review(web, token, approve = false) {
    if (typeof token !== 'string' || token.length > 7000) throw new Error('Ogiltigt förslag.');
    const { payload } = await jwtDecrypt(token, key, {
      audience,
      typ: 'forena-activity-review',
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
      maxTokenAge: '30m',
    });
    const browser = await web.auth.getUser();
    const binding = await bindings.find(payload.grantId);
    const change = placeChange(payload.operation);
    const granted = grantedScopes(binding, resource, binding?.scope);
    if (
      browser.error ||
      !browser.data.user ||
      browser.data.user.id !== payload.sub ||
      binding?.userId !== payload.sub ||
      binding?.clientId !== payload.clientId ||
      binding?.grantId !== payload.grantId ||
      !granted.includes('user.write') ||
      change?.additional?.some(scope => !granted.includes(scope))
    )
      throw new Error('Åtkomst saknas.');
    const client = userClient(binding.accessToken);
    const session = await client.auth.getUser(binding.accessToken);
    if (session.error || session.data.user?.id !== binding.userId) throw new Error('Sessionen har upphört.');
    for (const permission of ['team.view', change ? 'invitation.manage' : 'activity.manage']) {
      const { data } = await web
        .rpc('has_team_permission', { target_team_id: payload.args.teamId, target_permission: permission })
        .throwOnError();
      if (data !== true) throw new Error('Åtkomst saknas.');
    }
    const id = { namespace, review_id: payload.jti };
    const receipt = await web.rpc('activity_review_receipt', id).throwOnError();
    if (receipt.data !== null) return savedReview(payload.operation, receipt.data);
    let plan;
    try {
      plan = change ? await preparePlacePlan(web, change, payload.args)
        : await prepareActivityPlan(web, payload.operation, payload.args);
    } catch (error) {
      if (error instanceof PlaceReviewError) return { saved: false, blocked: error.message };
      throw error;
    }
    if (digest(plan) !== payload.digest) {
      if (change) return { saved: false, blocked: 'Underlaget har ändrats. Granska ett nytt förslag med aktuella tider och platser.' };
      throw new Error('Förslaget har ändrats.');
    }
    if (!approve) return { saved: false, ...describePlan(plan) };
    await authorize({
      ...id,
      details: {
        userId: binding.userId,
        clientId: binding.clientId,
        grantId: binding.grantId,
        resource,
        plan: change ? { action: plan.action, teamId: plan.teamId, command: plan.command, occurrences: plan.occurrences } : plan,
      },
      expires: new Date(payload.exp * 1000).toISOString(),
    });
    try {
      const result = await web.rpc(change ? 'apply_activity_place_review' : 'apply_activity_review', id).throwOnError();
      return savedReview(payload.operation, result.data);
    } catch (error) {
      if (change && error.code === 'P0001' && error.message?.length < 180) return { saved: false, blocked: error.message };
      if (change && ['23505', '40001'].includes(error.code))
        return { saved: false, blocked: 'Aktiviteten, platserna eller svarstiden har ändrats. Granska ett nytt förslag.' };
      throw error;
    }
  }
  return { stage, review };
}
