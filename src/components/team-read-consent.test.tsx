import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TeamReadConsent } from "./team-read-consent";

it("keeps both RSVP permissions opt-in alongside eligible overview access", () => {
  const html = renderToStaticMarkup(<TeamReadConsent requestedScopes={["teams.overview", "rsvp.summary", "rsvp.invitees", "clubs.setup.status", "clubs.setup.preview", "activities.read", "activities.manage", "attendance.read", "attendance.write"]}
    clientId="synthetic" redirectUri="https://example.invalid/callback" />);
  const inputs = html.match(/<input\b[^>]*>/g) ?? [];
  for (const scope of ["teams.overview", "rsvp.summary", "rsvp.invitees", "clubs.setup.status", "clubs.setup.preview", "activities.read", "activities.manage", "attendance.read", "attendance.write"]) {
    const input = inputs.find(tag => tag.includes('value="' + scope + '"'));
    expect(input).toBeDefined();
    expect(input?.includes("checked")).toBe(scope === "teams.overview");
  }
  expect(html).not.toContain('name="teamId"');
});
