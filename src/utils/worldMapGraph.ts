import {
  deriveZoneKindFromDb,
  formatTierFromDb,
  WORLD_GRAPH_NODES,
  type WorldGraphNode,
} from '../data/avaRoadsCatalog';
import {
  canonicalZoneKey,
  isUniqueAvaRoadZone,
  isWorldPortal,
  lookupAlbionMap,
  WORLD_PORTAL_HANDLE,
} from './avaDecoder';
import { computeZoneGroups, type ZoneGroup } from './avaGroups';
import type { AlbionMapEntry, HuntFilterMode, MappedZone, PortalConnection } from '../types/ava';

export { isWorldPortal, WORLD_PORTAL_HANDLE };

export type WorldJumpFilterLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 99;
export const WORLD_ALL_MAX_HOPS = 100;
export const VIRTUAL_BRIDGE_ZONE_PREFIX = 'vbridge-z-';
export const VIRTUAL_BRIDGE_PORTAL_PREFIX = 'vbridge-p-';

export function isVirtualBridgeZoneId(zoneId: string): boolean {
  return zoneId.startsWith(VIRTUAL_BRIDGE_ZONE_PREFIX);
}

export function isVirtualBridgePortalId(portalId: string): boolean {
  return portalId.startsWith(VIRTUAL_BRIDGE_PORTAL_PREFIX);
}

const WORLD_NODE_BY_KEY = new Map<string, WorldGraphNode>();
for (const node of WORLD_GRAPH_NODES) {
  WORLD_NODE_BY_KEY.set(node.name.toLowerCase(), node);
}

/**
 * Resolves a World Graph node by zone name (or 3+3 shorthand).
 */
export function getWorldGraphNode(zoneName: string): WorldGraphNode | undefined {
  const direct = WORLD_NODE_BY_KEY.get(zoneName.trim().toLowerCase());
  if (direct) return direct;
  const db = lookupAlbionMap(zoneName);
  if (!db) return undefined;
  return WORLD_NODE_BY_KEY.get(db.mapName.toLowerCase());
}

/**
 * True if a mapped zone represents an Open-World Albion zone (Outlands/BZ, Royal, City, Portal Town, Rest)
 * rather than an Avalonian Road or Brecilien Mist City.
 */
export function isWorldMapZoneName(zoneName: string): boolean {
  if (zoneName.trim().toLowerCase() === 'brecilien') return false;
  if (getWorldGraphNode(zoneName)) return true;
  const db = lookupAlbionMap(zoneName);
  if (!db) return false;
  return (
    db.mapType === 'outlands' ||
    db.mapType === 'royalBlue' ||
    db.mapType === 'royalYellow' ||
    db.mapType === 'royalRed'
  );
}

export function isWorldZone(zone: MappedZone): boolean {
  return isWorldMapZoneName(zone.name);
}

export function isAvaRoadZone(zone: MappedZone): boolean {
  if (isWorldZone(zone)) return false;
  if (zone.name.trim().toLowerCase() === 'brecilien') return false;
  return isUniqueAvaRoadZone(zone.name) || zone.zoneKind !== 'portal_city';
}

export function isWorldHubZone(zone: MappedZone): boolean {
  const node = getWorldGraphNode(zone.name);
  if (!node?.hub) return false;
  return (
    node.hub === 'portal_city' ||
    node.hub === 'rest' ||
    node.hub === 'caerleon' ||
    node.hub === 'royal_city'
  );
}

/**
 * Returns direct 1-hop open-world neighbors from the real Albion world map graph.
 */
export function getWorldMapNeighbors(zoneName: string): WorldGraphNode[] {
  const node = getWorldGraphNode(zoneName);
  if (!node) return [];
  const out: WorldGraphNode[] = [];
  for (const nbName of node.neighbors) {
    const nb = WORLD_NODE_BY_KEY.get(nbName.toLowerCase());
    if (nb) out.push(nb);
  }
  return out;
}

export interface WorldPathResult {
  found: boolean;
  hops: number;
  pathNames: string[];
  nodes: WorldGraphNode[];
}

/**
 * Shortest Open-World path between two World Map zones using BFS over the 441-node Albion graph.
 */
export function findWorldMapShortestPath(
  fromName: string,
  toName: string,
  maxHops = 12
): WorldPathResult {
  const start = getWorldGraphNode(fromName);
  const goal = getWorldGraphNode(toName);
  if (!start || !goal) {
    return { found: false, hops: 0, pathNames: [], nodes: [] };
  }
  if (start.name === goal.name) {
    return { found: true, hops: 0, pathNames: [start.name], nodes: [start] };
  }

  const parent = new Map<string, string | null>([[start.name, null]]);
  const depth = new Map<string, number>([[start.name, 0]]);
  const queue: WorldGraphNode[] = [start];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currDepth = depth.get(curr.name) ?? 0;
    if (currDepth >= maxHops) continue;

    for (const nbName of curr.neighbors) {
      if (parent.has(nbName)) continue;
      const nbNode = WORLD_NODE_BY_KEY.get(nbName.toLowerCase());
      if (!nbNode) continue;
      parent.set(nbName, curr.name);
      depth.set(nbName, currDepth + 1);

      if (nbName === goal.name) {
        const pathNames: string[] = [];
        const nodes: WorldGraphNode[] = [];
        let cursor: string | null | undefined = nbName;
        while (cursor) {
          pathNames.unshift(cursor);
          const n = WORLD_NODE_BY_KEY.get(cursor.toLowerCase());
          if (n) nodes.unshift(n);
          cursor = parent.get(cursor);
        }
        return {
          found: true,
          hops: pathNames.length - 1,
          pathNames,
          nodes,
        };
      }
      queue.push(nbNode);
    }
  }

  return { found: false, hops: 0, pathNames: [], nodes: [] };
}

