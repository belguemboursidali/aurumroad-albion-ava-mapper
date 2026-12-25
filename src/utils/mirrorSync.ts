import { canonicalZoneKey } from './avaDecoder';
import type { MappedZone, PortalConnection } from '../types/ava';
import type { LocalSnapshot } from './storagePersistence';

export type MirrorScope = 'all' | 'same_maps';

export interface MirrorTombstones {
  zones: Record<string, number>;
  portals: Record<string, number>;
}

export interface PeerMirrorSnapshot {
  clientId: string;
  updatedAtMs: number;
  zones: MappedZone[];
  portals: PortalConnection[];
}

export interface ServerMirrorState {
  version: number;
  updatedAtMs: number;
  sourceClientId: string;
  zones: MappedZone[];
  portals: PortalConnection[];
  peers?: PeerMirrorSnapshot[];
  onlineClients?: number;
  roomClientsOnline?: number;
  roomCount?: number;
  serverBootId?: string;
  deletedZones?: Record<string, number>;
  deletedPortals?: Record<string, number>;
  resetAtMs?: number;
}

export interface MirrorMergeResult {
  merged: LocalSnapshot;
  changed: boolean;
  addedZones: number;
  updatedZones: number;
  removedZones: number;
  addedPortals: number;
  updatedPortals: number;
  removedPortals: number;
  newZonesList: MappedZone[];
  newPortalsList: PortalConnection[];
  updatedZonesList: MappedZone[];
  updatedPortalsList: PortalConnection[];
  skippedByTombstone?: number;
}

export function canonicalPortalPairKey(canonA: string, canonB: string): string {
  const a = canonA.trim().toLowerCase();
  const b = canonB.trim().toLowerCase();
  if (!a || !b || a === b) return '';
  return a <= b ? `${a}||${b}` : `${b}||${a}`;
}

function serializedTimers(zone: MappedZone): string {
  const timers = zone.features?.chestTimers;
  if (!Array.isArray(timers) || timers.length === 0) return '[]';
  return JSON.stringify(
    timers.map((t) => ({
      id: t.id,
      kind: t.kind,
      label: t.label,
      clearedAtMs: t.clearedAtMs,
      notes: t.notes ?? '',
    }))
  );
}

function isBareDefaultIntel(z: MappedZone): boolean {
  return (
    (z.chestStatus === 'available' || z.chestStatus === 'none') &&
    !z.chestRespawnMs &&
    z.powerCore === 'none' &&
    !z.crystalCreature &&
    !z.redsCount &&
    !z.notes &&
    !(z.features?.redsTimer && z.features.redsTimer > 0) &&
    !(z.features?.chestTimers && z.features.chestTimers.length > 0)
  );
}

function getZoneIntelTimestamp(zone: MappedZone): number {
  const f = zone.features;
  const bare = isBareDefaultIntel(zone);
  const candidates = [
    f?.intelUpdatedAt ?? 0,
    ...(f?.chestTimers ?? []).map((t) => t.clearedAtMs || 0),
    ...(bare ? [] : [f?.lastUpdatedAt ?? 0]),
  ];
  return Math.max(0, ...candidates);
}

function getZoneRecordTouchMs(zone: MappedZone): number {
  return Math.max(
    getZoneIntelTimestamp(zone),
    zone.features?.lastUpdatedAt ?? 0,
    zone.features?.intelUpdatedAt ?? 0
  );
}

function hasZoneIntelChanged(localZone: MappedZone, remoteZone: MappedZone): boolean {
  if (localZone.chestStatus !== remoteZone.chestStatus) return true;
  if ((localZone.chestRespawnMs || 0) !== (remoteZone.chestRespawnMs || 0)) return true;
  if (localZone.powerCore !== remoteZone.powerCore) return true;
  if (Boolean(localZone.crystalCreature) !== Boolean(remoteZone.crystalCreature)) return true;
  if ((localZone.redsCount || 0) !== (remoteZone.redsCount || 0)) return true;
  if ((localZone.notes || '') !== (remoteZone.notes || '')) return true;
  if (localZone.tier !== remoteZone.tier) return true;
  if (localZone.zoneKind !== remoteZone.zoneKind) return true;
  if (serializedTimers(localZone) !== serializedTimers(remoteZone)) return true;
  if ((localZone.features?.redsTimer ?? 0) !== (remoteZone.features?.redsTimer ?? 0)) {
    return true;
  }
  return false;
}

function pickFresherZone(a: MappedZone, b: MappedZone): MappedZone {
  return getZoneIntelTimestamp(b) >= getZoneIntelTimestamp(a) ? b : a;
}

function isUndirectedPortalMatch(
  aFrom: string,
  aTo: string,
  bFrom: string,
  bTo: string
): boolean {
  return (aFrom === bFrom && aTo === bTo) || (aFrom === bTo && aTo === bFrom);
}

