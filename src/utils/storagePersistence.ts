import { createStarterExpeditionData } from '../data/avaRoadsCatalog';
import type {
  GatheringFilterResource,
  HuntFilterMode,
  HuntLog,
  MappedZone,
  PortalConnection,
  RoomViewRole,
  ServerScheduleOverride,
  StandaloneChestTimer,
} from '../types/ava';

export const LOCAL_STORAGE_KEY = 'aurumroad_local_expedition_v5';
const LOCAL_BACKUP_KEY = 'aurumroad_local_expedition_v5_backup';
const LOCAL_LAST_GOOD_BACKUP_KEY = 'aurumroad_local_last_good_v5';
const LEGACY_KEYS = [
  'aurumroad_local_expedition_v4',
  'aurumroad_local_expedition_v3',
  'aurumroad_local_expedition_v2',
  'aurumroad_local_expedition_v1',
];

const SESSION_STORAGE_KEY = 'aurumroad_session_state_v1';
const IDB_NAME = 'aurumroad_persistent_store';
const IDB_STORE = 'snapshots';
const IDB_LOCAL_KEY = 'local_expedition_v5';

export interface LocalSnapshot {
  zones: MappedZone[];
  portals: PortalConnection[];
  logs: HuntLog[];
  savedAtMs?: number;
}

export interface ViewportState {
  x: number;
  y: number;
  scale: number;
}

export interface PersistedSessionState {
  lastExpeditionId: string | null;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  skipHostiles: boolean;
  isolateActiveJump: boolean;
  activeJumpZoneId: string | null;
  playerZoneId: string | null;
  selectedZoneId: string | null;
  selectedPortalId: string | null;
  rightTab: 'targets' | 'exits' | null;
  filterMenuOpen: boolean;
  jumpListOpen: boolean;
  routeRef: { fromZoneId: string; toZoneId: string } | null;
  viewports: Record<string, ViewportState>;
  scheduleOverride: ServerScheduleOverride;
  showLocalTime: boolean;
  soundEnabled: boolean;
  standaloneChestTimers: StandaloneChestTimer[];
  autoPruneDeadBridges: boolean;
  worldJumpFilter: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 99;
  roomViewRole: RoomViewRole;
  autoOrganizeMaps: boolean;
  rotationTargetCount: number;
  rotationIncludeWaiting: boolean;
  autoMirrorSameMaps: boolean;
  mirrorScope: 'all' | 'same_maps';
}

const DEFAULT_SESSION_STATE: PersistedSessionState = {
  lastExpeditionId: null,
  huntFilter: 'gold',
  resourceFilter: 'all',
  skipHostiles: true,
  isolateActiveJump: true,
  activeJumpZoneId: null,
  playerZoneId: null,
  selectedZoneId: null,
  selectedPortalId: null,
  rightTab: null,
  filterMenuOpen: false,
  jumpListOpen: false,
  routeRef: null,
  viewports: {},
  scheduleOverride: 'auto',
  showLocalTime: false,
  soundEnabled: true,
  standaloneChestTimers: [],
  autoPruneDeadBridges: true,
  worldJumpFilter: 0,
  roomViewRole: 'master',
  autoOrganizeMaps: true,
  rotationTargetCount: 10,
  rotationIncludeWaiting: false,
  autoMirrorSameMaps: true,
  mirrorScope: 'all',
};

export function normalizeSnapshot(parsed: unknown): LocalSnapshot | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const raw = parsed as Partial<LocalSnapshot>;
  if (!Array.isArray(raw.zones) || !Array.isArray(raw.portals)) return null;

  return {
    zones: raw.zones.map((z) => ({
      ...z,
      chestStatus: z.chestStatus ?? 'none',
      chestRespawnMs: Number(z.chestRespawnMs ?? 0),
      powerCore: z.powerCore ?? 'none',
      crystalCreature: Boolean(z.crystalCreature),
      redsCount: Number(z.redsCount ?? 0),
      x: Number(z.x ?? 420),
      y: Number(z.y ?? 340),
      notes: String(z.notes ?? ''),
      rotation: Number(z.rotation ?? 0),
      isHome: Boolean(z.isHome),
      createdBy: String(z.createdBy || z.updatedBy || 'local-scout'),
      updatedBy: String(z.updatedBy ?? 'local-scout'),
      ...(typeof z.teamName === 'string' && z.teamName.trim()
        ? { teamName: z.teamName.trim().slice(0, 64) }
        : {}),
      ...(typeof z.teamRoomCode === 'string' && z.teamRoomCode.trim()
        ? { teamRoomCode: z.teamRoomCode.trim().slice(0, 24) }
        : {}),
    })),
    portals: raw.portals.map((p) => ({
      ...p,
      size: p.size === 2 || p.size === 7 || p.size === 20 ? p.size : 7,
      charges: Number(p.charges ?? p.size ?? 7),
      maxCharges: Number(p.maxCharges ?? p.size ?? 7),
      expiresAtMs:
        typeof p.expiresAtMs === 'number' && Number.isFinite(p.expiresAtMs)
          ? Math.max(0, p.expiresAtMs)
          : Date.now(),
      isBidirectional: p.isBidirectional !== false,
      createdBy: String(p.createdBy ?? 'local-scout'),
    })),
    logs: Array.isArray(raw.logs) ? raw.logs : [],
    savedAtMs: typeof raw.savedAtMs === 'number' ? raw.savedAtMs : undefined,
  };
}

