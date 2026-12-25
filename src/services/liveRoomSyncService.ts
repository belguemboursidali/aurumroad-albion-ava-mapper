import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { DEFAULT_ROOM_RULES, normalizeRoomRole, type RoomMemberSummary, type RoomPublicState, type RoomRole, type RoomRules } from '../types/rooms';
import type { MappedZone, PortalConnection } from '../types/ava';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LIVE_MEMBER_ACTIVE_WINDOW_MS = 3 * 60 * 1000;

export interface CloudRoomRecord {
  code: string;
  name: string;
  ownerId: string;
  version: number;
  updatedAtMs: number;
  resetAtMs: number;
  rules: RoomRules;
  zones: MappedZone[];
  portals: PortalConnection[];
  deletedZones: Record<string, number>;
  deletedPortals: Record<string, number>;
  systemMergedZoneKeys: string[];
  zoneCount: number;
  portalCount: number;
  worldBridgeCount: number;
  systemMergedCount: number;
  homeZoneName: string;
}

function normalizeCode(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
}

function generateCloudRoomCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < 12; i += 1) {
    suffix += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length];
  }
  return `AVA-${suffix}`;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isWorldPortalRaw(portal: unknown): boolean {
  if (!portal || typeof portal !== 'object') return false;
  const obj = portal as { fromHandleId?: unknown; toHandleId?: unknown; expiresAtMs?: unknown };
  return (
    obj.fromHandleId === 'world' ||
    obj.toHandleId === 'world' ||
    Number(obj.expiresAtMs ?? -1) === 0
  );
}

function countWorldBridges(portals: PortalConnection[]): number {
  let count = 0;
  for (const p of portals) {
    if (isWorldPortalRaw(p)) count += 1;
  }
  return count;
}

function findHomeZoneName(zones: MappedZone[]): string {
  const home = zones.find((z) => z.isHome);
  return String(home?.name ?? '').trim().slice(0, 80);
}

function parseCloudRoomDoc(docId: string, raw: Record<string, unknown>): CloudRoomRecord {
  const zones = safeJsonParse<MappedZone[]>(raw.zonesJson, []);
  const portals = safeJsonParse<PortalConnection[]>(raw.portalsJson, []);
  const deletedZones = safeJsonParse<Record<string, number>>(raw.deletedZonesJson, {});
  const deletedPortals = safeJsonParse<Record<string, number>>(raw.deletedPortalsJson, {});
  const systemMergedZoneKeys = safeJsonParse<string[]>(raw.systemMergedZoneKeysJson, []);
  return {
    code: normalizeCode(String(raw.code ?? docId)),
    name: String(raw.name ?? `Team ${docId.slice(-4)}`).slice(0, 64),
    ownerId: String(raw.ownerId ?? ''),
    version: Number(raw.version ?? 1),
    updatedAtMs: Number(raw.updatedAtMs ?? Date.now()),
    resetAtMs: Number(raw.resetAtMs ?? 0),
    rules: {
      maxPlayers: Number(raw.maxPlayers ?? DEFAULT_ROOM_RULES.maxPlayers),
      maxWorldBridgeLinks: Number(raw.maxWorldBridgeLinks ?? DEFAULT_ROOM_RULES.maxWorldBridgeLinks),
      maxMergedMaps: Number(raw.maxMergedMaps ?? DEFAULT_ROOM_RULES.maxMergedMaps),
      maxMergeHops: Number(raw.maxMergeHops ?? DEFAULT_ROOM_RULES.maxMergeHops),
      allowSystemMergeHelp:
        typeof raw.allowSystemMergeHelp === 'boolean'
          ? raw.allowSystemMergeHelp
          : DEFAULT_ROOM_RULES.allowSystemMergeHelp,
      locked: Boolean(raw.locked),
    },
    zones: Array.isArray(zones) ? zones : [],
    portals: Array.isArray(portals) ? portals : [],
    deletedZones: deletedZones && typeof deletedZones === 'object' ? deletedZones : {},
    deletedPortals: deletedPortals && typeof deletedPortals === 'object' ? deletedPortals : {},
    systemMergedZoneKeys: Array.isArray(systemMergedZoneKeys) ? systemMergedZoneKeys : [],
    zoneCount: Number(raw.zoneCount ?? zones.length),
    portalCount: Number(raw.portalCount ?? portals.length),
    worldBridgeCount: Number(raw.worldBridgeCount ?? countWorldBridges(portals)),
    systemMergedCount: Number(raw.systemMergedCount ?? systemMergedZoneKeys.length),
    homeZoneName: String(raw.homeZoneName ?? findHomeZoneName(zones)).slice(0, 80),
  };
}

