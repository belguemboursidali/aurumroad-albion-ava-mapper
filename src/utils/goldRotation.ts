import { getAlbionMapCounts } from '../data/avaRoadsCatalog';
import {
  CHEST_RESPAWN_SPECS,
  evaluateZoneChestSummary,
  getActiveRedsCount,
  isWorldPortal,
  isZoneActivelyContested,
  lookupAlbionMap,
} from './avaDecoder';
import type {
  ChestTimerKind,
  MappedZone,
  PathResult,
  PathStep,
  PortalConnection,
  PortalSize,
} from '../types/ava';

export type RotationChestState = 'open_window' | 'overdue' | 'ready' | 'waiting';

export interface GoldRotationStop {
  stepNumber: number;
  zone: MappedZone;
  state: RotationChestState;
  openInMs: number | null;
  largeGold: number;
  smallGold: number;
  readyGoldSlots: number;
  totalGoldSlots: number;
  redsCount: number;
  actionSlot: {
    slotId: string;
    kind: ChestTimerKind;
    label: string;
  };
  legFromPrev: PathResult;
  cumulativeHops: number;
}

export interface GoldRotationOptions {
  targetCount?: number;
  skipHostiles?: boolean;
  includeWaiting?: boolean;
  excludedZoneIds?: ReadonlySet<string>;
  minPortalSize?: PortalSize | 0;
}

export interface GoldRotationPlan {
  requestedCount: number;
  actualCount: number;
  startZone: MappedZone | null;
  isHomeStart: boolean;
  stops: GoldRotationStop[];
  returnHomeLeg: PathResult | null;
  totalHops: number;
  returnHomeHops: number;
  totalLargeGold: number;
  totalSmallGold: number;
  totalReadyChests: number;
  bottleneckSize: PortalSize | null;
  soonestPortalExpiryMs: number | null;
  allLegPortalIds: Set<string>;
  stopNumberByZoneId: Map<string, number>;
  availableGoldCount: number;
  upcomingWaitingCount: number;
  soonestUpcomingOpenMs: number | null;
  soonestUpcomingZoneName: string | null;
  shortfallReason: string | null;
}

interface ShortestTree {
  cost: Map<string, number>;
  hops: Map<string, number>;
  parent: Map<string, { prevId: string; portal: PortalConnection }>;
}

function buildAdjacency(
  zoneMap: Map<string, MappedZone>,
  portals: PortalConnection[],
  minPortalSize: PortalSize | 0,
  nowMs: number
): Map<string, Array<{ nextId: string; portal: PortalConnection }>> {
  const adj = new Map<string, Array<{ nextId: string; portal: PortalConnection }>>();
  for (const p of portals) {
    if (!zoneMap.has(p.fromZoneId) || !zoneMap.has(p.toZoneId)) continue;
    const isValid = isWorldPortal(p)
      ? 20 >= minPortalSize
      : p.expiresAtMs > nowMs && p.charges > 0 && p.size >= minPortalSize;
    if (!isValid) continue;

    const fwd = adj.get(p.fromZoneId) ?? [];
    fwd.push({ nextId: p.toZoneId, portal: p });
    adj.set(p.fromZoneId, fwd);

    if (p.isBidirectional) {
      const rev = adj.get(p.toZoneId) ?? [];
      rev.push({ nextId: p.fromZoneId, portal: p });
      adj.set(p.toZoneId, rev);
    }
  }
  return adj;
}

