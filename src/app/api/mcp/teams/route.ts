import { teamListResource } from "@/lib/chatgpt/entry.mjs";

export const runtime = "nodejs";
export const maxDuration = 45;
export const POST = teamListResource;

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
