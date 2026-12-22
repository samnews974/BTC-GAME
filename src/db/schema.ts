import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Portefeuilles connectés (wallet Web3 réel ou wallet de démo simulé).
 */
export const wallets = pgTable("wallets", {
  id: serial("id").primaryKey(),
  address: text("address").notNull().unique(),
  label: text("label").notNull().default("Wallet"),
  network: text("network").notNull().default("demo"),
  balance: doublePrecision("balance").notNull().default(10000),
  totalPnl: doublePrecision("total_pnl").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  losses: integer("losses").notNull().default(0),
  isDemo: boolean("is_demo").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Positions Rise / Fall (options à durée fixe avec levier).
 */
export const positions = pgTable(
  "positions",
  {
    id: serial("id").primaryKey(),
    walletId: integer("wallet_id")
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull().default("BTCUSDT"),
    side: text("side").notNull(), // rise | fall
    collateral: doublePrecision("collateral").notNull(),
    leverage: integer("leverage").notNull().default(1),
    durationSec: integer("duration_sec").notNull(),
    entryPrice: doublePrecision("entry_price").notNull(),
    exitPrice: doublePrecision("exit_price"),
    grossPnl: doublePrecision("gross_pnl"),
    fee: doublePrecision("fee").notNull().default(0),
    netPnl: doublePrecision("net_pnl"),
    profitCapped: boolean("profit_capped").notNull().default(false),
    liquidated: boolean("liquidated").notNull().default(false),
    status: text("status").notNull().default("open"), // open | won | lost | liquidated
    closeReason: text("close_reason"), // expiry | manual | liquidation
    confidenceAtEntry: doublePrecision("confidence_at_entry"),
    predictionAtEntry: text("prediction_at_entry"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => [
    index("positions_wallet_status_idx").on(table.walletId, table.status),
    index("positions_expiry_idx").on(table.status, table.expiresAt),
  ],
);

/**
 * Journal des signaux produits par le moteur de prédiction.
 */
export const signals = pgTable("signals", {
  id: serial("id").primaryKey(),
  symbol: text("symbol").notNull().default("BTCUSDT"),
  price: doublePrecision("price").notNull(),
  direction: text("direction").notNull(),
  confidence: doublePrecision("confidence").notNull(),
  target: doublePrecision("target").notNull(),
  horizonSec: integer("horizon_sec").notNull().default(30),
  rsi: doublePrecision("rsi").notNull(),
  momentum: doublePrecision("momentum").notNull(),
  ma7: doublePrecision("ma7").notNull(),
  volume: doublePrecision("volume").notNull(),
  source: text("source").notNull().default("binance"),
  resolvedPrice: doublePrecision("resolved_price"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  hit: boolean("hit"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Wallet = typeof wallets.$inferSelect;
export type Position = typeof positions.$inferSelect;
export type Signal = typeof signals.$inferSelect;
