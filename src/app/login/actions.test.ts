import { beforeEach, expect, it, vi } from "vitest";
import { signInWithPassword, signUpWithPassword } from "./actions";

const mocks = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn(), rpc: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: mocks, rpc: mocks.rpc }),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error("redirect:" + url); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

function credentials() {
  const form = new FormData();
  form.set("email", "family@example.invalid");
  form.set("password", "synthetic-password");
  form.set("next", "/profile");
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ error: null });
});

it("claims the person account after successful password authentication", async () => {
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  await expect(signInWithPassword(credentials())).rejects.toThrow("redirect:/profile");
  expect(mocks.signInWithPassword).toHaveBeenCalledWith({ email: "family@example.invalid", password: "synthetic-password" });
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("claim_person_account");
});

it("claims a new account when signup starts a session", async () => {
  mocks.signUp.mockResolvedValue({ data: { session: {} }, error: null });
  await expect(signUpWithPassword(credentials())).rejects.toThrow("redirect:/profile");
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("claim_person_account");
});

it("waits for email confirmation when signup returns no session", async () => {
  mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
  await expect(signUpWithPassword(credentials())).rejects.toThrow("redirect:/login?mode=create&sent=signup");
  expect(mocks.rpc).not.toHaveBeenCalled();
});
