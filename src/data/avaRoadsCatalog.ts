import rawMaps from './albionMapsDb.json';
import rawWorldGraph from './albionWorldGraph.json';
import type {
  AlbionMapCounts,
  AlbionMapEntry,
  CatalogRoadEntry,
  HuntLog,
  MappedZone,
  PortalConnection,
  ZoneKind,
  ZoneTier,
} from '../types/ava';

export interface WorldGraphNode {
  name: string;
  mapType: AlbionMapEntry['mapType'];
  tier: number;
  neighbors: string[];
  hub?: 'portal_city' | 'rest' | 'caerleon' | 'royal_city' | 'passage' | 'cross';
  pos?: [number, number];
}

export const WORLD_GRAPH_NODES: WorldGraphNode[] = rawWorldGraph as WorldGraphNode[];

function deriveWorldCategory(node: WorldGraphNode): string | undefined {
  if (node.hub === 'caerleon') return 'Caerleon RC';
  if (node.hub === 'portal_city') return node.name;
  if (node.hub === 'rest') return node.name;
  if (node.hub === 'royal_city') return `${node.name} RC`;
  if (node.hub === 'passage') {
    return node.mapType === 'outlands' ? 'Blackzone Passage' : 'Royal Passage';
  }
  if (node.hub === 'cross') return 'Starter Cross';
  if (node.mapType === 'outlands') return 'Outlands';
  return undefined;
}

const baseMaps: AlbionMapEntry[] = rawMaps as AlbionMapEntry[];
const baseNamesLower = new Set(baseMaps.map((m) => m.mapName.toLowerCase()));

const extraWorldEntries: AlbionMapEntry[] = WORLD_GRAPH_NODES.filter(
  (node) => !baseNamesLower.has(node.name.toLowerCase())
).map((node) => ({
  mapID: node.name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, ''),
  mapName: node.name,
  mapType: node.mapType,
  tier: node.tier,
  category: deriveWorldCategory(node),
}));

export const ALL_ALBION_MAPS: AlbionMapEntry[] = [...baseMaps, ...extraWorldEntries];

export const MAP_BY_ID = new Map<string, AlbionMapEntry>(
  ALL_ALBION_MAPS.map((m) => [m.mapID.toLowerCase(), m])
);

export const MAP_BY_NAME = new Map<string, AlbionMapEntry>(
  ALL_ALBION_MAPS.map((m) => [m.mapName.toLowerCase(), m])
);

const ZERO_COUNTS: AlbionMapCounts = {
  largeGold: 0,
  smallGold: 0,
  blue: 0,
  green: 0,
  dungeon: 0,
  fiber: 0,
  hide: 0,
  ore: 0,
  wood: 0,
  stone: 0,
};

export function getAlbionMapCounts(
  entry?: AlbionMapEntry | null,
  fallbackName?: string
): AlbionMapCounts {
  if (entry?.counts) {
    return entry.counts;
  }
  const summary = (entry?.albionMapsSummary ?? '').toLowerCase();
  const largeMatch = summary.match(/(\d+)\s+large\s+gold\s+chests?/);
  const smallMatch = summary.match(/(\d+)\s+small\s+gold\s+chests?/);
  const rareMatch = summary.match(/(\d+)\s+rare\s+chests?/);
  const nameLower = (entry?.mapName ?? fallbackName ?? '').toLowerCase();
  const hasGoldFlag =
    Boolean(entry?.knownFeatures?.includes('largeGoldChest')) ||
    nameLower.endsWith('un') ||
    Boolean(largeMatch) ||
    Boolean(smallMatch);

  let largeGold = largeMatch ? parseInt(largeMatch[1], 10) : 0;
  const smallGold = smallMatch ? parseInt(smallMatch[1], 10) : 0;
  if (largeGold === 0 && hasGoldFlag && smallGold === 0) {
    largeGold = rareMatch ? parseInt(rareMatch[1], 10) : 1;
  }

  return {
    ...ZERO_COUNTS,
    largeGold,
    smallGold,
    blue: entry?.knownFeatures?.includes('largeBlueChest') ? 1 : 0,
    green: entry?.knownFeatures?.includes('largeGreenChest') ? 1 : 0,
    fiber: entry?.knownFeatures?.includes('cotton') ? 1 : 0,
    hide: entry?.knownFeatures?.includes('hide') ? 1 : 0,
    ore: entry?.knownFeatures?.includes('ore') ? 1 : 0,
    wood: entry?.knownFeatures?.includes('logs') ? 1 : 0,
    stone: entry?.knownFeatures?.includes('rock') ? 1 : 0,
  };
}

export function getGoldChestCounts(
  entry?: AlbionMapEntry | null,
  fallbackName?: string
): { largeGold: number; smallGold: number } {
  const c = getAlbionMapCounts(entry, fallbackName);
  return { largeGold: c.largeGold, smallGold: c.smallGold };
}

