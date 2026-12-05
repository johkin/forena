import type { SupabaseClient } from '@supabase/supabase-js';

export function grantableScopes(client: SupabaseClient, userId: string, requested: string[]): Promise<string[]>;
