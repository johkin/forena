import { z } from "zod";
import type { ReadContribution, View } from "@/extensions/contract";
import { assess, average, propose } from "./groups";
import { evaluationSchema } from "./contract";

export const factsSchema = evaluationSchema.extend({
  accepted: z.array(z.guid()),
});
const filters = z.object({
  groups: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().min(2))
    .optional(),
  mode: z.enum(["level", "balanced"]).optional(),
  people: z
    .string()
    .transform((s) => (s ? s.split(",") : []))
    .pipe(z.array(z.guid()))
    .optional(),
});
const number = (value?: number | null) =>
  value == null
    ? { type: "missing" as const }
    : { type: "number" as const, number: value };
const names = [{ id: "name", title: "Spelare" }];
const format = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 });

export function evaluationView(
  data: z.infer<typeof factsSchema>,
  training: boolean,
  query: URLSearchParams,
): ReadContribution | null {
  if (!data.enabled) return null;
  const input = filters.safeParse(Object.fromEntries(query));
  if (!input.success) throw new RangeError();
  const {
    groups: count = data.defaultGroups,
    mode = "level",
    people,
  } = input.data;
  if (!training && (people || input.data.mode)) throw new RangeError();
  const selected = new Set(people ?? data.accepted);
  const roster = new Set(data.players.map((p) => p.id));
  for (const id of selected) if (!roster.has(id)) throw new RangeError();
  const players = assess(data).filter((p) => !training || selected.has(p.id));
  const { groups, rated, missing } = propose(
    players,
    count,
    mode === "balanced",
  );
  if (input.data.groups && rated >= 2 && count > rated && !training)
    throw new RangeError();
  const views: View[] = [];
  const markers = new Map<string, string[]>();
  function row(p: (typeof players)[number]) {
    return {
      id: p.id,
      cells: { name: { type: "text" as const, text: p.name } },
      markers: markers.get(p.id) ?? [],
    };
  }
  if (groups.length) {
    views.push({
      type: "groupedList",
      title: mode === "level" ? "Grupper efter förmåga" : "Jämnstarka lag",
      columns: names,
      groups: groups.map((group, i) => {
        for (const p of group) {
          if (
            mode === "level" &&
            i > 0 &&
            p.development !== null &&
            p.development >= data.threshold
          )
            markers.set(p.id, [`Kan prova grupp ${i}`]);
        }
        return {
          id: String(i + 1),
          title: `Grupp ${i + 1}`,
          summary: `${group.length} spelare · Genomsnittlig förmåga ${format.format(average(group))}`,
          rows: group.map(row),
        };
      }),
    });
  } else {
    views.push({
      type: "information",
      title: "Ingen indelning",
      message:
        rated < 2
          ? "Minst två spelare behöver fullständiga förmågebetyg. Kontrollera urvalet och mätpunkterna."
          : `Välj mellan 2 och ${rated} grupper för de bedömda spelarna.`,
    });
  }
  if (missing.length)
    views.push({
      type: "list",
      title: "Saknar bedömning",
      columns: names,
      rows: missing.map(row),
    });
  if (!training && players.length)
    views.push({
      type: "table",
      title: "Dagens spelarvärden",
      message:
        "Förmåga och utveckling är medelvärden av alla betyg inom respektive typ. Saknas ett betyg visas inget medelvärde för typen.",
      columns: [
        ...names,
        ...data.metrics.map((m) => ({
          id: m.id,
          title:
            m.name + (m.kind === "ability" ? " (förmåga)" : " (utveckling)"),
        })),
        { id: "ability", title: "Förmåga" },
        { id: "development", title: "Utveckling" },
      ],
      rows: players.map((p) => ({
        ...row(p),
        cells: {
          ...row(p).cells,
          ...Object.fromEntries(
            data.metrics.map((m, i) => [m.id, number(p.scores[i])]),
          ),
          ability: number(p.ability),
          development: number(p.development),
        },
      })),
    });
  const controls: ReadContribution["filters"] = [
    {
      type: "integer",
      id: "groups",
      title: "Antal grupper",
      minimum: 2,
      maximum: Math.max(count, rated),
      value: String(count),
    },
  ];
  if (training)
    controls.push(
      {
        type: "choice",
        id: "mode",
        title: "Indelningssätt",
        value: mode,
        options: [
          { id: "level", name: "Efter förmåga" },
          { id: "balanced", name: "Jämnstarka lag" },
        ],
      },
      {
        type: "people",
        id: "people",
        title: "Spelare",
        selected: [...selected],
        options: data.players,
      },
    );
  return {
    schemaVersion: 1,
    id: training ? "training-groups" : "evaluation-report",
    capabilityKey: "playerEvaluation",
    order: 10,
    placement: training ? "activity" : "teamReport",
    filters: controls,
    views,
    description: training
      ? "Förslaget är tillfälligt. Ledaren beslutar på plats. Uppdatera hämtar nya betyg och återställer urvalet till alla som svarat ja."
      : "Rapporten visar hela truppen. Välj Uppdatera för att hämta aktuella betyg.",
    title: training ? "Gruppförslag" : "Spelarutvärdering – dagens fördelning",
  };
}