export function formatTierFromDb(entry: AlbionMapEntry): ZoneTier {
  if (entry.mapName.toLowerCase() === 'brecilien') return 'Brecilien';
  if (entry.mapType === 'roads') {
    const t = Math.max(4, Math.min(8, entry.tier || 6));
    return `T${t}` as ZoneTier;
  }
  if (entry.mapType === 'outlands') return 'BZ';
  if (
    entry.mapType === 'royalBlue' ||
    entry.mapType === 'royalYellow' ||
    entry.mapType === 'royalRed'
  ) {
    return `T${Math.max(1, Math.min(8, entry.tier || 4))}` as ZoneTier;
  }
  return 'Royal';
}

export function deriveZoneKindFromDb(entry: AlbionMapEntry): ZoneKind {
  if (entry.mapType !== 'roads') return 'portal_city';
  const c = getAlbionMapCounts(entry);
  if (c.largeGold > 0 || c.smallGold > 0 || entry.mapName.toLowerCase().endsWith('un')) {
    return 'gold_chest';
  }
  if (entry.isRoadsHideout || entry.mapShape === 'rest' || entry.roadConnectionType === 'HO') {
    return 'rest';
  }
  if (c.blue > 0) return 'blue_chest';
  if (c.green > 0) return 'green_chest';
  if (c.fiber + c.hide + c.ore + c.wood + c.stone > 0) return 'resource';
  return 'standard';
}

export const AVA_ROADS_CATALOG: CatalogRoadEntry[] = ALL_ALBION_MAPS.filter(
  (m) => m.mapType === 'roads'
)
  .map((m): CatalogRoadEntry => {
    const kind = deriveZoneKindFromDb(m);
    const tier = formatTierFromDb(m);
    const counts = getAlbionMapCounts(m);

    const chestParts: string[] = [];
    if (counts.largeGold > 0) chestParts.push(`${counts.largeGold}L Gold`);
    if (counts.smallGold > 0) chestParts.push(`${counts.smallGold}S Gold`);
    if (counts.blue > 0) chestParts.push(`${counts.blue} Blue`);
    if (counts.green > 0) chestParts.push(`${counts.green} Green`);

    const resParts: string[] = [];
    if (counts.fiber > 0) resParts.push(`Fiber ×${counts.fiber}`);
    if (counts.ore > 0) resParts.push(`Ore ×${counts.ore}`);
    if (counts.hide > 0) resParts.push(`Hide ×${counts.hide}`);
    if (counts.wood > 0) resParts.push(`Wood ×${counts.wood}`);
    if (counts.stone > 0) resParts.push(`Stone ×${counts.stone}`);

    const chestLabel =
      chestParts.length > 0
        ? chestParts.join(' · ')
        : kind === 'rest'
        ? 'Hideout Rest'
        : 'Ava Road';

    const partySize =
      counts.largeGold > 0
        ? '7 Players (7-slot)'
        : counts.blue > 0
        ? '5–7 Players'
        : counts.green > 0
        ? '1–3 Solo'
        : 'Transit';

    const notes = m.albionMapsSummary || `${tier} ${m.roadConnectionType ?? 'Ava'} road`;

    return {
      mapID: m.mapID,
      name: m.mapName,
      tier,
      mapType: m.mapType,
      zoneKind: kind,
      chestCountLabel: chestLabel,
      partySize,
      resourceFocus: resParts.length > 0 ? resParts.join(', ') : 'No Gathering',
      mapShape: (m.mapShape ?? 'road').toUpperCase(),
      socketCount: m.socketCount ?? 0,
      largeSocketCount: m.largeSocketCount ?? 0,
      smallSocketCount: m.smallSocketCount ?? 0,
      knownFeatures: m.knownFeatures ?? [],
      counts,
      roadConnectionType: m.roadConnectionType,
      avgRespawnMins: counts.largeGold > 0 || counts.smallGold > 0 ? 15 : 25,
      notes,
    };
  })
  .sort((a, b) => {
    const aScore = (a.counts?.largeGold ?? 0) * 10 + (a.counts?.smallGold ?? 0) * 4 + (a.counts?.green ?? 0);
    const bScore = (b.counts?.largeGold ?? 0) * 10 + (b.counts?.smallGold ?? 0) * 4 + (b.counts?.green ?? 0);
    if (aScore !== bScore) return bScore - aScore;
    return a.name.localeCompare(b.name);
  });

/**
 * Clean starting canvas: ONLY Brecilien (Home staging hub), zero demo clutter.
 */
export function createStarterExpeditionData(nowMs: number, actorId: string): {
  zones: MappedZone[];
  portals: PortalConnection[];
  logs: HuntLog[];
} {
  const zones: MappedZone[] = [
    {
      id: 'zone-brecilien',
      name: 'Brecilien',
      tier: 'Brecilien',
      zoneKind: 'portal_city',
      chestStatus: 'none',
      chestRespawnMs: 0,
      powerCore: 'none',
      crystalCreature: false,
      redsCount: 0,
      x: 520,
      y: 420,
      rotation: 0,
      isHome: true,
      features: { lastUpdatedAt: nowMs },
      notes: 'Brecilien home staging portal',
      createdBy: actorId,
      updatedBy: actorId,
    },
  ];

  return { zones, portals: [], logs: [] };
}
