"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MarketSnapshot, MarketTicker } from "@/lib/market";
import { INTERVALS, type IntervalKey } from "@/lib/intervals";
import type { PositionView } from "@/lib/trading";
import { MAX_PROFIT_MULTIPLE } from "@/lib/rules";
import { fmtPct, fmtPrice, fmtSignedUsd, fmtUsd } from "@/lib/format";
import StrikeMark from "@/components/logo";
import PriceChart from "@/components/price-chart";
import {
  EnginePanel,
  GaugeCard,
  IndicatorReadings,
  MarketRail,
  Panel,
  PredictionCard,
  RulesCard,
  SignalLog,
  StatCard,
  ValuesTable,
  type EngineStats,
  type SignalRow,
} from "@/components/panels";
import { HistoryTable, OrderTicket, PositionsTable, WalletBar, type WalletView } from "@/components/trade";
import { hasBrowserWallet, requestBrowserWallet } from "@/lib/wallet-client";

type Portfolio = {
  wallet: WalletView | null;
  openPositions: PositionView[];
  history: PositionView[];
  stats: {
    total: number;
    open: number;
    wins: number;
    losses: number;
    winRate: number;
    realizedPnl: number;
    fees: number;
    bestTrade: number;
    worstTrade: number;
    volume: number;
  };
};

const NAV = ["Trade", "Portfolio", "Referrals", "Leaderboard"];