function isHubAnchor(zone: MappedZone): boolean {
  return zone.zoneKind === 'portal_city';
}

function isStarterDefaultOnlyZone(zone: MappedZone): boolean {
  return canonicalZoneKey(zone.name) === 'brecilien' && zone.zoneKind === 'portal_city';
}

function findNonOverlappingPos(
  targetX: number,
  targetY: number,
  occupied: Array<{ x: number; y: number }>
): { x: number; y: number } {
  const clearAt = (x: number, y: number) =>
    !occupied.some((o) => Math.hypot(o.x - x, o.y - y) < 380);
  if (clearAt(targetX, targetY)) {
    return { x: Math.round(targetX), y: Math.round(targetY) };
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
  for (let ring = 1; ring <= 8; ring++) {
    const r = ring * 260;
    for (const a of angles) {
      const cx = Math.round(targetX + Math.cos(a) * r);
      const cy = Math.round(targetY + Math.sin(a) * r);
      if (clearAt(cx, cy)) return { x: cx, y: cy };
    }
  }
  return { x: Math.round(targetX + 460), y: Math.round(targetY + 220) };
}

function makeUniqueMergedId(prefixId: string, usedIds: Set<string>): string {
  if (!usedIds.has(prefixId)) return prefixId;
  let idx = 2;
  while (usedIds.has(`${prefixId}_m${idx}`)) {
    idx += 1;
  }
  return `${prefixId}_m${idx}`;
}

export function mergeSameMapsFromMirror(
  localSnapshot: LocalSnapshot,
  remoteState: Pick<
    ServerMirrorState,
    'zones' | 'portals' | 'updatedAtMs' | 'deletedZones' | 'deletedPortals'
  >,
  nowMs: number,
  options?: {
    actorUid?: string;
    suppressedCanons?: Set<string>;
    scope?: MirrorScope;
    tombstones?: MirrorTombstones;
    protectedZoneIds?: Set<string>;
    ignoreTombstones?: boolean;
  }
): MirrorMergeResult {
  let skippedByTombstone = 0;
  const empty: MirrorMergeResult = {
    merged: localSnapshot,
    changed: false,
    addedZones: 0,
    updatedZones: 0,
    removedZones: 0,
    addedPortals: 0,
    updatedPortals: 0,
    removedPortals: 0,
    newZonesList: [],
    newPortalsList: [],
    updatedZonesList: [],
    updatedPortalsList: [],
    skippedByTombstone: 0,
  };

  const actorUid = options?.actorUid ?? 'local-scout';
  const scope: MirrorScope = options?.scope ?? 'all';
  const suppressedCanons = options?.suppressedCanons;
  const protectedIds = options?.protectedZoneIds;
  const ignoreTombstones = Boolean(options?.ignoreTombstones);

  // Combine incoming tombstones + local tombstones (newer wins), unless explicitly force-pulling
  const deletedZoneMap: Record<string, number> = ignoreTombstones
    ? {}
    : {
        ...(remoteState.deletedZones ?? {}),
      };
  if (!ignoreTombstones) {
    for (const [k, v] of Object.entries(options?.tombstones?.zones ?? {})) {
      if ((deletedZoneMap[k] ?? 0) < v) deletedZoneMap[k] = v;
    }
  }
  const deletedPortalMap: Record<string, number> = ignoreTombstones
    ? {}
    : {
        ...(remoteState.deletedPortals ?? {}),
      };
  if (!ignoreTombstones) {
    for (const [k, v] of Object.entries(options?.tombstones?.portals ?? {})) {
      if ((deletedPortalMap[k] ?? 0) < v) deletedPortalMap[k] = v;
    }
  }

  // 0. Apply Tombstone Deletions to local snapshot first
  const localCanonByIdInitial = new Map<string, string>();
  for (const lz of localSnapshot.zones) {
    const c = canonicalZoneKey(lz.name);
    if (c) localCanonByIdInitial.set(lz.id, c);
  }

  const removedZoneIdSet = new Set<string>();
  for (const lz of localSnapshot.zones) {
    if (protectedIds?.has(lz.id)) continue;
    // Never delete sole untouched starter Brecilien
    if (localSnapshot.zones.length === 1 && isStarterDefaultOnlyZone(lz)) continue;
    const canon = localCanonByIdInitial.get(lz.id);
    if (!canon) continue;
    const tombMs = deletedZoneMap[canon] ?? 0;
    if (tombMs > 0 && tombMs > getZoneRecordTouchMs(lz)) {
      removedZoneIdSet.add(lz.id);
    }
  }

  const removedPortalIdSet = new Set<string>();
  for (const lp of localSnapshot.portals) {
    if (removedZoneIdSet.has(lp.fromZoneId) || removedZoneIdSet.has(lp.toZoneId)) {
      removedPortalIdSet.add(lp.id);
      continue;
    }
    const fc = localCanonByIdInitial.get(lp.fromZoneId);
    const tc = localCanonByIdInitial.get(lp.toZoneId);
    if (fc && tc) {
      const pairKey = canonicalPortalPairKey(fc, tc);
      const tombMs = pairKey ? deletedPortalMap[pairKey] ?? 0 : 0;
      if (tombMs > 0 && tombMs > (lp.createdAtMs || 0)) {
        removedPortalIdSet.add(lp.id);
      }
    }
  }

  // Also prune non-home orphans created by tombstone portal deletion
  if (removedPortalIdSet.size > 0) {
    const survivingPortals = localSnapshot.portals.filter((p) => !removedPortalIdSet.has(p.id));
    const connectedIds = new Set<string>();
    for (const p of survivingPortals) {
      connectedIds.add(p.fromZoneId);
      connectedIds.add(p.toZoneId);
    }
    for (const lz of localSnapshot.zones) {
      if (
        !lz.isHome &&
        !protectedIds?.has(lz.id) &&
        !connectedIds.has(lz.id) &&
        !removedZoneIdSet.has(lz.id)
      ) {
        removedZoneIdSet.add(lz.id);
      }
    }
  }

  let removedZonesCount = removedZoneIdSet.size;
  const removedPortalsCount = removedPortalIdSet.size;

  const baseLocalZones =
    removedZoneIdSet.size > 0
      ? localSnapshot.zones.filter((z) => !removedZoneIdSet.has(z.id))
      : localSnapshot.zones;
  const baseLocalPortals =
    removedPortalIdSet.size > 0
      ? localSnapshot.portals.filter((p) => !removedPortalIdSet.has(p.id))
      : localSnapshot.portals;

  const hasRemoteZones = Array.isArray(remoteState.zones) && remoteState.zones.length > 0;
  if (!hasRemoteZones) {
    if (removedZonesCount === 0 && removedPortalsCount === 0) return empty;
    return {
      merged: {
        ...localSnapshot,
        zones: baseLocalZones,
        portals: baseLocalPortals,
        savedAtMs: Math.max(nowMs, remoteState.updatedAtMs || 0),
      },
      changed: true,
      addedZones: 0,
      updatedZones: 0,
      removedZones: removedZonesCount,
      addedPortals: 0,
      updatedPortals: 0,
      removedPortals: removedPortalsCount,
      newZonesList: [],
      newPortalsList: [],
      updatedZonesList: [],
      updatedPortalsList: [],
    };
  }

  const remoteActivePortals = (remoteState.portals ?? []).filter(
    (p) =>
      p &&
      typeof p.id === 'string' &&
      typeof p.fromZoneId === 'string' &&
      typeof p.toZoneId === 'string' &&
      !(p.expiresAtMs > 0 && p.expiresAtMs <= nowMs)
  );

  // Build maps of non-tombstoned remote zones
  const remoteZonesById = new Map<string, MappedZone>();
  const remoteBestByCanon = new Map<string, MappedZone>();
  const remoteAllByCanon = new Map<string, MappedZone[]>();
  const remoteCanonById = new Map<string, string>();

  const remoteConnectedZoneIds = new Set<string>();
  for (const p of remoteActivePortals) {
    remoteConnectedZoneIds.add(p.fromZoneId);
    remoteConnectedZoneIds.add(p.toZoneId);
  }

  for (const rz of remoteState.zones) {
    if (!rz || typeof rz.id !== 'string' || typeof rz.name !== 'string') continue;
    const canon = canonicalZoneKey(rz.name);
    if (canon) {
      const tombMs = deletedZoneMap[canon] ?? 0;
      const ownTouchMs = Math.max(getZoneRecordTouchMs(rz), rz.features?.lastUpdatedAt ?? 0);
      const effectiveTouchMs = ownTouchMs > 0 ? ownTouchMs : remoteState.updatedAtMs || 0;
      // Skip remote zone only if tombstoned at or after its effective update timestamp
      if (!ignoreTombstones && tombMs > 0 && effectiveTouchMs <= tombMs) {
        skippedByTombstone += 1;
        continue;
      }
      if (suppressedCanons?.has(canon)) continue;
      remoteCanonById.set(rz.id, canon);
      const existing = remoteBestByCanon.get(canon);
      remoteBestByCanon.set(canon, existing ? pickFresherZone(existing, rz) : rz);
      const list = remoteAllByCanon.get(canon) ?? [];
      list.push(rz);
      remoteAllByCanon.set(canon, list);
    }
    remoteZonesById.set(rz.id, rz);
  }

  // Filter out tombstoned remote portals too
  const validRemotePortals = remoteActivePortals.filter((rp) => {
    if (!remoteZonesById.has(rp.fromZoneId) || !remoteZonesById.has(rp.toZoneId)) return false;
    const fc = remoteCanonById.get(rp.fromZoneId);
    const tc = remoteCanonById.get(rp.toZoneId);
    if (fc && tc) {
      const pk = canonicalPortalPairKey(fc, tc);
      const ptomb = pk ? deletedPortalMap[pk] ?? 0 : 0;
      if (ptomb > 0 && ptomb >= (rp.createdAtMs || 0) && (remoteState.updatedAtMs || 0) <= ptomb) {
        return false;
      }
    }
    return true;
  });

  const starterZoneCandidate = baseLocalZones[0];
  const isLocalUntouchedStarter =
    baseLocalZones.length === 1 &&
    baseLocalPortals.length === 0 &&
    Boolean(starterZoneCandidate) &&
    isStarterDefaultOnlyZone(starterZoneCandidate) &&
    !starterZoneCandidate.features?.intelUpdatedAt &&
    (starterZoneCandidate.notes === 'Brecilien home staging portal' ||
      starterZoneCandidate.id === 'zone-brecilien') &&
    (starterZoneCandidate.chestStatus === 'none' ||
      starterZoneCandidate.chestStatus === 'available') &&
    !starterZoneCandidate.chestRespawnMs &&
    !starterZoneCandidate.redsCount &&
    !(starterZoneCandidate.features?.chestTimers?.length);

  // Does remote contain non-starter maps (e.g. a real server state with Martlock or roads)?
  const remoteHasNonStarterOrConnected = Array.from(remoteZonesById.values()).some(
    (rz) => !isStarterDefaultOnlyZone(rz) || remoteConnectedZoneIds.has(rz.id)
  );
  const remoteHasExplicitHomeOtherThanStarter = Array.from(remoteZonesById.values()).some(
    (rz) => rz.isHome && !isStarterDefaultOnlyZone(rz)
  );

  const localZoneIdByCanon = new Map<string, string>();
  const localIds = new Set<string>();
  const occupiedPositions: Array<{ x: number; y: number }> = [];

  for (const lz of baseLocalZones) {
    localIds.add(lz.id);
    occupiedPositions.push({ x: lz.x, y: lz.y });
    const canon = canonicalZoneKey(lz.name);
    if (canon && !localZoneIdByCanon.has(canon)) {
      localZoneIdByCanon.set(canon, lz.id);
    }
  }

  // 1. Find shared anchor pairs between local and remote graphs
  const sharedAnchors: Array<{ local: MappedZone; remote: MappedZone }> = [];
  for (const lz of baseLocalZones) {
    const canon = canonicalZoneKey(lz.name);
    const exactMatch = remoteZonesById.get(lz.id);
    const canonMatch = canon ? remoteBestByCanon.get(canon) : undefined;
    const match = exactMatch ?? canonMatch;
    if (!match) continue;
    if (isStarterDefaultOnlyZone(lz) && !exactMatch) continue;
    sharedAnchors.push({ local: lz, remote: match });
  }

  let updatedZones = 0;
  const updatedZonesList: MappedZone[] = [];

  // 2. Update live chest/timer/PvP/notes/Home status on matching local zones
  let nextZones: MappedZone[] = baseLocalZones.map((lz) => {
    const canon = canonicalZoneKey(lz.name);
    const remoteMatch =
      remoteZonesById.get(lz.id) ?? (canon ? remoteBestByCanon.get(canon) : undefined);
    if (!remoteMatch) return lz;

    const localTs = getZoneIntelTimestamp(lz);
    const remoteTs = getZoneIntelTimestamp(remoteMatch);
    const localTouch = getZoneRecordTouchMs(lz);
    const remoteTouch = getZoneRecordTouchMs(remoteMatch);
    const homeDiffers =
      scope === 'all' &&
      remoteMatch.isHome !== lz.isHome &&
      remoteTouch > localTouch &&
      (remoteState.updatedAtMs || 0) >= (localSnapshot.savedAtMs ?? 0);

    const intelDiffers = hasZoneIntelChanged(lz, remoteMatch);
    if (!intelDiffers && !homeDiffers) return lz;

    const localBare = isBareDefaultIntel(lz);
    const remoteBare = isBareDefaultIntel(remoteMatch);

    let applyIntel = intelDiffers;
    if (intelDiffers) {
      if (remoteBare && !localBare && remoteTs <= localTs) {
        applyIntel = false;
      } else if (!localBare && localTs > 0 && remoteTs > 0 && remoteTs < localTs) {
        applyIntel = false;
      } else if (
        !localBare &&
        localTs > 0 &&
        remoteTs === 0 &&
        (localSnapshot.savedAtMs ?? 0) > (remoteState.updatedAtMs || 0)
      ) {
        applyIntel = false;
      }
    }

    if (!applyIntel && !homeDiffers) return lz;

    updatedZones += 1;
    const resolvedIntelTs = Math.max(remoteTs, lz.features?.intelUpdatedAt ?? 0);
    const mergedFeatures = applyIntel
      ? remoteMatch.features || lz.features
        ? {
            ...(lz.features ?? {}),
            ...(remoteMatch.features ?? {}),
            reds: remoteMatch.features?.reds,
            redsTimer: remoteMatch.features?.redsTimer ?? 0,
            chestTimers: remoteMatch.features?.chestTimers,
            timedChest: remoteMatch.features?.timedChest,
            intelUpdatedAt: resolvedIntelTs > 0 ? resolvedIntelTs : undefined,
            lastUpdatedAt: Math.max(
              remoteTs,
              remoteState.updatedAtMs || 0,
              lz.features?.lastUpdatedAt ?? 0
            ),
          }
        : undefined
      : lz.features;

    const updated: MappedZone = applyIntel
      ? {
          ...lz,
          tier: remoteMatch.tier,
          zoneKind: remoteMatch.zoneKind,
          chestStatus: remoteMatch.chestStatus,
          chestRespawnMs: remoteMatch.chestRespawnMs,
          powerCore: remoteMatch.powerCore,
          crystalCreature: remoteMatch.crystalCreature,
          redsCount: remoteMatch.redsCount,
          notes: remoteMatch.notes,
          isHome: homeDiffers ? Boolean(remoteMatch.isHome) : lz.isHome,
          features: mergedFeatures,
        }
      : {
          ...lz,
          isHome: Boolean(remoteMatch.isHome),
          features: {
            ...(lz.features ?? {}),
            lastUpdatedAt: Math.max(remoteTouch, lz.features?.lastUpdatedAt ?? 0),
          },
        };
    updatedZonesList.push(updated);
    return updated;
  });

  // 3. Graph merge + Full Server Client Pull
  const adj = new Map<string, PortalConnection[]>();
  for (const p of validRemotePortals) {
    const l1 = adj.get(p.fromZoneId) ?? [];
    l1.push(p);
    adj.set(p.fromZoneId, l1);
    const l2 = adj.get(p.toZoneId) ?? [];
    l2.push(p);
    adj.set(p.toZoneId, l2);
  }

  const remoteToLocalId = new Map<string, string>();
  for (const lz of nextZones) {
    if (remoteZonesById.has(lz.id)) {
      remoteToLocalId.set(lz.id, lz.id);
    }
    const canon = canonicalZoneKey(lz.name);
    if (canon) {
      for (const rz of remoteAllByCanon.get(canon) ?? []) {
        if (!remoteToLocalId.has(rz.id)) {
          remoteToLocalId.set(rz.id, lz.id);
        }
      }
    }
  }

  const addedZonesList: MappedZone[] = [];
  const usedIds = new Set<string>(localIds);
  const pulledPortalsCandidateSet = new Set<PortalConnection>();
  const alreadyHasHome = nextZones.some((z) => z.isHome);

  const importRemoteZone = (
    nextZone: MappedZone,
    desiredX: number,
    desiredY: number
  ): string | null => {
    if (remoteToLocalId.has(nextZone.id)) {
      return remoteToLocalId.get(nextZone.id)!;
    }
    const nextCanon = canonicalZoneKey(nextZone.name);
    const existingByCanon = nextCanon ? localZoneIdByCanon.get(nextCanon) : undefined;
    if (existingByCanon) {
      remoteToLocalId.set(nextZone.id, existingByCanon);
      return existingByCanon;
    }
    if (nextCanon && suppressedCanons?.has(nextCanon)) {
      return null;
    }

    const pos = findNonOverlappingPos(desiredX, desiredY, occupiedPositions);
    occupiedPositions.push(pos);

    const newId = makeUniqueMergedId(nextZone.id, usedIds);
    usedIds.add(newId);

    const remoteIntelTs = getZoneIntelTimestamp(nextZone);
    const adoptHome =
      scope === 'all' && Boolean(nextZone.isHome) && (!alreadyHasHome || isLocalUntouchedStarter);

    const addedZone: MappedZone = {
      ...nextZone,
      id: newId,
      x: pos.x,
      y: pos.y,
      isHome: adoptHome,
      createdBy: actorUid,
      updatedBy: actorUid,
      sharedWithUids: undefined,
      missingCreatedByOnServer: undefined,
      features: {
        ...(nextZone.features ?? {}),
        intelUpdatedAt:
          remoteIntelTs > 0 ? remoteIntelTs : nextZone.features?.intelUpdatedAt,
        lastUpdatedAt: Math.max(
          nextZone.features?.lastUpdatedAt ?? 0,
          remoteIntelTs,
          remoteState.updatedAtMs || nowMs
        ),
      },
    };

    nextZones.push(addedZone);
    addedZonesList.push(addedZone);
    remoteToLocalId.set(nextZone.id, newId);
    if (nextCanon) localZoneIdByCanon.set(nextCanon, newId);
    return newId;
  };

  // Phase 3A: Expand connected graphs anchored by shared maps
  const expandedRemoteIds = new Set<string>();
  for (const anchor of sharedAnchors) {
    const startSeeds = new Set<string>([anchor.remote.id]);
    const anchorCanon = canonicalZoneKey(anchor.remote.name);
    if (anchorCanon) {
      for (const rz of remoteAllByCanon.get(anchorCanon) ?? []) {
        startSeeds.add(rz.id);
      }
    }

    const visitedRemoteIds = new Set<string>(startSeeds);
    const queue: Array<{ remoteZone: MappedZone; seedAnchorRemote: MappedZone }> = [];
    for (const sid of startSeeds) {
      const sz = remoteZonesById.get(sid);
      if (sz) {
        expandedRemoteIds.add(sz.id);
        queue.push({ remoteZone: sz, seedAnchorRemote: sz });
      }
    }

    while (queue.length > 0) {
      const item = queue.shift()!;
      const cur = item.remoteZone;
      const neighbors = adj.get(cur.id) ?? [];

      const allowExpand =
        scope === 'all' || cur.id === item.seedAnchorRemote.id || !isHubAnchor(cur);
      if (!allowExpand) continue;

      for (const rp of neighbors) {
        const nextId = rp.fromZoneId === cur.id ? rp.toZoneId : rp.fromZoneId;
        const nextZone = remoteZonesById.get(nextId);
        if (!nextZone) continue;

        pulledPortalsCandidateSet.add(rp);
        importRemoteZone(
          nextZone,
          anchor.local.x + (nextZone.x - item.seedAnchorRemote.x),
          anchor.local.y + (nextZone.y - item.seedAnchorRemote.y)
        );

        if (!visitedRemoteIds.has(nextId)) {
          visitedRemoteIds.add(nextId);
          expandedRemoteIds.add(nextId);
          queue.push({ remoteZone: nextZone, seedAnchorRemote: item.seedAnchorRemote });
        }
      }
    }
  }

  // Phase 3B (Server Client Full Access): Pull ALL remaining non-tombstoned server maps & groups
  if (scope === 'all') {
    for (const seedZone of remoteZonesById.values()) {
      if (expandedRemoteIds.has(seedZone.id)) continue;
      // Skip bare remote starter placeholder if we already have maps or if remote has real maps elsewhere
      if (
        isStarterDefaultOnlyZone(seedZone) &&
        !remoteConnectedZoneIds.has(seedZone.id) &&
        (nextZones.length > 0 || remoteHasNonStarterOrConnected)
      ) {
        continue;
      }

      const basePos = findNonOverlappingPos(seedZone.x, seedZone.y, occupiedPositions);
      importRemoteZone(seedZone, basePos.x, basePos.y);
      expandedRemoteIds.add(seedZone.id);

      const queue: MappedZone[] = [seedZone];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const rp of adj.get(cur.id) ?? []) {
          const nextId = rp.fromZoneId === cur.id ? rp.toZoneId : rp.fromZoneId;
          const nextZone = remoteZonesById.get(nextId);
          if (!nextZone) continue;

          pulledPortalsCandidateSet.add(rp);
          importRemoteZone(
            nextZone,
            basePos.x + (nextZone.x - seedZone.x),
            basePos.y + (nextZone.y - seedZone.y)
          );

          if (!expandedRemoteIds.has(nextId)) {
            expandedRemoteIds.add(nextId);
            queue.push(nextZone);
          }
        }
      }
    }
  }

  // If fresh client ONLY had untouched starter Brecilien placeholder and remote has non-starter maps
  let droppedUntouchedStarterPlaceholder = false;
  if (
    scope === 'all' &&
    isLocalUntouchedStarter &&
    remoteHasExplicitHomeOtherThanStarter &&
    nextZones.some((z) => z.isHome && !isStarterDefaultOnlyZone(z))
  ) {
    const starterId = baseLocalZones[0].id;
    const starterInRemote = remoteZonesById.has(starterId) || remoteBestByCanon.has('brecilien');
    const starterUsedInPortals = validRemotePortals.some(
      (rp) =>
        remoteToLocalId.get(rp.fromZoneId) === starterId ||
        remoteToLocalId.get(rp.toZoneId) === starterId
    );
    if (!starterUsedInPortals && !starterInRemote) {
      nextZones = nextZones.filter((z) => z.id !== starterId);
      droppedUntouchedStarterPlaceholder = true;
      removedZonesCount += 1;
    } else if (!starterUsedInPortals && starterInRemote) {
      // Remote has Brecilien too, just not as Home — clear Home on starter so remote's real Home wins
      nextZones = nextZones.map((z) =>
        z.id === starterId ? { ...z, isHome: false } : z
      );
    }
  }

  // Enforce single Home cleanly if both untouched starter & imported Home existed
  const homeZones = nextZones.filter((z) => z.isHome);
  if (homeZones.length > 1) {
    let keepHomeId = homeZones[0].id;
    let bestTs = -1;
    for (const hz of homeZones) {
      const ts = getZoneRecordTouchMs(hz);
      if (ts >= bestTs) {
        bestTs = ts;
        keepHomeId = hz.id;
      }
    }
    nextZones = nextZones.map((z) =>
      z.isHome && z.id !== keepHomeId ? { ...z, isHome: false } : z
    );
  }

  // 4. Merge portals connecting matched / pulled maps
  let addedPortals = 0;
  let updatedPortals = 0;
  const nextPortals = baseLocalPortals.map((p) => ({ ...p }));
  const newPortalsList: PortalConnection[] = [];
  const updatedPortalsList: PortalConnection[] = [];
  const usedPortalIds = new Set(nextPortals.map((p) => p.id));

  const portalsToInspect = new Set<PortalConnection>([
    ...pulledPortalsCandidateSet,
    ...validRemotePortals,
  ]);

  for (const rp of portalsToInspect) {
    const fromCanon = remoteCanonById.get(rp.fromZoneId);
    const toCanon = remoteCanonById.get(rp.toZoneId);

    const mappedFromId =
      remoteToLocalId.get(rp.fromZoneId) ??
      (localIds.has(rp.fromZoneId) ? rp.fromZoneId : undefined) ??
      (fromCanon ? localZoneIdByCanon.get(fromCanon) : undefined);

    const mappedToId =
      remoteToLocalId.get(rp.toZoneId) ??
      (localIds.has(rp.toZoneId) ? rp.toZoneId : undefined) ??
      (toCanon ? localZoneIdByCanon.get(toCanon) : undefined);

    if (!mappedFromId || !mappedToId || mappedFromId === mappedToId) continue;

    const pairKey =
      fromCanon && toCanon ? canonicalPortalPairKey(fromCanon, toCanon) : '';
    const pTomb = pairKey ? deletedPortalMap[pairKey] ?? 0 : 0;
    if (pTomb > 0 && pTomb > (rp.createdAtMs || 0) && (remoteState.updatedAtMs || 0) <= pTomb) {
      continue;
    }

    const existingIdx = nextPortals.findIndex(
      (lp) =>
        lp.id === rp.id ||
        isUndirectedPortalMatch(lp.fromZoneId, lp.toZoneId, mappedFromId, mappedToId)
    );

    if (existingIdx >= 0) {
      const current = nextPortals[existingIdx];
      const differs =
        current.size !== rp.size ||
        current.charges !== rp.charges ||
        current.maxCharges !== rp.maxCharges ||
        Math.abs((current.expiresAtMs || 0) - (rp.expiresAtMs || 0)) > 15_000 ||
        current.isBidirectional !== rp.isBidirectional;

      if (
        differs &&
        (remoteState.updatedAtMs || 0) >= (localSnapshot.savedAtMs ?? 0) - 500
      ) {
        const updatedPortal: PortalConnection = {
          ...current,
          size: rp.size,
          charges: rp.charges,
          maxCharges: rp.maxCharges,
          expiresAtMs: rp.expiresAtMs,
          isBidirectional: rp.isBidirectional,
        };
        nextPortals[existingIdx] = updatedPortal;
        updatedPortalsList.push(updatedPortal);
        updatedPortals += 1;
      }
    } else if (
      scope === 'all' ||
      pulledPortalsCandidateSet.has(rp) ||
      (fromCanon && toCanon && !(fromCanon === 'brecilien' && toCanon === 'brecilien'))
    ) {
      const newPortalId = makeUniqueMergedId(rp.id, usedPortalIds);
      usedPortalIds.add(newPortalId);
      const newPortal: PortalConnection = {
        ...rp,
        id: newPortalId,
        fromZoneId: mappedFromId,
        toZoneId: mappedToId,
        createdBy: actorUid,
        sharedWithUids: undefined,
      };
      nextPortals.push(newPortal);
      newPortalsList.push(newPortal);
      addedPortals += 1;
    }
  }

  const changed =
    addedZonesList.length > 0 ||
    updatedZones > 0 ||
    removedZonesCount > 0 ||
    addedPortals > 0 ||
    updatedPortals > 0 ||
    removedPortalsCount > 0 ||
    droppedUntouchedStarterPlaceholder;

  if (!changed) {
    return { ...empty, skippedByTombstone };
  }

  return {
    merged: {
      ...localSnapshot,
      zones: nextZones,
      portals: nextPortals,
      savedAtMs: Math.max(nowMs, remoteState.updatedAtMs || 0),
    },
    changed: true,
    addedZones: addedZonesList.length,
    updatedZones,
    removedZones: removedZonesCount,
    addedPortals,
    updatedPortals,
    removedPortals: removedPortalsCount,
    newZonesList: addedZonesList,
    newPortalsList,
    updatedZonesList,
    updatedPortalsList,
    skippedByTombstone,
  };
}

