/**
 * Moteur de marché multi-marchés : récupération des bougies (API publique
 * Binance, repli synthétique déterministe), agrégation multi-timeframes,
 * indicateurs techniques et moteur de prédiction par clusters.
 */

import { INTERVALS, isIntervalKey, type IntervalKey } from "@/lib/intervals";

export { INTERVALS, isIntervalKey, type IntervalKey } from "@/lib/intervals";

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export type MarketDef = {
  symbol: string;
  label: string;
  name: string;
  base: number;
  volatility: number;
};

export const MARKETS: MarketDef[] = [
  { symbol: "BTCUSDT", label: "BTC", name: "Bitcoin", base: 45150, volatility: 1 },
  { symbol: "ETHUSDT", label: "ETH", name: "Ethereum", base: 1650, volatility: 1.2 },
  { symbol: "SOLUSDT", label: "SOL", name: "Solana", base: 145, volatility: 1.5 },
  { symbol: "ADAUSDT", label: "ADA", name: "Cardano", base: 0.42, volatility: 1.7 },
  { symbol: "XRPUSDT", label: "XRP", name: "Ripple", base: 2.05, volatility: 1.6 },
];

export function getMarketDef(symbol: string | null | undefined): MarketDef {
  return MARKETS.find((m) => m.symbol === symbol) ?? MARKETS[0];
}

export type MarketTicker = {
  symbol: string;
  label: string;
  name: string;
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volume: number;
  source: "binance" | "simulated";
};

export type Indicators = {
  ma7: number;
  maFast: number;
  maSlow: number;
  rsi: number;
  momentum: number;
  momentumPct: number;
  volume: number;
  volumeAvg: number;
  volumeRatio: number;
  atr: number;
  volatility: number;
  ema12: number;
  ema26: number;
  macd: number;
  macdSignal: number;
  macdHist: number;
  bbUpper: number;
  bbLower: number;
  bbPosition: number;
  changePct: number;
};

export type Cluster = { centroid: number; size: number; dominant: boolean };

export type Prediction = {
  direction: "HAUSSE" | "BAISSE";
  confidence: number;
  target: number;
  targetChangePct: number;
  horizonSec: number;
  expectedMovePct: number;
  score: number;
  reasons: { name: string; value: string; reading: string; tone: "up" | "down" | "flat" }[];
};

export type MarketSnapshot = {
  symbol: string;
  interval: IntervalKey;
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  candles: Candle[];
  indicators: Indicators;
  clusters: Cluster[];
  prediction: Prediction;
  source: "binance" | "simulated";
  updatedAt: number;
  nextBucketAt: number;
};

const BINANCE_HOSTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
  "https://api1.binance.com",
];

const BUCKET_MS = 1000;

/* ------------------------------------------------------------------ */
/* Utilitaires déterministes (flux simulé)                             */
/* ------------------------------------------------------------------ */

