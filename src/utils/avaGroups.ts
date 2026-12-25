import { getAlbionMapCounts, getGoldChestCounts } from '../data/avaRoadsCatalog';
import { NON_ROADS_NODE_SIZE, ROADS_NODE_SIZE } from '../data/mapShapes';
import { evaluateZoneChestSummary, isWorldPortal, lookupAlbionMap } from './avaDecoder';
import type { HuntFilterMode, MappedZone, PortalConnection } from '../types/ava';

export interface GroupPalette {
  border: string;
  bg: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  dot: string;
}

const GROUP_PALETTES: GroupPalette[] = [
  {
    border: 'rgba(245, 158, 11, 0.35)',
    bg: 'rgba(245, 158, 11, 0.03)',
    badgeBg: 'rgba(120, 53, 15, 0.72)',
    badgeBorder: 'rgba(251, 191, 36, 0.6)',
    badgeText: '#fde68a',
    dot: '#fbbf24',
  },
  {
    border: 'rgba(56, 189, 248, 0.4)',
    bg: 'rgba(56, 189, 248, 0.035)',
    badgeBg: 'rgba(12, 74, 110, 0.78)',
    badgeBorder: 'rgba(56, 189, 248, 0.65)',
    badgeText: '#bae6fd',
    dot: '#38bdf8',
  },
  {
    border: 'rgba(168, 85, 247, 0.4)',
    bg: 'rgba(168, 85, 247, 0.035)',
    badgeBg: 'rgba(88, 28, 135, 0.78)',
    badgeBorder: 'rgba(192, 132, 252, 0.65)',
    badgeText: '#e9d5ff',
    dot: '#c084fc',
  },
  {
    border: 'rgba(52, 211, 153, 0.4)',
    bg: 'rgba(52, 211, 153, 0.035)',
    badgeBg: 'rgba(6, 78, 59, 0.78)',
    badgeBorder: 'rgba(52, 211, 153, 0.65)',
    badgeText: '#a7f3d0',
    dot: '#34d399',
  },
  {
    border: 'rgba(244, 114, 182, 0.4)',
    bg: 'rgba(244, 114, 182, 0.035)',
    badgeBg: 'rgba(131, 24, 67, 0.78)',
    badgeBorder: 'rgba(244, 114, 182, 0.65)',
    badgeText: '#fbcfe8',
    dot: '#f472b6',
  },
];

export function getZoneOwnerUid(zone: MappedZone): string {
  const raw = (zone.createdBy || zone.updatedBy || 'local-scout').trim();
  return raw || 'local-scout';
}

export interface ZoneGroup {
  id: string;
  index: number;
  label: string;
  zones: MappedZone[];
  zoneIds: Set<string>;
  ownerUid: string | null;
  ownerUids: string[];
  teamNames: string[];
  teamRoomCodes: string[];
  goldCount: number;
  goldZoneCount: number;
  largeGoldCount: number;
  smallGoldCount: number;
  greenCount: number;
  blueCount: number;
  timedChestCount: number;
  openWindowCount: number;
  overdueCount: number;
  despawningCount: number;
  waitingCount: number;
  nextChestOpenAtMs: number | null;
  nextChestZoneName: string | null;
  previewNames: string[];
  hasHome: boolean;
  homeZone: MappedZone | null;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
    cx: number;
    cy: number;
  };
  palette: GroupPalette;
}

export function getZoneNodeSize(zone: MappedZone): number {
  const db = lookupAlbionMap(zone.name);
  const mapType = db?.isRoadsHideout
    ? 'roadsHideout'
    : db?.mapType ??
      (zone.zoneKind === 'rest'
        ? 'roadsHideout'
        : zone.zoneKind === 'portal_city'
        ? 'other'
        : 'roads');
  const isRoads =
    mapType === 'roads' ||
    mapType === 'roadsHideout' ||
    zone.zoneKind === 'gold_chest' ||
    zone.zoneKind === 'blue_chest' ||
    zone.zoneKind === 'green_chest' ||
    zone.zoneKind === 'resource' ||
    zone.zoneKind === 'rest';
  return isRoads ? ROADS_NODE_SIZE : NON_ROADS_NODE_SIZE;
}

