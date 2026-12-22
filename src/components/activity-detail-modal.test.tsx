import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ActivityDetailModal } from "./activity-detail-modal";
import type { Activity, Organization, Team } from "@/domain/club";
const now = Date.parse("2026-10-07T12:00:00Z");
const activity = { id: "activity", title: "Träning", startsAt: "2026-10-07T10:00:00Z", endsAt: "2026-10-07T11:00:00Z", status: "published" } as Activity;
function render(overrides: Partial<Activity> = {}, canManageAttendance = true) {
  vi.spyOn(Date, "now").mockReturnValue(now);
  try { return renderToStaticMarkup(<ActivityDetailModal activity={{ ...activity, ...overrides }} organization={{ timeZone: "Europe/Stockholm" } as Organization} team={{ name: "F2016" } as Team} canManageActivity canManageInvitations={false} canManageAttendance={canManageAttendance} rosterMembers={[]} onClose={() => {}} onEdit={() => {}} />); }
  finally { vi.restoreAllMocks(); }
}
it("shows past activities read-only while retaining authorized attendance correction", () => {
  const html = render();expect(html).toContain("läsläge");expect(html).not.toContain("Redigera aktivitet");expect(html).toContain("Justera närvaro");
  expect(render({}, false)).not.toContain("Justera närvaro");
});
it("allows editing until the activity has ended", () => {
  const html = render({ endsAt: "2026-10-07T13:00:00Z" });expect(html).toContain("Redigera aktivitet");expect(html).toContain("Rapportera närvaro");expect(html).not.toContain("läsläge");
});
it("does not offer editing or attendance reporting on a cancelled activity", () => {
  const html = render({ status: "cancelled" });expect(html).not.toContain("Redigera aktivitet");expect(html).not.toContain("Justera närvaro");
});

it("shows the scheduled local time until invitations become available", () => {
  const upcoming = { startsAt: "2026-10-08T10:00:00Z", endsAt: "2026-10-08T11:00:00Z" };
  const scheduled = { ...upcoming, invitationSendAt: "2026-10-07T13:15:00Z" };
  expect(render(scheduled)).toContain("7 oktober 2026 kl. 15:15");
  expect(render(scheduled)).not.toContain("Laddar kallelser");
  expect(render({ ...scheduled, status: "cancelled" })).not.toContain("planerade");
  expect(render({ ...scheduled, status: "draft" })).not.toContain("planerade");
  expect(render({ ...upcoming, invitationSendAt: new Date(now).toISOString() })).toContain("Laddar kallelser");
});

it("keeps a reserved guest place visible but unanswerable until the actual invitation exists", () => {
  const guest = { ...activity, startsAt: "2099-01-03T13:00:00Z", endsAt: "2099-01-03T14:00:00Z",
    location: "Testplan", invitationSendAt: "2099-01-02T17:00:00Z" };
  const renderGuest = (placeStatus: "reserved" | "invited", invitationSendAt = guest.invitationSendAt) =>
    renderToStaticMarkup(<ActivityDetailModal activity={{ ...guest, invitationSendAt }} placeStatus={placeStatus}
      organization={{ timeZone: "Europe/Stockholm" } as Organization} team={{ name: "F2015" } as Team}
      canManageActivity={false} canManageInvitations={false} canManageAttendance={false} rosterMembers={[]}
      onClose={() => {}} onEdit={() => {}} />);
  const scheduled = renderGuest("reserved");
  expect(scheduled).toContain("Plats reserverad · Kallelse skickas");
  expect(scheduled).toContain("F2015");
  expect(scheduled).toContain("Testplan");
  expect(scheduled).not.toContain("Dina kallelser");
  const elapsed = "2020-01-02T17:00:00Z";
  expect(renderGuest("reserved", elapsed)).not.toContain("Dina kallelser");
  expect(renderGuest("invited", elapsed)).toContain("Dina kallelser");
});
