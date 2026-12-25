import { canonicalZoneKey, getActiveRedsCount, lookupAlbionMap } from './avaDecoder';
import { computeZoneGroups, getZoneOwnerUid, type ZoneGroup } from './avaGroups';
import {
  findGroupWorldBridges,
  findWorldMapShortestPath,
  getWorldGraphNode,
  isVirtualBridgePortalId,
  isVirtualBridgeZoneId,
} from './worldMapGraph';
import type { ExpeditionMember, HuntLog, MappedZone, PortalConnection } from '../types/ava';

export interface ScoutOverwatchSummary {
  uid: string;
  displayName: string;
  status: 'live' | 'active' | 'idle';
  lastSeenMs: number;
  activeZoneName: string;
  mappedZoneCount: number;
  portalCount: number;
  goldCount: number;
  pvpCount: number;
  groupLabels: string[];
  revealLimit: number;
  revealedForeignCount: number;
  latestActionLabel: string;
}

export type TeamPathRiskLevel = 'critical' | 'high' | 'medium';

export interface TeamPathPrediction {
  id: string;
  level: TeamPathRiskLevel;
  hops: number;
  verdictLabel: string;
  scoutAUid: string;
  scoutAName: string;
  scoutBUid: string;
  scoutBName: string;
  fromZone: MappedZone;
  toZone: MappedZone;
  pathNames: string[];
  viaKind: 'same_map' | 'ava_portal' | 'world_map' | 'mixed';
  combinedGold: number;
  recommendedRevealCount: number;
}

export interface ControlledRevealPlan {
  zoneSharedWith: Map<string, string[]>;
  portalSharedWith: Map<string, string[]>;
  revealedZoneIdsByScout: Map<string, string[]>;
}

/**
 * Computes which up-to-N (0..10) foreign zones + connecting portals each Scout is granted access to
 * for Master-controlled small merges without leaking other Scouts' full territory.
 */