export function computeZoneGroups(
  zones: MappedZone[],
  portals: PortalConnection[],
  nowMs: number = Date.now(),
  huntFilter: HuntFilterMode = 'all'
): {
  groups: ZoneGroup[];
  zoneToGroup: Map<string, ZoneGroup>;
} {
  if (zones.length === 0) {
    return { groups: [], zoneToGroup: new Map() };
  }

  const adj = new Map<string, string[]>();
  const zoneIdsSet = new Set(zones.map((z) => z.id));

  for (const z of zones) {
    adj.set(z.id, []);
  }
  for (const p of portals) {
    if (!zoneIdsSet.has(p.fromZoneId) || !zoneIdsSet.has(p.toZoneId)) continue;
    adj.get(p.fromZoneId)?.push(p.toZoneId);
    adj.get(p.toZoneId)?.push(p.fromZoneId);
  }

  const visited = new Set<string>();
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const rawComponents: MappedZone[][] = [];

  for (const z of zones) {
    if (visited.has(z.id)) continue;
    const queue = [z.id];
    visited.add(z.id);
    const comp: MappedZone[] = [];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currZone = zoneById.get(curr);
      if (currZone) comp.push(currZone);
      for (const next of adj.get(curr) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    rawComponents.push(comp);
  }

  // Sort components stably: Home group first, then leftmost minX, then largest
  rawComponents.sort((a, b) => {
    const aHome = a.some((z) => z.isHome);
    const bHome = b.some((z) => z.isHome);
    if (aHome !== bHome) return aHome ? -1 : 1;
    const aMinX = Math.min(...a.map((z) => z.x));
    const bMinX = Math.min(...b.map((z) => z.x));
    if (Math.abs(aMinX - bMinX) > 250) return aMinX - bMinX;
    return b.length - a.length;
  });

  const groups: ZoneGroup[] = rawComponents.map((compZones, idx) => {
    const pad = 80;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const cz of compZones) {
      const half = getZoneNodeSize(cz) / 2;
      minX = Math.min(minX, cz.x - half - pad);
      minY = Math.min(minY, cz.y - half - pad);
      maxX = Math.max(maxX, cz.x + half + pad);
      maxY = Math.max(maxY, cz.y + half + pad);
    }

    let goldZoneCount = 0;
    let largeGoldCount = 0;
    let smallGoldCount = 0;
    let greenCount = 0;
    let blueCount = 0;
    let timedChestCount = 0;
    let openWindowCount = 0;
    let overdueCount = 0;
    let despawningCount = 0;
    let waitingCount = 0;
    let nextChestOpenAtMs: number | null = null;
    let nextChestZoneName: string | null = null;

    for (const cz of compZones) {
      const db = lookupAlbionMap(cz.name);
      const allCounts = getAlbionMapCounts(db, cz.name);
      const counts = getGoldChestCounts(db, cz.name);
      if (counts.largeGold > 0 || counts.smallGold > 0 || cz.zoneKind === 'gold_chest') {
        goldZoneCount++;
      }
      largeGoldCount += counts.largeGold;
      smallGoldCount += counts.smallGold;
      greenCount += allCounts.green;
      blueCount += allCounts.blue;

      const summary = evaluateZoneChestSummary(cz, nowMs, huntFilter);
      timedChestCount += summary.timedCount;
      openWindowCount += summary.openWindowCount;
      overdueCount += summary.overdueCount;
      despawningCount += summary.despawningCount;
      waitingCount += summary.waitingCount;
      if (
        summary.soonestOpenAtMs !== null &&
        summary.soonestOpenAtMs > nowMs &&
        (nextChestOpenAtMs === null || summary.soonestOpenAtMs < nextChestOpenAtMs)
      ) {
        nextChestOpenAtMs = summary.soonestOpenAtMs;
        nextChestZoneName = cz.name;
      }
    }

    const orderedPreview = [...compZones]
      .sort((a, b) => {
        if (a.isHome !== b.isHome) return a.isHome ? -1 : 1;
        const aCity = a.zoneKind === 'portal_city' ? 0 : 1;
        const bCity = b.zoneKind === 'portal_city' ? 0 : 1;
        if (aCity !== bCity) return aCity - bCity;
        return a.x - b.x;
      })
      .slice(0, 3)
      .map((cz) => cz.name);

    const stableSeed = compZones
      .map((cz) => cz.id)
      .sort()
      .join('|');
    const ownerUids = Array.from(new Set(compZones.map((cz) => getZoneOwnerUid(cz))));
    const ownerUid = ownerUids.length === 1 ? ownerUids[0] : ownerUids[0] ?? null;
    const teamNameSet = new Set<string>();
    const teamRoomCodeSet = new Set<string>();
    const codesWithNamedTeam = new Set<string>();
    for (const cz of compZones) {
      const code = typeof cz.teamRoomCode === 'string' ? cz.teamRoomCode.trim() : '';
      const tName = typeof cz.teamName === 'string' ? cz.teamName.trim() : '';
      if (code) teamRoomCodeSet.add(code);
      if (tName) {
        teamNameSet.add(tName);
        if (code) codesWithNamedTeam.add(code.toUpperCase());
      }
    }
    // Fallback for older zones persisted with only `updatedBy`/`createdBy: "room-AVA-..."`
    for (const cz of compZones) {
      const explicitName = typeof cz.teamName === 'string' ? cz.teamName.trim() : '';
      if (explicitName) continue;
      const actor = `${cz.updatedBy ?? ''} ${cz.createdBy ?? ''}`;
      const match = actor.match(/\broom-(AVA-[A-Z0-9]+)\b/i);
      if (match) {
        const legacyCode = match[1].toUpperCase();
        teamRoomCodeSet.add(legacyCode);
        if (!codesWithNamedTeam.has(legacyCode)) {
          teamNameSet.add(legacyCode);
        }
      }
    }
    const teamNames = Array.from(teamNameSet);
    const teamRoomCodes = Array.from(teamRoomCodeSet);
    const homeZone = compZones.find((cz) => cz.isHome) ?? null;
    const index = idx + 1;
    return {
      id: `grp-${stableSeed}`,
      index,
      label: `Jump ${index}`,
      zones: compZones,
      zoneIds: new Set(compZones.map((cz) => cz.id)),
      ownerUid,
      ownerUids,
      teamNames,
      teamRoomCodes,
      goldCount: largeGoldCount + smallGoldCount,
      goldZoneCount,
      largeGoldCount,
      smallGoldCount,
      greenCount,
      blueCount,
      timedChestCount,
      openWindowCount,
      overdueCount,
      despawningCount,
      waitingCount,
      nextChestOpenAtMs,
      nextChestZoneName,
      previewNames: orderedPreview,
      hasHome: Boolean(homeZone),
      homeZone,
      bounds: {
        minX,
        minY,
        maxX,
        maxY,
        width: maxX - minX,
        height: maxY - minY,
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
      },
      palette: GROUP_PALETTES[idx % GROUP_PALETTES.length],
    };
  });

  const zoneToGroup = new Map<string, ZoneGroup>();
  for (const g of groups) {
    for (const id of g.zoneIds) {
      zoneToGroup.set(id, g);
    }
  }

  return { groups, zoneToGroup };
}

