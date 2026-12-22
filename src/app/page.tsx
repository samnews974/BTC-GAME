import Dashboard from "@/components/dashboard";
import { getOrCreateDemoWallet } from "@/lib/trading";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  // Garantit l'existence d'un portefeuille de démonstration dès le premier rendu.
  try {
    await getOrCreateDemoWallet();
  } catch (error) {
    console.error("[home] impossible de préparer le wallet démo", error);
  }

  return <Dashboard />;
}
