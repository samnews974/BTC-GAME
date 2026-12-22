import { db } from "@/db";
import { signals } from "@/db/schema";
import { desc } from "drizzle-orm";
import { resolvePendingSignals } from "@/lib/trading";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const engine = await resolvePendingSignals();
    const rows = await db.select().from(signals).orderBy(desc(signals.createdAt)).limit(25);

    return Response.json(
      {
        engine,
        signals: rows.map((row) => ({
          id: row.id,
          direction: row.direction,
          price: row.price,
          confidence: row.confidence,
          target: row.target,
          rsi: row.rsi,
          momentum: row.momentum,
          hit: row.hit,
          resolvedPrice: row.resolvedPrice,
          createdAt: row.createdAt.toISOString(),
          source: row.source,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[api/signals]", error);
    return Response.json({ engine: { resolved: 0, total: 0, hits: 0, accuracy: 0 }, signals: [] }, { status: 200 });
  }
}