export function cloudRoomToPublicState(
  rec: CloudRoomRecord,
  members: RoomMemberSummary[]
): RoomPublicState {
  return {
    code: rec.code,
    name: rec.name,
    createdAtMs: rec.updatedAtMs,
    updatedAtMs: rec.updatedAtMs,
    version: rec.version,
    rules: rec.rules,
    onlineCount: members.length,
    members,
    worldBridgeCount: rec.worldBridgeCount,
    systemMergedCount: rec.systemMergedCount,
    systemMergedZoneKeys: rec.systemMergedZoneKeys,
    zones: rec.zones,
    portals: rec.portals,
    deletedZones: rec.deletedZones,
    deletedPortals: rec.deletedPortals,
    resetAtMs: rec.resetAtMs || undefined,
    ephemeral: false,
  };
}

export async function loadDefaultCloudRoomRules(): Promise<RoomRules> {
  try {
    const snap = await getDoc(doc(db, 'liveRoomSettings', 'default'));
    if (!snap.exists()) return { ...DEFAULT_ROOM_RULES };
    const d = snap.data();
    return {
      maxPlayers: Number(d.maxPlayers ?? DEFAULT_ROOM_RULES.maxPlayers),
      maxWorldBridgeLinks: Number(d.maxWorldBridgeLinks ?? DEFAULT_ROOM_RULES.maxWorldBridgeLinks),
      maxMergedMaps: Number(d.maxMergedMaps ?? DEFAULT_ROOM_RULES.maxMergedMaps),
      maxMergeHops: Number(d.maxMergeHops ?? DEFAULT_ROOM_RULES.maxMergeHops),
      allowSystemMergeHelp:
        typeof d.allowSystemMergeHelp === 'boolean'
          ? d.allowSystemMergeHelp
          : DEFAULT_ROOM_RULES.allowSystemMergeHelp,
      locked: false,
    };
  } catch {
    return { ...DEFAULT_ROOM_RULES };
  }
}

