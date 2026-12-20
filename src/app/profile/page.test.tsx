import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), redirect: vi.fn((url: string) => { throw new Error(`redirect:${url}`); }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/telegram-settings", () => ({ TelegramSettings: () => null }));
vi.mock("@/components/telegram-group-settings", () => ({ TelegramGroupSettings: () => null }));
vi.mock("./actions", () => ({ updateProfile: vi.fn() }));
import ProfilePage from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
});
it("discards legacy Telegram identity parameters before auth and never carries them to login", async () => {
  await expect(ProfilePage({ searchParams: Promise.resolve({ telegram: "123.signature" }) })).rejects.toThrow("redirect:/profile#telegram");
  expect(mocks.createClient).not.toHaveBeenCalled();
});
it("returns an unsigned bot profile link to the Telegram settings after login", async () => {
  await expect(ProfilePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login?next=%2Fprofile%23telegram");
});

it("links to calendar instructions outside the profile form without issuing or embedding a private link", async () => {
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "owner", email: "owner@example.test" } } }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => table === "profiles"
          ? { maybeSingle: async () => ({ data: { display_name: "Alex" } }) }
          : { data: [] },
      }),
    }),
  });
  const html = renderToStaticMarkup(await ProfilePage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain('href="#calendar">Prenumerera på kalender');
  expect(html).toContain('</form><section id="calendar"');
  expect(html).toContain("Från webbadress");
  expect(html).not.toContain("calendar.ics?token=");
});
