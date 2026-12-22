import {
  connectWallet,
  fundWallet,
  getOrCreateDemoWallet,
  listWallets,
  randomAddress,
  resetWallet,
} from "@/lib/trading";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getOrCreateDemoWallet();
    const wallets = await listWallets();
    return Response.json({ wallets }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[api/wallets GET]", error);
    return Response.json({ error: "WALLETS_UNAVAILABLE" }, { status: 500 });
  }
}

type Body = {
  action?: "connect" | "fund" | "reset";
  address?: string;
  label?: string;
  network?: string;
  amount?: number;
  walletId?: number;
};

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Body;
    const action = body.action ?? "connect";

    if (action === "connect") {
      const address = (body.address ?? "").trim().toLowerCase();
      if (!/^0x[a-f0-9]{6,64}$/.test(address)) {
        return Response.json({ error: "INVALID_ADDRESS" }, { status: 400 });
      }
      const wallet = await connectWallet({
        address,
        label: body.label,
        network: body.network,
      });
      return Response.json({ wallet });
    }

    if (action === "fund") {
      const walletId = Number(body.walletId);
      const amount = Number(body.amount ?? 1000);
      if (!Number.isFinite(walletId) || walletId <= 0) {
        return Response.json({ error: "INVALID_WALLET" }, { status: 400 });
      }
      const wallet = await fundWallet(walletId, Math.min(100_000, Math.max(1, amount)));
      return Response.json({ wallet });
    }

    if (action === "reset") {
      const walletId = Number(body.walletId);
      if (!Number.isFinite(walletId) || walletId <= 0) {
        return Response.json({ error: "INVALID_WALLET" }, { status: 400 });
      }
      const wallet = await resetWallet(walletId);
      return Response.json({ wallet });
    }

    if (action === "demo") {
      const wallet = await connectWallet({
        address: randomAddress(),
        label: "Wallet démo",
        network: "demo",
      });
      await fundWallet(wallet.id, 10000);
      return Response.json({ wallet });
    }

    return Response.json({ error: "UNKNOWN_ACTION" }, { status: 400 });
  } catch (error) {
    console.error("[api/wallets POST]", error);
    return Response.json({ error: "WALLET_ACTION_FAILED" }, { status: 500 });
  }
}
