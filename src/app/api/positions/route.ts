import { getMarketDef, getSnapshot, getSpotPrice } from "@/lib/market";
import { getPortfolio, openPosition, type Side } from "@/lib/trading";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const walletId = Number(url.searchParams.get("walletId"));
    if (!Number.isFinite(walletId) || walletId <= 0) {
      return Response.json({ error: "INVALID_WALLET" }, { status: 400 });
    }
    const portfolio = await getPortfolio(walletId);
    return Response.json(portfolio, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[api/positions GET]", error);
    return Response.json({ error: "PORTFOLIO_UNAVAILABLE" }, { status: 500 });
  }
}

type Body = {
  walletId?: number;
  symbol?: string;
  side?: Side;
  amount?: number;
  leverage?: number;
  duration?: number;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Body;
    const walletId = Number(body.walletId);
    const side: Side = body.side === "fall" ? "fall" : "rise";
    const amount = Number(body.amount);
    const leverage = Number(body.leverage ?? 500);
    const duration = Number(body.duration ?? 30);
    const symbol = getMarketDef(body.symbol).symbol;

    if (!Number.isFinite(walletId) || walletId <= 0) {
      return Response.json({ error: "INVALID_WALLET" }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return Response.json({ error: "INVALID_AMOUNT" }, { status: 400 });
    }

    // Prix d'entrée pris sur le flux spot, prédiction journalisée à l'ouverture.
    const [spot, snapshot] = await Promise.all([getSpotPrice(symbol), getSnapshot(symbol, "1s", 90)]);

    const { position, wallet } = await openPosition({
      walletId,
      symbol,
      side,
      collateral: amount,
      leverage: Number.isFinite(leverage) ? leverage : 500,
      durationSec: Number.isFinite(duration) ? duration : 30,
      entryPrice: spot.price,
      confidenceAtEntry: snapshot.prediction.confidence,
      predictionAtEntry: snapshot.prediction.direction,
    });

    return Response.json({ position, wallet }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "UNKNOWN";
    if (message === "INSUFFICIENT_BALANCE") {
      return Response.json({ error: message }, { status: 400 });
    }
    if (message === "POSITION_ALREADY_OPEN") {
      return Response.json({ error: message }, { status: 409 });
    }
    if (message === "WALLET_NOT_FOUND") {
      return Response.json({ error: message }, { status: 404 });
    }
    console.error("[api/positions POST]", error);
    return Response.json({ error: "OPEN_FAILED" }, { status: 500 });
  }
}
