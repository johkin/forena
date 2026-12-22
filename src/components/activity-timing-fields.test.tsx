import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { BASE_DISCIPLINE_DEFAULTS } from "@/lib/discipline-defaults";
import { ActivityDeadlineField } from "./activity-timing-fields";

afterEach(() => vi.useRealTimers());

it("suggests the start without replacing an elapsed deadline", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-06T14:00:00Z"));
  const onChange = vi.fn();
  const rules = { ...BASE_DISCIPLINE_DEFAULTS, reminderRules: [] };
  const markup = renderToStaticMarkup(<ActivityDeadlineField rules={rules} starts={["2026-10-06T16:00:00Z"]}
    timeZone="Europe/Stockholm" scheduled={false} onChange={onChange} />);
  expect(markup).toContain("12:00");
  expect(markup).toContain("Använd aktivitetsstart");
  expect(markup).toContain("18:00");
  expect(markup).toContain("30 minuter innan");
  expect(onChange).not.toHaveBeenCalled();
});

it("shows the saved time after reopening even if the team has new defaults", () => {
  const rules = { ...BASE_DISCIPLINE_DEFAULTS, reminderRules: [] };
  const markup = renderToStaticMarkup(<ActivityDeadlineField rules={rules} starts={["2030-10-06T16:00:00Z"]}
    fixedDue="2030-10-06T13:00:00Z" timeZone="Europe/Stockholm" scheduled={false} onChange={vi.fn()} />);
  expect(markup).toContain("15:00");
  expect(markup).not.toContain("Använd aktivitetsstart");
});
