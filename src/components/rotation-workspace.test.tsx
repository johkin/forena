import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { rotationExample } from "./rotation-examples";
import { RotationWorkspace } from "./rotation-workspace";
import type { RotationData } from "@/lib/rotation";

const render = (initial: RotationData) =>
  renderToStaticMarkup(<RotationWorkspace initial={initial} teamId="home" />);

describe("rotationsträning", () => {
  it("uses the saved period members and distinguishes a draft from publication", () => {
    const data = rotationExample("leader");
    data.groups = [];
    data.players = [];
    const markup = render(data);
    expect(markup).toContain("Periodens deltagare (3)");
    expect(markup).toContain("Maja Exempel");
    expect(markup).toContain("1 ledig plats");
    expect(markup).toContain("Granska schema");
    expect(markup).not.toContain("Publicera hela schemat");
  });

  it("separates invitation, answer and actual attendance per training", () => {
    const markup = render(rotationExample("leader"));
    expect(markup).toContain("1 av 2 träningar");
    expect(markup).toContain("Frånvarande");
    expect(markup).toContain("Erbjud nytt tillfälle");
    expect(markup).toContain("Kallad · Kan ej");
    expect(markup).toContain("Ingen kallelse");
    expect(markup.match(/Närvaro ej registrerad/g)).toHaveLength(2);
    expect(markup).not.toContain("0 av 2 träningar");
  });

  it("renders family details in club time without manager controls or other players", () => {
    const markup = render(rotationExample("family"));
    expect(markup).toContain("Elsa Exempel");
    expect(markup).toContain("F2015");
    expect(markup).toContain("18:00–19:00");
    expect(markup).toContain("Idrottsplatsen · Plan 1");
    expect(markup).toContain("Föreslå veckobyte");
    expect(markup).not.toContain("Tilda");
    expect(markup).not.toContain("Periodens deltagare");
    expect(markup).not.toContain("Erbjud platser");
  });

  it("shows both conflicts before the incoming family's enabled confirmation", () => {
    const markup = render(rotationExample("incoming"));
    expect(markup).toContain("Tidskrock");
    expect(markup).toContain("Teknikträning");
    expect(markup.indexOf("Hemmamatch")).toBeGreaterThan(0);
    expect(markup.indexOf("Acceptera veckobyte")).toBeGreaterThan(markup.indexOf("Hemmamatch"));
    expect(markup).not.toContain("disabled");
  });

  it("keeps a started week visible without swap or withdrawal actions", () => {
    const data = rotationExample("incoming");
    data.family[0].started = true;
    const markup = render(data);
    expect(markup).toContain("Teknikträning");
    expect(markup).not.toContain("Acceptera veckobyte");
    expect(markup).not.toContain("Lämna återbud");
  });
});
