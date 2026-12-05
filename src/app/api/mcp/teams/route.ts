function retired() {
  return new Response("Byt anslutningens adress till /api/mcp och godkänn åtkomsten igen.", {
    status: 410, headers: { "Cache-Control": "no-store" },
  });
}

export const GET = retired;
export const POST = retired;
export const DELETE = retired;