export function computeControlledRevealPlan(
  zones: MappedZone[],
  portals: PortalConnection[],
  revealLimitByScout: ReadonlyMap<string, number>
): ControlledRevealPlan {
  const realZones = zones.filter((z) => !isVirtualBridgeZoneId(z.id));
  const realPortals = portals.filter((p) => !isVirtualBridgePortalId(p.id));

  const zoneSharedSets = new Map<string, Set<string>>();
  const portalSharedSets = new Map<string, Set<string>>();
  const revealedZoneIdsByScout = new Map<string, string[]>();

  for (const z of realZones) zoneSharedSets.set(z.id, new Set());
  for (const p of realPortals) portalSharedSets.set(p.id, new Set());

  const realZoneById = new Map(realZones.map((z) => [z.id, z]));

  // Adjacency across real portals
  const adj = new Map<string, string[]>();
  for (const z of realZones) adj.set(z.id, []);
  for (const p of realPortals) {
    if (!realZoneById.has(p.fromZoneId) || !realZoneById.has(p.toZoneId)) continue;
    adj.get(p.fromZoneId)!.push(p.toZoneId);
    adj.get(p.toZoneId)!.push(p.fromZoneId);
  }

  // Group all zones for bridge scoring
  const { groups: allGroups } = computeZoneGroups(realZones, realPortals);
  const allBridges =
    allGroups.length >= 2 ? findGroupWorldBridges(allGroups, realZones, 6) : [];

  for (const [scoutUid, rawLimit] of revealLimitByScout.entries()) {
    const limit = Math.max(0, Math.min(10, Math.round(rawLimit)));
    if (limit <= 0) {
      revealedZoneIdsByScout.set(scoutUid, []);
      continue;
    }

    const ownZones = realZones.filter((z) => getZoneOwnerUid(z) === scoutUid);
    const foreignZones = realZones.filter((z) => getZoneOwnerUid(z) !== scoutUid);
    if (foreignZones.length === 0) {
      revealedZoneIdsByScout.set(scoutUid, []);
      continue;
    }

    const ownZoneIdSet = new Set(ownZones.map((z) => z.id));
    const ownCanonKeys = new Set(ownZones.map((z) => canonicalZoneKey(z.name)).filter(Boolean));

    // Rank foreign seed entry points by closeness to this Scout's Jump Groups:
    // Priority 0: direct portal connection from Scout's own zone
    // Priority 1: 0-hop exact same canonical zone name
    // Priority 2+: 1..6 hop World-map bridge endpoints
    const seedQueue: Array<{ zoneId: string; score: number }> = [];
    const bestSeedScore = new Map<string, number>();
    const pushSeed = (zid: string, score: number) => {
      const z = realZoneById.get(zid);
      if (!z || ownZoneIdSet.has(zid)) return;
      const prev = bestSeedScore.get(zid);
      if (prev === undefined || score < prev) {
        bestSeedScore.set(zid, score);
        seedQueue.push({ zoneId: zid, score });
      }
    };

    for (const p of realPortals) {
      const fromOwn = ownZoneIdSet.has(p.fromZoneId);
      const toOwn = ownZoneIdSet.has(p.toZoneId);
      if (fromOwn && !toOwn) pushSeed(p.toZoneId, 0);
      if (toOwn && !fromOwn) pushSeed(p.fromZoneId, 0);
    }

    for (const fz of foreignZones) {
      const fk = canonicalZoneKey(fz.name);
      if (fk && ownCanonKeys.has(fk)) {
        pushSeed(fz.id, 1);
      }
    }

    for (const b of allBridges) {
      const fromIsOwn = getZoneOwnerUid(b.fromZone) === scoutUid;
      const toIsOwn = getZoneOwnerUid(b.toZone) === scoutUid;
      if (fromIsOwn && !toIsOwn) {
        pushSeed(b.toZone.id, 2 + b.hops);
      } else if (toIsOwn && !fromIsOwn) {
        pushSeed(b.fromZone.id, 2 + b.hops);
      }
    }

    // Fallback: if Scout has not mapped any matching world anchor yet, pick foreign Homes/Hubs
    if (seedQueue.length === 0) {
      for (const fz of foreignZones) {
        const bonus = fz.isHome ? 20 : fz.zoneKind === 'gold_chest' ? 22 : 25;
        pushSeed(fz.id, bonus);
      }
    }

    seedQueue.sort((a, b) => a.score - b.score);

    // Multi-source prioritized BFS outwards along foreign portals up to `limit` (max 10)
    const chosenIds: string[] = [];
    const chosenSet = new Set<string>();
    const visited = new Set<string>();
    const bfsQueue: string[] = [];

    for (const seed of seedQueue) {
      if (!visited.has(seed.zoneId)) {
        visited.add(seed.zoneId);
        bfsQueue.push(seed.zoneId);
      }
    }

    while (bfsQueue.length > 0 && chosenIds.length < limit) {
      const currId = bfsQueue.shift()!;
      if (!ownZoneIdSet.has(currId) && !chosenSet.has(currId)) {
        chosenSet.add(currId);
        chosenIds.push(currId);
        zoneSharedSets.get(currId)?.add(scoutUid);
      }
      if (chosenIds.length >= limit) break;

      const neighbors = adj.get(currId) ?? [];
      for (const nb of neighbors) {
        if (!visited.has(nb) && !ownZoneIdSet.has(nb)) {
          visited.add(nb);
          bfsQueue.push(nb);
        }
      }
    }

    revealedZoneIdsByScout.set(scoutUid, chosenIds);

    // Grant any portal connecting two visible maps (own or revealed) where portal isn't already owned by Scout
    const visibleSet = new Set<string>([...ownZoneIdSet, ...chosenIds]);
    for (const p of realPortals) {
      if (p.createdBy === scoutUid) continue;
      if (visibleSet.has(p.fromZoneId) && visibleSet.has(p.toZoneId)) {
        portalSharedSets.get(p.id)?.add(scoutUid);
      }
    }
  }

  const zoneSharedWith = new Map<string, string[]>();
  for (const [zid, set] of zoneSharedSets.entries()) {
    zoneSharedWith.set(zid, Array.from(set).sort().slice(0, 20));
  }
  const portalSharedWith = new Map<string, string[]>();
  for (const [pid, set] of portalSharedSets.entries()) {
    portalSharedWith.set(pid, Array.from(set).sort().slice(0, 20));
  }

  return {
    zoneSharedWith,
    portalSharedWith,
    revealedZoneIdsByScout,
  };
}