function runShortestTree(
  fromZoneId: string,
  zoneMap: Map<string, MappedZone>,
  adj: Map<string, Array<{ nextId: string; portal: PortalConnection }>>,
  skipHostiles: boolean,
  nowMs: number
): ShortestTree {
  const cost = new Map<string, number>([[fromZoneId, 0]]);
  const hops = new Map<string, number>([[fromZoneId, 0]]);
  const parent = new Map<string, { prevId: string; portal: PortalConnection }>();
  const unvisited = new Set<string>([fromZoneId]);

  while (unvisited.size > 0) {
    let currId = '';
    let best = Infinity;
    for (const id of unvisited) {
      const c = cost.get(id) ?? Infinity;
      if (c < best) {
        best = c;
        currId = id;
      }
    }
    if (!currId) break;
    unvisited.delete(currId);

    const currHops = hops.get(currId) ?? 0;
    for (const edge of adj.get(currId) ?? []) {
      const nextZone = zoneMap.get(edge.nextId);
      if (!nextZone) continue;
      const contested = isZoneActivelyContested(nextZone, nowMs);
      if (skipHostiles && contested) continue;

      const reds = getActiveRedsCount(nextZone, nowMs);
      const expiringSoon = isWorldPortal(edge.portal)
        ? 0
        : edge.portal.expiresAtMs - nowMs < 30 * 60_000
        ? 0.2
        : 0;
      const redsPenalty = reds > 0 ? 0.55 : 0;
      const altCost = best + 1 + redsPenalty + expiringSoon;

      if (altCost < (cost.get(edge.nextId) ?? Infinity)) {
        cost.set(edge.nextId, altCost);
        hops.set(edge.nextId, currHops + 1);
        parent.set(edge.nextId, { prevId: currId, portal: edge.portal });
        unvisited.add(edge.nextId);
      }
    }
  }

  return { cost, hops, parent };
}

function reconstructPath(
  fromId: string,
  toId: string,
  tree: ShortestTree,
  zoneMap: Map<string, MappedZone>,
  nowMs: number
): PathResult {
  const targetZone = zoneMap.get(toId) ?? null;
  if (!targetZone || !tree.cost.has(toId)) {
    return {
      found: false,
      targetZone: null,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      reason: 'Unreachable on active portals.',
    };
  }

  if (fromId === toId) {
    return {
      found: true,
      targetZone,
      steps: [],
      totalHops: 0,
      bottleneckSize: null,
      soonestExpiryMs: null,
      hasRedsOnRoute: getActiveRedsCount(targetZone, nowMs) > 0,
      totalRedsOnRoute: getActiveRedsCount(targetZone, nowMs),
    };
  }

  const steps: PathStep[] = [];
  let cursor = toId;
  let bottleneck: PortalSize | null = null;
  let soonest: number | null = null;
  let totalReds = 0;

  while (cursor !== fromId) {
    const link = tree.parent.get(cursor);
    if (!link) break;
    const fromZ = zoneMap.get(link.prevId);
    const toZ = zoneMap.get(cursor);
    if (!fromZ || !toZ) break;
    totalReds += getActiveRedsCount(toZ, nowMs);
    steps.unshift({ portal: link.portal, fromZone: fromZ, toZone: toZ });

    const effSize: PortalSize = isWorldPortal(link.portal) ? 20 : link.portal.size;
    if (bottleneck === null || effSize < bottleneck) {
      bottleneck = effSize;
    }
    if (!isWorldPortal(link.portal) && (soonest === null || link.portal.expiresAtMs < soonest)) {
      soonest = link.portal.expiresAtMs;
    }
    cursor = link.prevId;
  }

  return {
    found: true,
    targetZone,
    steps,
    totalHops: steps.length,
    bottleneckSize: bottleneck,
    soonestExpiryMs: soonest,
    hasRedsOnRoute: totalReds > 0,
    totalRedsOnRoute: totalReds,
  };
}