export interface GroupWorldBridgeSuggestion {
  id: string;
  fromGroupId: string;
  fromGroupLabel: string;
  fromGroupDot: string;
  toGroupId: string;
  toGroupLabel: string;
  toGroupDot: string;
  fromZone: MappedZone;
  toZone: MappedZone;
  hops: number;
  pathNames: string[];
  missingNodes: WorldGraphNode[];
  unlockedGoldCount: number;
  unlockedZoneCount: number;
  continentKind: 'outlands' | 'royal' | 'mixed';
}

function classifyContinent(nodes: WorldGraphNode[]): 'outlands' | 'royal' | 'mixed' {
  let hasOutlands = false;
  let hasRoyal = false;
  for (const n of nodes) {
    if (n.mapType === 'outlands') hasOutlands = true;
    else hasRoyal = true;
  }
  if (hasOutlands && hasRoyal) return 'mixed';
  return hasOutlands ? 'outlands' : 'royal';
}

/**
 * Finds shortest real Open-World bridges connecting pairs of separate Jump Groups
 * within maxHops (default 6). Returns each group-pair's shortest world-map path
 * and the exact missing open-world zones needed to merge them.
 */
export function findGroupWorldBridges(
  groups: ZoneGroup[],
  zones: MappedZone[],
  maxHops = 6
): GroupWorldBridgeSuggestion[] {
  if (groups.length < 2) return [];

  const mappedKeys = new Set(zones.map((z) => canonicalZoneKey(z.name)));
  const groupAnchors = groups.map((g) => ({
    group: g,
    zonesByCanon: (() => {
      const m = new Map<string, MappedZone[]>();
      for (const z of g.zones) {
        const k = canonicalZoneKey(z.name);
        if (!k) continue;
        const arr = m.get(k) ?? [];
        arr.push(z);
        m.set(k, arr);
      }
      return m;
    })(),
    anchors: g.zones
      .map((z) => ({ zone: z, node: getWorldGraphNode(z.name) }))
      .filter((item): item is { zone: MappedZone; node: WorldGraphNode } => Boolean(item.node)),
  }));

  const suggestions: GroupWorldBridgeSuggestion[] = [];

  for (let i = 0; i < groupAnchors.length; i++) {
    const a = groupAnchors[i];

    for (let j = i + 1; j < groupAnchors.length; j++) {
      const b = groupAnchors[j];

      // Pass 1: 0-Jump exact same-map match (Ava Road, BZ, Royal, Rest, or City mapped on both sides)
      let zeroHopMatch: { fromZone: MappedZone; toZone: MappedZone; isBrecilien: boolean } | null =
        null;
      for (const [canonKey, aZones] of a.zonesByCanon.entries()) {
        const bZones = b.zonesByCanon.get(canonKey);
        if (!bZones || bZones.length === 0) continue;
        const isBrec = canonKey === 'brecilien';
        if (!zeroHopMatch || (zeroHopMatch.isBrecilien && !isBrec)) {
          zeroHopMatch = {
            fromZone: aZones[0],
            toZone: bZones[0],
            isBrecilien: isBrec,
          };
          if (!isBrec) break;
        }
      }

      if (zeroHopMatch) {
        const matchedWorld = getWorldGraphNode(zeroHopMatch.fromZone.name);
        const nodes = matchedWorld ? [matchedWorld] : [];
        suggestions.push({
          id: `${a.group.id}::${b.group.id}`,
          fromGroupId: a.group.id,
          fromGroupLabel: a.group.label,
          fromGroupDot: a.group.palette.dot,
          toGroupId: b.group.id,
          toGroupLabel: b.group.label,
          toGroupDot: b.group.palette.dot,
          fromZone: zeroHopMatch.fromZone,
          toZone: zeroHopMatch.toZone,
          hops: 0,
          pathNames: [zeroHopMatch.fromZone.name],
          missingNodes: [],
          unlockedGoldCount: a.group.goldCount + b.group.goldCount,
          unlockedZoneCount: b.group.zones.length,
          continentKind:
            nodes.length > 0
              ? classifyContinent(nodes)
              : zeroHopMatch.fromZone.tier === 'BZ'
              ? 'outlands'
              : 'royal',
        });
        continue;
      }

      if (a.anchors.length === 0 || b.anchors.length === 0 || maxHops < 1) continue;

      let best: {
        fromZone: MappedZone;
        toZone: MappedZone;
        path: WorldPathResult;
      } | null = null;

      // Multi-source BFS per anchor pair bounded by maxHops (fast for <= 6 hops)
      const bNodeMap = new Map<string, MappedZone[]>();
      for (const anchorB of b.anchors) {
        const list = bNodeMap.get(anchorB.node.name) ?? [];
        list.push(anchorB.zone);
        bNodeMap.set(anchorB.node.name, list);
      }

      for (const anchorA of a.anchors) {
        if (best && best.path.hops <= 1) break;
        const effectiveLimit = best ? Math.min(maxHops, best.path.hops - 1) : maxHops;
        if (effectiveLimit < 1) break;

        if (bNodeMap.has(anchorA.node.name)) {
          const targetB = bNodeMap.get(anchorA.node.name)![0];
          best = {
            fromZone: anchorA.zone,
            toZone: targetB,
            path: { found: true, hops: 0, pathNames: [anchorA.node.name], nodes: [anchorA.node] },
          };
          break;
        }

        const parent = new Map<string, string | null>([[anchorA.node.name, null]]);
        const depth = new Map<string, number>([[anchorA.node.name, 0]]);
        const queue: WorldGraphNode[] = [anchorA.node];

        while (queue.length > 0) {
          const curr = queue.shift()!;
          const d = depth.get(curr.name) ?? 0;
          if (d >= effectiveLimit) continue;

          for (const nbName of curr.neighbors) {
            if (parent.has(nbName)) continue;
            const nbNode = WORLD_NODE_BY_KEY.get(nbName.toLowerCase());
            if (!nbNode) continue;
            parent.set(nbName, curr.name);
            depth.set(nbName, d + 1);

            const matchedBs = bNodeMap.get(nbName);
            if (matchedBs && matchedBs.length > 0) {
              const pathNames: string[] = [];
              const nodes: WorldGraphNode[] = [];
              let cursor: string | null | undefined = nbName;
              while (cursor) {
                pathNames.unshift(cursor);
                const n = WORLD_NODE_BY_KEY.get(cursor.toLowerCase());
                if (n) nodes.unshift(n);
                cursor = parent.get(cursor);
              }
              best = {
                fromZone: anchorA.zone,
                toZone: matchedBs[0],
                path: { found: true, hops: pathNames.length - 1, pathNames, nodes },
              };
              queue.length = 0;
              break;
            }
            queue.push(nbNode);
          }
        }
      }

      if (best && best.path.found && best.path.hops <= maxHops) {
        const missingNodes = best.path.nodes.slice(1, -1).filter((n) => {
          const k = canonicalZoneKey(n.name);
          return !mappedKeys.has(k);
        });
        suggestions.push({
          id: `${a.group.id}::${b.group.id}`,
          fromGroupId: a.group.id,
          fromGroupLabel: a.group.label,
          fromGroupDot: a.group.palette.dot,
          toGroupId: b.group.id,
          toGroupLabel: b.group.label,
          toGroupDot: b.group.palette.dot,
          fromZone: best.fromZone,
          toZone: best.toZone,
          hops: best.path.hops,
          pathNames: best.path.pathNames,
          missingNodes,
          unlockedGoldCount: a.group.goldCount + b.group.goldCount,
          unlockedZoneCount: b.group.zones.length,
          continentKind: classifyContinent(best.path.nodes),
        });
      }
    }
  }

  return suggestions.sort((x, y) => {
    if (x.hops !== y.hops) return x.hops - y.hops;
    return y.unlockedGoldCount - x.unlockedGoldCount;
  });
}

