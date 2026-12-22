import { getMarkets } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const markets = await getMarkets();
    return Response.json({ markets }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[api/markets]", error);
    return Response.json({ markets: [] }, { status: 200 });
  }
}