export function mergeSameMapsFromMirrorPeers(
  localSnapshot: LocalSnapshot,
  remoteState: ServerMirrorState,
  selfClientId: string,
  nowMs: number,
  options?: {
    actorUid?: string;
    suppressedCanons?: Set<string>;
    scope?: MirrorScope;
    tombstones?: MirrorTombstones;
    protectedZoneIds?: Set<string>;
    ignoreTombstones?: boolean;
  }
): MirrorMergeResult {
  const peerList: Array<{ updatedAtMs: number; zones: MappedZone[]; portals: PortalConnection[] }> =
    Array.isArray(remoteState.peers) && remoteState.peers.length > 0
      ? remoteState.peers
          .filter((p) => p && p.clientId !== selfClientId && Array.isArray(p.zones) && p.zones.length > 0)
          .sort((a, b) => a.updatedAtMs - b.updatedAtMs)
      : remoteState.sourceClientId !== selfClientId &&
        Array.isArray(remoteState.zones) &&
        remoteState.zones.length > 0
      ? [
          {
            updatedAtMs: remoteState.updatedAtMs,
            zones: remoteState.zones,
            portals: remoteState.portals,
          },
        ]
      : [];

  const hasRemoteTombstones =
    Object.keys(remoteState.deletedZones ?? {}).length > 0 ||
    Object.keys(remoteState.deletedPortals ?? {}).length > 0;

  if (peerList.length === 0 && !hasRemoteTombstones) {
    return {
      merged: localSnapshot,
      changed: false,
      addedZones: 0,
      updatedZones: 0,
      removedZones: 0,
      addedPortals: 0,
      updatedPortals: 0,
      removedPortals: 0,
      newZonesList: [],
      newPortalsList: [],
      updatedZonesList: [],
      updatedPortalsList: [],
    };
  }

  let workingSnap = localSnapshot;
  const newZonesById = new Map<string, MappedZone>();
  const newPortalsById = new Map<string, PortalConnection>();
  const updatedZonesById = new Map<string, MappedZone>();
  const updatedPortalsById = new Map<string, PortalConnection>();
  let totalRemovedZones = 0;
  let totalRemovedPortals = 0;
  let totalSkippedByTombstone = 0;

  const stepsToRun =
    peerList.length > 0
      ? peerList
      : [{ updatedAtMs: remoteState.updatedAtMs, zones: [], portals: [] }];

  for (const peer of stepsToRun) {
    const step = mergeSameMapsFromMirror(
      workingSnap,
      {
        zones: peer.zones,
        portals: peer.portals,
        updatedAtMs: peer.updatedAtMs,
        deletedZones: remoteState.deletedZones,
        deletedPortals: remoteState.deletedPortals,
      },
      nowMs,
      options
    );
    totalSkippedByTombstone += step.skippedByTombstone ?? 0;
    if (!step.changed) continue;
    workingSnap = step.merged;
    totalRemovedZones += step.removedZones;
    totalRemovedPortals += step.removedPortals;

    for (const z of step.newZonesList) {
      newZonesById.set(z.id, z);
    }
    for (const p of step.newPortalsList) {
      newPortalsById.set(p.id, p);
    }
    for (const z of step.updatedZonesList) {
      if (newZonesById.has(z.id)) {
        newZonesById.set(z.id, z);
      } else {
        updatedZonesById.set(z.id, z);
      }
    }
    for (const p of step.updatedPortalsList) {
      if (newPortalsById.has(p.id)) {
        newPortalsById.set(p.id, p);
      } else {
        updatedPortalsById.set(p.id, p);
      }
    }
  }

  const changed =
    newZonesById.size > 0 ||
    updatedZonesById.size > 0 ||
    totalRemovedZones > 0 ||
    newPortalsById.size > 0 ||
    updatedPortalsById.size > 0 ||
    totalRemovedPortals > 0;

  if (!changed) {
    return {
      merged: localSnapshot,
      changed: false,
      addedZones: 0,
      updatedZones: 0,
      removedZones: 0,
      addedPortals: 0,
      updatedPortals: 0,
      removedPortals: 0,
      newZonesList: [],
      newPortalsList: [],
      updatedZonesList: [],
      updatedPortalsList: [],
      skippedByTombstone: totalSkippedByTombstone,
    };
  }

  return {
    merged: workingSnap,
    changed: true,
    addedZones: newZonesById.size,
    updatedZones: updatedZonesById.size,
    removedZones: totalRemovedZones,
    addedPortals: newPortalsById.size,
    updatedPortals: updatedPortalsById.size,
    removedPortals: totalRemovedPortals,
    newZonesList: Array.from(newZonesById.values()),
    newPortalsList: Array.from(newPortalsById.values()),
    updatedZonesList: Array.from(updatedZonesById.values()),
    updatedPortalsList: Array.from(updatedPortalsById.values()),
    skippedByTombstone: totalSkippedByTombstone,
  };
}
