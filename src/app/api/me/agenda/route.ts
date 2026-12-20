import { NextResponse } from "next/server";
import { getPersonalDashboard } from "@/data/personal-dashboard";
import { personalAgenda } from "@/lib/personal-context";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const data = await getPersonalDashboard();
    if (!data) return NextResponse.json({ error: "Du måste logga in." }, { status: 401, headers });
    return NextResponse.json(personalAgenda(data), { headers });
  } catch {
    return NextResponse.json({ error: "Din översikt kunde inte hämtas." }, { status: 503, headers });
  }
}
