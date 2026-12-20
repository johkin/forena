// A schedule link contains only the two slugs. In particular it cannot carry
// a person identifier, an acceptance token, a query or a redirect target.
export function isRotationSchedulePath(path: string) {
  return /^\/o\/[a-z0-9]+(?:-[a-z0-9]+)*\/t\/[a-z0-9]+(?:-[a-z0-9]+)*\/rotation$/.test(path);
}

export function notificationLink(path: string, siteUrl: string) {
  if (path !== "/" && !/^\/activities\/[a-f0-9-]{36}$/i.test(path) && !isRotationSchedulePath(path)) return null;
  if (!URL.canParse(siteUrl)) return null;
  const origin = new URL(siteUrl);
  if (origin.protocol !== "https:" || origin.username || origin.password) return null;
  return new URL(path, origin.origin).href;
}
