import {
  ALL_ALBION_MAPS,
  deriveZoneKindFromDb,
  formatTierFromDb,
  getAlbionMapCounts,
  getGoldChestCounts,
  MAP_BY_ID,
  MAP_BY_NAME,
} from '../data/avaRoadsCatalog';
import type {
  AlbionMapEntry,
  ChestTimerEntry,
  ChestTimerKind,
  DecodedAvaRoad,
  GatheringFilterResource,
  HuntFilterMode,
  MappedZone,
  PathResult,
  PathStep,
  PortalConnection,
  PortalSize,
  ServerScheduleOverride,
  ServerScheduleTier,
  ZoneKind,
  ZoneTier,
} from '../types/ava';

interface SuffixRule {
  suffix: string;
  kind: ZoneKind;
  objective: string;
  meaning: string;
  party: string;
  defaultTier: ZoneTier;
  resource: string | null;
  notes: string;
}

const SUFFIX_RULES: SuffixRule[] = [
  {
    suffix: 'un',
    kind: 'gold_chest',
    objective: 'Large Golden Chest (Elite)',
    meaning: 'Second word ends in -un (Avalonian Gold Chest Zone)',
    party: '7 Players (7-slot)',
    defaultTier: 'T8',
    resource: 'Large & Small Gold Chests',
    notes: 'High-value Ava Hunter target. Check exact Large & Small Gold Chest counts.',
  },
  {
    suffix: 'am',
    kind: 'standard',
    objective: 'Ava Connector (-am)',
    meaning: 'Second word ends in -am (Avalonian Connector)',
    party: 'Transit',
    defaultTier: 'T6',
    resource: 'Portal Link',
    notes: 'Avalonian transit corridor.',
  },
  {
    suffix: 'los',
    kind: 'standard',
    objective: 'Ava Connector (-los)',
    meaning: 'Second word ends in -los (Avalonian Connector)',
    party: 'Transit',
    defaultTier: 'T4',
    resource: 'Portal Link',
    notes: 'Avalonian transit corridor connecting Royal / Blackzone portals to deeper T8 rings.',
  },
];

const REST_TIER_PREFIXES: Record<string, { tier: ZoneTier; label: string }> = {
  qua: { tier: 'T4', label: 'Avalonian Resting Place (Hideout Zone)' },
  qii: { tier: 'T6', label: 'Avalonian Resting Place (Hideout Zone)' },
  sec: { tier: 'T6', label: 'Avalonian Resting Place (Hideout Zone)' },
  set: { tier: 'T6', label: 'Avalonian Resting Place (Hideout Zone)' },
};

const PRIME_TIME_PREFIXES: Record<string, string> = {
  vyn: '00:00–03:00 UTC',
  vynsis: '00:00–03:00 UTC',
  vyntum: '00:00–03:00 UTC',
  vyntis: '00:00–03:00 UTC',
  ode: '03:00–06:00 UTC',
  odesum: '03:00–06:00 UTC',
  odesas: '03:00–06:00 UTC',
  odetis: '03:00–06:00 UTC',
  qin: '06:00–09:00 UTC',
  qinsum: '06:00–09:00 UTC',
  qinsis: '06:00–09:00 UTC',
  duo: '12:00–15:00 UTC',
  duosum: '12:00–15:00 UTC',
  vie: '15:00–18:00 UTC',
  viesis: '15:00–18:00 UTC',
  ter: '18:00–21:00 UTC',
  tersas: '18:00–21:00 UTC',
  tersom: '18:00–21:00 UTC',
  tertum: '18:00–21:00 UTC',
  nu: '21:00–00:00 UTC',
  nusom: '21:00–00:00 UTC',
  nusas: '21:00–00:00 UTC',
  nutis: '21:00–00:00 UTC',
};

/**
 * Scores how well a query matches an Albion zone name, supporting albionmaps.com.br
 * 3-letter + 3-letter shorthand (e.g. "feb opa", "feb-opa", "febopa" -> "Febites-Opavun").
 * Returns 0 for no match, or higher integer for stronger match.
 */
