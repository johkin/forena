import { expect, it } from "vitest";
import { personalIcs } from "./personal-ics";

const planned = {
  activity_id: "c0000000-0000-4000-8000-000000000001",
  title: "Träning",
  starts_at: "2026-03-29T01:30:00+01:00",
  ends_at: "2026-03-29T03:30:00+02:00",
  modified_at: "2026-03-25T13:15:40.123456+00:00",
  location: "Hall A",
  status: "published",
  invitation_id: null,
  response: null,
};
const sent = { ...planned, invitation_id: "c0000000-0000-4000-8000-000000000002", response: "pending" };
const accepted = { ...sent, response: "accepted" };
const declined = { ...sent, response: "declined" };
const unfold = (value: string) => value.replaceAll("\r\n ", "");

it("keeps a stable event across invitation and response changes", () => {
  const before = personalIcs([planned]);
  expect(before).toContain("STATUS:TENTATIVE\r\n");
  expect(before).not.toContain("ATTENDEE");
  expect(before).toContain("DTSTART:20260329T003000Z\r\nDTEND:20260329T013000Z");
  expect(before).toContain("DTSTAMP:20260325T131540Z");
  for (const [row, state] of [[sent, "NEEDS-ACTION"], [accepted, "ACCEPTED"]] as const) {
    const body = unfold(personalIcs([row]));
    expect(body).toContain("UID:" + planned.activity_id);
    expect(body).toContain("STATUS:CONFIRMED\r\n");
    expect(body).toContain("ATTENDEE;PARTSTAT=" + state + ":urn:uuid:" + sent.invitation_id);
  }
  expect(personalIcs([declined])).toBe(personalIcs([]));
  expect(personalIcs([declined])).not.toContain("VEVENT");
  expect(personalIcs([declined, planned])).not.toContain("VEVENT");
  expect(personalIcs([{ ...accepted, status: "cancelled" }])).toContain("STATUS:CANCELLED");
});

it("keeps one event for siblings and excludes only those who declined", () => {
  const sibling = { ...sent, invitation_id: "c0000000-0000-4000-8000-000000000003" };
  const shared = unfold(personalIcs([accepted, sibling]));
  expect(shared.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(shared).toContain("PARTSTAT=ACCEPTED");
  expect(shared).toContain("PARTSTAT=NEEDS-ACTION");
  const remaining = unfold(personalIcs([{ ...declined, modified_at: "2026-03-26T01:00:00Z" }, sibling]));
  expect(remaining).toContain("DTSTAMP:20260326T010000Z");
  expect(remaining).not.toContain(declined.invitation_id);
  expect(remaining).toContain(sibling.invitation_id);
});

it("escapes event text, folds UTF-8 by octets, and omits unrelated data", () => {
  const title = "Å🌲".repeat(34);
  const body = personalIcs([{ ...accepted, title, location: "A, B; C\\D\r\nEND:VEVENT\nATTACH:bad", response_comment: "privat" }]);
  expect(body).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/);
  expect(body).toMatch(/END:VCALENDAR\r\n$/);
  for (const line of body.split("\r\n")) {
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(line).not.toMatch(/[\r\n]/);
  }
  expect(unfold(body)).toContain("SUMMARY:" + title);
  expect(unfold(body)).toContain("LOCATION:A\\, B\\; C\\\\D\\nEND:VEVENT\\nATTACH:bad");
  expect(body.match(/\r\nEND:VEVENT/g)).toHaveLength(1);
  expect(body).not.toContain("privat");
});
