import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { createStarterExpeditionData } from '../data/avaRoadsCatalog';
import type {
  ChestStatus,
  ExpeditionMember,
  ExpeditionMeta,
  HuntAction,
  HuntLog,
  MappedZone,
  MasterRoomSummary,
  PortalConnection,
  PortalSize,
  PowerCoreType,
  ServerRegion,
  UserExpeditionRef,
  ZoneKind,
  ZoneTier,
} from '../types/ava';

export const APP_MASTER_EMAIL = 'ali242011@hotmail.com';

export function isUserAppMaster(user: User | null | undefined): boolean {
  return Boolean(
    user?.emailVerified && user.email?.trim().toLowerCase() === APP_MASTER_EMAIL
  );
}

export function isUserExpeditionMaster(
  meta: ExpeditionMeta | null | undefined,
  user: User | null | undefined
): boolean {
  if (!user) return false;
  if (isUserAppMaster(user)) return true;
  return Boolean(meta?.ownerId && meta.ownerId === user.uid);
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
}

export function makeShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'AVA-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function cleanStr(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: cleanStr(user.displayName || 'Ava Hunter', 80, 'Ava Hunter'),
        email: cleanStr(user.email || 'unknown@example.com', 160, 'unknown@example.com'),
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserExpeditions(
  uid: string,
  onData: (refs: UserExpeditionRef[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/expeditionRefs`;
  const q = query(collection(db, 'users', uid, 'expeditionRefs'), limit(25));
  return onSnapshot(
    q,
    (snap) => {
      const list: UserExpeditionRef[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          expeditionId: String(data.expeditionId ?? d.id),
          name: String(data.name ?? 'Untitled Expedition'),
          role: data.role === 'owner' ? 'owner' : 'scout',
          serverRegion:
            data.serverRegion === 'Europe' || data.serverRegion === 'Asia'
              ? data.serverRegion
              : 'Americas',
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export async function createCloudExpedition(
  user: User,
  name: string,
  serverRegion: ServerRegion,
  seedStarter: boolean
): Promise<string> {
  const expeditionId = makeShareCode();
  const safeName = cleanStr(name, 80, 'Golden Chest Run');
  const displayName = cleanStr(user.displayName || 'Ava Hunter', 80, 'Ava Hunter');
  const path = `expeditions/${expeditionId}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'expeditions', expeditionId), {
      id: expeditionId,
      name: safeName,
      ownerId: user.uid,
      serverRegion,
      isJoinable: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'expeditions', expeditionId, 'members', user.uid), {
      uid: user.uid,
      displayName,
      role: 'owner',
      revealLimit: 0,
      lastSeenMs: Date.now(),
      activeZoneName: seedStarter ? 'Brecilien' : '',
      mappedCount: seedStarter ? 1 : 0,
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', user.uid, 'expeditionRefs', expeditionId), {
      expeditionId,
      name: safeName,
      role: 'owner',
      serverRegion,
      joinedAt: serverTimestamp(),
    });

    if (seedStarter) {
      const starter = createStarterExpeditionData(Date.now(), user.uid);
      for (const z of starter.zones) {
        batch.set(doc(db, 'expeditions', expeditionId, 'zones', z.id), {
          id: z.id,
          name: cleanStr(z.name, 80, 'Zone'),
          tier: z.tier,
          zoneKind: z.zoneKind,
          chestStatus: z.chestStatus,
          chestRespawnMs: z.chestRespawnMs,
          powerCore: z.powerCore,
          crystalCreature: z.crystalCreature,
          redsCount: z.redsCount,
          x: z.x,
          y: z.y,
          notes: cleanStr(z.notes, 280, ''),
          rotation: ((z.rotation ?? 0) % 4 + 4) % 4,
          isHome: Boolean(z.isHome),
          featuresJson: JSON.stringify(z.features ?? {}).slice(0, 2400),
          createdBy: user.uid,
          updatedBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const p of starter.portals) {
        batch.set(doc(db, 'expeditions', expeditionId, 'portals', p.id), {
          id: p.id,
          fromZoneId: p.fromZoneId,
          toZoneId: p.toZoneId,
          fromHandleId: cleanStr(p.fromHandleId ?? 'center', 32, 'center'),
          toHandleId: cleanStr(p.toHandleId ?? 'center', 32, 'center'),
          size: p.size,
          charges: p.charges,
          maxCharges: p.maxCharges,
          expiresAtMs: p.expiresAtMs,
          isBidirectional: p.isBidirectional,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const log of starter.logs) {
        batch.set(doc(db, 'expeditions', expeditionId, 'huntLogs', log.id), {
          id: log.id,
          zoneId: log.zoneId,
          zoneName: cleanStr(log.zoneName, 80, 'Zone'),
          action: log.action,
          note: cleanStr(log.note, 240, ''),
          scoutName: cleanStr(displayName, 60, 'Scout'),
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return expeditionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinCloudExpedition(user: User, rawCode: string): Promise<string> {
  const expeditionId = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!expeditionId || expeditionId.length < 4 || expeditionId.length > 64) {
    throw new Error('Enter a valid Expedition Room Code (e.g., AVA-7X9K2M).');
  }

  const path = `expeditions/${expeditionId}`;
  try {
    const expSnap = await getDoc(doc(db, 'expeditions', expeditionId));
    if (!expSnap.exists()) {
      throw new Error('No expedition found with that code.');
    }
    const expData = expSnap.data();
    const expName = cleanStr(String(expData.name ?? 'Shared Expedition'), 80, 'Shared Expedition');
    const serverRegion: ServerRegion =
      expData.serverRegion === 'Europe' || expData.serverRegion === 'Asia'
        ? expData.serverRegion
        : 'Americas';
    // Stealth Mode: Master joining another user's room joins as a normal 'scout' record
    // while Firestore Rules grant isAppMaster() full Overwatch silently.
    const assignedRole: 'owner' | 'scout' = expData.ownerId === user.uid ? 'owner' : 'scout';

    const memberRef = doc(db, 'expeditions', expeditionId, 'members', user.uid);
    const memberSnap = await getDoc(memberRef);

    const batch = writeBatch(db);
    if (!memberSnap.exists()) {
      batch.set(memberRef, {
        uid: user.uid,
        displayName: cleanStr(user.displayName || 'Ava Hunter', 80, 'Ava Hunter'),
        role: assignedRole,
        revealLimit: 0,
        lastSeenMs: Date.now(),
        activeZoneName: '',
        mappedCount: 0,
        joinedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'users', user.uid, 'expeditionRefs', expeditionId), {
      expeditionId,
      name: expName,
      role: assignedRole,
      serverRegion,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return expeditionId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('No expedition found')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeExpeditionData(
  expeditionId: string,
  viewer: { uid: string; isAppMaster: boolean },
  callbacks: {
    onMeta: (meta: ExpeditionMeta | null) => void;
    onZones: (zones: MappedZone[]) => void;
    onPortals: (portals: PortalConnection[]) => void;
    onLogs: (logs: HuntLog[]) => void;
    onMembers?: (members: ExpeditionMember[]) => void;
    onError: (err: Error) => void;
  }
): Unsubscribe {
  const metaPath = `expeditions/${expeditionId}`;
  const zonesPath = `expeditions/${expeditionId}/zones`;
  const portalsPath = `expeditions/${expeditionId}/portals`;
  const logsPath = `expeditions/${expeditionId}/huntLogs`;
  const membersPath = `expeditions/${expeditionId}/members`;

  let subUnsubs: Unsubscribe[] = [];
  let currentSubMode: 'master' | 'scout' | null = null;
  let disposed = false;

  const clearSubListeners = () => {
    for (const fn of subUnsubs) {
      fn();
    }
    subUnsubs = [];
  };

  const attachSubListeners = (mode: 'master' | 'scout') => {
    if (disposed || currentSubMode === mode) return;
    currentSubMode = mode;
    clearSubListeners();

    const mapZoneDoc = (d: { id: string; data: () => Record<string, unknown> }): MappedZone => {
      const data = d.data();
      let parsedFeatures = undefined;
      if (typeof data.featuresJson === 'string' && data.featuresJson) {
        try {
          parsedFeatures = JSON.parse(data.featuresJson);
        } catch {
          parsedFeatures = undefined;
        }
      }
      const hasExplicitCreatedBy =
        typeof data.createdBy === 'string' && data.createdBy.trim().length > 0;
      const ownerUid = hasExplicitCreatedBy
        ? String(data.createdBy)
        : String(data.updatedBy ?? '');

      return {
        id: String(data.id ?? d.id),
        name: String(data.name ?? 'Zone'),
        tier: (data.tier as ZoneTier) ?? 'T6',
        zoneKind: (data.zoneKind as ZoneKind) ?? 'standard',
        chestStatus: (data.chestStatus as ChestStatus) ?? 'none',
        chestRespawnMs: Number(data.chestRespawnMs ?? 0),
        powerCore: (data.powerCore as PowerCoreType) ?? 'none',
        crystalCreature: Boolean(data.crystalCreature),
        redsCount: Number(data.redsCount ?? 0),
        x: Number(data.x ?? 300),
        y: Number(data.y ?? 250),
        notes: String(data.notes ?? ''),
        rotation: Number(data.rotation ?? 0),
        isHome: Boolean(data.isHome),
        features: parsedFeatures,
        sharedWithUids: Array.isArray(data.sharedWithUids)
          ? data.sharedWithUids.map((u) => String(u)).slice(0, 20)
          : undefined,
        createdBy: ownerUid,
        updatedBy: String(data.updatedBy ?? ''),
        missingCreatedByOnServer: !hasExplicitCreatedBy,
      };
    };

    const mapPortalDoc = (d: { id: string; data: () => Record<string, unknown> }): PortalConnection => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        fromZoneId: String(data.fromZoneId ?? ''),
        toZoneId: String(data.toZoneId ?? ''),
        fromHandleId: String(data.fromHandleId ?? 'center'),
        toHandleId: String(data.toHandleId ?? 'center'),
        size: (data.size === 2 || data.size === 7 || data.size === 20 ? data.size : 7) as PortalSize,
        charges: Number(data.charges ?? 7),
        maxCharges: Number(data.maxCharges ?? 7),
        expiresAtMs: Number(data.expiresAtMs ?? Date.now()),
        isBidirectional: Boolean(data.isBidirectional),
        sharedWithUids: Array.isArray(data.sharedWithUids)
          ? data.sharedWithUids.map((u) => String(u)).slice(0, 20)
          : undefined,
        createdBy: String(data.createdBy ?? ''),
      };
    };

    if (mode === 'master') {
      const unsubZones = onSnapshot(
        query(collection(db, 'expeditions', expeditionId, 'zones'), limit(240)),
        (snap) => {
          callbacks.onZones(snap.docs.map(mapZoneDoc));
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, zonesPath);
          } catch (e) {
            callbacks.onError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );

      const unsubPortals = onSnapshot(
        query(collection(db, 'expeditions', expeditionId, 'portals'), limit(400)),
        (snap) => {
          callbacks.onPortals(snap.docs.map(mapPortalDoc));
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, portalsPath);
          } catch (e) {
            callbacks.onError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );

      subUnsubs.push(unsubZones, unsubPortals);
    } else {
      // Scout dual-stream merge: own mapped zones + Master-controlled shared small-merge reveal (0..10 maps)
      let ownZones: MappedZone[] = [];
      let sharedZones: MappedZone[] = [];
      let ownZonesLoaded = false;
      const emitScoutZones = () => {
        if (!ownZonesLoaded) return;
        const merged = new Map<string, MappedZone>();
        for (const sz of sharedZones) merged.set(sz.id, sz);
        for (const oz of ownZones) merged.set(oz.id, oz);
        callbacks.onZones(Array.from(merged.values()));
      };

      const unsubOwnZones = onSnapshot(
        query(
          collection(db, 'expeditions', expeditionId, 'zones'),
          where('createdBy', '==', viewer.uid),
          limit(120)
        ),
        (snap) => {
          ownZones = snap.docs.map(mapZoneDoc);
          ownZonesLoaded = true;
          emitScoutZones();
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, zonesPath);
          } catch (e) {
            callbacks.onError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );

      const unsubSharedZones = onSnapshot(
        query(
          collection(db, 'expeditions', expeditionId, 'zones'),
          where('sharedWithUids', 'array-contains', viewer.uid),
          limit(20)
        ),
        (snap) => {
          sharedZones = snap.docs.map(mapZoneDoc);
          emitScoutZones();
        },
        () => {
          // Ignore if no shared reveals exist yet
        }
      );

      let ownPortals: PortalConnection[] = [];
      let sharedPortals: PortalConnection[] = [];
      let ownPortalsLoaded = false;
      const emitScoutPortals = () => {
        if (!ownPortalsLoaded) return;
        const merged = new Map<string, PortalConnection>();
        for (const sp of sharedPortals) merged.set(sp.id, sp);
        for (const op of ownPortals) merged.set(op.id, op);
        callbacks.onPortals(Array.from(merged.values()));
      };

      const unsubOwnPortals = onSnapshot(
        query(
          collection(db, 'expeditions', expeditionId, 'portals'),
          where('createdBy', '==', viewer.uid),
          limit(200)
        ),
        (snap) => {
          ownPortals = snap.docs.map(mapPortalDoc);
          ownPortalsLoaded = true;
          emitScoutPortals();
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, portalsPath);
          } catch (e) {
            callbacks.onError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );

      const unsubSharedPortals = onSnapshot(
        query(
          collection(db, 'expeditions', expeditionId, 'portals'),
          where('sharedWithUids', 'array-contains', viewer.uid),
          limit(40)
        ),
        (snap) => {
          sharedPortals = snap.docs.map(mapPortalDoc);
          emitScoutPortals();
        },
        () => {
          // Ignore if no shared portal reveals exist yet
        }
      );

      subUnsubs.push(unsubOwnZones, unsubSharedZones, unsubOwnPortals, unsubSharedPortals);
    }

    const logsQuery =
      mode === 'master'
        ? query(
            collection(db, 'expeditions', expeditionId, 'huntLogs'),
            orderBy('createdAt', 'desc'),
            limit(60)
          )
        : query(
            collection(db, 'expeditions', expeditionId, 'huntLogs'),
            where('createdBy', '==', viewer.uid),
            limit(50)
          );

    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const logs: HuntLog[] = snap.docs
          .map((d) => {
            const data = d.data();
            const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
            return {
              id: String(data.id ?? d.id),
              zoneId: String(data.zoneId ?? ''),
              zoneName: String(data.zoneName ?? 'Zone'),
              action: (data.action as HuntAction) ?? 'portal_mapped',
              note: String(data.note ?? ''),
              scoutName: String(data.scoutName ?? 'Scout'),
              createdBy: String(data.createdBy ?? ''),
              createdAtMs: ts,
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        callbacks.onLogs(logs);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, logsPath);
        } catch (e) {
          callbacks.onError(e instanceof Error ? e : new Error(String(e)));
        }
      }
    );

    subUnsubs.push(unsubLogs);

    if (mode === 'master' && callbacks.onMembers) {
      const unsubMembers = onSnapshot(
        query(collection(db, 'expeditions', expeditionId, 'members'), limit(60)),
        (snap) => {
          const members: ExpeditionMember[] = snap.docs.map((d) => {
            const data = d.data();
            const joinedAtMs = data.joinedAt?.toMillis ? data.joinedAt.toMillis() : Date.now();
            return {
              uid: String(data.uid ?? d.id),
              displayName: String(data.displayName ?? 'Scout'),
              role: data.role === 'owner' ? 'owner' : 'scout',
              joinedAtMs,
              revealLimit:
                typeof data.revealLimit === 'number'
                  ? Math.max(0, Math.min(10, Math.round(data.revealLimit)))
                  : 0,
              lastSeenMs: typeof data.lastSeenMs === 'number' ? data.lastSeenMs : joinedAtMs,
              activeZoneName:
                typeof data.activeZoneName === 'string' ? data.activeZoneName : undefined,
              mappedCount: typeof data.mappedCount === 'number' ? data.mappedCount : undefined,
            };
          });
          callbacks.onMembers?.(members);
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, membersPath);
          } catch (e) {
            callbacks.onError(e instanceof Error ? e : new Error(String(e)));
          }
        }
      );
      subUnsubs.push(unsubMembers);
    } else if (callbacks.onMembers) {
      callbacks.onMembers([]);
    }
  };

  const unsubMeta = onSnapshot(
    doc(db, 'expeditions', expeditionId),
    (snap) => {
      if (!snap.exists()) {
        callbacks.onMeta(null);
        clearSubListeners();
        currentSubMode = null;
        return;
      }
      const d = snap.data();
      const meta: ExpeditionMeta = {
        id: String(d.id ?? snap.id),
        name: String(d.name ?? 'Expedition'),
        ownerId: String(d.ownerId ?? ''),
        serverRegion:
          d.serverRegion === 'Europe' || d.serverRegion === 'Asia' ? d.serverRegion : 'Americas',
        isJoinable: Boolean(d.isJoinable),
      };
      callbacks.onMeta(meta);
      const isMaster = meta.ownerId === viewer.uid || viewer.isAppMaster;
      attachSubListeners(isMaster ? 'master' : 'scout');
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, metaPath);
      } catch (e) {
        callbacks.onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );

  return () => {
    disposed = true;
    unsubMeta();
    clearSubListeners();
  };
}

export async function addCloudZone(
  expeditionId: string,
  uid: string,
  zone: Omit<MappedZone, 'updatedBy'>
): Promise<void> {
  const path = `expeditions/${expeditionId}/zones/${zone.id}`;
  const creatorUid = cleanStr(zone.createdBy || uid, 128, uid);
  try {
    await setDoc(doc(db, 'expeditions', expeditionId, 'zones', zone.id), {
      id: zone.id,
      name: cleanStr(zone.name, 80, 'New Zone'),
      tier: zone.tier,
      zoneKind: zone.zoneKind,
      chestStatus: zone.chestStatus,
      chestRespawnMs: Number.isFinite(zone.chestRespawnMs)
        ? Math.max(0, Math.round(zone.chestRespawnMs))
        : 0,
      powerCore: zone.powerCore ?? 'none',
      crystalCreature: Boolean(zone.crystalCreature),
      redsCount: Number.isFinite(zone.redsCount)
        ? Math.max(0, Math.min(99, Math.round(zone.redsCount)))
        : 0,
      x: Number.isFinite(zone.x) ? Math.max(-10000, Math.min(10000, Math.round(zone.x))) : 0,
      y: Number.isFinite(zone.y) ? Math.max(-10000, Math.min(10000, Math.round(zone.y))) : 0,
      notes: cleanStr(zone.notes, 280, ''),
      rotation: ((zone.rotation ?? 0) % 4 + 4) % 4,
      isHome: Boolean(zone.isHome),
      featuresJson: JSON.stringify(zone.features ?? {}).slice(0, 2400),
      createdBy: creatorUid,
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudZoneStatus(
  expeditionId: string,
  uid: string,
  zoneId: string,
  updates: {
    chestStatus: ChestStatus;
    chestRespawnMs: number;
    powerCore: PowerCoreType;
    crystalCreature: boolean;
    redsCount: number;
    notes: string;
    rotation?: number;
    isHome?: boolean;
    features?: MappedZone['features'];
    legacyCreatedByBackfill?: string;
  }
): Promise<void> {
  const path = `expeditions/${expeditionId}/zones/${zoneId}`;
  try {
    const payload: Record<string, unknown> = {
      chestStatus: updates.chestStatus,
      chestRespawnMs: Number.isFinite(updates.chestRespawnMs)
        ? Math.max(0, Math.round(updates.chestRespawnMs))
        : 0,
      powerCore: updates.powerCore,
      crystalCreature: Boolean(updates.crystalCreature),
      redsCount: Number.isFinite(updates.redsCount)
        ? Math.max(0, Math.min(99, Math.round(updates.redsCount)))
        : 0,
      notes: cleanStr(updates.notes, 280, ''),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (updates.rotation !== undefined && Number.isFinite(updates.rotation)) {
      payload.rotation = ((Math.round(updates.rotation) % 4) + 4) % 4;
    }
    if (updates.isHome !== undefined) {
      payload.isHome = Boolean(updates.isHome);
    }
    if (updates.features !== undefined) {
      payload.featuresJson = JSON.stringify(updates.features).slice(0, 2400);
    }
    if (updates.legacyCreatedByBackfill) {
      payload.createdBy = updates.legacyCreatedByBackfill;
    }
    await updateDoc(doc(db, 'expeditions', expeditionId, 'zones', zoneId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudZonePosition(
  expeditionId: string,
  uid: string,
  zoneId: string,
  x: number,
  y: number,
  legacyCreatedByBackfill?: string
): Promise<void> {
  const path = `expeditions/${expeditionId}/zones/${zoneId}`;
  try {
    const payload: Record<string, unknown> = {
      x: Math.max(-10000, Math.min(10000, Math.round(x))),
      y: Math.max(-10000, Math.min(10000, Math.round(y))),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (legacyCreatedByBackfill) {
      payload.createdBy = legacyCreatedByBackfill;
    }
    await updateDoc(doc(db, 'expeditions', expeditionId, 'zones', zoneId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudZoneAndPortals(
  expeditionId: string,
  zoneId: string,
  connectedPortalIds: string[]
): Promise<void> {
  return deleteCloudPortalsAndOrphans(expeditionId, connectedPortalIds, [zoneId]);
}

export async function deleteCloudPortalsAndOrphans(
  expeditionId: string,
  portalIds: string[],
  zoneIds: string[]
): Promise<void> {
  const uniquePortalIds = Array.from(new Set(portalIds.filter(Boolean)));
  const uniqueZoneIds = Array.from(new Set(zoneIds.filter(Boolean)));
  if (uniquePortalIds.length === 0 && uniqueZoneIds.length === 0) return;

  const path = `expeditions/${expeditionId}/batchDelete`;
  try {
    const ops: Array<() => ReturnType<typeof doc>> = [
      ...uniquePortalIds.map((pid) => () => doc(db, 'expeditions', expeditionId, 'portals', pid)),
      ...uniqueZoneIds.map((zid) => () => doc(db, 'expeditions', expeditionId, 'zones', zid)),
    ];
    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const getRef of ops.slice(i, i + CHUNK_SIZE)) {
        batch.delete(getRef());
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addCloudPortal(
  expeditionId: string,
  uid: string,
  portal: Omit<PortalConnection, 'createdBy'>
): Promise<void> {
  const path = `expeditions/${expeditionId}/portals/${portal.id}`;
  try {
    await setDoc(doc(db, 'expeditions', expeditionId, 'portals', portal.id), {
      id: portal.id,
      fromZoneId: portal.fromZoneId,
      toZoneId: portal.toZoneId,
      fromHandleId: cleanStr(portal.fromHandleId ?? 'center', 32, 'center'),
      toHandleId: cleanStr(portal.toHandleId ?? 'center', 32, 'center'),
      size: portal.size,
      charges: Number.isFinite(portal.charges) ? Math.max(0, Math.min(20, portal.charges)) : 7,
      maxCharges: Number.isFinite(portal.maxCharges)
        ? Math.max(2, Math.min(20, portal.maxCharges))
        : 7,
      expiresAtMs: Number.isFinite(portal.expiresAtMs)
        ? Math.max(0, Math.round(portal.expiresAtMs))
        : Date.now() + 3600000,
      isBidirectional: portal.isBidirectional,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudPortal(
  expeditionId: string,
  portalId: string,
  updates: {
    fromHandleId?: string;
    toHandleId?: string;
    size: PortalSize;
    charges: number;
    maxCharges: number;
    expiresAtMs: number;
    isBidirectional: boolean;
  }
): Promise<void> {
  const path = `expeditions/${expeditionId}/portals/${portalId}`;
  try {
    const payload: Record<string, unknown> = {
      size: updates.size,
      charges: Number.isFinite(updates.charges) ? Math.max(0, Math.min(20, updates.charges)) : 7,
      maxCharges: Number.isFinite(updates.maxCharges)
        ? Math.max(2, Math.min(20, updates.maxCharges))
        : 7,
      expiresAtMs: Number.isFinite(updates.expiresAtMs)
        ? Math.max(0, Math.round(updates.expiresAtMs))
        : Date.now() + 3600000,
      isBidirectional: updates.isBidirectional,
      updatedAt: serverTimestamp(),
    };
    if (updates.fromHandleId !== undefined) {
      payload.fromHandleId = cleanStr(updates.fromHandleId, 32, 'center');
    }
    if (updates.toHandleId !== undefined) {
      payload.toHandleId = cleanStr(updates.toHandleId, 32, 'center');
    }
    await updateDoc(doc(db, 'expeditions', expeditionId, 'portals', portalId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudPortal(expeditionId: string, portalId: string): Promise<void> {
  const path = `expeditions/${expeditionId}/portals/${portalId}`;
  try {
    await deleteDoc(doc(db, 'expeditions', expeditionId, 'portals', portalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function moveCloudPortal(
  expeditionId: string,
  uid: string,
  portal: PortalConnection,
  nextFromZoneId: string,
  nextToZoneId: string
): Promise<string> {
  const nextId = makeSafeId('portal');
  const path = `expeditions/${expeditionId}/portals/${nextId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'expeditions', expeditionId, 'portals', portal.id));
    batch.set(doc(db, 'expeditions', expeditionId, 'portals', nextId), {
      id: nextId,
      fromZoneId: nextFromZoneId,
      toZoneId: nextToZoneId,
      fromHandleId: cleanStr(portal.fromHandleId ?? 'center', 32, 'center'),
      toHandleId: cleanStr(portal.toHandleId ?? 'center', 32, 'center'),
      size: portal.size,
      charges: Math.max(0, Math.min(20, portal.charges)),
      maxCharges: Math.max(2, Math.min(20, portal.maxCharges)),
      expiresAtMs: Math.max(0, Math.round(portal.expiresAtMs)),
      isBidirectional: portal.isBidirectional,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return nextId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addCloudHuntLog(
  expeditionId: string,
  uid: string,
  scoutName: string,
  zoneId: string,
  zoneName: string,
  action: HuntAction,
  note: string
): Promise<void> {
  const logId = makeSafeId('log');
  const path = `expeditions/${expeditionId}/huntLogs/${logId}`;
  try {
    await setDoc(doc(db, 'expeditions', expeditionId, 'huntLogs', logId), {
      id: logId,
      zoneId,
      zoneName: cleanStr(zoneName, 80, 'Zone'),
      action,
      note: cleanStr(note, 240, ''),
      scoutName: cleanStr(scoutName, 60, 'Scout'),
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemberPresence(
  expeditionId: string,
  uid: string,
  displayName: string,
  activeZoneName: string,
  mappedCount: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'expeditions', expeditionId, 'members', uid), {
      displayName: cleanStr(displayName || 'Ava Hunter', 80, 'Ava Hunter'),
      lastSeenMs: Date.now(),
      activeZoneName: cleanStr(activeZoneName, 80, ''),
      mappedCount: Math.max(0, Math.min(500, Math.round(mappedCount))),
    });
  } catch {
    // Non-fatal background heartbeat
  }
}

export async function setScoutRevealLimit(
  expeditionId: string,
  memberUid: string,
  revealLimit: number
): Promise<void> {
  const path = `expeditions/${expeditionId}/members/${memberUid}`;
  const clamped = Math.max(0, Math.min(10, Math.round(revealLimit)));
  try {
    await updateDoc(doc(db, 'expeditions', expeditionId, 'members', memberUid), {
      revealLimit: clamped,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncSharedGrantsForRoom(
  expeditionId: string,
  zoneChanges: Array<{ zoneId: string; sharedWithUids: string[]; legacyCreatedByBackfill?: string }>,
  portalChanges: Array<{ portalId: string; sharedWithUids: string[] }>
): Promise<void> {
  if (zoneChanges.length === 0 && portalChanges.length === 0) return;
  const path = `expeditions/${expeditionId}/sharedGrants`;
  try {
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const zc of zoneChanges) {
      ops.push((b) => {
        const payload: Record<string, unknown> = {
          sharedWithUids: zc.sharedWithUids.slice(0, 20),
          updatedAt: serverTimestamp(),
        };
        if (zc.legacyCreatedByBackfill) {
          payload.createdBy = zc.legacyCreatedByBackfill;
        }
        b.update(doc(db, 'expeditions', expeditionId, 'zones', zc.zoneId), payload);
      });
    }
    for (const pc of portalChanges) {
      ops.push((b) => {
        b.update(doc(db, 'expeditions', expeditionId, 'portals', pc.portalId), {
          sharedWithUids: pc.sharedWithUids.slice(0, 20),
          updatedAt: serverTimestamp(),
        });
      });
    }

    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const fn of ops.slice(i, i + CHUNK)) {
        fn(batch);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeMasterAllRooms(
  onRooms: (rooms: MasterRoomSummary[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'expeditions';
  const q = query(collection(db, 'expeditions'), orderBy('updatedAt', 'desc'), limit(35));
  return onSnapshot(
    q,
    (snap) => {
      const rooms: MasterRoomSummary[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          name: String(data.name ?? 'Expedition'),
          ownerId: String(data.ownerId ?? ''),
          serverRegion:
            data.serverRegion === 'Europe' || data.serverRegion === 'Asia'
              ? data.serverRegion
              : 'Americas',
          isJoinable: Boolean(data.isJoinable),
          updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
        };
      });
      onRooms(rooms);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export async function fetchMasterRoomStats(
  roomIds: string[]
): Promise<Map<string, { memberCount: number; onlineCount: number; zoneCount: number }>> {
  const stats = new Map<string, { memberCount: number; onlineCount: number; zoneCount: number }>();
  const now = Date.now();
  await Promise.all(
    roomIds.slice(0, 20).map(async (rid) => {
      try {
        const [memSnap, zoneCountSnap] = await Promise.all([
          getDocs(query(collection(db, 'expeditions', rid, 'members'), limit(60))),
          getCountFromServer(collection(db, 'expeditions', rid, 'zones')),
        ]);
        let onlineCount = 0;
        for (const md of memSnap.docs) {
          const d = md.data();
          const lastSeen = typeof d.lastSeenMs === 'number' ? d.lastSeenMs : 0;
          if (lastSeen > 0 && now - lastSeen <= 180_000) {
            onlineCount += 1;
          }
        }
        stats.set(rid, {
          memberCount: memSnap.size,
          onlineCount,
          zoneCount: zoneCountSnap.data().count,
        });
      } catch {
        // Skip inaccessible room
      }
    })
  );
  return stats;
}