export function computeNewGroupOrigin(groups: ZoneGroup[]): { x: number; y: number } {
  if (groups.length === 0) {
    return { x: 400, y: 400 };
  }
  const maxRight = Math.max(...groups.map((g) => g.bounds.maxX));
  const minTop = Math.min(...groups.map((g) => g.bounds.minY));
  const maxBottom = Math.max(...groups.map((g) => g.bounds.maxY));

  if (maxRight > 7000) {
    return {
      x: 420,
      y: Math.min(8500, Math.round(maxBottom + 420)),
    };
  }
  return {
    x: Math.max(-8500, Math.min(8500, Math.round(maxRight + 420))),
    y: Math.max(-8500, Math.min(8500, Math.round(minTop + 260))),
  };
}

/**
 * When two separate Jump Groups become linked, smoothly translates the smaller
 * group's zones so its connecting node sits ~460px from the anchor node without
 * overlapping any zone in the stationary group.
 */
export function computeMergedGroupShift(
  anchorZone: MappedZone,
  movingAnchorZone: MappedZone,
  movingGroupZones: MappedZone[],
  stationaryGroupZones: MappedZone[]
): Array<{ zoneId: string; x: number; y: number }> {
  const currentDist = Math.hypot(
    movingAnchorZone.x - anchorZone.x,
    movingAnchorZone.y - anchorZone.y
  );
  // Already comfortably close and connected without colliding
  const alreadyHasOverlap = movingGroupZones.some((mz) =>
    stationaryGroupZones.some(
      (sz) =>
        Math.hypot(sz.x - mz.x, sz.y - mz.y) <
        (getZoneNodeSize(sz) + getZoneNodeSize(mz)) / 2 + 80
    )
  );
  if (currentDist <= 900 && currentDist >= 400 && !alreadyHasOverlap) return [];

  const angles = [
    0,
    Math.PI / 3,
    -Math.PI / 3,
    (2 * Math.PI) / 3,
    -(2 * Math.PI) / 3,
    Math.PI,
    Math.PI / 2,
    -Math.PI / 2,
  ];

  let bestDx = 0;
  let bestDy = 0;
  let foundNonOverlapping = false;

  for (let ring = 0; ring < 6 && !foundNonOverlapping; ring++) {
    const radius = 500 + ring * 260;
    for (const ang of angles) {
      const targetX = Math.round(anchorZone.x + Math.cos(ang) * radius);
      const targetY = Math.round(anchorZone.y + Math.sin(ang) * radius);
      const dx = targetX - movingAnchorZone.x;
      const dy = targetY - movingAnchorZone.y;

      const overlaps = movingGroupZones.some((mz) => {
        const nx = mz.x + dx;
        const ny = mz.y + dy;
        return stationaryGroupZones.some(
          (sz) =>
            Math.hypot(sz.x - nx, sz.y - ny) <
            (getZoneNodeSize(sz) + getZoneNodeSize(mz)) / 2 + 80
        );
      });

      if (!overlaps) {
        bestDx = dx;
        bestDy = dy;
        foundNonOverlapping = true;
        break;
      }
    }
  }

  if (!foundNonOverlapping) {
    bestDx = Math.round(anchorZone.x + 540 - movingAnchorZone.x);
    bestDy = Math.round(anchorZone.y - movingAnchorZone.y);
  }

  if (bestDx === 0 && bestDy === 0) return [];

  return movingGroupZones.map((z) => ({
    zoneId: z.id,
    x: Math.max(-9400, Math.min(9400, Math.round(z.x + bestDx))),
    y: Math.max(-9400, Math.min(9400, Math.round(z.y + bestDy))),
  }));
}