export function scoreZoneQueryMatch(query: string, mapName: string): number {
  const q = query.trim().toLowerCase().replace(/['’]/g, '');
  if (!q) return 1;
  const nameLower = mapName.toLowerCase().replace(/['’]/g, '');
  if (nameLower === q) return 1000;
  if (nameLower.startsWith(q)) return 800;

  const qParts = q.split(/[\s\-–—._/]+/).filter(Boolean);
  const nameParts = nameLower.split(/[\s\-–—._/]+/).filter(Boolean);

  // Two-word or multi-word prefix shorthand: "feb opa" / "feb-opa" / "feb/opa"
  if (qParts.length >= 2 && nameParts.length >= qParts.length) {
    let allStart = true;
    for (let i = 0; i < qParts.length; i++) {
      if (!nameParts[i].startsWith(qParts[i])) {
        allStart = false;
        break;
      }
    }
    if (allStart) return 750;

    // Ordered word-prefix subsequence for 3+ word names (e.g. "for por" -> "Fort Sterling Portal")
    let ni = 0;
    let matchedCount = 0;
    for (const qp of qParts) {
      while (ni < nameParts.length && !nameParts[ni].startsWith(qp)) {
        ni++;
      }
      if (ni < nameParts.length) {
        matchedCount++;
        ni++;
      }
    }
    if (matchedCount === qParts.length) return 680;
  }

  // Single concatenated 3+3 shorthand: "febopa" -> "feb" + "opa", "febo" -> "feb" + "o", "febop" -> "feb" + "op"
  if (qParts.length === 1 && qParts[0].length >= 4 && nameParts.length >= 2) {
    const token = qParts[0];
    if (token.length >= 4 && nameParts[0].startsWith(token.slice(0, 3)) && nameParts[1].startsWith(token.slice(3))) {
      return 700;
    }
    const splitPoints = [2, 4].filter((idx) => idx > 0 && idx <= token.length - 2);
    for (const splitAt of splitPoints) {
      const p1 = token.slice(0, splitAt);
      const p2 = token.slice(splitAt);
      if (nameParts[0].startsWith(p1) && nameParts[1].startsWith(p2)) {
        return 650;
      }
    }
  }

  if (qParts.length === 1) {
    if (nameParts[0]?.startsWith(qParts[0])) return 450;
    if (nameParts.some((np) => np.startsWith(qParts[0]))) return 400;
  }

  if (nameLower.includes(q)) return 250;
  return 0;
}

/**
 * Returns compact 3+3 shorthand hint for multi-part zone names (e.g. "Febites-Opavun" -> "feb opa").
 */
export function formatZoneShorthand(mapName: string): string | null {
  const parts = mapName
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[\s\-–—]+/)
    .filter(Boolean);
  if (parts.length < 2) return null;
  return `${parts[0].slice(0, 3)} ${parts[1].slice(0, 3)}`;
}

const LOOKUP_CACHE = new Map<string, AlbionMapEntry | null>();

export function lookupAlbionMap(name: string): AlbionMapEntry | undefined {
  const cleaned = name.trim();
  const key = cleaned.toLowerCase();
  if (!key) return undefined;

  if (LOOKUP_CACHE.has(key)) {
    return LOOKUP_CACHE.get(key) ?? undefined;
  }

  const direct = MAP_BY_NAME.get(key) ?? MAP_BY_ID.get(key.replace(/\s+/g, '-'));
  if (direct) {
    LOOKUP_CACHE.set(key, direct);
    return direct;
  }

  // Support albionmaps.com.br 3+3 shorthand when two tokens or >=5 chars are passed
  const qParts = key.split(/[\s\-–—]+/).filter(Boolean);
  if (qParts.length >= 2 || key.length >= 5) {
    let best: AlbionMapEntry | undefined;
    let bestScore = 0;
    for (const entry of ALL_ALBION_MAPS) {
      const s = scoreZoneQueryMatch(key, entry.mapName);
      if (s >= 650 && s > bestScore) {
        bestScore = s;
        best = entry;
      }
    }
    if (best) {
      LOOKUP_CACHE.set(key, best);
      return best;
    }
  }

  LOOKUP_CACHE.set(key, null);
  return undefined;
}

export function canonicalZoneKey(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';
  const db = lookupAlbionMap(trimmed);
  return (db ? db.mapName : trimmed).toLowerCase().replace(/\s+/g, ' ');
}

export const WORLD_PORTAL_HANDLE = 'world';

export function isWorldPortal(portal: Pick<PortalConnection, 'fromHandleId' | 'toHandleId' | 'expiresAtMs'>): boolean {
  return (
    portal.fromHandleId === WORLD_PORTAL_HANDLE ||
    portal.toHandleId === WORLD_PORTAL_HANDLE ||
    portal.expiresAtMs === 0
  );
}

export function isUniqueAvaRoadZone(name: string): boolean {
  const db = lookupAlbionMap(name);
  if (db) {
    return db.mapType === 'roads' || Boolean(db.isRoadsHideout);
  }
  const trimmed = name.trim().toLowerCase();
  if (trimmed === 'brecilien') return false;
  return /^[a-z]+-[a-z]+$/.test(trimmed);
}

export function decodeAvaRoadName(input: string): DecodedAvaRoad {
  const cleaned = input.trim().replace(/\s+/g, ' ');
  const lower = cleaned.toLowerCase();

  if (!cleaned) {
    return {
      rawName: '',
      normalizedName: '',
      isExactDbMatch: false,
      isValidAvaFormat: false,
      isGoldenChest: false,
      zoneKind: 'standard',
      suggestedTier: 'T6',
      primaryObjective: 'Enter a Road or Blackzone name',
      recommendedParty: '—',
      suffixCode: null,
      suffixMeaning: 'Type full name or 3+3 shorthand (e.g. "feb opa" for Febites-Opavun).',
      prefixCode: null,
      restTierLabel: null,
      primeTimeWindow: null,
      resourceFocus: null,
      tacticalNotes: 'Names ending in -un indicate Golden Chest zones.',
    };
  }

  const parts = cleaned.split(/[-–—\s]+/).filter(Boolean);
  const firstWord = (parts[0] ?? '').toLowerCase();
  const lastWord = (parts[parts.length - 1] ?? '').toLowerCase();

  let primeTimeWindow: string | null = null;
  for (const p of parts) {
    const pt = PRIME_TIME_PREFIXES[p.toLowerCase()];
    if (pt) {
      primeTimeWindow = pt;
      break;
    }
  }

  const dbEntry = lookupAlbionMap(cleaned);
  if (dbEntry) {
    const tier = formatTierFromDb(dbEntry);
    const kind = deriveZoneKindFromDb(dbEntry);
    const counts = getAlbionMapCounts(dbEntry);
    const { largeGold, smallGold } = counts;
    const matchedSuffix = SUFFIX_RULES.find((rule) =>
      dbEntry.mapName.toLowerCase().endsWith(rule.suffix)
    );

    const chestParts: string[] = [];
    if (largeGold > 0) chestParts.push(`${largeGold} Large Gold`);
    if (smallGold > 0) chestParts.push(`${smallGold} Small Gold`);
    if (counts.blue > 0) chestParts.push(`${counts.blue} Blue`);
    if (counts.green > 0) chestParts.push(`${counts.green} Green`);

    const resParts: string[] = [];
    if (counts.fiber > 0) resParts.push(`Fiber ×${counts.fiber}`);
    if (counts.ore > 0) resParts.push(`Ore ×${counts.ore}`);
    if (counts.hide > 0) resParts.push(`Hide ×${counts.hide}`);
    if (counts.wood > 0) resParts.push(`Wood ×${counts.wood}`);
    if (counts.stone > 0) resParts.push(`Stone ×${counts.stone}`);

    const objective =
      dbEntry.mapType === 'outlands'
        ? `Blackzone Outlands (${dbEntry.category || `T${dbEntry.tier}`})`
        : dbEntry.mapType !== 'roads'
        ? dbEntry.category || `${dbEntry.mapType.toUpperCase()} Portal`
        : chestParts.length > 0
        ? chestParts.join(' · ')
        : kind === 'rest'
        ? 'Avalonian Hideout Rest'
        : 'Avalonian Road Connection';

    const summary =
      dbEntry.albionMapsSummary ||
      (dbEntry.mapType === 'outlands'
        ? `Outlands Blackzone (T${dbEntry.tier}) connection.`
        : dbEntry.mapType === 'roads'
        ? `${tier} ${dbEntry.roadConnectionType ?? 'Ava'} road · ${chestParts.join(', ') || 'Transit'}.`
        : 'Royal / City portal anchor.');

    return {
      rawName: input,
      normalizedName: dbEntry.mapName,
      isExactDbMatch: true,
      isValidAvaFormat: dbEntry.mapType === 'roads',
      isGoldenChest: largeGold > 0 || smallGold > 0,
      zoneKind: kind,
      suggestedTier: tier,
      primaryObjective: objective,
      recommendedParty:
        largeGold > 0
          ? '7 Players (7-slot)'
          : counts.blue > 0
          ? '5–7 Players'
          : counts.green > 0
          ? '1–3 Solo'
          : kind === 'rest'
          ? 'Guild Hideout'
          : 'Any',
      suffixCode: matchedSuffix ? `-${matchedSuffix.suffix}` : null,
      suffixMeaning: summary,
      prefixCode: dbEntry.isRoadsHideout ? `${parts[0].toUpperCase()}-` : null,
      restTierLabel: dbEntry.isRoadsHideout
        ? `${tier} Avalonian Resting Place`
        : null,
      primeTimeWindow,
      resourceFocus:
        resParts.length > 0
          ? resParts.join(', ')
          : dbEntry.mapType === 'outlands'
          ? 'Blackzone (Outlands)'
          : null,
      tacticalNotes: summary,
      mapShape: dbEntry.mapShape,
      socketCount: dbEntry.socketCount,
      largeSocketCount: dbEntry.largeSocketCount,
      smallSocketCount: dbEntry.smallSocketCount,
      knownFeatures: dbEntry.knownFeatures ?? [],
      albionMapsSummary: summary,
    };
  }

  // Fallback heuristic for custom names
  let restTierLabel: string | null = null;
  let prefixCode: string | null = null;
  let suggestedTier: ZoneTier = 'T6';

  for (const [prefix, info] of Object.entries(REST_TIER_PREFIXES)) {
    if (firstWord.startsWith(prefix)) {
      restTierLabel = info.label;
      prefixCode = `${prefix.toUpperCase()}-`;
      suggestedTier = info.tier;
      break;
    }
  }

  const matchedSuffix = SUFFIX_RULES.find((rule) => lastWord.endsWith(rule.suffix));
  if (matchedSuffix) {
    if (matchedSuffix.kind === 'gold_chest' && !restTierLabel) {
      suggestedTier = firstWord.endsWith('es') || firstWord.endsWith('ites') ? 'T8' : 'T4';
    } else if (!restTierLabel) {
      suggestedTier = matchedSuffix.defaultTier;
    }

    return {
      rawName: input,
      normalizedName: parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('-'),
      isExactDbMatch: false,
      isValidAvaFormat: parts.length >= 2,
      isGoldenChest: matchedSuffix.kind === 'gold_chest',
      zoneKind: restTierLabel && matchedSuffix.kind !== 'gold_chest' ? 'rest' : matchedSuffix.kind,
      suggestedTier,
      primaryObjective: matchedSuffix.objective,
      recommendedParty: matchedSuffix.party,
      suffixCode: `-${matchedSuffix.suffix}`,
      suffixMeaning: matchedSuffix.meaning,
      prefixCode,
      restTierLabel,
      primeTimeWindow,
      resourceFocus: matchedSuffix.resource,
      tacticalNotes: matchedSuffix.notes,
    };
  }

  const looksCity = ['lymhurst', 'bridgewatch', 'martlock', 'fort sterling', 'thetford', 'caerleon', 'brecilien'].some((c) => lower.includes(c));
  return {
    rawName: input,
    normalizedName:
      parts.length >= 2 && !looksCity
        ? parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('-')
        : cleaned,
    isExactDbMatch: false,
    isValidAvaFormat: parts.length >= 2 && !looksCity,
    isGoldenChest: false,
    zoneKind: looksCity ? 'portal_city' : restTierLabel ? 'rest' : 'standard',
    suggestedTier: lower.includes('brecilien') ? 'Brecilien' : looksCity ? 'Royal' : suggestedTier,
    primaryObjective: looksCity
      ? 'Royal / City Portal Anchor'
      : restTierLabel
      ? 'Avalonian Resting Place'
      : 'Standard Corridor / Outlands',
    recommendedParty: 'Any',
    suffixCode: lastWord.length >= 2 ? `-${lastWord.slice(-2)}` : null,
    suffixMeaning: 'Custom or uncataloged zone name.',
    prefixCode,
    restTierLabel,
    primeTimeWindow,
    resourceFocus: null,
    tacticalNotes: 'Log portals manually to track timer decay and route paths.',
  };
}

export function getActiveRedsCount(zone: MappedZone, nowMs: number): number {
  if (zone.features?.redsTimer && zone.features.redsTimer <= nowMs) return 0;
  return zone.features?.reds ?? zone.redsCount ?? 0;
}

export function isZoneActivelyContested(zone: MappedZone, nowMs: number): boolean {
  const activeReds = getActiveRedsCount(zone, nowMs);
  if (activeReds > 0) return true;
  if (zone.chestStatus === 'contested') {
    if (zone.features?.redsTimer && zone.features.redsTimer <= nowMs) {
      return false;
    }
    return true;
  }
  return false;
}

function isGoldChestReady(zone: MappedZone, nowMs: number): boolean {
  const counts = getGoldChestCounts(lookupAlbionMap(zone.name), zone.name);
  const hasGold =
    zone.zoneKind === 'gold_chest' || counts.largeGold > 0 || counts.smallGold > 0;
  if (!hasGold) return false;
  if (isZoneActivelyContested(zone, nowMs)) {
    return false;
  }
  const summary = evaluateZoneChestSummary(zone, nowMs, 'gold');
  if (summary.timedCount > 0) {
    // Ready if any gold slot is untimed, or any timed gold slot is currently in Window Open / Overdue
    return summary.untrackedCount > 0 || summary.openWindowCount > 0 || summary.overdueCount > 0;
  }
  const timedTimer = zone.features?.timedChest?.timer ?? 0;
  if (timedTimer > nowMs) return false;
  if (zone.chestStatus === 'respawning' && zone.chestRespawnMs > nowMs) {
    return false;
  }
  return true;
}

export function doesChestKindMatchHuntFilter(
  kind: ChestTimerKind,
  huntFilter: HuntFilterMode
): boolean {
  if (huntFilter === 'gold') {
    return kind === 'gold_large' || kind === 'gold_small';
  }
  if (huntFilter === 'green') {
    return kind === 'green';
  }
  if (huntFilter === 'gathering') {
    return false;
  }
  return true;
}

export function getZoneFilterMatch(
  zone: MappedZone,
  huntFilter: HuntFilterMode,
  resourceFilter: GatheringFilterResource = 'all'
): { matches: boolean; score: number; label: string } {
  const db = lookupAlbionMap(zone.name);
  const counts = getAlbionMapCounts(db, zone.name);
  const tierWeight = zone.tier === 'T8' ? 1.5 : zone.tier === 'T6' ? 1.2 : 1.0;

  if (huntFilter === 'gold') {
    const score = (counts.largeGold * 10 + counts.smallGold * 4) * tierWeight;
    const goldParts: string[] = [];
    if (counts.largeGold > 0) goldParts.push(`${counts.largeGold} Large`);
    if (counts.smallGold > 0) goldParts.push(`${counts.smallGold} Small`);
    return {
      matches: counts.largeGold > 0 || counts.smallGold > 0 || zone.zoneKind === 'gold_chest',
      score,
      label: goldParts.length > 0 ? goldParts.join(' · ') : 'Gold (-un)',
    };
  }

  if (huntFilter === 'green') {
    const greenCount = counts.green > 0 ? counts.green : zone.zoneKind === 'green_chest' ? 1 : 0;
    const score = greenCount * 5 * tierWeight;
    return {
      matches: greenCount > 0,
      score,
      label: `${greenCount} Green`,
    };
  }

  if (huntFilter === 'gathering') {
    const resCount =
      resourceFilter === 'fiber'
        ? counts.fiber
        : resourceFilter === 'ore'
        ? counts.ore
        : resourceFilter === 'hide'
        ? counts.hide
        : resourceFilter === 'wood'
        ? counts.wood
        : resourceFilter === 'stone'
        ? counts.stone
        : counts.fiber + counts.ore + counts.hide + counts.wood + counts.stone;
    return {
      matches: resCount > 0,
      score: resCount * 4 * tierWeight,
      label: `${resCount} Nodes`,
    };
  }

  // 'all'
  const totalScore =
    (counts.largeGold * 10 +
      counts.smallGold * 4 +
      counts.blue * 3 +
      counts.green * 2 +
      counts.fiber +
      counts.ore +
      counts.hide +
      counts.wood +
      counts.stone) *
    tierWeight;
  return {
    matches: db?.mapType === 'roads',
    score: totalScore,
    label: zone.tier,
  };
}

export function findShortestRoadPath(
  zones: MappedZone[],
  portals: PortalConnection[],
  fromZoneId: string,
  targetMode: 'nearest_gold' | string,
  minPortalSize: PortalSize | 0,
  nowMs: number
): PathResult {
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const startZone = zoneMap.get(fromZoneId);

  if (!startZone) {
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason: 'Select a valid starting zone.',
    };
  }

  const activePortals = portals.filter((p) => {
    if (isWorldPortal(p)) return 20 >= minPortalSize;
    return p.expiresAtMs > nowMs && p.charges > 0 && p.size >= minPortalSize;
  });

  const adj = new Map<string, Array<{ nextId: string; portal: PortalConnection }>>();
  for (const p of activePortals) {
    if (!zoneMap.has(p.fromZoneId) || !zoneMap.has(p.toZoneId)) continue;
    const fwd = adj.get(p.fromZoneId) ?? [];
    fwd.push({ nextId: p.toZoneId, portal: p });
    adj.set(p.fromZoneId, fwd);

    if (p.isBidirectional) {
      const rev = adj.get(p.toZoneId) ?? [];
      rev.push({ nextId: p.fromZoneId, portal: p });
      adj.set(p.toZoneId, rev);
    }
  }

  const isTarget = (zone: MappedZone): boolean => {
    if (targetMode === 'nearest_gold') {
      return zone.id !== fromZoneId && isGoldChestReady(zone, nowMs);
    }
    return zone.id === targetMode;
  };

  if (targetMode !== 'nearest_gold' && fromZoneId === targetMode) {
    return {
      found: true,
      targetZone: startZone,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      hasRedsOnRoute: getActiveRedsCount(startZone, nowMs) > 0,
      totalRedsOnRoute: getActiveRedsCount(startZone, nowMs),
    };
  }

  // Dijkstra weighted by hop (1.0) + Reds hazard penalty (0.45) + critical expiry penalty (0.1)
  const dist = new Map<string, number>([[fromZoneId, 0]]);
  const parent = new Map<string, { prevId: string; portal: PortalConnection }>();
  const unvisited = new Set<string>([fromZoneId]);
  let matchedTarget: MappedZone | null = null;

  while (unvisited.size > 0) {
    let currentId = '';
    let bestCost = Infinity;
    for (const id of unvisited) {
      const c = dist.get(id) ?? Infinity;
      if (c < bestCost) {
        bestCost = c;
        currentId = id;
      }
    }
    if (!currentId) break;
    unvisited.delete(currentId);

    const currentZone = zoneMap.get(currentId);
    if (currentZone && isTarget(currentZone)) {
      matchedTarget = currentZone;
      break;
    }

    const neighbors = adj.get(currentId) ?? [];
    for (const edge of neighbors) {
      const nextZone = zoneMap.get(edge.nextId);
      if (!nextZone) continue;
      const reds = getActiveRedsCount(nextZone, nowMs);
      const expiringSoon = isWorldPortal(edge.portal)
        ? 0
        : edge.portal.expiresAtMs - nowMs < 30 * 60000
        ? 0.1
        : 0;
      const redsPenalty = reds > 0 ? 0.45 : 0;
      const altCost = bestCost + 1 + redsPenalty + expiringSoon;

      if (altCost < (dist.get(edge.nextId) ?? Infinity)) {
        dist.set(edge.nextId, altCost);
        parent.set(edge.nextId, { prevId: currentId, portal: edge.portal });
        unvisited.add(edge.nextId);
      }
    }
  }

  if (!matchedTarget) {
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason:
        targetMode === 'nearest_gold'
          ? 'No reachable ready Golden Chest (-un) zone on active portals (check timers or reds).'
          : minPortalSize > 2
          ? `No active route found supporting ${minPortalSize}-man portals.`
          : 'No active non-expired portal route connects to this destination.',
    };
  }

  const steps: PathStep[] = [];
  let cursor = matchedTarget.id;
  let bottleneck: PortalSize | null = null;
  let soonest: number | null = null;
  let totalRedsOnRoute = 0;

  while (cursor !== fromZoneId) {
    const link = parent.get(cursor);
    if (!link) break;
    const fromZ = zoneMap.get(link.prevId)!;
    const toZ = zoneMap.get(cursor)!;
    totalRedsOnRoute += getActiveRedsCount(toZ, nowMs);
    steps.unshift({
      portal: link.portal,
      fromZone: fromZ,
      toZone: toZ,
    });
    const effectiveSize: PortalSize = isWorldPortal(link.portal) ? 20 : link.portal.size;
    if (bottleneck === null || effectiveSize < bottleneck) {
      bottleneck = effectiveSize;
    }
    if (!isWorldPortal(link.portal) && (soonest === null || link.portal.expiresAtMs < soonest)) {
      soonest = link.portal.expiresAtMs;
    }
    cursor = link.prevId;
  }

  return {
    found: true,
    targetZone: matchedTarget,
    steps,
    totalHops: steps.length,
    bottleneckSize: bottleneck,
    soonestExpiryMs: soonest,
    hasRedsOnRoute: totalRedsOnRoute > 0,
    totalRedsOnRoute,
  };
}

/**
 * Filter-aware Best Route Planner: finds the highest-value reachable target
 * matching the active hunt filter (Gold Chest / Green Chest / Gathering / All),
 * respecting Skip Hostiles (PvP) and portal expiration/slot limits.
 */
export function findBestRouteForFilter(
  zones: MappedZone[],
  portals: PortalConnection[],
  fromZoneId: string,
  huntFilter: HuntFilterMode,
  resourceFilter: GatheringFilterResource,
  skipHostiles: boolean,
  minPortalSize: PortalSize | 0,
  nowMs: number
): PathResult {
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const startZone = zoneMap.get(fromZoneId);

  if (!startZone) {
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason: 'Select a valid starting zone.',
    };
  }

  const activePortals = portals.filter((p) => {
    if (isWorldPortal(p)) return 20 >= minPortalSize;
    return p.expiresAtMs > nowMs && p.charges > 0 && p.size >= minPortalSize;
  });

  const adj = new Map<string, Array<{ nextId: string; portal: PortalConnection }>>();
  for (const p of activePortals) {
    if (!zoneMap.has(p.fromZoneId) || !zoneMap.has(p.toZoneId)) continue;
    const fwd = adj.get(p.fromZoneId) ?? [];
    fwd.push({ nextId: p.toZoneId, portal: p });
    adj.set(p.fromZoneId, fwd);

    if (p.isBidirectional) {
      const rev = adj.get(p.toZoneId) ?? [];
      rev.push({ nextId: p.fromZoneId, portal: p });
      adj.set(p.toZoneId, rev);
    }
  }

  // Dijkstra from startZone to reach ALL zones while tracking hops & path
  const dist = new Map<string, number>([[fromZoneId, 0]]);
  const hops = new Map<string, number>([[fromZoneId, 0]]);
  const parent = new Map<string, { prevId: string; portal: PortalConnection }>();
  const unvisited = new Set<string>([fromZoneId]);

  while (unvisited.size > 0) {
    let currentId = '';
    let bestCost = Infinity;
    for (const id of unvisited) {
      const c = dist.get(id) ?? Infinity;
      if (c < bestCost) {
        bestCost = c;
        currentId = id;
      }
    }
    if (!currentId) break;
    unvisited.delete(currentId);

    const neighbors = adj.get(currentId) ?? [];
    for (const edge of neighbors) {
      const nextZone = zoneMap.get(edge.nextId);
      if (!nextZone) continue;
      const reds = getActiveRedsCount(nextZone, nowMs);
      if (skipHostiles && (reds > 0 || isZoneActivelyContested(nextZone, nowMs))) {
        continue;
      }
      const expiringSoon = isWorldPortal(edge.portal)
        ? 0
        : edge.portal.expiresAtMs - nowMs < 30 * 60000
        ? 0.25
        : 0;
      const redsPenalty = reds > 0 ? 0.65 : 0;
      const altCost = bestCost + 1 + redsPenalty + expiringSoon;

      if (altCost < (dist.get(edge.nextId) ?? Infinity)) {
        dist.set(edge.nextId, altCost);
        hops.set(edge.nextId, (hops.get(currentId) ?? 0) + 1);
        parent.set(edge.nextId, { prevId: currentId, portal: edge.portal });
        unvisited.add(edge.nextId);
      }
    }
  }

  let bestTarget: MappedZone | null = null;
  let bestScore = -Infinity;

  for (const [zId, pathCost] of dist.entries()) {
    if (zId === fromZoneId) continue;
    const z = zoneMap.get(zId);
    if (!z) continue;

    const match = getZoneFilterMatch(z, huntFilter, resourceFilter);
    if (!match.matches || match.score <= 0) continue;

    if (skipHostiles && isZoneActivelyContested(z, nowMs)) continue;

    const chestSummary = evaluateZoneChestSummary(z, nowMs, huntFilter);
    const chestTimedMs = z.features?.timedChest?.timer ?? 0;
    const isRespawning =
      (huntFilter === 'gold' || huntFilter === 'green') &&
      (chestSummary.timedCount > 0
        ? chestSummary.untrackedCount === 0 &&
          chestSummary.openWindowCount === 0 &&
          chestSummary.overdueCount === 0
        : chestTimedMs > nowMs || (z.chestStatus === 'respawning' && z.chestRespawnMs > nowMs));
    const readyMultiplier = isRespawning ? 0.35 : 1.0;

    const efficiencyScore = (match.score * readyMultiplier) / (Math.max(1, pathCost) + 0.3);
    if (efficiencyScore > bestScore) {
      bestScore = efficiencyScore;
      bestTarget = z;
    }
  }

  if (!bestTarget) {
    const filterName =
      huntFilter === 'gold'
        ? 'Golden Chest'
        : huntFilter === 'green'
        ? 'Green Chest'
        : huntFilter === 'gathering'
        ? 'Gathering'
        : 'target';
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason: skipHostiles
        ? `No safe reachable ${filterName} map found (try toggling off Skip Hostiles or adding links).`
        : `No reachable ${filterName} map found on active portals.`,
    };
  }

  const steps: PathStep[] = [];
  let cursor = bestTarget.id;
  let bottleneck: PortalSize | null = null;
  let soonest: number | null = null;
  let totalRedsOnRoute = 0;

  while (cursor !== fromZoneId) {
    const link = parent.get(cursor);
    if (!link) break;
    const fromZ = zoneMap.get(link.prevId)!;
    const toZ = zoneMap.get(cursor)!;
    totalRedsOnRoute += getActiveRedsCount(toZ, nowMs);
    steps.unshift({
      portal: link.portal,
      fromZone: fromZ,
      toZone: toZ,
    });
    const effectiveSize: PortalSize = isWorldPortal(link.portal) ? 20 : link.portal.size;
    if (bottleneck === null || effectiveSize < bottleneck) {
      bottleneck = effectiveSize;
    }
    if (!isWorldPortal(link.portal) && (soonest === null || link.portal.expiresAtMs < soonest)) {
      soonest = link.portal.expiresAtMs;
    }
    cursor = link.prevId;
  }

  return {
    found: true,
    targetZone: bestTarget,
    steps,
    totalHops: steps.length,
    bottleneckSize: bottleneck,
    soonestExpiryMs: soonest,
    hasRedsOnRoute: totalRedsOnRoute > 0,
    totalRedsOnRoute,
  };
}

