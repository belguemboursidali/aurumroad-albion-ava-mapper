import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createStarterExpeditionData, getGoldChestCounts } from './data/avaRoadsCatalog';
import {
  NON_ROADS_NODE_SIZE,
  ROADS_NODE_SIZE,
} from './data/mapShapes';
import {
  buildZoneChestSlots,
  canonicalZoneKey,
  CHEST_RESPAWN_SPECS,
  compactChestTimersForSave,
  evaluateChestTimer,
  findBestRouteForFilter,
  findNearestSafeExit,
  findShortestRoadPath,
  formatShortDuration,
  getActiveRedsCount,
  lookupAlbionMap,
  type SafeExitKind,
} from './utils/avaDecoder';
import { playWindowOpenChime } from './utils/soundChime';
import {
  computeBestAutoOrganizePositions,
  computeExpiredPortalCleanup,
  computeMergedGroupShift,
  computeNewGroupOrigin,
  computeZoneGroups,
  findSoloNonHomeZones,
  getZoneNodeSize,
  pruneSoloActiveProtectedIds,
  type ZoneGroup,
} from './utils/avaGroups';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ScoutCharacterIcon } from './components/AvaIcons';
import { ZoneNode } from './components/ZoneNode';
import { ConnectionEdgePillsLayer, ConnectionEdgeSvgLayer } from './components/ConnectionEdge';
import { CanvasToolbars } from './components/CanvasToolbars';
import { LeftCommandMenu } from './components/LeftCommandMenu';
import {
  ReportConnectionModal,
  type ConnectionSubmitPayload,
} from './components/ReportConnectionModal';
import {
  AvaNamerModal,
  GoldenFinderModal,
  RoomSyncModal,
  type OverlayModalKind,
} from './components/AlbionOverlayModals';
import { AvaAiScoutModal } from './components/AvaAiScoutModal';
import { WorldBridgeModal } from './components/WorldBridgeModal';
import { GoldRotationPanel } from './components/GoldRotationPanel';
import { OfflineIndicator } from './components/PWAInstallButton';
import { RoomClientBar, RoomClientLobby } from './components/RoomClientBar';
import { ServerRoomsPanel } from './components/ServerRoomsPanel';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { isUserAppMaster } from './services/expeditionService';
import {
  cloudRoomToPublicState,
  createCloudLiveRoom,
  deleteCloudRoomAdmin,
  joinCloudLiveRoom,
  leaveCloudLiveRoom,
  pushCloudRoomState,
  resetCloudRoomAdmin,
  saveDefaultCloudRoomRules,
  subscribeAllCloudRoomsAdmin,
  subscribeCloudRoom,
  subscribeCloudRoomMembers,
  updateCloudRoomPresence,
  updateCloudRoomRulesAdmin,
  type CloudRoomRecord,
} from './services/liveRoomSyncService';
import {
  normalizeRoomRole,
  type RoomMemberSummary,
  type RoomPublicState,
  type RoomRole,
  type RoomRules,
  type ServerLogEntry,
  type ServerLogLevel,
  type ServerLogScope,
} from './types/rooms';
import {
  computeBestGoldRotation,
  resolveRotationStartZone,
  type GoldRotationStop,
} from './utils/goldRotation';
import {
  buildMappedZoneMetaFromWorldNode,
  buildWorldFilteredTopology,
  findGroupWorldBridges,
  findUnneededWorldBridgeCleanup,
  getWorldGraphNode,
  isVirtualBridgePortalId,
  isVirtualBridgeZoneId,
  isWorldMapZoneName,
  isWorldPortal,
  WORLD_PORTAL_HANDLE,
  type GroupWorldBridgeSuggestion,
  type HubWorldBridgeSuggestion,
  type WorldJumpFilterLevel,
} from './utils/worldMapGraph';
import type {
  CatalogRoadEntry,
  ChestStatus,
  ChestTimerEntry,
  ChestTimerKind,
  DecodedAvaRoad,
  GatheringFilterResource,
  HuntFilterMode,
  HuntLog,
  MappedZone,
  PathResult,
  PortalConnection,
  PowerCoreType,
  ServerScheduleOverride,
  StandaloneChestTimer,
  ZoneFeatures,
} from './types/ava';

import {
  findRichestLocalBackupSync,
  hasSavedLocalSnapshotInStorage,
  loadLocalExpedition,
  loadSessionState,
  normalizeSnapshot,
  recoverLocalExpeditionFromBackup,
  saveLocalExpeditionSync,
  saveSessionStateSync,
  type LocalSnapshot,
  type PersistedSessionState,
} from './utils/storagePersistence';
import {
  canonicalPortalPairKey,
  mergeSameMapsFromMirrorPeers,
  type MirrorTombstones,
  type PeerMirrorSnapshot,
  type ServerMirrorState,
} from './utils/mirrorSync';
import { recordClientLog } from './utils/clientActivityLog';

const MIRROR_CLIENT_ID_KEY = 'aurumroad_mirror_client_id_v1';
const ADMIN_SESSION_STORAGE_KEY = 'aurumroad_admin_session_v1';
const ROOM_SESSION_STORAGE_KEY = 'aurumroad_room_session_v1';

interface SavedRoomSession {
  code: string;
  memberToken: string;
  clientId: string;
  callsign: RoomRole;
  transport?: 'sse' | 'cloud';
}

function loadSavedAdminToken(isDevAdminHost: boolean, forceRoomMode: boolean): string {
  if (!isDevAdminHost || forceRoomMode || typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(ADMIN_SESSION_STORAGE_KEY)?.trim() ?? '';
    return /^[a-f0-9]{32,128}$/i.test(raw) ? raw : '';
  } catch {
    return '';
  }
}

function saveAdminToken(token: string) {
  if (typeof window === 'undefined') return;
  try {
    if (token) window.localStorage.setItem(ADMIN_SESSION_STORAGE_KEY, token);
    else window.localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function clearSavedAdminToken() {
  saveAdminToken('');
}

function loadSavedRoomSession(): SavedRoomSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ROOM_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedRoomSession>;
    const code = String(parsed.code ?? '').trim().toUpperCase();
    const memberToken = String(parsed.memberToken ?? '').trim();
    const clientId = String(parsed.clientId ?? '').trim();
    if (!code || !memberToken || !clientId) return null;
    return {
      code,
      memberToken,
      clientId,
      callsign: normalizeRoomRole(parsed.callsign),
      transport: parsed.transport === 'cloud' ? 'cloud' : 'sse',
    };
  } catch {
    return null;
  }
}