export function hasSavedLocalSnapshotInStorage(): boolean {
  try {
    return (
      localStorage.getItem(LOCAL_STORAGE_KEY) !== null ||
      localStorage.getItem(LOCAL_BACKUP_KEY) !== null
    );
  } catch {
    return false;
  }
}

export function loadLocalExpedition(): LocalSnapshot {
  const keysToTry = [
    LOCAL_STORAGE_KEY,
    LOCAL_BACKUP_KEY,
    LOCAL_LAST_GOOD_BACKUP_KEY,
    ...LEGACY_KEYS,
  ];
  let fallbackCandidate: LocalSnapshot | null = null;
  for (const key of keysToTry) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const normalized = normalizeSnapshot(parsed);
      if (normalized) {
        if (normalized.zones.length > 1 || normalized.portals.length > 0) {
          return normalized;
        }
        if (!fallbackCandidate) {
          fallbackCandidate = normalized;
        }
      }
    } catch {
      // Try next fallback key
    }
  }
  return fallbackCandidate ?? createStarterExpeditionData(Date.now(), 'local-scout');
}

export function findRichestLocalBackupSync(): LocalSnapshot | null {
  const keysToTry = [LOCAL_LAST_GOOD_BACKUP_KEY, LOCAL_BACKUP_KEY, ...LEGACY_KEYS];
  let best: LocalSnapshot | null = null;
  for (const key of keysToTry) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const normalized = normalizeSnapshot(JSON.parse(raw));
      if (!normalized) continue;
      if (
        !best ||
        normalized.zones.length + normalized.portals.length >
          best.zones.length + best.portals.length
      ) {
        best = normalized;
      }
    } catch {
      // Ignore malformed keys
    }
  }
  return best && (best.zones.length > 1 || best.portals.length > 0) ? best : null;
}

function openMirrorDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbMirror(key: string, value: string): Promise<void> {
  const db = await openMirrorDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IndexedDB quota/private-mode errors
  } finally {
    db.close();
  }
}

export async function recoverLocalExpeditionFromBackup(): Promise<LocalSnapshot | null> {
  const db = await openMirrorDb();
  if (!db) return null;
  try {
    const raw = await new Promise<string | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_LOCAL_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    });
    if (!raw) return null;
    return normalizeSnapshot(JSON.parse(raw));
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export function saveLocalExpeditionSync(snapshot: LocalSnapshot): void {
  const payload: LocalSnapshot = {
    zones: snapshot.zones,
    portals: snapshot.portals,
    logs: snapshot.logs.slice(0, 120),
    savedAtMs: Date.now(),
  };

  let serialized = '';
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return;
  }

  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, serialized);
    localStorage.setItem(LOCAL_BACKUP_KEY, serialized);
    if (snapshot.zones.length > 1 || snapshot.portals.length > 0) {
      localStorage.setItem(LOCAL_LAST_GOOD_BACKUP_KEY, serialized);
    }
  } catch {
    // Quota fallback: keep all zones & portals by dropping logs
    try {
      const compact = JSON.stringify({
        zones: snapshot.zones,
        portals: snapshot.portals,
        logs: [],
        savedAtMs: Date.now(),
      });
      localStorage.setItem(LOCAL_STORAGE_KEY, compact);
      if (snapshot.zones.length > 1 || snapshot.portals.length > 0) {
        localStorage.setItem(LOCAL_LAST_GOOD_BACKUP_KEY, compact);
      }
      serialized = compact;
    } catch {
      // Ignore storage quota error
    }
  }

  void writeIdbMirror(IDB_LOCAL_KEY, serialized);
}

