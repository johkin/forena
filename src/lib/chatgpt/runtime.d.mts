import type { SupabaseClient } from '@supabase/supabase-js';
type Consent = { requestedScopes: string[]; clientId: string; redirectUri: string; action: string };
export const oauthUnavailable: string;
export function getRuntime(): null | { origin: string;
  reviews: { review(web: SupabaseClient, token: string, approve?: boolean): Promise<
    { saved: false; title: string; lines: string[] } | { saved: false; blocked: string } |
    { saved: true; message: string; activities: { id: string; title: string }[] }> };
  consentDetails(uid: string, account: string): Promise<Consent | null> };
