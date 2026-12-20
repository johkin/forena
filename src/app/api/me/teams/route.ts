import { NextResponse } from "next/server";
import { getPersonalTeams } from "@/data/personal-dashboard";
import { personalContext } from "@/lib/personal-context";

const headers = { "Cache-Control": "private, no-store" };

/** Reuse the personal overview's caller-session/RLS scope, including represented children. */
export async function GET() {
  try {
    const data = await getPersonalTeams();
    if (!data) return NextResponse.json({ error: "Du måste logga in." }, { status: 401, headers });
    return NextResponse.json(personalContext(data), { headers });
  } catch {
    return NextResponse.json({ error: "Dina lag kunde inte hämtas." }, { status: 503, headers });
  }
}
