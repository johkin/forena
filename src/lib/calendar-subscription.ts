import { createHash } from "node:crypto";

export function calendarTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export const privateCalendarHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};
