import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TeamReadConsent } from "./team-read-consent";

it("keeps both RSVP permissions opt-in alongside eligible overview access", () => {
  const html = renderToStaticMarkup(<TeamReadConsent requestedScopes={["user.read", "rsvp.summary", "rsvp.invitees", "clubs.setup.status", "clubs.setup.preview", "user.write", "attendance.read", "attendance.write"]}
    clientId="synthetic" redirectUri="https://example.invalid/callback" />);
  const inputs = html.match(/<input\b[^>]*>/g) ?? [];
  for (const scope of ["user.read", "rsvp.summary", "rsvp.invitees", "clubs.setup.status", "clubs.setup.preview", "user.write", "attendance.read", "attendance.write"]) {
    const input = inputs.find(tag => tag.includes('value="' + scope + '"'));
    expect(input).toBeDefined();
    expect(input?.includes("checked")).toBe(scope === "user.read");
  }
  expect(html).not.toContain('name="teamId"');
});