export function analyzeRoomScouts(
  members: ExpeditionMember[],
  zones: MappedZone[],
  portals: PortalConnection[],
  logs: HuntLog[],
  originGroups: ZoneGroup[],
  nowMs: number,
  currentUserUid?: string | null
): ScoutOverwatchSummary[] {
  const realZones = zones.filter((z) => !isVirtualBridgeZoneId(z.id));
  const realPortals = portals.filter((p) => !isVirtualBridgePortalId(p.id));

  const memberByUid = new Map<string, ExpeditionMember>();
  for (const m of members) memberByUid.set(m.uid, m);

  // Include any uid seen in zones or logs even if member doc hasn't arrived
  const allUids = new Set<string>();
  for (const m of members) allUids.add(m.uid);
  for (const z of realZones) {
    const uid = getZoneOwnerUid(z);
    if (uid) allUids.add(uid);
  }
  for (const l of logs) {
    if (l.createdBy) allUids.add(l.createdBy);
  }

  const summaries: ScoutOverwatchSummary[] = [];

  for (const uid of allUids) {
    const mem = memberByUid.get(uid);
    const scoutZones = realZones.filter((z) => getZoneOwnerUid(z) === uid);
    const scoutZoneIds = new Set(scoutZones.map((z) => z.id));
    const scoutPortals = realPortals.filter(
      (p) => p.createdBy === uid || (scoutZoneIds.has(p.fromZoneId) && scoutZoneIds.has(p.toZoneId))
    );
    const scoutLogs = logs.filter((l) => l.createdBy === uid);
    const latestLog = scoutLogs[0];

    const lastSeen = Math.max(
      mem?.lastSeenMs ?? 0,
      latestLog?.createdAtMs ?? 0,
      ...scoutZones.map((z) => z.features?.lastUpdatedAt ?? 0)
    );
    const ageMs = lastSeen > 0 ? Math.max(0, nowMs - lastSeen) : Infinity;
    const status: ScoutOverwatchSummary['status'] =
      ageMs <= 120_000 ? 'live' : ageMs <= 600_000 ? 'active' : 'idle';

    let goldCount = 0;
    let pvpCount = 0;
    for (const z of scoutZones) {
      if (z.zoneKind === 'gold_chest') goldCount += 1;
      if (getActiveRedsCount(z, nowMs) > 0) pvpCount += 1;
    }

    const scoutGroups = originGroups.filter((g) => g.zones.some((gz) => getZoneOwnerUid(gz) === uid));
    const revealedForeignCount = realZones.filter(
      (z) => getZoneOwnerUid(z) !== uid && (z.sharedWithUids ?? []).includes(uid)
    ).length;

    const latestZoneFallback =
      scoutZones.find((z) => z.isHome)?.name ?? scoutZones[scoutZones.length - 1]?.name ?? 'Idle';

    const displayName =
      mem?.displayName ||
      latestLog?.scoutName ||
      (uid === currentUserUid ? 'You (Master)' : `Scout ${uid.slice(0, 5)}`);

    summaries.push({
      uid,
      displayName,
      status,
      lastSeenMs: lastSeen,
      activeZoneName: mem?.activeZoneName || latestLog?.zoneName || latestZoneFallback,
      mappedZoneCount: scoutZones.length,
      portalCount: scoutPortals.length,
      goldCount,
      pvpCount,
      groupLabels: scoutGroups.map((g) => g.label),
      revealLimit: Math.max(0, Math.min(10, mem?.revealLimit ?? 0)),
      revealedForeignCount,
      latestActionLabel: latestLog ? `${latestLog.zoneName}: ${latestLog.note || latestLog.action}` : 'No actions yet',
    });
  }

  return summaries.sort((a, b) => {
    const rank = { live: 0, active: 1, idle: 2 };
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    return b.mappedZoneCount - a.mappedZoneCount;
  });
}

/**
 * Predicts whether separate Scouts / teams are on colliding or nearby paths (0..6 jumps),
 * and evaluates any optional queried map name to predict if another team is active on that path.
 */