export function resolveRotationStartZone(
  zones: MappedZone[],
  preferredGroupZones?: MappedZone[],
  playerZoneId?: string | null,
  selectedZoneId?: string | null
): { startZone: MappedZone | null; isHomeStart: boolean } {
  if (zones.length === 0) return { startZone: null, isHomeStart: false };
  const zoneById = new Map(zones.map((z) => [z.id, z]));

  const groupHome = preferredGroupZones?.find((z) => z.isHome && zoneById.has(z.id));
  if (groupHome) return { startZone: groupHome, isHomeStart: true };

  const anyHome = zones.find((z) => z.isHome);
  if (anyHome) return { startZone: anyHome, isHomeStart: true };

  if (playerZoneId && zoneById.has(playerZoneId)) {
    return { startZone: zoneById.get(playerZoneId)!, isHomeStart: false };
  }
  if (selectedZoneId && zoneById.has(selectedZoneId)) {
    return { startZone: zoneById.get(selectedZoneId)!, isHomeStart: false };
  }

  const anchor =
    preferredGroupZones?.find((z) => z.zoneKind === 'rest' || z.zoneKind === 'portal_city') ??
    preferredGroupZones?.[0] ??
    zones[0];
  return { startZone: anchor, isHomeStart: Boolean(anchor?.isHome) };
}

interface GoldCandidate {
  zone: MappedZone;
  state: RotationChestState;
  openInMs: number | null;
  largeGold: number;
  smallGold: number;
  readyGoldSlots: number;
  totalGoldSlots: number;
  redsCount: number;
  actionSlot: { slotId: string; kind: ChestTimerKind; label: string };
  hopsFromHome: number;
  costFromHome: number;
  score: number;
}

function evaluateGoldCandidate(
  zone: MappedZone,
  hopsFromHome: number,
  costFromHome: number,
  nowMs: number
): GoldCandidate | null {
  const db = lookupAlbionMap(zone.name);
  const counts = getAlbionMapCounts(db, zone.name);
  const hasGold =
    counts.largeGold > 0 || counts.smallGold > 0 || zone.zoneKind === 'gold_chest';
  if (!hasGold) return null;

  const summary = evaluateZoneChestSummary(zone, nowMs, 'gold');
  const legacyTimedMs = zone.features?.timedChest?.timer ?? 0;
  const legacyRespawning =
    summary.timedCount === 0 &&
    ((legacyTimedMs > nowMs) || (zone.chestStatus === 'respawning' && zone.chestRespawnMs > nowMs));

  let state: RotationChestState;
  let openInMs: number | null = null;
  let readyGoldSlots = 0;

  if (summary.openWindowCount > 0) {
    state = 'open_window';
    readyGoldSlots = summary.openWindowCount + summary.overdueCount + summary.untrackedCount;
  } else if (summary.overdueCount > 0) {
    state = 'overdue';
    readyGoldSlots = summary.overdueCount + summary.untrackedCount;
  } else if (summary.untrackedCount > 0 && !legacyRespawning) {
    state = 'ready';
    readyGoldSlots = summary.untrackedCount;
  } else if (summary.totalChests === 0 && !legacyRespawning) {
    state = 'ready';
    readyGoldSlots = 1;
  } else {
    state = 'waiting';
    const nextOpen =
      summary.soonestOpenAtMs ??
      (legacyTimedMs > nowMs ? legacyTimedMs : zone.chestRespawnMs > nowMs ? zone.chestRespawnMs : null);
    openInMs = nextOpen !== null ? Math.max(0, nextOpen - nowMs) : null;
    readyGoldSlots = 0;
  }

  // Pick best Gold slot to mark when player clears a Gold chest in this map
  const preferredSlot =
    summary.slots.find((s) => !s.evaluated) ??
    summary.slots.find((s) => s.evaluated?.stage === 'window_open') ??
    summary.slots.find((s) => s.evaluated?.stage === 'overdue') ??
    summary.slots[0];

  const fallbackKind: ChestTimerKind = counts.largeGold > 0 ? 'gold_large' : 'gold_small';
  const actionSlot = preferredSlot
    ? { slotId: preferredSlot.id, kind: preferredSlot.kind, label: preferredSlot.label }
    : {
        slotId: fallbackKind === 'gold_large' ? 'gl-1' : 'gs-1',
        kind: fallbackKind,
        label: CHEST_RESPAWN_SPECS[fallbackKind].shortLabel,
      };

  const tierWeight =
    zone.tier === 'T8' ? 1.5 : zone.tier === 'T7' ? 1.35 : zone.tier === 'T6' ? 1.2 : 1.0;
  const effLarge = counts.largeGold > 0 ? counts.largeGold : counts.smallGold === 0 ? 1 : 0;
  const effSmall = counts.smallGold;
  const baseValue = (effLarge * 12 + effSmall * 5 + readyGoldSlots * 2.5) * tierWeight;

  const stateMult =
    state === 'open_window'
      ? 1.35
      : state === 'overdue'
      ? 1.25
      : state === 'ready'
      ? 1.0
      : Math.max(0.18, 0.55 - ((openInMs ?? 120 * 60_000) / (180 * 60_000)) * 0.35);

  const score = (baseValue * stateMult) / (Math.max(0.8, costFromHome) + 0.65);

  return {
    zone,
    state,
    openInMs,
    largeGold: counts.largeGold,
    smallGold: counts.smallGold,
    readyGoldSlots,
    totalGoldSlots: Math.max(1, summary.totalChests),
    redsCount: getActiveRedsCount(zone, nowMs),
    actionSlot,
    hopsFromHome,
    costFromHome,
    score,
  };
}

