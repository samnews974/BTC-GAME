import { manualClose } from "@/lib/trading";

export const dynamic = "force-dynamic";

type Body = { positionId?: number };

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Body;
    const positionId = Number(body.positionId);
    if (!Number.isFinite(positionId) || positionId <= 0) {
      return Response.json({ error: "INVALID_POSITION" }, { status: 400 });
    }

    const { position, wallet } = await manualClose(positionId);
    return Response.json({ position, wallet });
  } catch (error) {
    const message = error instanceof Error ? error.message : "UNKNOWN";
    if (message === "TOO_EARLY") {
      return Response.json({ error: message }, { status: 400 });
    }
    if (message === "POSITION_NOT_FOUND" || message === "ALREADY_CLOSED") {
      return Response.json({ error: message }, { status: 404 });
    }
    console.error("[api/positions/close]", error);
    return Response.json({ error: "CLOSE_FAILED" }, { status: 500 });
  }
}
