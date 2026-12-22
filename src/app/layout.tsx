import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "1001x · Degen — Strike-style BTC/USDT Perps",
  description:
    "Terminal de perpétuels à levier élevé : jusqu'à 1000×, collatéral 1–50 $, gain plafonné à 10×, frais 5 % sur profit, liquidation à 2 % de frais. Graphique temps réel et moteur de prédiction.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-screen bg-surface text-[#f2f4f7] antialiased">{children}</body>
    </html>
  );
}