export interface AutoOrganizeOptions {
  /** Preserve relative vertical/horizontal ordering inferred from current coordinates (great after user drags a map). */
  preserveOrderFromCoords?: boolean;
  /** Keep a single group centered around its current centroid so local auto-fix never jars the camera. */
  keepSingleGroupAnchor?: boolean;
  /** Optional preferred root/anchor zone ID when picking the left-side starting node of its group. */
  preferredAnchorZoneId?: string | null;
}

function clampCoord(val: number): number {
  return Math.max(-9400, Math.min(9400, Math.round(val / 10) * 10));
}

function minClearanceBetween(a: MappedZone, b: MappedZone): number {
  return getZoneNodeSize(a) / 2 + getZoneNodeSize(b) / 2 + 100;
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pickGroupRoot(
  compZones: MappedZone[],
  adj: Map<string, string[]>,
  preferredAnchorZoneId?: string | null
): MappedZone {
  let best = compZones[0];
  let bestScore = -Infinity;
  for (const z of compZones) {
    const deg = (adj.get(z.id) ?? []).length;
    let score = deg * 45 - z.x * 0.008;
    if (z.isHome) score += 10000;
    if (preferredAnchorZoneId && z.id === preferredAnchorZoneId && !z.isHome) score += 180;
    if (z.zoneKind === 'rest') score += 420;
    else if (z.zoneKind === 'portal_city') score += 360;
    else if (z.tier === 'Royal' || z.tier === 'Brecilien' || z.tier === 'BZ') score += 260;
    if (score > bestScore) {
      bestScore = score;
      best = z;
    }
  }
  return best;
}

function layoutComponentCleanly(
  compZones: MappedZone[],
  portals: PortalConnection[],
  options?: AutoOrganizeOptions
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>();
  if (compZones.length === 0) return result;
  if (compZones.length === 1) {
    result.set(compZones[0].id, { x: 0, y: 0 });
    return result;
  }

  const compIds = new Set(compZones.map((z) => z.id));
  const zoneById = new Map(compZones.map((z) => [z.id, z]));
  const adj = new Map<string, string[]>();
  const neighborSet = new Map<string, Set<string>>();
  for (const z of compZones) {
    adj.set(z.id, []);
    neighborSet.set(z.id, new Set());
  }
  const uniqueEdges: Array<[string, string]> = [];
  const seenEdgeKeys = new Set<string>();

  for (const p of portals) {
    if (!compIds.has(p.fromZoneId) || !compIds.has(p.toZoneId)) continue;
    if (p.fromZoneId === p.toZoneId) continue;
    const key = [p.fromZoneId, p.toZoneId].sort().join('::');
    if (seenEdgeKeys.has(key)) continue;
    seenEdgeKeys.add(key);
    uniqueEdges.push([p.fromZoneId, p.toZoneId]);
    adj.get(p.fromZoneId)!.push(p.toZoneId);
    adj.get(p.toZoneId)!.push(p.fromZoneId);
    neighborSet.get(p.fromZoneId)!.add(p.toZoneId);
    neighborSet.get(p.toZoneId)!.add(p.fromZoneId);
  }

  const root = pickGroupRoot(compZones, adj, options?.preferredAnchorZoneId);

  // Build BFS layer & spanning tree
  const layer = new Map<string, number>([[root.id, 0]]);
  const parent = new Map<string, string | null>([[root.id, null]]);
  const treeChildren = new Map<string, string[]>();
  for (const z of compZones) treeChildren.set(z.id, []);

  const queue: string[] = [root.id];
  while (queue.length > 0) {
    const u = queue.shift()!;
    const uLayer = layer.get(u)!;
    const neighbors = [...(adj.get(u) ?? [])];
    // Deterministic pre-sort of neighbors
    neighbors.sort((aId, bId) => {
      const a = zoneById.get(aId)!;
      const b = zoneById.get(bId)!;
      if (options?.preserveOrderFromCoords) {
        if (Math.abs(a.y - b.y) > 25) return a.y - b.y;
        return a.x - b.x;
      }
      const degDiff = (adj.get(bId)?.length ?? 0) - (adj.get(aId)?.length ?? 0);
      if (degDiff !== 0) return degDiff;
      return a.name.localeCompare(b.name);
    });

    for (const v of neighbors) {
      if (!layer.has(v)) {
        layer.set(v, uLayer + 1);
        parent.set(v, u);
        treeChildren.get(u)!.push(v);
        queue.push(v);
      }
    }
  }

  // Compute subtree leaf spans & depths for balanced vertical ordering
  const leafSpan = new Map<string, number>();
  const subtreeDepth = new Map<string, number>();
  const computeSubtreeStats = (id: string): { leaves: number; depth: number } => {
    const children = treeChildren.get(id) ?? [];
    if (children.length === 0) {
      leafSpan.set(id, 1);
      subtreeDepth.set(id, 0);
      return { leaves: 1, depth: 0 };
    }
    let totalLeaves = 0;
    let maxChildDepth = 0;
    for (const c of children) {
      const st = computeSubtreeStats(c);
      totalLeaves += st.leaves;
      maxChildDepth = Math.max(maxChildDepth, st.depth + 1);
    }
    leafSpan.set(id, totalLeaves);
    subtreeDepth.set(id, maxChildDepth);
    return { leaves: totalLeaves, depth: maxChildDepth };
  };
  computeSubtreeStats(root.id);

  // Order children cleanly: preserve user Y-order if requested, otherwise center-balanced fan-out
  const orderChildren = (id: string) => {
    const children = treeChildren.get(id) ?? [];
    if (children.length > 1) {
      if (options?.preserveOrderFromCoords) {
        children.sort((aId, bId) => {
          const a = zoneById.get(aId)!;
          const b = zoneById.get(bId)!;
          if (Math.abs(a.y - b.y) > 20) return a.y - b.y;
          return a.x - b.x;
        });
      } else {
        // Sort heaviest/deepest first, then alternate placement around center so largest subtree sits cleanly
        const byWeight = [...children].sort((aId, bId) => {
          const lDiff = (leafSpan.get(bId) ?? 1) - (leafSpan.get(aId) ?? 1);
          if (lDiff !== 0) return lDiff;
          const dDiff = (subtreeDepth.get(bId) ?? 0) - (subtreeDepth.get(aId) ?? 0);
          if (dDiff !== 0) return dDiff;
          return zoneById.get(aId)!.name.localeCompare(zoneById.get(bId)!.name);
        });
        const balanced: string[] = [];
        for (let i = 0; i < byWeight.length; i++) {
          if (i % 2 === 0) balanced.push(byWeight[i]);
          else balanced.unshift(byWeight[i]);
        }
        treeChildren.set(id, balanced);
      }
    }
    for (const c of treeChildren.get(id) ?? []) {
      orderChildren(c);
    }
  };
  orderChildren(root.id);

  // Spacing constants tuned for 340px Roads diamonds + captions + portal midpoint pills
  const COL_SPACING_X = 510;
  const ROW_UNIT_Y = 400;

  const pos = new Map<string, { x: number; y: number }>();

  const assignTreeCoords = (id: string, topLane: number) => {
    const children = treeChildren.get(id) ?? [];
    const span = leafSpan.get(id) ?? 1;
    const x = (layer.get(id) ?? 0) * COL_SPACING_X;

    if (children.length === 0) {
      pos.set(id, { x, y: (topLane + 0.5) * ROW_UNIT_Y });
      return;
    }

    let cursor = topLane;
    const childYs: number[] = [];
    for (const c of children) {
      const cSpan = leafSpan.get(c) ?? 1;
      assignTreeCoords(c, cursor);
      childYs.push(pos.get(c)!.y);
      cursor += cSpan;
    }

    const minY = childYs[0];
    const maxY = childYs[childYs.length - 1];
    const centerY =
      children.length === 1 ? childYs[0] : (minY + maxY) / 2 || (topLane + span / 2) * ROW_UNIT_Y;
    pos.set(id, { x, y: centerY });
  };

  assignTreeCoords(root.id, 0);

  // Gentle vertical barycenter pass for cycle edges so loops look symmetric without breaking hierarchy
  if (uniqueEdges.length > compZones.length - 1) {
    const orderedIds = compZones
      .map((z) => z.id)
      .sort((a, b) => (layer.get(a) ?? 0) - (layer.get(b) ?? 0));

    for (let iter = 0; iter < 4; iter++) {
      for (const id of orderedIds) {
        if (id === root.id) continue;
        const pId = parent.get(id);
        const nbs = adj.get(id) ?? [];
        if (nbs.length <= 1) continue;
        let sumY = 0;
        let wSum = 0;
        for (const nb of nbs) {
          const w = nb === pId ? 2 : 1;
          sumY += pos.get(nb)!.y * w;
          wSum += w;
        }
        const cur = pos.get(id)!;
        const targetY = sumY / Math.max(1, wSum);
        cur.y = cur.y * 0.72 + targetY * 0.28;
      }
    }
  }

  // Edge-clearance micro-nudge: if a chord edge in the same column crosses straight through another diamond,
  // slightly stagger the chord nodes horizontally so every link remains visually clear.
  for (const [u, v] of uniqueEdges) {
    const pu = pos.get(u)!;
    const pv = pos.get(v)!;
    for (const mid of compZones) {
      if (mid.id === u || mid.id === v) continue;
      const pm = pos.get(mid.id)!;
      const d = pointToSegmentDist(pm.x, pm.y, pu.x, pu.y, pv.x, pv.y);
      const minEdgeClear = getZoneNodeSize(mid) / 2 + 55;
      if (d < minEdgeClear) {
        if (Math.abs(pu.x - pv.x) < 120) {
          // Same-column chord crossing through an intermediate sibling: nudge sibling gently opposite
          pm.x += 170;
        } else {
          pm.y += pm.y >= (pu.y + pv.y) / 2 ? 150 : -150;
        }
      }
    }
  }

  // Strict pairwise separation pass so NO two nodes ever overlap regardless of cycles
  const ids = compZones.map((z) => z.id);
  for (let pass = 0; pass < 24; pass++) {
    let movedAny = false;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const za = zoneById.get(ids[i])!;
        const zb = zoneById.get(ids[j])!;
        const pa = pos.get(za.id)!;
        const pb = pos.get(zb.id)!;
        let dx = pb.x - pa.x;
        let dy = pb.y - pa.y;
        let dist = Math.hypot(dx, dy);
        const minDist = minClearanceBetween(za, zb);
        if (dist < minDist) {
          movedAny = true;
          if (dist < 1) {
            dx = 0;
            dy = 1;
            dist = 1;
          }
          const push = (minDist - dist) / 2 + 4;
          const ux = dx / dist;
          const uy = dy / dist;
          // Prefer vertical separation when nodes are stacked in the same column
          const weightX = Math.abs(ux) < 0.25 ? 0.35 : 1;
          const weightY = Math.abs(ux) < 0.25 ? 1.25 : 1;
          pa.x -= ux * push * weightX;
          pa.y -= uy * push * weightY;
          pb.x += ux * push * weightX;
          pb.y += uy * push * weightY;
        }
      }
    }
    if (!movedAny) break;
  }

  // Normalize so component top-left starts cleanly at (0, 0)
  let minX = Infinity;
  let minY = Infinity;
  for (const id of ids) {
    const z = zoneById.get(id)!;
    const p = pos.get(id)!;
    const half = getZoneNodeSize(z) / 2;
    minX = Math.min(minX, p.x - half);
    minY = Math.min(minY, p.y - half);
  }
  for (const id of ids) {
    const p = pos.get(id)!;
    result.set(id, {
      x: Math.round((p.x - minX) / 10) * 10,
      y: Math.round((p.y - minY) / 10) * 10,
    });
  }
  return result;
}