export default function Dashboard() {
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [interval, setIntervalKey] = useState<IntervalKey>("1s");
  const [markets, setMarkets] = useState<MarketTicker[]>([]);
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const previousPrice = useRef<number | null>(null);

  const [wallets, setWallets] = useState<WalletView[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [signals, setSignals] = useState<SignalRow[]>([]);
  const [engine, setEngine] = useState<EngineStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [closingId, setClosingId] = useState<number | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; tone: "up" | "down" } | null>(null);
  const seenClosed = useRef<Set<number>>(new Set());
  const historyPrimed = useRef(false);

  const [collateral, setCollateral] = useState(10);
  const [leverage, setLeverage] = useState(500);
  const [duration, setDuration] = useState(30);
  const [side, setSide] = useState<"rise" | "fall">("rise");

  /* ------------------------------ Flux marché ------------------------------ */
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async () => {
      try {
        const res = await fetch(`/api/market?symbol=${symbol}&interval=${interval}&limit=140`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("MARKET_ERROR");
        const data = (await res.json()) as MarketSnapshot;
        if (!alive) return;
        setSnapshot(data);
        setSourceError(null);
        if (previousPrice.current !== null && data.price !== previousPrice.current) {
          setFlash(data.price > previousPrice.current ? "up" : "down");
        }
        previousPrice.current = data.price;
      } catch {
        if (alive) setSourceError("Flux de marché indisponible — nouvelle tentative…");
      } finally {
        if (alive) timer = setTimeout(load, 1000);
      }
    };

    load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [symbol, interval]);

  /* -------------------------------- Marchés -------------------------------- */
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/markets", { cache: "no-store" });
        const data = (await res.json()) as { markets: MarketTicker[] };
        if (alive && data.markets?.length) setMarkets(data.markets);
      } catch {
        // le rail reste vide jusqu'au prochain essai
      } finally {
        if (alive) setTimeout(load, 8000);
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, []);

  /* ------------------------------ Portefeuilles ---------------------------- */
  const loadWallets = useCallback(async () => {
    try {
      const res = await fetch("/api/wallets", { cache: "no-store" });
      const data = (await res.json()) as { wallets: WalletView[] };
      setWallets(data.wallets ?? []);
      setActiveId((current) => {
        if (current && data.wallets?.some((w) => w.id === current)) return current;
        return data.wallets?.[0]?.id ?? null;
      });
    } catch {
      setWallets([]);
    }
  }, []);

  useEffect(() => {
    void loadWallets();
  }, [loadWallets]);

  /* ------------------------------- Positions ------------------------------- */
  useEffect(() => {
    if (!activeId) {
      setPortfolio(null);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const res = await fetch(`/api/positions?walletId=${activeId}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as Portfolio;
          if (alive) setPortfolio(data);
        }
      } catch {
        // prochain tick
      } finally {
        if (alive) timer = setTimeout(load, 1200);
      }
    };
    load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [activeId]);

  /* -------------------------------- Signaux -------------------------------- */
  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/signals", { cache: "no-store" });
        const data = (await res.json()) as { signals: SignalRow[]; engine: EngineStats };
        setSignals(data.signals ?? []);
        setEngine(data.engine ?? null);
      } catch {
        // journal optionnel
      }
    };
    void load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);

  /* ---------------------- Notification de règlement ------------------------ */
  useEffect(() => {
    const history = portfolio?.history ?? [];
    if (history.length === 0) return;
    if (!historyPrimed.current) {
      history.forEach((item) => seenClosed.current.add(item.id));
      historyPrimed.current = true;
      return;
    }
    const fresh = history.find((item) => !seenClosed.current.has(item.id));
    if (!fresh) return;
    seenClosed.current.add(fresh.id);
    const net = fresh.netPnl ?? 0;
    setToast({
      id: fresh.id,
      tone: net > 0 ? "up" : "down",
      text: `${fresh.symbol.replace("USDT", "")} ${fresh.side === "rise" ? "LONG" : "SHORT"} ×${fresh.leverage} · ${
        fresh.status === "liquidated"
          ? "liquidation"
          : fresh.status === "won"
            ? "gain"
            : "perte"
      } ${fmtSignedUsd(net, 2)} USDT${fresh.profitCapped ? " (plafond ×10 atteint)" : ""}`,
    });
  }, [portfolio?.history]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6500);
    return () => clearTimeout(timer);
  }, [toast]);

  /* -------------------------------- Actions -------------------------------- */
  const refreshPortfolio = useCallback(async () => {
    if (!activeId) return;
    try {
      const res = await fetch(`/api/positions?walletId=${activeId}`, { cache: "no-store" });
      if (res.ok) setPortfolio((await res.json()) as Portfolio);
    } catch {
      // ignoré
    }
  }, [activeId]);

  const handleTrade = async (tradeSide: "rise" | "fall") => {
    if (!activeId) {
      setTradeError("Connectez d'abord un wallet");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/positions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletId: activeId,
          symbol,
          side: tradeSide,
          amount: collateral,
          leverage,
          duration,
        }),
      });
      const data = (await res.json()) as { error?: string };
      setTradeError(res.ok ? null : (data.error ?? "OPEN_FAILED"));
      await refreshPortfolio();
    } catch {
      setTradeError("Réseau indisponible");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async (id: number) => {
    setClosingId(id);
    try {
      const res = await fetch("/api/positions/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ positionId: id }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setTradeError(
          data.error === "TOO_EARLY" ? "Clôture possible après 5 secondes" : (data.error ?? "CLOSE_FAILED"),
        );
      }
      await refreshPortfolio();
    } finally {
      setClosingId(null);
    }
  };

  const postWallet = useCallback(async (body: unknown) => {
    setBusy(true);
    try {
      const res = await fetch("/api/wallets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setTradeError(data.error ?? "WALLET_FAILED");
      } else {
        setTradeError(null);
      }
    } catch {
      setTradeError("Réseau indisponible");
    } finally {
      setBusy(false);
    }
  }, []);

  const handleConnectBrowser = async () => {
    const injected = await requestBrowserWallet();
    if (injected) {
      await postWallet({ action: "connect", ...injected });
    } else {
      await postWallet({
        action: "connect",
        address: `0x${Math.random().toString(16).slice(2, 42)}`,
        label: "Wallet simulé",
        network: hasBrowserWallet() ? "evm" : "demo",
      });
    }
    void loadWallets();
  };

  const handleConnectAddress = async (address: string) => {
    await postWallet({ action: "connect", address, label: "Wallet lié", network: "evm" });
    void loadWallets();
  };

  const handleFund = async () => {
    if (!activeId) return;
    await postWallet({ action: "fund", walletId: activeId, amount: 1000 });
    void loadWallets();
  };

  const handleReset = async () => {
    if (!activeId) return;
    await postWallet({ action: "reset", walletId: activeId });
    void loadWallets();
  };

  /* -------------------------------- Dérivés -------------------------------- */
  const marketDef = markets.find((m) => m.symbol === symbol);
  const marketLabel = marketDef?.label ?? symbol.replace("USDT", "");
  const price = snapshot?.price ?? marketDef?.price ?? 0;
  const change = marketDef?.change24hPct ?? snapshot?.indicators.changePct ?? 0;
  const balance = portfolio?.wallet?.balance ?? 0;
  const openPositions = portfolio?.openPositions ?? [];
  const stats = portfolio?.stats;
  const openOnMarket = openPositions.some((p) => p.symbol === symbol);
  const openPnl = openPositions.reduce((acc, p) => {
    const mark = markets.find((m) => m.symbol === p.symbol)?.price ?? p.entryPrice;
    const dir = p.side === "rise" ? 1 : -1;
    const move = ((mark - p.entryPrice) / p.entryPrice) * 100 * dir;
    const raw = (p.size * move) / 100;
    return acc + Math.max(-p.collateral, Math.min(p.collateral * MAX_PROFIT_MULTIPLE, raw));
  }, 0);

  const prices = useMemo(() => {
    const map: Record<string, number> = {};
    markets.forEach((m) => {
      map[m.symbol] = m.price;
    });
    if (snapshot) map[snapshot.symbol] = snapshot.price;
    return map;
  }, [markets, snapshot]);

  const intervalLabel = INTERVALS.find((i) => i.key === interval)?.label ?? "1 s";

  return (
    <div className="min-h-screen">
      {/* --------------------------------- Header --------------------------------- */}
      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <StrikeMark size={24} />
            <span className="text-[15px] font-bold tracking-tight">
              1001x <span className="text-mint">DEGEN</span>
            </span>
          </div>
          <nav className="hidden gap-4 text-[12.5px] text-muted md:flex">
            {NAV.map((item, index) => (
              <span
                key={item}
                className={index === 0 ? "text-[#f2f4f7]" : "cursor-pointer transition hover:text-mint"}
              >
                {item}
                {item === "Trade" ? " ▾" : ""}
              </span>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="rounded-md border border-line px-2.5 py-1.5 font-mono text-[12px]">
              {fmtUsd(balance, 2)} <span className="text-muted">USDT</span>
            </span>
            <button
              type="button"
              onClick={handleConnectBrowser}
              disabled={busy}
              className="rounded-md bg-mint px-3 py-1.5 text-[12px] font-semibold text-[#08090b] transition hover:brightness-110 disabled:opacity-40"
            >
              {wallets.length ? "Connecté" : "Connecter"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1560px] px-4 py-3">
        <div className="grid gap-3 pb-20 xl:grid-cols-[236px_minmax(0,1fr)_338px] xl:pb-3">
          {/* ------------------------------- Colonne gauche ------------------------------ */}
          <aside className="order-3 space-y-3 xl:order-none">
            <div className="hidden xl:block">
              <MarketRail markets={markets} active={symbol} onSelect={setSymbol} loading />
            </div>
            <RulesCard />
          </aside>

          {/* --------------------------------- Centre ---------------------------------- */}
          <div className="order-1 min-w-0 space-y-3 xl:order-none">
            {/* Barre de prix */}
            <section className="rounded-xl border border-line bg-panel">
              <div className="flex flex-wrap items-end justify-between gap-3 px-3.5 py-3">
                <div className="flex items-end gap-4">
                  <div>
                    <p className="text-[11px] tracking-wider text-muted uppercase">
                      {marketDef?.name ?? marketLabel} · Perpétuel
                    </p>
                    <p
                      className={`font-mono text-[26px] leading-tight transition-colors ${
                        flash === "up" ? "text-mint" : flash === "down" ? "text-danger" : "text-[#f2f4f7]"
                      }`}
                    >
                      {fmtPrice(price)}
                    </p>
                  </div>
                  <div className="pb-1 text-[12px]">
                    <p className={change >= 0 ? "text-mint" : "text-danger"}>{fmtPct(change, 3)}</p>
                    <p className="text-muted">
                      H {fmtPrice(snapshot?.high24h ?? 0)} · B {fmtPrice(snapshot?.low24h ?? 0)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-line px-1.5 py-1 text-[10px] tracking-wider text-muted uppercase">
                    {snapshot?.source === "binance" ? "live" : "simulé"}
                  </span>
                  {INTERVALS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setIntervalKey(item.key)}
                      className={`rounded-md border px-2 py-1 text-[11.5px] transition ${
                        interval === item.key
                          ? "border-mint bg-mint/15 text-mint"
                          : "border-line text-muted hover:border-mint/50 hover:text-mint"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-line px-3.5 py-2.5 sm:grid-cols-3 lg:grid-cols-6">
                <StatCard label="MA 7" value={fmtPrice(snapshot?.indicators.ma7 ?? 0)} />
                <StatCard
                  label="RSI 14"
                  value={(snapshot?.indicators.rsi ?? 0).toFixed(1)}
                  tone={
                    (snapshot?.indicators.rsi ?? 50) > 55
                      ? "mint"
                      : (snapshot?.indicators.rsi ?? 50) < 45
                        ? "danger"
                        : "default"
                  }
                />
                <StatCard
                  label="Momentum"
                  value={`${(snapshot?.indicators.momentum ?? 0).toFixed(1)} %`}
                  tone={(snapshot?.indicators.momentum ?? 50) > 55 ? "mint" : "muted"}
                />
                <StatCard label="Volume" value={(snapshot?.indicators.volume ?? 0).toFixed(3)} hint={`moy. ${(snapshot?.indicators.volumeAvg ?? 0).toFixed(3)}`} />
                <StatCard label="Volatilité" value={`${(snapshot?.indicators.volatility ?? 0).toFixed(3)} %`} hint={`ATR ${fmtPrice(snapshot?.indicators.atr ?? 0)}`} />
                <StatCard
                  label="MACD"
                  value={fmtPrice(snapshot?.indicators.macdHist ?? 0)}
                  tone={(snapshot?.indicators.macdHist ?? 0) >= 0 ? "mint" : "danger"}
                />
              </div>
            </section>

            {/* Sélecteur de marchés compact — version mobile */}
            <div id="marches" className="scroll-mt-20 xl:hidden">
              <div className="flex gap-2 overflow-x-auto pb-1">
                {markets.map((m) => {
                  const selected = m.symbol === symbol;
                  const up = m.change24hPct >= 0;
                  return (
                    <button
                      key={m.symbol}
                      type="button"
                      onClick={() => setSymbol(m.symbol)}
                      className={`shrink-0 rounded-lg border px-3 py-2 text-left transition ${
                        selected ? "border-mint bg-mint/10" : "border-line bg-panel"
                      }`}
                    >
                      <span
                        className={`block text-[12px] font-semibold ${
                          selected ? "text-mint" : "text-[#f2f4f7]"
                        }`}
                      >
                        {m.label}/USDT
                      </span>
                      <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-muted">
                        {fmtPrice(m.price)}
                        <span className={up ? "text-mint" : "text-danger"}>
                          {fmtPct(m.change24hPct, 2)}
                        </span>
                      </span>
                    </button>
                  );
                })}
                {markets.length === 0 ? (
                  <span className="self-center text-[11.5px] text-muted">Chargement des marchés…</span>
                ) : null}
              </div>
            </div>

            {sourceError ? (
              <p className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2 text-[12px] text-danger">
                {sourceError}
              </p>
            ) : null}

            {/* Graphique */}
            <section className="overflow-hidden rounded-xl border border-line bg-panel">
              <header className="flex items-center justify-between px-3.5 py-2.5">
                <h2 className="text-[11px] font-semibold tracking-wider text-muted uppercase">
                  Graphique · {marketLabel}/USDT · {intervalLabel}
                </h2>
                <span className="text-[10.5px] text-muted">
                  {snapshot?.candles.length ?? 0} bougies · survol pour l&apos;OHLC
                </span>
              </header>
              <PriceChart
                snapshot={snapshot}
                pendingEntry={openPositions.find((p) => p.symbol === symbol)?.entryPrice ?? null}
                pendingSide={openPositions.find((p) => p.symbol === symbol)?.side ?? null}
                marketLabel={marketLabel}
              />
            </section>

            {/* Positions */}
            <Panel
              id="positions"
              title="Positions ouvertes"
              right={
                <span className="text-[10.5px] text-muted">
                  {openPositions.length} · P&amp;L non réalisé{" "}
                  <span className={openPnl >= 0 ? "text-mint" : "text-danger"}>
                    {fmtSignedUsd(openPnl, 2)}
                  </span>
                </span>
              }
              bodyClassName="p-0"
            >
              <div className="px-3.5 py-1">
                <PositionsTable
                  positions={openPositions}
                  prices={prices}
                  onClose={handleClose}
                  busyId={closingId}
                />
              </div>
            </Panel>

            <div className="grid gap-3 lg:grid-cols-2">
              <ValuesTable snapshot={snapshot} />
              <IndicatorReadings snapshot={snapshot} />
            </div>

            {/* Historique + performance */}
            <Panel
              title="Historique 1001x"
              right={
                stats ? (
                  <span className="text-[10.5px] text-muted">
                    {stats.total} trades · réussite {stats.winRate.toFixed(0)} %
                  </span>
                ) : null
              }
              bodyClassName="p-0"
            >
              <div className="px-3.5 py-1">
                <HistoryTable positions={portfolio?.history ?? []} />
              </div>
            </Panel>

            {stats ? (
              <Panel title="Performance du compte">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  <StatCard
                    label="P&L réalisé"
                    value={fmtSignedUsd(stats.realizedPnl, 2)}
                    tone={stats.realizedPnl >= 0 ? "mint" : "danger"}
                  />
                  <StatCard label="Frais payés" value={fmtUsd(stats.fees, 2)} tone="muted" />
                  <StatCard label="Volume notional" value={`$${fmtUsd(stats.volume, 0)}`} tone="muted" />
                  <StatCard label="Meilleur trade" value={fmtSignedUsd(stats.bestTrade, 2)} tone="mint" />
                  <StatCard label="Pire trade" value={fmtSignedUsd(stats.worstTrade, 2)} tone="danger" />
                  <StatCard
                    label="Gagnants / perdants"
                    value={`${stats.wins} / ${stats.losses}`}
                    tone="default"
                  />
                </div>
              </Panel>
            ) : null}
          </div>

          {/* --------------------------------- Droite --------------------------------- */}
          <aside id="ordre" className="order-2 space-y-3 scroll-mt-20 xl:order-none">
            <OrderTicket
              symbol={symbol}
              marketLabel={marketLabel}
              price={price}
              target={snapshot?.prediction.target ?? price}
              direction={snapshot?.prediction.direction ?? "HAUSSE"}
              confidence={snapshot?.prediction.confidence ?? 50}
              collateral={collateral}
              onCollateralChange={(value) =>
                setCollateral(Math.max(1, Math.min(50, Number.isFinite(value) ? value : 1)))
              }
              leverage={leverage}
              onLeverageChange={setLeverage}
              duration={duration}
              onDurationChange={setDuration}
              side={side}
              onSideChange={setSide}
              onTrade={handleTrade}
              busy={busy}
              disabled={!activeId}
              error={tradeError}
              balance={balance}
              blockedByOpenPosition={openOnMarket}
            />

            <WalletBar
              wallets={wallets}
              activeId={activeId}
              onSelect={setActiveId}
              onConnectBrowser={handleConnectBrowser}
              onConnectAddress={handleConnectAddress}
              onFund={handleFund}
              onReset={handleReset}
              busy={busy}
            />

            <PredictionCard snapshot={snapshot} />
            <GaugeCard snapshot={snapshot} />
            <EnginePanel engine={engine} />
            <div id="signaux" className="scroll-mt-20">
              <SignalLog signals={signals} />
            </div>
          </aside>
        </div>

        {/* Barre de navigation compacte — version mobile */}
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur xl:hidden">
          <div className="grid grid-cols-4">
            {[
              { id: "ordre", label: "Ordre", icon: "◎" },
              { id: "positions", label: "Positions", icon: "≡" },
              { id: "marches", label: "Marchés", icon: "▤" },
              { id: "signaux", label: "Signaux", icon: "◈" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  document
                    .getElementById(item.id)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className="flex flex-col items-center gap-0.5 py-2.5 text-[10.5px] text-muted transition active:text-mint"
              >
                <span className="text-[13px] leading-none">{item.icon}</span>
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        {toast ? (
          <div
            className={`fixed bottom-16 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 rounded-lg border px-4 py-3 text-center text-[12.5px] shadow-panel xl:bottom-6 ${
              toast.tone === "up"
                ? "border-mint/60 bg-mint/15 text-mint"
                : "border-danger/60 bg-danger/15 text-danger"
            }`}
          >
            {toast.text}
          </div>
        ) : null}

        <footer className="mt-6 border-t border-line pt-4 text-center text-[10.5px] leading-relaxed text-muted/70">
          Démonstration non custodiale — index temps réel de l&apos;API publique Binance, wallets et positions
          persistés en PostgreSQL. Règles 1001x : collatéral 1–50 $, levier jusqu&apos;à 1000×, gain plafonné à
          10×, frais 5 % sur profit, liquidation 2 % du collatéral. Aucun fonds réel n&apos;est engagé.
        </footer>
      </main>
    </div>
  );
}