export type SafeExitKind = 'city' | 'blue' | 'yellow';

const ROYAL_OR_PORTAL_CITY_RE =
  /^(brecilien|caerleon|lymhurst|bridgewatch|martlock|thetford|fort sterling)(\s+portal)?$/i;

/**
 * Classifies whether a mapped zone is a safe exit (City / Outland Portal City,
 * Yellow Zone, or Blue Zone). Cities are checked before royalBlue so Royal
 * Cities like Lymhurst or Martlock report as 'city' rather than 'blue'.
 */
export function classifySafeExit(zone: MappedZone): SafeExitKind | null {
  const db = lookupAlbionMap(zone.name);
  if (
    zone.zoneKind === 'portal_city' ||
    zone.tier === 'Brecilien' ||
    db?.mapType === 'other' ||
    ROYAL_OR_PORTAL_CITY_RE.test(zone.name.trim())
  ) {
    return 'city';
  }
  if (db?.mapType === 'royalYellow') return 'yellow';
  if (db?.mapType === 'royalBlue') return 'blue';
  return null;
}

/**
 * Computes minimum portal hop counts from a starting zone across active,
 * non-expired portals (used to rank exits closest-first in the Exits drawer).
 */
export function computeZoneHopsFromStart(
  zones: MappedZone[],
  portals: PortalConnection[],
  fromZoneId: string,
  nowMs: number,
  skipHostiles = false
): Map<string, number> {
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const hops = new Map<string, number>();
  if (!zoneMap.has(fromZoneId)) return hops;

  const adj = new Map<string, string[]>();
  for (const p of portals) {
    if (!isWorldPortal(p) && (p.expiresAtMs <= nowMs || p.charges <= 0)) continue;
    if (!zoneMap.has(p.fromZoneId) || !zoneMap.has(p.toZoneId)) continue;
    const fwd = adj.get(p.fromZoneId) ?? [];
    fwd.push(p.toZoneId);
    adj.set(p.fromZoneId, fwd);
    if (p.isBidirectional) {
      const rev = adj.get(p.toZoneId) ?? [];
      rev.push(p.fromZoneId);
      adj.set(p.toZoneId, rev);
    }
  }

  const queue: string[] = [fromZoneId];
  hops.set(fromZoneId, 0);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curHops = hops.get(cur) ?? 0;
    for (const nextId of adj.get(cur) ?? []) {
      if (hops.has(nextId)) continue;
      const nextZone = zoneMap.get(nextId);
      if (!nextZone) continue;
      if (skipHostiles && (getActiveRedsCount(nextZone, nowMs) > 0 || isZoneActivelyContested(nextZone, nowMs))) {
        continue;
      }
      hops.set(nextId, curHops + 1);
      queue.push(nextId);
    }
  }
  return hops;
}