/**
 * Best-in-class Cartographic Auto-Organizer:
 * 1) Untangles internal nodes inside EVERY Jump Group (works for 1 group or many!)
 *    into a clean left-to-right layered tree with balanced vertical lanes and zero overlapping diamonds.
 * 2) Packs multiple Jump Groups into balanced 2D rows with crisp spacing.
 * 3) Respects `preserveOrderFromCoords` & `keepSingleGroupAnchor` so auto-fix on drag settles naturally.
 */
export function computeBestAutoOrganizePositions(
  zones: MappedZone[],
  portals: PortalConnection[],
  options?: AutoOrganizeOptions
): Array<{ zoneId: string; x: number; y: number }> {
  if (zones.length === 0) return [];
  const { groups } = computeZoneGroups(zones, portals);
  if (groups.length === 0) return [];

  const nextCoords = new Map<string, { x: number; y: number }>();

  const laidOutGroups = groups.map((g) => {
    const local = layoutComponentCleanly(g.zones, portals, options);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let localCx = 0;
    let localCy = 0;
    let oldCx = 0;
    let oldCy = 0;
    for (const z of g.zones) {
      const p = local.get(z.id)!;
      const half = getZoneNodeSize(z) / 2;
      minX = Math.min(minX, p.x - half);
      minY = Math.min(minY, p.y - half);
      maxX = Math.max(maxX, p.x + half);
      maxY = Math.max(maxY, p.y + half);
      localCx += p.x;
      localCy += p.y;
      oldCx += z.x;
      oldCy += z.y;
    }
    localCx /= g.zones.length;
    localCy /= g.zones.length;
    oldCx /= g.zones.length;
    oldCy /= g.zones.length;
    return {
      group: g,
      local,
      width: Math.max(240, maxX - minX),
      height: Math.max(240, maxY - minY),
      minX,
      minY,
      maxX,
      maxY,
      localCx,
      localCy,
      oldCx,
      oldCy,
    };
  });

  if (options?.keepSingleGroupAnchor) {
    // Live Auto-Fix mode: settle each group cleanly around its current centroid,
    // and only shift a group away if its bounding box overlaps another already-placed group.
    const placedBoxes: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
    const margin = 220;
    const boxesCollide = (
      a: { minX: number; minY: number; maxX: number; maxY: number },
      b: { minX: number; minY: number; maxX: number; maxY: number }
    ) =>
      a.minX - margin < b.maxX &&
      a.maxX + margin > b.minX &&
      a.minY - margin < b.maxY &&
      a.maxY + margin > b.minY;

    for (const item of laidOutGroups) {
      let shiftX = item.group.zones.length === 1 ? item.oldCx - item.local.get(item.group.zones[0].id)!.x : item.oldCx - item.localCx;
      let shiftY = item.group.zones.length === 1 ? item.oldCy - item.local.get(item.group.zones[0].id)!.y : item.oldCy - item.localCy;

      let candidateBox = {
        minX: item.minX + shiftX,
        minY: item.minY + shiftY,
        maxX: item.maxX + shiftX,
        maxY: item.maxY + shiftY,
      };

      if (placedBoxes.some((pb) => boxesCollide(candidateBox, pb))) {
        // Place neatly to the right of colliding groups (or wrap down if far right)
        const maxRight = Math.max(...placedBoxes.map((pb) => pb.maxX));
        const topAligned = Math.min(...placedBoxes.map((pb) => pb.minY));
        const maxBottom = Math.max(...placedBoxes.map((pb) => pb.maxY));
        if (maxRight + 260 + item.width <= 3800) {
          shiftX = maxRight + 260 - item.minX;
          shiftY = topAligned - item.minY;
        } else {
          shiftX = placedBoxes[0].minX - item.minX;
          shiftY = maxBottom + 240 - item.minY;
        }
        candidateBox = {
          minX: item.minX + shiftX,
          minY: item.minY + shiftY,
          maxX: item.maxX + shiftX,
          maxY: item.maxY + shiftY,
        };
      }

      placedBoxes.push(candidateBox);
      for (const z of item.group.zones) {
        const lp = item.local.get(z.id)!;
        nextCoords.set(z.id, {
          x: clampCoord(lp.x + shiftX),
          y: clampCoord(lp.y + shiftY),
        });
      }
    }
  } else {
    // Explicit Organize mode: pack all groups cleanly into balanced 2D rows
    const startX = 180;
    const startY = 180;
    const maxRowWidth = 3400;
    const gapX = 280;
    const gapY = 240;

    let cursorX = startX;
    let cursorY = startY;
    let rowMaxHeight = 0;

    for (const item of laidOutGroups) {
      if (cursorX > startX && cursorX + item.width > startX + maxRowWidth) {
        cursorX = startX;
        cursorY += rowMaxHeight + gapY;
        rowMaxHeight = 0;
      }

      const offsetX = cursorX - item.minX;
      const offsetY = cursorY - item.minY;

      for (const z of item.group.zones) {
        const lp = item.local.get(z.id)!;
        nextCoords.set(z.id, {
          x: clampCoord(lp.x + offsetX),
          y: clampCoord(lp.y + offsetY),
        });
      }

      cursorX += item.width + gapX;
      rowMaxHeight = Math.max(rowMaxHeight, item.height);
    }
  }

  const updates: Array<{ zoneId: string; x: number; y: number }> = [];
  for (const z of zones) {
    const next = nextCoords.get(z.id);
    if (!next) continue;
    if (Math.hypot(next.x - z.x, next.y - z.y) >= 8) {
      updates.push({ zoneId: z.id, x: next.x, y: next.y });
    }
  }
  return updates;
}