export function loadSessionState(): PersistedSessionState {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SESSION_STATE, viewports: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedSessionState>;

    const huntFilter: HuntFilterMode =
      parsed.huntFilter === 'gold' ||
      parsed.huntFilter === 'green' ||
      parsed.huntFilter === 'gathering' ||
      parsed.huntFilter === 'all'
        ? parsed.huntFilter
        : 'gold';

    const resourceFilter: GatheringFilterResource =
      parsed.resourceFilter === 'all' ||
      parsed.resourceFilter === 'fiber' ||
      parsed.resourceFilter === 'ore' ||
      parsed.resourceFilter === 'hide' ||
      parsed.resourceFilter === 'wood' ||
      parsed.resourceFilter === 'stone'
        ? parsed.resourceFilter
        : 'all';

    const rightTab: 'targets' | 'exits' | null =
      parsed.rightTab === 'targets' || parsed.rightTab === 'exits' ? parsed.rightTab : null;

    const cleanViewports: Record<string, ViewportState> = {};
    if (parsed.viewports && typeof parsed.viewports === 'object') {
      for (const [k, v] of Object.entries(parsed.viewports)) {
        if (
          v &&
          typeof v.x === 'number' &&
          Number.isFinite(v.x) &&
          typeof v.y === 'number' &&
          Number.isFinite(v.y) &&
          typeof v.scale === 'number' &&
          Number.isFinite(v.scale) &&
          v.scale > 0.05 &&
          v.scale < 5
        ) {
          cleanViewports[k] = { x: v.x, y: v.y, scale: v.scale };
        }
      }
    }

    const routeRef =
      parsed.routeRef &&
      typeof parsed.routeRef.fromZoneId === 'string' &&
      typeof parsed.routeRef.toZoneId === 'string'
        ? { fromZoneId: parsed.routeRef.fromZoneId, toZoneId: parsed.routeRef.toZoneId }
        : null;

    const scheduleOverride: ServerScheduleOverride =
      parsed.scheduleOverride === 'peak' ||
      parsed.scheduleOverride === 'moderate' ||
      parsed.scheduleOverride === 'offpeak' ||
      parsed.scheduleOverride === 'auto'
        ? parsed.scheduleOverride
        : 'auto';

    const standaloneChestTimers: StandaloneChestTimer[] = Array.isArray(
      parsed.standaloneChestTimers
    )
      ? parsed.standaloneChestTimers
          .filter(
            (t): t is StandaloneChestTimer =>
              Boolean(t) &&
              typeof t.id === 'string' &&
              typeof t.zoneName === 'string' &&
              (t.kind === 'green' ||
                t.kind === 'blue' ||
                t.kind === 'gold_small' ||
                t.kind === 'gold_large') &&
              typeof t.clearedAtMs === 'number' &&
              Number.isFinite(t.clearedAtMs)
          )
          .slice(0, 80)
      : [];

    return {
      lastExpeditionId:
        typeof parsed.lastExpeditionId === 'string' && parsed.lastExpeditionId
          ? parsed.lastExpeditionId
          : null,
      huntFilter,
      resourceFilter,
      skipHostiles:
        typeof parsed.skipHostiles === 'boolean' ? parsed.skipHostiles : true,
      isolateActiveJump:
        typeof parsed.isolateActiveJump === 'boolean' ? parsed.isolateActiveJump : true,
      activeJumpZoneId:
        typeof parsed.activeJumpZoneId === 'string' ? parsed.activeJumpZoneId : null,
      playerZoneId:
        typeof parsed.playerZoneId === 'string' ? parsed.playerZoneId : null,
      selectedZoneId:
        typeof parsed.selectedZoneId === 'string' ? parsed.selectedZoneId : null,
      selectedPortalId:
        typeof parsed.selectedPortalId === 'string' ? parsed.selectedPortalId : null,
      rightTab,
      filterMenuOpen: Boolean(parsed.filterMenuOpen),
      jumpListOpen: Boolean(parsed.jumpListOpen),
      routeRef,
      viewports: cleanViewports,
      scheduleOverride,
      showLocalTime: Boolean(parsed.showLocalTime),
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      standaloneChestTimers,
      autoPruneDeadBridges:
        typeof parsed.autoPruneDeadBridges === 'boolean' ? parsed.autoPruneDeadBridges : true,
      worldJumpFilter:
        parsed.worldJumpFilter === 0 ||
        parsed.worldJumpFilter === 1 ||
        parsed.worldJumpFilter === 2 ||
        parsed.worldJumpFilter === 3 ||
        parsed.worldJumpFilter === 4 ||
        parsed.worldJumpFilter === 5 ||
        parsed.worldJumpFilter === 6 ||
        parsed.worldJumpFilter === 99
          ? parsed.worldJumpFilter
          : 0,
      roomViewRole: parsed.roomViewRole === 'normal' ? 'normal' : 'master',
      autoOrganizeMaps:
        typeof parsed.autoOrganizeMaps === 'boolean' ? parsed.autoOrganizeMaps : true,
      rotationTargetCount:
        typeof parsed.rotationTargetCount === 'number' &&
        Number.isFinite(parsed.rotationTargetCount)
          ? Math.max(1, Math.min(10, Math.round(parsed.rotationTargetCount)))
          : 10,
      rotationIncludeWaiting: Boolean(parsed.rotationIncludeWaiting),
      autoMirrorSameMaps:
        typeof parsed.autoMirrorSameMaps === 'boolean' ? parsed.autoMirrorSameMaps : true,
      mirrorScope: parsed.mirrorScope === 'same_maps' ? 'same_maps' : 'all',
    };
  } catch {
    return { ...DEFAULT_SESSION_STATE, viewports: {} };
  }
}

export function saveSessionStateSync(state: PersistedSessionState): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}
