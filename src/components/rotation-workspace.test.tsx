import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { placeData, type PlaceData } from "@/lib/activity-places";
import { rotationExample } from "./rotation-examples";
import { RotationWorkspace } from "./rotation-workspace";
import { PlacePolicyEditor } from "./activity-place-policy";
import { TeamMenu } from "./team-menu";

const render = (initial: PlaceData, activityId?: string, teamId = "home") =>
  renderToStaticMarkup(<RotationWorkspace initial={initial} teamId={teamId} activityId={activityId} />);

describe("platser mellan lag", () => {
  it("preselects a single activity without any other session or week", () => {
    const data = rotationExample("leader");
    data.activities = data.activities.slice(0, 1);
    const markup = render(data, data.activities[0].id);
    expect(markup).toContain("Passningsspel");
    expect(markup).toContain("1 tillfälle · 0 lag · 1 plats per tillfälle");
    expect(markup).toContain("Gemensam pott");
    expect(markup).toContain("Platser per lag");
    expect(markup).not.toContain("vecka");
  });

  it("shows free places, the reservation and the reason a scheduled send stopped", () => {
    const data = placeData.parse(rotationExample("leader"));
    const markup = render(data);
    expect(markup).toContain("2 lediga platser");
    expect(markup).toContain("1 ledig plats");
    expect(markup).toContain("Saga Exempel · Plats reserverad");
    expect(markup).toContain("Kallelsen skickades aldrig eftersom svarstiden gick ut.");
    expect(markup).toContain("17:00–18:30");
    expect(markup).not.toContain("Bekräfta och reservera");
    expect(markup).not.toContain("Ta bort erbjudande");
  });

  it("only lets the host start a withdrawal for their own offer, in the list or from the activity", () => {
    const data = placeData.parse(rotationExample("withdraw"));
    const { host, activity } = data.offers[2];
    for (const markup of [render(data, undefined, host.id), render(data, activity.id, host.id)]) {
      expect(markup.match(/Ta bort erbjudande/g)).toHaveLength(1);
      expect(markup).toContain("Alma Exempel · Ja");
      expect(markup).toContain("Lova Exempel · Väntar på svar");
      expect(markup).not.toContain("Ta bort och avboka");
    }
    expect(render(data, activity.id, host.id)).toContain("Redan erbjudna platser");
  });

  it("keeps the team link available to invitation managers only", () => {
    const menu = (canManagePlaces: boolean) => renderToStaticMarkup(<TeamMenu teamName="Exempel"
      teamSlug="f2016" organizationSlug="exempel" canManageRoster={false} leaderView navigationOnly
      canManagePlaces={canManagePlaces} />);
    expect(menu(true)).toContain("/o/exempel/t/f2016/rotation");
    expect(menu(false)).not.toContain("Platser mellan lag");
  });

  it("shows empty states without presenting old rotation controls", () => {
    const markup = render(rotationExample("empty"));
    expect(markup).toContain("Inga inkommande erbjudanden");
    expect(markup).not.toContain("Skicka erbjudande");
  });

  it("displays the shared custom policy for the selected activity type", () => {
    const data = rotationExample("leader");
    data.policies.push({ typeId: data.types[0].id, mode: "custom", months: 3, text: "Prioritera deltagande" });
    const markup = renderToStaticMarkup(<PlacePolicyEditor data={data} save={async () => false}
      feedback={async () => { throw new Error("No model call on the server"); }} />);
    expect(markup).toContain("Prioritera deltagande");
    expect(markup).toMatch(/selected="" value="3"|value="3" selected=""/);
  });
});