export function computeTidyGroupPositions(
  groups: ZoneGroup[],
  portals: PortalConnection[] = []
): Array<{ zoneId: string; x: number; y: number }> {
  const allZones = groups.flatMap((g) => g.zones);
  return computeBestAutoOrganizePositions(allZones, portals);
}

export interface ExpiredPortalCleanup {
  expiredPortals: PortalConnection[];
  expiredPortalIds: string[];
  orphanZones: MappedZone[];
  orphanZoneIds: string[];
}

/**
 * Finds all portal links whose timer has expired (expiresAtMs <= nowMs)
 * and identifies any non-home maps left disconnected (1-map non-home groups).
 */
export function computeExpiredPortalCleanup(
  zones: MappedZone[],
  portals: PortalConnection[],
  nowMs: number,
  skipPortalIds?: ReadonlySet<string>,
  skipOrphanZoneIds?: ReadonlySet<string>
): ExpiredPortalCleanup {
  const expiredPortals = portals.filter(
    (p) =>
      !isWorldPortal(p) &&
      Number.isFinite(p.expiresAtMs) &&
      p.expiresAtMs > 0 &&
      p.expiresAtMs <= nowMs &&
      (!skipPortalIds || !skipPortalIds.has(p.id))
  );

  if (expiredPortals.length === 0) {
    return {
      expiredPortals: [],
      expiredPortalIds: [],
      orphanZones: [],
      orphanZoneIds: [],
    };
  }

  const expiredIdSet = new Set(expiredPortals.map((p) => p.id));
  const remainingPortals = portals.filter((p) => !expiredIdSet.has(p.id));
  const hasPortalAfter = new Set<string>();
  for (const p of remainingPortals) {
    hasPortalAfter.add(p.fromZoneId);
    hasPortalAfter.add(p.toZoneId);
  }

  const orphanZones = zones.filter(
    (z) =>
      !z.isHome &&
      !hasPortalAfter.has(z.id) &&
      (!skipOrphanZoneIds || !skipOrphanZoneIds.has(z.id))
  );

  return {
    expiredPortals,
    expiredPortalIds: expiredPortals.map((p) => p.id),
    orphanZones,
    orphanZoneIds: orphanZones.map((z) => z.id),
  };
}

