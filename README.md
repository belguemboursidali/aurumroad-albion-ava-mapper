# AurumRoad — Albion Online Avalonian Roads Mapper

A fast, browser-based **Albion Online Avalonian Roads (Ava Roads) mapper** for scouting, safe **transport routing**, **portal timers**, and **Golden, Green, Blue & Group Chest** tracking with your squad.

No downloads, no overlays, and no Albion account login required.

## Key Features

- **Avalonian Roads Live Map** — Build and share road connections in real time with your party using private **12-character room codes**.
- **Transport Route Finder** — Find the shortest safe route across Avalonian Roads, Royal Continent cities, Black Zone portals, and Brecilien for transport runs and roaming.
- **Chest Timers (Golden, Green, Blue & Group)** — Track chest spawns, cleared status, and respawn countdowns across every mapped road in one unified timers view.
- **Portal Expiry & Size Tracking** — Log portal size (2 / 7 / 20), remaining charges, bidirectional links, and auto-cleanup when portals expire.
- **Gathering & PvP Intel** — Record resource tiers (fiber, ore, hide, wood, stone), power cores, crystal creatures, and hostile player sightings.
- **Squad Roles & Privacy** — Pick a role (Sup, DPS, Healer, Tank) with zero personal credentials. Temporary rooms close automatically once everyone disconnects.

## Quick Start (Local)

```bash
npm install
npm run dev
```

The app runs on `http://localhost:3000`.

## Free Deployment (Render / Node.js)

1. Push this repository to GitHub.
2. Create a new **Web Service** on [Render](https://render.com) connected to this repository.
3. Configure:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `NODE_ENV=production npx tsx server.ts`
   - **Environment Variables:**
     - `NODE_ENV=production`
4. Deploy to get a clean HTTPS link you can share with your guild or squad.

> **Note:** Optional AI features require a server-side `GEMINI_API_KEY` environment variable. Leave it unset if you only need mapping, routing, and timers.

## Disclaimer

AurumRoad is an independent, fan-made companion utility for Albion Online. It is not affiliated with or endorsed by Sandbox Interactive GmbH.