export function predictTeamPathRisks(
  zones: MappedZone[],
  portals: PortalConnection[],
  ownerNameByUid: ReadonlyMap<string, string>,
  focusQuery?: string
): TeamPathPrediction[] {
  const realZones = zones.filter((z) => !isVirtualBridgeZoneId(z.id));
  const realPortals = portals.filter((p) => !isVirtualBridgePortalId(p.id));
  if (realZones.length < 2) return [];

  const { groups } = computeZoneGroups(realZones, realPortals);
  const bridges = findGroupWorldBridges(groups, realZones, 6);

  const predictions: TeamPathPrediction[] = [];
  const seenPairs = new Set<string>();

  const nameFor = (uid: string) => ownerNameByUid.get(uid) || `Scout ${uid.slice(0, 5)}`;

  for (const b of bridges) {
    const uidA = getZoneOwnerUid(b.fromZone);
    const uidB = getZoneOwnerUid(b.toZone);
    if (!uidA || !uidB || uidA === uidB) continue;
    const pairKey = [uidA, uidB, b.hops === 0 ? canonicalZoneKey(b.fromZone.name) : b.id]
      .sort()
      .join('::');
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const level: TeamPathRiskLevel =
      b.hops === 0 ? 'critical' : b.hops <= 2 ? 'high' : 'medium';
    const verdictLabel =
      b.hops === 0
        ? 'TEAM ON SAME MAP (0J)'
        : b.hops <= 2
        ? `HIGH CONVERGENCE (${b.hops}J)`
        : `NEARBY CORRIDOR (${b.hops}J)`;

    predictions.push({
      id: `pred-${b.id}`,
      level,
      hops: b.hops,
      verdictLabel,
      scoutAUid: uidA,
      scoutAName: nameFor(uidA),
      scoutBUid: uidB,
      scoutBName: nameFor(uidB),
      fromZone: b.fromZone,
      toZone: b.toZone,
      pathNames: b.pathNames,
      viaKind: b.hops === 0 ? 'same_map' : 'world_map',
      combinedGold: b.unlockedGoldCount,
      recommendedRevealCount: Math.min(10, Math.max(2, b.hops + 2)),
    });
  }

  // Also check if an optional focus zone query (e.g. a World/Road name Master types)
  // puts a Scout within 0..4 jumps of that path!
  const q = focusQuery?.trim() ?? '';
  if (q.length >= 2) {
    const qCanon = canonicalZoneKey(q);
    const dbEntry = lookupAlbionMap(q);
    const qWorldNode = getWorldGraphNode(dbEntry?.mapName ?? q);

    for (const z of realZones) {
      const zUid = getZoneOwnerUid(z);
      if (!zUid) continue;
      if (canonicalZoneKey(z.name) === qCanon) {
        predictions.unshift({
          id: `probe-exact-${z.id}`,
          level: 'critical',
          hops: 0,
          verdictLabel: `TEAM ALREADY IN ${z.name.toUpperCase()}`,
          scoutAUid: zUid,
          scoutAName: nameFor(zUid),
          scoutBUid: zUid,
          scoutBName: 'Queried Path',
          fromZone: z,
          toZone: z,
          pathNames: [z.name],
          viaKind: 'same_map',
          combinedGold: z.zoneKind === 'gold_chest' ? 1 : 0,
          recommendedRevealCount: 3,
        });
      } else if (qWorldNode) {
        const res = findWorldMapShortestPath(z.name, qWorldNode.name, 4);
        if (res.found && res.hops >= 1 && res.hops <= 4) {
          predictions.push({
            id: `probe-path-${z.id}`,
            level: res.hops <= 2 ? 'high' : 'medium',
            hops: res.hops,
            verdictLabel: `PATH CROSSES WITHIN ${res.hops}J OF ${qWorldNode.name.toUpperCase()}`,
            scoutAUid: zUid,
            scoutAName: nameFor(zUid),
            scoutBUid: zUid,
            scoutBName: 'Queried Path',
            fromZone: z,
            toZone: z,
            pathNames: res.pathNames,
            viaKind: 'world_map',
            combinedGold: z.zoneKind === 'gold_chest' ? 1 : 0,
            recommendedRevealCount: Math.min(10, res.hops + 2),
          });
        }
      }
    }
  }

  const levelRank: Record<TeamPathRiskLevel, number> = { critical: 0, high: 1, medium: 2 };
  return predictions.sort((a, b) => {
    if (levelRank[a.level] !== levelRank[b.level]) return levelRank[a.level] - levelRank[b.level];
    if (a.hops !== b.hops) return a.hops - b.hops;
    return b.combinedGold - a.combinedGold;
  });
}