/**
 * Computes the optimal Golden Chest Rotation starting from `startZoneId` (Home priority)
 * up to `targetCount` stops (default 10, adjustable 1..10, automatically shrinking if fewer
 * reachable Golden Chest maps are currently available).
 * Optimizes visit order via priority Nearest-Neighbor + 2-Opt local search to minimize total hops.
 */
export function computeBestGoldRotation(
  zones: MappedZone[],
  portals: PortalConnection[],
  startZoneId: string | null,
  nowMs: number,
  options?: GoldRotationOptions
): GoldRotationPlan {
  const requestedCount = Math.max(1, Math.min(10, Math.round(options?.targetCount ?? 10)));
  const skipHostiles = options?.skipHostiles ?? true;
  const includeWaiting = options?.includeWaiting ?? false;
  const excludedZoneIds = options?.excludedZoneIds;
  const minPortalSize = options?.minPortalSize ?? 0;

  const emptyPlan = (
    startZone: MappedZone | null,
    reason: string | null
  ): GoldRotationPlan => ({
    requestedCount,
    actualCount: 0,
    startZone,
    isHomeStart: Boolean(startZone?.isHome),
    stops: [],
    returnHomeLeg: null,
    totalHops: 0,
    returnHomeHops: 0,
    totalLargeGold: 0,
    totalSmallGold: 0,
    totalReadyChests: 0,
    bottleneckSize: null,
    soonestPortalExpiryMs: null,
    allLegPortalIds: new Set(),
    stopNumberByZoneId: new Map(),
    availableGoldCount: 0,
    upcomingWaitingCount: 0,
    soonestUpcomingOpenMs: null,
    soonestUpcomingZoneName: null,
    shortfallReason: reason,
  });

  if (zones.length === 0) {
    return emptyPlan(null, 'No mapped zones available.');
  }

  const zoneMap = new Map(zones.map((z) => [z.id, z]));
  const startZone =
    (startZoneId ? zoneMap.get(startZoneId) : undefined) ??
    zones.find((z) => z.isHome) ??
    zones[0];

  if (!startZone) {
    return emptyPlan(null, 'Select or set a Home map to build a rotation.');
  }

  const adj = buildAdjacency(zoneMap, portals, minPortalSize, nowMs);
  const homeTree = runShortestTree(startZone.id, zoneMap, adj, skipHostiles, nowMs);

  const readyPool: GoldCandidate[] = [];
  const waitingPool: GoldCandidate[] = [];

  for (const [zid, cCost] of homeTree.cost.entries()) {
    if (zid === startZone.id) continue;
    if (excludedZoneIds?.has(zid)) continue;
    const z = zoneMap.get(zid);
    if (!z) continue;
    if (skipHostiles && isZoneActivelyContested(z, nowMs)) continue;

    const cand = evaluateGoldCandidate(z, homeTree.hops.get(zid) ?? 0, cCost, nowMs);
    if (!cand) continue;
    if (cand.state === 'waiting') {
      waitingPool.push(cand);
    } else {
      readyPool.push(cand);
    }
  }

  waitingPool.sort((a, b) => (a.openInMs ?? Infinity) - (b.openInMs ?? Infinity));
  const soonestWaiting = waitingPool[0] ?? null;

  const activePool = includeWaiting ? [...readyPool, ...waitingPool] : readyPool;
  activePool.sort((a, b) => b.score - a.score);

  if (activePool.length === 0) {
    const reason =
      waitingPool.length > 0
        ? `0 ready Gold maps right now (${waitingPool.length} respawning — next opens in ${Math.max(
            1,
            Math.ceil((soonestWaiting?.openInMs ?? 60_000) / 60_000)
          )}m at ${soonestWaiting?.zone.name}).`
        : skipHostiles
        ? 'No safe reachable Golden Chest maps from Home (try enabling Live World filter or check Skip PvP).'
        : 'No reachable Golden Chest maps connected to Home.';
    return {
      ...emptyPlan(startZone, reason),
      upcomingWaitingCount: waitingPool.length,
      soonestUpcomingOpenMs: soonestWaiting?.openInMs ?? null,
      soonestUpcomingZoneName: soonestWaiting?.zone.name ?? null,
    };
  }

  const chosen = activePool.slice(0, requestedCount);
  const chosenIds = chosen.map((c) => c.zone.id);
  const candById = new Map(chosen.map((c) => [c.zone.id, c]));

  // Precompute shortest trees for each chosen stop so 2-opt tour optimization is O(1) lookup
  const treeByNodeId = new Map<string, ShortestTree>([[startZone.id, homeTree]]);
  for (const cid of chosenIds) {
    treeByNodeId.set(cid, runShortestTree(cid, zoneMap, adj, skipHostiles, nowMs));
  }

  const edgeCost = (fromId: string, toId: string): number => {
    const c = treeByNodeId.get(fromId)?.cost.get(toId);
    return c !== undefined ? c : 100_000;
  };

  // Greedy Nearest-Neighbor initial tour from Home
  const remaining = new Set(chosenIds);
  const tour: string[] = [];
  let currentId = startZone.id;

  while (remaining.size > 0) {
    let bestNext = '';
    let bestStepScore = Infinity;
    for (const cid of remaining) {
      const c = candById.get(cid)!;
      const travel = edgeCost(currentId, cid);
      const waitBias = c.state === 'waiting' ? 4.5 + (c.openInMs ?? 0) / (30 * 60_000) : 0;
      const openBonus = c.state === 'open_window' ? -0.9 : c.state === 'overdue' ? -0.6 : 0;
      const valueBias = -(c.largeGold * 0.18 + c.smallGold * 0.06);
      const rank = travel + waitBias + openBonus + valueBias;
      if (rank < bestStepScore) {
        bestStepScore = rank;
        bestNext = cid;
      }
    }
    if (!bestNext) break;
    tour.push(bestNext);
    remaining.delete(bestNext);
    currentId = bestNext;
  }

  // 2-Opt Local Search to untangle crossings & minimize total tour hops
  const tourCost = (order: string[]): number => {
    if (order.length === 0) return 0;
    let total = edgeCost(startZone.id, order[0]);
    for (let i = 0; i < order.length - 1; i++) {
      total += edgeCost(order[i], order[i + 1]);
    }
    // Slight weight (0.35) on clean return toward Home so loop finishes near base
    total += edgeCost(order[order.length - 1], startZone.id) * 0.35;
    return total;
  };

  if (tour.length >= 3) {
    let improved = true;
    let bestTotal = tourCost(tour);
    for (let pass = 0; pass < 20 && improved; pass++) {
      improved = false;
      for (let i = 0; i < tour.length - 1; i++) {
        for (let j = i + 1; j < tour.length; j++) {
          const candTour = [
            ...tour.slice(0, i),
            ...tour.slice(i, j + 1).reverse(),
            ...tour.slice(j + 1),
          ];
          const cVal = tourCost(candTour);
          if (cVal + 1e-6 < bestTotal) {
            bestTotal = cVal;
            tour.splice(0, tour.length, ...candTour);
            improved = true;
          }
        }
      }
    }
  }

  // Assemble ordered rotation legs & metrics
  const stops: GoldRotationStop[] = [];
  const allLegPortalIds = new Set<string>();
  const stopNumberByZoneId = new Map<string, number>();

  let prevId = startZone.id;
  let cumulativeHops = 0;
  let totalLargeGold = 0;
  let totalSmallGold = 0;
  let totalReadyChests = 0;
  let bottleneckSize: PortalSize | null = null;
  let soonestPortalExpiryMs: number | null = null;

  for (let i = 0; i < tour.length; i++) {
    const cid = tour[i];
    const cand = candById.get(cid)!;
    const prevTree = treeByNodeId.get(prevId)!;
    const leg = reconstructPath(prevId, cid, prevTree, zoneMap, nowMs);

    cumulativeHops += leg.totalHops;
    totalLargeGold += cand.largeGold;
    totalSmallGold += cand.smallGold;
    totalReadyChests += cand.readyGoldSlots;

    for (const s of leg.steps) {
      allLegPortalIds.add(s.portal.id);
    }
    if (leg.bottleneckSize !== null && (bottleneckSize === null || leg.bottleneckSize < bottleneckSize)) {
      bottleneckSize = leg.bottleneckSize;
    }
    if (
      leg.soonestExpiryMs !== null &&
      (soonestPortalExpiryMs === null || leg.soonestExpiryMs < soonestPortalExpiryMs)
    ) {
      soonestPortalExpiryMs = leg.soonestExpiryMs;
    }

    const stepNumber = i + 1;
    stopNumberByZoneId.set(cid, stepNumber);
    stops.push({
      stepNumber,
      zone: cand.zone,
      state: cand.state,
      openInMs: cand.openInMs,
      largeGold: cand.largeGold,
      smallGold: cand.smallGold,
      readyGoldSlots: cand.readyGoldSlots,
      totalGoldSlots: cand.totalGoldSlots,
      redsCount: cand.redsCount,
      actionSlot: cand.actionSlot,
      legFromPrev: leg,
      cumulativeHops,
    });
    prevId = cid;
  }

  const lastStopId = tour[tour.length - 1];
  const lastTree = treeByNodeId.get(lastStopId)!;
  const returnHomeLegRaw = reconstructPath(lastStopId, startZone.id, lastTree, zoneMap, nowMs);
  const returnHomeLeg = returnHomeLegRaw.found ? returnHomeLegRaw : null;

  let shortfallReason: string | null = null;
  if (stops.length < requestedCount) {
    shortfallReason =
      waitingPool.length > 0 && !includeWaiting
        ? `${stops.length} of ${requestedCount} ready (${waitingPool.length} more respawning)`
        : `Only ${stops.length} of ${requestedCount} Gold maps reachable`;
  }

  return {
    requestedCount,
    actualCount: stops.length,
    startZone,
    isHomeStart: Boolean(startZone.isHome),
    stops,
    returnHomeLeg,
    totalHops: cumulativeHops,
    returnHomeHops: returnHomeLeg?.totalHops ?? 0,
    totalLargeGold,
    totalSmallGold,
    totalReadyChests,
    bottleneckSize,
    soonestPortalExpiryMs,
    allLegPortalIds,
    stopNumberByZoneId,
    availableGoldCount: readyPool.length,
    upcomingWaitingCount: waitingPool.length,
    soonestUpcomingOpenMs: soonestWaiting?.openInMs ?? null,
    soonestUpcomingZoneName: soonestWaiting?.zone.name ?? null,
    shortfallReason,
  };
}