export interface HubWorldBridgeSuggestion {
  id: string;
  groupId: string;
  groupLabel: string;
  groupDot: string;
  fromZone: MappedZone;
  hubNode: WorldGraphNode;
  hops: number;
  pathNames: string[];
  missingNodes: WorldGraphNode[];
}

/**
 * Finds nearest Portal Towns, Rests, Caerleon, and Royal Cities within maxHops
 * from each Jump Group's Open-World exits (when not already in that same Jump Group).
 */
export function findNearestWorldHubBridges(
  groups: ZoneGroup[],
  zones: MappedZone[],
  maxHops = 6
): HubWorldBridgeSuggestion[] {
  const mappedKeys = new Set(zones.map((z) => canonicalZoneKey(z.name)));
  const results: HubWorldBridgeSuggestion[] = [];

  for (const grp of groups) {
    const groupKeys = new Set(grp.zones.map((z) => canonicalZoneKey(z.name)));
    const anchors = grp.zones
      .map((z) => ({ zone: z, node: getWorldGraphNode(z.name) }))
      .filter((item): item is { zone: MappedZone; node: WorldGraphNode } => Boolean(item.node));
    if (anchors.length === 0) continue;

    const bestByHub = new Map<string, HubWorldBridgeSuggestion>();

    for (const anchor of anchors) {
      const parent = new Map<string, string | null>([[anchor.node.name, null]]);
      const depth = new Map<string, number>([[anchor.node.name, 0]]);
      const queue: WorldGraphNode[] = [anchor.node];

      while (queue.length > 0) {
        const curr = queue.shift()!;
        const d = depth.get(curr.name) ?? 0;
        if (d >= maxHops) continue;

        for (const nbName of curr.neighbors) {
          if (parent.has(nbName)) continue;
          const nbNode = WORLD_NODE_BY_KEY.get(nbName.toLowerCase());
          if (!nbNode) continue;
          parent.set(nbName, curr.name);
          const nextDepth = d + 1;
          depth.set(nbName, nextDepth);

          const isTargetHub =
            nbNode.hub === 'portal_city' ||
            nbNode.hub === 'rest' ||
            nbNode.hub === 'caerleon' ||
            nbNode.hub === 'royal_city';

          if (isTargetHub && !groupKeys.has(canonicalZoneKey(nbNode.name))) {
            const prevBest = bestByHub.get(nbNode.name);
            if (!prevBest || nextDepth < prevBest.hops) {
              const pathNames: string[] = [];
              const nodes: WorldGraphNode[] = [];
              let cursor: string | null | undefined = nbName;
              while (cursor) {
                pathNames.unshift(cursor);
                const n = WORLD_NODE_BY_KEY.get(cursor.toLowerCase());
                if (n) nodes.unshift(n);
                cursor = parent.get(cursor);
              }
              const missingNodes = nodes.slice(1).filter((n) => !mappedKeys.has(canonicalZoneKey(n.name)));
              bestByHub.set(nbNode.name, {
                id: `${grp.id}::hub::${nbNode.name}`,
                groupId: grp.id,
                groupLabel: grp.label,
                groupDot: grp.palette.dot,
                fromZone: anchor.zone,
                hubNode: nbNode,
                hops: nextDepth,
                pathNames,
                missingNodes,
              });
            }
          }

          queue.push(nbNode);
        }
      }
    }

    const sortedGroupHubs = Array.from(bestByHub.values())
      .sort((a, b) => a.hops - b.hops)
      .slice(0, 4);
    results.push(...sortedGroupHubs);
  }

  return results.sort((a, b) => a.hops - b.hops);
}