function hash01(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function valueNoise(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const a = hash01(i * 374761393 + seed * 668265263);
  const b = hash01((i + 1) * 374761393 + seed * 668265263);
  const smooth = f * f * (3 - 2 * f);
  return a + (b - a) * smooth;
}

function symbolSeed(symbol: string): number {
  let s = 0;
  for (let i = 0; i < symbol.length; i += 1) s = (s * 31 + symbol.charCodeAt(i)) % 1000;
  return s;
}

/** Prix synthétique (USD) à une seconde donnée — stable et reproductible. */
export function simulatedPriceAt(symbol: string, epochMs: number): number {
  const def = getMarketDef(symbol);
  const t = epochMs / 1000 + 1_700_000_000;
  const seed = symbolSeed(symbol);
  const v = def.volatility;
  let rel = 0;
  rel += (valueNoise(t / 5400, seed + 11) - 0.5) * 0.018 * v;
  rel += (valueNoise(t / 600, seed + 23) - 0.005) * 0.005 * v;
  rel += (valueNoise(t / 90, seed + 37) - 0.5) * 0.0016 * v;
  rel += (valueNoise(t / 12, seed + 53) - 0.5) * 0.0004 * v;
  rel += (valueNoise(t, seed + 71) - 0.5) * 0.00012 * v;
  return Math.max(0.0001, def.base * (1 + rel));
}

/* ------------------------------------------------------------------ */
/* Récupération des bougies                                           */
/* ------------------------------------------------------------------ */

function parseKlines(raw: unknown): Candle[] {
  if (!Array.isArray(raw)) return [];
  const out: Candle[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const t = Number(row[0]);
    const o = Number(row[1]);
    const h = Number(row[2]);
    const l = Number(row[3]);
    const c = Number(row[4]);
    const v = Number(row[5]);
    if (!Number.isFinite(t) || !Number.isFinite(c)) continue;
    out.push({ t, o, h, l, c, v: Number.isFinite(v) ? v : 0 });
  }
  return out;
}

async function fetchBinance(
  path: string,
): Promise<unknown | null> {
  for (const host of BINANCE_HOSTS) {
    try {
      const res = await fetch(`${host}${path}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      return (await res.json()) as unknown;
    } catch {
      // on tente l'hôte suivant
    }
  }
  return null;
}

async function fetchBinanceKlines(
  symbol: string,
  interval: string,
  limit: number,
): Promise<Candle[] | null> {
  const json = await fetchBinance(`/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
  const candles = parseKlines(json);
  return candles.length > 0 ? candles : null;
}

/** Bougies 1 s synthétiques alignées sur des buckets d'une seconde. */
function syntheticOneSecondCandles(symbol: string, count: number, nowMs: number): Candle[] {
  const lastSec = Math.floor(nowMs / BUCKET_MS);
  const out: Candle[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const sec = lastSec - i;
    const o = simulatedPriceAt(symbol, sec * 1000);
    const c = simulatedPriceAt(symbol, (sec + 1) * 1000);
    const mid1 = simulatedPriceAt(symbol, sec * 1000 + 250);
    const mid2 = simulatedPriceAt(symbol, sec * 1000 + 750);
    const h = Math.max(o, c, mid1, mid2);
    const l = Math.min(o, c, mid1, mid2);
    const v = (0.6 + hash01(sec * 7919 + 13) * 3.4) * getMarketDef(symbol).volatility;
    out.push({ t: sec * 1000, o, h, l, c, v });
  }
  return out;
}

function aggregate(candles: Candle[], bucketSec: number): Candle[] {
  if (bucketSec <= 1) return candles;
  const bucketMs = bucketSec * BUCKET_MS;
  const out: Candle[] = [];
  let current: Candle | null = null;
  let currentKey = -1;
  for (const candle of candles) {
    const key = Math.floor(candle.t / bucketMs);
    if (!current || key !== currentKey) {
      if (current) out.push(current);
      currentKey = key;
      current = { ...candle, t: key * bucketMs };
    } else {
      current.h = Math.max(current.h, candle.h);
      current.l = Math.min(current.l, candle.l);
      current.c = candle.c;
      current.v += candle.v;
    }
  }
  if (current) out.push(current);
  return out;
}

/* ------------------------------------------------------------------ */
/* Indicateurs                                                         */
/* ------------------------------------------------------------------ */

function sma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const slice = values.slice(-period);
  return slice.reduce((acc, v) => acc + v, 0) / slice.length;
}

function ema(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let acc = values[0];
  for (let i = 1; i < values.length; i += 1) acc = values[i] * k + acc * (1 - k);
  return acc;
}

function rsi(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = closes.length - period; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  if (gain + loss === 0) return 50;
  const rs = gain / period / (loss / period || 1e-9);
  return 100 - 100 / (1 + rs);
}

function atr(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const slice = candles.slice(-period - 1);
  let sum = 0;
  for (let i = 1; i < slice.length; i += 1) {
    const prev = slice[i - 1].c;
    sum += Math.max(slice[i].h - slice[i].l, Math.abs(slice[i].h - prev), Math.abs(slice[i].l - prev));
  }
  return sum / (slice.length - 1);
}

function stdev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** K-means 1D — regroupe les prix récents en clusters de support/résistance. */
function kmeans1d(values: number[], k = 4, iterations = 14): Cluster[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  let centroids = Array.from({ length: k }, (_, i) => min + (span * (i + 0.5)) / k);
  let assignment = new Array<number>(values.length).fill(0);
  for (let iter = 0; iter < iterations; iter += 1) {
    assignment = values.map((v) => {
      let best = 0;
      let bestDist = Infinity;
      centroids.forEach((c, idx) => {
        const d = Math.abs(v - c);
        if (d < bestDist) {
          bestDist = d;
          best = idx;
        }
      });
      return best;
    });
    const next = centroids.map((c, idx) => {
      const members = values.filter((_, i) => assignment[i] === idx);
      return members.length ? members.reduce((a, b) => a + b, 0) / members.length : c;
    });
    const moved = next.some((c, i) => Math.abs(c - centroids[i]) > span * 1e-6);
    centroids = next;
    if (!moved) break;
  }
  return centroids
    .map((centroid, idx) => ({
      centroid,
      size: assignment.filter((a) => a === idx).length,
      dominant: false,
    }))
    .sort((a, b) => b.size - a.size)
    .map((c, idx) => ({ ...c, dominant: idx === 0 }));
}

function buildIndicators(candles: Candle[]): Indicators {
  const closes = candles.map((c) => c.c);
  const price = closes[closes.length - 1] ?? 0;
  const maFast = sma(closes, 3);
  const maSlow = sma(closes, 21);
  const ema12 = ema(closes.slice(-40), 12);
  const ema26 = ema(closes.slice(-60), 26);
  const macd = ema12 - ema26;
  const macdSignal = macd * 0.85;
  const rsiValue = rsi(closes, 14);
  const volume = candles[candles.length - 1]?.v ?? 0;
  const volumeAvg =
    candles.slice(-20).reduce((a, c) => a + c.v, 0) / Math.max(1, Math.min(20, candles.length));
  const bbPeriod = Math.min(20, Math.max(5, closes.length));
  const bbBasis = sma(closes, bbPeriod);
  const bbDev = stdev(closes.slice(-bbPeriod)) * 2;
  const lookback = Math.min(24, closes.length - 1);
  const refPrice = closes[Math.max(0, closes.length - 1 - lookback)] ?? price;
  const momentumPct = refPrice ? ((price - refPrice) / refPrice) * 100 : 0;
  const atrValue = atr(candles, 14);

  return {
    ma7: sma(closes, 7),
    maFast,
    maSlow,
    rsi: rsiValue,
    momentum: 50 + Math.tanh(momentumPct / 0.35) * 50,
    momentumPct,
    volume,
    volumeAvg,
    volumeRatio: volumeAvg ? volume / volumeAvg : 1,
    atr: atrValue,
    volatility: price ? (atrValue / price) * 100 : 0,
    ema12,
    ema26,
    macd,
    macdSignal,
    macdHist: macd - macdSignal,
    bbUpper: bbBasis + bbDev,
    bbLower: bbBasis - bbDev,
    bbPosition: bbDev ? Math.max(-1.4, Math.min(1.4, (price - bbBasis) / bbDev)) : 0,
    changePct: momentumPct,
  };
}

function buildPrediction(
  candles: Candle[],
  price: number,
  indicators: Indicators,
  intervalSec: number,
  horizonSec: number,
): Prediction {
  const trendRaw = indicators.maSlow ? (indicators.maFast - indicators.maSlow) / indicators.maSlow : 0;
  const trend = Math.tanh(trendRaw * 900);
  const momentum = Math.tanh(indicators.momentumPct / 0.3);
  const macdScore = Math.tanh((indicators.macdHist / (price || 1)) * 2500);
  const bandScore = -Math.tanh(indicators.bbPosition * 0.9);
  const rsiRaw = (indicators.rsi - 50) / 50;
  const rsiScore = indicators.rsi > 78 ? -Math.abs(rsiRaw) : indicators.rsi < 22 ? Math.abs(rsiRaw) : rsiRaw;
  const volumeAmplifier = indicators.volumeRatio > 1.4 ? 1.25 : indicators.volumeRatio < 0.6 ? 0.7 : 1;

  const score = Math.max(
    -1,
    Math.min(
      1,
      (trend * 0.34 + momentum * 0.24 + macdScore * 0.16 + rsiScore * 0.14 + bandScore * 0.12) *
        volumeAmplifier,
    ),
  );

  const direction: "HAUSSE" | "BAISSE" = score >= 0 ? "HAUSSE" : "BAISSE";
  const confidence = Math.round(Math.min(97, Math.max(52, 52 + Math.abs(score) * 45)) * 10) / 10;

  const sigmaPerSec = intervalSec > 0 ? indicators.atr / Math.sqrt(intervalSec) : indicators.atr;
  const expectedMove = sigmaPerSec * Math.sqrt(horizonSec) * (0.55 + Math.abs(score) * 0.75);
  const expectedMovePct = price ? (expectedMove / price) * 100 : 0;
  const target = price * (1 + (direction === "HAUSSE" ? 1 : -1) * (expectedMove / price));

  const fmt = (v: number) =>
    new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

  const reasons: Prediction["reasons"] = [
    {
      name: "RSI (14)",
      value: fmt(indicators.rsi),
      reading:
        indicators.rsi > 78
          ? "Surachat — pression de repli"
          : indicators.rsi < 22
            ? "Survente — rebond probable"
            : indicators.rsi > 55
              ? "Acheteurs dominants"
              : indicators.rsi < 45
                ? "Vendeurs dominants"
                : "Zone neutre",
      tone: indicators.rsi > 55 ? "up" : indicators.rsi < 45 ? "down" : "flat",
    },
    {
      name: "MOMENTUM",
      value: `${fmt(indicators.momentum)} %`,
      reading:
        indicators.momentum > 62
          ? "Accélération haussière"
          : indicators.momentum < 38
            ? "Accélération baissière"
            : "Momentum plat",
      tone: indicators.momentum > 62 ? "up" : indicators.momentum < 38 ? "down" : "flat",
    },
    {
      name: "MA RAPIDE / MA LENTE",
      value: `${fmt(indicators.maFast)} / ${fmt(indicators.maSlow)}`,
      reading: indicators.maFast > indicators.maSlow ? "Croisement haussier" : "Croisement baissier",
      tone: indicators.maFast > indicators.maSlow ? "up" : "down",
    },
    {
      name: "MACD",
      value: fmt(indicators.macdHist),
      reading: indicators.macdHist > 0 ? "Histogramme positif" : "Histogramme négatif",
      tone: indicators.macdHist > 0 ? "up" : "down",
    },
    {
      name: "VOLUME",
      value: fmt(indicators.volume),
      reading:
        indicators.volumeRatio > 1.4
          ? "Sur-volume — signal renforcé"
          : indicators.volumeRatio < 0.6
            ? "Volume faible — signal affaibli"
            : "Volume normal",
      tone: indicators.volumeRatio > 1.4 ? "up" : "flat",
    },
    {
      name: "BANDE DE BOLLINGER",
      value: `${fmt(indicators.bbPosition * 100)} %`,
      reading:
        indicators.bbPosition > 0.85
          ? "Prix sur la bande haute"
          : indicators.bbPosition < -0.85
            ? "Prix sur la bande basse"
            : "Prix dans la bande",
      tone: indicators.bbPosition > 0.85 ? "down" : indicators.bbPosition < -0.85 ? "up" : "flat",
    },
    {
      name: "VOLATILITÉ (ATR)",
      value: `${fmt(indicators.volatility)} %`,
      reading: indicators.volatility > 0.12 ? "Volatilité élevée — levier à réduire" : "Volatilité maîtrisée",
      tone: indicators.volatility > 0.12 ? "down" : "flat",
    },
  ];

  return {
    direction,
    confidence,
    target,
    targetChangePct: price ? ((target - price) / price) * 100 : 0,
    horizonSec,
    expectedMovePct,
    score,
    reasons,
  };
}

/* ------------------------------------------------------------------ */
/* Snapshot                                                            */
/* ------------------------------------------------------------------ */

const snapshotCache = new Map<string, { at: number; snapshot: MarketSnapshot }>();

export async function getSnapshot(
  symbol = "BTCUSDT",
  intervalKey: IntervalKey = "1s",
  limit = 120,
): Promise<MarketSnapshot> {
  const interval = INTERVALS.find((i) => i.key === intervalKey) ?? INTERVALS[0];
  const ttlMs = Math.max(700, Math.min(interval.seconds * 1000, 5000));
  const cacheKey = `${symbol}:${interval.key}:${limit}`;
  const cached = snapshotCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.at < ttlMs) return cached.snapshot;

  let candles: Candle[] = [];
  let source: MarketSnapshot["source"] = "binance";

  if (interval.seconds < 60) {
    const needed = Math.min(1000, interval.seconds * limit + interval.seconds);
    const raw = await fetchBinanceKlines(symbol, "1s", needed);
    if (raw && raw.length > 20) {
      candles = aggregate(raw, interval.seconds);
    } else {
      candles = aggregate(syntheticOneSecondCandles(symbol, needed + 5, now), interval.seconds);
      source = "simulated";
    }
  } else {
    const raw = await fetchBinanceKlines(symbol, interval.key, limit);
    if (raw && raw.length > 10) {
      candles = raw;
    } else {
      candles = aggregate(
        syntheticOneSecondCandles(symbol, interval.seconds * limit, now),
        interval.seconds,
      );
      source = "simulated";
    }
  }

  candles = candles.slice(-limit);
  const last = candles[candles.length - 1];
  const price = last?.c ?? simulatedPriceAt(symbol, now);
  const indicators = buildIndicators(candles);
  const clusters = kmeans1d(candles.slice(-80).map((c) => c.c), 4);
  const prediction = buildPrediction(candles, price, indicators, interval.seconds, 30);

  const dayAgoSec = Math.floor(now / 1000) - 86400;
  const dayAgoPrice = interval.seconds >= 60 ? (candles[0]?.o ?? price) : simulatedPriceAt(symbol, dayAgoSec * 1000);
  const change24hPct = dayAgoPrice ? ((price - dayAgoPrice) / dayAgoPrice) * 100 : 0;

  const snapshot: MarketSnapshot = {
    symbol,
    interval: interval.key,
    price,
    change24hPct,
    high24h: Math.max(...candles.map((c) => c.h)),
    low24h: Math.min(...candles.map((c) => c.l)),
    candles,
    indicators,
    clusters,
    prediction,
    source,
    updatedAt: now,
    nextBucketAt: Math.ceil(now / (interval.seconds * 1000)) * interval.seconds * 1000,
  };

  snapshotCache.set(cacheKey, { at: now, snapshot });
  return snapshot;
}

type Ticker = { lastPrice: string; priceChangePercent: string; highPrice: string; lowPrice: string; volume: string };

/** Liste des marchés avec prix, variation 24 h et volume. */
export async function getMarkets(): Promise<MarketTicker[]> {
  const results = await Promise.all(
    MARKETS.map(async (market) => {
      try {
        const json = await fetchBinance(`/api/v3/ticker/24hr?symbol=${market.symbol}`);
        const ticker = json as Ticker | null;
        if (ticker && Number.isFinite(Number(ticker.lastPrice))) {
          return {
            symbol: market.symbol,
            label: market.label,
            name: market.name,
            price: Number(ticker.lastPrice),
            change24hPct: Number(ticker.priceChangePercent) || 0,
            high24h: Number(ticker.highPrice) || 0,
            low24h: Number(ticker.lowPrice) || 0,
            volume: Number(ticker.volume) || 0,
            source: "binance" as const,
          };
        }
      } catch {
        // repli ci-dessous
      }
      const snapshot = await getSnapshot(market.symbol, "5s", 60);
      return {
        symbol: market.symbol,
        label: market.label,
        name: market.name,
        price: snapshot.price,
        change24hPct: snapshot.change24hPct,
        high24h: snapshot.high24h,
        low24h: snapshot.low24h,
        volume: 0,
        source: snapshot.source,
      };
    }),
  );
  return results;
}

/** Prix spot instantané d'un marché (ouverture / clôture des positions). */
export async function getSpotPrice(
  symbol = "BTCUSDT",
): Promise<{ price: number; source: MarketSnapshot["source"] }> {
  const raw = await fetchBinanceKlines(symbol, "1s", 2);
  if (raw && raw.length > 0) return { price: raw[raw.length - 1].c, source: "binance" };
  return { price: simulatedPriceAt(symbol, Date.now()), source: "simulated" };
}

export function formatUsd(value: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}
