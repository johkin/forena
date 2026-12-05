type Consent = { requestedScopes: string[]; listing: boolean; choosePermissions: boolean; clientId: string; redirectUri: string; action: string };
export const oauthUnavailable: string;
export function getRuntime(): null | { origin: string; consentDetails(uid: string, account: string): Promise<Consent | null> };
