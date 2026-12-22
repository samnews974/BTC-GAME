"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Candle, MarketSnapshot } from "@/lib/market";
import { fmtCompact, fmtPrice, fmtTime } from "@/lib/format";

type Props = {
  snapshot: MarketSnapshot | null;
  pendingEntry: number | null;
  pendingSide: "rise" | "fall" | null;
  marketLabel: string;
  height?: number;
};

const UP = "#26fab0";
const DOWN = "#ff4d6d";
const MA = "#c8d0dc";
const GRID = "rgba(255,255,255,0.055)";
const TEXT = "rgba(255,255,255,0.4)";

type HoverState = { x: number; y: number; index: number } | null;

export default function PriceChart({
  snapshot,
  pendingEntry,
  pendingSide,
  marketLabel,
  height = 400,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: height });
  const [hover, setHover] = useState<HoverState>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, []);

  const ma7Series = useMemo(() => {
    if (!snapshot) return [] as number[];
    const closes = snapshot.candles.map((c) => c.c);
    return closes.map((_, i) => {
      const slice = closes.slice(Math.max(0, i - 6), i + 1);
      return slice.reduce((a, b) => a + b, 0) / slice.length;
    });
  }, [snapshot]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !snapshot || size.w < 20 || size.h < 20) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(size.w * dpr);
    canvas.height = Math.floor(size.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const candles = snapshot.candles;
    if (candles.length < 2) return;

    const padLeft = 10;
    const padRight = 82;
    const padTop = 16;
    const axisH = 22;
    const volumeH = 54;
    const plotW = size.w - padLeft - padRight;
    const priceH = size.h - padTop - axisH - volumeH;
    const volumeTop = padTop + priceH + 10;

    const values = candles.flatMap((c) => [c.h, c.l]).concat(ma7Series);
    if (snapshot.prediction.target > 0) values.push(snapshot.prediction.target);
    if (pendingEntry) values.push(pendingEntry);
    let min = Math.min(...values);
    let max = Math.max(...values);
    const spread = max - min || max * 0.001;
    min -= spread * 0.14;
    max += spread * 0.14;

    const yOf = (price: number) => padTop + ((max - price) / (max - min)) * priceH;
    const xOf = (i: number) => padLeft + (i / (candles.length - 1)) * plotW;

    ctx.font = "10px ui-monospace, monospace";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 5; i += 1) {
      const y = padTop + (priceH / 5) * i;
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.fillStyle = TEXT;
      ctx.textAlign = "left";
      ctx.fillText(fmtPrice(max - ((max - min) / 5) * i), padLeft + plotW + 8, y);
    }

    ctx.textAlign = "center";
    const step = Math.max(1, Math.floor(candles.length / 7));
    for (let i = 0; i < candles.length; i += step) {
      const x = xOf(i);
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + priceH);
      ctx.stroke();
      ctx.fillStyle = TEXT;
      ctx.fillText(fmtTime(candles[i].t), x, size.h - axisH / 2);
    }

    const maxVol = Math.max(...candles.map((c) => c.v)) || 1;
    const barW = Math.max(1.5, (plotW / candles.length) * 0.66);
    candles.forEach((candle, i) => {
      const h = (candle.v / maxVol) * (volumeH - 8);
      ctx.fillStyle = candle.c >= candle.o ? "rgba(38,250,176,0.30)" : "rgba(255,77,109,0.30)";
      ctx.fillRect(xOf(i) - barW / 2, volumeTop + (volumeH - 8 - h), barW, h);
    });
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.textAlign = "left";
    ctx.fillText(`VOL max ${fmtCompact(maxVol)}`, padLeft + 4, volumeTop + 4);

    candles.forEach((candle, i) => {
      const x = xOf(i);
      const color = candle.c >= candle.o ? UP : DOWN;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, yOf(candle.h));
      ctx.lineTo(x, yOf(candle.l));
      ctx.stroke();
      const yOpen = yOf(candle.o);
      const yClose = yOf(candle.c);
      const top = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillRect(x - barW / 2, top, barW, bodyH);
    });

    ctx.strokeStyle = MA;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ma7Series.forEach((value, i) => {
      const x = xOf(i);
      const y = yOf(value);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = "rgba(200,208,220,0.75)";
    ctx.textAlign = "left";
    ctx.fillText("MA 7", padLeft + 4, padTop + 8);

    const target = snapshot.prediction.target;
    if (target > 0) {
      const y = yOf(target);
      const color = snapshot.prediction.direction === "HAUSSE" ? UP : DOWN;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = color;
      ctx.textAlign = "left";
      ctx.fillText(`CIBLE 30 s ${fmtPrice(target)}`, padLeft + 6, y - 9);
    }

    if (pendingEntry) {
      const y = yOf(pendingEntry);
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = "rgba(242,244,247,0.75)";
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "rgba(242,244,247,0.9)";
      ctx.textAlign = "left";
      ctx.fillText(`ENTRÉE ${fmtPrice(pendingEntry)}`, padLeft + 6, y + 11);
    }

    const last = candles[candles.length - 1];
    const lastY = yOf(last.c);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.beginPath();
    ctx.moveTo(padLeft, lastY);
    ctx.lineTo(padLeft + plotW, lastY);
    ctx.stroke();
    ctx.restore();
    const label = fmtPrice(last.c);
    ctx.font = "10px ui-monospace, monospace";
    const labelW = ctx.measureText(label).width + 12;
    ctx.fillStyle = last.c >= last.o ? UP : DOWN;
    ctx.fillRect(padLeft + plotW + 3, lastY - 8, labelW, 16);
    ctx.fillStyle = "#08090b";
    ctx.textAlign = "left";
    ctx.fillText(label, padLeft + plotW + 9, lastY);

    if (hover) {
      const x = Math.min(padLeft + plotW, Math.max(padLeft, hover.x));
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(242,244,247,0.45)";
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + priceH);
      ctx.moveTo(padLeft, hover.y);
      ctx.lineTo(padLeft + plotW, hover.y);
      ctx.stroke();
      ctx.restore();
    }
  }, [snapshot, size, ma7Series, hover, pendingEntry, pendingSide]);

  const hoveredCandle: Candle | null =
    snapshot && hover && snapshot.candles[hover.index] ? snapshot.candles[hover.index] : null;

  return (
    <div
      ref={wrapRef}
      className="relative h-[260px] w-full overflow-hidden rounded-b-xl bg-[#0b0d10] sm:h-[320px] lg:h-[400px]"
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const candles = snapshot?.candles.length ?? 0;
        if (!candles) return;
        const plotW = rect.width - 92;
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left - 10) / plotW));
        setHover({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          index: Math.round(ratio * (candles - 1)),
        });
      }}
      onMouseLeave={() => setHover(null)}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      {hoveredCandle ? (
        <div
          className="pointer-events-none absolute top-3 rounded-lg border border-line bg-[#101215]/95 px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-muted"
          style={{ left: Math.min(size.w - 120, Math.max(12, (hover?.x ?? 0) + 14)) }}
        >
          <div className="text-[#f2f4f7]">{fmtTime(hoveredCandle.t)}</div>
          <div>O {fmtPrice(hoveredCandle.o)}</div>
          <div>H {fmtPrice(hoveredCandle.h)}</div>
          <div>B {fmtPrice(hoveredCandle.l)}</div>
          <div>C {fmtPrice(hoveredCandle.c)}</div>
          <div className={hoveredCandle.c >= hoveredCandle.o ? "text-mint" : "text-danger"}>
            VOL {fmtCompact(hoveredCandle.v)}
          </div>
        </div>
      ) : null}
      <span className="absolute bottom-1.5 right-3 text-[10px] tracking-wider text-muted/70 uppercase">
        {marketLabel} · index 1001x
      </span>
    </div>
  );
}