export interface WorldBridgeCleanupPlan {
  removeZoneIds: string[];
  removeZones: MappedZone[];
  removePortalIds: string[];
}

/**
 * Smart World-Bridge Auto-Pruning Rule:
 * World Map links never expire on their own, so when an Ava Road portal expires or is removed,
 * leftover World Map pass-through tails or isolated World-only components can remain as dead clutter.
 *
 * Keeps:
 *  - All Ava Road zones
 *  - Any Home zone (`isHome`), character location (`playerZoneId`), or solo-active protected zone
 *  - Direct 1-hop World exits attached to a living Ava Road or Home
 *  - Intentional World Hubs (Portal Cities / Rests / Royal Cities) attached to a living Ava Road or Home
 *  - World bridges that actively span between two Ava Roads / Homes
 *
 * Removes:
 *  1) Any connected component containing ONLY non-Home World Map zones (zero Ava Roads, zero Home).
 *  2) Dead non-hub World Map tails (leaf node connected only to another World Map node).
 */
export function findUnneededWorldBridgeCleanup(
  zones: MappedZone[],
  portals: PortalConnection[],
  options?: {
    protectedZoneIds?: ReadonlySet<string>;
    includeWorldHubs?: boolean;
  }
): WorldBridgeCleanupPlan {
  if (zones.length === 0) {
    return { removeZoneIds: [], removeZones: [], removePortalIds: [] };
  }

  const protectedIds = options?.protectedZoneIds ?? new Set<string>();
  const pruneHubTails = Boolean(options?.includeWorldHubs);

  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const adj = new Map<string, Set<string>>();
  for (const z of zones) {
    adj.set(z.id, new Set());
  }
  for (const p of portals) {
    if (!zoneById.has(p.fromZoneId) || !zoneById.has(p.toZoneId)) continue;
    adj.get(p.fromZoneId)!.add(p.toZoneId);
    adj.get(p.toZoneId)!.add(p.fromZoneId);
  }

  const removeSet = new Set<string>();

  const isPinned = (z: MappedZone): boolean =>
    Boolean(z.isHome) || protectedIds.has(z.id) || !isWorldZone(z);

  // Rule 1: Any connected component with ZERO pinned (Ava / Home / Protected) zones
  // that consists strictly of World Map zones (unless it is a solo-active single zone).
  const visited = new Set<string>();
  for (const z of zones) {
    if (visited.has(z.id)) continue;
    const comp: MappedZone[] = [];
    const queue = [z.id];
    visited.add(z.id);
    while (queue.length > 0) {
      const currId = queue.shift()!;
      const cz = zoneById.get(currId);
      if (cz) comp.push(cz);
      for (const nb of adj.get(currId) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    if (comp.length >= 2 && comp.every((cz) => !isPinned(cz))) {
      for (const cz of comp) {
        removeSet.add(cz.id);
      }
    }
  }

  // Rule 2: Iterative leaf-peel of non-pinned World Map tails whose ONLY remaining neighbor
  // is ALSO a World Map zone (never deletes a direct 1-hop exit attached to an Ava Road or Home).
  let changed = true;
  while (changed) {
    changed = false;
    for (const z of zones) {
      if (removeSet.has(z.id) || isPinned(z)) continue;
      if (!pruneHubTails && isWorldHubZone(z)) continue;

      const liveNeighbors = Array.from(adj.get(z.id) ?? []).filter(
        (nid) => !removeSet.has(nid)
      );
      if (liveNeighbors.length === 1) {
        const onlyNeighbor = zoneById.get(liveNeighbors[0]);
        if (onlyNeighbor && !onlyNeighbor.isHome && isWorldZone(onlyNeighbor)) {
          removeSet.add(z.id);
          changed = true;
        }
      }
    }
  }

  const removeZones = zones.filter((z) => removeSet.has(z.id));
  const removePortalIds = portals
    .filter((p) => removeSet.has(p.fromZoneId) || removeSet.has(p.toZoneId))
    .map((p) => p.id);

  return {
    removeZoneIds: removeZones.map((z) => z.id),
    removeZones,
    removePortalIds,
  };
}

/**
 * Helper to create a clean MappedZone metadata payload from a WorldGraphNode.
 */
export function buildMappedZoneMetaFromWorldNode(node: WorldGraphNode): {
  name: string;
  tier: MappedZone['tier'];
  zoneKind: MappedZone['zoneKind'];
  mapType: AlbionMapEntry['mapType'];
  notes: string;
} {
  const db = lookupAlbionMap(node.name);
  const entry: AlbionMapEntry = db ?? {
    mapID: node.name.toLowerCase().replace(/\s+/g, '-'),
    mapName: node.name,
    mapType: node.mapType,
    tier: node.tier,
  };
  return {
    name: entry.mapName,
    tier: formatTierFromDb(entry),
    zoneKind: deriveZoneKindFromDb(entry),
    mapType: entry.mapType,
    notes:
      node.hub === 'portal_city'
        ? 'Outlands Portal City'
        : node.hub === 'rest'
        ? 'Outlands Rest Hub'
        : node.hub === 'passage'
        ? 'Underground Passage'
        : `${formatTierFromDb(entry)} Open-World Bridge`,
  };
}

export interface MergedOriginMeta {
  originGroupCount: number;
  originLabels: string[];
  bridgeCount: number;
  maxBridgeHops: number;
}

export interface WorldFilteredTopologyResult {
  originGroups: ZoneGroup[];
  effectiveZones: MappedZone[];
  effectivePortals: PortalConnection[];
  virtualZoneIds: Set<string>;
  virtualPortalIds: Set<string>;
  appliedBridges: GroupWorldBridgeSuggestion[];
  mergeCountsByHop: Record<1 | 2 | 3 | 4 | 5 | 6, number>;
  mergeCountAll: number;
  mergedMetaByZoneId: Map<string, MergedOriginMeta>;
  virtualDeltaByZoneId: Map<string, { dx: number; dy: number }>;
}

function selectMstBridges(
  originGroups: ZoneGroup[],
  bridges: GroupWorldBridgeSuggestion[],
  hopLimit: number
): GroupWorldBridgeSuggestion[] {
  const parent = new Map<string, string>(originGroups.map((g) => [g.id, g.id]));
  const find = (id: string): string => {
    let curr = id;
    while (parent.get(curr) !== curr) {
      curr = parent.get(curr)!;
    }
    let root = curr;
    curr = id;
    while (curr !== root) {
      const nxt = parent.get(curr)!;
      parent.set(curr, root);
      curr = nxt;
    }
    return root;
  };
  const chosen: GroupWorldBridgeSuggestion[] = [];
  for (const b of bridges) {
    if (b.hops > hopLimit) continue;
    const ra = find(b.fromGroupId);
    const rb = find(b.toGroupId);
    if (ra === rb) continue;
    parent.set(ra, rb);
    chosen.push(b);
  }
  return chosen;
}

function computeVirtualGroupShift(
  anchorPos: { x: number; y: number },
  movingAnchorOriginal: { x: number; y: number },
  movingGroupZones: MappedZone[],
  placedZones: MappedZone[],
  hops: number
): { dx: number; dy: number } {
  const effectiveHops = Math.max(1, hops);
  const currentDist = Math.hypot(
    movingAnchorOriginal.x - anchorPos.x,
    movingAnchorOriginal.y - anchorPos.y
  );
  const minDist = Math.max(440, Math.min(1400, effectiveHops * 260));
  const maxComfortDist = Math.max(1050, Math.min(2400, effectiveHops * 420));
  if (currentDist >= minDist && currentDist <= maxComfortDist) {
    // Check whether existing position already overlaps placedZones
    const overlapsExisting = movingGroupZones.some((mz) =>
      placedZones.some((pz) => Math.hypot(pz.x - mz.x, pz.y - mz.y) < 390)
    );
    if (!overlapsExisting) {
      return { dx: 0, dy: 0 };
    }
  }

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
  const baseRadius =
    hops === 0 ? 480 : Math.min(1750, Math.max(520, effectiveHops * 280));

  for (let ring = 0; ring < 6; ring++) {
    const radius = baseRadius + ring * 280;
    for (const ang of angles) {
      const targetX = Math.round(anchorPos.x + Math.cos(ang) * radius);
      const targetY = Math.round(anchorPos.y + Math.sin(ang) * radius);
      const dx = targetX - movingAnchorOriginal.x;
      const dy = targetY - movingAnchorOriginal.y;

      const overlaps = movingGroupZones.some((mz) => {
        const nx = mz.x + dx;
        const ny = mz.y + dy;
        return placedZones.some((pz) => Math.hypot(pz.x - nx, pz.y - ny) < 400);
      });

      if (!overlaps) {
        return { dx, dy };
      }
    }
  }

  return {
    dx: Math.round(anchorPos.x + baseRadius - movingAnchorOriginal.x),
    dy: Math.round(anchorPos.y - movingAnchorOriginal.y),
  };
}

function boundsOverlap(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
  margin = 120
): boolean {
  return (
    a.minX - margin < b.maxX &&
    a.maxX + margin > b.minX &&
    a.minY - margin < b.maxY &&
    a.maxY + margin > b.minY
  );
}

/**
 * Dynamically upgrades & merges Jump Groups on the canvas using non-destructive virtual
 * Open-World bridges up to `maxJumpHops` (0 = Original only, 1..6 = Live Merged View).
 * Lowering the filter or switching back to 0 cleanly reverts to the exact original Jump Groups.
 */
export function buildWorldFilteredTopology(
  originZones: MappedZone[],
  originPortals: PortalConnection[],
  maxJumpHops: WorldJumpFilterLevel,
  nowMs: number,
  huntFilter: HuntFilterMode,
  preferredAnchorZoneId?: string | null,
  options?: { masterSeparateOverlaps?: boolean }
): WorldFilteredTopologyResult {
  const { groups: originGroups } = computeZoneGroups(
    originZones,
    originPortals,
    nowMs,
    huntFilter
  );

  const mergeCountsByHop: Record<1 | 2 | 3 | 4 | 5 | 6, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  };
  let mergeCountAll = 0;

  const posByZoneId = new Map<string, { x: number; y: number }>(
    originZones.map((z) => [z.id, { x: z.x, y: z.y }])
  );
  const virtualDeltaByZoneId = new Map<string, { dx: number; dy: number }>();

  // Multi-Scout Master Layout Protection: if separate Scouts' Jump Groups overlap on raw coordinates
  // (e.g., multiple Scouts spawned near (420, 340)), virtually space colliding clusters cleanly without mutating Firestore.
  if (options?.masterSeparateOverlaps && originGroups.length >= 2) {
    const placedBounds: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
    let maxRightEdge = -Infinity;
    for (const grp of originGroups) {
      const collides = placedBounds.some((pb) => boundsOverlap(grp.bounds, pb, 120));
      let dx = 0;
      let dy = 0;
      if (collides && maxRightEdge > -Infinity) {
        dx = Math.round(maxRightEdge + 260 - grp.bounds.minX);
        dy = Math.round(placedBounds[0].minY - grp.bounds.minY);
      }
      const shiftedBounds = {
        minX: grp.bounds.minX + dx,
        minY: grp.bounds.minY + dy,
        maxX: grp.bounds.maxX + dx,
        maxY: grp.bounds.maxY + dy,
      };
      placedBounds.push(shiftedBounds);
      maxRightEdge = Math.max(maxRightEdge, shiftedBounds.maxX);
      if (dx !== 0 || dy !== 0) {
        for (const gz of grp.zones) {
          const nextPos = {
            x: Math.max(-9500, Math.min(9500, Math.round(gz.x + dx))),
            y: Math.max(-9500, Math.min(9500, Math.round(gz.y + dy))),
          };
          posByZoneId.set(gz.id, nextPos);
          virtualDeltaByZoneId.set(gz.id, { dx: nextPos.x - gz.x, dy: nextPos.y - gz.y });
        }
      }
    }
  }

  const baseZones: MappedZone[] =
    virtualDeltaByZoneId.size > 0
      ? originZones.map((z) => {
          const pos = posByZoneId.get(z.id);
          return pos ? { ...z, x: pos.x, y: pos.y } : z;
        })
      : originZones;

  if (originGroups.length < 2) {
    return {
      originGroups,
      effectiveZones: baseZones,
      effectivePortals: originPortals,
      virtualZoneIds: new Set(),
      virtualPortalIds: new Set(),
      appliedBridges: [],
      mergeCountsByHop,
      mergeCountAll,
      mergedMetaByZoneId: new Map(),
      virtualDeltaByZoneId,
    };
  }

  const allBridgesFull = findGroupWorldBridges(originGroups, originZones, WORLD_ALL_MAX_HOPS);
  for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
    mergeCountsByHop[lvl] = selectMstBridges(originGroups, allBridgesFull, lvl).length;
  }
  mergeCountAll = selectMstBridges(originGroups, allBridgesFull, WORLD_ALL_MAX_HOPS).length;

  if (maxJumpHops <= 0) {
    return {
      originGroups,
      effectiveZones: baseZones,
      effectivePortals: originPortals,
      virtualZoneIds: new Set(),
      virtualPortalIds: new Set(),
      appliedBridges: [],
      mergeCountsByHop,
      mergeCountAll,
      mergedMetaByZoneId: new Map(),
      virtualDeltaByZoneId,
    };
  }

  const effectiveHopCap = maxJumpHops === 99 ? WORLD_ALL_MAX_HOPS : maxJumpHops;
  const appliedBridges = selectMstBridges(originGroups, allBridgesFull, effectiveHopCap);
  if (appliedBridges.length === 0) {
    return {
      originGroups,
      effectiveZones: baseZones,
      effectivePortals: originPortals,
      virtualZoneIds: new Set(),
      virtualPortalIds: new Set(),
      appliedBridges: [],
      mergeCountsByHop,
      mergeCountAll,
      mergedMetaByZoneId: new Map(),
      virtualDeltaByZoneId,
    };
  }

  const originPosById = new Map(originZones.map((z) => [z.id, { x: z.x, y: z.y }]));
  const groupById = new Map(originGroups.map((g) => [g.id, g]));
  const bridgeAdj = new Map<
    string,
    Array<{ neighborGroupId: string; bridge: GroupWorldBridgeSuggestion }>
  >();
  for (const g of originGroups) bridgeAdj.set(g.id, []);
  for (const b of appliedBridges) {
    bridgeAdj.get(b.fromGroupId)!.push({ neighborGroupId: b.toGroupId, bridge: b });
    bridgeAdj.get(b.toGroupId)!.push({ neighborGroupId: b.fromGroupId, bridge: b });
  }

  const mergedMetaByZoneId = new Map<string, MergedOriginMeta>();

  const visitedGroupIds = new Set<string>();
  for (const g of originGroups) {
    if (visitedGroupIds.has(g.id)) continue;
    const compGroupIds: string[] = [];
    const compBridges: GroupWorldBridgeSuggestion[] = [];
    const bfsQueue = [g.id];
    visitedGroupIds.add(g.id);

    while (bfsQueue.length > 0) {
      const currId = bfsQueue.shift()!;
      compGroupIds.push(currId);
      for (const edge of bridgeAdj.get(currId) ?? []) {
        if (!visitedGroupIds.has(edge.neighborGroupId)) {
          visitedGroupIds.add(edge.neighborGroupId);
          compBridges.push(edge.bridge);
          bfsQueue.push(edge.neighborGroupId);
        }
      }
    }

    if (compGroupIds.length < 2) continue;

    const compGroups = compGroupIds.map((id) => groupById.get(id)!).filter(Boolean);
    const rootGroup =
      (preferredAnchorZoneId
        ? compGroups.find((cg) => cg.zoneIds.has(preferredAnchorZoneId))
        : undefined) ??
      compGroups.find((cg) => cg.hasHome) ??
      [...compGroups].sort((a, b) => b.zones.length - a.zones.length)[0];

    const placedZones: MappedZone[] = rootGroup.zones.map((rz) => {
      const p = posByZoneId.get(rz.id);
      return p ? { ...rz, x: p.x, y: p.y } : rz;
    });
    const laidOut = new Set<string>([rootGroup.id]);
    const layoutQueue = [rootGroup.id];

    while (layoutQueue.length > 0) {
      const parentId = layoutQueue.shift()!;
      for (const { neighborGroupId, bridge } of bridgeAdj.get(parentId) ?? []) {
        if (laidOut.has(neighborGroupId)) continue;
        laidOut.add(neighborGroupId);
        layoutQueue.push(neighborGroupId);

        const childGroup = groupById.get(neighborGroupId)!;
        const parentAnchorZone =
          bridge.fromGroupId === parentId ? bridge.fromZone : bridge.toZone;
        const childAnchorZone =
          bridge.fromGroupId === neighborGroupId ? bridge.fromZone : bridge.toZone;
        const parentAnchorPos = posByZoneId.get(parentAnchorZone.id) ?? {
          x: parentAnchorZone.x,
          y: parentAnchorZone.y,
        };
        const childAnchorPos = posByZoneId.get(childAnchorZone.id) ?? {
          x: childAnchorZone.x,
          y: childAnchorZone.y,
        };
        const childZonesAtBasePos = childGroup.zones.map((cz) => {
          const p = posByZoneId.get(cz.id);
          return p ? { ...cz, x: p.x, y: p.y } : cz;
        });

        const { dx, dy } = computeVirtualGroupShift(
          parentAnchorPos,
          childAnchorPos,
          childZonesAtBasePos,
          placedZones,
          bridge.hops
        );

        for (const cz of childZonesAtBasePos) {
          const orig = originPosById.get(cz.id) ?? { x: cz.x, y: cz.y };
          const nextPos = {
            x: Math.max(-9500, Math.min(9500, Math.round(cz.x + dx))),
            y: Math.max(-9500, Math.min(9500, Math.round(cz.y + dy))),
          };
          posByZoneId.set(cz.id, nextPos);
          const netDx = nextPos.x - orig.x;
          const netDy = nextPos.y - orig.y;
          if (netDx !== 0 || netDy !== 0) {
            virtualDeltaByZoneId.set(cz.id, { dx: netDx, dy: netDy });
          } else {
            virtualDeltaByZoneId.delete(cz.id);
          }
          placedZones.push({ ...cz, x: nextPos.x, y: nextPos.y });
        }
      }
    }

    const meta: MergedOriginMeta = {
      originGroupCount: compGroups.length,
      originLabels: compGroups.map((cg) => cg.label),
      bridgeCount: compBridges.length,
      maxBridgeHops: Math.max(...compBridges.map((b) => b.hops)),
    };
    for (const cg of compGroups) {
      for (const cz of cg.zones) {
        mergedMetaByZoneId.set(cz.id, meta);
      }
    }
  }

  const shiftedOriginZones: MappedZone[] = originZones.map((z) => {
    const pos = posByZoneId.get(z.id);
    return pos ? { ...z, x: pos.x, y: pos.y } : z;
  });

  const zoneByCanonKey = new Map<string, MappedZone>();
  for (const z of shiftedOriginZones) {
    zoneByCanonKey.set(canonicalZoneKey(z.name), z);
  }

  const virtualZones: MappedZone[] = [];
  const virtualZoneIds = new Set<string>();
  const virtualPortals: PortalConnection[] = [];
  const virtualPortalIds = new Set<string>();

  const existingEdgeKeys = new Set<string>(
    originPortals.map((p) => [p.fromZoneId, p.toZoneId].sort().join('::'))
  );

  for (const bridge of appliedBridges) {
    const fromPos = posByZoneId.get(bridge.fromZone.id) ?? {
      x: bridge.fromZone.x,
      y: bridge.fromZone.y,
    };
    const toPos = posByZoneId.get(bridge.toZone.id) ?? {
      x: bridge.toZone.x,
      y: bridge.toZone.y,
    };
    const meta = mergedMetaByZoneId.get(bridge.fromZone.id);
    const shiftedFrom =
      shiftedOriginZones.find((z) => z.id === bridge.fromZone.id) ?? bridge.fromZone;
    const shiftedTo =
      shiftedOriginZones.find((z) => z.id === bridge.toZone.id) ?? bridge.toZone;

    const chainZones: MappedZone[] = [];

    if (bridge.hops === 0 || bridge.pathNames.length <= 1) {
      chainZones.push(shiftedFrom);
      if (shiftedTo.id !== shiftedFrom.id) {
        chainZones.push(shiftedTo);
      }
    } else {
      for (let idx = 0; idx < bridge.pathNames.length; idx++) {
        if (idx === 0) {
          chainZones.push(shiftedFrom);
          continue;
        }
        if (idx === bridge.pathNames.length - 1) {
          chainZones.push(shiftedTo);
          continue;
        }

        const midName = bridge.pathNames[idx];
        const midKey = canonicalZoneKey(midName);
        const existing = zoneByCanonKey.get(midKey);
        if (existing) {
          chainZones.push(existing);
          continue;
        }

        const t = idx / (bridge.pathNames.length - 1);
        const node = getWorldGraphNode(midName) ?? {
          name: midName,
          mapType: bridge.continentKind === 'outlands' ? ('outlands' as const) : ('other' as const),
          tier: 4,
          neighbors: [],
        };
        const built = buildMappedZoneMetaFromWorldNode(node);
        const vZoneId = `${VIRTUAL_BRIDGE_ZONE_PREFIX}${midKey}`;

        // Place virtual bridge node along segment and de-overlap against existing & prior virtual nodes
        let vx = Math.round(fromPos.x + (toPos.x - fromPos.x) * t);
        let vy = Math.round(fromPos.y + (toPos.y - fromPos.y) * t);
        const allPlacedForV = [...shiftedOriginZones, ...virtualZones];
        const collidesAt = (cx: number, cy: number) =>
          allPlacedForV.some((pz) => Math.hypot(pz.x - cx, pz.y - cy) < 370);
        if (collidesAt(vx, vy)) {
          const segLen = Math.max(1, Math.hypot(toPos.x - fromPos.x, toPos.y - fromPos.y));
          const nx = -(toPos.y - fromPos.y) / segLen;
          const ny = (toPos.x - fromPos.x) / segLen;
          let resolved = false;
          for (let step = 1; step <= 6 && !resolved; step++) {
            for (const sign of [1, -1]) {
              const cx = Math.round(vx + nx * step * 210 * sign);
              const cy = Math.round(vy + ny * step * 210 * sign);
              if (!collidesAt(cx, cy)) {
                vx = cx;
                vy = cy;
                resolved = true;
                break;
              }
            }
          }
        }

        const vZone: MappedZone = {
          id: vZoneId,
          name: built.name,
          tier: built.tier,
          zoneKind: built.zoneKind,
          chestStatus: 'none',
          chestRespawnMs: 0,
          powerCore: 'none',
          crystalCreature: false,
          redsCount: 0,
          x: vx,
          y: vy,
          rotation: 0,
          isHome: false,
          features: { lastUpdatedAt: nowMs },
          notes: `${built.notes} (Filter Merge Bridge)`,
          updatedBy: 'world-filter',
        };
        zoneByCanonKey.set(midKey, vZone);
        virtualZones.push(vZone);
        virtualZoneIds.add(vZoneId);
        if (meta) mergedMetaByZoneId.set(vZoneId, meta);
        chainZones.push(vZone);
      }
    }

    for (let i = 0; i < chainZones.length - 1; i++) {
      const a = chainZones[i];
      const b = chainZones[i + 1];
      if (a.id === b.id) continue;
      const pairKey = [a.id, b.id].sort().join('::');
      if (existingEdgeKeys.has(pairKey)) continue;
      existingEdgeKeys.add(pairKey);

      const vpId = `${VIRTUAL_BRIDGE_PORTAL_PREFIX}${pairKey}`;
      virtualPortalIds.add(vpId);
      virtualPortals.push({
        id: vpId,
        fromZoneId: a.id,
        toZoneId: b.id,
        fromHandleId: WORLD_PORTAL_HANDLE,
        toHandleId: WORLD_PORTAL_HANDLE,
        size: 20,
        charges: 20,
        maxCharges: 20,
        expiresAtMs: 0,
        isBidirectional: true,
        createdBy: 'world-filter',
      });
    }
  }

  return {
    originGroups,
    effectiveZones: [...shiftedOriginZones, ...virtualZones],
    effectivePortals: [...originPortals, ...virtualPortals],
    virtualZoneIds,
    virtualPortalIds,
    appliedBridges,
    mergeCountsByHop,
    mergeCountAll,
    mergedMetaByZoneId,
    virtualDeltaByZoneId,
  };
}