/**
 * Finds the shortest safe exit path from the player's current zone to the
 * nearest City (Royal / Brecilien / Portal Town), Yellow Zone, or Blue Zone.
 */
export function findNearestSafeExit(
  zones: MappedZone[],
  portals: PortalConnection[],
  fromZoneId: string,
  mode: 'any' | SafeExitKind,
  skipHostiles: boolean,
  nowMs: number
): PathResult & { exitKind?: SafeExitKind } {
  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  if (!zoneMap.has(fromZoneId)) {
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason: 'Set your current map (Me) or select a zone first.',
    };
  }

  const adj = new Map<string, Array<{ nextId: string; portal: PortalConnection }>>();
  for (const p of portals) {
    if (!isWorldPortal(p) && (p.expiresAtMs <= nowMs || p.charges <= 0)) continue;
    if (!zoneMap.has(p.fromZoneId) || !zoneMap.has(p.toZoneId)) continue;
    const fwd = adj.get(p.fromZoneId) ?? [];
    fwd.push({ nextId: p.toZoneId, portal: p });
    adj.set(p.fromZoneId, fwd);
    if (p.isBidirectional) {
      const rev = adj.get(p.toZoneId) ?? [];
      rev.push({ nextId: p.fromZoneId, portal: p });
      adj.set(p.toZoneId, rev);
    }
  }

  const dist = new Map<string, number>([[fromZoneId, 0]]);
  const parent = new Map<string, { prevId: string; portal: PortalConnection }>();
  const unvisited = new Set<string>([fromZoneId]);

  while (unvisited.size > 0) {
    let currentId = '';
    let bestCost = Infinity;
    for (const id of unvisited) {
      const c = dist.get(id) ?? Infinity;
      if (c < bestCost) {
        bestCost = c;
        currentId = id;
      }
    }
    if (!currentId) break;
    unvisited.delete(currentId);

    for (const edge of adj.get(currentId) ?? []) {
      const nextZone = zoneMap.get(edge.nextId);
      if (!nextZone) continue;
      const reds = getActiveRedsCount(nextZone, nowMs);
      if (skipHostiles && (reds > 0 || isZoneActivelyContested(nextZone, nowMs))) continue;
      const expiringSoon = isWorldPortal(edge.portal)
        ? 0
        : edge.portal.expiresAtMs - nowMs < 30 * 60000
        ? 0.25
        : 0;
      const redsPenalty = reds > 0 ? 0.65 : 0;
      const altCost = bestCost + 1 + redsPenalty + expiringSoon;
      if (altCost < (dist.get(edge.nextId) ?? Infinity)) {
        dist.set(edge.nextId, altCost);
        parent.set(edge.nextId, { prevId: currentId, portal: edge.portal });
        unvisited.add(edge.nextId);
      }
    }
  }

  let bestTarget: MappedZone | null = null;
  let bestKind: SafeExitKind | undefined;
  let bestCost = Infinity;

  for (const [zId, cost] of dist.entries()) {
    if (zId === fromZoneId) continue;
    const z = zoneMap.get(zId);
    if (!z) continue;
    const kind = classifySafeExit(z);
    if (!kind) continue;
    if (mode !== 'any' && kind !== mode) continue;

    // Slight tie-breaker preferring City > Yellow > Blue at equal hop cost
    const tieBonus = mode === 'any' ? (kind === 'city' ? -0.05 : kind === 'yellow' ? -0.02 : 0) : 0;
    const effective = cost + tieBonus;
    if (effective < bestCost) {
      bestCost = effective;
      bestTarget = z;
      bestKind = kind;
    }
  }

  if (!bestTarget) {
    const label =
      mode === 'city'
        ? 'City'
        : mode === 'yellow'
        ? 'Yellow Zone'
        : mode === 'blue'
        ? 'Blue Zone'
        : 'City, Yellow, or Blue safe exit';
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason: skipHostiles
        ? `No safe reachable ${label} found from here (try turning off Skip PvP or enabling World Jumps).`
        : `No reachable ${label} connected on active portals from here.`,
    };
  }

  const steps: PathStep[] = [];
  let cursor = bestTarget.id;
  let bottleneck: PortalSize | null = null;
  let soonest: number | null = null;
  let totalRedsOnRoute = 0;

  while (cursor !== fromZoneId) {
    const link = parent.get(cursor);
    if (!link) break;
    const fromZ = zoneMap.get(link.prevId)!;
    const toZ = zoneMap.get(cursor)!;
    totalRedsOnRoute += getActiveRedsCount(toZ, nowMs);
    steps.unshift({
      portal: link.portal,
      fromZone: fromZ,
      toZone: toZ,
    });
    const effectiveSize: PortalSize = isWorldPortal(link.portal) ? 20 : link.portal.size;
    if (bottleneck === null || effectiveSize < bottleneck) {
      bottleneck = effectiveSize;
    }
    if (!isWorldPortal(link.portal) && (soonest === null || link.portal.expiresAtMs < soonest)) {
      soonest = link.portal.expiresAtMs;
    }
    cursor = link.prevId;
  }

  return {
    found: true,
    targetZone: bestTarget,
    steps,
    totalHops: steps.length,
    bottleneckSize: bottleneck,
    soonestExpiryMs: soonest,
    hasRedsOnRoute: totalRedsOnRoute > 0,
    totalRedsOnRoute,
    exitKind: bestKind,
  };
}

