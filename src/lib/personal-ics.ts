import { z } from "zod";

const timestamp = z.iso.datetime({ offset: true });
const calendarRow = z.object({
  activity_id: z.guid(),
  title: z.string(),
  location: z.string(),
  starts_at: timestamp,
  ends_at: timestamp,
  modified_at: timestamp,
  status: z.enum(["published", "cancelled"]),
}).and(z.union([
  z.object({ invitation_id: z.null(), response: z.null() }),
  z.object({ invitation_id: z.guid(), response: z.enum(["pending", "accepted", "declined"]) }),
]));

type CalendarRow = z.infer<typeof calendarRow>;

function utc(timestamp: string) {
  return new Date(timestamp).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeText(value: string) {
  return value.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n").replace(/\p{Cc}/gu, "");
}

// RFC 5545 §3.1 counts UTF-8 octets, including the continuation space.
function fold(line: string) {
  let result = "";
  let width = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (width + bytes > 75) {
      result += "\r\n ";
      width = 1;
    }
    result += character;
    width += bytes;
  }
  return result;
}

function event(rows: CalendarRow[]) {
  const activity = rows[0];
  const invited = rows.filter(row => row.response !== null);
  const attendees = invited.flatMap(row => {
    if (row.response === "declined") return [];
    const participation = row.response === "accepted" ? "ACCEPTED" : "NEEDS-ACTION";
    // A non-mail address identifies this invitation without exposing the person's contact details.
    return [`ATTENDEE;PARTSTAT=${participation}:urn:uuid:${row.invitation_id}`];
  });
  // An uninvited relative in the same team must not resurrect a declined event.
  if (invited.length && !attendees.length) return [];
  const status = activity.status === "cancelled" ? "CANCELLED" : attendees.length ? "CONFIRMED" : "TENTATIVE";
  // A decline may remove just one attendee from a shared event.
  const modified = rows.reduce((latest, row) => Date.parse(row.modified_at) > Date.parse(latest) ? row.modified_at : latest, activity.modified_at);
  return [
    "BEGIN:VEVENT",
    `UID:${activity.activity_id}`,
    `DTSTAMP:${utc(modified)}`,
    `DTSTART:${utc(activity.starts_at)}`,
    `DTEND:${utc(activity.ends_at)}`,
    `SUMMARY:${escapeText(activity.title)}`,
    `LOCATION:${escapeText(activity.location)}`,
    `STATUS:${status}`,
    ...attendees,
    "END:VEVENT",
  ];
}

export function personalIcs(data: unknown) {
  const activities = new Map<string, CalendarRow[]>();
  for (const row of z.array(calendarRow).parse(data)) {
    const group = activities.get(row.activity_id);
    if (group) group.push(row);
    else activities.set(row.activity_id, [row]);
  }
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Förena//Personlig kalender//SV",
    ...Array.from(activities.values()).flatMap(event),
    "END:VCALENDAR",
    "",
  ].map(fold).join("\r\n");
}
