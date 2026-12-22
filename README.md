# 1001x · DEGEN — Terminal de perpétuels BTC/USDT

Reproduction de l'interface **Strike Finance / 1001x** (mode dégen) : graphique temps réel,
moteur de prédiction à 30 s, et ticket d'ordre avec levier jusqu'à **1000×**, collatéral
1–50 $, gain plafonné à 10×, frais 5 % sur profit et liquidation à 2 % du collatéral.

Front **Next.js 16 (App Router)** + **PostgreSQL** via **Drizzle ORM**.

---

## 1. Lancer l'application

### Prérequis

- Node.js ≥ 20
- une instance PostgreSQL joignable via `DATABASE_URL` (déjà fournie dans `.env` du sandbox :
  `postgresql://postgres:postgres@127.0.0.1:5432/app_db`)

### Installation

```bash
npm install
npx drizzle-kit push      # crée les tables wallets / positions / signals
```

### Mode développement (hot reload)

```bash
npm run dev
# → http://localhost:3000
```

### Mode production

```bash
npm run build             # build de production
npm start                 # sert le build sur http://localhost:3000
```

### Commandes utiles

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement |
| `npm run build` | build de production (compile + typecheck) |
| `npm start` | lance le build de production |
| `npm run typecheck` | vérifie les types sans build |
| `npx drizzle-kit push` | applique le schéma en base |
| `npx drizzle-kit studio` | interface d'administration de la base |

### Endpoints API

| Route | Rôle |
| --- | --- |
| `GET /api/health` | santé du service + base |
| `GET /api/market?symbol=BTCUSDT&interval=1s&limit=140` | bougies, indicateurs, prédiction |
| `GET /api/markets` | liste des marchés (prix, variation 24 h) |
| `GET /api/wallets` | portefeuilles |
| `POST /api/wallets` | `connect` / `fund` / `reset` |
| `GET /api/positions?walletId=1` | positions + historique + stats (règle les échéances) |
| `POST /api/positions` | ouvre une position (1 par marché) |
| `POST /api/positions/close` | clôture manuelle (après 5 s) |
| `GET /api/signals` | journal des signaux + précision du moteur |

---

## 2. Mise en ligne (version « HTML online »)

Le projet est une application **fullstack** (pages + API + base de données) : il ne peut pas
être réduit à un simple fichier HTML statique **si l'on veut du trading réel persisté**.
Trois options, de la plus simple à la plus autonome :

### Option A — hébergement complet managé (recommandé)

Dépôt Git → import sur l'un de ces hébergeurs (détection automatique de Next.js) :

- **Vercel** (créateur de Next.js) — `vercel --prod`
- **Railway**, **Render**, **Fly.io** — `npm run build && npm start`

Puis :

1. Créer une base PostgreSQL managée : **Neon**, **Supabase**, **Railway PostgreSQL**…
2. Renseigner la variable d'environnement `DATABASE_URL` dans les *Settings → Environment*.
3. Lancer `npx drizzle-kit push` une fois (ou au premier démarrage) pour créer les tables.
4. Déployer. Aucune modification de code nécessaire.

### Option B — front statique + API ailleurs

Si l'on veut uniquement un **fichier HTML autonome** (démo sans persistance) :

```bash
# next.config.ts → output: "export", puis :
npm run build        # génère out/ : HTML + CSS + JS autonomes
```

`out/` se dépose tel quel sur **Cloudflare Pages**, **Netlify**, **GitHub Pages** ou n'importe
quel serveur de fichiers (FTP, S3, `python -m http.server`).
**Contrepartie** : les routes `/api/*` disparaissent — le flux de marché, les prédictions et
les positions doivent alors venir d'un autre backend (fetch côté navigateur vers une API
déployée séparément) ou être simulés.

### Option C — tout-en-un avec base intégrée

Docker + un service managé (Railway/Render) avec PostgreSQL attaché : c'est l'option A avec
une base sur le même service, la plus simple à maintenir.

### Variables d'environnement

| Variable | Rôle |
| --- | --- |
| `DATABASE_URL` | chaîne de connexion PostgreSQL (obligatoire) |

---

## 3. Règles du produit (fidèles à la doc officielle 1001x)

```
size     = collatéral × levier
d        = mouvement_en_faveur − 0,00002      (les 0,002 % premiers ne paient rien)
profit   = 0,97 × size × d² / (d + c)         c ≈ 0,000273
profit   ≤ 10 × collatéral                    (plafond : clôture automatique)
fee      = 5 % × profit
payout   = collatéral + profit − fee

loss     = size × mouvement_défavorable
liquidation : collatéral − loss − 2 % × collatéral ≤ 0   →  payout = 0
mouvement de liquidation = (1 − 0,02) / levier
                           → 0,098 % en 1000× · 0,196 % en 500×
```

Contraintes : 1 position ouverte par marché, clôture manuelle après 5 s, durée max 24 h,
frais d'ouverture / clôture / funding nuls.

---

## 4. Structure du projet

```
src/
├── app/
│   ├── page.tsx                 # page unique (serveur) → <Dashboard />
│   ├── layout.tsx               # métadonnées + lang fr
│   ├── globals.css              # thème (menthe #26FAB0, fond #08090B)
│   └── api/                     # market, markets, wallets, positions, signals, health
├── components/
│   ├── dashboard.tsx            # orchestration + layout responsive
│   ├── price-chart.tsx          # graphique canvas (bougies, MA 7, cible, curseur)
│   ├── trade.tsx                # ticket d'ordre, positions, historique, wallet
│   ├── panels.tsx               # rail marchés, prédiction, jauge, tables, signaux
│   ├── logo.tsx                 # marque SVG
│   └── gauge.tsx                # (ancienne jauge, remplacée par GaugeCard)
├── lib/
│   ├── rules.ts                 # mathématiques 1001x (pur, partagé client/serveur)
│   ├── market.ts                # flux Binance + repli simulé, indicateurs, prédiction
│   ├── trading.ts               # persistance : positions, portefeuilles, règlement
│   ├── intervals.ts             # timeframes
│   ├── format.ts                # formatage FR
│   └── wallet-client.ts         # connexion EIP-1193 (MetaMask…)
└── db/
    ├── schema.ts                # tables Drizzle : wallets, positions, signals
    └── index.ts                 # pool pg
```

## 5. Design mobile

- **En dessous de 1280 px** : une seule colonne réordonnée (graphique → ticket → règles),
  sélecteur de marchés en bandeau horizontal scrollable, barre de navigation fixe en bas
  (Ordre · Positions · Marchés · Signaux), graphique réduit à 260 px, tableaux à
  défilement horizontal, cibles tactiles élargies.

## 6. Avertissement

Démonstration non custodiale : soldes simulés, aucune signature de transaction réelle, aucun
fonds réel engagé. Le levier 1000× peut liquidation en moins d'une seconde de marché.
