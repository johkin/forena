type Consent = { teamId: string; clientId: string; redirectUri: string; action: string };
export function getRuntime(): { consentDetails(uid: string, account: string): Promise<Consent | null> };