export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return '00:00:00';
  const totalSec = Math.floor(remainingMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatShortDuration(remainingMs: number): string {
  if (remainingMs <= 0) return 'Expired';
  const totalMins = Math.floor(remainingMs / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  const secs = Math.floor((remainingMs % 60000) / 1000);
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export const CHEST_DESPAWN_MS = 15 * 60_000;
export const CHEST_FAST_ROLL_MIN_MS = 2 * 60_000;
export const CHEST_FAST_ROLL_AT_MS = 3 * 60_000;
export const CHEST_FAST_ROLL_MAX_MS = 4 * 60_000;

export interface ChestRespawnSpec {
  kind: ChestTimerKind;
  label: string;
  shortLabel: string;
  partyLabel: string;
  despawnMins: number;
  fastRollMins: number;
  windowOpenMins: number;
  windowCloseMins: number;
  windowLabel: string;
  rarityNote?: string;
}

export const CHEST_RESPAWN_SPECS: Record<ChestTimerKind, ChestRespawnSpec> = {
  green: {
    kind: 'green',
    label: 'Green Chest',
    shortLabel: 'Green',
    partyLabel: 'Solo (1–3 players)',
    despawnMins: 15,
    fastRollMins: 3,
    windowOpenMins: 15,
    windowCloseMins: 40,
    windowLabel: '15–40m',
  },
  blue: {
    kind: 'blue',
    label: 'Blue Chest',
    shortLabel: 'Blue',
    partyLabel: 'Group (4+ players)',
    despawnMins: 15,
    fastRollMins: 3,
    windowOpenMins: 45,
    windowCloseMins: 75,
    windowLabel: '45–75m (~1h)',
  },
  gold_small: {
    kind: 'gold_small',
    label: 'Golden Chest — Small',
    shortLabel: 'Gold Small',
    partyLabel: 'Raid (7+ players)',
    despawnMins: 15,
    fastRollMins: 3,
    windowOpenMins: 105,
    windowCloseMins: 135,
    windowLabel: '1h 45m–2h 15m (~2h)',
  },
  gold_large: {
    kind: 'gold_large',
    label: 'Golden Chest — Large',
    shortLabel: 'Gold Large',
    partyLabel: 'Raid (7+ players)',
    despawnMins: 15,
    fastRollMins: 3,
    windowOpenMins: 120,
    windowCloseMins: 240,
    windowLabel: '2h 00m–4h 00m',
    rarityNote:
      'Earlier respawn = weak previous loot roll; closer to 4h = high-rarity previous loot roll.',
  },
};

export type ChestLifecycleStage =
  | 'despawning'
  | 'waiting'
  | 'window_open'
  | 'overdue';

export interface EvaluatedChestTimer {
  kind: ChestTimerKind;
  spec: ChestRespawnSpec;
  clearedAtMs: number;
  despawnAtMs: number;
  fastRollAtMs: number;
  fastRollMinAtMs: number;
  fastRollMaxAtMs: number;
  windowOpenAtMs: number;
  windowCloseAtMs: number;
  elapsedMs: number;
  isFastRollNow: boolean;
  isFastRollDone: boolean;
  fastRollRemainingMs: number;
  despawnRemainingMs: number;
  openRemainingMs: number;
  closeRemainingMs: number;
  stage: ChestLifecycleStage;
  stageLabel: string;
}

export function evaluateChestTimer(
  kind: ChestTimerKind,
  clearedAtMs: number,
  nowMs: number
): EvaluatedChestTimer {
  const spec = CHEST_RESPAWN_SPECS[kind];
  const despawnAtMs = clearedAtMs + spec.despawnMins * 60_000;
  const fastRollAtMs = clearedAtMs + spec.fastRollMins * 60_000;
  const fastRollMinAtMs = clearedAtMs + CHEST_FAST_ROLL_MIN_MS;
  const fastRollMaxAtMs = clearedAtMs + CHEST_FAST_ROLL_MAX_MS;
  const windowOpenAtMs = clearedAtMs + spec.windowOpenMins * 60_000;
  const windowCloseAtMs = clearedAtMs + spec.windowCloseMins * 60_000;

  const elapsedMs = Math.max(0, nowMs - clearedAtMs);
  const isFastRollNow = nowMs >= fastRollMinAtMs && nowMs <= fastRollMaxAtMs;
  const isFastRollDone = nowMs > fastRollMaxAtMs;

  let stage: ChestLifecycleStage;
  let stageLabel: string;
  if (nowMs > windowCloseAtMs) {
    stage = 'overdue';
    stageLabel = 'Overdue / Max Window';
  } else if (nowMs >= windowOpenAtMs) {
    stage = 'window_open';
    stageLabel = 'Window Open (Check Now)';
  } else if (nowMs < despawnAtMs) {
    stage = 'despawning';
    stageLabel = 'Despawning (0-15m)';
  } else {
    stage = 'waiting';
    stageLabel = 'Active Wait';
  }

  return {
    kind,
    spec,
    clearedAtMs,
    despawnAtMs,
    fastRollAtMs,
    fastRollMinAtMs,
    fastRollMaxAtMs,
    windowOpenAtMs,
    windowCloseAtMs,
    elapsedMs,
    isFastRollNow,
    isFastRollDone,
    fastRollRemainingMs: Math.max(0, fastRollAtMs - nowMs),
    despawnRemainingMs: Math.max(0, despawnAtMs - nowMs),
    openRemainingMs: Math.max(0, windowOpenAtMs - nowMs),
    closeRemainingMs: Math.max(0, windowCloseAtMs - nowMs),
    stage,
    stageLabel,
  };
}

export interface ZoneChestSlotView {
  id: string;
  kind: ChestTimerKind;
  label: string;
  entry: ChestTimerEntry | null;
  evaluated: EvaluatedChestTimer | null;
}

export function buildZoneChestSlots(
  zone: MappedZone,
  nowMs: number,
  huntFilter: HuntFilterMode = 'all'
): ZoneChestSlotView[] {
  if (huntFilter === 'gathering') {
    return [];
  }

  const db = lookupAlbionMap(zone.name);
  const counts = getAlbionMapCounts(db, zone.name);
  const saved = zone.features?.chestTimers ?? [];
  const savedById = new Map(saved.map((t) => [t.id, t]));
  const slots: ZoneChestSlotView[] = [];

  for (let i = 1; i <= counts.largeGold; i++) {
    const id = `gl-${i}`;
    const entry = savedById.get(id) ?? null;
    slots.push({
      id,
      kind: 'gold_large',
      label: counts.largeGold > 1 ? `Gold Large #${i}` : 'Gold Large',
      entry,
      evaluated: entry && entry.clearedAtMs > 0 ? evaluateChestTimer('gold_large', entry.clearedAtMs, nowMs) : null,
    });
  }
  for (let i = 1; i <= counts.smallGold; i++) {
    const id = `gs-${i}`;
    const entry = savedById.get(id) ?? null;
    slots.push({
      id,
      kind: 'gold_small',
      label: counts.smallGold > 1 ? `Gold Small #${i}` : 'Gold Small',
      entry,
      evaluated: entry && entry.clearedAtMs > 0 ? evaluateChestTimer('gold_small', entry.clearedAtMs, nowMs) : null,
    });
  }
  for (let i = 1; i <= counts.blue; i++) {
    const id = `b-${i}`;
    const entry = savedById.get(id) ?? null;
    slots.push({
      id,
      kind: 'blue',
      label: counts.blue > 1 ? `Blue #${i}` : 'Blue Chest',
      entry,
      evaluated: entry && entry.clearedAtMs > 0 ? evaluateChestTimer('blue', entry.clearedAtMs, nowMs) : null,
    });
  }
  for (let i = 1; i <= counts.green; i++) {
    const id = `gr-${i}`;
    const entry = savedById.get(id) ?? null;
    slots.push({
      id,
      kind: 'green',
      label: counts.green > 1 ? `Green #${i}` : 'Green Chest',
      entry,
      evaluated: entry && entry.clearedAtMs > 0 ? evaluateChestTimer('green', entry.clearedAtMs, nowMs) : null,
    });
  }

  // Append any extra custom slots saved on this zone that aren't standard catalog IDs
  const slotIds = new Set(slots.map((s) => s.id));
  for (const extra of saved) {
    if (!slotIds.has(extra.id) && extra.clearedAtMs > 0) {
      slots.push({
        id: extra.id,
        kind: extra.kind,
        label: extra.label || CHEST_RESPAWN_SPECS[extra.kind].shortLabel,
        entry: extra,
        evaluated: evaluateChestTimer(extra.kind, extra.clearedAtMs, nowMs),
      });
    }
  }

  // Fallback 1 slot for custom/uncataloged Ava roads so explicit chest zones can log timers
  const hasExplicitChestKind =
    zone.zoneKind === 'gold_chest' ||
    zone.zoneKind === 'blue_chest' ||
    zone.zoneKind === 'green_chest';
  if (slots.length === 0 && (hasExplicitChestKind || huntFilter === 'all')) {
    const fallbackKind: ChestTimerKind =
      zone.zoneKind === 'gold_chest'
        ? 'gold_large'
        : zone.zoneKind === 'blue_chest'
        ? 'blue'
        : zone.zoneKind === 'green_chest'
        ? 'green'
        : 'gold_small';
    const fallbackId =
      fallbackKind === 'gold_large'
        ? 'gl-1'
        : fallbackKind === 'blue'
        ? 'b-1'
        : fallbackKind === 'green'
        ? 'gr-1'
        : 'gs-1';
    const entry = savedById.get(fallbackId) ?? saved[0] ?? null;
    slots.push({
      id: entry?.id ?? fallbackId,
      kind: entry?.kind ?? fallbackKind,
      label: entry?.label || CHEST_RESPAWN_SPECS[fallbackKind].shortLabel,
      entry,
      evaluated:
        entry && entry.clearedAtMs > 0
          ? evaluateChestTimer(entry.kind, entry.clearedAtMs, nowMs)
          : null,
    });
  }

  return slots.filter((s) => doesChestKindMatchHuntFilter(s.kind, huntFilter));
}

export interface ZoneChestSummary {
  slots: ZoneChestSlotView[];
  totalChests: number;
  timedCount: number;
  untrackedCount: number;
  openWindowCount: number;
  overdueCount: number;
  despawningCount: number;
  waitingCount: number;
  fastRollNowCount: number;
  soonestOpenAtMs: number | null;
  soonestOpenSlot: ZoneChestSlotView | null;
  firstUntimedSlot: ZoneChestSlotView | null;
}

export function evaluateZoneChestSummary(
  zone: MappedZone,
  nowMs: number,
  huntFilter: HuntFilterMode = 'all'
): ZoneChestSummary {
  const slots = buildZoneChestSlots(zone, nowMs, huntFilter);
  let timedCount = 0;
  let openWindowCount = 0;
  let overdueCount = 0;
  let despawningCount = 0;
  let waitingCount = 0;
  let fastRollNowCount = 0;
  let soonestOpenAtMs: number | null = null;
  let soonestOpenSlot: ZoneChestSlotView | null = null;
  let firstUntimedSlot: ZoneChestSlotView | null = null;

  for (const s of slots) {
    if (!s.evaluated) {
      if (!firstUntimedSlot) firstUntimedSlot = s;
      continue;
    }
    timedCount++;
    if (s.evaluated.isFastRollNow) fastRollNowCount++;
    if (s.evaluated.stage === 'window_open') {
      openWindowCount++;
    } else if (s.evaluated.stage === 'overdue') {
      overdueCount++;
    } else if (s.evaluated.stage === 'despawning') {
      despawningCount++;
    } else {
      waitingCount++;
    }

    if (
      s.evaluated.windowOpenAtMs > nowMs &&
      (soonestOpenAtMs === null || s.evaluated.windowOpenAtMs < soonestOpenAtMs)
    ) {
      soonestOpenAtMs = s.evaluated.windowOpenAtMs;
      soonestOpenSlot = s;
    }
  }

  return {
    slots,
    totalChests: slots.length,
    timedCount,
    untrackedCount: slots.length - timedCount,
    openWindowCount,
    overdueCount,
    despawningCount,
    waitingCount,
    fastRollNowCount,
    soonestOpenAtMs,
    soonestOpenSlot,
    firstUntimedSlot,
  };
}

export function compactChestTimersForSave(
  entries: ChestTimerEntry[]
): ChestTimerEntry[] {
  return entries
    .filter((e) => e.clearedAtMs > 0)
    .slice(0, 12)
    .map((e) => ({
      id: e.id.slice(0, 20),
      kind: e.kind,
      ...(e.label ? { label: e.label.slice(0, 24) } : {}),
      clearedAtMs: Math.round(e.clearedAtMs),
      ...(e.notes && e.notes.trim() ? { notes: e.notes.trim().slice(0, 64) } : {}),
    }));
}

export interface AmericasServerSchedule {
  utcClockFull: string;
  utcClockShort: string;
  localClockFull: string;
  autoTier: ServerScheduleTier;
  effectiveTier: ServerScheduleTier;
  isManualOverride: boolean;
  isPeak: boolean;
  isMaintenanceWindow: boolean;
  checkIntervalMins: number;
  checkIntervalMs: number;
  nextTickAtMs: number;
  nextTickInMs: number;
  tierLabel: string;
  shortTierLabel: string;
  scheduleSummary: string;
  recommendedMins: number;
}

export function detectAutoAmericasTier(utcHour: number): ServerScheduleTier {
  if (utcHour >= 22 || utcHour < 5) return 'peak';
  if ((utcHour >= 16 && utcHour < 22) || (utcHour >= 5 && utcHour < 8)) {
    return 'moderate';
  }
  return 'offpeak';
}

export function getAmericasServerSchedule(
  nowMs: number,
  override: ServerScheduleOverride = 'auto'
): AmericasServerSchedule {
  const d = new Date(nowMs);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const s = d.getUTCSeconds();

  const utcClockShort = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} UTC`;
  const utcClockFull = `${utcClockShort.slice(0, 5)}:${String(s).padStart(2, '0')} UTC`;
  const localClockFull = d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const autoTier = detectAutoAmericasTier(h);
  const effectiveTier: ServerScheduleTier =
    override === 'auto' ? autoTier : override;
  const isManualOverride = override !== 'auto';

  const checkIntervalMins =
    effectiveTier === 'peak' ? 7.5 : effectiveTier === 'moderate' ? 15 : 22.5;
  const checkIntervalMs = checkIntervalMins * 60_000;

  const utcDayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const elapsedDayMs = Math.max(0, nowMs - utcDayStart);
  const nextTickAtMs =
    utcDayStart + (Math.floor(elapsedDayMs / checkIntervalMs) + 1) * checkIntervalMs;
  const nextTickInMs = Math.max(0, nextTickAtMs - nowMs);

  const isMaintenanceWindow = (h === 9 && m >= 45) || (h === 10 && m < 15);
  const isPeak = effectiveTier === 'peak';

  const tierLabel =
    effectiveTier === 'peak'
      ? 'PEAK (7.5m checks)'
      : effectiveTier === 'moderate'
      ? 'MODERATE (15m checks)'
      : 'OFF-PEAK (22.5m checks)';

  const shortTierLabel =
    effectiveTier === 'peak'
      ? 'PEAK'
      : effectiveTier === 'moderate'
      ? 'MOD'
      : 'OFF-PEAK';

  const scheduleSummary =
    effectiveTier === 'peak'
      ? '22:00–05:00 UTC · 7.5m checks'
      : effectiveTier === 'moderate'
      ? '16:00–22:00 & 05:00–08:00 UTC · 15m checks'
      : '08:00–16:00 UTC (10:00 UTC Maint) · 22.5m checks';

  return {
    utcClockFull,
    utcClockShort,
    localClockFull,
    autoTier,
    effectiveTier,
    isManualOverride,
    isPeak,
    isMaintenanceWindow,
    checkIntervalMins,
    checkIntervalMs,
    nextTickAtMs,
    nextTickInMs,
    tierLabel,
    shortTierLabel,
    scheduleSummary,
    recommendedMins: effectiveTier === 'peak' ? 15 : 40,
  };
}

export function formatUtcClockHHMM(targetMs: number): string {
  const d = new Date(targetMs);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(
    d.getUTCMinutes()
  ).padStart(2, '0')} UTC`;
}

export function formatLocalClockHHMM(targetMs: number): string {
  return new Date(targetMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export interface AmericasRotationAdvice {
  utcTimeLabel: string;
  isPeak: boolean;
  isMaintenanceWindow: boolean;
  recommendedMins: number;
  upgradeLoopMins: number;
  windowLabel: string;
  shortWindowLabel: string;
}

export function getAmericasChestRotationAdvice(nowMs: number): AmericasRotationAdvice {
  const sched = getAmericasServerSchedule(nowMs, 'auto');
  return {
    utcTimeLabel: sched.utcClockShort,
    isPeak: sched.isPeak,
    isMaintenanceWindow: sched.isMaintenanceWindow,
    recommendedMins: 15,
    upgradeLoopMins: sched.isPeak ? 45 : 75,
    windowLabel: sched.tierLabel,
    shortWindowLabel: sched.shortTierLabel,
  };
}

/**
 * Parses fast timer shorthand into total minutes:
 * - "04:30" / "4:30" -> 270
 * - "4" -> 240 (4 hours)
 * - "345" -> 225 (3h 45m), "1230" -> 750 (12h 30m)
 * - "45m" -> 45, "2h30" / "2h 30m" -> 150
 */
export function parseFastTimerMinutes(raw: string): number | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;

  const hm = clean.match(/^(\d{1,2}):(\d{1,2})$/);
  if (hm) {
    const h = parseInt(hm[1], 10);
    const m = parseInt(hm[2], 10);
    if (m >= 60) return null;
    const total = h * 60 + m;
    return total > 0 ? total : null;
  }

  const hOnly = clean.match(/^(\d{1,2})h(?:\s*(\d{1,2})m?)?$/);
  if (hOnly) {
    const h = parseInt(hOnly[1], 10);
    const m = hOnly[2] ? parseInt(hOnly[2], 10) : 0;
    if (m >= 60) return null;
    const total = h * 60 + m;
    return total > 0 ? total : null;
  }

  const mOnly = clean.match(/^(\d{1,4})m$/);
  if (mOnly) {
    const m = parseInt(mOnly[1], 10);
    return m > 0 ? m : null;
  }

  if (/^\d{3,4}$/.test(clean)) {
    const padded = clean.padStart(4, '0');
    const h = parseInt(padded.slice(0, 2), 10);
    const m = parseInt(padded.slice(2, 4), 10);
    if (m < 60 && h * 60 + m > 0) {
      return h * 60 + m;
    }
  }

  if (/^\d{1,2}(?:\.\d+)?$/.test(clean)) {
    const hrs = parseFloat(clean);
    const total = Math.round(hrs * 60);
    return total > 0 ? total : null;
  }

  return null;
}

export function formatMinutesHhMm(totalMins: number): string {
  const clamped = Math.max(1, Math.min(24 * 60, Math.round(totalMins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}


