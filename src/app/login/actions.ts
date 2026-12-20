"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSiteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

export async function requestMagicLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const next = getSafeNext(formData, "/passkey/setup");

  if (!email || !email.includes("@")) {
    redirect(`/login?error=Ange+en+giltig+e-postadress&next=${encodeURIComponent(next)}`);
  }

  const requestHeaders = await headers();
  const origin = getSiteUrl(requestHeaders.get("origin") ?? undefined);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      shouldCreateUser: true,
    },
  });

  if (error) {
    console.error("[auth] magic link request failed", { message: error.message });
    redirect(`/login?error=Inloggningslänken+kunde+inte+skickas&next=${encodeURIComponent(next)}`);
  }

  redirect(`/login?sent=1&next=${encodeURIComponent(next)}`);
}

function getSafeNext(formData: FormData, fallback = "/") {
  const requestedNext = String(formData.get("next") ?? "");
  return requestedNext.startsWith("/") && !requestedNext.startsWith("//") && !requestedNext.startsWith("/\\") ? requestedNext : fallback;
}

async function claimPersonAccount(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { error } = await supabase.rpc("claim_person_account");
  if (error) console.error("[auth] player account claim failed", { message: error.message });
}

export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = getSafeNext(formData);
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    console.error("[auth] password sign-in failed", { message: error.message });
    redirect(`/login?mode=password&next=${encodeURIComponent(next)}&error=${encodeURIComponent("Fel e-postadress eller lösenord")}`);
  }

  await claimPersonAccount(supabase);
  redirect(next);
}

export async function signUpWithPassword(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = getSafeNext(formData);
  if (!email.includes("@") || password.length < 8) {
    redirect(`/login?mode=create&next=${encodeURIComponent(next)}&error=${encodeURIComponent("Ange en giltig e-postadress och minst åtta tecken i lösenordet")}`);
  }

  const requestHeaders = await headers();
  const origin = getSiteUrl(requestHeaders.get("origin") ?? undefined);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });

  if (error) {
    console.error("[auth] password sign-up failed", { message: error.message });
    redirect(`/login?mode=create&next=${encodeURIComponent(next)}&error=${encodeURIComponent("Kontot kunde inte skapas")}`);
  }

  if (data.session) {
    await claimPersonAccount(supabase);
    redirect(next);
  }

  redirect(`/login?mode=create&sent=signup&next=${encodeURIComponent(next)}`);
}
