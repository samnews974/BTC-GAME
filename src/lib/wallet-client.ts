type Eip1193Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
};

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

const CHAINS: Record<string, string> = {
  "0x1": "ethereum",
  "0x38": "bnb-chain",
  "0x89": "polygon",
  "0xa": "optimism",
  "0xa4b1": "arbitrum",
  "0x2105": "base",
};

/** Tente une connexion via un injecteur EIP-1193 (MetaMask, Rabby…). */
export async function requestBrowserWallet(): Promise<{ address: string; network: string } | null> {
  if (typeof window === "undefined" || !window.ethereum) return null;
  try {
    const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as unknown;
    if (!Array.isArray(accounts) || typeof accounts[0] !== "string") return null;
    let network = "evm";
    try {
      const chainId = (await window.ethereum.request({ method: "eth_chainId" })) as unknown;
      if (typeof chainId === "string") network = CHAINS[chainId.toLowerCase()] ?? `chain ${chainId}`;
    } catch {
      // réseau par défaut
    }
    return { address: accounts[0], network };
  } catch {
    return null;
  }
}

export function hasBrowserWallet(): boolean {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}