/**
 * Finds any 1-map Jump Group whose single map is NOT marked as Home.
 */
export function findSoloNonHomeZones(
  zones: MappedZone[],
  portals: PortalConnection[],
  skipZoneIds?: ReadonlySet<string>
): MappedZone[] {
  if (zones.length === 0) return [];
  const zoneIds = new Set(zones.map((z) => z.id));
  const connected = new Set<string>();
  for (const p of portals) {
    if (zoneIds.has(p.fromZoneId) && zoneIds.has(p.toZoneId)) {
      connected.add(p.fromZoneId);
      connected.add(p.toZoneId);
    }
  }
  return zones.filter(
    (z) =>
      !z.isHome &&
      !connected.has(z.id) &&
      (!skipZoneIds || !skipZoneIds.has(z.id))
  );
}

/**
 * Keeps 1-map non-home protection ONLY while that zone still exists, has 0 portals,
 * is not marked Home, and belongs to the currently Active Jump Group.
 * Switching Active to another Jump Group removes protection so the 1-map non-home group auto-deletes.
 */
export function pruneSoloActiveProtectedIds(
  protectedIds: ReadonlySet<string>,
  zones: MappedZone[],
  portals: PortalConnection[],
  activeGroupZoneIds: ReadonlySet<string> | null
): Set<string> {
  const next = new Set<string>();
  if (protectedIds.size === 0 || !activeGroupZoneIds) return next;

  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const connected = new Set<string>();
  for (const p of portals) {
    connected.add(p.fromZoneId);
    connected.add(p.toZoneId);
  }

  for (const zid of protectedIds) {
    const z = zoneById.get(zid);
    if (!z || z.isHome) continue;
    if (connected.has(zid)) continue;
    if (!activeGroupZoneIds.has(zid)) continue;
    next.add(zid);
  }
  return next;
}
