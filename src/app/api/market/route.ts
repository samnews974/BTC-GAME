import { db } from "@/db";
import { signals } from "@/db/schema";
import { getMarketDef, getSnapshot, isIntervalKey, type IntervalKey } from "@/lib/market";

export const dynamic = "force-dynamic";

const lastSignalLog = new Map<string, number>();

function shouldLog(symbol: string, direction: string): boolean {
  const key = `${symbol}:${direction}`;
  const now = Date.now();
  const last = lastSignalLog.get(key) ?? 0;
  if (now - last < 20_000) return false;
  lastSignalLog.set(key, now);
  return true;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const intervalParam = url.searchParams.get("interval");
    const interval: IntervalKey = isIntervalKey(intervalParam) ? intervalParam : "1s";
    const limitParam = Number(url.searchParams.get("limit") ?? 120);
    const limit = Number.isFinite(limitParam) ? Math.min(400, Math.max(30, Math.floor(limitParam))) : 120;
    const symbol = getMarketDef(url.searchParams.get("symbol")).symbol;

    const snapshot = await getSnapshot(symbol, interval, limit);

    if (shouldLog(snapshot.symbol, snapshot.prediction.direction)) {
      try {
        await db.insert(signals).values({
          symbol: snapshot.symbol,
          price: snapshot.price,
          direction: snapshot.prediction.direction,
          confidence: snapshot.prediction.confidence,
          target: snapshot.prediction.target,
          horizonSec: snapshot.prediction.horizonSec,
          rsi: snapshot.indicators.rsi,
          momentum: snapshot.indicators.momentum,
          ma7: snapshot.indicators.ma7,
          volume: snapshot.indicators.volume,
          source: snapshot.source,
        });
      } catch {
        // le journal ne doit jamais casser le flux de marché
      }
    }

    return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[api/market]", error);
    return Response.json({ error: "MARKET_UNAVAILABLE" }, { status: 500 });
  }
}