function saveRoomSession(session: SavedRoomSession | null) {
  if (typeof window === 'undefined') return;
  try {
    if (session) {
      window.sessionStorage.setItem(ROOM_SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(ROOM_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function clearSavedRoomSession() {
  saveRoomSession(null);
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function getStableMirrorClientId(): string {
  if (typeof window === 'undefined') return makeSafeId('mirror');
  try {
    const simParam = new URLSearchParams(window.location.search)
      .get('simClient')
      ?.replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);
    const storageKey = simParam ? `${MIRROR_CLIENT_ID_KEY}_${simParam}` : MIRROR_CLIENT_ID_KEY;
    const existing = window.sessionStorage.getItem(storageKey);
    if (existing && existing.trim().length > 0) return existing.trim().slice(0, 64);
    const created = makeSafeId(simParam ? `sim-${simParam}` : 'mirror');
    window.sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return makeSafeId('mirror');
  }
}

function buildMirrorSnapshotSignature(
  zones: MappedZone[],
  portals: PortalConnection[]
): string {
  const zParts = [...zones]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((z) =>
      [
        z.id,
        z.name,
        z.tier,
        z.zoneKind,
        z.chestStatus,
        z.chestRespawnMs || 0,
        z.powerCore,
        z.crystalCreature ? 1 : 0,
        z.isHome ? 1 : 0,
        z.redsCount || 0,
        z.features?.redsTimer ?? 0,
        z.notes || '',
        z.features?.intelUpdatedAt ?? 0,
        JSON.stringify(z.features?.chestTimers ?? []),
        JSON.stringify(z.features?.clearedResources ?? {}),
      ].join('|')
    );
  const pParts = [...portals]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) =>
      [
        p.id,
        p.fromZoneId,
        p.toZoneId,
        p.size,
        p.charges,
        p.maxCharges,
        p.expiresAtMs || 0,
        p.createdAtMs || 0,
        p.isBidirectional ? 1 : 0,
      ].join('|')
    );
  return `${zParts.join(';')}::${pParts.join(';')}`;
}

function parseRemoteMirrorPayload(
  raw: Partial<ServerMirrorState> | undefined
): ServerMirrorState | null {
  if (!raw) return null;
  const version = Number(raw.version ?? 0);
  const updatedAtMs = Number(raw.updatedAtMs ?? 0);
  const sourceClientId = String(raw.sourceClientId ?? '');
  const normalizedTop = normalizeSnapshot({
    zones: raw.zones,
    portals: raw.portals,
    logs: [],
  });
  const normalizedPeers: PeerMirrorSnapshot[] = [];
  if (Array.isArray(raw.peers)) {
    for (const p of raw.peers) {
      if (!p || typeof p.clientId !== 'string' || !p.clientId) continue;
      const np = normalizeSnapshot({
        zones: p.zones,
        portals: p.portals,
        logs: [],
      });
      if (np) {
        normalizedPeers.push({
          clientId: p.clientId,
          updatedAtMs: Number(p.updatedAtMs ?? updatedAtMs),
          zones: np.zones,
          portals: np.portals,
        });
      }
    }
  }
  return {
    version,
    updatedAtMs,
    sourceClientId,
    zones: normalizedTop?.zones ?? [],
    portals: normalizedTop?.portals ?? [],
    peers: normalizedPeers,
    onlineClients:
      typeof raw.onlineClients === 'number' ? raw.onlineClients : undefined,
    roomClientsOnline:
      typeof raw.roomClientsOnline === 'number' ? raw.roomClientsOnline : undefined,
    roomCount:
      typeof raw.roomCount === 'number' ? raw.roomCount : undefined,
    serverBootId:
      typeof raw.serverBootId === 'string' ? raw.serverBootId : undefined,
    deletedZones:
      raw.deletedZones && typeof raw.deletedZones === 'object'
        ? raw.deletedZones
        : undefined,
    deletedPortals:
      raw.deletedPortals && typeof raw.deletedPortals === 'object'
        ? raw.deletedPortals
        : undefined,
    resetAtMs:
      typeof raw.resetAtMs === 'number' && Number.isFinite(raw.resetAtMs) && raw.resetAtMs > 0
        ? raw.resetAtMs
        : undefined,
  };
}

function getZoneWorldSize(zone: MappedZone): number {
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

function computeDirectionalPlacement(
  fromZone: MappedZone | undefined,
  existingZones: MappedZone[]
): { x: number; y: number } {
  if (!fromZone) {
    const col = existingZones.length % 3;
    const row = Math.floor(existingZones.length / 3);
    return { x: 420 + col * 500, y: 340 + row * 440 };
  }

  const angles = [0, Math.PI / 3, -Math.PI / 3, (2 * Math.PI) / 3, -(2 * Math.PI) / 3, Math.PI, Math.PI / 2, -Math.PI / 2];
  for (let ring = 0; ring < 4; ring++) {
    const radius = 500 + ring * 260;
    for (const ang of angles) {
      const candX = Math.round(fromZone.x + Math.cos(ang) * radius);
      const candY = Math.round(fromZone.y + Math.sin(ang) * radius);
      const overlaps = existingZones.some((z) => Math.hypot(z.x - candX, z.y - candY) < 420);
      if (!overlaps) {
        return { x: candX, y: candY };
      }
    }
  }

  return { x: Math.round(fromZone.x + 510), y: Math.round(fromZone.y + 180) };
}

function AlbionRoadsCanvasApp() {
  const [urlRoomMeta] = useState<{
    isDevAdminHost: boolean;
    canAttemptAdminAuth: boolean;
    forceRoomMode: boolean;
    initialCode: string;
  }>(() => {
    if (typeof window === 'undefined') {
      return {
        isDevAdminHost: false,
        canAttemptAdminAuth: false,
        forceRoomMode: true,
        initialCode: '',
      };
    }
    const sp = new URLSearchParams(window.location.search);
    const code = (sp.get('room') ?? sp.get('code') ?? '').trim().toUpperCase();
    const host = window.location.hostname.toLowerCase();
    const isPublicSharedPreview = host.startsWith('ais-pre-');
    const isDevAdminHost =
      !isPublicSharedPreview &&
      (host === 'localhost' ||
        host === '127.0.0.1' ||
        host.startsWith('ais-dev-'));
    const isInviteLink =
      window.location.pathname.toLowerCase() === '/room' || Boolean(code);
    return {
      isDevAdminHost,
      canAttemptAdminAuth: !isPublicSharedPreview && !isInviteLink,
      forceRoomMode: isPublicSharedPreview || isInviteLink,
      initialCode: code,
    };
  });
  // Server Admin Bearer token persists in localStorage ONLY on ais-dev-* so refreshing
  // stays connected. Public ais-pre-* hosts never read, store, or restore any admin token.
  const [adminToken, setAdminToken] = useState<string>(() =>
    loadSavedAdminToken(urlRoomMeta.isDevAdminHost, urlRoomMeta.forceRoomMode)
  );
  const adminTokenRef = useRef<string>(adminToken);
  adminTokenRef.current = adminToken;
  const isRoomClientMode = !adminToken || urlRoomMeta.forceRoomMode;
  const isRoomClientModeRef = useRef<boolean>(isRoomClientMode);
  isRoomClientModeRef.current = isRoomClientMode;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [initialSession] = useState<PersistedSessionState>(() => loadSessionState());
  const pendingRouteRestoreRef = useRef<{ fromZoneId: string; toZoneId: string } | null>(
    isRoomClientMode ? null : initialSession.routeRef
  );

  // Local Workspace State (Room Client starts empty so players add their own starting map)
  const [localData, setLocalData] = useState<LocalSnapshot>(() =>
    isRoomClientMode
      ? { zones: [], portals: [], logs: [], savedAtMs: Date.now() }
      : loadLocalExpedition()
  );
  const localDataRef = useRef<LocalSnapshot>(localData);
  localDataRef.current = localData;

  // Canvas Pan/Zoom State
  const initialSavedVp = isRoomClientMode ? null : initialSession.viewports.local;
  const [panZoom, setPanZoom] = useState<{ x: number; y: number; scale: number }>(
    initialSavedVp ?? {
      x: 60,
      y: 40,
      scale: 0.78,
    }
  );
  const hasFittedOnce = useRef(Boolean(initialSavedVp));

  // Hunt Filters & Jump Isolation States
  const [huntFilter, setHuntFilter] = useState<HuntFilterMode>(initialSession.huntFilter);
  const [resourceFilter, setResourceFilter] = useState<GatheringFilterResource>(
    initialSession.resourceFilter
  );
  const [clearAllMode, setClearAllMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aurumroad_fast_clear_all_mode') === '1';
    } catch {
      return false;
    }
  });
  const handleToggleClearAllMode = useCallback(() => {
    setClearAllMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('aurumroad_fast_clear_all_mode', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const [skipHostiles, setSkipHostiles] = useState<boolean>(initialSession.skipHostiles);
  const [activeJumpZoneId, setActiveJumpZoneId] = useState<string | null>(
    initialSession.activeJumpZoneId
  );
  const [isolateActiveJump, setIsolateActiveJump] = useState<boolean>(
    initialSession.isolateActiveJump
  );
  const [jumpListOpen, setJumpListOpen] = useState<boolean>(initialSession.jumpListOpen);
  const [leftMenuOpen, setLeftMenuOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [filterMenuOpen, setFilterMenuOpen] = useState<boolean>(initialSession.filterMenuOpen);
  const [rightTab, setRightTab] = useState<'targets' | 'exits' | null>(initialSession.rightTab);
  const [scheduleOverride] = useState<ServerScheduleOverride>('auto');
  const setScheduleOverride = (_mode: ServerScheduleOverride) => {
    // Fixed US Server (Americas) Auto UTC schedule — manual override disabled.
  };
  const [showLocalTime, setShowLocalTime] = useState<boolean>(initialSession.showLocalTime);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(initialSession.soundEnabled);
  const [standaloneChestTimers, setStandaloneChestTimers] = useState<StandaloneChestTimer[]>(
    initialSession.standaloneChestTimers
  );
  const [autoPruneDeadBridges, setAutoPruneDeadBridges] = useState<boolean>(
    initialSession.autoPruneDeadBridges
  );
  const [worldJumpFilter, setWorldJumpFilter] = useState<WorldJumpFilterLevel>(
    initialSession.worldJumpFilter
  );
  const [autoOrganizeMaps, setAutoOrganizeMaps] = useState<boolean>(
    initialSession.autoOrganizeMaps
  );
  const [autoMirrorSameMaps, setAutoMirrorSameMaps] = useState<boolean>(
    initialSession.autoMirrorSameMaps
  );
  const [mirrorLiveStatus, setMirrorLiveStatus] = useState<
    'connected' | 'reconnecting' | 'idle'
  >('idle');
  const [mirrorPeerCount, setMirrorPeerCount] = useState<number>(0);
  const [roomClientsOnline, setRoomClientsOnline] = useState<number>(0);
  const [activeRoomCount, setActiveRoomCount] = useState<number>(0);
  const [roomSyncTick, setRoomSyncTick] = useState<number>(0);
  const mirrorClientIdRef = useRef<string>(getStableMirrorClientId());
  const skipNextMirrorPushRef = useRef<boolean>(false);
  const mirrorBootstrappedRef = useRef<boolean>(false);
  const lastMirrorVersionRef = useRef<number>(0);
  const lastSeenMirrorResetAtMsRef = useRef<number>(0);
  const initialServerBootIdRef = useRef<string | null>(null);
  const lastOwnEditAtMsRef = useRef<number>(localData.savedAtMs ?? Date.now());
  const lastPushedMirrorSigRef = useRef<string>('');
  const latestRemoteMirrorRef = useRef<ServerMirrorState | null>(null);
  const applyingRemoteMirrorRef = useRef<boolean>(false);
  const suppressedMirrorDeleteCanonsRef = useRef<Map<string, number>>(new Map());
  const mirrorTombstonesRef = useRef<MirrorTombstones>({ zones: {}, portals: {} });
  const pendingClearedTombstonesRef = useRef<{ zones: Set<string>; portals: Set<string> }>({
    zones: new Set(),
    portals: new Set(),
  });
  const hadUniqueLocalMapsOnStartRef = useRef<boolean>(
    !isRoomClientMode && (localData.zones.length > 1 || localData.portals.length > 0)
  );
  // Multi-Room Server Admin & Team Room Client State
  const [serverRoomsOpen, setServerRoomsOpen] = useState(false);
  const [roomState, setRoomState] = useState<RoomPublicState | null>(null);
  const [roomLiveStatus, setRoomLiveStatus] = useState<'connected' | 'reconnecting' | 'idle'>(
    'idle'
  );
  const [roomAuthError, setRoomAuthError] = useState<string | null>(null);
  const [roomLockUntilMs, setRoomLockUntilMs] = useState<number>(0);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomUndoCount, setRoomUndoCount] = useState(0);
  const roomUndoStackRef = useRef<Array<{ zones: MappedZone[]; portals: PortalConnection[] }>>([]);
  const lastConfirmedRoomSnapRef = useRef<{ zones: MappedZone[]; portals: PortalConnection[] } | null>(null);
  const suppressUndoPushRef = useRef(false);
  const [roomCallsign, setRoomCallsign] = useState<RoomRole>(() => {
    try {
      return normalizeRoomRole(window.localStorage.getItem('aurumroad_room_callsign_v1'));
    } catch {
      return 'DPS';
    }
  });
  const roomCallsignRef = useRef<RoomRole>(roomCallsign);
  roomCallsignRef.current = roomCallsign;
  const handleChangeRoomRole = useCallback((nextRole: RoomRole) => {
    const safeRole = normalizeRoomRole(nextRole);
    const prevRole = roomCallsignRef.current;
    roomCallsignRef.current = safeRole;
    setRoomCallsign(safeRole);
    try {
      window.localStorage.setItem('aurumroad_room_callsign_v1', safeRole);
    } catch {
      // Ignore storage errors
    }
    const saved = loadSavedRoomSession();
    if (saved) {
      saveRoomSession({ ...saved, callsign: safeRole });
    }
    if (prevRole !== safeRole) {
      recordClientLog('info', 'session', `Switched role from ${prevRole} to ${safeRole}.`);
    }
  }, []);
  const skipNextRoomPushRef = useRef<boolean>(false);
  const lastPushedRoomSigRef = useRef<string>('');
  const lastSeenRoomVersionRef = useRef<number>(0);
  const lastSeenRoomResetAtMsRef = useRef<number>(0);
  // Incremented on Clean All, remote reset, create, join, and leave to ignore stale in-flight pushes
  const roomSessionEpochRef = useRef<number>(0);
  // Per-room session token cached in memory and persisted per-tab in sessionStorage
  const roomMemberTokenRef = useRef<string>('');
  const activeRoomTransportRef = useRef<'sse' | 'cloud'>('sse');
  const cloudRoomMembersRef = useRef<RoomMemberSummary[]>([]);
  const latestCloudRoomRef = useRef<CloudRoomRecord | null>(null);
  const lastAutoMergedCloudVersionRef = useRef<Map<string, number>>(new Map());
  const seenCloudRoomCodesRef = useRef<Set<string>>(new Set());
  const cloudLogSeqRef = useRef<number>(1);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(() => auth.currentUser);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [cloudAuthBusy, setCloudAuthBusy] = useState<boolean>(false);
  const [cloudRooms, setCloudRooms] = useState<CloudRoomRecord[]>([]);
  const [cloudLogs, setCloudLogs] = useState<ServerLogEntry[]>([]);
  const isCloudMaster = isUserAppMaster(firebaseUser);
  const totalActiveRoomCount = activeRoomCount + cloudRooms.length;

  const recordCloudAdminLog = useCallback(
    (level: ServerLogLevel, scope: ServerLogScope, message: string) => {
      const entry: ServerLogEntry = {
        id: cloudLogSeqRef.current++,
        tsMs: Date.now(),
        level,
        scope,
        message: message.slice(0, 320),
      };
      setCloudLogs((prev) => {
        const next = [...prev, entry];
        return next.length > 120 ? next.slice(next.length - 120) : next;
      });
    },
    []
  );

  const handleClearCloudLogs = useCallback(() => {
    setCloudLogs([]);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const handleSignInCloud = useCallback(async () => {
    setCloudAuthBusy(true);
    setRoomAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user?.email) {
        recordClientLog('info', 'session', `Signed in for cross-server sync (${cred.user.email}).`);
        setStatusNotice('Live cloud sync connected.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in cancelled.';
      if (!msg.includes('popup-closed-by-user')) {
        setRoomAuthError('Could not complete Google sign-in. Please try again.');
        recordClientLog('warn', 'session', 'Google sign-in failed or was blocked.');
      }
    } finally {
      setCloudAuthBusy(false);
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    setCloudAuthBusy(true);
    try {
      await signOut(auth);
      recordClientLog('info', 'session', 'Signed out of cloud sync.');
    } catch {
      // Ignore sign-out errors
    } finally {
      setCloudAuthBusy(false);
    }
  }, []);

  const handleConnectCloudSync = useCallback(async () => {
    setCloudAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const email = cred.user?.email ?? 'account';
      if (isUserAppMaster(cred.user)) {
        recordCloudAdminLog('info', 'auth', `Cross-server cloud sync connected (${email}).`);
        setStatusNotice('Cross-server cloud sync active.');
      } else {
        recordCloudAdminLog(
          'warn',
          'auth',
          `Signed in as ${email}, which is not the server owner account.`
        );
        setStatusNotice(`Signed in as ${email}. Use the owner Google account to view all rooms.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        recordCloudAdminLog('warn', 'auth', 'Google sign-in popup failed or was blocked.');
        setStatusNotice('Could not complete Google sign-in.');
      }
    } finally {
      setCloudAuthBusy(false);
    }
  }, [recordCloudAdminLog]);

  const handleSaveCloudDefaults = useCallback(
    async (rules: RoomRules) => {
      if (!firebaseUser || !isUserAppMaster(firebaseUser)) return;
      try {
        await saveDefaultCloudRoomRules(firebaseUser, rules);
        recordCloudAdminLog(
          'info',
          'room',
          `Saved default cloud room rules (max ${rules.maxPlayers} players, ${rules.maxWorldBridgeLinks} bridges).`
        );
      } catch {
        recordCloudAdminLog('error', 'room', 'Failed to save default cloud room rules.');
      }
    },
    [firebaseUser, recordCloudAdminLog]
  );

  const handleSaveCloudRoomRules = useCallback(
    async (code: string, rules: RoomRules) => {
      try {
        await updateCloudRoomRulesAdmin(code, rules);
        recordCloudAdminLog(
          'info',
          'room',
          `Updated cloud rules for ${code} (${rules.locked ? 'locked' : 'unlocked'}, max ${rules.maxPlayers}).`
        );
      } catch {
        recordCloudAdminLog('error', 'room', `Failed to update cloud rules for ${code}.`);
      }
    },
    [recordCloudAdminLog]
  );

  const handleResetCloudRoom = useCallback(
    async (code: string) => {
      try {
        await resetCloudRoomAdmin(code);
        lastAutoMergedCloudVersionRef.current.delete(code);
        recordCloudAdminLog('warn', 'room', `Reset cloud room ${code} to empty.`);
      } catch {
        recordCloudAdminLog('error', 'room', `Failed to reset cloud room ${code}.`);
      }
    },
    [recordCloudAdminLog]
  );

  const handleDeleteCloudRoom = useCallback(
    async (code: string) => {
      try {
        await deleteCloudRoomAdmin(code);
        lastAutoMergedCloudVersionRef.current.delete(code);
        seenCloudRoomCodesRef.current.delete(code);
        recordCloudAdminLog('warn', 'room', `Deleted cloud room ${code}.`);
      } catch {
        recordCloudAdminLog('error', 'room', `Failed to delete cloud room ${code}.`);
      }
    },
    [recordCloudAdminLog]
  );
  const [goldRotationOpen, setGoldRotationOpen] = useState(false);
  const [rotationTargetCount, setRotationTargetCount] = useState<number>(
    initialSession.rotationTargetCount
  );
  const [rotationIncludeWaiting, setRotationIncludeWaiting] = useState<boolean>(
    initialSession.rotationIncludeWaiting
  );
  const [excludedRotationZoneIds, setExcludedRotationZoneIds] = useState<Set<string>>(
    () => new Set()
  );
  const [activeRotationLegStep, setActiveRotationLegStep] = useState<number | null>(null);
  const pendingFilterFitRef = useRef(false);
  const reconcilingAutoLayoutRef = useRef(false);
  const lastHandledAutoTopoRef = useRef<string | null>(null);
  const attemptedAutoSigRef = useRef<string>('');
  const [finderInitialTab, setFinderInitialTab] = useState<'finder' | 'timers'>('finder');
  const chimedKeysRef = useRef<Set<string>>(new Set());
  const expiringPortalIdsRef = useRef<Set<string>>(new Set());
  const inFlightZoneIdsRef = useRef<Map<string, number>>(new Map());
  const soloActiveProtectedIdsRef = useRef<Set<string>>(new Set());
  const deletingSoloZoneIdsRef = useRef<Set<string>>(new Set());
  const pingToastTimerRef = useRef<number | null>(null);
  const [pendingPanZoneId, setPendingPanZoneId] = useState<{
    zoneId: string;
    fitGroup: boolean;
  } | null>(null);
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<ZoneGroup | null>(null);
  const [resetAllConfirmOpen, setResetAllConfirmOpen] = useState(false);
  const [resetAllIncludeRooms, setResetAllIncludeRooms] = useState(true);
  const [resetAllBusy, setResetAllBusy] = useState(false);
  const [lastDeletedSnapshot, setLastDeletedSnapshot] = useState<{
    label: string;
    zones: MappedZone[];
    portals: PortalConnection[];
  } | null>(null);
  const [lastOrganizedSnapshot, setLastOrganizedSnapshot] = useState<{
    coords: Array<{ id: string; x: number; y: number }>;
  } | null>(null);

  // Interaction States
  const [playerZoneId, setPlayerZoneId] = useState<string | null>(
    initialSession.playerZoneId
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(
    initialSession.selectedZoneId
  );
  const [selectedPortalId, setSelectedPortalId] = useState<string | null>(
    initialSession.selectedPortalId
  );
  const [plotRouteMode, setPlotRouteMode] = useState(false);
  const [plotFromZoneId, setPlotFromZoneId] = useState<string | null>(null);
  const [relinkPortalState, setRelinkPortalState] = useState<{
    portalId: string;
    end: 'from' | 'to';
  } | null>(null);
  const [relinkOrphanCleanup, setRelinkOrphanCleanup] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [activeRoute, setActiveRoute] = useState<PathResult | null>(null);
  const [pingedZoneId, setPingedZoneId] = useState<string | null>(null);
  const [pingToast, setPingToast] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Dragging Nodes
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const panStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const nodeDragRef = useRef<{
    zoneId: string;
    startClientX: number;
    startClientY: number;
    startZoneX: number;
    startZoneY: number;
    latestX: number;
    latestY: number;
    moved: boolean;
  } | null>(null);

  // Overlay Modals
  const [activeOverlay, setActiveOverlay] = useState<OverlayModalKind>('none');
  const [worldBridgeOpen, setWorldBridgeOpen] = useState(false);
  const [connectModal, setConnectModal] = useState<{
    open: boolean;
    mode?: 'link' | 'new_jump';
    fromZoneId?: string;
    targetPos?: { x: number; y: number } | null;
  }>({ open: false });

  // Live 1s Clock
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keyboard Escape handler for canvas modes & modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingDeleteGroup) {
        setPendingDeleteGroup(null);
        return;
      }
      if (worldBridgeOpen) {
        setWorldBridgeOpen(false);
        return;
      }
      if (connectModal.open) {
        setConnectModal({ open: false });
        return;
      }
      if (activeOverlay !== 'none') {
        setActiveOverlay('none');
        return;
      }
      if (selectedPortalId) {
        setSelectedPortalId(null);
        return;
      }
      if (relinkPortalState) {
        setRelinkPortalState(null);
        return;
      }
      if (goldRotationOpen) {
        setGoldRotationOpen(false);
        return;
      }
      if (plotRouteMode) {
        setPlotRouteMode(false);
        setPlotFromZoneId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteGroup, worldBridgeOpen, connectModal.open, activeOverlay, selectedPortalId, goldRotationOpen, plotRouteMode, relinkPortalState]);

  const idbRecoveryPendingRef = useRef(
    !isRoomClientMode &&
      (!hasSavedLocalSnapshotInStorage() ||
        (localData.zones.length <= 1 && localData.portals.length === 0))
  );

  // IndexedDB recovery if localStorage was cleared or replaced with starter data externally
  useEffect(() => {
    if (isRoomClientMode || !idbRecoveryPendingRef.current) return;
    let cancelled = false;
    void recoverLocalExpeditionFromBackup().then((backup) => {
      idbRecoveryPendingRef.current = false;
      if (cancelled || !backup) return;
      if (backup.zones.length > 1 || backup.portals.length > 0) {
        localDataRef.current = backup;
        setLocalData(backup);
        saveLocalExpeditionSync(backup);
        setStatusNotice(
          `♻️ Recovered ${backup.zones.length} saved local map${backup.zones.length === 1 ? '' : 's'} from backup.`
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isRoomClientMode]);

  // LocalStorage + IndexedDB persistence (Admin Server Client only)
  useEffect(() => {
    localDataRef.current = localData;
    if (isRoomClientMode || idbRecoveryPendingRef.current) return;
    saveLocalExpeditionSync(localData);
  }, [localData, isRoomClientMode]);

  const rawZones = localData.zones;
  const portals = localData.portals;
  const logs = localData.logs;

  const mirrorOwnSnapshot = useMemo<LocalSnapshot>(
    () => ({
      ...localData,
      savedAtMs: lastOwnEditAtMsRef.current,
    }),
    [localData]
  );

  const mirrorOwnSig = useMemo(
    () => buildMirrorSnapshotSignature(mirrorOwnSnapshot.zones, mirrorOwnSnapshot.portals),
    [mirrorOwnSnapshot.zones, mirrorOwnSnapshot.portals]
  );

  const mirrorOwnSnapshotRef = useRef<LocalSnapshot>(mirrorOwnSnapshot);
  mirrorOwnSnapshotRef.current = mirrorOwnSnapshot;

  const recordMirrorDeletions = useCallback(
    (
      deletedZones: MappedZone[],
      deletedPortals: PortalConnection[],
      lookupZones: MappedZone[],
      stampMs = Date.now()
    ) => {
      const canonByZoneId = new Map<string, string>();
      for (const z of [...lookupZones, ...deletedZones]) {
        const c = canonicalZoneKey(z.name);
        if (c) canonByZoneId.set(z.id, c);
      }
      for (const dz of deletedZones) {
        const c = canonicalZoneKey(dz.name);
        if (!c) continue;
        suppressedMirrorDeleteCanonsRef.current.set(c, stampMs + 12_000);
        mirrorTombstonesRef.current.zones[c] = Math.max(
          mirrorTombstonesRef.current.zones[c] ?? 0,
          stampMs
        );
        pendingClearedTombstonesRef.current.zones.delete(c);
      }
      for (const dp of deletedPortals) {
        const fc = canonByZoneId.get(dp.fromZoneId);
        const tc = canonByZoneId.get(dp.toZoneId);
        if (!fc || !tc) continue;
        const pk = canonicalPortalPairKey(fc, tc);
        if (!pk) continue;
        mirrorTombstonesRef.current.portals[pk] = Math.max(
          mirrorTombstonesRef.current.portals[pk] ?? 0,
          stampMs
        );
        pendingClearedTombstonesRef.current.portals.delete(pk);
      }
      lastOwnEditAtMsRef.current = Math.max(lastOwnEditAtMsRef.current, stampMs);
    },
    []
  );

  const clearMirrorTombstonesFor = useCallback(
    (
      addedZones: MappedZone[],
      addedPortals: PortalConnection[],
      lookupZones: MappedZone[]
    ) => {
      const canonByZoneId = new Map<string, string>();
      for (const z of [...lookupZones, ...addedZones]) {
        const c = canonicalZoneKey(z.name);
        if (c) canonByZoneId.set(z.id, c);
      }
      for (const az of addedZones) {
        const c = canonicalZoneKey(az.name);
        if (!c) continue;
        suppressedMirrorDeleteCanonsRef.current.delete(c);
        delete mirrorTombstonesRef.current.zones[c];
        pendingClearedTombstonesRef.current.zones.add(c);
      }
      for (const ap of addedPortals) {
        const fc = canonByZoneId.get(ap.fromZoneId);
        const tc = canonByZoneId.get(ap.toZoneId);
        if (!fc || !tc) continue;
        const pk = canonicalPortalPairKey(fc, tc);
        if (!pk) continue;
        delete mirrorTombstonesRef.current.portals[pk];
        pendingClearedTombstonesRef.current.portals.add(pk);
      }
    },
    []
  );

  const applyRemoteMirrorSnapshot = useCallback(
    async (remote: ServerMirrorState, viaSse: boolean) => {
      if (applyingRemoteMirrorRef.current) return;

      const now = Date.now();
      const incomingResetAtMs = remote.resetAtMs ?? 0;
      if (incomingResetAtMs > 0 && incomingResetAtMs > lastSeenMirrorResetAtMsRef.current) {
        const isLiveRemoteReset =
          remote.sourceClientId !== mirrorClientIdRef.current &&
          (viaSse || incomingResetAtMs > (mirrorOwnSnapshotRef.current.savedAtMs ?? 0));
        lastSeenMirrorResetAtMsRef.current = incomingResetAtMs;
        if (isLiveRemoteReset) {
          const isSnapshotRestore = remote.sourceClientId === 'server-restore';
          const restoredTombstones: MirrorTombstones = isSnapshotRestore
            ? {
                zones: { ...(remote.deletedZones ?? {}) },
                portals: { ...(remote.deletedPortals ?? {}) },
              }
            : { zones: {}, portals: {} };
          let resetSnap: LocalSnapshot = {
            zones: remote.zones,
            portals: remote.portals,
            logs: [],
            savedAtMs: incomingResetAtMs,
          };
          if (isSnapshotRestore) {
            const restoredMerged = mergeSameMapsFromMirrorPeers(
              { zones: [], portals: [], logs: [], savedAtMs: 0 },
              remote,
              '',
              now,
              {
                actorUid: 'local-scout',
                scope: 'all',
                tombstones: restoredTombstones,
              }
            );
            if (restoredMerged.merged.zones.length > 0 || restoredMerged.merged.portals.length > 0) {
              resetSnap = {
                ...restoredMerged.merged,
                savedAtMs: incomingResetAtMs,
              };
            }
          }
          mirrorTombstonesRef.current = restoredTombstones;
          pendingClearedTombstonesRef.current.zones.clear();
          pendingClearedTombstonesRef.current.portals.clear();
          suppressedMirrorDeleteCanonsRef.current.clear();
          pendingRouteRestoreRef.current = null;
          latestRemoteMirrorRef.current = remote;
          skipNextMirrorPushRef.current = true;
          lastOwnEditAtMsRef.current = incomingResetAtMs;
          lastPushedMirrorSigRef.current = buildMirrorSnapshotSignature(
            resetSnap.zones,
            resetSnap.portals
          );
          localDataRef.current = resetSnap;
          mirrorOwnSnapshotRef.current = resetSnap;
          setLocalData(resetSnap);
          saveLocalExpeditionSync(resetSnap);
          setActiveRoute(null);
          setActiveJumpZoneId(null);
          setLastDeletedSnapshot(null);
          hasFittedOnce.current = false;
          setStatusNotice(
            isSnapshotRestore
              ? `♻️ Restored server snapshot (${resetSnap.zones.length} map${resetSnap.zones.length === 1 ? '' : 's'}, ${resetSnap.portals.length} link${resetSnap.portals.length === 1 ? '' : 's'}).`
              : '🔄 Server reset — synced all clients to starter Brecilien.'
          );
          return;
        }
      }

      const suppressed = new Set<string>();
      for (const [k, exp] of suppressedMirrorDeleteCanonsRef.current.entries()) {
        if (exp > now) {
          suppressed.add(k);
        } else {
          suppressedMirrorDeleteCanonsRef.current.delete(k);
        }
      }

      // Absorb newer server tombstones locally so they persist across pushes
      if (remote.deletedZones) {
        for (const [k, ts] of Object.entries(remote.deletedZones)) {
          if (
            !pendingClearedTombstonesRef.current.zones.has(k) &&
            typeof ts === 'number' &&
            ts > (mirrorTombstonesRef.current.zones[k] ?? 0)
          ) {
            mirrorTombstonesRef.current.zones[k] = ts;
          }
        }
      }
      if (remote.deletedPortals) {
        for (const [k, ts] of Object.entries(remote.deletedPortals)) {
          if (
            !pendingClearedTombstonesRef.current.portals.has(k) &&
            typeof ts === 'number' &&
            ts > (mirrorTombstonesRef.current.portals[k] ?? 0)
          ) {
            mirrorTombstonesRef.current.portals[k] = ts;
          }
        }
      }

      const currentSnap: LocalSnapshot = {
        ...mirrorOwnSnapshotRef.current,
        savedAtMs: lastOwnEditAtMsRef.current,
      };
      const result = mergeSameMapsFromMirrorPeers(
        currentSnap,
        remote,
        mirrorClientIdRef.current,
        now,
        {
          actorUid: 'local-scout',
          suppressedCanons: suppressed,
          scope: 'all',
          tombstones: mirrorTombstonesRef.current,
          protectedZoneIds: soloActiveProtectedIdsRef.current,
        }
      );

      if (!result.changed) return { skippedByTombstone: result.skippedByTombstone ?? 0, addedZones: 0, addedPortals: 0 };

      // Mark that state changed from a remote pull rather than a fresh local edit
      skipNextMirrorPushRef.current = viaSse;
      if (viaSse) {
        lastPushedMirrorSigRef.current = buildMirrorSnapshotSignature(
          result.merged.zones,
          result.merged.portals
        );
      }
      lastOwnEditAtMsRef.current = Math.max(
        lastOwnEditAtMsRef.current,
        remote.updatedAtMs || now
      );
      if (result.newZonesList.length > 0) {
        for (const nz of result.newZonesList) {
          inFlightZoneIdsRef.current.set(nz.id, now + 60_000);
        }
      }

      const noticeParts: string[] = [];
      if (result.addedZones > 0) {
        noticeParts.push(`${result.addedZones} map${result.addedZones === 1 ? '' : 's'}`);
      }
      if (result.addedPortals > 0) {
        noticeParts.push(`${result.addedPortals} link${result.addedPortals === 1 ? '' : 's'}`);
      }
      let mergePrefix: string;
      if (noticeParts.length > 0) {
        mergePrefix = `🔗 Server Client synced +${noticeParts.join(' & ')}`;
      } else if (result.removedZones > 0 || result.removedPortals > 0) {
        const remParts: string[] = [];
        if (result.removedZones > 0) {
          remParts.push(`${result.removedZones} map${result.removedZones === 1 ? '' : 's'}`);
        }
        if (result.removedPortals > 0) {
          remParts.push(`${result.removedPortals} link${result.removedPortals === 1 ? '' : 's'}`);
        }
        mergePrefix = `🗑️ Synced removed ${remParts.join(' & ')}`;
      } else {
        mergePrefix = `🔄 Live-updated ${result.updatedZones} map${
          result.updatedZones === 1 ? '' : 's'
        }`;
      }

      localDataRef.current = result.merged;
      mirrorOwnSnapshotRef.current = result.merged;
      setLocalData(result.merged);
      saveLocalExpeditionSync(result.merged);
      setStatusNotice(`${mergePrefix} from server.`);
      return {
        skippedByTombstone: result.skippedByTombstone ?? 0,
        addedZones: result.addedZones,
        addedPortals: result.addedPortals,
      };
    },
    []
  );

  const pushOwnMirrorToServer = useCallback(
    async (snap: LocalSnapshot, force = false) => {
      const sig = buildMirrorSnapshotSignature(snap.zones, snap.portals);
      const hasPendingDeletesOrClears =
        pendingClearedTombstonesRef.current.zones.size > 0 ||
        pendingClearedTombstonesRef.current.portals.size > 0;
      const hasTombstones =
        Object.keys(mirrorTombstonesRef.current.zones).length > 0 ||
        Object.keys(mirrorTombstonesRef.current.portals).length > 0;
      if (!force && !hasPendingDeletesOrClears && sig === lastPushedMirrorSigRef.current) {
        return;
      }
      if (
        !force &&
        snap.zones.length === 0 &&
        snap.portals.length === 0 &&
        !hasTombstones &&
        !hasPendingDeletesOrClears
      ) {
        return;
      }
      try {
        const clearedZones = Array.from(pendingClearedTombstonesRef.current.zones);
        const clearedPortals = Array.from(pendingClearedTombstonesRef.current.portals);
        const tok = adminTokenRef.current;
        if (!tok) return;
        const res = await fetch('/api/mirror/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({
            sourceClientId: mirrorClientIdRef.current,
            zones: snap.zones,
            portals: snap.portals,
            updatedAtMs: lastOwnEditAtMsRef.current || Date.now(),
            deletedZones: mirrorTombstonesRef.current.zones,
            deletedPortals: mirrorTombstonesRef.current.portals,
            clearedZones,
            clearedPortals,
          }),
        });
        if (res.status === 401 || res.status === 403) {
          clearSavedAdminToken();
          adminTokenRef.current = '';
          setAdminToken('');
          setStatusNotice('Admin session expired — enter your password again.');
          return;
        }
        if (res.ok) {
          lastPushedMirrorSigRef.current = sig;
          pendingClearedTombstonesRef.current.zones.clear();
          pendingClearedTombstonesRef.current.portals.clear();
          const payload = (await res.json()) as { onlineClients?: number };
          if (typeof payload.onlineClients === 'number') {
            setMirrorPeerCount(payload.onlineClients);
          }
        }
      } catch {
        // Ignore transient offline/network errors
      }
    },
    []
  );

  // Re-check cached server mirror on local zone/portal changes + push updates to AI Studio server
  useEffect(() => {
    if (isRoomClientMode || idbRecoveryPendingRef.current) return;

    const cachedRemote = latestRemoteMirrorRef.current;
    if (cachedRemote && !applyingRemoteMirrorRef.current) {
      void applyRemoteMirrorSnapshot(cachedRemote, false);
    }

    if (skipNextMirrorPushRef.current) {
      skipNextMirrorPushRef.current = false;
      const shouldSkipEcho =
        !hadUniqueLocalMapsOnStartRef.current || lastPushedMirrorSigRef.current !== '';
      if (shouldSkipEcho) {
        lastPushedMirrorSigRef.current = mirrorOwnSig;
        return;
      }
      hadUniqueLocalMapsOnStartRef.current = false;
    } else if (!applyingRemoteMirrorRef.current) {
      lastOwnEditAtMsRef.current = Date.now();
    }

    const hasTombstones =
      Object.keys(mirrorTombstonesRef.current.zones).length > 0 ||
      Object.keys(mirrorTombstonesRef.current.portals).length > 0;
    if (
      !mirrorBootstrappedRef.current &&
      !hasTombstones &&
      mirrorOwnSnapshot.zones.length <= 1 &&
      mirrorOwnSnapshot.portals.length === 0
    ) {
      return;
    }

    if (mirrorOwnSig === lastPushedMirrorSigRef.current && !hasTombstones) {
      return;
    }

    const pushTimer = window.setTimeout(() => {
      void pushOwnMirrorToServer(mirrorOwnSnapshotRef.current);
    }, 260);

    return () => window.clearTimeout(pushTimer);
  }, [
    isRoomClientMode,
    mirrorOwnSig,
    mirrorOwnSnapshot,
    autoMirrorSameMaps,
    applyRemoteMirrorSnapshot,
    pushOwnMirrorToServer,
  ]);

  // Live SSE subscriber: automatically connect to all team rooms & merge updates into Admin canvas
  useEffect(() => {
    if (isRoomClientMode || !adminToken || typeof EventSource === 'undefined') {
      setMirrorLiveStatus('idle');
      return;
    }

    setMirrorLiveStatus('reconnecting');
    const es = new EventSource(
      `/api/mirror/events?clientId=${encodeURIComponent(
        mirrorClientIdRef.current
      )}&token=${encodeURIComponent(adminToken)}`
    );
    let closedByLifecycle = false;

    const maybeReloadForUpdatedServer = (incomingBootId?: string): boolean => {
      if (!incomingBootId) return false;
      if (!initialServerBootIdRef.current) {
        initialServerBootIdRef.current = incomingBootId;
        return false;
      }
      if (incomingBootId === initialServerBootIdRef.current) return false;
      initialServerBootIdRef.current = incomingBootId;
      // Reset version gate so post-restart updates from any room auto-merge immediately
      lastMirrorVersionRef.current = 0;
      setRoomSyncTick((t) => t + 1);
      setStatusNotice('🔄 Server restarted — auto-reconnected & live sync active.');
      return false;
    };

    const handlePageExit = () => {
      if (closedByLifecycle) return;
      closedByLifecycle = true;
      es.close();
    };

    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);

    es.onopen = () => {
      setMirrorLiveStatus('connected');
      setRoomSyncTick((t) => t + 1);
    };

    es.onerror = () => {
      setMirrorLiveStatus('reconnecting');
    };

    const handleMirrorOnline = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as {
          onlineClients?: number;
          roomClientsOnline?: number;
          roomCount?: number;
          serverBootId?: string;
        };
        if (maybeReloadForUpdatedServer(parsed.serverBootId)) return;
        if (typeof parsed.onlineClients === 'number') {
          setMirrorPeerCount(parsed.onlineClients);
        }
        let roomsChanged = false;
        if (typeof parsed.roomClientsOnline === 'number') {
          setRoomClientsOnline((prev) => {
            if (prev !== parsed.roomClientsOnline) roomsChanged = true;
            return parsed.roomClientsOnline!;
          });
        }
        if (typeof parsed.roomCount === 'number') {
          setActiveRoomCount((prev) => {
            if (prev !== parsed.roomCount) roomsChanged = true;
            return parsed.roomCount!;
          });
        }
        if (roomsChanged) {
          setRoomSyncTick((t) => t + 1);
        }
      } catch {
        // Ignore malformed SSE presence payload
      }
    };

    const handleMirrorMessage = (ev: MessageEvent) => {
      const wasBootstrapped = mirrorBootstrappedRef.current;
      mirrorBootstrappedRef.current = true;
      try {
        const parsed = JSON.parse(String(ev.data)) as Partial<ServerMirrorState>;
        const remoteState = parseRemoteMirrorPayload(parsed);
        if (!remoteState) return;
        if (maybeReloadForUpdatedServer(remoteState.serverBootId)) return;
        if (typeof remoteState.onlineClients === 'number') {
          setMirrorPeerCount(remoteState.onlineClients);
        }
        let mirrorRoomsChanged = false;
        if (typeof remoteState.roomClientsOnline === 'number') {
          setRoomClientsOnline((prev) => {
            if (prev !== remoteState.roomClientsOnline) mirrorRoomsChanged = true;
            return remoteState.roomClientsOnline!;
          });
        }
        if (typeof remoteState.roomCount === 'number') {
          setActiveRoomCount((prev) => {
            if (prev !== remoteState.roomCount) mirrorRoomsChanged = true;
            return remoteState.roomCount!;
          });
        }
        if (mirrorRoomsChanged) {
          setRoomSyncTick((t) => t + 1);
        }
        if (
          !wasBootstrapped &&
          typeof remoteState.resetAtMs === 'number' &&
          remoteState.resetAtMs > 0 &&
          remoteState.resetAtMs <= (lastOwnEditAtMsRef.current || 0)
        ) {
          lastSeenMirrorResetAtMsRef.current = Math.max(
            lastSeenMirrorResetAtMsRef.current,
            remoteState.resetAtMs
          );
        }

        if (remoteState.version <= 0) return;
        if (remoteState.version <= lastMirrorVersionRef.current) return;
        lastMirrorVersionRef.current = remoteState.version;

        if (remoteState.sourceClientId?.startsWith('room:')) {
          setRoomSyncTick((t) => t + 1);
        }

        latestRemoteMirrorRef.current = remoteState;
        const hasOtherPeers =
          (remoteState.peers?.some((p) => p.clientId !== mirrorClientIdRef.current) ?? false) ||
          remoteState.sourceClientId !== mirrorClientIdRef.current;
        if (!hasOtherPeers) return;

        void applyRemoteMirrorSnapshot(remoteState, true);
      } catch {
        // Ignore malformed SSE payload
      }
    };

    es.addEventListener('mirror', handleMirrorMessage);
    es.addEventListener('mirror_online', handleMirrorOnline);

    return () => {
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      es.removeEventListener('mirror', handleMirrorMessage);
      es.removeEventListener('mirror_online', handleMirrorOnline);
      es.close();
      setMirrorLiveStatus('idle');
    };
  }, [isRoomClientMode, adminToken, applyRemoteMirrorSnapshot]);

  const handleAdminSignOut = useCallback(() => {
    const tok = adminTokenRef.current;
    if (tok) {
      void fetch('/api/rooms/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
      }).catch(() => undefined);
    }
    clearSavedAdminToken();
    adminTokenRef.current = '';
    setAdminToken('');
    setServerRoomsOpen(false);
    setMirrorLiveStatus('idle');
    setLocalData({ zones: [], portals: [], logs: [], savedAtMs: Date.now() });
    setStatusNotice('🔒 Signed out of Server Admin.');
  }, []);

  // Validate restored Server Admin session token on mount (ais-dev-* only).
  // Never clear on transient network/restart errors so refreshing keeps you connected.
  const adminValidatedOnceRef = useRef(false);
  useEffect(() => {
    if (adminValidatedOnceRef.current) return;
    if (!urlRoomMeta.isDevAdminHost || urlRoomMeta.forceRoomMode || !adminToken) return;
    adminValidatedOnceRef.current = true;
    void (async () => {
      try {
        const res = await fetch('/api/rooms/admin/status', {
          headers: { Authorization: `Bearer ${adminToken}` },
          cache: 'no-store',
        });
        if (res.status === 401 || res.status === 403) {
          clearSavedAdminToken();
          adminTokenRef.current = '';
          setAdminToken('');
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { authenticated?: boolean };
        if (data.authenticated === false) {
          clearSavedAdminToken();
          adminTokenRef.current = '';
          setAdminToken('');
        }
      } catch {
        // Keep saved session during transient network hiccups or server restart
      }
    })();
  }, [adminToken, urlRoomMeta.forceRoomMode, urlRoomMeta.isDevAdminHost]);

  // =========================================================================
  // Team Room Client Lifecycle (Strictly Isolated From Admin Server Maps)
  // =========================================================================

  const lastSeenRoomMergedCountRef = useRef<number>(0);

  const applyAuthoritativeRoomState = useCallback(
    (
      incoming: RoomPublicState,
      replaceCanvas: boolean,
      options?: { preserveUndo?: boolean; silent?: boolean }
    ) => {
      const prevMerged = lastSeenRoomMergedCountRef.current;
      lastSeenRoomMergedCountRef.current = incoming.systemMergedCount;
      setRoomState(incoming);
      const isRemoteReset =
        typeof incoming.resetAtMs === 'number' &&
        incoming.resetAtMs > 0 &&
        incoming.resetAtMs > lastSeenRoomResetAtMsRef.current;
      if (isRemoteReset) {
        roomSessionEpochRef.current += 1;
        lastSeenRoomResetAtMsRef.current = incoming.resetAtMs!;
        lastSeenRoomMergedCountRef.current = incoming.systemMergedCount;
        mirrorTombstonesRef.current = { zones: {}, portals: {} };
        pendingClearedTombstonesRef.current.zones.clear();
        pendingClearedTombstonesRef.current.portals.clear();
        suppressedMirrorDeleteCanonsRef.current.clear();
        inFlightZoneIdsRef.current.clear();
        soloActiveProtectedIdsRef.current.clear();
        deletingSoloZoneIdsRef.current.clear();
        expiringPortalIdsRef.current.clear();
        pendingRouteRestoreRef.current = null;
      } else {
        if (incoming.deletedZones) {
          for (const [k, ts] of Object.entries(incoming.deletedZones)) {
            if (!pendingClearedTombstonesRef.current.zones.has(k) && ts > (mirrorTombstonesRef.current.zones[k] ?? 0)) {
              mirrorTombstonesRef.current.zones[k] = ts;
            }
          }
        }
        if (incoming.deletedPortals) {
          for (const [k, ts] of Object.entries(incoming.deletedPortals)) {
            if (!pendingClearedTombstonesRef.current.portals.has(k) && ts > (mirrorTombstonesRef.current.portals[k] ?? 0)) {
              mirrorTombstonesRef.current.portals[k] = ts;
            }
          }
        }
      }
      if (
        !replaceCanvas &&
        !isRemoteReset &&
        incoming.sourceClientId &&
        incoming.sourceClientId === mirrorClientIdRef.current
      ) {
        lastSeenRoomVersionRef.current = Math.max(
          lastSeenRoomVersionRef.current,
          incoming.version
        );
        return;
      }
      if (replaceCanvas || isRemoteReset || incoming.version > lastSeenRoomVersionRef.current) {
        lastSeenRoomVersionRef.current = incoming.version;
        const nextSnap: LocalSnapshot = {
          zones: incoming.zones,
          portals: incoming.portals,
          logs: [],
          savedAtMs: incoming.updatedAtMs,
        };
        const currentLocalSig = buildMirrorSnapshotSignature(
          localDataRef.current.zones,
          localDataRef.current.portals
        );
        const nextSig = buildMirrorSnapshotSignature(nextSnap.zones, nextSnap.portals);
        // Only suppress the next push if mirrorOwnSig will actually change; otherwise
        // React won't re-run the push effect and the flag would drop the user's next edit.
        skipNextRoomPushRef.current = nextSig !== currentLocalSig;
        lastPushedRoomSigRef.current = nextSig;
        lastOwnEditAtMsRef.current = incoming.updatedAtMs;
        localDataRef.current = nextSnap;
        setLocalData(nextSnap);
        lastConfirmedRoomSnapRef.current = { zones: nextSnap.zones, portals: nextSnap.portals };
        if ((replaceCanvas && !options?.preserveUndo) || isRemoteReset) {
          roomUndoStackRef.current = [];
          setRoomUndoCount(0);
        }
        if (isRemoteReset) {
          setActiveRoute(null);
          setActiveJumpZoneId(null);
          setSelectedZoneId(null);
          setSelectedPortalId(null);
          setPlayerZoneId(null);
          setRelinkPortalState(null);
          setRelinkOrphanCleanup(null);
          setLastDeletedSnapshot(null);
          hasFittedOnce.current = false;
          if (!options?.silent) {
            setStatusNotice('🔄 Server admin reset this room to empty.');
            recordClientLog('warn', 'room', `Room ${incoming.code} was reset to empty.`);
          }
        } else if (!replaceCanvas && incoming.systemMergedCount > prevMerged) {
          const delta = incoming.systemMergedCount - prevMerged;
          setStatusNotice(
            `🤝 Connected +${delta} nearby help map${delta === 1 ? '' : 's'} into your room.`
          );
          recordClientLog('info', 'sync', `Received +${delta} help map${delta === 1 ? '' : 's'} (v${incoming.version}).`);
        } else if (!replaceCanvas && !options?.silent) {
          recordClientLog(
            'info',
            'sync',
            `Synced room state v${incoming.version} (${incoming.zones.length} map${incoming.zones.length === 1 ? '' : 's'}, ${incoming.portals.length} link${incoming.portals.length === 1 ? '' : 's'}).`
          );
        }
      }
    },
    []
  );

  const handleCreateTeamRoom = useCallback(
    async (roomName: string, callsign: string) => {
      setRoomBusy(true);
      setRoomAuthError(null);
      try {
        const safeRole = normalizeRoomRole(callsign);
        handleChangeRoomRole(safeRole);
        activeRoomTransportRef.current = 'sse';
        const res = await fetch('/api/rooms/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: roomName,
            clientId: mirrorClientIdRef.current,
          }),
        });
        const data = (await res.json()) as {
          code?: string;
          memberToken?: string;
          state?: RoomPublicState;
          error?: string;
        };
        if (!res.ok || !data.state || !data.code) {
          setRoomAuthError(data.error || 'Could not create team room.');
          return;
        }
        roomMemberTokenRef.current = data.memberToken ?? '';
        if (data.memberToken) {
          saveRoomSession({
            code: data.code,
            memberToken: data.memberToken,
            clientId: mirrorClientIdRef.current,
            callsign: safeRole,
            transport: 'sse',
          });
        }
        mirrorTombstonesRef.current = { zones: {}, portals: {} };
        pendingClearedTombstonesRef.current.zones.clear();
        pendingClearedTombstonesRef.current.portals.clear();
        lastSeenRoomVersionRef.current = 0;
        lastSeenRoomResetAtMsRef.current = data.state.resetAtMs ?? 0;
        lastSeenRoomMergedCountRef.current = data.state.systemMergedCount;
        applyAuthoritativeRoomState(data.state, true);
        try {
          window.history.replaceState(
            null,
            '',
            `/?mode=room&room=${encodeURIComponent(data.code)}`
          );
        } catch {
          // Ignore history restrictions
        }
        setStatusNotice(`Created team room ${data.code}! Share the code or link with your squad.`);
        recordClientLog('info', 'room', `Created room ${data.code} ("${data.state.name}") as ${safeRole}.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not reach server.';
        setRoomAuthError(msg.startsWith('{') ? 'Could not create live room. Please sign in and retry.' : msg);
        recordClientLog('error', 'room', 'Failed to create room.');
      } finally {
        setRoomBusy(false);
      }
    },
    [applyAuthoritativeRoomState, firebaseUser, handleChangeRoomRole]
  );

  const handleJoinTeamRoom = useCallback(
    async (codeRaw: string, callsign: string) => {
      const trimmed = codeRaw.trim();
      if (!trimmed) {
        setRoomAuthError('Enter a room code to join.');
        return;
      }
      const looksLikeRoomCode = /^AVA-[A-Z0-9]{4,20}$/i.test(trimmed);
      setRoomBusy(true);
      setRoomAuthError(null);
      try {
        // Stealth admin unlock via the same "Join with Code" input (developer host only).
        // Public ais-pre-* hosts never call any /api/rooms/admin/* endpoint, and failed
        // attempts return the exact same generic room-not-found message with zero hints.
        if (
          urlRoomMeta.canAttemptAdminAuth &&
          !urlRoomMeta.forceRoomMode &&
          !looksLikeRoomCode &&
          trimmed.length >= 12
        ) {
          try {
            const statusRes = await fetch('/api/rooms/admin/status', { cache: 'no-store' });
            if (statusRes.ok) {
              const statusData = (await statusRes.json()) as {
                configured?: boolean;
                restricted?: boolean;
              };
              if (!statusData.restricted) {
                const canClaim = !statusData.configured && trimmed.length >= 24;
                if (statusData.configured || canClaim) {
                  const endpoint = statusData.configured
                    ? '/api/rooms/admin/login'
                    : '/api/rooms/admin/claim';
                  const authRes = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: trimmed }),
                  });
                  if (authRes.status === 429) {
                    try {
                      const lockData = (await authRes.json()) as {
                        error?: string;
                        lockedUntilMs?: number;
                        retryAfterSec?: number;
                      };
                      const untilMs =
                        typeof lockData.lockedUntilMs === 'number'
                          ? lockData.lockedUntilMs
                          : Date.now() + (lockData.retryAfterSec ?? 60) * 1000;
                      setRoomLockUntilMs(untilMs);
                      setRoomAuthError(lockData.error || 'Too many failed attempts. Please wait.');
                      recordClientLog('warn', 'room', `Connection restricted (${lockData.retryAfterSec ?? 60}s).`);
                      return;
                    } catch {
                      // Fall through
                    }
                  }
                  if (authRes.ok) {
                    const authData = (await authRes.json()) as { token?: string };
                    if (authData.token) {
                      setRoomLockUntilMs(0);
                      if (urlRoomMeta.isDevAdminHost) {
                        saveAdminToken(authData.token);
                      }
                      adminTokenRef.current = authData.token;
                      setAdminToken(authData.token);
                      setRoomState(null);
                      setRoomLiveStatus('idle');
                      lastMirrorVersionRef.current = 0;
                      mirrorBootstrappedRef.current = false;
                      const savedAdmin = loadLocalExpedition();
                      localDataRef.current = savedAdmin;
                      setLocalData(savedAdmin);
                      setStatusNotice('🔓 Signed in.');
                      return;
                    }
                  }
                }
              }
            }
          } catch {
            // Fall through to generic room error without leaking hints
          }
          setRoomAuthError(
            'Room not found or already closed because everyone disconnected.'
          );
          return;
        }

        const code = trimmed.toUpperCase();
        const safeRole = normalizeRoomRole(callsign);
        handleChangeRoomRole(safeRole);
        activeRoomTransportRef.current = 'sse';
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: mirrorClientIdRef.current,
            callsign: safeRole,
          }),
        });
        const data = (await res.json()) as {
          memberToken?: string;
          state?: RoomPublicState;
          error?: string;
          lockedUntilMs?: number;
          retryAfterSec?: number;
        };
        if (res.status === 429 && (data.lockedUntilMs || data.retryAfterSec)) {
          const untilMs =
            typeof data.lockedUntilMs === 'number'
              ? data.lockedUntilMs
              : Date.now() + (data.retryAfterSec ?? 60) * 1000;
          setRoomLockUntilMs(untilMs);
          setRoomAuthError(data.error || 'Too many failed attempts. Please wait.');
          recordClientLog('warn', 'room', `Connection restricted (${data.retryAfterSec ?? 60}s).`);
          return;
        }
        if (!res.ok || !data.state) {
          setRoomAuthError(data.error || 'Could not join team room.');
          return;
        }
        setRoomLockUntilMs(0);
        roomMemberTokenRef.current = data.memberToken ?? '';
        if (data.memberToken) {
          saveRoomSession({
            code,
            memberToken: data.memberToken,
            clientId: mirrorClientIdRef.current,
            callsign: safeRole,
            transport: 'sse',
          });
        }
        mirrorTombstonesRef.current = { zones: {}, portals: {} };
        pendingClearedTombstonesRef.current.zones.clear();
        pendingClearedTombstonesRef.current.portals.clear();
        lastSeenRoomVersionRef.current = 0;
        lastSeenRoomResetAtMsRef.current = data.state.resetAtMs ?? 0;
        lastSeenRoomMergedCountRef.current = data.state.systemMergedCount;
        applyAuthoritativeRoomState(data.state, true);
        try {
          window.history.replaceState(
            null,
            '',
            `/?mode=room&room=${encodeURIComponent(code)}`
          );
        } catch {
          // Ignore history restrictions
        }
        setStatusNotice(`Joined room "${data.state.name}" (${data.state.code}).`);
        recordClientLog('info', 'room', `Joined room ${data.state.code} ("${data.state.name}") as ${safeRole}.`);
      } catch {
        setRoomAuthError('Could not reach server.');
        recordClientLog('error', 'room', 'Failed to join room (server unreachable).');
      } finally {
        setRoomBusy(false);
      }
    },
    [applyAuthoritativeRoomState, firebaseUser, handleChangeRoomRole, urlRoomMeta.canAttemptAdminAuth, urlRoomMeta.forceRoomMode, urlRoomMeta.isDevAdminHost]
  );

  const activeRoomCode = roomState?.code ?? '';

  const handleLeaveTeamRoom = useCallback(() => {
    const token = roomMemberTokenRef.current;
    const wasCloud = activeRoomTransportRef.current === 'cloud';
    if (activeRoomCode) {
      if (wasCloud && firebaseUser) {
        void leaveCloudLiveRoom(firebaseUser, activeRoomCode);
      } else if (!wasCloud) {
        void fetch(`/api/rooms/${encodeURIComponent(activeRoomCode)}/leave`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ clientId: mirrorClientIdRef.current, memberToken: token }),
        }).catch(() => undefined);
      }
      recordClientLog('info', 'room', `Left room ${activeRoomCode}.`);
    }
    clearSavedRoomSession();
    activeRoomTransportRef.current = 'sse';
    latestCloudRoomRef.current = null;
    cloudRoomMembersRef.current = [];
    roomMemberTokenRef.current = '';
    setRoomState(null);
    setRoomLiveStatus('idle');
    setRoomAuthError(null);
    roomSessionEpochRef.current += 1;
    mirrorTombstonesRef.current = { zones: {}, portals: {} };
    pendingClearedTombstonesRef.current.zones.clear();
    pendingClearedTombstonesRef.current.portals.clear();
    suppressedMirrorDeleteCanonsRef.current.clear();
    roomUndoStackRef.current = [];
    setRoomUndoCount(0);
    lastConfirmedRoomSnapRef.current = null;
    skipNextRoomPushRef.current = false;
    setLocalData({ zones: [], portals: [], logs: [], savedAtMs: Date.now() });
    lastSeenRoomVersionRef.current = 0;
    lastSeenRoomMergedCountRef.current = 0;
    lastPushedRoomSigRef.current = '';
    try {
      window.history.replaceState(null, '', '/');
    } catch {
      // Ignore history restrictions
    }
  }, [activeRoomCode, firebaseUser]);

  // Isolated Room Client Cloud (Firestore) real-time subscription across servers
  useEffect(() => {
    if (!isRoomClientMode || !activeRoomCode || activeRoomTransportRef.current !== 'cloud' || !firebaseUser) {
      return;
    }
    setRoomLiveStatus('reconnecting');
    recordClientLog('info', 'sync', `Live cloud stream connected (${activeRoomCode}).`);
    const unsubRoom = subscribeCloudRoom(
      activeRoomCode,
      (cloudRoom) => {
        if (!cloudRoom) {
          clearSavedRoomSession();
          activeRoomTransportRef.current = 'sse';
          latestCloudRoomRef.current = null;
          cloudRoomMembersRef.current = [];
          roomMemberTokenRef.current = '';
          setRoomAuthError('Room was closed by server admin.');
          recordClientLog('warn', 'room', `Cloud room ${activeRoomCode} was deleted.`);
          setRoomState(null);
          setRoomLiveStatus('idle');
          return;
        }
        latestCloudRoomRef.current = cloudRoom;
        setRoomLiveStatus('connected');
        applyAuthoritativeRoomState(
          cloudRoomToPublicState(cloudRoom, cloudRoomMembersRef.current),
          false
        );
      },
      () => {
        setRoomLiveStatus('reconnecting');
        recordClientLog('warn', 'sync', `Live cloud stream reconnecting (${activeRoomCode})...`);
      }
    );
    const unsubMembers = subscribeCloudRoomMembers(activeRoomCode, (members) => {
      cloudRoomMembersRef.current = members;
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              onlineCount: members.length,
              members,
            }
          : prev
      );
    });
    return () => {
      unsubRoom();
      unsubMembers();
    };
  }, [isRoomClientMode, activeRoomCode, firebaseUser, applyAuthoritativeRoomState]);

  // Isolated Room Client SSE connection (local Express fallback / simulator rooms)
  useEffect(() => {
    if (
      !isRoomClientMode ||
      !activeRoomCode ||
      activeRoomTransportRef.current === 'cloud' ||
      typeof EventSource === 'undefined'
    ) {
      if (activeRoomTransportRef.current !== 'cloud') {
        setRoomLiveStatus('idle');
      }
      return;
    }
    setRoomLiveStatus('reconnecting');
    const token = roomMemberTokenRef.current;
    const es = new EventSource(
      `/api/rooms/${encodeURIComponent(activeRoomCode)}/events?clientId=${encodeURIComponent(
        mirrorClientIdRef.current
      )}&callsign=${encodeURIComponent(roomCallsignRef.current)}&token=${encodeURIComponent(token)}`
    );

    const handleRoomExit = () => {
      // Do NOT call /leave on refresh — closing the socket preserves the member token
      // so the player stays connected and automatically resumes on reload.
      es.close();
    };

    window.addEventListener('pagehide', handleRoomExit);
    window.addEventListener('beforeunload', handleRoomExit);

    es.onopen = () => {
      setRoomLiveStatus('connected');
      recordClientLog('info', 'sync', `Live stream connected (${activeRoomCode}).`);
    };
    es.onerror = () => {
      setRoomLiveStatus('reconnecting');
      recordClientLog('warn', 'sync', `Live stream reconnecting (${activeRoomCode})...`);
    };

    const onRoomState = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as RoomPublicState;
        applyAuthoritativeRoomState(parsed, false);
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const onRoomPresence = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as {
          onlineCount: number;
          members: RoomPublicState['members'];
          rules?: RoomRules;
        };
        setRoomState((prev) =>
          prev
            ? {
                ...prev,
                onlineCount: parsed.onlineCount,
                members: parsed.members,
                rules: parsed.rules ?? prev.rules,
              }
            : prev
        );
      } catch {
        // Ignore malformed presence payload
      }
    };

    const onRoomClosed = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as { reason?: string };
        setRoomAuthError(parsed.reason || 'Room was closed.');
      } catch {
        setRoomAuthError('Room was closed.');
      }
      clearSavedRoomSession();
      recordClientLog('warn', 'room', `Room ${activeRoomCode} was closed.`);
      roomMemberTokenRef.current = '';
      lastSeenRoomMergedCountRef.current = 0;
      mirrorTombstonesRef.current = { zones: {}, portals: {} };
      pendingClearedTombstonesRef.current.zones.clear();
      pendingClearedTombstonesRef.current.portals.clear();
      suppressedMirrorDeleteCanonsRef.current.clear();
      roomUndoStackRef.current = [];
      lastConfirmedRoomSnapRef.current = null;
      setRoomUndoCount(0);
      setRoomState(null);
      es.close();
    };

    const onRoomKicked = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as { reason?: string };
        setRoomAuthError(parsed.reason || 'You were removed from this room.');
      } catch {
        setRoomAuthError('You were removed from this room.');
      }
      clearSavedRoomSession();
      recordClientLog('warn', 'room', `Removed from room ${activeRoomCode}.`);
      roomMemberTokenRef.current = '';
      lastSeenRoomMergedCountRef.current = 0;
      mirrorTombstonesRef.current = { zones: {}, portals: {} };
      pendingClearedTombstonesRef.current.zones.clear();
      pendingClearedTombstonesRef.current.portals.clear();
      suppressedMirrorDeleteCanonsRef.current.clear();
      roomUndoStackRef.current = [];
      lastConfirmedRoomSnapRef.current = null;
      setRoomUndoCount(0);
      setRoomState(null);
      es.close();
    };

    es.addEventListener('room_state', onRoomState);
    es.addEventListener('room_presence', onRoomPresence);
    es.addEventListener('room_closed', onRoomClosed);
    es.addEventListener('room_kicked', onRoomKicked);

    return () => {
      window.removeEventListener('pagehide', handleRoomExit);
      window.removeEventListener('beforeunload', handleRoomExit);
      es.removeEventListener('room_state', onRoomState);
      es.removeEventListener('room_presence', onRoomPresence);
      es.removeEventListener('room_closed', onRoomClosed);
      es.removeEventListener('room_kicked', onRoomKicked);
      es.close();
      setRoomLiveStatus('idle');
    };
  }, [isRoomClientMode, activeRoomCode, applyAuthoritativeRoomState]);

  const handleKickRoomMember = useCallback(
    async (targetClientId: string) => {
      if (!activeRoomCode) return;
      const tok = roomMemberTokenRef.current;
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(activeRoomCode)}/kick`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          },
          body: JSON.stringify({ targetClientId }),
        });
        const data = (await res.json()) as { state?: RoomPublicState; error?: string };
        if (!res.ok) {
          setStatusNotice(data.error || 'Could not remove teammate.');
          return;
        }
        if (data.state) {
          setRoomState(data.state);
        }
        setStatusNotice('Removed teammate from room.');
      } catch {
        setStatusNotice('Could not reach server to remove teammate.');
      }
    },
    [activeRoomCode]
  );

  const handleUndoRoomEdit = useCallback(() => {
    const prev = roomUndoStackRef.current.pop();
    setRoomUndoCount(roomUndoStackRef.current.length);
    if (!prev) return;
    suppressUndoPushRef.current = true;
    const restored: LocalSnapshot = {
      zones: prev.zones,
      portals: prev.portals,
      logs: localDataRef.current.logs,
      savedAtMs: Date.now(),
    };
    // Clear tombstones for any zone/portal being restored by undo
    for (const z of prev.zones) {
      const ck = canonicalZoneKey(z.name);
      if (ck) {
        delete mirrorTombstonesRef.current.zones[ck];
        pendingClearedTombstonesRef.current.zones.add(ck);
      }
    }
    const zoneById = new Map(prev.zones.map((z) => [z.id, z]));
    for (const p of prev.portals) {
      const az = zoneById.get(p.fromZoneId);
      const bz = zoneById.get(p.toZoneId);
      if (az && bz) {
        const pk = canonicalPortalPairKey(canonicalZoneKey(az.name), canonicalZoneKey(bz.name));
        delete mirrorTombstonesRef.current.portals[pk];
        pendingClearedTombstonesRef.current.portals.add(pk);
      }
    }
    lastConfirmedRoomSnapRef.current = { zones: prev.zones, portals: prev.portals };
    localDataRef.current = restored;
    setLocalData(restored);
    setStatusNotice('Undid last change.');
  }, []);

  useEffect(() => {
    if (!isRoomClientMode || !activeRoomCode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if ((e.target as HTMLElement | null)?.isContentEditable) return;
        if (roomUndoStackRef.current.length > 0) {
          e.preventDefault();
          handleUndoRoomEdit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRoomClientMode, activeRoomCode, handleUndoRoomEdit]);

  // Auto-restore Team Room session from sessionStorage across tab refreshes
  const roomRestoreAttemptedRef = useRef(false);
  useEffect(() => {
    if (roomRestoreAttemptedRef.current) return;
    if (!isRoomClientMode || roomState) return;
    const saved = loadSavedRoomSession();
    if (!saved) return;
    if (
      urlRoomMeta.initialCode &&
      urlRoomMeta.initialCode.toUpperCase() !== saved.code
    ) {
      return;
    }
    if (saved.transport === 'cloud') {
      if (!authReady) return;
      if (!firebaseUser?.emailVerified) {
        roomRestoreAttemptedRef.current = true;
        setRoomAuthError('Sign in with Google to reconnect to your live team room.');
        return;
      }
      roomRestoreAttemptedRef.current = true;
      void (async () => {
        try {
          const joined = await joinCloudLiveRoom(firebaseUser, saved.code, saved.callsign);
          const initialMembers: RoomMemberSummary[] = [
            {
              clientId: firebaseUser.uid,
              callsign: saved.callsign,
              joinedAtMs: Date.now(),
            },
          ];
          activeRoomTransportRef.current = 'cloud';
          latestCloudRoomRef.current = joined;
          cloudRoomMembersRef.current = initialMembers;
          roomMemberTokenRef.current = 'cloud';
          mirrorClientIdRef.current = saved.clientId;
          saveRoomSession({
            code: joined.code,
            memberToken: 'cloud',
            clientId: saved.clientId,
            callsign: saved.callsign,
            transport: 'cloud',
          });
          lastSeenRoomVersionRef.current = 0;
          lastSeenRoomResetAtMsRef.current = joined.resetAtMs ?? 0;
          lastSeenRoomMergedCountRef.current = joined.systemMergedCount;
          applyAuthoritativeRoomState(cloudRoomToPublicState(joined, initialMembers), true);
          setRoomLiveStatus('connected');
          setStatusNotice(`Reconnected to "${joined.name}" (${joined.code}).`);
          recordClientLog('info', 'session', `Restored live cloud session for ${joined.code} ("${joined.name}").`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg === 'Room not found.' || msg.includes('locked')) {
            clearSavedRoomSession();
          }
        }
      })();
      return;
    }
    roomRestoreAttemptedRef.current = true;
    void (async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(saved.code)}/join`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${saved.memberToken}`,
          },
          body: JSON.stringify({
            clientId: saved.clientId,
            callsign: saved.callsign,
            memberToken: saved.memberToken,
          }),
        });
        if (res.status === 401 || res.status === 404 || res.status === 403) {
          clearSavedRoomSession();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          memberToken?: string;
          state?: RoomPublicState;
        };
        if (!data.state) return;
        activeRoomTransportRef.current = 'sse';
        mirrorClientIdRef.current = saved.clientId;
        roomMemberTokenRef.current = data.memberToken || saved.memberToken;
        saveRoomSession({
          code: saved.code,
          memberToken: roomMemberTokenRef.current,
          clientId: saved.clientId,
          callsign: saved.callsign,
          transport: 'sse',
        });
        lastSeenRoomVersionRef.current = 0;
        lastSeenRoomResetAtMsRef.current = data.state.resetAtMs ?? 0;
        lastSeenRoomMergedCountRef.current = data.state.systemMergedCount;
        applyAuthoritativeRoomState(data.state, true);
        setStatusNotice(`Reconnected to "${data.state.name}" (${data.state.code}).`);
        recordClientLog('info', 'session', `Restored session for ${data.state.code} ("${data.state.name}").`);
      } catch {
        // Leave saved session intact for transient network errors
      }
    })();
  }, [isRoomClientMode, roomState, authReady, firebaseUser, urlRoomMeta.initialCode, applyAuthoritativeRoomState]);

  // Room Client real-time push (supports both shared Firestore cloud rooms and local Express rooms)
  useEffect(() => {
    if (!isRoomClientMode || !activeRoomCode) return;
    if (skipNextRoomPushRef.current) {
      skipNextRoomPushRef.current = false;
      lastPushedRoomSigRef.current = mirrorOwnSig;
      return;
    }
    const hasClears =
      pendingClearedTombstonesRef.current.zones.size > 0 ||
      pendingClearedTombstonesRef.current.portals.size > 0;
    if (mirrorOwnSig === lastPushedRoomSigRef.current && !hasClears) return;

    const timer = window.setTimeout(async () => {
      const pushEpoch = roomSessionEpochRef.current;
      const snap = mirrorOwnSnapshotRef.current;
      const sig = buildMirrorSnapshotSignature(snap.zones, snap.portals);
      const commitRoomUndoSnapshot = () => {
        if (suppressUndoPushRef.current) {
          suppressUndoPushRef.current = false;
        } else if (lastConfirmedRoomSnapRef.current) {
          const prevSnap = lastConfirmedRoomSnapRef.current;
          const prevSig = buildMirrorSnapshotSignature(prevSnap.zones, prevSnap.portals);
          if (prevSig !== sig) {
            roomUndoStackRef.current.push(prevSnap);
            if (roomUndoStackRef.current.length > 20) {
              roomUndoStackRef.current.shift();
            }
            setRoomUndoCount(roomUndoStackRef.current.length);
          }
        }
        lastConfirmedRoomSnapRef.current = { zones: snap.zones, portals: snap.portals };
      };
      if (activeRoomTransportRef.current === 'cloud') {
        try {
          const nextVersion = Math.max(1, lastSeenRoomVersionRef.current + 1);
          const pushed = await pushCloudRoomState(
            activeRoomCode,
            nextVersion,
            snap.zones,
            snap.portals,
            mirrorTombstonesRef.current.zones,
            mirrorTombstonesRef.current.portals
          );
          if (roomSessionEpochRef.current !== pushEpoch) return;
          commitRoomUndoSnapshot();
          lastPushedRoomSigRef.current = sig;
          pendingClearedTombstonesRef.current.zones.clear();
          pendingClearedTombstonesRef.current.portals.clear();
          lastSeenRoomVersionRef.current = Math.max(
            lastSeenRoomVersionRef.current,
            pushed.version
          );
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  version: pushed.version,
                  updatedAtMs: pushed.updatedAtMs,
                  zones: snap.zones,
                  portals: snap.portals,
                }
              : prev
          );
          recordClientLog(
            'info',
            'map',
            `Pushed v${pushed.version} (${snap.zones.length} map${snap.zones.length === 1 ? '' : 's'}, ${snap.portals.length} link${snap.portals.length === 1 ? '' : 's'}).`
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Cloud push failed.';
          recordClientLog('error', 'sync', msg.startsWith('{') ? 'Cloud push denied — check your sign-in.' : msg);
        }
        return;
      }
      try {
        const token = roomMemberTokenRef.current;
        const sentClearedZones = Array.from(pendingClearedTombstonesRef.current.zones);
        const sentClearedPortals = Array.from(pendingClearedTombstonesRef.current.portals);
        const res = await fetch(`/api/rooms/${encodeURIComponent(activeRoomCode)}/push`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            clientId: mirrorClientIdRef.current,
            zones: snap.zones,
            portals: snap.portals,
            updatedAtMs: Date.now(),
            baseResetAtMs: lastSeenRoomResetAtMsRef.current,
            deletedZones: mirrorTombstonesRef.current.zones,
            deletedPortals: mirrorTombstonesRef.current.portals,
            clearedZones: sentClearedZones,
            clearedPortals: sentClearedPortals,
          }),
        });
        // Ignore stale responses if a Clean All, remote reset, or room switch happened in flight
        if (roomSessionEpochRef.current !== pushEpoch) return;
        const data = (await res.json()) as {
          ok?: boolean;
          staleIgnored?: boolean;
          error?: string;
          autoMergedZones?: number;
          autoMergedPortals?: number;
          state?: RoomPublicState;
        };
        if (roomSessionEpochRef.current !== pushEpoch) return;
        if (res.status === 401 || res.status === 404) {
          clearSavedRoomSession();
          roomMemberTokenRef.current = '';
          setRoomAuthError(data.error || 'Room session expired. Please rejoin with the room code.');
          recordClientLog('warn', 'session', `Room session expired on push (HTTP ${res.status}).`);
          setRoomState(null);
          return;
        }
        if (data.staleIgnored && data.state) {
          applyAuthoritativeRoomState(data.state, true);
          return;
        }
        if (res.status === 400 && data.state) {
          setStatusNotice(data.error || 'Action blocked by room rules.');
          recordClientLog('warn', 'map', `Update blocked by rule: ${data.error || 'invalid update'}`);
          applyAuthoritativeRoomState(data.state, true);
          return;
        }
        if (res.ok && data.state) {
          commitRoomUndoSnapshot();
          lastPushedRoomSigRef.current = sig;
          // Only clear tombstones that were actually included in this request so newer edits survive
          for (const cz of sentClearedZones) {
            pendingClearedTombstonesRef.current.zones.delete(cz);
          }
          for (const cp of sentClearedPortals) {
            pendingClearedTombstonesRef.current.portals.delete(cp);
          }
          const latestSig = buildMirrorSnapshotSignature(
            mirrorOwnSnapshotRef.current.zones,
            mirrorOwnSnapshotRef.current.portals
          );
          const autoZ = data.autoMergedZones ?? 0;
          const autoP = data.autoMergedPortals ?? 0;
          if ((autoZ > 0 || autoP > 0) && latestSig === sig) {
            applyAuthoritativeRoomState(data.state, true, { preserveUndo: true, silent: true });
            setStatusNotice(
              `Auto-merged +${autoZ} connected map${autoZ === 1 ? '' : 's'} & +${autoP} link${autoP === 1 ? '' : 's'} from server.`
            );
            recordClientLog(
              'info',
              'sync',
              `Auto-merged +${autoZ} map${autoZ === 1 ? '' : 's'} & +${autoP} link${autoP === 1 ? '' : 's'} from server (v${data.state.version}).`
            );
          } else {
            lastSeenRoomVersionRef.current = Math.max(
              lastSeenRoomVersionRef.current,
              data.state.version
            );
            setRoomState(data.state);
            recordClientLog(
              'info',
              'map',
              `Pushed v${data.state.version} (${data.state.zones.length} map${data.state.zones.length === 1 ? '' : 's'}, ${data.state.portals.length} link${data.state.portals.length === 1 ? '' : 's'}).`
            );
          }
        } else if (!res.ok) {
          recordClientLog('error', 'sync', `Push failed (HTTP ${res.status}).`);
        }
      } catch {
        recordClientLog('warn', 'sync', 'Push skipped — server temporarily unreachable.');
      }
    }, 240);

    return () => window.clearTimeout(timer);
  }, [isRoomClientMode, activeRoomCode, mirrorOwnSig, applyAuthoritativeRoomState]);

  // Share active zone transparently with teammates & Server Admin while in a room
  useEffect(() => {
    if (!isRoomClientMode || !activeRoomCode) return;
    const activeZoneName =
      rawZones.find((z) => z.id === activeJumpZoneId)?.name ??
      rawZones.find((z) => z.isHome)?.name ??
      '';
    if (activeRoomTransportRef.current === 'cloud' && firebaseUser) {
      void updateCloudRoomPresence(firebaseUser, activeRoomCode, roomCallsign, activeZoneName);
      const heartbeat = window.setInterval(() => {
        void updateCloudRoomPresence(firebaseUser, activeRoomCode, roomCallsign, activeZoneName);
      }, 60_000);
      return () => window.clearInterval(heartbeat);
    }
    const token = roomMemberTokenRef.current;
    void fetch(`/api/rooms/${encodeURIComponent(activeRoomCode)}/presence`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        clientId: mirrorClientIdRef.current,
        callsign: roomCallsign,
        activeZoneName,
      }),
    }).catch(() => undefined);
  }, [isRoomClientMode, activeRoomCode, activeJumpZoneId, rawZones, roomCallsign, firebaseUser]);

  // Admin Side helper: merge an inspected team room's maps cleanly into the Server Admin canvas
  const handleMergeRoomIntoServer = useCallback(
    (
      roomCode: string,
      roomName: string,
      teamZones: MappedZone[],
      teamPortals: PortalConnection[]
    ) => {
      if (teamZones.length === 0) return;
      const now = Date.now();
      const current = localDataRef.current;
      const existingByKey = new Map<string, MappedZone>();
      for (const z of current.zones) {
        existingByKey.set(canonicalZoneKey(z.name), z);
      }
      const idRemap = new Map<string, string>();
      const addedZones: MappedZone[] = [];
      const offsetX = (current.zones.length > 0 ? 520 : 0);

      for (const tz of teamZones) {
        const key = canonicalZoneKey(tz.name);
        const existing = existingByKey.get(key);
        if (existing) {
          idRemap.set(tz.id, existing.id);
        } else {
          const newId = `adm-${roomCode}-${tz.id}`;
          idRemap.set(tz.id, newId);
          addedZones.push({
            ...tz,
            id: newId,
            isHome: false,
            x: Math.round(tz.x + offsetX),
            y: Math.round(tz.y),
            updatedBy: `room-${roomCode}`,
            ...(roomName.trim() ? { teamName: roomName.trim().slice(0, 64) } : {}),
            teamRoomCode: roomCode.slice(0, 24),
          });
        }
      }

      const existingPairKeys = new Set<string>();
      for (const p of current.portals) {
        const a = current.zones.find((z) => z.id === p.fromZoneId);
        const b = current.zones.find((z) => z.id === p.toZoneId);
        if (!a || !b) continue;
        existingPairKeys.add(
          canonicalPortalPairKey(canonicalZoneKey(a.name), canonicalZoneKey(b.name))
        );
      }
      const allZonesLookup = [...current.zones, ...addedZones];
      const addedPortals: PortalConnection[] = [];
      for (const tp of teamPortals) {
        const nf = idRemap.get(tp.fromZoneId);
        const nt = idRemap.get(tp.toZoneId);
        if (!nf || !nt || nf === nt) continue;
        const az = allZonesLookup.find((z) => z.id === nf);
        const bz = allZonesLookup.find((z) => z.id === nt);
        if (!az || !bz) continue;
        const pk = canonicalPortalPairKey(canonicalZoneKey(az.name), canonicalZoneKey(bz.name));
        if (existingPairKeys.has(pk)) continue;
        existingPairKeys.add(pk);
        addedPortals.push({
          ...tp,
          id: `adm-p-${roomCode}-${tp.id}`,
          fromZoneId: nf,
          toZoneId: nt,
          createdBy: `room-${roomCode}`,
          createdAtMs: tp.createdAtMs ?? now,
        });
      }

      if (addedZones.length === 0 && addedPortals.length === 0) {
        setStatusNotice(`Room "${roomName}" maps are already present on the Server Admin canvas.`);
        return;
      }
      clearMirrorTombstonesFor(addedZones, addedPortals, allZonesLookup);
      setLocalData({
        zones: allZonesLookup,
        portals: [...current.portals, ...addedPortals],
        logs: current.logs,
      });
      setStatusNotice(
        `Merged "${roomName}" (+${addedZones.length} map${addedZones.length === 1 ? '' : 's'}, +${addedPortals.length} link${addedPortals.length === 1 ? '' : 's'}) into Server Admin map.`
      );
    },
    [clearMirrorTombstonesFor]
  );

  // Server Admin: subscribe to ALL cross-server cloud live rooms & auto-merge updates onto the system map
  useEffect(() => {
    if (isRoomClientMode || !isCloudMaster) {
      setCloudRooms([]);
      return;
    }
    recordCloudAdminLog('info', 'sync', 'Subscribed to cross-server live rooms stream.');
    const unsub = subscribeAllCloudRoomsAdmin(
      (rooms) => {
        setCloudRooms(rooms);
        for (const room of rooms) {
          if (!seenCloudRoomCodesRef.current.has(room.code)) {
            seenCloudRoomCodesRef.current.add(room.code);
            recordCloudAdminLog(
              'info',
              'room',
              `Discovered live room ${room.code} ("${room.name}") — ${room.zoneCount} map${room.zoneCount === 1 ? '' : 's'}, ${room.portalCount} link${room.portalCount === 1 ? '' : 's'}.`
            );
          }
          const lastMergedVer = lastAutoMergedCloudVersionRef.current.get(room.code) ?? -1;
          if (room.version <= lastMergedVer) continue;
          if (room.zones.length === 0 && room.portals.length === 0) {
            lastAutoMergedCloudVersionRef.current.set(room.code, room.version);
            continue;
          }

          const current = localDataRef.current;
          const existingByKey = new Map<string, MappedZone>();
          const nextZones = [...current.zones];
          const indexByKey = new Map<string, number>();
          nextZones.forEach((z, idx) => {
            const key = canonicalZoneKey(z.name);
            existingByKey.set(key, z);
            indexByKey.set(key, idx);
          });
          const idRemap = new Map<string, string>();
          const addedZones: MappedZone[] = [];
          let updatedIntelCount = 0;
          const offsetX = current.zones.length > 0 ? 520 : 0;

          for (const tz of room.zones) {
            const key = canonicalZoneKey(tz.name);
            const existing = existingByKey.get(key);
            if (existing) {
              idRemap.set(tz.id, existing.id);
              const existingIdx = indexByKey.get(key);
              const incomingIntelTs = Number(tz.features?.intelUpdatedAt ?? 0);
              const currentIntelTs = Number(existing.features?.intelUpdatedAt ?? 0);
              if (existingIdx !== undefined && incomingIntelTs > currentIntelTs) {
                nextZones[existingIdx] = {
                  ...existing,
                  chestStatus: tz.chestStatus,
                  chestRespawnMs: tz.chestRespawnMs,
                  powerCore: tz.powerCore,
                  crystalCreature: tz.crystalCreature,
                  redsCount: tz.redsCount,
                  notes: tz.notes,
                  features: tz.features,
                  updatedBy: `room-${room.code}`,
                  ...(room.name?.trim()
                    ? { teamName: room.name.trim().slice(0, 64) }
                    : tz.teamName
                    ? { teamName: tz.teamName }
                    : {}),
                  teamRoomCode: tz.teamRoomCode || room.code.slice(0, 24),
                };
                updatedIntelCount += 1;
              }
            } else {
              const newId = `adm-${room.code}-${tz.id}`;
              idRemap.set(tz.id, newId);
              const added: MappedZone = {
                ...tz,
                id: newId,
                isHome: false,
                x: Math.round(tz.x + offsetX),
                y: Math.round(tz.y),
                updatedBy: `room-${room.code}`,
                ...(room.name?.trim()
                  ? { teamName: room.name.trim().slice(0, 64) }
                  : tz.teamName
                  ? { teamName: tz.teamName }
                  : {}),
                teamRoomCode: tz.teamRoomCode || room.code.slice(0, 24),
              };
              addedZones.push(added);
              nextZones.push(added);
              existingByKey.set(key, added);
              indexByKey.set(key, nextZones.length - 1);
            }
          }

          const existingPairKeys = new Set<string>();
          for (const p of current.portals) {
            const a = nextZones.find((z) => z.id === p.fromZoneId);
            const b = nextZones.find((z) => z.id === p.toZoneId);
            if (!a || !b) continue;
            existingPairKeys.add(
              canonicalPortalPairKey(canonicalZoneKey(a.name), canonicalZoneKey(b.name))
            );
          }

          const addedPortals: PortalConnection[] = [];
          for (const tp of room.portals) {
            const nf = idRemap.get(tp.fromZoneId);
            const nt = idRemap.get(tp.toZoneId);
            if (!nf || !nt || nf === nt) continue;
            const az = nextZones.find((z) => z.id === nf);
            const bz = nextZones.find((z) => z.id === nt);
            if (!az || !bz) continue;
            const pk = canonicalPortalPairKey(canonicalZoneKey(az.name), canonicalZoneKey(bz.name));
            if (existingPairKeys.has(pk)) continue;
            existingPairKeys.add(pk);
            addedPortals.push({
              ...tp,
              id: `adm-p-${room.code}-${tp.id}`,
              fromZoneId: nf,
              toZoneId: nt,
              createdBy: `room-${room.code}`,
              createdAtMs: tp.createdAtMs ?? Date.now(),
            });
          }

          lastAutoMergedCloudVersionRef.current.set(room.code, room.version);
          if (addedZones.length > 0 || addedPortals.length > 0 || updatedIntelCount > 0) {
            clearMirrorTombstonesFor(addedZones, addedPortals, nextZones);
            const mergedSnap: LocalSnapshot = {
              zones: nextZones,
              portals: [...current.portals, ...addedPortals],
              logs: current.logs,
              savedAtMs: Date.now(),
            };
            localDataRef.current = mergedSnap;
            setLocalData(mergedSnap);
            const parts: string[] = [];
            if (addedZones.length > 0) parts.push(`+${addedZones.length} map${addedZones.length === 1 ? '' : 's'}`);
            if (addedPortals.length > 0) parts.push(`+${addedPortals.length} link${addedPortals.length === 1 ? '' : 's'}`);
            if (updatedIntelCount > 0) parts.push(`${updatedIntelCount} intel update${updatedIntelCount === 1 ? '' : 's'}`);
            recordCloudAdminLog(
              'info',
              'sync',
              `Auto-merged ${room.code} v${room.version} (${parts.join(', ')}).`
            );
          }
        }
      },
      () => {
        recordCloudAdminLog('error', 'sync', 'Lost live connection to cross-server cloud rooms.');
      }
    );
    return () => {
      unsub();
    };
  }, [isRoomClientMode, isCloudMaster, clearMirrorTombstonesFor, recordCloudAdminLog]);

  const handleSyncMirrorNow = useCallback(async () => {
    const tok = adminTokenRef.current;
    if (isRoomClientMode || !tok) {
      setStatusNotice('Sign in to Server Admin before syncing.');
      return;
    }
    try {
      const res = await fetch('/api/mirror/state', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSavedAdminToken();
        adminTokenRef.current = '';
        setAdminToken('');
        setActiveOverlay('none');
        setStatusNotice('Admin session expired — enter your password again to continue.');
        return;
      }
      if (!res.ok) {
        setStatusNotice(`Sync failed (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as { ok?: boolean; state?: Partial<ServerMirrorState> };
      const remoteState = parseRemoteMirrorPayload(data.state);
      let serverHasMaps = false;
      let skippedByTombstone = 0;
      if (remoteState) {
        if (typeof remoteState.onlineClients === 'number') {
          setMirrorPeerCount(remoteState.onlineClients);
        }
        if (typeof remoteState.roomClientsOnline === 'number') {
          setRoomClientsOnline(remoteState.roomClientsOnline);
        }
        if (typeof remoteState.roomCount === 'number') {
          setActiveRoomCount(remoteState.roomCount);
        }
        serverHasMaps =
          (remoteState.zones?.length ?? 0) > 0 ||
          (remoteState.peers?.some((p) => (p.zones?.length ?? 0) > 0) ?? false);
        if (remoteState.version > 0) {
          latestRemoteMirrorRef.current = remoteState;
          lastMirrorVersionRef.current = Math.max(
            lastMirrorVersionRef.current,
            remoteState.version
          );
          const mergeStats = await applyRemoteMirrorSnapshot(remoteState, false);
          skippedByTombstone = mergeStats?.skippedByTombstone ?? 0;
        }
      }
      // Push ONLY the post-merge snapshot, and never overwrite server maps with an empty canvas
      const freshLocal = localDataRef.current;
      const hasLocalData = freshLocal.zones.length > 0 || freshLocal.portals.length > 0;
      const hasDeletes =
        Object.keys(mirrorTombstonesRef.current.zones).length > 0 ||
        Object.keys(mirrorTombstonesRef.current.portals).length > 0;
      if (hasLocalData || (!serverHasMaps && hasDeletes)) {
        await pushOwnMirrorToServer(freshLocal, true);
      }
      if (skippedByTombstone > 0 && freshLocal.zones.length === 0) {
        setStatusNotice(
          `⚠️ ${skippedByTombstone} server map${skippedByTombstone === 1 ? ' is' : 's are'} hidden by delete history. Click "Force Pull All" in Server Client to restore.`
        );
      } else if (skippedByTombstone > 0) {
        setStatusNotice(
          `✓ Synced (${freshLocal.zones.length} maps, ${freshLocal.portals.length} links; ${skippedByTombstone} hidden by delete history).`
        );
      } else {
        setStatusNotice(
          `✓ Synced with server (${freshLocal.zones.length} map${freshLocal.zones.length === 1 ? '' : 's'}, ${freshLocal.portals.length} link${freshLocal.portals.length === 1 ? '' : 's'}).`
        );
      }
    } catch {
      setStatusNotice('Mirror server temporarily unreachable.');
    }
  }, [isRoomClientMode, applyRemoteMirrorSnapshot, pushOwnMirrorToServer]);

  const handleForcePullAllMirror = useCallback(async () => {
    const tok = adminTokenRef.current;
    if (isRoomClientMode || !tok) {
      setStatusNotice('Sign in to Server Admin first.');
      return;
    }
    try {
      const res = await fetch('/api/mirror/clear-tombstones', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tok}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        clearSavedAdminToken();
        adminTokenRef.current = '';
        setAdminToken('');
        setActiveOverlay('none');
        setStatusNotice('Admin session expired — enter your password again.');
        return;
      }
      if (!res.ok) {
        setStatusNotice(`Force pull failed (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as { state?: Partial<ServerMirrorState> };
      const remoteState = parseRemoteMirrorPayload(data.state);
      mirrorTombstonesRef.current = { zones: {}, portals: {} };
      pendingClearedTombstonesRef.current.zones.clear();
      pendingClearedTombstonesRef.current.portals.clear();
      suppressedMirrorDeleteCanonsRef.current.clear();
      if (remoteState) {
        latestRemoteMirrorRef.current = remoteState;
        lastMirrorVersionRef.current = Math.max(
          lastMirrorVersionRef.current,
          remoteState.version
        );
        const result = mergeSameMapsFromMirrorPeers(
          { ...localDataRef.current, savedAtMs: lastOwnEditAtMsRef.current },
          remoteState,
          mirrorClientIdRef.current,
          Date.now(),
          {
            actorUid: 'local-scout',
            scope: 'all',
            ignoreTombstones: true,
          }
        );
        if (result.changed) {
          localDataRef.current = result.merged;
          setLocalData(result.merged);
          saveLocalExpeditionSync(result.merged);
          hasFittedOnce.current = false;
        }
      }
      const freshLocal = localDataRef.current;
      if (freshLocal.zones.length > 0 || freshLocal.portals.length > 0) {
        await pushOwnMirrorToServer(freshLocal, true);
      }
      setStatusNotice(
        `✓ Force-pulled all server maps (${freshLocal.zones.length} map${freshLocal.zones.length === 1 ? '' : 's'}, ${freshLocal.portals.length} link${freshLocal.portals.length === 1 ? '' : 's'}).`
      );
    } catch {
      setStatusNotice('Mirror server temporarily unreachable.');
    }
  }, [isRoomClientMode, pushOwnMirrorToServer]);

  // Full Running Session State Persistence (filters, active jump, camera, open panels, active route)
  const sessionRef = useRef<PersistedSessionState>(initialSession);

  const currentRouteRef = useMemo(() => {
    if (activeRoute?.found && activeRoute.targetZone) {
      const fromId = activeRoute.steps[0]?.fromZone.id ?? activeRoute.targetZone.id;
      return { fromZoneId: fromId, toZoneId: activeRoute.targetZone.id };
    }
    return pendingRouteRestoreRef.current;
  }, [activeRoute]);

  const nextSessionSnapshot: PersistedSessionState = useMemo(
    () => ({
      lastExpeditionId: null,
      huntFilter,
      resourceFilter,
      skipHostiles,
      isolateActiveJump,
      activeJumpZoneId,
      playerZoneId,
      selectedZoneId,
      selectedPortalId,
      rightTab,
      filterMenuOpen,
      jumpListOpen,
      routeRef: currentRouteRef,
      viewports: {
        ...sessionRef.current.viewports,
        local: panZoom,
      },
      scheduleOverride,
      showLocalTime,
      soundEnabled,
      standaloneChestTimers,
      autoPruneDeadBridges,
      worldJumpFilter,
      roomViewRole: 'master',
      autoOrganizeMaps,
      rotationTargetCount,
      rotationIncludeWaiting,
      autoMirrorSameMaps,
      mirrorScope: 'all',
    }),
    [
      huntFilter,
      resourceFilter,
      skipHostiles,
      isolateActiveJump,
      activeJumpZoneId,
      playerZoneId,
      selectedZoneId,
      selectedPortalId,
      rightTab,
      filterMenuOpen,
      jumpListOpen,
      currentRouteRef,
      panZoom,
      scheduleOverride,
      showLocalTime,
      soundEnabled,
      standaloneChestTimers,
      autoPruneDeadBridges,
      worldJumpFilter,
      autoOrganizeMaps,
      rotationTargetCount,
      rotationIncludeWaiting,
      autoMirrorSameMaps,
    ]
  );
  sessionRef.current = nextSessionSnapshot;

  // Save discrete session controls immediately
  useEffect(() => {
    const id = window.setTimeout(() => {
      saveSessionStateSync(sessionRef.current);
    }, 120);
    return () => window.clearTimeout(id);
  }, [nextSessionSnapshot]);

  // Synchronous flush on tab close / app close / hide so zero data or camera movement is lost
  useEffect(() => {
    const flushAll = () => {
      if (!isRoomClientModeRef.current) {
        saveLocalExpeditionSync(localDataRef.current);
      }
      saveSessionStateSync(sessionRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushAll();
      }
    };
    window.addEventListener('pagehide', flushAll);
    window.addEventListener('beforeunload', flushAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushAll);
      window.removeEventListener('beforeunload', flushAll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const worldFiltered = useMemo(
    () =>
      buildWorldFilteredTopology(
        rawZones,
        portals,
        worldJumpFilter,
        nowMs,
        huntFilter,
        activeJumpZoneId,
        { masterSeparateOverlaps: true }
      ),
    [rawZones, portals, worldJumpFilter, nowMs, huntFilter, activeJumpZoneId]
  );

  const zones = useMemo(
    () =>
      worldFiltered.effectiveZones.map((z) => {
        const override = dragOverrides[z.id];
        return override ? { ...z, x: override.x, y: override.y } : z;
      }),
    [worldFiltered.effectiveZones, dragOverrides]
  );

  const effectivePortals = worldFiltered.effectivePortals;

  const originZoneToGroup = useMemo(() => {
    const map = new Map<string, ZoneGroup>();
    for (const grp of worldFiltered.originGroups) {
      for (const z of grp.zones) {
        map.set(z.id, grp);
      }
    }
    return map;
  }, [worldFiltered.originGroups]);

  const plottedPortalIds = useMemo(() => {
    if (!activeRoute?.found) return new Set<string>();
    return new Set(activeRoute.steps.map((s) => s.portal.id));
  }, [activeRoute]);

  const { groups, zoneToGroup } = useMemo(
    () => computeZoneGroups(zones, effectivePortals, nowMs, huntFilter),
    [zones, effectivePortals, nowMs, huntFilter]
  );

  const worldBridgeCount = useMemo(
    () => (groups.length >= 2 ? findGroupWorldBridges(groups, zones, 6).length : 0),
    [groups, zones]
  );

  const currentActiveGroup = useMemo(() => {
    if (groups.length === 0) return null;
    if (activeJumpZoneId) {
      const found = zoneToGroup.get(activeJumpZoneId);
      if (found) return found;
    }
    return groups[0];
  }, [groups, zoneToGroup, activeJumpZoneId]);

  const rotationAnchor = useMemo(
    () =>
      resolveRotationStartZone(
        zones,
        currentActiveGroup?.zones,
        playerZoneId,
        selectedZoneId
      ),
    [zones, currentActiveGroup?.zones, playerZoneId, selectedZoneId]
  );

  const goldRotationPlan = useMemo(
    () =>
      computeBestGoldRotation(
        zones,
        effectivePortals,
        rotationAnchor.startZone?.id ?? null,
        nowMs,
        {
          targetCount: rotationTargetCount,
          skipHostiles,
          includeWaiting: rotationIncludeWaiting,
          excludedZoneIds: excludedRotationZoneIds,
        }
      ),
    [
      zones,
      effectivePortals,
      rotationAnchor.startZone?.id,
      nowMs,
      rotationTargetCount,
      skipHostiles,
      rotationIncludeWaiting,
      excludedRotationZoneIds,
    ]
  );

  const activeChestTimerCount = useMemo(() => {
    let count = standaloneChestTimers.length;
    for (const z of rawZones) {
      count += (z.features?.chestTimers ?? []).filter((t) => t.clearedAtMs > 0).length;
    }
    return count;
  }, [rawZones, standaloneChestTimers]);

  // Play subtle audio chime when any tracked chest respawn window freshly opens
  useEffect(() => {
    const triggeredLabels: string[] = [];

    for (const z of rawZones) {
      for (const ct of z.features?.chestTimers ?? []) {
        if (!ct.clearedAtMs) continue;
        const ev = evaluateChestTimer(ct.kind, ct.clearedAtMs, nowMs);
        const key = `z-${z.id}-${ct.id}@${ct.clearedAtMs}`;
        if (
          nowMs >= ev.windowOpenAtMs &&
          nowMs - ev.windowOpenAtMs <= 20_000 &&
          !chimedKeysRef.current.has(key)
        ) {
          chimedKeysRef.current.add(key);
          triggeredLabels.push(`${z.name} (${ct.label || ev.spec.shortLabel})`);
        }
      }
    }

    for (const st of standaloneChestTimers) {
      const ev = evaluateChestTimer(st.kind, st.clearedAtMs, nowMs);
      const key = `s-${st.id}@${st.clearedAtMs}`;
      if (
        nowMs >= ev.windowOpenAtMs &&
        nowMs - ev.windowOpenAtMs <= 20_000 &&
        !chimedKeysRef.current.has(key)
      ) {
        chimedKeysRef.current.add(key);
        triggeredLabels.push(`${st.zoneName} (${ev.spec.shortLabel})`);
      }
    }

    if (triggeredLabels.length > 0) {
      if (chimedKeysRef.current.size > 500) {
        chimedKeysRef.current.clear();
      }
      if (soundEnabled) {
        playWindowOpenChime();
      }
      setPingToast(`🔔 Respawn window OPEN: ${triggeredLabels[0]}`);
      if (pingToastTimerRef.current !== null) {
        window.clearTimeout(pingToastTimerRef.current);
      }
      pingToastTimerRef.current = window.setTimeout(() => setPingToast(null), 4200);
    }
  }, [rawZones, standaloneChestTimers, nowMs, soundEnabled]);

  // Automatically delete expired portal links and any non-home maps left disconnected
  useEffect(() => {
    if (portals.length === 0) return;

    const activeInFlightIds = new Set<string>();
    for (const [zid, untilMs] of inFlightZoneIdsRef.current.entries()) {
      if (untilMs > nowMs) {
        activeInFlightIds.add(zid);
      } else {
        inFlightZoneIdsRef.current.delete(zid);
      }
    }

    const cleanup = computeExpiredPortalCleanup(
      rawZones,
      portals,
      nowMs,
      expiringPortalIdsRef.current,
      activeInFlightIds
    );
    const ownedExpiredPortalIds = cleanup.expiredPortalIds;
    if (ownedExpiredPortalIds.length === 0) return;

    const expiredSet = new Set(ownedExpiredPortalIds);
    const orphanSet = new Set(cleanup.orphanZoneIds);

    // Smart Mix Cleanup Rule: when an Ava portal expires and leaves isolated World-only
    // islands or dead BZ/Royal pass-through tails, prune those bridge maps automatically.
    let deadBridgeMapCount = 0;
    if (autoPruneDeadBridges) {
      const remainingPortals = portals.filter((p) => !expiredSet.has(p.id));
      const remainingZones = rawZones.filter((z) => !orphanSet.has(z.id));
      const protectedIds = new Set<string>([
        ...activeInFlightIds,
        ...soloActiveProtectedIdsRef.current,
      ]);
      if (playerZoneId) protectedIds.add(playerZoneId);
      const deadPlan = findUnneededWorldBridgeCleanup(remainingZones, remainingPortals, {
        protectedZoneIds: protectedIds,
        includeWorldHubs: false,
      });
      deadBridgeMapCount = deadPlan.removeZoneIds.length;
      for (const pid of deadPlan.removePortalIds) {
        expiredSet.add(pid);
      }
      for (const zid of deadPlan.removeZoneIds) {
        orphanSet.add(zid);
      }
    }

    const allDeletePortalIds = Array.from(expiredSet);
    const allOrphanZoneIds = Array.from(orphanSet);

    for (const pid of allDeletePortalIds) {
      expiringPortalIdsRef.current.add(pid);
    }
    for (const oid of allOrphanZoneIds) {
      soloActiveProtectedIdsRef.current.delete(oid);
    }

    if (selectedPortalId && expiredSet.has(selectedPortalId)) {
      setSelectedPortalId(null);
    }
    if (relinkPortalState && expiredSet.has(relinkPortalState.portalId)) {
      setRelinkPortalState(null);
    }
    if (selectedZoneId && orphanSet.has(selectedZoneId)) {
      setSelectedZoneId(null);
    }
    if (playerZoneId && orphanSet.has(playerZoneId)) {
      setPlayerZoneId(null);
    }
    if (activeJumpZoneId && orphanSet.has(activeJumpZoneId)) {
      setActiveJumpZoneId(null);
    }
    if (relinkOrphanCleanup && orphanSet.has(relinkOrphanCleanup.id)) {
      setRelinkOrphanCleanup(null);
    }
    if (
      activeRoute?.found &&
      (activeRoute.steps.some(
        (s) =>
          expiredSet.has(s.portal.id) ||
          orphanSet.has(s.fromZone.id) ||
          orphanSet.has(s.toZone.id)
      ) ||
        (activeRoute.targetZone && orphanSet.has(activeRoute.targetZone.id)))
    ) {
      pendingRouteRestoreRef.current = null;
      setActiveRoute(null);
    }

    const restoredPortalsForUndo = portals
      .filter((p) => expiredSet.has(p.id))
      .map((p) => ({
        ...p,
        expiresAtMs: Math.max(p.expiresAtMs, nowMs + 2 * 3600_000),
      }));
    const deletedZonesForUndo = rawZones.filter((z) => orphanSet.has(z.id));
    const expiredRawPortals = portals.filter((p) => expiredSet.has(p.id));
    recordMirrorDeletions(deletedZonesForUndo, expiredRawPortals, rawZones, nowMs);

    setLocalData((prev) => ({
      ...prev,
      portals: prev.portals.filter((p) => !expiredSet.has(p.id)),
      zones: prev.zones.filter((z) => !orphanSet.has(z.id)),
    }));
    if (restoredPortalsForUndo.length > 0 || deletedZonesForUndo.length > 0) {
      setLastDeletedSnapshot({
        label: 'expired links',
        zones: deletedZonesForUndo,
        portals: restoredPortalsForUndo,
      });
    }
    const linkCount = ownedExpiredPortalIds.length;
    const mapCount = allOrphanZoneIds.length;
    setStatusNotice(
      `⏱️ Auto-deleted ${linkCount} expired link${linkCount === 1 ? '' : 's'}${
        mapCount > 0
          ? ` (+ ${mapCount} closed/dead ${
              deadBridgeMapCount > 0 ? 'bridge ' : ''
            }map${mapCount === 1 ? '' : 's'})`
          : ''
      }.`
    );

    for (const pid of allDeletePortalIds) {
      expiringPortalIdsRef.current.delete(pid);
    }
  }, [
    rawZones,
    portals,
    nowMs,
    autoPruneDeadBridges,
    selectedPortalId,
    relinkPortalState,
    selectedZoneId,
    playerZoneId,
    activeJumpZoneId,
    relinkOrphanCleanup,
    activeRoute,
  ]);

  // Automatically delete any 1-map Jump Group whose only map is NOT marked as Home
  // (keeps a newly created or un-homed 1-map group ONLY while it stays Active; deletes it as soon as you switch Active to another group)
  useEffect(() => {
    if (rawZones.length === 0) return;

    soloActiveProtectedIdsRef.current = pruneSoloActiveProtectedIds(
      soloActiveProtectedIdsRef.current,
      rawZones,
      portals,
      currentActiveGroup?.zoneIds ?? null
    );

    const skipIds = new Set<string>([
      ...deletingSoloZoneIdsRef.current,
      ...soloActiveProtectedIdsRef.current,
    ]);
    for (const [zid, untilMs] of inFlightZoneIdsRef.current.entries()) {
      if (untilMs > nowMs) {
        skipIds.add(zid);
      } else {
        inFlightZoneIdsRef.current.delete(zid);
      }
    }
    if (relinkPortalState) {
      const rp = portals.find((p) => p.id === relinkPortalState.portalId);
      if (rp) {
        skipIds.add(rp.fromZoneId);
        skipIds.add(rp.toZoneId);
      }
    }
    // Protect single-map zones synced from live team rooms (server strips room isHome flag)
    if (!isRoomClientMode && latestRemoteMirrorRef.current?.peers) {
      const liveRoomCanons = new Set<string>();
      for (const peer of latestRemoteMirrorRef.current.peers) {
        if (!peer.clientId?.startsWith('room:') || !Array.isArray(peer.zones)) continue;
        for (const pz of peer.zones) {
          const c = canonicalZoneKey(pz.name);
          if (c) liveRoomCanons.add(c);
        }
      }
      if (liveRoomCanons.size > 0) {
        for (const z of rawZones) {
          const c = canonicalZoneKey(z.name);
          if (c && liveRoomCanons.has(c)) {
            skipIds.add(z.id);
          }
        }
      }
    }

    const soloNonHome = findSoloNonHomeZones(rawZones, portals, skipIds);
    if (soloNonHome.length === 0) return;

    const soloIds = soloNonHome.map((z) => z.id);
    const soloSet = new Set(soloIds);
    for (const zid of soloIds) {
      deletingSoloZoneIdsRef.current.add(zid);
    }

    if (selectedZoneId && soloSet.has(selectedZoneId)) {
      setSelectedZoneId(null);
    }
    if (playerZoneId && soloSet.has(playerZoneId)) {
      setPlayerZoneId(null);
    }
    if (activeJumpZoneId && soloSet.has(activeJumpZoneId)) {
      setActiveJumpZoneId(null);
    }
    if (relinkOrphanCleanup && soloSet.has(relinkOrphanCleanup.id)) {
      setRelinkOrphanCleanup(null);
    }
    if (
      activeRoute?.found &&
      (activeRoute.steps.some(
        (s) => soloSet.has(s.fromZone.id) || soloSet.has(s.toZone.id)
      ) ||
        (activeRoute.targetZone && soloSet.has(activeRoute.targetZone.id)))
    ) {
      pendingRouteRestoreRef.current = null;
      setActiveRoute(null);
    }

    recordMirrorDeletions(soloNonHome, [], rawZones, nowMs);
    setLocalData((prev) => ({
      ...prev,
      zones: prev.zones.filter((z) => !soloSet.has(z.id)),
    }));
    const names = soloNonHome.map((z) => z.name).join(', ');
    setStatusNotice(`🧹 Auto-deleted 1-map non-home group: ${names}`);
    for (const zid of soloIds) {
      deletingSoloZoneIdsRef.current.delete(zid);
    }
  }, [
    rawZones,
    portals,
    currentActiveGroup,
    nowMs,
    relinkPortalState,
    selectedZoneId,
    playerZoneId,
    activeJumpZoneId,
    relinkOrphanCleanup,
    activeRoute,
    recordMirrorDeletions,
  ]);

  const isIsolating = groups.length > 1 && isolateActiveJump && Boolean(currentActiveGroup);

  const visibleGroups = useMemo(() => {
    if (!isIsolating || !currentActiveGroup) return groups;
    return [currentActiveGroup];
  }, [isIsolating, currentActiveGroup, groups]);

  const activeGroupMemberKey = currentActiveGroup
    ? Array.from(currentActiveGroup.zoneIds).sort().join('\0')
    : '';
  const activeGroupZoneIdSet = useMemo(
    () => (activeGroupMemberKey ? new Set(activeGroupMemberKey.split('\0')) : null),
    [activeGroupMemberKey]
  );

  const visibleZones = useMemo(() => {
    if (!isIsolating || !activeGroupZoneIdSet) return zones;
    return zones.filter((z) => activeGroupZoneIdSet.has(z.id));
  }, [isIsolating, activeGroupZoneIdSet, zones]);

  const visiblePortals = useMemo(() => {
    if (!isIsolating || !activeGroupZoneIdSet) return effectivePortals;
    return effectivePortals.filter(
      (p) =>
        activeGroupZoneIdSet.has(p.fromZoneId) &&
        activeGroupZoneIdSet.has(p.toZoneId)
    );
  }, [isIsolating, activeGroupZoneIdSet, effectivePortals]);

  const fitView = useCallback(
    (targetZones = visibleZones) => {
      const el = containerRef.current;
      if (!el || targetZones.length === 0) return;
      const rect = el.getBoundingClientRect();
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const z of targetZones) {
        const half = getZoneWorldSize(z) / 2 + 40;
        minX = Math.min(minX, z.x - half);
        minY = Math.min(minY, z.y - half);
        maxX = Math.max(maxX, z.x + half);
        maxY = Math.max(maxY, z.y + half);
      }

      const contentW = Math.max(300, maxX - minX);
      const contentH = Math.max(300, maxY - minY);
      const pad = 95;
      const scale = Math.max(
        0.25,
        Math.min(
          1.05,
          Math.min((rect.width - pad * 2) / contentW, (rect.height - pad * 2) / contentH)
        )
      );
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setPanZoom({
        scale,
        x: rect.width / 2 - cx * scale,
        y: rect.height / 2 - cy * scale,
      });
    },
    [visibleZones]
  );

  // Restore saved route once zones & portals finish loading
  useEffect(() => {
    const pending = pendingRouteRestoreRef.current;
    if (!pending || activeRoute?.found || rawZones.length === 0) return;
    const hasFrom = rawZones.some((z) => z.id === pending.fromZoneId);
    const hasTo = rawZones.some((z) => z.id === pending.toZoneId);
    if (!hasFrom || !hasTo) {
      pendingRouteRestoreRef.current = null;
      return;
    }
    const restored = findShortestRoadPath(
      rawZones,
      portals,
      pending.fromZoneId,
      pending.toZoneId,
      0,
      Date.now()
    );
    if (restored.found) {
      setActiveRoute(restored);
    }
    pendingRouteRestoreRef.current = null;
  }, [rawZones, portals, activeRoute?.found]);

  useEffect(() => {
    if (!hasFittedOnce.current && zones.length > 0 && containerRef.current) {
      hasFittedOnce.current = true;
      fitView(visibleZones);
    }
  }, [zones, visibleZones, fitView]);

  useEffect(() => {
    if (!pendingFilterFitRef.current || visibleZones.length === 0) return;
    pendingFilterFitRef.current = false;
    fitView(visibleZones);
  }, [worldJumpFilter, isolateActiveJump, visibleZones, fitView]);

  // Automatically focus & pan to a newly created zone/jump once it resolves in state
  useEffect(() => {
    if (!pendingPanZoneId) return;
    const z = zones.find((item) => item.id === pendingPanZoneId.zoneId);
    const grp = zoneToGroup.get(pendingPanZoneId.zoneId);
    if (!z || !grp) return;

    setActiveJumpZoneId(z.id);
    setSelectedZoneId(z.id);
    setPingedZoneId(z.id);
    window.setTimeout(() => setPingedZoneId((p) => (p === z.id ? null : p)), 1800);

    if (pendingPanZoneId.fitGroup) {
      fitView(grp.zones);
    } else {
      const el = containerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const targetScale = Math.max(0.72, Math.min(1.05, panZoom.scale));
        setPanZoom({
          scale: targetScale,
          x: rect.width / 2 - z.x * targetScale,
          y: rect.height / 2 - z.y * targetScale,
        });
      }
    }
    setPendingPanZoneId(null);
  }, [pendingPanZoneId, zones, zoneToGroup, fitView, panZoom.scale]);

  const fitGroupView = useCallback(
    (group: ZoneGroup) => {
      const focusZone = group.homeZone ?? group.zones[0] ?? null;
      setActiveJumpZoneId(focusZone?.id ?? null);
      fitView(group.zones);
      if (focusZone) setSelectedZoneId(focusZone.id);
    },
    [fitView]
  );

  const persistZonePositionBatch = useCallback(
    async (
      moves: Array<{ zoneId: string; x: number; y: number }>,
      _rawById?: Map<string, MappedZone>
    ) => {
      if (moves.length === 0) return;
      const moveMap = new Map(moves.map((m) => [m.zoneId, { x: m.x, y: m.y }]));
      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones.map((z) => {
          const next = moveMap.get(z.id);
          return next ? { ...z, x: next.x, y: next.y } : z;
        }),
      }));
    },
    []
  );

  const handleTidyGroups = useCallback(
    async (opts?: { preserveOrder?: boolean; keepAnchor?: boolean; silent?: boolean }) => {
      const rawById = new Map(rawZones.map((z) => [z.id, z]));
      const moves = computeBestAutoOrganizePositions(rawZones, portals, {
        preserveOrderFromCoords: Boolean(opts?.preserveOrder),
        keepSingleGroupAnchor: Boolean(opts?.keepAnchor),
        preferredAnchorZoneId: activeJumpZoneId,
      });
      if (moves.length === 0) {
        if (!opts?.silent) {
          fitView(visibleZones);
          setStatusNotice('Maps are already cleanly organized.');
        }
        return;
      }

      if (!opts?.silent) {
        setLastDeletedSnapshot(null);
        setLastOrganizedSnapshot({
          coords: moves
            .map((m) => {
              const cur = rawById.get(m.zoneId);
              return cur ? { id: cur.id, x: cur.x, y: cur.y } : null;
            })
            .filter((item): item is { id: string; x: number; y: number } => Boolean(item)),
        });
      }

      reconcilingAutoLayoutRef.current = true;
      try {
        await persistZonePositionBatch(moves, rawById);
      } finally {
        reconcilingAutoLayoutRef.current = false;
      }

      if (!opts?.silent) {
        const moveMap = new Map(moves.map((m) => [m.zoneId, { x: m.x, y: m.y }]));
        const nextVisible = visibleZones.map((z) => {
          const vDelta = worldFiltered.virtualDeltaByZoneId.get(z.id);
          const next = moveMap.get(z.id);
          return next
            ? { ...z, x: next.x + (vDelta?.dx ?? 0), y: next.y + (vDelta?.dy ?? 0) }
            : z;
        });
        pendingFilterFitRef.current = true;
        fitView(nextVisible);
        setStatusNotice(`Organized ${moves.length} map${moves.length === 1 ? '' : 's'} into clean branches.`);
      }
    },
    [
      rawZones,
      portals,
      activeJumpZoneId,
      persistZonePositionBatch,
      fitView,
      visibleZones,
      worldFiltered.virtualDeltaByZoneId,
    ]
  );

  const handleUndoOrganize = useCallback(async () => {
    if (!lastOrganizedSnapshot) return;
    const rawById = new Map(rawZones.map((z) => [z.id, z]));
    const moves = lastOrganizedSnapshot.coords.map((c) => ({ zoneId: c.id, x: c.x, y: c.y }));
    setLastOrganizedSnapshot(null);
    setStatusNotice(null);
    if (moves.length === 0) return;
    reconcilingAutoLayoutRef.current = true;
    try {
      await persistZonePositionBatch(moves, rawById);
    } finally {
      reconcilingAutoLayoutRef.current = false;
    }
    pendingFilterFitRef.current = true;
  }, [lastOrganizedSnapshot, rawZones, persistZonePositionBatch]);

  const handleToggleAutoOrganizeMaps = useCallback(() => {
    setAutoOrganizeMaps((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => {
          void handleTidyGroups({ preserveOrder: true, keepAnchor: true, silent: true });
        }, 20);
        setStatusNotice('Auto-Fix Layout ON — maps snap cleanly whenever moved or added.');
      } else {
        setStatusNotice('Auto-Fix Layout OFF — free manual placement.');
      }
      return next;
    });
  }, [handleTidyGroups]);

  // Live Auto-Fix Guard: whenever Auto-Fix is ON and topology changes or diamonds overlap,
  // automatically settle positions cleanly without infinite loops.
  useEffect(() => {
    if (!autoOrganizeMaps || rawZones.length < 2) return;
    if (nodeDragRef.current || reconcilingAutoLayoutRef.current) return;

    let hasOverlap = false;
    for (let i = 0; i < rawZones.length && !hasOverlap; i++) {
      for (let j = i + 1; j < rawZones.length; j++) {
        const a = rawZones[i];
        const b = rawZones[j];
        const minClear = (getZoneNodeSize(a) + getZoneNodeSize(b)) / 2 + 35;
        if (Math.hypot(a.x - b.x, a.y - b.y) < minClear) {
          hasOverlap = true;
          break;
        }
      }
    }

    const topoSig = `${rawZones
      .map((z) => z.id)
      .sort()
      .join(',')}|${portals
      .map((p) => `${p.fromZoneId}-${p.toZoneId}`)
      .sort()
      .join(',')}`;

    if (lastHandledAutoTopoRef.current === null) {
      lastHandledAutoTopoRef.current = topoSig;
      if (!hasOverlap) return;
    }

    const topoChanged = lastHandledAutoTopoRef.current !== topoSig;
    if (!topoChanged && !hasOverlap) return;

    const fullSig = `${topoSig}#${rawZones
      .map((z) => `${z.id}:${Math.round(z.x / 10)},${Math.round(z.y / 10)}`)
      .sort()
      .join(';')}`;
    if (attemptedAutoSigRef.current === fullSig) return;

    const timerId = window.setTimeout(() => {
      if (nodeDragRef.current || reconcilingAutoLayoutRef.current) return;
      lastHandledAutoTopoRef.current = topoSig;
      attemptedAutoSigRef.current = fullSig;
      void handleTidyGroups({ preserveOrder: true, keepAnchor: true, silent: true });
    }, 180);

    return () => window.clearTimeout(timerId);
  }, [autoOrganizeMaps, rawZones, portals, handleTidyGroups]);

  const panToZone = useCallback(
    (zoneId: string) => {
      const z = zones.find((item) => item.id === zoneId);
      const el = containerRef.current;
      if (!z || !el) return;
      setActiveJumpZoneId(zoneId);
      const rect = el.getBoundingClientRect();
      const targetScale = Math.max(0.76, Math.min(1.05, panZoom.scale));
      setPanZoom({
        scale: targetScale,
        x: rect.width / 2 - z.x * targetScale,
        y: rect.height / 2 - z.y * targetScale,
      });
      setSelectedZoneId(zoneId);
      setPingedZoneId(zoneId);
      window.setTimeout(() => setPingedZoneId((p) => (p === zoneId ? null : p)), 1800);
    },
    [zones, panZoom.scale]
  );

  // Auto-clear character location if that map no longer exists in active view
  useEffect(() => {
    if (idbRecoveryPendingRef.current || !playerZoneId) return;
    if (!zones.some((z) => z.id === playerZoneId)) {
      setPlayerZoneId(null);
    }
  }, [zones, playerZoneId]);

  const handleSetPlayerZone = useCallback(
    (zoneId: string | null, opts?: { toggle?: boolean }) => {
      if (!zoneId || (opts?.toggle && playerZoneId === zoneId)) {
        setPlayerZoneId(null);
        setStatusNotice('Cleared character location marker.');
        return;
      }
      const z = zones.find((item) => item.id === zoneId);
      if (!z) return;
      setPlayerZoneId(zoneId);
      setSelectedZoneId(zoneId);
      setActiveJumpZoneId(zoneId);
      setPingedZoneId(zoneId);
      window.setTimeout(() => setPingedZoneId((p) => (p === zoneId ? null : p)), 1800);
      setStatusNotice(`🧭 Character here: ${z.name}`);
    },
    [playerZoneId, zones]
  );

  const handleJumpToPlayer = useCallback(() => {
    if (!playerZoneId) return;
    const z = zones.find((item) => item.id === playerZoneId);
    if (!z) {
      setPlayerZoneId(null);
      return;
    }
    panToZone(z.id);
  }, [playerZoneId, zones, panToZone]);

  // Quick Keyboard Shortcuts: M = put character on selected map, J = jump to character
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (activeOverlay !== 'none' || connectModal.open || worldBridgeOpen || pendingDeleteGroup || resetAllConfirmOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'm' && selectedZoneId) {
        e.preventDefault();
        handleSetPlayerZone(selectedZoneId, { toggle: true });
      } else if (key === 'j' && playerZoneId) {
        e.preventDefault();
        handleJumpToPlayer();
      } else if (key === 'o' && e.shiftKey) {
        e.preventDefault();
        void handleTidyGroups();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeOverlay,
    connectModal.open,
    worldBridgeOpen,
    pendingDeleteGroup,
    resetAllConfirmOpen,
    selectedZoneId,
    playerZoneId,
    handleSetPlayerZone,
    handleJumpToPlayer,
    handleTidyGroups,
  ]);

  const relinkPortalLabel = useMemo(() => {
    if (!relinkPortalState) return null;
    const p = portals.find((item) => item.id === relinkPortalState.portalId);
    if (!p) return 'endpoint';
    const zId = relinkPortalState.end === 'from' ? p.fromZoneId : p.toZoneId;
    return zones.find((z) => z.id === zId)?.name ?? 'map';
  }, [relinkPortalState, portals, zones]);

  // Move Zone Persistence (with Auto-Fix Layout when enabled)
  const commitMoveZone = useCallback(
    async (zoneId: string, x: number, y: number) => {
      const rawById = new Map(rawZones.map((z) => [z.id, z]));
      if (autoOrganizeMaps && rawZones.length >= 2) {
        const optimisticZones = rawZones.map((z) => (z.id === zoneId ? { ...z, x, y } : z));
        const autoMoves = computeBestAutoOrganizePositions(optimisticZones, portals, {
          preserveOrderFromCoords: true,
          keepSingleGroupAnchor: true,
          preferredAnchorZoneId: activeJumpZoneId,
        });
        const autoMap = new Map(autoMoves.map((m) => [m.zoneId, { x: m.x, y: m.y }]));
        const finalMoves: Array<{ zoneId: string; x: number; y: number }> = [];

        for (const z of optimisticZones) {
          const orig = rawById.get(z.id);
          if (!orig) continue;
          const target = autoMap.get(z.id) ?? { x: z.x, y: z.y };
          if (Math.hypot(target.x - orig.x, target.y - orig.y) >= 2) {
            finalMoves.push({ zoneId: z.id, x: target.x, y: target.y });
          }
        }

        if (finalMoves.length > 0) {
          reconcilingAutoLayoutRef.current = true;
          try {
            await persistZonePositionBatch(finalMoves, rawById);
          } finally {
            reconcilingAutoLayoutRef.current = false;
          }
          return;
        }
      }

      await persistZonePositionBatch([{ zoneId, x, y }], rawById);
    },
    [rawZones, autoOrganizeMaps, portals, activeJumpZoneId, persistZonePositionBatch]
  );

  // Update Zone Details / Features
  const handleUpdateZoneDetails = useCallback(
    async (
      zoneId: string,
      updates: {
        chestStatus: ChestStatus;
        respawnMins: number;
        chestRespawnMsOverride?: number;
        powerCore: PowerCoreType;
        crystalCreature: boolean;
        redsCount: number;
        notes: string;
        rotation?: number;
        isHome?: boolean;
        features?: ZoneFeatures;
      },
      logAction?: 'chest_cleared' | 'chest_available' | 'pvp_spotted'
    ) => {
      const zone = rawZones.find((z) => z.id === zoneId);

      const respawnMs =
        updates.chestRespawnMsOverride !== undefined
          ? updates.chestRespawnMsOverride
          : updates.chestStatus === 'respawning' && updates.respawnMins > 0
          ? Date.now() + updates.respawnMins * 60000
          : 0;

      if (updates.isHome === true) {
        soloActiveProtectedIdsRef.current.clear();
      } else if (updates.isHome === false) {
        const hasAnyPortal = portals.some(
          (p) => p.fromZoneId === zoneId || p.toZoneId === zoneId
        );
        if (!hasAnyPortal && currentActiveGroup?.zoneIds.has(zoneId)) {
          soloActiveProtectedIdsRef.current.add(zoneId);
        } else {
          soloActiveProtectedIdsRef.current.delete(zoneId);
        }
      }

      const targetCanon = zone ? canonicalZoneKey(zone.name) : '';
      const nowStamp = Date.now();
      const baseFeatures: ZoneFeatures | undefined =
        updates.features !== undefined || zone?.features !== undefined
          ? {
              ...(zone?.features ?? {}),
              ...(updates.features ?? {}),
              intelUpdatedAt: nowStamp,
              lastUpdatedAt: nowStamp,
            }
          : { intelUpdatedAt: nowStamp, lastUpdatedAt: nowStamp };

      const editableSameMapSiblings = targetCanon
        ? rawZones.filter(
            (other) => other.id !== zoneId && canonicalZoneKey(other.name) === targetCanon
          )
        : [];

      const siblingIds = new Set(editableSameMapSiblings.map((s) => s.id));
      setLocalData((prev) => {
        const nextZones = prev.zones.map((z) => {
          if (z.id === zoneId) {
            return {
              ...z,
              chestStatus: updates.chestStatus,
              chestRespawnMs: respawnMs,
              powerCore: updates.powerCore,
              crystalCreature: updates.crystalCreature,
              redsCount: updates.redsCount,
              notes: updates.notes,
              rotation: updates.rotation !== undefined ? updates.rotation : z.rotation,
              isHome: updates.isHome !== undefined ? updates.isHome : z.isHome,
              features: baseFeatures,
            };
          }
          if (siblingIds.has(z.id)) {
            return {
              ...z,
              chestStatus: updates.chestStatus,
              chestRespawnMs: respawnMs,
              powerCore: updates.powerCore,
              crystalCreature: updates.crystalCreature,
              redsCount: updates.redsCount,
              notes: updates.notes,
              features: baseFeatures,
            };
          }
          if (updates.isHome && z.isHome) {
            return { ...z, isHome: false };
          }
          return z;
        });
        const nextLogs =
          logAction && zone
            ? [
                {
                  id: makeSafeId('log'),
                  zoneId,
                  zoneName: zone.name,
                  action: logAction,
                  note:
                    logAction === 'chest_cleared'
                      ? `Chest cleared; respawn set to ${updates.respawnMins}m`
                      : logAction === 'pvp_spotted'
                      ? `PvP / ${updates.redsCount} reds spotted`
                      : 'Chest marked ready / available',
                  scoutName: 'Local Scout',
                  createdBy: 'local-scout',
                  createdAtMs: Date.now(),
                },
                ...prev.logs,
              ]
            : prev.logs;
        return { ...prev, zones: nextZones, logs: nextLogs };
      });
    },
    [rawZones, portals, currentActiveGroup]
  );

  const handleToggleGroupHome = useCallback(
    async (group: ZoneGroup) => {
      if (group.zones.length === 0) return;

      const ownHomeZones = group.zones.filter((z) => z.isHome);
      if (ownHomeZones.length > 0) {
        const isOneMapActive =
          group.zones.length === 1 && currentActiveGroup?.id === group.id;
        if (isOneMapActive) {
          soloActiveProtectedIdsRef.current.add(group.zones[0].id);
        } else {
          for (const z of group.zones) {
            soloActiveProtectedIdsRef.current.delete(z.id);
          }
        }

        const homeIdSet = new Set(ownHomeZones.map((hz) => hz.id));
        const homeOffStamp = Date.now();
        setLocalData((prev) => ({
          ...prev,
          zones: prev.zones.map((z) =>
            homeIdSet.has(z.id)
              ? {
                  ...z,
                  isHome: false,
                  features: { ...(z.features ?? {}), lastUpdatedAt: homeOffStamp },
                }
              : z
          ),
        }));

        setStatusNotice(
          isOneMapActive
            ? `Home OFF in ${group.label} — kept while active, auto-deletes when you switch.`
            : `Deactivated Home in ${group.label}.`
        );
        return;
      }

      const candidate =
        (selectedZoneId ? group.zones.find((z) => z.id === selectedZoneId) : undefined) ??
        group.zones.find(
          (z) =>
            z.zoneKind === 'portal_city' ||
            z.zoneKind === 'rest' ||
            z.tier === 'Royal' ||
            z.tier === 'Brecilien' ||
            z.tier === 'BZ'
        ) ??
        group.zones[0];
      if (!candidate) return;

      soloActiveProtectedIdsRef.current.clear();
      setActiveJumpZoneId(candidate.id);
      setSelectedZoneId(candidate.id);
      await handleUpdateZoneDetails(candidate.id, {
        chestStatus: candidate.chestStatus,
        respawnMins: 0,
        chestRespawnMsOverride: candidate.chestRespawnMs,
        powerCore: candidate.powerCore,
        crystalCreature: candidate.crystalCreature,
        redsCount: candidate.redsCount,
        notes: candidate.notes,
        rotation: candidate.rotation,
        isHome: true,
        features: candidate.features,
      });
      setStatusNotice(`🏠 Active Home switched to ${group.label}: ${candidate.name}`);
    },
    [currentActiveGroup, selectedZoneId, handleUpdateZoneDetails]
  );

  const commitZoneChestTimers = useCallback(
    async (
      zone: MappedZone,
      nextEntries: ChestTimerEntry[],
      logAction: 'chest_cleared' | 'chest_available'
    ) => {
      const compacted = compactChestTimersForSave(nextEntries);
      const now = Date.now();
      const evals = compacted.map((e) => evaluateChestTimer(e.kind, e.clearedAtMs, now));
      const futureOpens = evals.map((ev) => ev.windowOpenAtMs).filter((t) => t > now);
      const soonestTarget = futureOpens.length > 0 ? Math.min(...futureOpens) : 0;
      const anyOpenNow = evals.some((ev) => ev.stage === 'window_open');
      const nextStatus: ChestStatus =
        compacted.length === 0 || anyOpenNow
          ? 'available'
          : futureOpens.length > 0
          ? 'respawning'
          : 'available';

      await handleUpdateZoneDetails(
        zone.id,
        {
          chestStatus: nextStatus,
          respawnMins:
            soonestTarget > now ? Math.max(1, Math.ceil((soonestTarget - now) / 60000)) : 0,
          chestRespawnMsOverride: soonestTarget,
          powerCore: zone.powerCore,
          crystalCreature: zone.crystalCreature,
          redsCount: zone.redsCount,
          notes: zone.notes,
          rotation: zone.rotation,
          isHome: zone.isHome,
          features: {
            ...(zone.features ?? {}),
            chestTimers: compacted,
            timedChest: undefined,
            lastUpdatedAt: now,
          },
        },
        logAction
      );
    },
    [handleUpdateZoneDetails]
  );

  const handleQuickAddChestCleared = useCallback(
    async (payload: { zoneName: string; kind: ChestTimerKind; notes?: string }) => {
      const now = Date.now();
      const canon = canonicalZoneKey(payload.zoneName);
      const matchedZone = canon
        ? rawZones.find((z) => canonicalZoneKey(z.name) === canon)
        : undefined;

      if (matchedZone) {
        const existing = matchedZone.features?.chestTimers ?? [];
        const slots = buildZoneChestSlots(matchedZone, now);
        const targetSlot = slots.find(
          (s) => s.kind === payload.kind && (!s.entry || s.entry.clearedAtMs <= 0)
        );
        const slotId =
          targetSlot?.id ??
          `c-${Date.now().toString(36).slice(-5)}-${Math.random().toString(36).slice(2, 4)}`;
        const slotLabel = targetSlot?.label ?? CHEST_RESPAWN_SPECS[payload.kind].shortLabel;
        const nextEntries: ChestTimerEntry[] = [
          ...existing.filter((e) => e.id !== slotId),
          {
            id: slotId,
            kind: payload.kind,
            label: slotLabel,
            clearedAtMs: now,
            notes: payload.notes,
          },
        ];
        await commitZoneChestTimers(matchedZone, nextEntries, 'chest_cleared');
        setStatusNotice(`Started ${slotLabel} timer in ${matchedZone.name}.`);
        return;
      }

      const id = makeSafeId('chest');
      setStandaloneChestTimers((prev) => [
        {
          id,
          zoneName: payload.zoneName,
          kind: payload.kind,
          clearedAtMs: now,
          notes: payload.notes,
        },
        ...prev,
      ]);
      setStatusNotice(`Started ${CHEST_RESPAWN_SPECS[payload.kind].shortLabel} timer for ${payload.zoneName}.`);
    },
    [rawZones, commitZoneChestTimers]
  );

  const handleRestartZoneChestSlot = useCallback(
    async (
      zoneId: string,
      slotId: string,
      kind: ChestTimerKind,
      label: string,
      notes?: string
    ) => {
      const z = rawZones.find((item) => item.id === zoneId);
      if (!z) return;
      const existing = z.features?.chestTimers ?? [];
      const nextEntries: ChestTimerEntry[] = [
        ...existing.filter((e) => e.id !== slotId),
        { id: slotId, kind, label, clearedAtMs: Date.now(), notes },
      ];
      await commitZoneChestTimers(z, nextEntries, 'chest_cleared');
    },
    [rawZones, commitZoneChestTimers]
  );

  const handleClearZoneChestSlot = useCallback(
    async (zoneId: string, slotId: string) => {
      const z = rawZones.find((item) => item.id === zoneId);
      if (!z) return;
      const existing = z.features?.chestTimers ?? [];
      await commitZoneChestTimers(
        z,
        existing.filter((e) => e.id !== slotId),
        'chest_available'
      );
    },
    [rawZones, commitZoneChestTimers]
  );

  const handleRestartStandaloneChest = useCallback((id: string) => {
    setStandaloneChestTimers((prev) =>
      prev.map((item) => (item.id === id ? { ...item, clearedAtMs: Date.now() } : item))
    );
  }, []);

  const handleDeleteStandaloneChest = useCallback((id: string) => {
    setStandaloneChestTimers((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleDeleteZone = useCallback(
    async (zoneId: string) => {
      const remainingPortals = portals.filter(
        (p) => p.fromZoneId !== zoneId && p.toZoneId !== zoneId
      );
      const hasPortalAfter = new Set<string>();
      for (const p of remainingPortals) {
        hasPortalAfter.add(p.fromZoneId);
        hasPortalAfter.add(p.toZoneId);
      }

      // Auto-remove any non-home zone left disconnected (1-map non-home group)
      const autoPruneIds = rawZones
        .filter((z) => {
          if (z.id === zoneId || z.isHome || hasPortalAfter.has(z.id)) return false;
          return !soloActiveProtectedIdsRef.current.has(z.id);
        })
        .map((z) => z.id);
      const removedZoneSet = new Set([zoneId, ...autoPruneIds]);

      if (autoPruneDeadBridges) {
        const afterPortals = remainingPortals.filter(
          (p) => !removedZoneSet.has(p.fromZoneId) && !removedZoneSet.has(p.toZoneId)
        );
        const afterZones = rawZones.filter((z) => !removedZoneSet.has(z.id));
        const protectedIds = new Set<string>(soloActiveProtectedIdsRef.current);
        if (playerZoneId) protectedIds.add(playerZoneId);
        const deadPlan = findUnneededWorldBridgeCleanup(afterZones, afterPortals, {
          protectedZoneIds: protectedIds,
          includeWorldHubs: false,
        });
        for (const zid of deadPlan.removeZoneIds) {
          removedZoneSet.add(zid);
        }
      }

      for (const rid of removedZoneSet) {
        inFlightZoneIdsRef.current.delete(rid);
        soloActiveProtectedIdsRef.current.delete(rid);
      }
      const deletedZones = rawZones.filter((z) => removedZoneSet.has(z.id));
      const deletedPortals = portals.filter(
        (p) => removedZoneSet.has(p.fromZoneId) || removedZoneSet.has(p.toZoneId)
      );
      recordMirrorDeletions(deletedZones, deletedPortals, rawZones);

      setLastDeletedSnapshot({
        label: deletedZones[0]?.name ?? 'zone',
        zones: deletedZones,
        portals: deletedPortals,
      });

      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones.filter((z) => !removedZoneSet.has(z.id)),
        portals: prev.portals.filter(
          (p) => !removedZoneSet.has(p.fromZoneId) && !removedZoneSet.has(p.toZoneId)
        ),
      }));
      if (selectedZoneId && removedZoneSet.has(selectedZoneId)) {
        setSelectedZoneId(null);
      }
      if (playerZoneId && removedZoneSet.has(playerZoneId)) {
        setPlayerZoneId(null);
      }
      if (activeJumpZoneId && removedZoneSet.has(activeJumpZoneId)) {
        setActiveJumpZoneId(null);
      }
      const extraRemoved = Math.max(0, removedZoneSet.size - 1);
      setStatusNotice(
        extraRemoved > 0
          ? `Removed zone + ${extraRemoved} unconnected map(s).`
          : `Removed ${deletedZones[0]?.name ?? 'zone'}.`
      );
    },
    [
      portals,
      rawZones,
      autoPruneDeadBridges,
      selectedZoneId,
      playerZoneId,
      activeJumpZoneId,
      recordMirrorDeletions,
    ]
  );

  const handleUpdatePortal = useCallback(
    async (
      portalId: string,
      updates: Partial<
        Pick<
          PortalConnection,
          'size' | 'charges' | 'maxCharges' | 'expiresAtMs' | 'fromHandleId' | 'toHandleId'
        >
      >
    ) => {
      const existing = portals.find((p) => p.id === portalId);
      if (!existing) return;
      if (updates.expiresAtMs !== undefined) {
        expiringPortalIdsRef.current.delete(portalId);
      }
      lastOwnEditAtMsRef.current = Date.now();

      setLocalData((prev) => ({
        ...prev,
        portals: prev.portals.map((p) => (p.id === portalId ? { ...p, ...updates } : p)),
      }));
    },
    [portals]
  );

  const handleMovePortal = useCallback(
    async (portalId: string, nextFromZoneId: string, nextToZoneId: string) => {
      const existing = portals.find((p) => p.id === portalId);
      if (!existing) return;
      if (nextFromZoneId === nextToZoneId) return;
      if (
        existing.fromZoneId === nextFromZoneId &&
        existing.toZoneId === nextToZoneId
      ) {
        return;
      }

      const duplicate = portals.find(
        (p) =>
          p.id !== portalId &&
          ((p.fromZoneId === nextFromZoneId && p.toZoneId === nextToZoneId) ||
            (p.fromZoneId === nextToZoneId && p.toZoneId === nextFromZoneId))
      );
      if (duplicate) {
        setRelinkOrphanCleanup(null);
        setLastDeletedSnapshot(null);
        setStatusNotice('A link already exists between those two maps.');
        return;
      }

      const fromZ = rawZones.find((z) => z.id === nextFromZoneId);
      const toZ = rawZones.find((z) => z.id === nextToZoneId);
      if (!fromZ || !toZ) return;

      // Slide separate Jump Group closer if reconnecting across groups
      const fromGroup = zoneToGroup.get(nextFromZoneId);
      const toGroup = zoneToGroup.get(nextToZoneId);
      const mergedGroups = Boolean(fromGroup && toGroup && fromGroup.id !== toGroup.id);
      let shiftMoves: Array<{ zoneId: string; x: number; y: number }> = [];
      if (mergedGroups && fromGroup && toGroup) {
        const moveFrom = fromGroup.zones.length < toGroup.zones.length;
        shiftMoves = moveFrom
          ? computeMergedGroupShift(toZ, fromZ, fromGroup.zones, toGroup.zones)
          : computeMergedGroupShift(fromZ, toZ, toGroup.zones, fromGroup.zones);
      }
      const moveMap = new Map(shiftMoves.map((m) => [m.zoneId, { x: m.x, y: m.y }]));

      // Auto-delete abandoned non-home endpoint if it now has zero connections
      const oldEndId =
        existing.fromZoneId !== nextFromZoneId
          ? existing.fromZoneId
          : existing.toZoneId;
      const remainingOnOld = portals.filter(
        (p) =>
          p.id !== portalId &&
          (p.fromZoneId === oldEndId || p.toZoneId === oldEndId)
      );
      const abandonedZone = rawZones.find((z) => z.id === oldEndId);
      let autoRemovedAbandonedName: string | null = null;
      if (abandonedZone && !abandonedZone.isHome && remainingOnOld.length === 0) {
        inFlightZoneIdsRef.current.delete(abandonedZone.id);
        soloActiveProtectedIdsRef.current.delete(abandonedZone.id);
        autoRemovedAbandonedName = abandonedZone.name;
      }

      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones
          .filter((z) => !autoRemovedAbandonedName || z.id !== abandonedZone?.id)
          .map((z) => {
            const pos = moveMap.get(z.id);
            return pos ? { ...z, x: pos.x, y: pos.y } : z;
          }),
        portals: prev.portals.map((p) =>
          p.id === portalId
            ? { ...p, fromZoneId: nextFromZoneId, toZoneId: nextToZoneId }
            : p
        ),
      }));

      if (autoRemovedAbandonedName && abandonedZone && playerZoneId === abandonedZone.id) {
        setPlayerZoneId(null);
      }
      setRelinkOrphanCleanup(null);

      const movedToName =
        existing.fromZoneId !== nextFromZoneId ? fromZ.name : toZ.name;
      setLastDeletedSnapshot(null);
      setActiveJumpZoneId(nextFromZoneId);
      setSelectedZoneId(
        existing.fromZoneId !== nextFromZoneId ? nextFromZoneId : nextToZoneId
      );
      setStatusNotice(
        autoRemovedAbandonedName
          ? `Moved link to ${movedToName} · auto-deleted 1-map ${autoRemovedAbandonedName}.`
          : `Moved link (timer kept) to ${movedToName}.`
      );
    },
    [portals, rawZones, zoneToGroup, playerZoneId]
  );

  const handleDeletePortal = useCallback(
    async (portalId: string, recursive = false) => {
      const target = portals.find((p) => p.id === portalId);
      if (!target) return;

      const remainingPortals = portals.filter((p) => p.id !== portalId);
      const hasPortalAfter = new Set<string>();
      for (const p of remainingPortals) {
        hasPortalAfter.add(p.fromZoneId);
        hasPortalAfter.add(p.toZoneId);
      }

      // Auto-remove any non-home map left with 0 connections
      const orphanZoneIds = new Set<string>();
      for (const z of rawZones) {
        if (
          !z.isHome &&
          !hasPortalAfter.has(z.id) &&
          !soloActiveProtectedIdsRef.current.has(z.id)
        ) {
          orphanZoneIds.add(z.id);
        }
      }
      if (recursive) {
        const toConnCount = portals.filter(
          (p) => p.fromZoneId === target.toZoneId || p.toZoneId === target.toZoneId
        ).length;
        const toZone = rawZones.find((z) => z.id === target.toZoneId);
        if (toConnCount <= 1 && toZone && !toZone.isHome) {
          orphanZoneIds.add(target.toZoneId);
        }
      }

      const deletePortalIdsSet = new Set<string>([portalId]);
      if (autoPruneDeadBridges) {
        const afterPortals = remainingPortals.filter(
          (p) => !orphanZoneIds.has(p.fromZoneId) && !orphanZoneIds.has(p.toZoneId)
        );
        const afterZones = rawZones.filter((z) => !orphanZoneIds.has(z.id));
        const protectedIds = new Set<string>(soloActiveProtectedIdsRef.current);
        if (playerZoneId) protectedIds.add(playerZoneId);
        const deadPlan = findUnneededWorldBridgeCleanup(afterZones, afterPortals, {
          protectedZoneIds: protectedIds,
          includeWorldHubs: false,
        });
        for (const zid of deadPlan.removeZoneIds) {
          orphanZoneIds.add(zid);
        }
        for (const pid of deadPlan.removePortalIds) {
          deletePortalIdsSet.add(pid);
        }
      }

      for (const oid of orphanZoneIds) {
        inFlightZoneIdsRef.current.delete(oid);
        soloActiveProtectedIdsRef.current.delete(oid);
      }

      const deletedZones = rawZones.filter((z) => orphanZoneIds.has(z.id));
      const deletedPortals = portals.filter(
        (p) =>
          deletePortalIdsSet.has(p.id) ||
          orphanZoneIds.has(p.fromZoneId) ||
          orphanZoneIds.has(p.toZoneId)
      );
      recordMirrorDeletions(deletedZones, deletedPortals, rawZones);
      const allDeletePortalSet = new Set(deletedPortals.map((p) => p.id));
      setLastDeletedSnapshot({
        label: 'link',
        zones: deletedZones,
        portals: deletedPortals,
      });

      setLocalData((prev) => ({
        ...prev,
        portals: prev.portals.filter((p) => !allDeletePortalSet.has(p.id)),
        zones: prev.zones.filter((z) => !orphanZoneIds.has(z.id)),
      }));
      if (selectedPortalId && deletePortalIdsSet.has(selectedPortalId)) {
        setSelectedPortalId(null);
      }
      if (playerZoneId && orphanZoneIds.has(playerZoneId)) {
        setPlayerZoneId(null);
      }
      if (activeJumpZoneId && orphanZoneIds.has(activeJumpZoneId)) {
        setActiveJumpZoneId(null);
      }
      setStatusNotice(
        orphanZoneIds.size > 0
          ? `Removed link + ${orphanZoneIds.size} unconnected map(s).`
          : 'Removed portal link.'
      );
    },
    [
      portals,
      rawZones,
      autoPruneDeadBridges,
      selectedPortalId,
      playerZoneId,
      activeJumpZoneId,
      recordMirrorDeletions,
    ]
  );

  const handleDeleteGroup = useCallback(
    async (group: ZoneGroup) => {
      const realIds = group.zones
        .filter((z) => !isVirtualBridgeZoneId(z.id))
        .map((z) => z.id);
      const dropIds = new Set(realIds);
      if (dropIds.size === 0) {
        setPendingDeleteGroup(null);
        return;
      }

      const deletedZones = rawZones.filter((z) => dropIds.has(z.id));
      const deletedPortals = portals.filter(
        (p) => dropIds.has(p.fromZoneId) || dropIds.has(p.toZoneId)
      );
      recordMirrorDeletions(deletedZones, deletedPortals, rawZones);

      const remainingZones = rawZones.filter((z) => !dropIds.has(z.id));
      const remainingPortals = portals.filter(
        (p) => !dropIds.has(p.fromZoneId) && !dropIds.has(p.toZoneId)
      );
      const { groups: nextGroups } = computeZoneGroups(remainingZones, remainingPortals);

      setLastDeletedSnapshot({
        label: group.label,
        zones: deletedZones,
        portals: deletedPortals,
      });

      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones.filter((z) => !dropIds.has(z.id)),
        portals: prev.portals.filter(
          (p) => !dropIds.has(p.fromZoneId) && !dropIds.has(p.toZoneId)
        ),
      }));

      setPendingDeleteGroup(null);
      setActiveRoute(null);
      setSelectedZoneId((prev) => (prev && dropIds.has(prev) ? null : prev));
      setPlayerZoneId((prev) => (prev && dropIds.has(prev) ? null : prev));
      const nextFocusZoneId = nextGroups[0]?.zones[0]?.id ?? null;
      setActiveJumpZoneId(nextFocusZoneId);
      if (nextFocusZoneId) {
        setPendingPanZoneId({ zoneId: nextFocusZoneId, fitGroup: true });
      }
      setStatusNotice(`Deleted ${group.label} (${dropIds.size} zones).`);
    },
    [portals, rawZones, recordMirrorDeletions]
  );

  const handleUndoDelete = useCallback(async () => {
    if (!lastDeletedSnapshot) return;
    const snap = lastDeletedSnapshot;
    setLastDeletedSnapshot(null);
    setStatusNotice(null);
    const restoreStamp = Date.now();
    const restoredZones = snap.zones.map((z) => ({
      ...z,
      features: { ...(z.features ?? {}), lastUpdatedAt: restoreStamp },
    }));
    const restoredPortals = snap.portals.map((p) => ({
      ...p,
      createdAtMs: restoreStamp,
    }));
    clearMirrorTombstonesFor(restoredZones, restoredPortals, [...rawZones, ...restoredZones]);

    setLocalData((prev) => {
      const existingZoneIds = new Set(prev.zones.map((z) => z.id));
      const existingPortalIds = new Set(prev.portals.map((p) => p.id));
      return {
        ...prev,
        zones: [
          ...prev.zones,
          ...restoredZones.filter((z) => !existingZoneIds.has(z.id)),
        ],
        portals: [
          ...prev.portals,
          ...restoredPortals.filter((p) => !existingPortalIds.has(p.id)),
        ],
      };
    });
    if (snap.zones[0]) {
      setActiveJumpZoneId(snap.zones[0].id);
    }
  }, [lastDeletedSnapshot, rawZones, clearMirrorTombstonesFor]);

  // Automatically merge any duplicate maps across jump groups into one unified group
  const reconcilingRef = useRef(false);
  useEffect(() => {
    if (reconcilingRef.current || rawZones.length < 2) return;
    const byCanon = new Map<string, MappedZone[]>();
    for (const z of rawZones) {
      const key = canonicalZoneKey(z.name);
      if (!key) continue;
      const list = byCanon.get(key) ?? [];
      list.push(z);
      byCanon.set(key, list);
    }

    const dupGroups = Array.from(byCanon.values()).filter((list) => list.length > 1);
    if (dupGroups.length === 0) return;

    reconcilingRef.current = true;
    try {
      const redirectMap = new Map<string, string>();
      const dropIds = new Set<string>();
      const keeperById = new Map<string, MappedZone>();
      for (const list of dupGroups) {
        const sorted = [...list].sort((a, b) => (a.isHome === b.isHome ? 0 : a.isHome ? -1 : 1));
        const keeper = sorted[0];
        keeperById.set(keeper.id, keeper);
        for (let i = 1; i < sorted.length; i++) {
          redirectMap.set(sorted[i].id, keeper.id);
          dropIds.add(sorted[i].id);
        }
      }

      const deletePortalIds: string[] = [];
      const seenPairs = new Set<string>();

      for (const p of portals) {
        const nf = redirectMap.get(p.fromZoneId) ?? p.fromZoneId;
        const nt = redirectMap.get(p.toZoneId) ?? p.toZoneId;
        if (nf === nt) {
          deletePortalIds.push(p.id);
          continue;
        }
        const pairKey = [nf, nt].sort().join('::');
        if (seenPairs.has(pairKey)) {
          deletePortalIds.push(p.id);
          continue;
        }
        seenPairs.add(pairKey);
      }

      // Slide disconnected components that are far away near their merged keeper
      const { zoneToGroup: currentZtg } = computeZoneGroups(rawZones, portals);
      const shiftUpdates = new Map<string, { x: number; y: number }>();
      for (const [dupId, keeperId] of redirectMap.entries()) {
        const dupZone = rawZones.find((z) => z.id === dupId);
        const keeperZone = keeperById.get(keeperId);
        const dupGrp = currentZtg.get(dupId);
        const keeperGrp = currentZtg.get(keeperId);
        if (dupZone && keeperZone && dupGrp && keeperGrp && dupGrp.id !== keeperGrp.id) {
          const movingRemaining = dupGrp.zones.filter((z) => !dropIds.has(z.id));
          if (movingRemaining.length > 0) {
            const moves = computeMergedGroupShift(
              keeperZone,
              dupZone,
              movingRemaining,
              keeperGrp.zones
            );
            for (const m of moves) {
              shiftUpdates.set(m.zoneId, { x: m.x, y: m.y });
            }
          }
        }
      }

      const deletePortalSet = new Set(deletePortalIds);
      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones
          .filter((z) => !dropIds.has(z.id))
          .map((z) => {
            const pos = shiftUpdates.get(z.id);
            return pos ? { ...z, x: pos.x, y: pos.y } : z;
          }),
        portals: prev.portals
          .filter((p) => !deletePortalSet.has(p.id))
          .map((p) => ({
            ...p,
            fromZoneId: redirectMap.get(p.fromZoneId) ?? p.fromZoneId,
            toZoneId: redirectMap.get(p.toZoneId) ?? p.toZoneId,
          }))
          .filter((p) => p.fromZoneId !== p.toZoneId),
      }));
      setStatusNotice(`🔗 Auto-merged ${dropIds.size} duplicate map(s) into one group.`);
    } finally {
      reconcilingRef.current = false;
    }
  }, [rawZones, portals]);

  // Enforce at most ONE Active Home
  const reconcilingHomesRef = useRef(false);
  useEffect(() => {
    if (reconcilingHomesRef.current) return;
    const homes = rawZones.filter((z) => z.isHome);
    if (homes.length <= 1) return;

    reconcilingHomesRef.current = true;
    try {
      const keeper =
        (currentActiveGroup?.homeZone &&
          homes.find((z) => z.id === currentActiveGroup.homeZone?.id)) ??
        (activeJumpZoneId ? homes.find((z) => z.id === activeJumpZoneId) : undefined) ??
        homes[homes.length - 1];
      const dropHomeSet = new Set(homes.filter((hz) => hz.id !== keeper.id).map((z) => z.id));
      if (dropHomeSet.size === 0) return;
      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones.map((z) =>
          dropHomeSet.has(z.id) ? { ...z, isHome: false } : z
        ),
      }));
    } finally {
      reconcilingHomesRef.current = false;
    }
  }, [rawZones, currentActiveGroup, activeJumpZoneId]);

  const handleSubmitConnection = async (payload: ConnectionSubmitPayload): Promise<string | null> => {
    const persistNewZone = async (newZone: MappedZone) => {
      setLocalData((prev) => ({
        ...prev,
        zones: [...prev.zones, newZone],
      }));
    };

    const persistPositionMoves = async (
      moves: Array<{ zoneId: string; x: number; y: number }>
    ) => {
      if (moves.length === 0) return;
      const moveMap = new Map(moves.map((m) => [m.zoneId, { x: m.x, y: m.y }]));
      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones.map((z) => {
          const next = moveMap.get(z.id);
          return next ? { ...z, x: next.x, y: next.y } : z;
        }),
      }));
    };

    const currentActorUid = 'local-scout';

    if (payload.mode === 'new_jump') {
      const startName = payload.jumpStartZoneName || 'New Jump';
      const startCanon = canonicalZoneKey(startName);
      const existingStart = startCanon
        ? rawZones.find((z) => canonicalZoneKey(z.name) === startCanon)
        : undefined;

      const hasToZone = Boolean(payload.toZoneName.trim());
      const toCanon = hasToZone ? canonicalZoneKey(payload.toZoneName) : '';
      const pickedTo = payload.toZoneExistingId
        ? rawZones.find((z) => z.id === payload.toZoneExistingId)
        : undefined;
      const existingTo = hasToZone
        ? pickedTo ??
          rawZones.find(
            (z) => z.id !== existingStart?.id && canonicalZoneKey(z.name) === toCanon
          )
        : undefined;

      const wantStartHome = Boolean(payload.jumpStartIsHome);
      if (wantStartHome) {
        soloActiveProtectedIdsRef.current.clear();
      }
      let startZone: MappedZone;
      if (existingStart) {
        startZone = existingStart;
        if (wantStartHome) {
          const homeStamp = Date.now();
          setLocalData((prev) => ({
            ...prev,
            zones: prev.zones.map((z) => {
              if (z.id === existingStart.id) {
                return {
                  ...z,
                  isHome: true,
                  features: { ...(z.features ?? {}), lastUpdatedAt: homeStamp },
                };
              }
              if (z.isHome) {
                return {
                  ...z,
                  isHome: false,
                  features: { ...(z.features ?? {}), lastUpdatedAt: homeStamp },
                };
              }
              return z;
            }),
          }));
          startZone = {
            ...existingStart,
            isHome: true,
            features: { ...(existingStart.features ?? {}), lastUpdatedAt: homeStamp },
          };
        }
      } else {
        const origin = existingTo
          ? computeDirectionalPlacement(existingTo, rawZones)
          : computeNewGroupOrigin(worldFiltered.originGroups);
        const startZoneId = makeSafeId('zone');
        const startKind = payload.jumpStartZoneKind ?? 'portal_city';
        startZone = {
          id: startZoneId,
          name: startName,
          tier: payload.jumpStartZoneTier ?? 'Royal',
          zoneKind: startKind,
          chestStatus:
            startKind === 'gold_chest' ||
            startKind === 'blue_chest' ||
            startKind === 'green_chest'
              ? 'available'
              : 'none',
          chestRespawnMs: 0,
          powerCore: 'none',
          crystalCreature: false,
          redsCount: 0,
          x: origin.x,
          y: origin.y,
          rotation: 0,
          isHome: wantStartHome,
          features: payload.jumpStartZoneFeatures ?? { lastUpdatedAt: Date.now() },
          notes: payload.jumpStartZoneNotes ?? 'New Jump entry zone',
          createdBy: currentActorUid,
          updatedBy: currentActorUid,
        };
        if (!wantStartHome && !(hasToZone && toCanon !== startCanon)) {
          soloActiveProtectedIdsRef.current.clear();
          soloActiveProtectedIdsRef.current.add(startZone.id);
          setActiveJumpZoneId(startZone.id);
        } else {
          inFlightZoneIdsRef.current.set(startZone.id, Date.now() + 20_000);
        }
        if (wantStartHome) {
          setLocalData((prev) => ({
            ...prev,
            zones: [
              ...prev.zones.map((z) => (z.isHome ? { ...z, isHome: false } : z)),
              startZone,
            ],
          }));
        } else {
          await persistNewZone(startZone);
        }
      }

      let focusZoneId = startZone.id;
      const startGrp = existingStart ? originZoneToGroup.get(existingStart.id) : undefined;
      const toGrp = existingTo ? originZoneToGroup.get(existingTo.id) : undefined;
      const mergedAcrossGroups = Boolean(startGrp && toGrp && startGrp.id !== toGrp.id);
      let linkedDestination = false;

      if (
        hasToZone &&
        toCanon !== startCanon &&
        (!existingTo || existingTo.id !== startZone.id)
      ) {
        linkedDestination = true;
        const allZonesWithStart = existingStart ? rawZones : [...rawZones, startZone];
        let targetZone: MappedZone | undefined = existingTo;
        if (!targetZone) {
          const targetZoneId = makeSafeId('zone');
          const hopMultiplier = (payload.intermediateNodes?.length ?? 0) + 1;
          const basePos = computeDirectionalPlacement(startZone, allZonesWithStart);
          const dx = basePos.x - startZone.x;
          const dy = basePos.y - startZone.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const spreadDist = Math.max(dist, hopMultiplier * 320);
          targetZone = {
            id: targetZoneId,
            name: payload.toZoneName,
            tier: payload.toZoneTier,
            zoneKind: payload.toZoneKind,
            chestStatus:
              payload.toZoneKind === 'gold_chest' ||
              payload.toZoneKind === 'blue_chest' ||
              payload.toZoneKind === 'green_chest'
                ? 'available'
                : 'none',
            chestRespawnMs: 0,
            powerCore: 'none',
            crystalCreature: false,
            redsCount: 0,
            x: Math.round(startZone.x + (dx / dist) * spreadDist),
            y: Math.round(startZone.y + (dy / dist) * spreadDist),
            rotation: 0,
            isHome: false,
            features: payload.toZoneFeatures ?? { lastUpdatedAt: Date.now() },
            notes: payload.toZoneNotes,
            createdBy: currentActorUid,
            updatedBy: currentActorUid,
          };
          inFlightZoneIdsRef.current.set(targetZone.id, Date.now() + 25_000);
          await persistNewZone(targetZone);
        }

        if (mergedAcrossGroups && startGrp && toGrp && existingStart && existingTo) {
          const moveStart = startGrp.zones.length < toGrp.zones.length;
          const moves = moveStart
            ? computeMergedGroupShift(existingTo, existingStart, startGrp.zones, toGrp.zones)
            : computeMergedGroupShift(existingStart, existingTo, toGrp.zones, startGrp.zones);
          await persistPositionMoves(moves);
        }

        const isWorldLink =
          Boolean(payload.isWorldGate) ||
          (isWorldMapZoneName(startZone.name) && isWorldMapZoneName(targetZone.name));
        const portalExpiresAt = isWorldLink ? 0 : Date.now() + payload.durationMinutes * 60000;
        const portalSizeVal = isWorldLink ? 20 : payload.portalSize;
        const portalHandleVal = isWorldLink ? WORLD_PORTAL_HANDLE : 'center';

        const chainZones: MappedZone[] = [startZone];
        const intermediates = payload.intermediateNodes ?? [];
        const createdSoFar = [...allZonesWithStart, targetZone];
        for (let idx = 0; idx < intermediates.length; idx++) {
          const mid = intermediates[idx];
          const midCanon = canonicalZoneKey(mid.name);
          const existingMid = createdSoFar.find((z) => canonicalZoneKey(z.name) === midCanon);
          if (existingMid) {
            chainZones.push(existingMid);
            continue;
          }
          const t = (idx + 1) / (intermediates.length + 1);
          const midZone: MappedZone = {
            id: makeSafeId('zone'),
            name: mid.name,
            tier: mid.tier,
            zoneKind: mid.zoneKind,
            chestStatus: 'none',
            chestRespawnMs: 0,
            powerCore: 'none',
            crystalCreature: false,
            redsCount: 0,
            x: Math.round(startZone.x + (targetZone.x - startZone.x) * t),
            y: Math.round(startZone.y + (targetZone.y - startZone.y) * t),
            rotation: 0,
            isHome: false,
            features: { lastUpdatedAt: Date.now() },
            notes: mid.notes,
            createdBy: currentActorUid,
            updatedBy: currentActorUid,
          };
          inFlightZoneIdsRef.current.set(midZone.id, Date.now() + 25_000);
          createdSoFar.push(midZone);
          await persistNewZone(midZone);
          chainZones.push(midZone);
        }
        chainZones.push(targetZone);

        for (let i = 0; i < chainZones.length - 1; i++) {
          const a = chainZones[i];
          const b = chainZones[i + 1];
          if (a.id === b.id) continue;
          const existingEdge = portals.find(
            (p) =>
              (p.fromZoneId === a.id && p.toZoneId === b.id) ||
              (p.fromZoneId === b.id && p.toZoneId === a.id)
          );
          if (existingEdge) {
            if (i === 0 && chainZones.length === 2) {
              await handleUpdatePortal(existingEdge.id, {
                fromHandleId: portalHandleVal,
                toHandleId: portalHandleVal,
                size: portalSizeVal,
                maxCharges: portalSizeVal,
                charges: portalSizeVal,
                expiresAtMs: portalExpiresAt,
              });
            }
            continue;
          }
          const edgePortal: PortalConnection = {
            id: makeSafeId('portal'),
            fromZoneId: a.id,
            toZoneId: b.id,
            fromHandleId: portalHandleVal,
            toHandleId: portalHandleVal,
            size: portalSizeVal,
            charges: portalSizeVal,
            maxCharges: portalSizeVal,
            expiresAtMs: portalExpiresAt,
            isBidirectional: isWorldLink ? true : payload.isBidirectional,
            createdBy: currentActorUid,
            createdAtMs: Date.now(),
          };
          clearMirrorTombstonesFor([a, b], [edgePortal], chainZones);
          setLocalData((prev) => ({ ...prev, portals: [...prev.portals, edgePortal] }));
        }

        clearMirrorTombstonesFor(chainZones, [], chainZones);
        for (const cz of chainZones) {
          inFlightZoneIdsRef.current.delete(cz.id);
          soloActiveProtectedIdsRef.current.delete(cz.id);
        }
        focusZoneId = targetZone.id;
      }

      if (!linkedDestination && !startZone.isHome && !startGrp) {
        inFlightZoneIdsRef.current.delete(startZone.id);
        soloActiveProtectedIdsRef.current.add(startZone.id);
      } else if (!linkedDestination && startZone.isHome) {
        inFlightZoneIdsRef.current.delete(startZone.id);
        soloActiveProtectedIdsRef.current.delete(startZone.id);
      }

      const mergedIntoGroup = startGrp ?? toGrp;
      setStatusNotice(
        mergedAcrossGroups && startGrp && toGrp
          ? `🔗 Auto-merged ${startGrp.label} & ${toGrp.label} into one group!`
          : mergedIntoGroup
          ? `🔗 Connected into ${mergedIntoGroup.label} & auto-merged!`
          : !linkedDestination && !startZone.isHome
          ? `Switched to ${startZone.name} (kept while active — set 🏠 Home or link before switching)`
          : `Switched Active Home to ${startZone.name}`
      );
      setActiveJumpZoneId(focusZoneId);
      setSelectedZoneId(focusZoneId);
      setPendingPanZoneId({ zoneId: focusZoneId, fitGroup: true });
      return focusZoneId;
    }

    // Standard 'link' mode (Extend current Jump Group OR Auto-Merge two Jump Groups)
    const fromZ = rawZones.find((z) => z.id === payload.fromZoneId);

    const canonTo = canonicalZoneKey(payload.toZoneName);
    const pickedExisting = payload.toZoneExistingId
      ? rawZones.find((z) => z.id === payload.toZoneExistingId)
      : undefined;
    const matchedExisting =
      pickedExisting ??
      rawZones.find(
        (z) => z.id !== payload.fromZoneId && canonicalZoneKey(z.name) === canonTo
      );

    if (matchedExisting && matchedExisting.id === payload.fromZoneId) {
      return payload.fromZoneId;
    }

    const fromGroup = originZoneToGroup.get(payload.fromZoneId);
    const toGroup = matchedExisting ? originZoneToGroup.get(matchedExisting.id) : undefined;
    const mergedGroups = Boolean(fromGroup && toGroup && fromGroup.id !== toGroup.id);

    let targetZone: MappedZone | undefined = matchedExisting;
    const isCreatingNewTarget = !targetZone;

    if (!targetZone) {
      const targetZoneId = makeSafeId('zone');
      const hopMultiplier = (payload.intermediateNodes?.length ?? 0) + 1;
      const basePos =
        payload.targetX !== undefined && payload.targetY !== undefined
          ? { x: Math.round(payload.targetX), y: Math.round(payload.targetY) }
          : computeDirectionalPlacement(fromZ, rawZones);
      let finalPos = basePos;
      if (fromZ && hopMultiplier >= 2 && payload.targetX === undefined) {
        const dx = basePos.x - fromZ.x;
        const dy = basePos.y - fromZ.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const spreadDist = Math.max(dist, hopMultiplier * 320);
        finalPos = {
          x: Math.round(fromZ.x + (dx / dist) * spreadDist),
          y: Math.round(fromZ.y + (dy / dist) * spreadDist),
        };
      }

      targetZone = {
        id: targetZoneId,
        name: payload.toZoneName,
        tier: payload.toZoneTier,
        zoneKind: payload.toZoneKind,
        chestStatus:
          payload.toZoneKind === 'gold_chest' ||
          payload.toZoneKind === 'blue_chest' ||
          payload.toZoneKind === 'green_chest'
            ? 'available'
            : 'none',
        chestRespawnMs: 0,
        powerCore: 'none',
        crystalCreature: false,
        redsCount: 0,
        x: finalPos.x,
        y: finalPos.y,
        rotation: 0,
        isHome: false,
        features: payload.toZoneFeatures ?? { lastUpdatedAt: Date.now() },
        notes: payload.toZoneNotes,
        createdBy: currentActorUid,
        updatedBy: currentActorUid,
      };
      inFlightZoneIdsRef.current.set(targetZone.id, Date.now() + 25_000);
      await persistNewZone(targetZone);
    }

    // If two separate Jump Groups merged, smoothly align the smaller group before placing any bridge chain
    let effectiveFromPos = fromZ ? { x: fromZ.x, y: fromZ.y } : { x: targetZone.x, y: targetZone.y };
    let effectiveToPos = { x: targetZone.x, y: targetZone.y };
    if (mergedGroups && fromGroup && toGroup && fromZ && matchedExisting) {
      const moveFromGroup = fromGroup.zones.length < toGroup.zones.length;
      const moves = moveFromGroup
        ? computeMergedGroupShift(matchedExisting, fromZ, fromGroup.zones, toGroup.zones)
        : computeMergedGroupShift(fromZ, matchedExisting, toGroup.zones, fromGroup.zones);
      await persistPositionMoves(moves);
      const moveLookup = new Map(moves.map((m) => [m.zoneId, m]));
      effectiveFromPos = moveLookup.get(fromZ.id) ?? effectiveFromPos;
      effectiveToPos = moveLookup.get(matchedExisting.id) ?? effectiveToPos;
    }

    const isWorldLink =
      Boolean(payload.isWorldGate) ||
      Boolean(fromZ && isWorldMapZoneName(fromZ.name) && isWorldMapZoneName(targetZone.name));
    const portalExpiresAt = isWorldLink ? 0 : Date.now() + payload.durationMinutes * 60000;
    const portalSizeVal = isWorldLink ? 20 : payload.portalSize;
    const portalHandleVal = isWorldLink ? WORLD_PORTAL_HANDLE : payload.fromHandleId;
    const portalToHandleVal = isWorldLink ? WORLD_PORTAL_HANDLE : payload.toHandleId;

    const chainZones: MappedZone[] = fromZ ? [fromZ] : [];
    const intermediates = payload.intermediateNodes ?? [];
    const createdSoFar = [...rawZones, ...(isCreatingNewTarget ? [targetZone] : [])];

    for (let idx = 0; idx < intermediates.length; idx++) {
      const mid = intermediates[idx];
      const midCanon = canonicalZoneKey(mid.name);
      const existingMid = createdSoFar.find((z) => canonicalZoneKey(z.name) === midCanon);
      if (existingMid) {
        chainZones.push(existingMid);
        continue;
      }
      const t = (idx + 1) / (intermediates.length + 1);
      const midZone: MappedZone = {
        id: makeSafeId('zone'),
        name: mid.name,
        tier: mid.tier,
        zoneKind: mid.zoneKind,
        chestStatus: 'none',
        chestRespawnMs: 0,
        powerCore: 'none',
        crystalCreature: false,
        redsCount: 0,
        x: Math.round(effectiveFromPos.x + (effectiveToPos.x - effectiveFromPos.x) * t),
        y: Math.round(effectiveFromPos.y + (effectiveToPos.y - effectiveFromPos.y) * t),
        rotation: 0,
        isHome: false,
        features: { lastUpdatedAt: Date.now() },
        notes: mid.notes,
        createdBy: currentActorUid,
        updatedBy: currentActorUid,
      };
      inFlightZoneIdsRef.current.set(midZone.id, Date.now() + 25_000);
      createdSoFar.push(midZone);
      await persistNewZone(midZone);
      chainZones.push(midZone);
    }
    chainZones.push(targetZone);

    for (let i = 0; i < chainZones.length - 1; i++) {
      const a = chainZones[i];
      const b = chainZones[i + 1];
      if (a.id === b.id) continue;

      const duplicatePortal = portals.find(
        (p) =>
          (p.fromZoneId === a.id && p.toZoneId === b.id) ||
          (p.fromZoneId === b.id && p.toZoneId === a.id)
      );

      if (duplicatePortal) {
        if (chainZones.length === 2) {
          await handleUpdatePortal(duplicatePortal.id, {
            fromHandleId: portalHandleVal,
            toHandleId: portalToHandleVal,
            size: portalSizeVal,
            maxCharges: portalSizeVal,
            charges: portalSizeVal,
            expiresAtMs: portalExpiresAt,
          });
        }
        continue;
      }

      const portal: PortalConnection = {
        id: makeSafeId('portal'),
        fromZoneId: a.id,
        toZoneId: b.id,
        fromHandleId: portalHandleVal,
        toHandleId: portalToHandleVal,
        size: portalSizeVal,
        charges: portalSizeVal,
        maxCharges: portalSizeVal,
        expiresAtMs: portalExpiresAt,
        isBidirectional: isWorldLink ? true : payload.isBidirectional,
        createdBy: currentActorUid,
        createdAtMs: Date.now(),
      };
      clearMirrorTombstonesFor([a, b], [portal], chainZones);

      setLocalData((prev) => ({
        ...prev,
        portals: [...prev.portals, portal],
        logs: [
          {
            id: makeSafeId('log'),
            zoneId: b.id,
            zoneName: b.name,
            action: 'portal_mapped',
            note: isWorldLink
              ? `World Border ${a.name} ↔ ${b.name} (∞)`
              : `Linked ${a.name} ↔ ${b.name} (${portalSizeVal}-slot)`,
            scoutName: 'Local Scout',
            createdBy: 'local-scout',
            createdAtMs: Date.now(),
          },
          ...prev.logs,
        ],
      }));
    }

    if (mergedGroups && fromGroup && toGroup) {
      setStatusNotice(`🔗 Auto-merged ${toGroup.label} & ${fromGroup.label} into one group!`);
    } else if (intermediates.length > 0) {
      setStatusNotice(
        `🌍 Added ${intermediates.length}-map ∞ World Bridge (${chainZones.map((z) => z.name).join(' → ')})`
      );
    }

    for (const cz of chainZones) {
      inFlightZoneIdsRef.current.delete(cz.id);
      soloActiveProtectedIdsRef.current.delete(cz.id);
    }

    setActiveJumpZoneId(targetZone.id);
    if (!payload.keepOpenForChain) {
      setPendingPanZoneId({
        zoneId: targetZone.id,
        fitGroup: mergedGroups || intermediates.length > 0,
      });
    }
    return targetZone.id;
  };

  const handleApplyGroupBridge = async (bridge: GroupWorldBridgeSuggestion) => {
    if (isRoomClientMode && roomState) {
      const liveBridges = portals.filter((p) => isWorldPortal(p)).length;
      if (liveBridges >= roomState.rules.maxWorldBridgeLinks) {
        setStatusNotice(
          `World Bridge limit reached (${liveBridges}/${roomState.rules.maxWorldBridgeLinks}) for this room.`
        );
        return;
      }
    }
    const nodesBetween = bridge.pathNames.slice(1, -1);
    const intermediates = nodesBetween.map((n) => {
      const realNode = getWorldGraphNode(n) ?? {
        name: n,
        mapType: bridge.continentKind === 'outlands' ? ('outlands' as const) : ('other' as const),
        tier: 4,
        neighbors: [],
      };
      const meta = buildMappedZoneMetaFromWorldNode(realNode);
      return {
        name: meta.name,
        tier: meta.tier,
        zoneKind: meta.zoneKind,
        notes: meta.notes,
      };
    });

    await handleSubmitConnection({
      mode: 'link',
      fromZoneId: bridge.fromZone.id,
      fromHandleId: WORLD_PORTAL_HANDLE,
      toZoneExistingId: bridge.toZone.id,
      toZoneName: bridge.toZone.name,
      toZoneTier: bridge.toZone.tier,
      toZoneKind: bridge.toZone.zoneKind,
      toZoneNotes: bridge.toZone.notes,
      toHandleId: WORLD_PORTAL_HANDLE,
      portalSize: 20,
      durationMinutes: 0,
      isBidirectional: true,
      keepOpenForChain: false,
      isWorldGate: true,
      intermediateNodes: intermediates,
    });
  };

  const handleApplyHubBridge = async (bridge: HubWorldBridgeSuggestion) => {
    if (isRoomClientMode && roomState) {
      const liveBridges = portals.filter((p) => isWorldPortal(p)).length;
      if (liveBridges >= roomState.rules.maxWorldBridgeLinks) {
        setStatusNotice(
          `World Bridge limit reached (${liveBridges}/${roomState.rules.maxWorldBridgeLinks}) for this room.`
        );
        return;
      }
    }
    const hubMeta = buildMappedZoneMetaFromWorldNode(bridge.hubNode);
    const intermediates = bridge.pathNames.slice(1, -1).map((n) => {
      const realNode = getWorldGraphNode(n) ?? {
        name: n,
        mapType: bridge.hubNode.mapType,
        tier: bridge.hubNode.tier,
        neighbors: [],
      };
      const meta = buildMappedZoneMetaFromWorldNode(realNode);
      return {
        name: meta.name,
        tier: meta.tier,
        zoneKind: meta.zoneKind,
        notes: meta.notes,
      };
    });

    await handleSubmitConnection({
      mode: 'link',
      fromZoneId: bridge.fromZone.id,
      fromHandleId: WORLD_PORTAL_HANDLE,
      toZoneName: hubMeta.name,
      toZoneTier: hubMeta.tier,
      toZoneKind: hubMeta.zoneKind,
      toZoneNotes: hubMeta.notes,
      toHandleId: WORLD_PORTAL_HANDLE,
      portalSize: 20,
      durationMinutes: 0,
      isBidirectional: true,
      keepOpenForChain: false,
      isWorldGate: true,
      intermediateNodes: intermediates,
    });
  };

  const handleSaveVirtualMerges = async () => {
    const bridgesToSave = worldFiltered.appliedBridges;
    if (bridgesToSave.length === 0) return;
    for (const bridge of bridgesToSave) {
      await handleApplyGroupBridge(bridge);
    }
    setStatusNotice(
      `💾 Saved ${bridgesToSave.length} World-Jump bridge merge${
        bridgesToSave.length === 1 ? '' : 's'
      } permanently!`
    );
  };

  const roomMaxLiveWorldJumps =
    isRoomClientMode && roomState
      ? (roomState.rules.maxLiveWorldJumps ?? 2)
      : isRoomClientMode
      ? 0
      : null;

  const clampWorldJumpForRoom = useCallback(
    (level: WorldJumpFilterLevel): WorldJumpFilterLevel => {
      if (roomMaxLiveWorldJumps === null) return level;
      if (roomMaxLiveWorldJumps <= 0) return 0;
      if (level === 0) return 0;
      if (level === 99) {
        return roomMaxLiveWorldJumps >= 100
          ? 99
          : (Math.min(6, roomMaxLiveWorldJumps) as WorldJumpFilterLevel);
      }
      return Math.min(level, Math.min(6, roomMaxLiveWorldJumps)) as WorldJumpFilterLevel;
    },
    [roomMaxLiveWorldJumps]
  );

  const handleChangeWorldJumpFilter = useCallback(
    (nextLevel: WorldJumpFilterLevel) => {
      const clampedLevel = clampWorldJumpForRoom(nextLevel);
      setWorldJumpFilter(clampedLevel);
      pendingFilterFitRef.current = true;
      if (selectedPortalId && isVirtualBridgePortalId(selectedPortalId)) {
        setSelectedPortalId(null);
      }
      if (selectedZoneId && isVirtualBridgeZoneId(selectedZoneId)) {
        setSelectedZoneId(null);
      }
      if (playerZoneId && isVirtualBridgeZoneId(playerZoneId)) {
        setPlayerZoneId(null);
      }
      if (
        activeRoute?.found &&
        activeRoute.steps.some(
          (s) =>
            isVirtualBridgePortalId(s.portal.id) ||
            isVirtualBridgeZoneId(s.fromZone.id) ||
            isVirtualBridgeZoneId(s.toZone.id)
        )
      ) {
        pendingRouteRestoreRef.current = null;
        setActiveRoute(null);
      }
      setStatusNotice(
        clampedLevel === 0
          ? '🌍 World-Jump Filter OFF — reverted to Origin Jump Groups.'
          : clampedLevel === 99
          ? '🌍 World-Jump Filter ALL — merging every reachable Jump Group across the World Map.'
          : `🌍 World-Jump Filter: merging groups within ≤${clampedLevel} World jump${
              clampedLevel === 1 ? '' : 's'
            }.`
      );
    },
    [clampWorldJumpForRoom, selectedPortalId, selectedZoneId, playerZoneId, activeRoute]
  );

  useEffect(() => {
    if (!isRoomClientMode || !roomState) return;
    const clamped = clampWorldJumpForRoom(worldJumpFilter);
    if (clamped !== worldJumpFilter) {
      handleChangeWorldJumpFilter(clamped);
    }
  }, [isRoomClientMode, roomState, worldJumpFilter, clampWorldJumpForRoom, handleChangeWorldJumpFilter]);

  const handleCleanDeadWorldBridges = useCallback(
    async (includeHubs = false): Promise<number> => {
      const protectedIds = new Set<string>(soloActiveProtectedIdsRef.current);
      if (playerZoneId) protectedIds.add(playerZoneId);
      const plan = findUnneededWorldBridgeCleanup(rawZones, portals, {
        protectedZoneIds: protectedIds,
        includeWorldHubs: includeHubs,
      });
      if (plan.removeZoneIds.length === 0) return 0;

      const dropZoneSet = new Set(plan.removeZoneIds);
      const dropPortalSet = new Set(plan.removePortalIds);
      for (const p of portals) {
        if (dropZoneSet.has(p.fromZoneId) || dropZoneSet.has(p.toZoneId)) {
          dropPortalSet.add(p.id);
        }
      }

      const deletedZones = rawZones.filter((z) => dropZoneSet.has(z.id));
      const deletedPortals = portals.filter((p) => dropPortalSet.has(p.id));
      recordMirrorDeletions(deletedZones, deletedPortals, rawZones);
      setLastDeletedSnapshot({
        label: 'dead world bridges',
        zones: deletedZones,
        portals: deletedPortals,
      });

      setLocalData((prev) => ({
        ...prev,
        zones: prev.zones.filter((z) => !dropZoneSet.has(z.id)),
        portals: prev.portals.filter((p) => !dropPortalSet.has(p.id)),
      }));

      if (selectedZoneId && dropZoneSet.has(selectedZoneId)) setSelectedZoneId(null);
      if (activeJumpZoneId && dropZoneSet.has(activeJumpZoneId)) setActiveJumpZoneId(null);
      if (selectedPortalId && dropPortalSet.has(selectedPortalId)) setSelectedPortalId(null);
      setStatusNotice(`🧹 Cleaned ${plan.removeZoneIds.length} unneeded World bridge map(s).`);
      return plan.removeZoneIds.length;
    },
    [
      rawZones,
      portals,
      playerZoneId,
      selectedZoneId,
      activeJumpZoneId,
      selectedPortalId,
      recordMirrorDeletions,
    ]
  );

  const addStandaloneZone = async (
    name: string,
    tier: MappedZone['tier'],
    zoneKind: MappedZone['zoneKind'],
    notes: string
  ) => {
    const db = lookupAlbionMap(name);
    const counts = getGoldChestCounts(db, name);
    const zoneId = makeSafeId('zone');
    const pos = computeNewGroupOrigin(groups);
    const actorUid = 'local-scout';
    const newZone: MappedZone = {
      id: zoneId,
      name,
      tier,
      zoneKind,
      chestStatus: zoneKind === 'gold_chest' ? 'available' : 'none',
      chestRespawnMs: 0,
      powerCore: 'none',
      crystalCreature: false,
      redsCount: 0,
      x: pos.x,
      y: pos.y,
      rotation: 0,
      isHome: false,
      features:
        counts.largeGold > 0
          ? { treasuresYellowCount: counts.largeGold, lastUpdatedAt: Date.now() }
          : { lastUpdatedAt: Date.now() },
      notes,
      createdBy: actorUid,
      updatedBy: actorUid,
    };

    soloActiveProtectedIdsRef.current.add(zoneId);
    clearMirrorTombstonesFor([newZone], [], rawZones);
    setActiveJumpZoneId(zoneId);
    setLocalData((prev) => ({ ...prev, zones: [...prev.zones, newZone] }));
    setStatusNotice(`Added ${name} (kept while active — link or set 🏠 Home before switching)`);
    window.setTimeout(() => panToZone(zoneId), 100);
  };

  const handleAddDecodedToMap = async (decoded: DecodedAvaRoad) => {
    const key = canonicalZoneKey(decoded.normalizedName);
    const existing = zones.find((z) => canonicalZoneKey(z.name) === key);
    if (existing) {
      panToZone(existing.id);
      return;
    }
    await addStandaloneZone(
      decoded.normalizedName,
      decoded.suggestedTier,
      decoded.zoneKind,
      decoded.tacticalNotes
    );
  };

  const handleAddCatalogRoad = async (entry: CatalogRoadEntry) => {
    const key = canonicalZoneKey(entry.name);
    const existing = zones.find((z) => canonicalZoneKey(z.name) === key);
    if (existing) {
      panToZone(existing.id);
      return;
    }
    await addStandaloneZone(entry.name, entry.tier, entry.zoneKind, entry.notes);
  };

  const handleBestRoute = () => {
    const activeGroupZones = currentActiveGroup?.zones ?? visibleZones;
    const startZone =
      activeGroupZones.find((z) => z.id === playerZoneId) ??
      activeGroupZones.find((z) => z.id === selectedZoneId) ??
      currentActiveGroup?.homeZone ??
      activeGroupZones[0] ??
      visibleZones.find((z) => z.id === playerZoneId) ??
      visibleZones.find((z) => z.isHome) ??
      visibleZones[0] ??
      zones.find((z) => z.id === playerZoneId) ??
      zones.find((z) => z.isHome) ??
      zones[0];
    if (!startZone) return;
    const res = findBestRouteForFilter(
      zones,
      effectivePortals,
      startZone.id,
      huntFilter,
      resourceFilter,
      skipHostiles,
      0,
      nowMs
    );
    if (res.found && res.targetZone) {
      setActiveRoute(res);
      panToZone(res.targetZone.id);
    } else {
      setStatusNotice(res.reason || 'No reachable target matching your active filter.');
    }
  };

  const handleFindSafeExit = (mode: 'any' | SafeExitKind) => {
    const activeGroupZones = currentActiveGroup?.zones ?? visibleZones;
    const startZone =
      zones.find((z) => z.id === playerZoneId) ??
      zones.find((z) => z.id === selectedZoneId) ??
      activeGroupZones.find((z) => z.id === playerZoneId) ??
      activeGroupZones.find((z) => z.id === selectedZoneId) ??
      currentActiveGroup?.homeZone ??
      activeGroupZones[0] ??
      zones.find((z) => z.isHome) ??
      zones[0];
    if (!startZone) return;
    const res = findNearestSafeExit(
      zones,
      effectivePortals,
      startZone.id,
      mode,
      skipHostiles,
      nowMs
    );
    if (res.found && res.targetZone) {
      setActiveRoute(res);
      panToZone(res.targetZone.id);
      const kindLabel =
        res.exitKind === 'city'
          ? 'City'
          : res.exitKind === 'yellow'
          ? 'Yellow Zone'
          : 'Blue Zone';
      setStatusNotice(
        `Way out (${kindLabel}): ${res.totalHops}j from ${startZone.name} to ${res.targetZone.name}`
      );
    } else {
      setStatusNotice(res.reason || 'No reachable City, Yellow, or Blue exit found.');
    }
  };

  const handleToggleGoldRotation = () => {
    setGoldRotationOpen((prev) => {
      const next = !prev;
      if (next) {
        setRightTab(null);
        setActiveRotationLegStep(null);
        const loopZones = goldRotationPlan.startZone
          ? [goldRotationPlan.startZone, ...goldRotationPlan.stops.map((s) => s.zone)]
          : goldRotationPlan.stops.map((s) => s.zone);
        if (loopZones.length >= 2) {
          window.setTimeout(() => fitView(loopZones), 30);
        }
      }
      return next;
    });
  };

  const handleFocusRotationStopLeg = (stop: GoldRotationStop) => {
    setActiveRotationLegStep(stop.stepNumber);
    setActiveRoute(stop.legFromPrev.found ? stop.legFromPrev : null);
    panToZone(stop.zone.id);
  };

  const handleFocusRotationReturnHome = () => {
    if (!goldRotationPlan.returnHomeLeg?.found) return;
    setActiveRotationLegStep(null);
    setActiveRoute(goldRotationPlan.returnHomeLeg);
    if (goldRotationPlan.startZone) {
      panToZone(goldRotationPlan.startZone.id);
    }
  };

  const handleShowFullRotationLoop = () => {
    setActiveRotationLegStep(null);
    setActiveRoute(null);
    const loopZones = goldRotationPlan.startZone
      ? [goldRotationPlan.startZone, ...goldRotationPlan.stops.map((s) => s.zone)]
      : goldRotationPlan.stops.map((s) => s.zone);
    if (loopZones.length > 0) {
      fitView(loopZones);
    }
  };

  const handleClearRotationStopGold = async (stop: GoldRotationStop) => {
    await handleRestartZoneChestSlot(
      stop.zone.id,
      stop.actionSlot.slotId,
      stop.actionSlot.kind,
      stop.actionSlot.label
    );
    if (activeRotationLegStep === stop.stepNumber) {
      setActiveRotationLegStep(null);
      setActiveRoute(null);
    }
    setStatusNotice(`✓ Cleared ${stop.actionSlot.label} in ${stop.zone.name} — Gold rotation updated!`);
  };

  const handleSetRotationStartAsHome = (zoneId: string) => {
    const rawTarget = rawZones.find((z) => z.id === zoneId);
    if (!rawTarget) return;
    void handleUpdateZoneDetails(rawTarget.id, {
      chestStatus: rawTarget.chestStatus,
      respawnMins: 0,
      chestRespawnMsOverride: rawTarget.chestRespawnMs,
      powerCore: rawTarget.powerCore,
      crystalCreature: rawTarget.crystalCreature,
      redsCount: rawTarget.redsCount,
      notes: rawTarget.notes,
      rotation: rawTarget.rotation,
      isHome: true,
      features: rawTarget.features,
    });
    setStatusNotice(`🏠 Set ${rawTarget.name} as Home anchor for Gold rotation.`);
  };

  const handlePingZone = useCallback((zone: MappedZone) => {
    setPingedZoneId(zone.id);
    setPingToast(`🔔 Pinged ${zone.name} (${zone.tier})`);
    window.setTimeout(() => setPingedZoneId((p) => (p === zone.id ? null : p)), 1800);
    if (pingToastTimerRef.current !== null) {
      window.clearTimeout(pingToastTimerRef.current);
    }
    pingToastTimerRef.current = window.setTimeout(() => setPingToast(null), 2600);
  }, []);

  const handleTogglePortalPopover = useCallback((pid: string) => {
    setSelectedPortalId((prev) => (prev === pid ? null : pid));
  }, []);

  const handleOpenConnectFromNode = useCallback((zId: string) => {
    setConnectModal({
      open: true,
      mode: 'link',
      fromZoneId: zId,
      targetPos: null,
    });
  }, []);

  // Canvas Pointer & Wheel Event Handlers
  const handleCanvasWheel = (e: React.WheelEvent) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.09 : 0.91;

    setPanZoom((prev) => {
      const nextScale = Math.max(0.22, Math.min(1.65, prev.scale * factor));
      const worldX = (mouseX - prev.x) / prev.scale;
      const worldY = (mouseY - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: mouseX - worldX * nextScale,
        y: mouseY - worldY * nextScale,
      };
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setSelectedPortalId(null);
    panStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: panZoom.x,
      startPanY: panZoom.y,
    };
  };

  const handlePointerDownNode = (e: React.PointerEvent, zone: MappedZone) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    if (relinkPortalState) {
      if (isVirtualBridgeZoneId(zone.id)) {
        setRelinkPortalState(null);
        setStatusNotice('Save this World-filter bridge first before linking portals to it.');
        return;
      }
      const targetPortal = portals.find((p) => p.id === relinkPortalState.portalId);
      setRelinkPortalState(null);
      if (targetPortal) {
        const nextFrom =
          relinkPortalState.end === 'from' ? zone.id : targetPortal.fromZoneId;
        const nextTo =
          relinkPortalState.end === 'to' ? zone.id : targetPortal.toZoneId;
        void handleMovePortal(targetPortal.id, nextFrom, nextTo);
      }
      return;
    }

    if (plotRouteMode) {
      if (!plotFromZoneId) {
        setPlotFromZoneId(zone.id);
        setSelectedZoneId(zone.id);
      } else {
        const res = findShortestRoadPath(zones, effectivePortals, plotFromZoneId, zone.id, 0, nowMs);
        setActiveRoute(res);
        setPlotRouteMode(false);
        setPlotFromZoneId(null);
        if (!res.found) {
          setStatusNotice(res.reason || 'No active portal path connects those zones.');
        }
      }
      return;
    }

    setSelectedZoneId(zone.id);
    setActiveJumpZoneId(zone.id);
    setSelectedPortalId(null);
    if (isVirtualBridgeZoneId(zone.id)) {
      return;
    }
    nodeDragRef.current = {
      zoneId: zone.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startZoneX: zone.x,
      startZoneY: zone.y,
      latestX: zone.x,
      latestY: zone.y,
      moved: false,
    };
  };

  const handleZoomBy = useCallback((factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setPanZoom((prev) => {
      const nextScale = Math.max(0.22, Math.min(1.65, prev.scale * factor));
      const worldX = (cx - prev.x) / prev.scale;
      const worldY = (cy - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: cx - worldX * nextScale,
        y: cy - worldY * nextScale,
      };
    });
  }, []);

  const handleGlobalPointerMove = (e: React.PointerEvent) => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      const dx = (e.clientX - drag.startClientX) / panZoom.scale;
      const dy = (e.clientY - drag.startClientY) / panZoom.scale;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      const nextX = Math.round(drag.startZoneX + dx);
      const nextY = Math.round(drag.startZoneY + dy);
      drag.latestX = nextX;
      drag.latestY = nextY;
      setDragOverrides((prev) => ({
        ...prev,
        [drag.zoneId]: { x: nextX, y: nextY },
      }));
      return;
    }

    if (panStateRef.current) {
      const p = panStateRef.current;
      setPanZoom((prev) => ({
        ...prev,
        x: p.startPanX + (e.clientX - p.startClientX),
        y: p.startPanY + (e.clientY - p.startClientY),
      }));
    }
  };

  const handleGlobalPointerUp = () => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      nodeDragRef.current = null;
      setDragOverrides((prev) => {
        if (!(drag.zoneId in prev)) return prev;
        const copy = { ...prev };
        delete copy[drag.zoneId];
        return copy;
      });
      if (drag.moved && !isVirtualBridgeZoneId(drag.zoneId)) {
        const vDelta = worldFiltered.virtualDeltaByZoneId.get(drag.zoneId);
        const realX = drag.latestX - (vDelta?.dx ?? 0);
        const realY = drag.latestY - (vDelta?.dy ?? 0);
        void commitMoveZone(drag.zoneId, realX, realY);
      }
    }

    panStateRef.current = null;
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleCanvasWheel}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleGlobalPointerMove}
      onPointerUp={handleGlobalPointerUp}
      style={{
        backgroundColor: '#0b1220',
        backgroundImage:
          'linear-gradient(to right, rgba(148, 163, 184, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.06) 1px, transparent 1px), radial-gradient(circle at 50% 45%, rgba(30, 58, 138, 0.22) 0%, rgba(11, 18, 32, 0) 70%)',
        backgroundSize: `${64 * panZoom.scale}px ${64 * panZoom.scale}px, ${64 * panZoom.scale}px ${64 * panZoom.scale}px, 100% 100%`,
        backgroundPosition: `${panZoom.x}px ${panZoom.y}px, ${panZoom.x}px ${panZoom.y}px, 0 0`,
        touchAction: 'none',
      }}
      className="relative w-screen h-screen overflow-hidden select-none text-white"
    >
      {/* Left-Side Road Filters Menu: Clear All at Once Toggle, Focus Filter & Live World Jump */}
      <LeftCommandMenu
        groups={groups}
        isRoomClientMode={isRoomClientMode}
        open={leftMenuOpen}
        onOpenChange={setLeftMenuOpen}
        huntFilter={huntFilter}
        resourceFilter={resourceFilter}
        skipHostiles={skipHostiles}
        onChangeHuntFilter={setHuntFilter}
        onChangeResourceFilter={setResourceFilter}
        onToggleSkipHostiles={() => setSkipHostiles((v) => !v)}
        onBestRoute={handleBestRoute}
        goldRotationOpen={goldRotationOpen}
        goldRotationCount={goldRotationPlan.actualCount}
        goldRotationTarget={rotationTargetCount}
        onToggleGoldRotation={handleToggleGoldRotation}
        clearAllMode={clearAllMode}
        onToggleClearAllMode={handleToggleClearAllMode}
        worldJumpFilter={worldJumpFilter}
        maxLiveWorldJumps={roomMaxLiveWorldJumps}
        onChangeWorldJumpFilter={handleChangeWorldJumpFilter}
        mergeCountsByHop={worldFiltered.mergeCountsByHop}
        mergeCountAll={worldFiltered.mergeCountAll}
        originGroupCount={worldFiltered.originGroups.length}
        worldBridgeCount={worldBridgeCount}
        onOpenWorldBridges={() => setWorldBridgeOpen(true)}
        onSaveVirtualMerges={
          worldFiltered.appliedBridges.length > 0 ? handleSaveVirtualMerges : undefined
        }
      />

      {/* Floating Toolbars, Filter Bar & Docks */}
      <CanvasToolbars
        zones={zones}
        visibleZones={visibleZones}
        nowMs={nowMs}
        huntFilter={huntFilter}
        resourceFilter={resourceFilter}
        skipHostiles={skipHostiles}
        onChangeHuntFilter={setHuntFilter}
        onChangeResourceFilter={setResourceFilter}
        onToggleSkipHostiles={() => setSkipHostiles((v) => !v)}
        plotRouteMode={plotRouteMode}
        plotFromZoneId={plotFromZoneId}
        activeRoute={activeRoute}
        groups={groups}
        activeJumpId={currentActiveGroup?.id ?? null}
        playerZoneId={playerZoneId}
        selectedZoneId={selectedZoneId}
        onSetPlayerZone={(zid) => handleSetPlayerZone(zid)}
        onJumpToPlayer={handleJumpToPlayer}
        isolateActiveJump={isolateActiveJump}
        onToggleIsolateActiveJump={() => {
          const next = !isolateActiveJump;
          setIsolateActiveJump(next);
          pendingFilterFitRef.current = true;
        }}
        onToggleGroupHome={(grp) => void handleToggleGroupHome(grp)}
        onRequestDeleteGroup={(grp) => setPendingDeleteGroup(grp)}
        onFitView={() => fitView(visibleZones)}
        onFocusGroup={fitGroupView}
        onTidyGroups={() => void handleTidyGroups()}
        autoOrganizeMaps={autoOrganizeMaps}
        onToggleAutoOrganizeMaps={handleToggleAutoOrganizeMaps}
        onZoomIn={() => handleZoomBy(1.18)}
        onZoomOut={() => handleZoomBy(0.84)}
        onTogglePlotRoute={() => {
          setPlotRouteMode((v) => !v);
          setPlotFromZoneId(null);
        }}
        onClearRoute={() => {
          pendingRouteRestoreRef.current = null;
          setActiveRoute(null);
        }}
        onSelectZone={(id) => panToZone(id)}
        onOpenAddZoneModal={() => {
          const activeGroupZones = (currentActiveGroup?.zones ?? visibleZones).filter(
            (z) => !isVirtualBridgeZoneId(z.id)
          );
          const selectedInActive =
            selectedZoneId && activeGroupZones.some((z) => z.id === selectedZoneId)
              ? selectedZoneId
              : undefined;
          setConnectModal({
            open: true,
            mode: rawZones.length === 0 ? 'new_jump' : 'link',
            fromZoneId:
              selectedInActive ??
              currentActiveGroup?.homeZone?.id ??
              activeGroupZones[0]?.id ??
              rawZones[0]?.id,
            targetPos: null,
          });
        }}
        onOpenNewJumpModal={() =>
          setConnectModal({
            open: true,
            mode: 'new_jump',
            fromZoneId: undefined,
            targetPos: null,
          })
        }
        onOpenAvaNamer={() => setActiveOverlay('namer')}
        onOpenGoldenFinder={(tab = 'finder') => {
          setFinderInitialTab(tab);
          setActiveOverlay('finder');
        }}
        onOpenAiScout={() => setActiveOverlay('ai')}
        onOpenRoomSync={() => setActiveOverlay('room')}
        onOpenServerRooms={!isRoomClientMode ? () => setServerRoomsOpen(true) : undefined}
        onOpenResetAll={!isRoomClientMode ? () => setResetAllConfirmOpen(true) : undefined}
        isRoomClientMode={isRoomClientMode}
        onOpenWorldBridges={() => setWorldBridgeOpen(true)}
        worldBridgeCount={worldBridgeCount}
        worldJumpFilter={worldJumpFilter}
        maxLiveWorldJumps={roomMaxLiveWorldJumps}
        onChangeWorldJumpFilter={handleChangeWorldJumpFilter}
        mergeCountsByHop={worldFiltered.mergeCountsByHop}
        mergeCountAll={worldFiltered.mergeCountAll}
        originGroupCount={worldFiltered.originGroups.length}
        mergedMetaByZoneId={worldFiltered.mergedMetaByZoneId}
        onSaveVirtualMerges={
          worldFiltered.appliedBridges.length > 0 ? handleSaveVirtualMerges : undefined
        }
        portals={effectivePortals}
        onBestRoute={handleBestRoute}
        onFindSafeExit={handleFindSafeExit}
        goldRotationOpen={goldRotationOpen}
        goldRotationCount={goldRotationPlan.actualCount}
        goldRotationTarget={rotationTargetCount}
        onToggleGoldRotation={handleToggleGoldRotation}
        isModalOpen={
          activeOverlay !== 'none' ||
          connectModal.open ||
          worldBridgeOpen ||
          Boolean(pendingDeleteGroup)
        }
        leftMenuOpen={leftMenuOpen}
        jumpListOpen={jumpListOpen}
        onChangeJumpListOpen={setJumpListOpen}
        filterMenuOpen={filterMenuOpen}
        onChangeFilterMenuOpen={setFilterMenuOpen}
        rightTab={rightTab}
        onChangeRightTab={(nextTab) => {
          if (nextTab) setGoldRotationOpen(false);
          setRightTab(nextTab);
        }}
        scheduleOverride={scheduleOverride}
        onChangeScheduleOverride={setScheduleOverride}
        showLocalTime={showLocalTime}
        onToggleShowLocalTime={() => setShowLocalTime((v) => !v)}
        soundEnabled={soundEnabled}
        onToggleSoundEnabled={() => setSoundEnabled((v) => !v)}
        activeChestTimerCount={activeChestTimerCount}
        standaloneChestTimers={standaloneChestTimers}
        relinkPortalLabel={relinkPortalLabel}
        onCancelRelink={() => setRelinkPortalState(null)}
        mirrorLiveStatus={mirrorLiveStatus}
        mirrorPeerCount={mirrorPeerCount}
        roomClientsOnline={roomClientsOnline}
        activeRoomCount={totalActiveRoomCount}
      />

      <OfflineIndicator />

      {/* Transient Ping / Status Toast + 1-Click Undo / Unused Map Cleanup */}
      {(pingToast || statusNotice) && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 pointer-events-auto">
          <div className="px-4 py-2 rounded-full bg-gray-900/95 border border-blue-400/70 text-xs font-semibold text-white shadow-2xl flex items-center gap-2.5">
            <span>{pingToast || statusNotice}</span>
            {statusNotice && relinkOrphanCleanup && (
              <button
                type="button"
                onClick={() => {
                  const targetId = relinkOrphanCleanup.id;
                  setRelinkOrphanCleanup(null);
                  void handleDeleteZone(targetId);
                }}
                className="px-2.5 py-0.5 rounded-full bg-red-500/25 hover:bg-red-500/40 border border-red-400 text-red-200 text-[11px] font-bold"
              >
                Delete unused {relinkOrphanCleanup.name}
              </button>
            )}
            {statusNotice && lastDeletedSnapshot && (
              <button
                type="button"
                onClick={() => void handleUndoDelete()}
                className="px-2 py-0.5 rounded-full bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400 text-amber-200 text-[11px] font-bold"
              >
                Undo
              </button>
            )}
            {statusNotice && !lastDeletedSnapshot && lastOrganizedSnapshot && (
              <button
                type="button"
                onClick={() => void handleUndoOrganize()}
                className="px-2 py-0.5 rounded-full bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400 text-emerald-200 text-[11px] font-bold"
              >
                Undo
              </button>
            )}
            {statusNotice && (
              <button
                type="button"
                onClick={() => {
                  setStatusNotice(null);
                  setLastDeletedSnapshot(null);
                  setLastOrganizedSnapshot(null);
                  setRelinkOrphanCleanup(null);
                }}
                className="text-gray-400 hover:text-white"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive World Canvas Transform Layer */}
      <div
        style={{
          transform: `translate(${panZoom.x}px, ${panZoom.y}px) scale(${panZoom.scale})`,
          transformOrigin: '0 0',
        }}
        className="absolute inset-0 pointer-events-none"
      >
        {/* Jump Group Region Frames */}
        {(groups.length > 1 || (visibleGroups.length === 1 && !isolateActiveJump) || worldJumpFilter > 0) &&
          visibleGroups.map((grp) => {
            const mergedMeta =
              grp.zones.length > 0
                ? worldFiltered.mergedMetaByZoneId.get(grp.zones[0].id)
                : undefined;
            const isMergedGroup = Boolean(mergedMeta && mergedMeta.originGroupCount > 1);
            const firstRealZoneId =
              grp.zones.find((z) => !isVirtualBridgeZoneId(z.id))?.id ?? grp.zones[0]?.id;
            const grpHasEditableZone = grp.zones.some((z) => !isVirtualBridgeZoneId(z.id));

            return (
              <div
                key={grp.id}
                style={{
                  position: 'absolute',
                  left: grp.bounds.minX,
                  top: grp.bounds.minY,
                  width: grp.bounds.width,
                  height: grp.bounds.height,
                  border: `2px dashed ${isMergedGroup ? '#22d3ee' : grp.palette.border}`,
                  backgroundColor: isMergedGroup ? 'rgba(8, 51, 68, 0.16)' : grp.palette.bg,
                  borderRadius: 36,
                }}
                className="pointer-events-none"
              >
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`pointer-events-auto absolute left-7 flex flex-col items-start gap-1 ${
                    !isRoomClientMode && grp.teamNames.length > 0 ? '-top-11' : '-top-5'
                  }`}
                >
                  {!isRoomClientMode && grp.teamNames.length > 0 && (
                    <div
                      title={
                        grp.teamRoomCodes.length > 0
                          ? `Mapped by: ${grp.teamNames.join(', ')} (${grp.teamRoomCodes.join(', ')})`
                          : `Mapped by: ${grp.teamNames.join(', ')}`
                      }
                      className="px-2.5 py-0.5 rounded-full border border-amber-400/75 bg-slate-950/90 text-amber-200 text-[11px] font-extrabold shadow-md backdrop-blur-md flex items-center gap-1.5 whitespace-nowrap tracking-wide"
                    >
                      <span aria-hidden="true">👥</span>
                      <span>
                        {grp.teamNames.slice(0, 2).join(', ')}
                        {grp.teamNames.length > 2 ? ` +${grp.teamNames.length - 2}` : ''}
                      </span>
                    </div>
                  )}
                  <div
                    style={{
                      backgroundColor: grp.palette.badgeBg,
                      borderColor: isMergedGroup ? '#22d3ee' : grp.palette.badgeBorder,
                      color: grp.palette.badgeText,
                    }}
                    className="px-3 py-1 rounded-full border text-xs font-bold shadow-lg backdrop-blur-md flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: grp.palette.dot }}
                    />
                    <span>{grp.label}</span>
                  {isMergedGroup && mergedMeta && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/20 border border-dashed border-cyan-300/75 text-cyan-100 text-[10px] font-extrabold">
                      <span>✨ Merged ({mergedMeta.originLabels.join(' + ')})</span>
                      <button
                        type="button"
                        onClick={() => handleChangeWorldJumpFilter(0)}
                        title="Revert back to Origin Jump Groups"
                        className="ml-0.5 px-1.5 py-0 rounded bg-slate-900/70 hover:bg-slate-800 text-emerald-200 text-[9px] font-bold"
                      >
                        Origin
                      </button>
                      {worldFiltered.appliedBridges.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleSaveVirtualMerges()}
                          title="Save merged World bridges permanently"
                          className="px-1.5 py-0 rounded bg-teal-500 hover:bg-teal-400 text-slate-950 text-[9px] font-extrabold"
                        >
                          💾 Save
                        </button>
                      )}
                    </span>
                  )}
                  {grp.homeZone && (
                    <span className="text-[11px] font-semibold text-emerald-200/95">
                      · 🏠 {grp.homeZone.name}
                    </span>
                  )}
                  {playerZoneId && grp.zoneIds.has(playerZoneId) && (
                    <button
                      type="button"
                      onClick={handleJumpToPlayer}
                      title="Jump directly to your character's map"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-400/90 hover:bg-cyan-300 text-slate-950 font-extrabold text-[11px] shadow-md transition-colors"
                    >
                      <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {grp.zones.find((z) => z.id === playerZoneId)?.name ?? 'You'}
                      </span>
                    </button>
                  )}
                  <span className="font-mono opacity-85 text-[11px]">{grp.zones.length}m</span>
                  {grp.largeGoldCount > 0 && (
                    <span
                      title="Large Gold Chests"
                      className="px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-300/75 text-amber-200 font-mono text-[11px] font-extrabold"
                    >
                      👑 {grp.largeGoldCount} Large
                    </span>
                  )}
                  {grp.smallGoldCount > 0 && (
                    <span
                      title="Small Gold Chests"
                      className="px-1.5 py-0.5 rounded bg-yellow-500/20 border border-yellow-400/60 text-yellow-100 font-mono text-[11px] font-bold"
                    >
                      {grp.smallGoldCount} Small
                    </span>
                  )}
                  {grp.openWindowCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/30 border border-emerald-400/75 text-emerald-100 font-mono text-[11px] font-bold">
                      🔔 {grp.openWindowCount} Open
                    </span>
                  )}
                  {grp.nextChestOpenAtMs && grp.nextChestOpenAtMs > nowMs && (
                    <span
                      title={`Shortest wait until next chest window opens in ${grp.label}`}
                      className="px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400/75 text-amber-100 font-mono text-[11px] font-bold"
                    >
                      ⏱ Next {formatShortDuration(grp.nextChestOpenAtMs - nowMs)}
                    </span>
                  )}
                  {grpHasEditableZone && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const preferred =
                            selectedZoneId &&
                            !isVirtualBridgeZoneId(selectedZoneId) &&
                            grp.zoneIds.has(selectedZoneId)
                              ? selectedZoneId
                              : grp.homeZone
                              ? grp.homeZone.id
                              : grp.zones.find((z) => !isVirtualBridgeZoneId(z.id))?.id ??
                                firstRealZoneId;
                          setConnectModal({
                            open: true,
                            mode: 'link',
                            fromZoneId: preferred,
                            targetPos: null,
                          });
                        }}
                        className="ml-1 px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white"
                      >
                        + Link
                      </button>
                      <button
                        type="button"
                        title={
                          grp.hasHome
                            ? `Active Home (${grp.homeZone?.name ?? grp.label}) — click to deactivate`
                            : `Set ${grp.label} as the single Active Home`
                        }
                        onClick={() => void handleToggleGroupHome(grp)}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold transition-colors ${
                          grp.hasHome
                            ? 'bg-emerald-600/80 hover:bg-emerald-500 text-white'
                            : 'bg-white/15 hover:bg-white/25 text-slate-200'
                        }`}
                      >
                        {grp.hasHome ? '🏠 Active' : '🏠 Off'}
                      </button>
                      <button
                        type="button"
                        title={`Delete ${grp.label}`}
                        onClick={() => setPendingDeleteGroup(grp)}
                        className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white bg-red-700/80 hover:bg-red-600 transition-colors"
                      >
                        🗑
                      </button>
                    </>
                  )}
                  </div>
                </div>
              </div>
            );
          })}

        {/* Portal Connection Cubic Bezier Edges SVG Layer */}
        <ConnectionEdgeSvgLayer
          zones={visibleZones}
          portals={visiblePortals}
          plottedPortalIds={plottedPortalIds}
          rotationPortalIds={goldRotationOpen ? goldRotationPlan.allLegPortalIds : undefined}
          nowMs={nowMs}
          onTogglePopover={handleTogglePortalPopover}
        />

        {/* Diamond Zone Nodes Layer */}
        <div className="pointer-events-auto">
          {visibleZones.map((zone) => (
            <ZoneNode
              key={zone.id}
              zone={zone}
              huntFilter={huntFilter}
              resourceFilter={resourceFilter}
              clearAllMode={clearAllMode}
              showLocalTime={showLocalTime}
              isRouteEnd={
                activeRoute?.found
                  ? activeRoute.targetZone?.id === zone.id ||
                    plotFromZoneId === zone.id
                  : plotFromZoneId === zone.id
              }
              isPlotRouteMode={plotRouteMode || Boolean(relinkPortalState)}
              isSelected={selectedZoneId === zone.id}
              isPlayerHere={playerZoneId === zone.id}
              isPinged={pingedZoneId === zone.id}
              rotationStepNumber={
                goldRotationOpen ? goldRotationPlan.stopNumberByZoneId.get(zone.id) ?? null : null
              }
              isRotationStart={goldRotationOpen && goldRotationPlan.startZone?.id === zone.id}
              nowMs={nowMs}
              onPointerDownNode={handlePointerDownNode}
              onPingZone={handlePingZone}
              onSetPlayerHere={(zid) => handleSetPlayerZone(zid, { toggle: true })}
              onSaveZone={handleUpdateZoneDetails}
              onDeleteZone={handleDeleteZone}
              onOpenConnectModalFromNode={handleOpenConnectFromNode}
              onSaveVirtualMerges={
                worldFiltered.appliedBridges.length > 0 ? handleSaveVirtualMerges : undefined
              }
            />
          ))}
        </div>

        {/* Floating Midpoint Link Timer & Slot Pills Layer */}
        <div className="pointer-events-auto">
          <ConnectionEdgePillsLayer
            zones={visibleZones}
            allZones={rawZones}
            portals={visiblePortals}
            plottedPortalIds={plottedPortalIds}
            rotationPortalIds={goldRotationOpen ? goldRotationPlan.allLegPortalIds : undefined}
            nowMs={nowMs}
            selectedPortalId={selectedPortalId}
            onSelectPortal={setSelectedPortalId}
            onUpdatePortal={handleUpdatePortal}
            onMovePortal={handleMovePortal}
            onStartPickPortalEndpoint={(portalId, end) => {
              setPlotRouteMode(false);
              setPlotFromZoneId(null);
              setRelinkPortalState({ portalId, end });
            }}
            onDeletePortal={handleDeletePortal}
            onSaveVirtualMerges={
              worldFiltered.appliedBridges.length > 0 ? handleSaveVirtualMerges : undefined
            }
          />
        </div>
      </div>

      {/* Live Home-to-10-Golden Rotation Planner Drawer */}
      <GoldRotationPanel
        isOpen={goldRotationOpen}
        plan={goldRotationPlan}
        targetCount={rotationTargetCount}
        includeWaiting={rotationIncludeWaiting}
        activeLegStep={activeRotationLegStep}
        skippedCount={excludedRotationZoneIds.size}
        nowMs={nowMs}
        worldJumpFilter={worldJumpFilter}
        worldBridgeCount={worldFiltered.mergeCountAll}
        isRoomClientMode={isRoomClientMode}
        onChangeTargetCount={(next) =>
          setRotationTargetCount(Math.max(1, Math.min(10, Math.round(next))))
        }
        onToggleIncludeWaiting={() => setRotationIncludeWaiting((v) => !v)}
        onFocusStopLeg={handleFocusRotationStopLeg}
        onFocusReturnHome={handleFocusRotationReturnHome}
        onShowFullLoop={handleShowFullRotationLoop}
        onClearStopGold={handleClearRotationStopGold}
        onSkipStop={(zid) =>
          setExcludedRotationZoneIds((prev) => {
            const next = new Set(prev);
            next.add(zid);
            return next;
          })
        }
        onResetSkipped={() => setExcludedRotationZoneIds(new Set())}
        onSetStartAsHome={handleSetRotationStartAsHome}
        onExpandWorldAll={() => handleChangeWorldJumpFilter(99)}
        onClose={() => setGoldRotationOpen(false)}
      />

      {/* Empty Canvas Start Prompt */}
      {zones.length === 0 && (
        <div className="fixed inset-0 z-20 pointer-events-none flex items-center justify-center p-4">
          <div className="pointer-events-auto bg-gray-900/90 border border-gray-700 rounded-2xl p-6 text-center max-w-sm shadow-2xl backdrop-blur-xl space-y-3">
            <h2 className="text-base font-bold text-white">No Jump Groups on Canvas</h2>
            <p className="text-xs text-gray-400">
              Start a new jump from any Royal City, Brecilien, or Ava Road using 3+3 shorthand.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  setConnectModal({
                    open: true,
                    mode: 'new_jump',
                    fromZoneId: undefined,
                    targetPos: null,
                  })
                }
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold"
              >
                + Start New Jump
              </button>
              {lastDeletedSnapshot && (
                <button
                  type="button"
                  onClick={() => void handleUndoDelete()}
                  className="px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400 text-amber-200 text-xs font-bold"
                >
                  Undo Delete
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Link / New Jump Modal */}
      <ReportConnectionModal
        key={`${connectModal.open}-${connectModal.mode ?? 'link'}-${connectModal.fromZoneId ?? ''}`}
        isOpen={connectModal.open}
        zones={rawZones}
        zoneToGroup={originZoneToGroup}
        activeHuntFilter={huntFilter}
        initialMode={connectModal.mode}
        initialFromZoneId={connectModal.fromZoneId}
        initialTargetPos={connectModal.targetPos}
        onClose={() => setConnectModal({ open: false })}
        onSubmitConnection={handleSubmitConnection}
      />

      {/* Live Server Client & Map Sync Modal */}
      <RoomSyncModal
        isOpen={activeOverlay === 'room'}
        zones={rawZones}
        portals={portals}
        onClose={() => setActiveOverlay('none')}
        onResetLocalStarter={() => {
          pendingRouteRestoreRef.current = null;
          mirrorTombstonesRef.current = { zones: {}, portals: {} };
          pendingClearedTombstonesRef.current.zones.clear();
          pendingClearedTombstonesRef.current.portals.clear();
          skipNextMirrorPushRef.current = true;
          const resetSnap: LocalSnapshot = isRoomClientMode
            ? { zones: [], portals: [], logs: [], savedAtMs: Date.now() }
            : createStarterExpeditionData(Date.now(), 'local-scout');
          setLocalData(resetSnap);
          setActiveRoute(null);
          setActiveJumpZoneId(null);
          setLastDeletedSnapshot(null);
          hasFittedOnce.current = false;
        }}
        onResetServerMirror={
          !isRoomClientMode
            ? async () => {
                const tok = adminTokenRef.current;
                if (!tok) {
                  setStatusNotice('Sign in to Server Admin before resetting the server.');
                  return;
                }
                const resetNow = Date.now();
                const starter = createStarterExpeditionData(resetNow, 'local-scout');
                try {
                  const res = await fetch('/api/mirror/reset', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${tok}`,
                    },
                    body: JSON.stringify({
                      sourceClientId: mirrorClientIdRef.current,
                      zones: starter.zones,
                      portals: starter.portals,
                    }),
                  });
                  if (res.status === 401 || res.status === 403) {
                    clearSavedAdminToken();
                    adminTokenRef.current = '';
                    setAdminToken('');
                    setStatusNotice('Admin session expired — enter your password again.');
                    return;
                  }
                  if (!res.ok) {
                    setStatusNotice(`Server reset failed (HTTP ${res.status}).`);
                    return;
                  }
                  pendingRouteRestoreRef.current = null;
                  mirrorTombstonesRef.current = { zones: {}, portals: {} };
                  pendingClearedTombstonesRef.current.zones.clear();
                  pendingClearedTombstonesRef.current.portals.clear();
                  suppressedMirrorDeleteCanonsRef.current.clear();
                  latestRemoteMirrorRef.current = null;
                  skipNextMirrorPushRef.current = true;
                  lastOwnEditAtMsRef.current = resetNow;
                  lastPushedMirrorSigRef.current = buildMirrorSnapshotSignature(
                    starter.zones,
                    starter.portals
                  );
                  localDataRef.current = starter;
                  saveLocalExpeditionSync(starter);
                  setLocalData(starter);
                  setActiveRoute(null);
                  setActiveJumpZoneId(null);
                  setLastDeletedSnapshot(null);
                  hasFittedOnce.current = false;
                  const payload = (await res.json()) as { resetAtMs?: number };
                  if (typeof payload.resetAtMs === 'number' && payload.resetAtMs > 0) {
                    lastSeenMirrorResetAtMsRef.current = Math.max(
                      lastSeenMirrorResetAtMsRef.current,
                      payload.resetAtMs
                    );
                  }
                  setStatusNotice('🔄 Reset server & all connected clients to starter Brecilien.');
                } catch {
                  setStatusNotice('Reset failed (server temporarily unreachable).');
                }
              }
            : undefined
        }
        onImportLocalSnapshot={(importedZones, importedPortals) => {
          pendingRouteRestoreRef.current = null;
          clearMirrorTombstonesFor(importedZones, importedPortals, importedZones);
          setLocalData({
            zones: importedZones,
            portals: importedPortals,
            logs: [],
          });
          setActiveRoute(null);
          setActiveJumpZoneId(null);
          setLastDeletedSnapshot(null);
          hasFittedOnce.current = false;
        }}
        autoMirrorSameMaps={autoMirrorSameMaps}
        mirrorLiveStatus={mirrorLiveStatus}
        mirrorPeerCount={mirrorPeerCount}
        roomClientsOnline={roomClientsOnline}
        activeRoomCount={totalActiveRoomCount}
        onToggleAutoMirrorSameMaps={
          !isRoomClientMode ? () => setAutoMirrorSameMaps((v) => !v) : undefined
        }
        onSyncMirrorNow={!isRoomClientMode ? handleSyncMirrorNow : undefined}
        onForcePullAllMirror={!isRoomClientMode ? handleForcePullAllMirror : undefined}
        onOpenServerRooms={!isRoomClientMode ? () => setServerRoomsOpen(true) : undefined}
        onRecoverLocalBackup={
          !isRoomClientMode
            ? async () => {
          const syncCandidate = findRichestLocalBackupSync();
          const idbCandidate = await recoverLocalExpeditionFromBackup();
          const candidates = [syncCandidate, idbCandidate].filter(
            (c): c is LocalSnapshot => Boolean(c && (c.zones.length > 0 || c.portals.length > 0))
          );
          if (candidates.length === 0) {
            setStatusNotice('No older local backup found in this browser window.');
            return;
          }
          candidates.sort(
            (a, b) =>
              b.zones.length + b.portals.length - (a.zones.length + a.portals.length)
          );
          const best = candidates[0];
          localDataRef.current = best;
          setLocalData(best);
          saveLocalExpeditionSync(best);
          setActiveRoute(null);
          setLastDeletedSnapshot(null);
          hasFittedOnce.current = false;
          setStatusNotice(
            `♻️ Recovered ${best.zones.length} local map${best.zones.length === 1 ? '' : 's'} & ${best.portals.length} link${best.portals.length === 1 ? '' : 's'} from backup.`
          );
        }
            : undefined
        }
      />

      {/* Ava Namer & Batch Scanner Modal */}
      <AvaNamerModal
        isOpen={activeOverlay === 'namer'}
        existingZoneNames={zones.map((z) => z.name)}
        onClose={() => setActiveOverlay('none')}
        onAddRoadToMap={handleAddDecodedToMap}
      />

      {/* Zone Finder, Best Route & Live Timers Modal */}
      <GoldenFinderModal
        isOpen={activeOverlay === 'finder'}
        initialSubTab={finderInitialTab}
        zones={zones}
        portals={effectivePortals}
        logs={logs}
        nowMs={nowMs}
        huntFilter={huntFilter}
        resourceFilter={resourceFilter}
        skipHostiles={skipHostiles}
        scheduleOverride={scheduleOverride}
        onChangeScheduleOverride={setScheduleOverride}
        showLocalTime={showLocalTime}
        onToggleShowLocalTime={() => setShowLocalTime((v) => !v)}
        soundEnabled={soundEnabled}
        onToggleSoundEnabled={() => setSoundEnabled((v) => !v)}
        standaloneChestTimers={standaloneChestTimers}
        onQuickAddChestCleared={handleQuickAddChestCleared}
        onRestartZoneChestSlot={handleRestartZoneChestSlot}
        onClearZoneChestSlot={handleClearZoneChestSlot}
        onRestartStandaloneChest={handleRestartStandaloneChest}
        onDeleteStandaloneChest={handleDeleteStandaloneChest}
        onChangeHuntFilter={setHuntFilter}
        onChangeResourceFilter={setResourceFilter}
        onToggleSkipHostiles={() => setSkipHostiles((v) => !v)}
        onClose={() => setActiveOverlay('none')}
        onHighlightRoute={(route) => {
          setActiveRoute(route);
          if (route.targetZone) panToZone(route.targetZone.id);
        }}
        onAddCatalogRoad={handleAddCatalogRoad}
        onJumpToZone={(id) => panToZone(id)}
        onUpdatePortal={handleUpdatePortal}
        onDeletePortal={(id) => handleDeletePortal(id, false)}
      />

      {/* Albion Online Gemini AI Tactical Scout Modal */}
      <AvaAiScoutModal
        isOpen={activeOverlay === 'ai'}
        zones={zones}
        portals={effectivePortals}
        selectedZoneId={selectedZoneId}
        nowMs={nowMs}
        huntFilter={huntFilter}
        resourceFilter={resourceFilter}
        skipHostiles={skipHostiles}
        onClose={() => setActiveOverlay('none')}
        onJumpToZone={(id) => panToZone(id)}
      />

      {/* World Map Bridges, Far-Jump Merge & Auto-Cleanup Modal */}
      <WorldBridgeModal
        isOpen={worldBridgeOpen}
        groups={worldFiltered.originGroups}
        zones={rawZones}
        portals={portals}
        playerZoneId={playerZoneId}
        autoPruneDeadBridges={autoPruneDeadBridges}
        worldJumpFilter={worldJumpFilter}
        onChangeWorldJumpFilter={handleChangeWorldJumpFilter}
        virtualMergeCount={worldFiltered.appliedBridges.length}
        onSaveVirtualMerges={handleSaveVirtualMerges}
        onToggleAutoPrune={() => setAutoPruneDeadBridges((v) => !v)}
        onApplyGroupBridge={handleApplyGroupBridge}
        onApplyHubBridge={handleApplyHubBridge}
        onCleanDeadWorldBridges={handleCleanDeadWorldBridges}
        onOpenNewJumpWithWorld={() =>
          setConnectModal({
            open: true,
            mode: 'new_jump',
            fromZoneId: undefined,
            targetPos: null,
          })
        }
        onClose={() => setWorldBridgeOpen(false)}
        roomBridgeLimit={
          isRoomClientMode && roomState
            ? {
                used: portals.filter((p) => isWorldPortal(p)).length,
                max: roomState.rules.maxWorldBridgeLinks,
              }
            : null
        }
        maxLiveWorldJumps={roomMaxLiveWorldJumps}
      />

      {/* Team Room Client Lobby & Live Bar (Default for ALL users, including ais-dev-*) */}
      {isRoomClientMode && !roomState && (
        <RoomClientLobby
          initialCode={urlRoomMeta.initialCode}
          defaultCallsign={roomCallsign}
          busy={roomBusy}
          error={roomAuthError}
          lockUntilMs={roomLockUntilMs}
          onCreateRoom={handleCreateTeamRoom}
          onJoinRoom={handleJoinTeamRoom}
          onClearError={() => setRoomAuthError(null)}
        />
      )}
      {isRoomClientMode && roomState && (
        <RoomClientBar
          room={roomState}
          role={roomCallsign}
          onChangeRole={handleChangeRoomRole}
          liveStatus={roomLiveStatus}
          isCreator={!roomState.creatorClientId || roomState.creatorClientId === mirrorClientIdRef.current}
          currentClientId={mirrorClientIdRef.current}
          canUndo={roomUndoCount > 0}
          onUndo={handleUndoRoomEdit}
          onKickMember={handleKickRoomMember}
          onRequestResetRoom={() => setResetAllConfirmOpen(true)}
          onLeaveRoom={handleLeaveTeamRoom}
        />
      )}

      {/* Server Admin — Multi-Room Control Panel (Authenticated Admin Side Only) */}
      {!isRoomClientMode && (
        <ServerRoomsPanel
          isOpen={serverRoomsOpen}
          onClose={() => setServerRoomsOpen(false)}
          onMergeRoomIntoServer={handleMergeRoomIntoServer}
          liveSyncTick={roomSyncTick}
          externalAdminToken={adminToken}
          onAdminSignedOut={handleAdminSignOut}
        />
      )}

      {/* Clean All Jumps (Reset App) Confirmation Modal */}
      {resetAllConfirmOpen && (
        <div
          onClick={() => !resetAllBusy && setResetAllConfirmOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-rose-500/50 shadow-2xl p-5 text-white space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">Clean All Jumps?</h3>
                <p className="text-xs text-slate-300 mt-1">
                  {isRoomClientMode
                    ? 'This clears every map and link inside your team room for everyone in it. The Server Admin map stays untouched.'
                    : 'This clears every map and link on the Server Admin map back to a clean empty canvas. A safety restore point is saved automatically first.'}
                </p>
              </div>
              <button
                type="button"
                disabled={resetAllBusy}
                onClick={() => setResetAllConfirmOpen(false)}
                className="text-slate-400 hover:text-white text-sm px-1.5 py-0.5 disabled:opacity-40"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {!isRoomClientMode && (
              <label className="flex items-center gap-2 text-xs text-slate-200 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetAllIncludeRooms}
                  onChange={(e) => setResetAllIncludeRooms(e.target.checked)}
                  className="accent-rose-400"
                />
                <span>Also clear all active team rooms</span>
              </label>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={resetAllBusy}
                onClick={() => setResetAllConfirmOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetAllBusy}
                onClick={async () => {
                  setResetAllBusy(true);
                  try {
                    const resetNow = Date.now();
                    const emptySnap: LocalSnapshot = {
                      zones: [],
                      portals: [],
                      logs: [],
                      savedAtMs: resetNow,
                    };
                    if (isRoomClientMode && activeRoomCode) {
                      const tok = roomMemberTokenRef.current;
                      const res = await fetch(
                        `/api/rooms/${encodeURIComponent(activeRoomCode)}/reset`,
                        {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
                          },
                        }
                      );
                      const data = (await res.json()) as {
                        ok?: boolean;
                        resetAtMs?: number;
                        error?: string;
                        state?: RoomPublicState;
                      };
                      if (!res.ok) {
                        setStatusNotice(data.error || 'Could not clear room.');
                        return;
                      }
                      // Explicitly wipe tombstones, undo, selection, and bump epoch so post-clean edits work reliably
                      roomSessionEpochRef.current += 1;
                      mirrorTombstonesRef.current = { zones: {}, portals: {} };
                      pendingClearedTombstonesRef.current.zones.clear();
                      pendingClearedTombstonesRef.current.portals.clear();
                      suppressedMirrorDeleteCanonsRef.current.clear();
                      inFlightZoneIdsRef.current.clear();
                      soloActiveProtectedIdsRef.current.clear();
                      deletingSoloZoneIdsRef.current.clear();
                      expiringPortalIdsRef.current.clear();
                      pendingRouteRestoreRef.current = null;
                      roomUndoStackRef.current = [];
                      setRoomUndoCount(0);
                      if (data.state) {
                        applyAuthoritativeRoomState(data.state, true, { silent: true });
                        lastSeenRoomResetAtMsRef.current = Math.max(
                          lastSeenRoomResetAtMsRef.current,
                          data.resetAtMs ?? data.state.resetAtMs ?? resetNow
                        );
                      } else {
                        const currentLocalSig = buildMirrorSnapshotSignature(
                          localDataRef.current.zones,
                          localDataRef.current.portals
                        );
                        skipNextRoomPushRef.current = currentLocalSig !== '';
                        lastPushedRoomSigRef.current = '';
                        lastConfirmedRoomSnapRef.current = { zones: [], portals: [] };
                        localDataRef.current = emptySnap;
                        setLocalData(emptySnap);
                      }
                      setActiveRoute(null);
                      setActiveJumpZoneId(null);
                      setSelectedZoneId(null);
                      setSelectedPortalId(null);
                      setPlayerZoneId(null);
                      setRelinkPortalState(null);
                      setRelinkOrphanCleanup(null);
                      setLastDeletedSnapshot(null);
                      hasFittedOnce.current = false;
                      recordClientLog('warn', 'room', `Cleared all jumps in room ${activeRoomCode}.`);
                      setStatusNotice('Cleared all jumps in this room.');
                      setResetAllConfirmOpen(false);
                      return;
                    }

                    const tok = adminTokenRef.current;
                    if (!tok) {
                      pendingRouteRestoreRef.current = null;
                      mirrorTombstonesRef.current = { zones: {}, portals: {} };
                      pendingClearedTombstonesRef.current.zones.clear();
                      pendingClearedTombstonesRef.current.portals.clear();
                      skipNextMirrorPushRef.current = true;
                      localDataRef.current = emptySnap;
                      saveLocalExpeditionSync(emptySnap);
                      setLocalData(emptySnap);
                      setActiveRoute(null);
                      setActiveJumpZoneId(null);
                      setLastDeletedSnapshot(null);
                      hasFittedOnce.current = false;
                      setStatusNotice('Cleared all local jumps.');
                      setResetAllConfirmOpen(false);
                      return;
                    }

                    const res = await fetch('/api/mirror/reset', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${tok}`,
                      },
                      body: JSON.stringify({
                        sourceClientId: mirrorClientIdRef.current,
                        zones: [],
                        portals: [],
                        resetRooms: resetAllIncludeRooms,
                      }),
                    });
                    if (!res.ok) {
                      setStatusNotice(`Clean all failed (HTTP ${res.status}).`);
                      return;
                    }
                    const payload = (await res.json()) as {
                      resetAtMs?: number;
                      resetRoomCount?: number;
                    };
                    pendingRouteRestoreRef.current = null;
                    mirrorTombstonesRef.current = { zones: {}, portals: {} };
                    pendingClearedTombstonesRef.current.zones.clear();
                    pendingClearedTombstonesRef.current.portals.clear();
                    suppressedMirrorDeleteCanonsRef.current.clear();
                    latestRemoteMirrorRef.current = null;
                    skipNextMirrorPushRef.current = true;
                    lastOwnEditAtMsRef.current = payload.resetAtMs ?? resetNow;
                    lastPushedMirrorSigRef.current = buildMirrorSnapshotSignature([], []);
                    localDataRef.current = emptySnap;
                    saveLocalExpeditionSync(emptySnap);
                    setLocalData(emptySnap);
                    setActiveRoute(null);
                    setActiveJumpZoneId(null);
                    setLastDeletedSnapshot(null);
                    hasFittedOnce.current = false;
                    if (typeof payload.resetAtMs === 'number' && payload.resetAtMs > 0) {
                      lastSeenMirrorResetAtMsRef.current = Math.max(
                        lastSeenMirrorResetAtMsRef.current,
                        payload.resetAtMs
                      );
                    }
                    setRoomSyncTick((t) => t + 1);
                    setStatusNotice(
                      payload.resetRoomCount && payload.resetRoomCount > 0
                        ? `Cleaned all jumps & reset ${payload.resetRoomCount} active room${payload.resetRoomCount === 1 ? '' : 's'}.`
                        : 'Cleaned all jumps (fresh canvas).'
                    );
                    setResetAllConfirmOpen(false);
                  } catch {
                    setStatusNotice('Clean all failed — server unreachable.');
                  } finally {
                    setResetAllBusy(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {resetAllBusy ? 'Cleaning...' : 'Clean All Jumps'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Jump Group Confirmation Modal */}
      {pendingDeleteGroup && (
        <div
          onClick={() => setPendingDeleteGroup(null)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-red-500/45 shadow-2xl p-5 text-white space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/25"
                  style={{ backgroundColor: pendingDeleteGroup.palette.dot }}
                />
                <div>
                  <h3 className="text-base font-bold text-white">
                    Delete {pendingDeleteGroup.label}?
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    This will remove {pendingDeleteGroup.zones.length} connected{' '}
                    {pendingDeleteGroup.zones.length === 1 ? 'map' : 'maps'} and all links inside this group.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteGroup(null)}
                className="text-slate-400 hover:text-white text-sm px-1.5 py-0.5"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {/* Separate Large & Small Gold Chest Breakdown */}
            <div className="flex flex-wrap items-center gap-2 bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs">
              <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-200 font-semibold">
                {pendingDeleteGroup.zones.length} Maps
              </span>
              {pendingDeleteGroup.largeGoldCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/70 text-amber-200 font-bold">
                  👑 {pendingDeleteGroup.largeGoldCount} Large Gold
                </span>
              )}
              {pendingDeleteGroup.smallGoldCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-yellow-500/15 border border-yellow-400/55 text-yellow-100 font-semibold">
                  {pendingDeleteGroup.smallGoldCount} Small Gold
                </span>
              )}
              {pendingDeleteGroup.hasHome && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 font-semibold">
                  Includes Home / Rest
                </span>
              )}
            </div>

            {/* Maps Preview */}
            <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 pr-1">
              {pendingDeleteGroup.zones.map((z) => (
                <span
                  key={z.id}
                  className="px-2 py-0.5 rounded-md bg-slate-800/90 border border-slate-700 text-[11px] font-medium text-slate-200"
                >
                  {z.name}
                </span>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteGroup(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold text-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteGroup(pendingDeleteGroup)}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 border border-red-400/70 text-xs font-bold text-white shadow-lg transition-colors"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AlbionRoadsCanvasApp />
    </ErrorBoundary>
  );
}