export async function saveDefaultCloudRoomRules(
  user: User,
  rules: RoomRules
): Promise<void> {
  const path = 'liveRoomSettings/default';
  try {
    await setDoc(doc(db, 'liveRoomSettings', 'default'), {
      maxPlayers: Math.max(1, Math.min(500, Math.round(rules.maxPlayers))),
      maxWorldBridgeLinks: Math.max(0, Math.min(500, Math.round(rules.maxWorldBridgeLinks))),
      maxMergedMaps: Math.max(0, Math.min(500, Math.round(rules.maxMergedMaps))),
      maxMergeHops: Math.max(1, Math.min(100, Math.round(rules.maxMergeHops))),
      allowSystemMergeHelp: Boolean(rules.allowSystemMergeHelp),
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createCloudLiveRoom(
  user: User,
  roomName: string,
  role: RoomRole
): Promise<CloudRoomRecord> {
  const rules = await loadDefaultCloudRoomRules();
  const code = generateCloudRoomCode();
  const cleanName = roomName.trim().slice(0, 64) || `Team ${code.slice(-4)}`;
  const safeRole = normalizeRoomRole(role);
  const nowMs = Date.now();
  const path = `liveRooms/${code}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'liveRooms', code), {
      code,
      name: cleanName,
      ownerId: user.uid,
      version: 1,
      updatedAtMs: nowMs,
      resetAtMs: 0,
      locked: false,
      maxPlayers: rules.maxPlayers,
      maxWorldBridgeLinks: rules.maxWorldBridgeLinks,
      maxMergedMaps: rules.maxMergedMaps,
      maxMergeHops: rules.maxMergeHops,
      allowSystemMergeHelp: rules.allowSystemMergeHelp,
      zonesJson: '[]',
      portalsJson: '[]',
      deletedZonesJson: '{}',
      deletedPortalsJson: '{}',
      systemMergedZoneKeysJson: '[]',
      zoneCount: 0,
      portalCount: 0,
      worldBridgeCount: 0,
      systemMergedCount: 0,
      homeZoneName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'liveRooms', code, 'members', user.uid), {
      uid: user.uid,
      role: safeRole,
      activeZoneName: '',
      lastSeenMs: nowMs,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      code,
      name: cleanName,
      ownerId: user.uid,
      version: 1,
      updatedAtMs: nowMs,
      resetAtMs: 0,
      rules: { ...rules, locked: false },
      zones: [],
      portals: [],
      deletedZones: {},
      deletedPortals: {},
      systemMergedZoneKeys: [],
      zoneCount: 0,
      portalCount: 0,
      worldBridgeCount: 0,
      systemMergedCount: 0,
      homeZoneName: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinCloudLiveRoom(
  user: User,
  rawCode: string,
  role: RoomRole
): Promise<CloudRoomRecord> {
  const code = normalizeCode(rawCode);
  const path = `liveRooms/${code}`;
  try {
    const roomSnap = await getDoc(doc(db, 'liveRooms', code));
    if (!roomSnap.exists()) {
      throw new Error('Room not found.');
    }
    const parsed = parseCloudRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
    const memberRef = doc(db, 'liveRooms', code, 'members', user.uid);
    const memberSnap = await getDoc(memberRef);
    const safeRole = normalizeRoomRole(role);
    const nowMs = Date.now();
    if (parsed.rules.locked && !memberSnap.exists()) {
      throw new Error(`Room "${parsed.name}" is currently locked by the server.`);
    }
    if (memberSnap.exists()) {
      await updateDoc(memberRef, {
        role: safeRole,
        lastSeenMs: nowMs,
      });
    } else {
      await setDoc(memberRef, {
        uid: user.uid,
        role: safeRole,
        activeZoneName: '',
        lastSeenMs: nowMs,
        joinedAt: serverTimestamp(),
      });
    }
    return parsed;
  } catch (error) {
    if (error instanceof Error && (error.message === 'Room not found.' || error.message.includes('locked'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCloudRoomPresence(
  user: User,
  rawCode: string,
  role: RoomRole,
  activeZoneName: string
): Promise<void> {
  const code = normalizeCode(rawCode);
  if (!code) return;
  const path = `liveRooms/${code}/members/${user.uid}`;
  try {
    await updateDoc(doc(db, 'liveRooms', code, 'members', user.uid), {
      role: normalizeRoomRole(role),
      activeZoneName: activeZoneName.trim().slice(0, 80),
      lastSeenMs: Date.now(),
    });
  } catch {
    // Non-fatal presence heartbeat failure
  }
}

export async function pushCloudRoomState(
  rawCode: string,
  nextVersion: number,
  zones: MappedZone[],
  portals: PortalConnection[],
  deletedZones: Record<string, number>,
  deletedPortals: Record<string, number>
): Promise<{ version: number; updatedAtMs: number }> {
  const code = normalizeCode(rawCode);
  const path = `liveRooms/${code}`;
  const nowMs = Date.now();
  const zonesJson = JSON.stringify(zones.slice(0, 250));
  const portalsJson = JSON.stringify(portals.slice(0, 500));
  const deletedZonesJson = JSON.stringify(deletedZones);
  const deletedPortalsJson = JSON.stringify(deletedPortals);
  if (zonesJson.length > 440_000 || portalsJson.length > 240_000) {
    throw new Error('Room map data is too large to sync.');
  }
  try {
    await updateDoc(doc(db, 'liveRooms', code), {
      zonesJson,
      portalsJson,
      deletedZonesJson,
      deletedPortalsJson,
      zoneCount: zones.length,
      portalCount: portals.length,
      worldBridgeCount: countWorldBridges(portals),
      homeZoneName: findHomeZoneName(zones),
      version: Math.max(1, Math.round(nextVersion)),
      updatedAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
    return { version: Math.max(1, Math.round(nextVersion)), updatedAtMs: nowMs };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveCloudLiveRoom(user: User, rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  if (!code) return;
  try {
    await deleteDoc(doc(db, 'liveRooms', code, 'members', user.uid));
  } catch {
    // Non-fatal cleanup
  }
}

export function subscribeCloudRoom(
  rawCode: string,
  onRoom: (room: CloudRoomRecord | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const path = `liveRooms/${code}`;
  return onSnapshot(
    doc(db, 'liveRooms', code),
    (snap) => {
      if (!snap.exists()) {
        onRoom(null);
        return;
      }
      onRoom(parseCloudRoomDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeCloudRoomMembers(
  rawCode: string,
  onMembers: (members: RoomMemberSummary[]) => void
): Unsubscribe {
  const code = normalizeCode(rawCode);
  const q = query(collection(db, 'liveRooms', code, 'members'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const cutoff = Date.now() - LIVE_MEMBER_ACTIVE_WINDOW_MS;
      const list: RoomMemberSummary[] = [];
      for (const d of snap.docs) {
        const data = d.data();
        const lastSeenMs = Number(data.lastSeenMs ?? 0);
        if (lastSeenMs < cutoff) continue;
        list.push({
          clientId: String(data.uid ?? d.id),
          callsign: normalizeRoomRole(data.role),
          activeZoneName: String(data.activeZoneName ?? '').trim() || undefined,
          joinedAtMs: lastSeenMs,
        });
      }
      onMembers(list.sort((a, b) => a.joinedAtMs - b.joinedAtMs));
    },
    () => {
      onMembers([]);
    }
  );
}

export function subscribeAllCloudRoomsAdmin(
  onRooms: (rooms: CloudRoomRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'liveRooms';
  const q = query(collection(db, 'liveRooms'), orderBy('updatedAtMs', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        parseCloudRoomDoc(d.id, d.data() as Record<string, unknown>)
      );
      onRooms(list);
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

export async function updateCloudRoomRulesAdmin(
  rawCode: string,
  rules: RoomRules
): Promise<void> {
  const code = normalizeCode(rawCode);
  const path = `liveRooms/${code}`;
  try {
    await updateDoc(doc(db, 'liveRooms', code), {
      locked: Boolean(rules.locked),
      maxPlayers: Math.max(1, Math.min(500, Math.round(rules.maxPlayers))),
      maxWorldBridgeLinks: Math.max(0, Math.min(500, Math.round(rules.maxWorldBridgeLinks))),
      maxMergedMaps: Math.max(0, Math.min(500, Math.round(rules.maxMergedMaps))),
      maxMergeHops: Math.max(1, Math.min(100, Math.round(rules.maxMergeHops))),
      allowSystemMergeHelp: Boolean(rules.allowSystemMergeHelp),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetCloudRoomAdmin(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  const path = `liveRooms/${code}`;
  const nowMs = Date.now();
  try {
    await updateDoc(doc(db, 'liveRooms', code), {
      zonesJson: '[]',
      portalsJson: '[]',
      deletedZonesJson: '{}',
      deletedPortalsJson: '{}',
      systemMergedZoneKeysJson: '[]',
      zoneCount: 0,
      portalCount: 0,
      worldBridgeCount: 0,
      systemMergedCount: 0,
      homeZoneName: '',
      resetAtMs: nowMs,
      updatedAtMs: nowMs,
      version: nowMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudRoomAdmin(rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  const path = `liveRooms/${code}`;
  try {
    await deleteDoc(doc(db, 'liveRooms', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
