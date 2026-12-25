import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ServerMapCounts {
  largeGold: number;
  smallGold: number;
  blue: number;
  green: number;
  dungeon: number;
  fiber: number;
  hide: number;
  ore: number;
  wood: number;
  stone: number;
}

interface ServerMapEntry {
  mapID: string;
  mapName: string;
  mapType: string;
  tier: number;
  category?: string;
  isRoadsHideout?: boolean;
  knownFeatures?: string[];
  mapShape?: string;
  socketCount?: number;
  largeSocketCount?: number;
  smallSocketCount?: number;
  albionMapsSummary?: string;
  counts?: ServerMapCounts;
  roadConnectionType?: string;
}

let cachedMaps: ServerMapEntry[] = [];
try {
  const dbPath = path.join(__dirname, 'src', 'data', 'albionMapsDb.json');
  cachedMaps = JSON.parse(fs.readFileSync(dbPath, 'utf-8')) as ServerMapEntry[];
} catch {
  cachedMaps = [];
}

const mapByNameLower = new Map<string, ServerMapEntry>(
  cachedMaps.map((m) => [m.mapName.toLowerCase(), m])
);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const DATA_DIR = path.resolve(
  process.env.AURUMROAD_DATA_DIR?.trim() || path.join(process.cwd(), '.data')
);
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch {
  // Handled gracefully during individual writes if read-only
}

function resolvePersistentFile(envOverride: string | undefined, fileName: string): string {
  const custom = envOverride?.trim();
  if (custom) return custom;
  const target = path.join(DATA_DIR, fileName);
  const legacyTmp = path.join(os.tmpdir(), fileName);
  try {
    if (!fs.existsSync(target) && fs.existsSync(legacyTmp)) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(legacyTmp, target);
    }
  } catch {
    // Ignore one-time migration failure; fresh file will be created on save
  }
  return target;
}

const MAX_MIRROR_ZONES = 600;
const MAX_MIRROR_PORTALS = 1200;

const LIVE_MIRROR_FILE = resolvePersistentFile(
  process.env.AURUMROAD_MIRROR_FILE,
  'aurumroad-live-mirror.json'
);
const MAX_MIRROR_PEERS = 12;
const MAX_PEER_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_TOMBSTONE_AGE_MS = 24 * 60 * 60 * 1000;

interface PeerMirrorRecord {
  clientId: string;
  updatedAtMs: number;
  zones: unknown[];
  portals: unknown[];
}

interface LiveMirrorState {
  version: number;
  updatedAtMs: number;
  sourceClientId: string;
  zones: unknown[];
  portals: unknown[];
  peers: PeerMirrorRecord[];
  deletedZones: Record<string, number>;
  deletedPortals: Record<string, number>;
  resetAtMs?: number;
}

const peersByClient = new Map<string, PeerMirrorRecord>();

const LIVE_MIRROR_SNAPSHOTS_FILE = resolvePersistentFile(
  process.env.AURUMROAD_SNAPSHOTS_FILE,
  'aurumroad-mirror-snapshots.json'
);
const MAX_MIRROR_SNAPSHOTS = 25;
const AUTO_SNAPSHOT_MIN_GAP_MS = 10_000;

interface MirrorProtectionRules {
  allowClientUpdates: boolean;
  autoSnapshotOnChange: boolean;
  maxPortalExpiryHours: number;
  maxLinksPerZone: number;
  protectMassShrinkPct: number;
  rateLimitPushesPer5s: number;
}

const DEFAULT_MIRROR_RULES: MirrorProtectionRules = {
  allowClientUpdates: true,
  autoSnapshotOnChange: true,
  maxPortalExpiryHours: 24,
  maxLinksPerZone: 12,
  protectMassShrinkPct: 60,
  rateLimitPushesPer5s: 20,
};

interface MirrorSnapshotRecord {
  id: string;
  version: number;
  tsMs: number;
  reason: string;
  sourceClientId: string;
  signature: string;
  state: LiveMirrorState;
}

let mirrorRules: MirrorProtectionRules = { ...DEFAULT_MIRROR_RULES };
let mirrorSnapshots: MirrorSnapshotRecord[] = [];
let lastAutoSnapshotAtMs = 0;

function normalizeMirrorRules(
  raw: Partial<Record<string, unknown>> | null | undefined,
  fallback: MirrorProtectionRules = DEFAULT_MIRROR_RULES
): MirrorProtectionRules {
  const src = raw ?? {};
  return {
    allowClientUpdates:
      typeof src.allowClientUpdates === 'boolean'
        ? src.allowClientUpdates
        : fallback.allowClientUpdates,
    autoSnapshotOnChange:
      typeof src.autoSnapshotOnChange === 'boolean'
        ? src.autoSnapshotOnChange
        : fallback.autoSnapshotOnChange,
    maxPortalExpiryHours: Math.max(
      1,
      Math.min(72, Math.round(Number(src.maxPortalExpiryHours ?? fallback.maxPortalExpiryHours) || fallback.maxPortalExpiryHours))
    ),
    maxLinksPerZone: Math.max(
      1,
      Math.min(40, Math.round(Number(src.maxLinksPerZone ?? fallback.maxLinksPerZone) || fallback.maxLinksPerZone))
    ),
    protectMassShrinkPct: Math.max(
      10,
      Math.min(100, Math.round(Number(src.protectMassShrinkPct ?? fallback.protectMassShrinkPct) || fallback.protectMassShrinkPct))
    ),
    rateLimitPushesPer5s: Math.max(
      3,
      Math.min(120, Math.round(Number(src.rateLimitPushesPer5s ?? fallback.rateLimitPushesPer5s) || fallback.rateLimitPushesPer5s))
    ),
  };
}

let liveMirrorState: LiveMirrorState = {
  version: 0,
  updatedAtMs: 0,
  sourceClientId: '',
  zones: [],
  portals: [],
  peers: [],
  deletedZones: {},
  deletedPortals: {},
};

function computeMirrorStateSignature(state: LiveMirrorState): string {
  const peerParts = (state.peers ?? [])
    .slice()
    .sort((a, b) => a.clientId.localeCompare(b.clientId))
    .map((p) => {
      const zKeys = (p.zones ?? [])
        .map((z) => {
          const obj = z as { id?: unknown; name?: unknown; tier?: unknown; chestStatus?: unknown; redsCount?: unknown; powerCore?: unknown };
          return `${String(obj.name ?? obj.id ?? '')}:${String(obj.tier ?? '')}:${String(obj.chestStatus ?? '')}:${String(obj.redsCount ?? 0)}:${String(obj.powerCore ?? '')}`;
        })
        .sort()
        .join(',');
      const pKeys = (p.portals ?? [])
        .map((pr) => {
          const obj = pr as { fromZoneId?: unknown; toZoneId?: unknown; size?: unknown; charges?: unknown; expiresAtMs?: unknown };
          const a = String(obj.fromZoneId ?? '');
          const b = String(obj.toZoneId ?? '');
          const pair = a <= b ? `${a}~${b}` : `${b}~${a}`;
          return `${pair}:${String(obj.size ?? '')}:${String(obj.charges ?? '')}:${Math.round(Number(obj.expiresAtMs ?? 0) / 60_000)}`;
        })
        .sort()
        .join(',');
      return `${p.clientId}[${zKeys}|${pKeys}]`;
    })
    .join(';');
  const dz = Object.keys(state.deletedZones ?? {}).sort().join(',');
  const dp = Object.keys(state.deletedPortals ?? {}).sort().join(',');
  return `${peerParts}#dz:${dz}#dp:${dp}`;
}

function cloneLiveMirrorState(state: LiveMirrorState): LiveMirrorState {
  return JSON.parse(JSON.stringify(state)) as LiveMirrorState;
}

function persistMirrorSnapshotsFile() {
  try {
    const tmpFile = `${LIVE_MIRROR_SNAPSHOTS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({ rules: mirrorRules, snapshots: mirrorSnapshots.slice(0, MAX_MIRROR_SNAPSHOTS) })
    );
    fs.renameSync(tmpFile, LIVE_MIRROR_SNAPSHOTS_FILE);
  } catch {
    // Ignore ephemeral snapshot write errors
  }
}

try {
  if (fs.existsSync(LIVE_MIRROR_SNAPSHOTS_FILE)) {
    const loadedSnap = JSON.parse(fs.readFileSync(LIVE_MIRROR_SNAPSHOTS_FILE, 'utf-8')) as {
      rules?: Partial<Record<string, unknown>>;
      snapshots?: MirrorSnapshotRecord[];
    };
    if (loadedSnap?.rules) {
      mirrorRules = normalizeMirrorRules(loadedSnap.rules, DEFAULT_MIRROR_RULES);
    }
    if (Array.isArray(loadedSnap?.snapshots)) {
      mirrorSnapshots = loadedSnap.snapshots
        .filter((s) => s && typeof s.id === 'string' && s.state && Array.isArray(s.state.peers))
        .slice(0, MAX_MIRROR_SNAPSHOTS);
    }
  }
} catch {
  // Ignore corrupted snapshot file
}

function recordMirrorSnapshot(reason: string, force = false): MirrorSnapshotRecord | null {
  if (!force && !mirrorRules.autoSnapshotOnChange) return null;
  const nowMs = Date.now();
  if (!force && nowMs - lastAutoSnapshotAtMs < AUTO_SNAPSHOT_MIN_GAP_MS) {
    return null;
  }
  const hasAnyData =
    liveMirrorState.zones.length > 0 ||
    liveMirrorState.portals.length > 0 ||
    liveMirrorState.peers.some((p) => (p.zones?.length ?? 0) > 0 || (p.portals?.length ?? 0) > 0);
  if (!force && !hasAnyData) return null;
  const signature = computeMirrorStateSignature(liveMirrorState);
  if (!force && mirrorSnapshots[0]?.signature === signature) {
    return null;
  }
  const snap: MirrorSnapshotRecord = {
    id: `snap-${nowMs.toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
    version: liveMirrorState.version,
    tsMs: nowMs,
    reason: String(reason || 'Auto restore point').slice(0, 80),
    sourceClientId: liveMirrorState.sourceClientId || 'server',
    signature,
    state: cloneLiveMirrorState(liveMirrorState),
  };
  mirrorSnapshots.unshift(snap);
  if (mirrorSnapshots.length > MAX_MIRROR_SNAPSHOTS) {
    mirrorSnapshots = mirrorSnapshots.slice(0, MAX_MIRROR_SNAPSHOTS);
  }
  if (!force) {
    lastAutoSnapshotAtMs = nowMs;
  }
  persistMirrorSnapshotsFile();
  return snap;
}

function summarizeMirrorSnapshot(s: MirrorSnapshotRecord) {
  const uniqueZoneKeys = new Set<string>();
  const uniquePortalKeys = new Set<string>();
  for (const p of s.state.peers ?? []) {
    for (const z of p.zones ?? []) {
      const k = String((z as { name?: unknown; id?: unknown }).name ?? (z as { id?: unknown }).id ?? '').trim().toLowerCase();
      if (k) uniqueZoneKeys.add(k);
    }
    for (const pr of p.portals ?? []) {
      const k = String((pr as { id?: unknown }).id ?? '');
      if (k) uniquePortalKeys.add(k);
    }
  }
  return {
    id: s.id,
    version: s.version,
    tsMs: s.tsMs,
    reason: s.reason,
    sourceClientId: s.sourceClientId,
    zoneCount: uniqueZoneKeys.size || (s.state.zones?.length ?? 0),
    portalCount: uniquePortalKeys.size || (s.state.portals?.length ?? 0),
    peerCount: s.state.peers?.length ?? 0,
    deletedZoneCount: Object.keys(s.state.deletedZones ?? {}).length,
    deletedPortalCount: Object.keys(s.state.deletedPortals ?? {}).length,
  };
}

function sanitizeTombstoneMap(
  raw: unknown,
  nowMs: number,
  maxEntries = 400
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  const cutoff = nowMs - MAX_TOMBSTONE_AGE_MS;
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(
      ([k, v]) =>
        typeof k === 'string' &&
        k.length > 0 &&
        k.length <= 140 &&
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v >= cutoff
    )
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, maxEntries);
  for (const [k, v] of entries) {
    out[k] = Number(v);
  }
  return out;
}

function pruneExpiredPortalsRaw(portals: unknown[], nowMs: number): unknown[] {
  return portals
    .filter((p) => {
      if (!p || typeof p !== 'object') return false;
      const exp = Number((p as { expiresAtMs?: unknown }).expiresAtMs ?? 0);
      return !(exp > 0 && exp <= nowMs);
    })
    .slice(0, MAX_MIRROR_PORTALS);
}

function rebuildSortedPeers(nowMs = Date.now()): PeerMirrorRecord[] {
  const cutoff = nowMs - MAX_PEER_AGE_MS;
  const fresh = Array.from(peersByClient.values())
    .filter((p) => p && typeof p.clientId === 'string' && p.updatedAtMs >= cutoff)
    .map((p) => ({
      ...p,
      portals: pruneExpiredPortalsRaw(p.portals, nowMs),
    }))
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, MAX_MIRROR_PEERS);
  peersByClient.clear();
  for (const p of fresh) {
    peersByClient.set(p.clientId, p);
  }
  return fresh;
}

try {
  if (fs.existsSync(LIVE_MIRROR_FILE)) {
    const nowMs = Date.now();
    const loaded = JSON.parse(fs.readFileSync(LIVE_MIRROR_FILE, 'utf-8')) as Partial<LiveMirrorState>;
    if (loaded && Array.isArray(loaded.peers)) {
      for (const peer of loaded.peers) {
        if (
          peer &&
          typeof peer.clientId === 'string' &&
          peer.clientId &&
          Array.isArray(peer.zones) &&
          Array.isArray(peer.portals)
        ) {
          peersByClient.set(peer.clientId, {
            clientId: peer.clientId.slice(0, 64),
            updatedAtMs: Number(peer.updatedAtMs ?? 0),
            zones: peer.zones.slice(0, MAX_MIRROR_ZONES),
            portals: pruneExpiredPortalsRaw(peer.portals, nowMs),
          });
        }
      }
    } else if (loaded && Array.isArray(loaded.zones) && Array.isArray(loaded.portals)) {
      const cid = String(loaded.sourceClientId || 'legacy-peer').slice(0, 64);
      peersByClient.set(cid, {
        clientId: cid,
        updatedAtMs: Number(loaded.updatedAtMs ?? nowMs),
        zones: loaded.zones.slice(0, MAX_MIRROR_ZONES),
        portals: pruneExpiredPortalsRaw(loaded.portals, nowMs),
      });
    }
    const sortedPeers = rebuildSortedPeers(nowMs);
    const latest = sortedPeers[0];
    liveMirrorState = {
      version: Number(loaded?.version ?? (sortedPeers.length > 0 ? 1 : 0)),
      updatedAtMs: latest?.updatedAtMs ?? Number(loaded?.updatedAtMs ?? 0),
      sourceClientId: latest?.clientId ?? String(loaded?.sourceClientId ?? ''),
      zones: latest?.zones ?? (Array.isArray(loaded?.zones) ? loaded.zones : []),
      portals: latest?.portals ?? (Array.isArray(loaded?.portals) ? pruneExpiredPortalsRaw(loaded.portals, nowMs) : []),
      peers: sortedPeers,
      deletedZones: sanitizeTombstoneMap(loaded?.deletedZones, nowMs),
      deletedPortals: sanitizeTombstoneMap(loaded?.deletedPortals, nowMs),
      resetAtMs: Number(loaded?.resetAtMs ?? 0) || undefined,
    };
  }
} catch {
  // Ignore corrupted temp mirror file
}

const SERVER_BOOT_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const mirrorSseClients = new Map<express.Response, string>();

function pruneDeadSseClients() {
  for (const res of Array.from(mirrorSseClients.keys())) {
    if (res.destroyed || res.writableEnded) {
      mirrorSseClients.delete(res);
    }
  }
}

function getOnlineMirrorClientCount(): number {
  pruneDeadSseClients();
  const seenClientIds = new Set<string>();
  let anonymousCount = 0;
  for (const cid of mirrorSseClients.values()) {
    if (cid) {
      seenClientIds.add(cid);
    } else {
      anonymousCount += 1;
    }
  }
  return seenClientIds.size + anonymousCount;
}

function getTotalConnectedRoomClients(): number {
  let total = 0;
  for (const code of Array.from(roomsByCode.keys())) {
    total += countDistinctRoomMembers(code);
  }
  return total;
}

function getLiveMirrorPayload() {
  return {
    ...liveMirrorState,
    serverBootId: SERVER_BOOT_ID,
    onlineClients: getOnlineMirrorClientCount(),
    roomClientsOnline: getTotalConnectedRoomClients(),
    roomCount: roomsByCode.size,
  };
}

function persistLiveMirrorState() {
  try {
    const tmpFile = `${LIVE_MIRROR_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(liveMirrorState));
    fs.renameSync(tmpFile, LIVE_MIRROR_FILE);
  } catch {
    // Ignore ephemeral tmp write errors
  }
}

function broadcastMirrorOnline(excludeRes?: express.Response) {
  pruneDeadSseClients();
  if (mirrorSseClients.size === 0) return;
  const payload = `event: mirror_online\ndata: ${JSON.stringify({
    serverBootId: SERVER_BOOT_ID,
    onlineClients: getOnlineMirrorClientCount(),
    roomClientsOnline: getTotalConnectedRoomClients(),
    roomCount: roomsByCode.size,
  })}\n\n`;
  for (const res of Array.from(mirrorSseClients.keys())) {
    if (excludeRes && res === excludeRes) continue;
    try {
      res.write(payload);
    } catch {
      mirrorSseClients.delete(res);
    }
  }
}

function broadcastMirrorState() {
  pruneDeadSseClients();
  if (mirrorSseClients.size === 0) return;
  const payload = `event: mirror\ndata: ${JSON.stringify(getLiveMirrorPayload())}\n\n`;
  for (const res of Array.from(mirrorSseClients.keys())) {
    try {
      res.write(payload);
    } catch {
      mirrorSseClients.delete(res);
    }
  }
}

// ===========================================================================
// Multi-Room Team Engine State, Auth & Helpers (Server Admin + Team Clients)
// ===========================================================================

const LIVE_ROOMS_FILE = resolvePersistentFile(
  process.env.AURUMROAD_ROOMS_FILE,
  'aurumroad-rooms.json'
);
const MAX_ROOMS = 60;
const MAX_ROOM_ZONES = MAX_MIRROR_ZONES;
const MAX_ROOM_PORTALS = MAX_MIRROR_PORTALS;
const MAX_ROOM_STATE_BYTES = 2 * 1024 * 1024;
const IDLE_ROOM_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ROOM_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SLIDE_PERSIST_MS = 60 * 60 * 1000;
const ROOM_MERGE_COOLDOWN_MS = 1500;
const EMPTY_ROOM_GRACE_MS = Math.max(
  500,
  Math.min(3_600_000, Number(process.env.AURUMROAD_EMPTY_ROOM_GRACE_MS || 45_000) || 45_000)
);
const NEW_ROOM_JOIN_GRACE_MS = Math.max(
  500,
  Math.min(3_600_000, Number(process.env.AURUMROAD_NEW_ROOM_JOIN_GRACE_MS || 90_000) || 90_000)
);
const POST_RESTART_ROOM_GRACE_MS = Math.max(
  EMPTY_ROOM_GRACE_MS,
  Math.min(3_600_000, Number(process.env.AURUMROAD_POST_RESTART_GRACE_MS || 5 * 60_000) || 5 * 60_000)
);
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface RoomRulesRecord {
  maxPlayers: number;
  maxWorldBridgeLinks: number;
  maxMergedMaps: number;
  maxMergeHops: number;
  maxLiveWorldJumps: number;
  allowSystemMergeHelp: boolean;
  locked: boolean;
}

interface RoomRecord {
  code: string;
  name: string;
  createdAtMs: number;
  updatedAtMs: number;
  lastActivityAtMs: number;
  version: number;
  rules: RoomRulesRecord;
  zones: unknown[];
  portals: unknown[];
  deletedZones: Record<string, number>;
  deletedPortals: Record<string, number>;
  systemMergedZoneKeys: string[];
  resetAtMs?: number;
  ephemeral?: boolean;
  hadConnectedMember?: boolean;
  emptySinceMs?: number;
  lastMirroredVersion?: number;
  creatorClientId?: string;
  passcodeSaltHex?: string;
  passcodeHashHex?: string;
  kickedClientIds?: string[];
}

interface RoomMemberPresence {
  clientId: string;
  callsign: string;
  activeZoneName?: string;
  joinedAtMs: number;
}

interface RoomMemberTokenRecord {
  clientId: string;
  issuedAtMs: number;
  lastSeenAtMs: number;
}

interface RoomsStoreFile {
  adminAuth?: { saltHex: string; hashHex: string };
  adminSessionHashes?: Record<string, number>;
  roomMemberTokenHashes?: Record<string, Record<string, RoomMemberTokenRecord>>;
  defaultRules: RoomRulesRecord;
  rooms: RoomRecord[];
}

const DEFAULT_SERVER_ROOM_RULES: RoomRulesRecord = {
  maxPlayers: 7,
  maxWorldBridgeLinks: 2,
  maxMergedMaps: 8,
  maxMergeHops: 2,
  maxLiveWorldJumps: 2,
  allowSystemMergeHelp: true,
  locked: false,
};

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeRoomRules(
  raw: unknown,
  fallback: RoomRulesRecord = DEFAULT_SERVER_ROOM_RULES
): RoomRulesRecord {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<RoomRulesRecord>;
  return {
    maxPlayers: clampInt(obj.maxPlayers, fallback.maxPlayers, 1, 500),
    maxWorldBridgeLinks: clampInt(obj.maxWorldBridgeLinks, fallback.maxWorldBridgeLinks, 0, 500),
    maxMergedMaps: clampInt(obj.maxMergedMaps, fallback.maxMergedMaps, 0, 500),
    maxMergeHops: clampInt(obj.maxMergeHops, fallback.maxMergeHops ?? 2, 1, 100),
    maxLiveWorldJumps: clampInt(
      obj.maxLiveWorldJumps,
      fallback.maxLiveWorldJumps ?? 2,
      0,
      100
    ),
    allowSystemMergeHelp:
      typeof obj.allowSystemMergeHelp === 'boolean'
        ? obj.allowSystemMergeHelp
        : fallback.allowSystemMergeHelp,
    locked: typeof obj.locked === 'boolean' ? obj.locked : fallback.locked,
  };
}

function normalizeRoomCode(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
}

function generateUniqueRoomCode(): string {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    let suffix = '';
    for (let i = 0; i < 12; i += 1) {
      suffix += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)]!;
    }
    const candidate = `AVA-${suffix}`;
    if (!roomsByCode.has(candidate)) return candidate;
  }
  return `AVA-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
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

function countWorldBridgePortals(portals: unknown[]): number {
  let count = 0;
  for (const p of portals) {
    if (isWorldPortalRaw(p)) count += 1;
  }
  return count;
}

function getCanonicalZoneKeyRaw(zone: unknown): string {
  if (!zone || typeof zone !== 'object') return '';
  const name = String((zone as { name?: unknown }).name ?? '').trim();
  if (!name) return '';
  return name.toLowerCase().replace(/\s+/g, ' ');
}

function createStarterRoomZones(_nowMs: number): unknown[] {
  return [];
}

const roomsByCode = new Map<string, RoomRecord>();
const roomSseClients = new Map<string, Map<express.Response, RoomMemberPresence>>();
// Track each SSE socket's IP separately so it can never be serialized to clients
const roomSseClientIpByRes = new WeakMap<express.Response, string>();
const roomMemberTokensByCode = new Map<string, Map<string, RoomMemberTokenRecord>>();
const roomLastMergeAtMs = new Map<string, number>();
const adminSessions = new Map<string, number>();
const rateLimitBuckets = new Map<string, number[]>();

type ServerLogLevel = 'info' | 'warn' | 'error';
type ServerLogScope = 'server' | 'room' | 'sync' | 'auth' | 'security';
interface ServerLogEntry {
  id: number;
  tsMs: number;
  level: ServerLogLevel;
  scope: ServerLogScope;
  message: string;
}
const MAX_SERVER_LOGS = 200;
const serverStartedAtMs = Date.now();
let serverLogSeq = 0;
const serverLogs: ServerLogEntry[] = [];

function recordServerLog(level: ServerLogLevel, scope: ServerLogScope, message: string) {
  const safeMsg = String(message ?? '').replace(/[\r\n]+/g, ' ').slice(0, 260);
  const entry: ServerLogEntry = {
    id: (serverLogSeq += 1),
    tsMs: Date.now(),
    level,
    scope,
    message: safeMsg,
  };
  serverLogs.push(entry);
  if (serverLogs.length > MAX_SERVER_LOGS) {
    serverLogs.splice(0, serverLogs.length - MAX_SERVER_LOGS);
  }
  const tag = `[AurumRoad] [${level.toUpperCase()}] [${scope}] ${safeMsg}`;
  if (level === 'error') console.error(tag);
  else if (level === 'warn') console.warn(tag);
  else console.log(tag);
}

function checkRateLimit(key: string, maxHits: number, windowMs: number): boolean {
  const nowMs = Date.now();
  const cutoff = nowMs - windowMs;
  const arr = (rateLimitBuckets.get(key) ?? []).filter((t) => t >= cutoff);
  if (arr.length >= maxHits) {
    rateLimitBuckets.set(key, arr);
    return false;
  }
  arr.push(nowMs);
  rateLimitBuckets.set(key, arr);
  // Periodically trim unbounded map growth
  if (rateLimitBuckets.size > 2000) {
    for (const [k, hits] of Array.from(rateLimitBuckets.entries())) {
      const fresh = hits.filter((t) => t >= nowMs - 60_000);
      if (fresh.length === 0) rateLimitBuckets.delete(k);
      else rateLimitBuckets.set(k, fresh);
    }
  }
  return true;
}

function getClientIpKey(req: express.Request): string {
  const raw = String(req.ip || req.socket.remoteAddress || 'unknown').trim();
  const normalized = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  return (normalized || 'unknown').slice(0, 64);
}

const LIVE_LOCKOUTS_FILE = resolvePersistentFile(
  process.env.AURUMROAD_LOCKOUTS_FILE,
  'aurumroad-lockouts.json'
);
const LOCKOUT_STRIKE_THRESHOLD = 3;
const IP_FLOOD_STRIKE_THRESHOLD = 12; // Secondary shared-IP flood cap (4x normal so teammates aren't locked out by 1 typo)
const LOCKOUT_LADDER_SEC = [60, 300, 900, 3600] as const; // 1m -> 5m -> 15m -> 60m
const LOCKOUT_DECAY_MS = 60 * 60 * 1000;

interface SecurityLockoutRecord {
  key: string;
  scope: 'room-connect' | 'admin-auth';
  ip: string;
  failedAttempts: number;
  strikes: number;
  lockedUntilMs: number;
  lastAttemptAtMs: number;
  lastReason: string;
}

const securityLockouts = new Map<string, SecurityLockoutRecord>();

try {
  if (fs.existsSync(LIVE_LOCKOUTS_FILE)) {
    const loaded = JSON.parse(fs.readFileSync(LIVE_LOCKOUTS_FILE, 'utf-8')) as SecurityLockoutRecord[];
    const nowMs = Date.now();
    if (Array.isArray(loaded)) {
      for (const rec of loaded) {
        if (!rec || typeof rec.key !== 'string' || !rec.ip) continue;
        if (rec.lockedUntilMs > nowMs || nowMs - (rec.lastAttemptAtMs || 0) <= LOCKOUT_DECAY_MS) {
          securityLockouts.set(rec.key, rec);
        }
      }
    }
  }
} catch {
  // Ignore corrupted lockout file
}

function persistSecurityLockouts() {
  try {
    const nowMs = Date.now();
    const list: SecurityLockoutRecord[] = [];
    for (const [k, rec] of Array.from(securityLockouts.entries())) {
      if (rec.lockedUntilMs > nowMs || nowMs - rec.lastAttemptAtMs <= LOCKOUT_DECAY_MS) {
        list.push(rec);
      } else {
        securityLockouts.delete(k);
      }
    }
    const tmpFile = `${LIVE_LOCKOUTS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(list));
    fs.renameSync(tmpFile, LIVE_LOCKOUTS_FILE);
  } catch {
    // Ignore ephemeral write errors
  }
}

function formatDurationShort(totalSec: number): string {
  const s = Math.max(1, Math.ceil(totalSec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function getLockoutActorKey(
  scope: 'room-connect' | 'admin-auth',
  req: express.Request,
  clientIdHint?: string
): { primaryKey: string; ipKey: string; ip: string } {
  const ip = getClientIpKey(req);
  const ipKey = `${scope}:${ip}`;
  if (scope === 'admin-auth') {
    return { primaryKey: ipKey, ipKey, ip };
  }
  const rawCid =
    clientIdHint ||
    String(
      (req.body as { clientId?: unknown } | undefined)?.clientId ??
        req.query?.clientId ??
        req.headers['x-client-id'] ??
        ''
    )
      .trim()
      .replace(/[^a-zA-Z0-9._:-]/g, '')
      .slice(0, 64);
  const primaryKey = rawCid ? `${scope}:${ip}:${rawCid}` : ipKey;
  return { primaryKey, ipKey, ip };
}

function checkSecurityLockout(
  scope: 'room-connect' | 'admin-auth',
  req: express.Request,
  clientIdHint?: string
): { locked: true; retryAfterSec: number; lockedUntilMs: number; strikes: number; rec: SecurityLockoutRecord } | { locked: false } {
  const { primaryKey, ipKey } = getLockoutActorKey(scope, req, clientIdHint);
  const nowMs = Date.now();
  const keysToCheck = primaryKey === ipKey ? [primaryKey] : [primaryKey, ipKey];
  for (const key of keysToCheck) {
    const rec = securityLockouts.get(key);
    if (!rec) continue;
    if (rec.lockedUntilMs > nowMs) {
      return {
        locked: true,
        retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntilMs - nowMs) / 1000)),
        lockedUntilMs: rec.lockedUntilMs,
        strikes: rec.strikes,
        rec,
      };
    }
    if (nowMs - rec.lastAttemptAtMs > LOCKOUT_DECAY_MS) {
      securityLockouts.delete(key);
      persistSecurityLockouts();
    }
  }
  return { locked: false };
}

function recordBadSecurityAttempt(
  scope: 'room-connect' | 'admin-auth',
  req: express.Request,
  reason: string,
  clientIdHint?: string
): { triggeredLock: boolean; retryAfterSec: number; lockedUntilMs: number; attemptsLeft: number; strikes: number } {
  const nowMs = Date.now();
  const { primaryKey, ipKey, ip } = getLockoutActorKey(scope, req, clientIdHint);
  const applyAttempt = (key: string, threshold: number) => {
    let rec = securityLockouts.get(key);
    if (!rec || nowMs - rec.lastAttemptAtMs > LOCKOUT_DECAY_MS) {
      rec = {
        key,
        scope,
        ip,
        failedAttempts: 0,
        strikes: 0,
        lockedUntilMs: 0,
        lastAttemptAtMs: nowMs,
        lastReason: reason,
      };
    }
    rec.failedAttempts += 1;
    rec.lastAttemptAtMs = nowMs;
    rec.lastReason = reason.slice(0, 80);
    let triggeredLock = false;
    let retryAfterSec = 0;
    const mod = rec.failedAttempts % threshold;
    if (mod === 0) {
      rec.strikes += 1;
      const ladderIdx = Math.min(rec.strikes - 1, LOCKOUT_LADDER_SEC.length - 1);
      retryAfterSec = LOCKOUT_LADDER_SEC[ladderIdx];
      rec.lockedUntilMs = nowMs + retryAfterSec * 1000;
      triggeredLock = true;
      recordServerLog(
        'warn',
        'security',
        `Restricted ${key} (${scope}) for ${formatDurationShort(retryAfterSec)} — strike #${rec.strikes} (${rec.failedAttempts} bad tries: ${rec.lastReason}).`
      );
    }
    securityLockouts.set(key, rec);
    return {
      triggeredLock,
      retryAfterSec,
      lockedUntilMs: rec.lockedUntilMs,
      attemptsLeft: triggeredLock ? 0 : threshold - mod,
      strikes: rec.strikes,
    };
  };

  const primaryRes = applyAttempt(primaryKey, LOCKOUT_STRIKE_THRESHOLD);
  if (primaryKey !== ipKey) {
    const floodRes = applyAttempt(ipKey, IP_FLOOD_STRIKE_THRESHOLD);
    if (floodRes.triggeredLock && !primaryRes.triggeredLock) {
      persistSecurityLockouts();
      return floodRes;
    }
  }
  persistSecurityLockouts();
  return primaryRes;
}

function clearSecurityAttempts(
  scope: 'room-connect' | 'admin-auth',
  req: express.Request,
  clientIdHint?: string
) {
  const { primaryKey } = getLockoutActorKey(scope, req, clientIdHint);
  if (securityLockouts.delete(primaryKey)) {
    persistSecurityLockouts();
  }
}

function hashRoomPasscode(passcode: string): { saltHex: string; hashHex: string } {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(passcode, saltHex, 32).toString('hex');
  return { saltHex, hashHex };
}

function verifyRoomPasscode(room: RoomRecord, candidate: string): boolean {
  if (!room.passcodeSaltHex || !room.passcodeHashHex) return true;
  if (!candidate) return false;
  try {
    const expected = Buffer.from(room.passcodeHashHex, 'hex');
    const actual = crypto.scryptSync(candidate, room.passcodeSaltHex, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function kickClientFromRoom(room: RoomRecord, targetClientId: string, reason: string): number {
  const cleanTarget = targetClientId.trim().slice(0, 64);
  if (!cleanTarget) return 0;
  const kicked = new Set<string>(Array.isArray(room.kickedClientIds) ? room.kickedClientIds : []);
  kicked.add(cleanTarget);
  room.kickedClientIds = Array.from(kicked).slice(-100);
  // Revoke issued member tokens for the kicked client
  const tokMap = roomMemberTokensByCode.get(room.code);
  if (tokMap) {
    for (const [h, rec] of Array.from(tokMap.entries())) {
      if (rec.clientId === cleanTarget) {
        tokMap.delete(h);
      }
    }
  }
  // Disconnect active SSE sockets for the kicked client
  const liveMap = roomSseClients.get(room.code);
  let disconnected = 0;
  if (liveMap) {
    for (const [sseRes, info] of Array.from(liveMap.entries())) {
      if (info.clientId === cleanTarget) {
        liveMap.delete(sseRes);
        disconnected += 1;
        try {
          sseRes.write(`event: room_kicked\ndata: ${JSON.stringify({ code: room.code, reason })}\n\n`);
          sseRes.end();
        } catch {
          // Ignore already-closed socket
        }
      }
    }
    if (liveMap.size === 0) roomSseClients.delete(room.code);
  }
  room.lastActivityAtMs = Date.now();
  persistRoomsStore();
  broadcastRoomPresence(room);
  broadcastMirrorOnline();
  return disconnected;
}

function sendLockoutResponse(
  res: express.Response,
  retryAfterSec: number,
  lockedUntilMs: number,
  strikes: number
) {
  res.setHeader('Retry-After', String(retryAfterSec));
  res.status(429).json({
    error: `Too many failed attempts (3-strike protection). Restricted for ${formatDurationShort(retryAfterSec)}.`,
    code: 'TEMP_LOCKED',
    retryAfterSec,
    lockedUntilMs,
    strikes,
  });
}

function getRoomTokenMap(code: string): Map<string, RoomMemberTokenRecord> {
  let map = roomMemberTokensByCode.get(code);
  if (!map) {
    map = new Map();
    roomMemberTokensByCode.set(code, map);
  }
  return map;
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function issueRoomMemberToken(code: string, clientId: string): string {
  const nowMs = Date.now();
  const map = getRoomTokenMap(code);
  // Prune expired or duplicate tokens for this exact clientId
  for (const [tokHash, rec] of Array.from(map.entries())) {
    if (nowMs - rec.lastSeenAtMs > ROOM_TOKEN_TTL_MS || rec.clientId === clientId) {
      map.delete(tokHash);
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  map.set(hashSessionToken(token), { clientId, issuedAtMs: nowMs, lastSeenAtMs: nowMs });
  schedulePersistRoomsStore();
  return token;
}

function extractRoomMemberToken(req: express.Request): string {
  const bearer = extractBearerToken(req);
  if (bearer) return bearer;
  const headerTok = String(req.headers['x-room-token'] ?? '').trim();
  if (headerTok) return headerTok;
  // Allow ?token= only on the SSE GET /events stream (EventSource cannot set custom headers)
  if (req.method === 'GET' && req.path.endsWith('/events')) {
    const queryTok = String(req.query.token ?? '').trim();
    if (queryTok) return queryTok;
  }
  const bodyTok = String((req.body as { memberToken?: unknown } | undefined)?.memberToken ?? '').trim();
  return bodyTok;
}

function verifyRoomMemberToken(code: string, token: string, expectedClientId?: string): RoomMemberTokenRecord | null {
  if (!token) return null;
  const map = roomMemberTokensByCode.get(code);
  if (!map) return null;
  const tokenHash = hashSessionToken(token);
  const rec = map.get(tokenHash);
  if (!rec) return null;
  const nowMs = Date.now();
  if (nowMs - rec.lastSeenAtMs > ROOM_TOKEN_TTL_MS) {
    map.delete(tokenHash);
    schedulePersistRoomsStore();
    return null;
  }
  if (expectedClientId && rec.clientId !== expectedClientId) {
    return null;
  }
  if (nowMs - rec.lastSeenAtMs > SESSION_SLIDE_PERSIST_MS) {
    rec.lastSeenAtMs = nowMs;
    schedulePersistRoomsStore();
  } else {
    rec.lastSeenAtMs = nowMs;
  }
  return rec;
}

function sanitizeFiniteNumber(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const VALID_ZONE_TIERS = new Set([
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T6',
  'T7',
  'T8',
  'Royal',
  'BZ',
  'Brecilien',
]);

function sanitizeZoneTier(raw: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (VALID_ZONE_TIERS.has(trimmed)) return trimmed;
    const upper = trimmed.toUpperCase();
    if (VALID_ZONE_TIERS.has(upper)) return upper;
    if (/^[1-8]$/.test(trimmed)) return `T${trimmed}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.round(raw);
    if (n >= 1 && n <= 8) return `T${n}`;
  }
  return 'T5';
}

function sanitizeZoneEntry(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const id = String(src.id ?? '').trim().slice(0, 80);
  const name = String(src.name ?? '').trim().slice(0, 80);
  if (!id || !name) return null;
  const out: Record<string, unknown> = {
    ...src,
    id,
    name,
    x: sanitizeFiniteNumber(src.x, 0, -50000, 50000),
    y: sanitizeFiniteNumber(src.y, 0, -50000, 50000),
    tier: sanitizeZoneTier(src.tier),
    zoneKind: typeof src.zoneKind === 'string' && src.zoneKind.trim() ? src.zoneKind.trim() : 'standard',
    chestStatus:
      src.chestStatus === 'available' ||
      src.chestStatus === 'respawning' ||
      src.chestStatus === 'contested' ||
      src.chestStatus === 'none'
        ? src.chestStatus
        : 'none',
    chestRespawnMs: sanitizeFiniteNumber(src.chestRespawnMs, 0, 0, 86_400_000 * 30),
    powerCore:
      src.powerCore === 'green' ||
      src.powerCore === 'blue' ||
      src.powerCore === 'purple' ||
      src.powerCore === 'gold'
        ? src.powerCore
        : 'none',
    crystalCreature: Boolean(src.crystalCreature),
    redsCount: clampInt(src.redsCount, 0, 0, 99),
    rotation: clampInt(src.rotation, 0, 0, 3),
    isHome: Boolean(src.isHome),
    notes: typeof src.notes === 'string' ? src.notes.slice(0, 600) : '',
    features:
      src.features && typeof src.features === 'object' && !Array.isArray(src.features)
        ? src.features
        : {},
  };
  if (typeof src.createdBy === 'string') {
    out.createdBy = src.createdBy.slice(0, 48);
  }
  if (typeof src.updatedBy === 'string') {
    out.updatedBy = src.updatedBy.slice(0, 48);
  }
  if (typeof src.teamName === 'string' && src.teamName.trim()) {
    out.teamName = src.teamName.trim().slice(0, 64);
  }
  if (typeof src.teamRoomCode === 'string' && src.teamRoomCode.trim()) {
    out.teamRoomCode = src.teamRoomCode.trim().slice(0, 24);
  }
  return out;
}

function sanitizePortalEntry(raw: unknown, nowMs = Date.now()): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const id = String(src.id ?? '').trim().slice(0, 80);
  const fromZoneId = String(src.fromZoneId ?? '').trim().slice(0, 80);
  const toZoneId = String(src.toZoneId ?? '').trim().slice(0, 80);
  if (!id || !fromZoneId || !toZoneId || fromZoneId === toZoneId) return null;
  const maxExpiryMs = nowMs + mirrorRules.maxPortalExpiryHours * 3600_000;
  const rawExp = Number(src.expiresAtMs ?? 0);
  const expiresAtMs =
    Number.isFinite(rawExp) && rawExp > 0
      ? Math.min(maxExpiryMs, rawExp)
      : 0;
  const rawMaxCharges = Number(src.maxCharges ?? 7);
  const maxCharges = Number.isFinite(rawMaxCharges)
    ? Math.max(1, Math.min(20, Math.round(rawMaxCharges)))
    : 7;
  const rawCharges = Number(src.charges ?? maxCharges);
  const charges = Number.isFinite(rawCharges)
    ? Math.max(0, Math.min(maxCharges, Math.round(rawCharges)))
    : maxCharges;
  const rawSize = Number(src.size ?? 7);
  const size = Number.isFinite(rawSize)
    ? Math.max(1, Math.min(20, Math.round(rawSize)))
    : 7;
  const rawCreated = Number(src.createdAtMs ?? 0);
  const createdAtMs =
    Number.isFinite(rawCreated) && rawCreated > 0
      ? Math.min(nowMs + 5000, rawCreated)
      : nowMs;
  const rawUpdated = Number(src.updatedAtMs ?? 0);
  const updatedAtMs =
    Number.isFinite(rawUpdated) && rawUpdated > 0
      ? Math.min(nowMs + 5000, rawUpdated)
      : createdAtMs;
  const out: Record<string, unknown> = {
    ...src,
    id,
    fromZoneId,
    toZoneId,
    size,
    charges,
    maxCharges,
    expiresAtMs,
    createdAtMs,
    updatedAtMs,
    isBidirectional: src.isBidirectional !== false,
  };
  if (typeof src.notes === 'string') {
    out.notes = src.notes.slice(0, 300);
  }
  return out;
}

/**
 * Strict allowlist sanitizer when cloning a map from the Server Admin pool into a Team Room.
 * Strips private admin notes, isHome marker, and source client identifiers so server-only
 * metadata never leaks into player rooms.
 */
function sanitizeZoneForRoomMerge(
  src: Record<string, unknown>,
  newId: string,
  x: number,
  y: number,
  sourceTag: string
): Record<string, unknown> {
  const safeFeatures =
    src.features && typeof src.features === 'object' && !Array.isArray(src.features)
      ? { ...(src.features as Record<string, unknown>) }
      : undefined;
  return {
    id: newId,
    name: String(src.name ?? '').trim().slice(0, 80),
    tier: sanitizeZoneTier(src.tier),
    zoneKind: typeof src.zoneKind === 'string' ? src.zoneKind.slice(0, 32) : 'road',
    mapType: typeof src.mapType === 'string' ? src.mapType.slice(0, 32) : undefined,
    mapShape: typeof src.mapShape === 'string' ? src.mapShape.slice(0, 32) : undefined,
    chestStatus: typeof src.chestStatus === 'string' ? src.chestStatus.slice(0, 24) : 'none',
    chestRespawnMs:
      typeof src.chestRespawnMs === 'number' && Number.isFinite(src.chestRespawnMs)
        ? src.chestRespawnMs
        : undefined,
    powerCore: typeof src.powerCore === 'string' ? src.powerCore.slice(0, 24) : 'none',
    crystalCreature: Boolean(src.crystalCreature),
    redsCount: clampInt(src.redsCount, 0, 0, 50),
    isHome: false,
    x,
    y,
    notes: '',
    createdBy: sourceTag,
    updatedBy: sourceTag,
    ...(safeFeatures ? { features: safeFeatures } : {}),
  };
}

function sanitizePortalForRoomMerge(
  src: Record<string, unknown>,
  newId: string,
  fromZoneId: string,
  toZoneId: string,
  sourceTag: string,
  nowMs: number
): Record<string, unknown> {
  return {
    id: newId,
    fromZoneId,
    toZoneId,
    fromHandleId: typeof src.fromHandleId === 'string' ? src.fromHandleId.slice(0, 32) : undefined,
    toHandleId: typeof src.toHandleId === 'string' ? src.toHandleId.slice(0, 32) : undefined,
    size: clampInt(src.size, 7, 1, 20),
    charges: clampInt(src.charges, 7, 0, 20),
    maxCharges:
      typeof src.maxCharges === 'number' && Number.isFinite(src.maxCharges)
        ? clampInt(src.maxCharges, 7, 1, 20)
        : undefined,
    expiresAtMs:
      typeof src.expiresAtMs === 'number' && Number.isFinite(src.expiresAtMs)
        ? src.expiresAtMs
        : 0,
    portalType: typeof src.portalType === 'string' ? src.portalType.slice(0, 32) : undefined,
    color: typeof src.color === 'string' ? src.color.slice(0, 32) : undefined,
    createdBy: sourceTag,
    createdAtMs:
      typeof src.createdAtMs === 'number' && Number.isFinite(src.createdAtMs)
        ? src.createdAtMs
        : nowMs,
  };
}

const roomsStore: RoomsStoreFile = {
  defaultRules: { ...DEFAULT_SERVER_ROOM_RULES },
  rooms: [],
};

try {
  if (fs.existsSync(LIVE_ROOMS_FILE)) {
    const nowMs = Date.now();
    const loaded = JSON.parse(fs.readFileSync(LIVE_ROOMS_FILE, 'utf-8')) as Partial<RoomsStoreFile>;
    if (
      loaded.adminAuth &&
      typeof loaded.adminAuth.saltHex === 'string' &&
      typeof loaded.adminAuth.hashHex === 'string' &&
      loaded.adminAuth.saltHex.length >= 16 &&
      loaded.adminAuth.hashHex.length >= 32
    ) {
      roomsStore.adminAuth = {
        saltHex: loaded.adminAuth.saltHex,
        hashHex: loaded.adminAuth.hashHex,
      };
    }
    roomsStore.defaultRules = normalizeRoomRules(loaded.defaultRules, DEFAULT_SERVER_ROOM_RULES);
    if (Array.isArray(loaded.rooms)) {
      for (const rawRoom of loaded.rooms.slice(0, MAX_ROOMS)) {
        if (!rawRoom || typeof rawRoom !== 'object') continue;
        const code = normalizeRoomCode(String(rawRoom.code ?? ''));
        if (!code) continue;
        const createdAtMs = Number(rawRoom.createdAtMs ?? nowMs);
        const updatedAtMs = Number(rawRoom.updatedAtMs ?? nowMs);
        roomsByCode.set(code, {
          code,
          name: String(rawRoom.name ?? `Team ${code.slice(-4)}`).trim().slice(0, 48) || `Team ${code.slice(-4)}`,
          createdAtMs,
          updatedAtMs,
          lastActivityAtMs: Number((rawRoom as { lastActivityAtMs?: unknown }).lastActivityAtMs ?? updatedAtMs),
          version: Number(rawRoom.version ?? 1),
          rules: normalizeRoomRules(rawRoom.rules, roomsStore.defaultRules),
          zones: Array.isArray(rawRoom.zones) ? rawRoom.zones.slice(0, MAX_ROOM_ZONES) : createStarterRoomZones(nowMs),
          portals: Array.isArray(rawRoom.portals)
            ? pruneExpiredPortalsRaw(rawRoom.portals, nowMs).slice(0, MAX_ROOM_PORTALS)
            : [],
          deletedZones: sanitizeTombstoneMap(rawRoom.deletedZones, nowMs),
          deletedPortals: sanitizeTombstoneMap(rawRoom.deletedPortals, nowMs),
          systemMergedZoneKeys: Array.isArray(rawRoom.systemMergedZoneKeys)
            ? Array.from(
                new Set(
                  rawRoom.systemMergedZoneKeys
                    .filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 120)
                )
              ).slice(0, 200)
            : [],
          resetAtMs: Number(rawRoom.resetAtMs ?? 0) || undefined,
          ephemeral: Boolean((rawRoom as { ephemeral?: unknown }).ephemeral),
          hadConnectedMember: Boolean((rawRoom as { hadConnectedMember?: unknown }).hadConnectedMember),
          emptySinceMs: Number((rawRoom as { emptySinceMs?: unknown }).emptySinceMs ?? 0) || undefined,
          lastMirroredVersion:
            typeof (rawRoom as { lastMirroredVersion?: unknown }).lastMirroredVersion === 'number'
              ? Number((rawRoom as { lastMirroredVersion?: unknown }).lastMirroredVersion)
              : undefined,
          creatorClientId:
            typeof (rawRoom as { creatorClientId?: unknown }).creatorClientId === 'string' &&
            String((rawRoom as { creatorClientId?: unknown }).creatorClientId).trim()
              ? String((rawRoom as { creatorClientId?: unknown }).creatorClientId).trim().slice(0, 64)
              : undefined,
          passcodeSaltHex:
            typeof (rawRoom as { passcodeSaltHex?: unknown }).passcodeSaltHex === 'string' &&
            String((rawRoom as { passcodeSaltHex?: unknown }).passcodeSaltHex).length >= 16
              ? String((rawRoom as { passcodeSaltHex?: unknown }).passcodeSaltHex)
              : undefined,
          passcodeHashHex:
            typeof (rawRoom as { passcodeHashHex?: unknown }).passcodeHashHex === 'string' &&
            String((rawRoom as { passcodeHashHex?: unknown }).passcodeHashHex).length >= 32
              ? String((rawRoom as { passcodeHashHex?: unknown }).passcodeHashHex)
              : undefined,
          kickedClientIds: Array.isArray((rawRoom as { kickedClientIds?: unknown }).kickedClientIds)
            ? ((rawRoom as { kickedClientIds?: unknown[] }).kickedClientIds ?? [])
                .filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 64)
                .slice(-100)
            : [],
        });
      }
    }
    if (loaded.adminSessionHashes && typeof loaded.adminSessionHashes === 'object') {
      for (const [hashKey, expRaw] of Object.entries(loaded.adminSessionHashes)) {
        const exp = Number(expRaw);
        if (/^[a-f0-9]{64}$/.test(hashKey) && Number.isFinite(exp) && exp > nowMs) {
          adminSessions.set(hashKey, exp);
        }
      }
    }
    if (loaded.roomMemberTokenHashes && typeof loaded.roomMemberTokenHashes === 'object') {
      for (const [rawCode, entries] of Object.entries(loaded.roomMemberTokenHashes)) {
        const code = normalizeRoomCode(rawCode);
        if (!code || !roomsByCode.has(code) || !entries || typeof entries !== 'object') continue;
        const map = getRoomTokenMap(code);
        for (const [hashKey, rec] of Object.entries(entries)) {
          if (
            /^[a-f0-9]{64}$/.test(hashKey) &&
            rec &&
            typeof rec.clientId === 'string' &&
            rec.clientId.length > 0 &&
            Number.isFinite(Number(rec.lastSeenAtMs)) &&
            nowMs - Number(rec.lastSeenAtMs) <= ROOM_TOKEN_TTL_MS
          ) {
            map.set(hashKey, {
              clientId: rec.clientId.slice(0, 64),
              issuedAtMs: Number(rec.issuedAtMs ?? rec.lastSeenAtMs),
              lastSeenAtMs: Number(rec.lastSeenAtMs),
            });
          }
        }
      }
    }
  }
} catch {
  // Ignore corrupted temp rooms file
}

let persistRoomsTimer: ReturnType<typeof setTimeout> | null = null;

function persistRoomsStoreNow() {
  if (persistRoomsTimer) {
    clearTimeout(persistRoomsTimer);
    persistRoomsTimer = null;
  }
  try {
    const nowMs = Date.now();
    roomsStore.rooms = Array.from(roomsByCode.values()).slice(0, MAX_ROOMS);
    const serializedAdminHashes: Record<string, number> = {};
    for (const [hashKey, exp] of Array.from(adminSessions.entries())) {
      if (exp > nowMs) {
        serializedAdminHashes[hashKey] = exp;
      } else {
        adminSessions.delete(hashKey);
      }
    }
    roomsStore.adminSessionHashes = serializedAdminHashes;
    const serializedRoomHashes: Record<string, Record<string, RoomMemberTokenRecord>> = {};
    for (const [code, tokenMap] of Array.from(roomMemberTokensByCode.entries())) {
      if (!roomsByCode.has(code)) {
        roomMemberTokensByCode.delete(code);
        continue;
      }
      const bucket: Record<string, RoomMemberTokenRecord> = {};
      for (const [hashKey, rec] of Array.from(tokenMap.entries())) {
        if (nowMs - rec.lastSeenAtMs <= ROOM_TOKEN_TTL_MS) {
          bucket[hashKey] = rec;
        } else {
          tokenMap.delete(hashKey);
        }
      }
      if (Object.keys(bucket).length > 0) {
        serializedRoomHashes[code] = bucket;
      }
    }
    roomsStore.roomMemberTokenHashes = serializedRoomHashes;
    const tmpFile = `${LIVE_ROOMS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(roomsStore));
    fs.renameSync(tmpFile, LIVE_ROOMS_FILE);
  } catch {
    // Ignore ephemeral tmp write errors
  }
}

function schedulePersistRoomsStore() {
  if (persistRoomsTimer) return;
  persistRoomsTimer = setTimeout(() => {
    persistRoomsTimer = null;
    persistRoomsStoreNow();
  }, 400);
  persistRoomsTimer.unref?.();
}

function persistRoomsStore() {
  persistRoomsStoreNow();
}

const emptyRoomCleanupTimers = new Map<string, ReturnType<typeof setTimeout>>();

function cancelEphemeralRoomCleanup(code: string) {
  const timer = emptyRoomCleanupTimers.get(code);
  if (timer) {
    clearTimeout(timer);
    emptyRoomCleanupTimers.delete(code);
  }
  const room = roomsByCode.get(code);
  if (room && room.emptySinceMs) {
    room.emptySinceMs = undefined;
  }
}

function deleteRoomCompletely(code: string) {
  cancelEphemeralRoomCleanup(code);
  roomSseClients.delete(code);
  roomMemberTokensByCode.delete(code);
  roomLastMergeAtMs.delete(code);
  roomsByCode.delete(code);
  lastSyncedRoomVersionByCode.delete(code);
  restoredFromDiskRoomCodes.delete(code);
  schedulePersistRoomsStore();
  recordServerLog('info', 'room', `Closed room ${code} (active rooms: ${roomsByCode.size}).`);
  // Keep any scouted room peer inside liveMirrorState so server data persists after disconnect.
  broadcastMirrorOnline();
}

const lastSyncedRoomVersionByCode = new Map<string, number>();
const restoredFromDiskRoomCodes = new Set<string>();

function isServerHelpSource(val: unknown): boolean {
  return val === 'server-merge-help' || val === 'admin-send-help';
}

/**
 * Mirrors a client room's own scouted zones & portals into the Server Admin's
 * live mirror map (`liveMirrorState`) so admin always sees live client updates,
 * while never leaking other rooms or the full server map back to clients.
 * Room deletions are NOT propagated to `liveMirrorState.deletedZones/Portals`.
 */
function syncRoomIntoServerMirror(room: RoomRecord, nowMs = Date.now()): boolean {
  if (room.zones.length === 0 && room.portals.length === 0) {
    if (lastSyncedRoomVersionByCode.get(room.code) !== room.version) {
      lastSyncedRoomVersionByCode.set(room.code, room.version);
      room.lastMirroredVersion = room.version;
      schedulePersistRoomsStore();
      recordServerLog(
        'info',
        'sync',
        `Room ${room.code} pushed empty (0 zones, 0 portals) — server mirror preserved.`
      );
    }
    return false;
  }
  const mergedKeys = new Set(room.systemMergedZoneKeys);
  const ownZoneIds = new Set<string>();
  const zoneById = new Map<string, Record<string, unknown>>();
  for (const rawZ of room.zones) {
    if (!rawZ || typeof rawZ !== 'object') continue;
    const z = rawZ as Record<string, unknown>;
    const id = String(z.id ?? '');
    if (!id) continue;
    zoneById.set(id, z);
    const key = getCanonicalZoneKeyRaw(z);
    if (!key || !mergedKeys.has(key)) {
      ownZoneIds.add(id);
    }
  }
  const activePortals = pruneExpiredPortalsRaw(room.portals, nowMs) as Record<string, unknown>[];
  // Never echo unedited server-supplied Jump Merge / Admin Send-Help portals back into the server mirror.
  const mirrorCandidatePortals = activePortals.filter((p) => {
    if (!isServerHelpSource(p.createdBy)) return true;
    const updatedAt = typeof p.updatedAtMs === 'number' ? p.updatedAtMs : 0;
    const createdAt = typeof p.createdAtMs === 'number' ? p.createdAtMs : 0;
    return updatedAt > createdAt;
  });
  if (ownZoneIds.size === 0 && mirrorCandidatePortals.length === 0) {
    if (lastSyncedRoomVersionByCode.get(room.code) !== room.version) {
      lastSyncedRoomVersionByCode.set(room.code, room.version);
      room.lastMirroredVersion = room.version;
      schedulePersistRoomsStore();
    }
    return false;
  }
  const includedIds = new Set<string>(ownZoneIds);
  for (const p of mirrorCandidatePortals) {
    const f = String(p.fromZoneId ?? '');
    const t = String(p.toZoneId ?? '');
    if (f && t && (ownZoneIds.has(f) || ownZoneIds.has(t))) {
      includedIds.add(f);
      includedIds.add(t);
    }
  }
  const nextDeletedZones = sanitizeTombstoneMap(liveMirrorState.deletedZones, nowMs);
  const nextDeletedPortals = sanitizeTombstoneMap(liveMirrorState.deletedPortals, nowMs);
  const syncedZones: Record<string, unknown>[] = [];
  const canonByZoneId = new Map<string, string>();
  const roomStampMs = Number(room.updatedAtMs || 0);
  for (const id of includedIds) {
    const z = zoneById.get(id);
    if (!z) continue;
    // Strip client room home flag so it doesn't override the admin server's home marker
    const { isHome: _omitHome, ...rest } = z;
    void _omitHome;
    if (ownZoneIds.has(id)) {
      if (room.name && room.name.trim()) {
        rest.teamName = room.name.trim().slice(0, 64);
      }
      rest.teamRoomCode = room.code.slice(0, 24);
    } else {
      delete rest.teamName;
      delete rest.teamRoomCode;
    }
    const canon = getCanonicalZoneKeyRaw(rest);
    if (canon) {
      canonByZoneId.set(id, canon);
      const prevFeat =
        rest.features && typeof rest.features === 'object' && !Array.isArray(rest.features)
          ? (rest.features as Record<string, unknown>)
          : {};
      const prevUpdated = typeof prevFeat.lastUpdatedAt === 'number' ? prevFeat.lastUpdatedAt : 0;
      const zoneEditTs = Math.max(prevUpdated, roomStampMs);
      // Only clear older tombstones when the room's actual edit timestamp is strictly newer
      const tombMs = nextDeletedZones[canon] ?? 0;
      if (ownZoneIds.has(id) && tombMs > 0 && zoneEditTs > tombMs) {
        delete nextDeletedZones[canon];
      }
      if (ownZoneIds.has(id) && prevUpdated === 0) {
        rest.features = { ...prevFeat, lastUpdatedAt: roomStampMs || nowMs };
      }
    }
    syncedZones.push(rest);
  }
  const syncedPortals: Record<string, unknown>[] = [];
  for (const p of mirrorCandidatePortals) {
    const f = String(p.fromZoneId ?? '');
    const t = String(p.toZoneId ?? '');
    const fc = canonByZoneId.get(f);
    const tc = canonByZoneId.get(t);
    const pairKey =
      fc && tc && fc !== tc ? (fc <= tc ? `${fc}||${tc}` : `${tc}||${fc}`) : '';
    const createdAtMs = typeof p.createdAtMs === 'number' ? p.createdAtMs : 0;
    const portalEditTs = createdAtMs > 0 ? createdAtMs : roomStampMs;
    if (pairKey) {
      const ptomb = nextDeletedPortals[pairKey] ?? 0;
      if (ptomb > 0 && portalEditTs > ptomb) {
        delete nextDeletedPortals[pairKey];
      }
    }
    if (pairKey && createdAtMs === 0) {
      syncedPortals.push({ ...p, createdAtMs: roomStampMs || nowMs });
    } else {
      syncedPortals.push(p);
    }
  }
  if (!mirrorRules.allowClientUpdates) {
    if (lastSyncedRoomVersionByCode.get(room.code) !== room.version) {
      lastSyncedRoomVersionByCode.set(room.code, room.version);
      room.lastMirroredVersion = room.version;
      schedulePersistRoomsStore();
      recordServerLog(
        'warn',
        'sync',
        `Room ${room.code} update held — client auto-merge is paused by Server Protection Rules.`
      );
    }
    return false;
  }
  if (syncedZones.length === 0 && syncedPortals.length === 0) return false;
  const peerKey = `room:${room.code}`.slice(0, 64);
  const effectiveUpdatedAtMs = Math.max(nowMs, room.updatedAtMs || 0);
  const prevPeer = peersByClient.get(peerKey);
  const candidateState: LiveMirrorState = {
    ...liveMirrorState,
    peers: Array.from(peersByClient.values()).map((p) =>
      p.clientId === peerKey
        ? { clientId: peerKey, updatedAtMs: effectiveUpdatedAtMs, zones: syncedZones.slice(0, MAX_MIRROR_ZONES), portals: syncedPortals.slice(0, MAX_MIRROR_PORTALS) }
        : p
    ),
    deletedZones: nextDeletedZones,
    deletedPortals: nextDeletedPortals,
  };
  if (!prevPeer) {
    candidateState.peers.push({
      clientId: peerKey,
      updatedAtMs: effectiveUpdatedAtMs,
      zones: syncedZones.slice(0, MAX_MIRROR_ZONES),
      portals: syncedPortals.slice(0, MAX_MIRROR_PORTALS),
    });
  }
  if (prevPeer && computeMirrorStateSignature(candidateState) === computeMirrorStateSignature(liveMirrorState)) {
    lastSyncedRoomVersionByCode.set(room.code, room.version);
    room.lastMirroredVersion = room.version;
    schedulePersistRoomsStore();
    return false;
  }
  recordMirrorSnapshot(`Before room ${room.code} update`, false);
  peersByClient.set(peerKey, {
    clientId: peerKey,
    updatedAtMs: effectiveUpdatedAtMs,
    zones: syncedZones.slice(0, MAX_MIRROR_ZONES),
    portals: syncedPortals.slice(0, MAX_MIRROR_PORTALS),
  });
  lastSyncedRoomVersionByCode.set(room.code, room.version);
  room.lastMirroredVersion = room.version;
  schedulePersistRoomsStore();
  const sortedPeers = rebuildSortedPeers(nowMs);
  liveMirrorState = {
    version: liveMirrorState.version + 1,
    updatedAtMs: effectiveUpdatedAtMs,
    sourceClientId: peerKey,
    zones: syncedZones.slice(0, MAX_MIRROR_ZONES),
    portals: syncedPortals.slice(0, MAX_MIRROR_PORTALS),
    peers: sortedPeers,
    deletedZones: nextDeletedZones,
    deletedPortals: nextDeletedPortals,
    resetAtMs: liveMirrorState.resetAtMs,
  };
  persistLiveMirrorState();
  broadcastMirrorState();
  recordServerLog(
    'info',
    'sync',
    `Room ${room.code} -> server mirror v${liveMirrorState.version} (${syncedZones.length} zone${syncedZones.length === 1 ? '' : 's'}, ${syncedPortals.length} portal${syncedPortals.length === 1 ? '' : 's'}).`
  );
  return true;
}

const SHARED_INTEL_ZONE_FIELDS = [
  'tier',
  'type',
  'chestStatus',
  'chestRespawnMs',
  'chests',
  'powerCore',
  'crystalCreature',
  'gatheringNodes',
  'redsCount',
  'hasGoldChest',
  'soloChestCount',
  'groupChestCount',
  'raidChestCount',
] as const;

/**
 * Automatically pushes live Server Admin updates (timers, chests, reds, portals)
 * into active Team Rooms ONLY for zones that each room ALREADY has.
 * - Never adds new/unscouted zones from the server map (zero map leak).
 * - Never overwrites private admin `notes`, `isHome`, `id`, `name`, or layout `x/y`.
 * - Never exceeds `room.rules.maxWorldBridgeLinks` or resurrects room-deleted portals.
 */
function syncServerUpdatesIntoActiveRooms(
  serverZones: unknown[],
  serverPortals: unknown[],
  nowMs = Date.now()
): number {
  if (roomsByCode.size === 0 || (serverZones.length === 0 && serverPortals.length === 0)) {
    return 0;
  }
  const serverZoneByKey = new Map<string, Record<string, unknown>>();
  const serverZoneIdToKey = new Map<string, string>();
  for (const rawZ of serverZones) {
    if (!rawZ || typeof rawZ !== 'object') continue;
    const z = rawZ as Record<string, unknown>;
    const key = getCanonicalZoneKeyRaw(z);
    if (!key) continue;
    const id = String(z.id ?? '');
    if (id) serverZoneIdToKey.set(id, key);
    const prev = serverZoneByKey.get(key);
    if (!prev || Number(z.updatedAtMs ?? 0) >= Number(prev.updatedAtMs ?? 0)) {
      serverZoneByKey.set(key, z);
    }
  }
  const activeServerPortals = pruneExpiredPortalsRaw(serverPortals, nowMs) as Record<string, unknown>[];
  let updatedRoomsCount = 0;

  for (const room of roomsByCode.values()) {
    if (countDistinctRoomMembers(room.code) === 0 && room.zones.length === 0) continue;
    let changed = false;
    const roomZoneIdByKey = new Map<string, string>();
    const roomZoneKeyById = new Map<string, string>();

    const nextZones = room.zones.map((rawZ) => {
      if (!rawZ || typeof rawZ !== 'object') return rawZ;
      const rz = rawZ as Record<string, unknown>;
      const key = getCanonicalZoneKeyRaw(rz);
      const id = String(rz.id ?? '');
      if (key && id) {
        roomZoneIdByKey.set(key, id);
        roomZoneKeyById.set(id, key);
      }
      if (!key) return rawZ;
      const sz = serverZoneByKey.get(key);
      if (!sz) return rawZ;
      const szFeat =
        sz.features && typeof sz.features === 'object' && !Array.isArray(sz.features)
          ? (sz.features as Record<string, unknown>)
          : undefined;
      const rzFeat =
        rz.features && typeof rz.features === 'object' && !Array.isArray(rz.features)
          ? (rz.features as Record<string, unknown>)
          : undefined;
      const serverTs = Math.max(Number(sz.updatedAtMs ?? 0), Number(szFeat?.lastUpdatedAt ?? 0));
      const roomTs = Math.max(Number(rz.updatedAtMs ?? 0), Number(rzFeat?.lastUpdatedAt ?? 0));
      if (serverTs <= roomTs) return rawZ;

      let zoneModified = false;
      const updated: Record<string, unknown> = { ...rz };
      for (const field of SHARED_INTEL_ZONE_FIELDS) {
        if (field in sz && sz[field] !== undefined) {
          const prevJson = JSON.stringify(updated[field]);
          const nextJson = JSON.stringify(sz[field]);
          if (prevJson !== nextJson) {
            updated[field] = sz[field];
            zoneModified = true;
          }
        }
      }
      if (!zoneModified) return rawZ;
      updated.updatedAtMs = serverTs;
      changed = true;
      return updated;
    });

    const nextPortals = [...room.portals];
    const roomPortalIndexByPair = new Map<string, number>();
    for (let i = 0; i < nextPortals.length; i += 1) {
      const p = nextPortals[i] as Record<string, unknown>;
      const fk = roomZoneKeyById.get(String(p.fromZoneId ?? ''));
      const tk = roomZoneKeyById.get(String(p.toZoneId ?? ''));
      if (!fk || !tk || fk === tk) continue;
      const pairKey = fk <= tk ? `${fk}||${tk}` : `${tk}||${fk}`;
      roomPortalIndexByPair.set(pairKey, i);
    }
    let liveBridgeCount = countWorldBridgePortals(nextPortals);

    for (const sp of activeServerPortals) {
      const fk = serverZoneIdToKey.get(String(sp.fromZoneId ?? ''));
      const tk = serverZoneIdToKey.get(String(sp.toZoneId ?? ''));
      if (!fk || !tk || fk === tk) continue;
      const localFromId = roomZoneIdByKey.get(fk);
      const localToId = roomZoneIdByKey.get(tk);
      // Only sync portals connecting two zones that ALREADY exist in this room
      if (!localFromId || !localToId) continue;
      const pairKey = fk <= tk ? `${fk}||${tk}` : `${tk}||${fk}`;
      if (room.deletedPortals[pairKey]) continue;
      const existingIdx = roomPortalIndexByPair.get(pairKey);
      const serverExp = Number(sp.expiresAtMs ?? 0);
      if (existingIdx !== undefined) {
        const rp = nextPortals[existingIdx] as Record<string, unknown>;
        const roomExp = Number(rp.expiresAtMs ?? 0);
        const roomUpdated = Math.max(Number(rp.updatedAtMs ?? 0), Number(rp.createdAtMs ?? 0));
        const serverUpdated = Math.max(Number(sp.updatedAtMs ?? 0), Number(sp.createdAtMs ?? 0));
        if (
          serverUpdated > roomUpdated &&
          (serverExp !== roomExp ||
            sp.size !== rp.size ||
            sp.charges !== rp.charges ||
            sp.maxCharges !== rp.maxCharges ||
            sp.isBidirectional !== rp.isBidirectional)
        ) {
          nextPortals[existingIdx] = {
            ...rp,
            expiresAtMs: sp.expiresAtMs,
            size: sp.size ?? rp.size,
            charges: sp.charges ?? rp.charges,
            maxCharges: sp.maxCharges ?? rp.maxCharges,
            isBidirectional: sp.isBidirectional ?? rp.isBidirectional,
            updatedAtMs: serverUpdated,
          };
          changed = true;
        }
      } else {
        const isWorld = isWorldPortalRaw(sp);
        if (isWorld && liveBridgeCount >= room.rules.maxWorldBridgeLinks) continue;
        const sanitized = sanitizePortalEntry({
          ...sp,
          id: `auto-${pairKey.replace(/[^a-z0-9]/gi, '').slice(0, 24)}-${nowMs.toString(36).slice(-4)}`,
          fromZoneId: localFromId,
          toZoneId: localToId,
        }, nowMs);
        if (!sanitized) continue;
        roomPortalIndexByPair.set(pairKey, nextPortals.length);
        nextPortals.push(sanitized);
        if (isWorld) liveBridgeCount += 1;
        changed = true;
      }
    }

    if (changed) {
      room.zones = nextZones;
      room.portals = pruneExpiredPortalsRaw(nextPortals, nowMs);
      room.updatedAtMs = nowMs;
      room.lastActivityAtMs = nowMs;
      room.version += 1;
      lastSyncedRoomVersionByCode.set(room.code, room.version);
      room.lastMirroredVersion = room.version;
      broadcastRoomState(room);
      recordServerLog(
        'info',
        'sync',
        `Server -> room ${room.code} v${room.version} (${room.zones.length}z, ${room.portals.length}p intel synced).`
      );
      updatedRoomsCount += 1;
    }
    const autoMerged = tryAutoExpandRoomFromServer(room);
    if (!changed && autoMerged && (autoMerged.addedZones > 0 || autoMerged.addedPortals > 0)) {
      updatedRoomsCount += 1;
    }
  }
  if (updatedRoomsCount > 0) {
    schedulePersistRoomsStore();
  }
  return updatedRoomsCount;
}

/**
 * Schedules automatic deletion of client-created ephemeral rooms once all
 * connected members disconnect (or nobody ever joined after creation).
 * Never modifies the Server Admin's main map state (`liveMirrorState`).
 */
function scheduleEphemeralRoomCleanup(room: RoomRecord, graceMs = EMPTY_ROOM_GRACE_MS) {
  if (!room.ephemeral) return;
  if (countDistinctRoomMembers(room.code) > 0) {
    cancelEphemeralRoomCleanup(room.code);
    return;
  }
  if (!room.emptySinceMs) {
    room.emptySinceMs = Date.now();
  }
  const existing = emptyRoomCleanupTimers.get(room.code);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    emptyRoomCleanupTimers.delete(room.code);
    const current = roomsByCode.get(room.code);
    if (!current || !current.ephemeral) return;
    if (countDistinctRoomMembers(room.code) > 0) {
      current.emptySinceMs = undefined;
      return;
    }
    deleteRoomCompletely(room.code);
  }, graceMs);
  timer.unref?.();
  emptyRoomCleanupTimers.set(room.code, timer);
}

// Schedule cleanup for any ephemeral rooms restored from disk with 0 online members.
// Give previously connected rooms a longer reconnect grace window across server restarts.
for (const restoredRoom of roomsByCode.values()) {
  if (restoredRoom.ephemeral) {
    restoredFromDiskRoomCodes.add(restoredRoom.code);
    restoredRoom.emptySinceMs = serverStartedAtMs;
    const bootGraceMs = restoredRoom.hadConnectedMember
      ? POST_RESTART_ROOM_GRACE_MS
      : Math.max(NEW_ROOM_JOIN_GRACE_MS, EMPTY_ROOM_GRACE_MS);
    scheduleEphemeralRoomCleanup(restoredRoom, bootGraceMs);
  }
}

function evictStaleEmptyRooms(forceOneIfFull = false): number {
  const nowMs = Date.now();
  let evicted = 0;
  for (const [code, room] of Array.from(roomsByCode.entries())) {
    if (countDistinctRoomMembers(code) > 0) continue;
    const idleForMs = nowMs - (room.lastActivityAtMs || room.updatedAtMs || room.createdAtMs);
    const effectiveEmptyGraceMs =
      restoredFromDiskRoomCodes.has(code) && room.hadConnectedMember
        ? POST_RESTART_ROOM_GRACE_MS
        : restoredFromDiskRoomCodes.has(code)
        ? Math.max(NEW_ROOM_JOIN_GRACE_MS, EMPTY_ROOM_GRACE_MS)
        : EMPTY_ROOM_GRACE_MS;
    if (room.ephemeral && room.emptySinceMs && nowMs - room.emptySinceMs >= effectiveEmptyGraceMs) {
      deleteRoomCompletely(code);
      evicted += 1;
      continue;
    }
    if (idleForMs > IDLE_ROOM_TTL_MS) {
      deleteRoomCompletely(code);
      evicted += 1;
    }
  }
  if (forceOneIfFull && roomsByCode.size >= MAX_ROOMS) {
    // Pick the single oldest empty room (never evict rooms with active players!)
    const emptyOldest = Array.from(roomsByCode.values())
      .filter((r) => countDistinctRoomMembers(r.code) === 0)
      .sort((a, b) => (a.lastActivityAtMs || a.updatedAtMs) - (b.lastActivityAtMs || b.updatedAtMs))[0];
    if (emptyOldest) {
      deleteRoomCompletely(emptyOldest.code);
      evicted += 1;
    }
  }
  if (evicted > 0) {
    schedulePersistRoomsStore();
    recordServerLog('info', 'room', `Auto-cleaned ${evicted} empty/stale room${evicted === 1 ? '' : 's'}.`);
    broadcastMirrorOnline();
  }
  return evicted;
}

const roomSweepTimer = setInterval(() => {
  evictStaleEmptyRooms(false);
}, 15_000);
roomSweepTimer.unref?.();

const ENV_ADMIN_SALT = crypto.randomBytes(16);
let cachedEnvAdminPasscode = '';
let cachedEnvAdminDigest: Buffer | null = null;

function getConfiguredAdminPasscode(): string {
  const raw = String(process.env.ADMIN_PASSCODE ?? '').trim();
  return raw.length >= 12 && raw.length <= 1024 ? raw : '';
}

function hashAdminPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function verifyAdminPassword(password: string): boolean {
  if (!password) return false;
  const envPasscode = getConfiguredAdminPasscode();
  if (envPasscode) {
    if (!cachedEnvAdminDigest || cachedEnvAdminPasscode !== envPasscode) {
      cachedEnvAdminPasscode = envPasscode;
      cachedEnvAdminDigest = crypto.scryptSync(envPasscode, ENV_ADMIN_SALT, 64);
    }
    const providedDigest = crypto.scryptSync(password, ENV_ADMIN_SALT, 64);
    return crypto.timingSafeEqual(providedDigest, cachedEnvAdminDigest);
  }
  if (!roomsStore.adminAuth) return false;
  const derived = Buffer.from(hashAdminPassword(password, roomsStore.adminAuth.saltHex), 'hex');
  const stored = Buffer.from(roomsStore.adminAuth.hashHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function issueAdminToken(): string {
  const nowMs = Date.now();
  for (const [tokHash, exp] of Array.from(adminSessions.entries())) {
    if (exp <= nowMs) adminSessions.delete(tokHash);
  }
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(hashSessionToken(token), nowMs + ADMIN_TOKEN_TTL_MS);
  persistRoomsStore();
  return token;
}

function extractBearerToken(req: express.Request): string {
  const header = String(req.headers.authorization ?? '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

function isValidAdminToken(token: string): boolean {
  if (!token) return false;
  const tokenHash = hashSessionToken(token);
  const exp = adminSessions.get(tokenHash);
  if (!exp) return false;
  const nowMs = Date.now();
  if (exp <= nowMs) {
    adminSessions.delete(tokenHash);
    schedulePersistRoomsStore();
    return false;
  }
  if (exp - nowMs < ADMIN_TOKEN_TTL_MS - SESSION_SLIDE_PERSIST_MS) {
    adminSessions.set(tokenHash, nowMs + ADMIN_TOKEN_TTL_MS);
    schedulePersistRoomsStore();
  }
  return true;
}

// Admin controls require the claimed scrypt password even on the developer host,
// so no link (not even ais-dev-*) grants admin access without authentication.
// Public `ais-pre-*` hosts remain strictly blocked with 403 by `requireDevAdminHostOnly`.
const DEV_HOST_ADMIN_PASSWORD_BYPASS = false;

function getRoomAdminAuthStatus(req: express.Request, isDevHost = false) {
  if (DEV_HOST_ADMIN_PASSWORD_BYPASS && isDevHost) {
    return { configured: true, claimed: true, authenticated: true, devBypass: true };
  }
  const claimed = Boolean(getConfiguredAdminPasscode()) || Boolean(roomsStore.adminAuth);
  const configured = claimed;
  const token = extractBearerToken(req);
  const authenticated = isValidAdminToken(token);
  return { configured, claimed, authenticated, devBypass: false };
}

function requireRoomAdmin(req: express.Request, res: express.Response, isDevHost = false): boolean {
  if (DEV_HOST_ADMIN_PASSWORD_BYPASS && isDevHost) {
    return true;
  }
  const token = extractBearerToken(req);
  if (!isValidAdminToken(token)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return false;
  }
  return true;
}

function getRoomClientMap(code: string): Map<express.Response, RoomMemberPresence> {
  let map = roomSseClients.get(code);
  if (!map) {
    map = new Map();
    roomSseClients.set(code, map);
  }
  return map;
}

function pruneDeadRoomClients(code: string) {
  const map = roomSseClients.get(code);
  if (!map) return;
  for (const sseRes of Array.from(map.keys())) {
    if (sseRes.destroyed || sseRes.writableEnded) {
      map.delete(sseRes);
    }
  }
  if (map.size === 0) {
    roomSseClients.delete(code);
  }
}

function getRoomMembersList(code: string): RoomMemberPresence[] {
  pruneDeadRoomClients(code);
  const map = roomSseClients.get(code);
  if (!map) return [];
  const byClient = new Map<string, RoomMemberPresence>();
  for (const m of map.values()) {
    byClient.set(m.clientId, m);
  }
  return Array.from(byClient.values()).sort((a, b) => a.joinedAtMs - b.joinedAtMs);
}

function countDistinctRoomMembers(code: string): number {
  return getRoomMembersList(code).length;
}

function findOtherActiveRoomForIp(ipKey: string, excludeRoomCode?: string): string | null {
  if (!ipKey || ipKey === 'unknown') return null;
  for (const roomCode of Array.from(roomSseClients.keys())) {
    if (excludeRoomCode && roomCode === excludeRoomCode) continue;
    pruneDeadRoomClients(roomCode);
    const liveMap = roomSseClients.get(roomCode);
    if (!liveMap || liveMap.size === 0) continue;
    for (const sseRes of liveMap.keys()) {
      if (sseRes.destroyed || sseRes.writableEnded) continue;
      if (roomSseClientIpByRes.get(sseRes) === ipKey) {
        return roomCode;
      }
    }
  }
  return null;
}

function stripZoneTeamAttribution(zones: unknown[]): unknown[] {
  return zones.map((z) => {
    if (!z || typeof z !== 'object' || Array.isArray(z)) return z;
    const obj = { ...(z as Record<string, unknown>) };
    delete obj.teamName;
    delete obj.teamRoomCode;
    if (typeof obj.createdBy === 'string' && /\broom-AVA-[A-Z0-9]+\b/i.test(obj.createdBy)) {
      obj.createdBy = 'server-sync';
    }
    if (typeof obj.updatedBy === 'string' && /\broom-AVA-[A-Z0-9]+\b/i.test(obj.updatedBy)) {
      obj.updatedBy = 'server-sync';
    }
    return obj;
  });
}

function buildRoomPublicState(
  room: RoomRecord,
  options?: { includeTeamAttribution?: boolean }
) {
  const members = getRoomMembersList(room.code);
  const zones = options?.includeTeamAttribution
    ? room.zones
    : stripZoneTeamAttribution(room.zones);
  return {
    code: room.code,
    name: room.name,
    createdAtMs: room.createdAtMs,
    updatedAtMs: room.updatedAtMs,
    version: room.version,
    rules: room.rules,
    onlineCount: members.length,
    members,
    worldBridgeCount: countWorldBridgePortals(room.portals),
    systemMergedCount: room.systemMergedZoneKeys.length,
    systemMergedZoneKeys: room.systemMergedZoneKeys,
    zones,
    portals: room.portals,
    deletedZones: room.deletedZones,
    deletedPortals: room.deletedPortals,
    resetAtMs: room.resetAtMs,
    ephemeral: room.ephemeral,
    emptySinceMs: room.emptySinceMs,
    hasPasscode: Boolean(room.passcodeHashHex && room.passcodeSaltHex),
    creatorClientId: room.creatorClientId,
  };
}

function buildRoomAdminSummary(room: RoomRecord) {
  const members = getRoomMembersList(room.code);
  let homeZoneName: string | null = null;
  const zoneNames: string[] = [];
  for (const z of room.zones) {
    if (!z || typeof z !== 'object') continue;
    const obj = z as { name?: unknown; isHome?: unknown };
    const name = String(obj.name ?? '').trim();
    if (name) zoneNames.push(name);
    if (obj.isHome && name) homeZoneName = name;
  }
  return {
    code: room.code,
    name: room.name,
    createdAtMs: room.createdAtMs,
    updatedAtMs: room.updatedAtMs,
    lastActivityAtMs: room.lastActivityAtMs,
    version: room.version,
    rules: room.rules,
    onlineCount: members.length,
    members,
    zoneCount: room.zones.length,
    portalCount: room.portals.length,
    worldBridgeCount: countWorldBridgePortals(room.portals),
    systemMergedCount: room.systemMergedZoneKeys.length,
    homeZoneName,
    zoneNames: zoneNames.slice(0, 60),
    ephemeral: room.ephemeral,
    emptySinceMs: room.emptySinceMs,
    hasPasscode: Boolean(room.passcodeHashHex && room.passcodeSaltHex),
    creatorClientId: room.creatorClientId,
  };
}

function broadcastRoomPresence(room: RoomRecord, excludeRes?: express.Response) {
  pruneDeadRoomClients(room.code);
  const map = roomSseClients.get(room.code);
  if (!map || map.size === 0) return;
  const members = getRoomMembersList(room.code);
  const payload = `event: room_presence\ndata: ${JSON.stringify({
    code: room.code,
    onlineCount: members.length,
    members,
    rules: room.rules,
  })}\n\n`;
  for (const sseRes of Array.from(map.keys())) {
    if (excludeRes && sseRes === excludeRes) continue;
    try {
      sseRes.write(payload);
    } catch {
      map.delete(sseRes);
    }
  }
}

function broadcastRoomState(room: RoomRecord, sourceClientId?: string) {
  pruneDeadRoomClients(room.code);
  const map = roomSseClients.get(room.code);
  if (!map || map.size === 0) return;
  const statePayload = sourceClientId
    ? { ...buildRoomPublicState(room), sourceClientId }
    : buildRoomPublicState(room);
  const payload = `event: room_state\ndata: ${JSON.stringify(statePayload)}\n\n`;
  for (const [sseRes, info] of Array.from(map.entries())) {
    if (sourceClientId && info.clientId === sourceClientId) continue;
    try {
      sseRes.write(payload);
    } catch {
      map.delete(sseRes);
    }
  }
}

function closeAllRoomSse(code: string, reason: string) {
  const map = roomSseClients.get(code);
  if (!map) return;
  const payload = `event: room_closed\ndata: ${JSON.stringify({ code, reason })}\n\n`;
  for (const sseRes of Array.from(map.keys())) {
    try {
      sseRes.write(payload);
      sseRes.end();
    } catch {
      // Ignore closed socket
    }
  }
  roomSseClients.delete(code);
}

function collectServerPool(): { zones: unknown[]; portals: unknown[] } {
  const zones: unknown[] = [];
  const portals: unknown[] = [];
  const seenZoneIds = new Set<string>();
  const seenPortalIds = new Set<string>();
  const nowMs = Date.now();
  const sources = [
    ...liveMirrorState.peers.map((p) => ({ zones: p.zones, portals: p.portals })),
    { zones: liveMirrorState.zones, portals: liveMirrorState.portals },
  ];
  for (const src of sources) {
    for (const z of src.zones) {
      if (!z || typeof z !== 'object') continue;
      const id = String((z as { id?: unknown }).id ?? '');
      if (!id || seenZoneIds.has(id)) continue;
      seenZoneIds.add(id);
      zones.push(z);
    }
    for (const p of pruneExpiredPortalsRaw(src.portals, nowMs)) {
      if (!p || typeof p !== 'object') continue;
      const id = String((p as { id?: unknown }).id ?? '');
      if (!id || seenPortalIds.has(id)) continue;
      seenPortalIds.add(id);
      portals.push(p);
    }
  }
  return { zones, portals };
}

interface RoomHelpExpansionResult {
  addedZones: number;
  addedPortals: number;
  newZoneNames: string[];
  remainingQuota: number;
  maxHopsUsed: number;
  skippedByHopLimit: number;
  skippedByBridgeLimit: number;
}

/**
 * Rule-bounded Jump-Merge BFS expansion from a room's existing zones into the
 * Server Admin's live map pool.
 * - Only pulls zones reachable within `maxHops` portal jumps (never the whole server map).
 * - Prefers standard Ava Road links over World Bridge links.
 * - Strictly caps at `maxToAdd` new zones and honors `maxWorldBridgeLinks`.
 * - Strips server-only metadata (`notes`, `isHome`, `createdBy`, `sourceClientId`).
 */
function expandRoomWithConnectedServerMaps(
  room: RoomRecord,
  maxToAdd: number,
  sourceTag: 'server-merge-help' | 'admin-send-help',
  overrideMaxHops?: number,
  respectDeleted = false
): RoomHelpExpansionResult {
  const nowMs = Date.now();
  const maxHops = clampInt(overrideMaxHops, room.rules.maxMergeHops ?? 2, 1, 100);
  const pool = collectServerPool();
  const roomZoneByKey = new Map<string, { id: string; x: number; y: number; name: string }>();
  const roomZoneIdToKey = new Map<string, string>();
  for (const z of room.zones) {
    const obj = z as { id?: unknown; name?: unknown; x?: unknown; y?: unknown };
    const key = getCanonicalZoneKeyRaw(z);
    if (key && typeof obj.id === 'string') {
      roomZoneByKey.set(key, {
        id: obj.id,
        x: Number(obj.x ?? 0),
        y: Number(obj.y ?? 0),
        name: String(obj.name ?? ''),
      });
      roomZoneIdToKey.set(obj.id, key);
    }
  }

  const existingPortalPairs = new Set<string>();
  for (const p of room.portals) {
    const obj = p as { fromZoneId?: unknown; toZoneId?: unknown };
    const fk = roomZoneIdToKey.get(String(obj.fromZoneId ?? ''));
    const tk = roomZoneIdToKey.get(String(obj.toZoneId ?? ''));
    if (fk && tk) {
      existingPortalPairs.add(fk <= tk ? `${fk}||${tk}` : `${tk}||${fk}`);
    }
  }

  const poolZoneById = new Map<string, Record<string, unknown>>();
  for (const z of pool.zones) {
    const obj = z as Record<string, unknown>;
    if (typeof obj.id === 'string') {
      poolZoneById.set(obj.id, obj);
    }
  }

  interface PoolEdge {
    portal: Record<string, unknown>;
    fromKey: string;
    toKey: string;
    fromSrc: Record<string, unknown>;
    toSrc: Record<string, unknown>;
    pairKey: string;
    isWorldLink: boolean;
  }
  const adjByKey = new Map<string, PoolEdge[]>();
  const allEdges: PoolEdge[] = [];
  for (const p of pool.portals) {
    const pObj = p as Record<string, unknown>;
    const fromSrc = poolZoneById.get(String(pObj.fromZoneId ?? ''));
    const toSrc = poolZoneById.get(String(pObj.toZoneId ?? ''));
    if (!fromSrc || !toSrc) continue;
    const fromKey = getCanonicalZoneKeyRaw(fromSrc);
    const toKey = getCanonicalZoneKeyRaw(toSrc);
    if (!fromKey || !toKey || fromKey === toKey) continue;
    const pairKey = fromKey <= toKey ? `${fromKey}||${toKey}` : `${toKey}||${fromKey}`;
    const edge: PoolEdge = {
      portal: pObj,
      fromKey,
      toKey,
      fromSrc,
      toSrc,
      pairKey,
      isWorldLink: isWorldPortalRaw(pObj),
    };
    allEdges.push(edge);
    if (!adjByKey.has(fromKey)) adjByKey.set(fromKey, []);
    if (!adjByKey.has(toKey)) adjByKey.set(toKey, []);
    adjByKey.get(fromKey)!.push(edge);
    adjByKey.get(toKey)!.push(edge);
  }

  // Prefer normal road links before world bridge links on every hop
  for (const edges of adjByKey.values()) {
    edges.sort((a, b) => Number(a.isWorldLink) - Number(b.isWorldLink));
  }

  const addedZones: Record<string, unknown>[] = [];
  const addedZoneNames: string[] = [];
  const addedPortals: Record<string, unknown>[] = [];
  const nextMergedKeys = new Set<string>(room.systemMergedZoneKeys);
  let liveBridgeCount = countWorldBridgePortals(room.portals);
  let maxHopsUsed = 0;
  let skippedByHopLimit = 0;
  let skippedByBridgeLimit = 0;

  // Anti-crawl invariant: depth=0 anchors ONLY on the team's own scouted zones
  // (never on previously Jump-Merged server maps). Otherwise repeated clicks could
  // crawl hop-by-hop across the entire server map.
  const initialOwnKeys = Array.from(roomZoneByKey.keys()).filter((k) => !nextMergedKeys.has(k));
  const queue: Array<{ key: string; depth: number }> = initialOwnKeys.map((key) => ({
    key,
    depth: 0,
  }));
  const visited = new Set<string>(initialOwnKeys);
  let childCounter = 0;

  while (queue.length > 0 && addedZones.length < maxToAdd) {
    const { key: anchorKey, depth } = queue.shift()!;
    const anchorInfo = roomZoneByKey.get(anchorKey);
    const edges = adjByKey.get(anchorKey) ?? [];
    for (const edge of edges) {
      if (addedZones.length >= maxToAdd) break;
      const nextKey = edge.fromKey === anchorKey ? edge.toKey : edge.fromKey;
      const nextSrc = edge.fromKey === anchorKey ? edge.toSrc : edge.fromSrc;
      const alreadyInRoom = roomZoneByKey.has(nextKey);
      const nextDepth = depth + 1;

      if (alreadyInRoom) {
        // Traverse through already-merged zones at their true shortest hop distance
        // from the team's own zones (never resetting depth to 0).
        if (!visited.has(nextKey) && nextDepth <= maxHops) {
          visited.add(nextKey);
          queue.push({ key: nextKey, depth: nextDepth });
        }
        continue;
      }

      if (depth >= maxHops) {
        if (!visited.has(nextKey)) {
          skippedByHopLimit += 1;
          visited.add(nextKey);
        }
        continue;
      }
      if (edge.isWorldLink && liveBridgeCount >= room.rules.maxWorldBridgeLinks) {
        skippedByBridgeLimit += 1;
        continue;
      }

      if (room.deletedZones[nextKey]) {
        if (respectDeleted) continue;
        delete room.deletedZones[nextKey];
      }
      childCounter += 1;
      maxHopsUsed = Math.max(maxHopsUsed, nextDepth);
      const ring = Math.floor((childCounter - 1) / 6) + 1;
      const angle = ((childCounter - 1) * 1.05) % (Math.PI * 2);
      const newId = `room-m-${crypto.randomBytes(4).toString('hex')}`;
      const clonedZone = sanitizeZoneForRoomMerge(
        nextSrc,
        newId,
        Math.round((anchorInfo?.x ?? 0) + Math.cos(angle) * (310 + ring * 70)),
        Math.round((anchorInfo?.y ?? 0) + Math.sin(angle) * (210 + ring * 55)),
        sourceTag
      );
      addedZones.push(clonedZone);
      addedZoneNames.push(String(clonedZone.name ?? nextKey));
      roomZoneByKey.set(nextKey, {
        id: newId,
        x: Number(clonedZone.x),
        y: Number(clonedZone.y),
        name: String(clonedZone.name ?? ''),
      });
      nextMergedKeys.add(nextKey);
      if (!visited.has(nextKey)) {
        visited.add(nextKey);
        queue.push({ key: nextKey, depth: nextDepth });
      }
      if (edge.isWorldLink) liveBridgeCount += 1;
    }
  }

  // Add connecting portals between zones now inside the room (road links first)
  const orderedEdges = [...allEdges].sort((a, b) => Number(a.isWorldLink) - Number(b.isWorldLink));
  for (const edge of orderedEdges) {
    if (existingPortalPairs.has(edge.pairKey)) continue;
    if (respectDeleted && room.deletedPortals[edge.pairKey]) continue;
    const fromInfo = roomZoneByKey.get(edge.fromKey);
    const toInfo = roomZoneByKey.get(edge.toKey);
    if (!fromInfo || !toInfo || fromInfo.id === toInfo.id) continue;
    if (
      edge.isWorldLink &&
      countWorldBridgePortals([...room.portals, ...addedPortals]) >= room.rules.maxWorldBridgeLinks
    ) {
      continue;
    }
    const clonedPortal = sanitizePortalForRoomMerge(
      edge.portal,
      `room-p-${crypto.randomBytes(4).toString('hex')}`,
      fromInfo.id,
      toInfo.id,
      sourceTag,
      nowMs
    );
    addedPortals.push(clonedPortal);
    existingPortalPairs.add(edge.pairKey);
  }

  if (addedZones.length > 0 || addedPortals.length > 0) {
    room.zones = [...room.zones, ...addedZones].slice(0, MAX_ROOM_ZONES);
    room.portals = [...room.portals, ...addedPortals].slice(0, MAX_ROOM_PORTALS);
    room.systemMergedZoneKeys = Array.from(nextMergedKeys);
    room.updatedAtMs = nowMs;
    room.lastActivityAtMs = nowMs;
    room.version += 1;
    // Mark this version as already synced so server-supplied help maps aren't echoed back into liveMirrorState.
    lastSyncedRoomVersionByCode.set(room.code, room.version);
    room.lastMirroredVersion = room.version;
    persistRoomsStore();
    broadcastRoomState(room);
  }

  const remainingQuota = Math.max(0, room.rules.maxMergedMaps - room.systemMergedZoneKeys.length);
  return {
    addedZones: addedZones.length,
    addedPortals: addedPortals.length,
    newZoneNames: addedZoneNames,
    remainingQuota,
    maxHopsUsed,
    skippedByHopLimit,
    skippedByBridgeLimit,
  };
}

function tryAutoExpandRoomFromServer(room: RoomRecord): RoomHelpExpansionResult | null {
  if (!room.rules.allowSystemMergeHelp || room.zones.length === 0) return null;
  const remainingQuota = Math.max(0, room.rules.maxMergedMaps - room.systemMergedZoneKeys.length);
  if (remainingQuota <= 0) return null;
  const result = expandRoomWithConnectedServerMaps(
    room,
    remainingQuota,
    'server-merge-help',
    room.rules.maxMergeHops ?? 2,
    true
  );
  if (result.addedZones > 0 || result.addedPortals > 0) {
    recordServerLog(
      'info',
      'sync',
      `Auto-merged +${result.addedZones} map${result.addedZones === 1 ? '' : 's'} & +${result.addedPortals} link${result.addedPortals === 1 ? '' : 's'} into room ${room.code} (v${room.version}, ≤${room.rules.maxMergeHops ?? 2}j).`
    );
  }
  return result;
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', isProduction ? 1 : true);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' https://apis.google.com https://www.gstatic.com",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' data: blob: https:",
          "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com",
          "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'self' https://*.google.com https://*.ai.studio",
        ].join('; ')
      );
    }
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      (req.path.startsWith('/api/rooms/admin/') || req.path.startsWith('/api/mirror/'))
    ) {
      const origin = String(req.headers.origin ?? '').trim();
      if (origin) {
        let originHost = '';
        try {
          originHost = normalizeHostCandidate(new URL(origin).host);
        } catch {
          originHost = '';
        }
        const effectiveHost = normalizeHostCandidate(
          String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0] ?? ''
        );
        if (!originHost || !effectiveHost || originHost !== effectiveHost) {
          recordServerLog('warn', 'security', `Blocked cross-origin admin mutation ${req.method} ${req.path}.`);
          res.status(403).json({ error: 'Forbidden.' });
          return;
        }
      }
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const onlineClients = getOnlineMirrorClientCount();
    const roomClientsOnline = getTotalConnectedRoomClients();
    res.json({
      ok: true,
      serverBootId: SERVER_BOOT_ID,
      mapsLoaded: cachedMaps.length,
      mirrorClients: onlineClients,
      mirrorPeerCount: liveMirrorState.peers.length,
      mirrorVersion: liveMirrorState.version,
      roomCount: roomsByCode.size,
      roomClientsOnline,
    });
  });

  function normalizeHostCandidate(raw: string): string {
    const trimmed = String(raw || '').trim().toLowerCase();
    if (!trimmed) return '';
    const withoutScheme = trimmed.replace(/^https?:\/\//, '').split('/')[0] ?? '';
    return withoutScheme.split(':')[0]?.trim() ?? '';
  }

  function getAllowedAdminHosts(): Set<string> {
    const allowed = new Set<string>();
    const envHosts = String(process.env.ADMIN_ALLOWED_HOST ?? '').split(',');
    for (const part of envHosts) {
      const normalized = normalizeHostCandidate(part);
      if (normalized && !normalized.startsWith('ais-pre-')) {
        allowed.add(normalized);
      }
    }
    const renderHost = normalizeHostCandidate(String(process.env.RENDER_EXTERNAL_HOSTNAME ?? ''));
    if (renderHost && !renderHost.startsWith('ais-pre-')) {
      allowed.add(renderHost);
    }
    return allowed;
  }

  function isDevAdminHostRequest(req: express.Request): boolean {
    const fwdHost = normalizeHostCandidate(String(req.headers['x-forwarded-host'] || '').split(',')[0] ?? '');
    const reqHost = normalizeHostCandidate(String(req.headers.host || '').split(',')[0] ?? '');
    if (fwdHost && fwdHost.startsWith('ais-pre-')) return false;
    if (reqHost && reqHost.startsWith('ais-pre-')) return false;
    const effective = fwdHost || reqHost;
    if (!effective) return false;
    if (effective === 'localhost' || effective === '127.0.0.1') {
      const sockAddr = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
      const isLoopbackReq = reqHost === 'localhost' || reqHost === '127.0.0.1';
      return isLoopbackReq || sockAddr === '127.0.0.1' || sockAddr === '::1';
    }
    if (effective.startsWith('ais-dev-')) {
      return true;
    }
    return getAllowedAdminHosts().has(effective);
  }

  function requireDevAdminHostOnly(req: express.Request, res: express.Response): boolean {
    if (isDevAdminHostRequest(req)) return true;
    const host = String(req.headers.host ?? 'unknown').slice(0, 80);
    recordServerLog('warn', 'security', `Blocked ${req.method} ${req.path} from public host (${host}).`);
    res.status(403).json({
      error: 'Forbidden.',
    });
    return false;
  }

  function requireAdminMirrorAccess(req: express.Request, res: express.Response): boolean {
    if (!isDevAdminHostRequest(req)) {
      const host = String(req.headers.host ?? 'unknown').slice(0, 80);
      recordServerLog('warn', 'security', `Blocked mirror ${req.method} ${req.path} from public host (${host}).`);
      res.status(403).json({
        error: 'Forbidden.',
      });
      return false;
    }
    const bearer = extractBearerToken(req);
    const queryTok = String(req.query.token ?? '').trim();
    if (isValidAdminToken(bearer || queryTok)) return true;
    recordServerLog('warn', 'security', `Unauthorized mirror ${req.method} ${req.path}.`);
    res.status(401).json({
      error: 'Unauthorized.',
    });
    return false;
  }

  function ensureActiveRoomsSyncedToMirror() {
    evictStaleEmptyRooms(false);
    const nowMs = Date.now();
    for (const room of roomsByCode.values()) {
      if (room.zones.length === 0 && room.portals.length === 0) continue;
      const peer = peersByClient.get(`room:${room.code}`.slice(0, 64));
      const syncedVersion = lastSyncedRoomVersionByCode.get(room.code) ?? room.lastMirroredVersion;
      if (syncedVersion !== undefined && lastSyncedRoomVersionByCode.get(room.code) === undefined) {
        lastSyncedRoomVersionByCode.set(room.code, syncedVersion);
      }
      if (!peer || syncedVersion !== room.version) {
        syncRoomIntoServerMirror(room, nowMs);
      }
    }
  }

  app.get('/api/mirror/state', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    ensureActiveRoomsSyncedToMirror();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, state: getLiveMirrorPayload() });
  });

  app.post('/api/mirror/leave', (req, res) => {
    const bearer = extractBearerToken(req);
    const queryTok = String(req.query.token ?? '').trim();
    if (!isDevAdminHostRequest(req) || !isValidAdminToken(bearer || queryTok)) {
      res.json({ ok: true });
      return;
    }
    const clientId = String(req.query.clientId ?? '').trim().slice(0, 64);
    let removed = false;
    if (clientId) {
      for (const [sseRes, cid] of Array.from(mirrorSseClients.entries())) {
        if (cid === clientId) {
          mirrorSseClients.delete(sseRes);
          try {
            sseRes.end();
          } catch {
            // Ignore closed socket
          }
          removed = true;
        }
      }
    }
    if (removed) {
      broadcastMirrorOnline();
    }
    res.json({ ok: true, onlineClients: getOnlineMirrorClientCount() });
  });

  app.post('/api/mirror/push', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    const body = (req.body ?? {}) as {
      sourceClientId?: string;
      zones?: unknown[];
      portals?: unknown[];
      updatedAtMs?: number;
      deletedZones?: Record<string, number>;
      deletedPortals?: Record<string, number>;
      clearedZones?: string[];
      clearedPortals?: string[];
    };
    if (!Array.isArray(body.zones) || !Array.isArray(body.portals)) {
      res.status(400).json({ error: 'Mirror payload must include zones[] and portals[].' });
      return;
    }

    const nowMs = Date.now();
    const clientId = String(body.sourceClientId ?? '').trim().slice(0, 64) || 'default-peer';
    const stampRaw =
      typeof body.updatedAtMs === 'number' && Number.isFinite(body.updatedAtMs)
        ? body.updatedAtMs
        : nowMs;
    const stamp = Math.min(stampRaw, nowMs + 5000);
    if (liveMirrorState.resetAtMs && stamp < liveMirrorState.resetAtMs) {
      res.json({
        ok: true,
        staleIgnored: true,
        version: liveMirrorState.version,
        resetAtMs: liveMirrorState.resetAtMs,
        peerCount: liveMirrorState.peers.length,
        onlineClients: getOnlineMirrorClientCount(),
      });
      return;
    }
    const zones = body.zones.slice(0, MAX_MIRROR_ZONES);
    const portals = pruneExpiredPortalsRaw(body.portals, nowMs);

    // Merge server tombstones: apply explicit clears (new add / undo) first, then newer deletes
    const nextDeletedZones = sanitizeTombstoneMap(liveMirrorState.deletedZones, nowMs);
    const nextDeletedPortals = sanitizeTombstoneMap(liveMirrorState.deletedPortals, nowMs);
    if (Array.isArray(body.clearedZones)) {
      for (const ck of body.clearedZones) {
        if (typeof ck === 'string' && ck) {
          delete nextDeletedZones[ck];
        }
      }
    }
    if (Array.isArray(body.clearedPortals)) {
      for (const cp of body.clearedPortals) {
        if (typeof cp === 'string' && cp) {
          delete nextDeletedPortals[cp];
        }
      }
    }
    const incomingDeletedZones = sanitizeTombstoneMap(body.deletedZones, nowMs);
    for (const [k, ts] of Object.entries(incomingDeletedZones)) {
      if ((nextDeletedZones[k] ?? 0) < ts) {
        nextDeletedZones[k] = ts;
      }
    }
    const incomingDeletedPortals = sanitizeTombstoneMap(body.deletedPortals, nowMs);
    for (const [k, ts] of Object.entries(incomingDeletedPortals)) {
      if ((nextDeletedPortals[k] ?? 0) < ts) {
        nextDeletedPortals[k] = ts;
      }
    }

    if (zones.length === 0 && portals.length === 0) {
      recordMirrorSnapshot('Before admin empty push', true);
    } else {
      recordMirrorSnapshot(`Before admin push (${clientId})`, false);
    }

    peersByClient.set(clientId, {
      clientId,
      updatedAtMs: stamp,
      zones,
      portals,
    });
    const sortedPeers = rebuildSortedPeers(nowMs);

    liveMirrorState = {
      version: liveMirrorState.version + 1,
      updatedAtMs: stamp,
      sourceClientId: clientId,
      zones,
      portals,
      peers: sortedPeers,
      deletedZones: nextDeletedZones,
      deletedPortals: nextDeletedPortals,
      resetAtMs: liveMirrorState.resetAtMs,
    };
    persistLiveMirrorState();
    broadcastMirrorState();
    if (!clientId.startsWith('room:')) {
      const syncedRooms = syncServerUpdatesIntoActiveRooms(zones, portals, nowMs);
      const isEmptyAdminPush = zones.length === 0 && portals.length === 0;
      recordServerLog(
        'info',
        'sync',
        isEmptyAdminPush
          ? `Admin mirror push v${liveMirrorState.version} from ${clientId} (0z, 0p — empty canvas, active rooms preserved).`
          : `Mirror push v${liveMirrorState.version} from ${clientId} (${zones.length}z, ${portals.length}p, updated ${syncedRooms} room${syncedRooms === 1 ? '' : 's'}).`
      );
    }
    res.json({
      ok: true,
      version: liveMirrorState.version,
      peerCount: sortedPeers.length,
      onlineClients: getOnlineMirrorClientCount(),
    });
  });

  app.get('/api/mirror/snapshots', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      rules: mirrorRules,
      snapshots: mirrorSnapshots.map(summarizeMirrorSnapshot),
    });
  });

  app.post('/api/mirror/snapshots', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    const rawLabel = String((req.body as { label?: unknown } | undefined)?.label ?? '').trim();
    const snap = recordMirrorSnapshot(rawLabel || 'Manual restore point', true);
    if (snap) {
      recordServerLog('info', 'server', `Saved restore point v${snap.version} ("${snap.reason}").`);
    }
    res.json({
      ok: true,
      snapshot: snap ? summarizeMirrorSnapshot(snap) : null,
      snapshots: mirrorSnapshots.map(summarizeMirrorSnapshot),
    });
  });

  app.post('/api/mirror/snapshots/:id/restore', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    const id = String(req.params.id ?? '').trim();
    const target = mirrorSnapshots.find((s) => s.id === id);
    if (!target) {
      res.status(404).json({ error: 'Restore point not found.' });
      return;
    }
    const nowMs = Date.now();
    // Always preserve current state before rolling back so even a restore is reversible
    recordMirrorSnapshot(`Before restore to v${target.version}`, true);

    const restored = cloneLiveMirrorState(target.state);
    peersByClient.clear();
    for (const p of restored.peers ?? []) {
      if (p && typeof p.clientId === 'string' && p.clientId) {
        peersByClient.set(p.clientId, {
          clientId: p.clientId,
          updatedAtMs: Math.max(nowMs - 1, Number(p.updatedAtMs ?? nowMs)),
          zones: Array.isArray(p.zones) ? p.zones : [],
          portals: Array.isArray(p.portals) ? pruneExpiredPortalsRaw(p.portals, nowMs) : [],
        });
      }
    }
    const sortedPeers = rebuildSortedPeers(nowMs);
    // Mark current active room versions as already mirrored so unchanged rooms do not immediately overwrite the restore
    for (const room of roomsByCode.values()) {
      lastSyncedRoomVersionByCode.set(room.code, room.version);
      room.lastMirroredVersion = room.version;
    }
    schedulePersistRoomsStore();

    liveMirrorState = {
      version: liveMirrorState.version + 1,
      updatedAtMs: nowMs,
      sourceClientId: 'server-restore',
      zones: restored.zones ?? [],
      portals: pruneExpiredPortalsRaw(restored.portals ?? [], nowMs),
      peers: sortedPeers,
      deletedZones: sanitizeTombstoneMap(restored.deletedZones, nowMs),
      deletedPortals: sanitizeTombstoneMap(restored.deletedPortals, nowMs),
      resetAtMs: nowMs,
    };
    persistLiveMirrorState();
    broadcastMirrorState();
    recordServerLog(
      'info',
      'server',
      `Restored server mirror to v${target.version} ("${target.reason}") -> new v${liveMirrorState.version}.`
    );
    res.json({
      ok: true,
      restoredFromVersion: target.version,
      state: getLiveMirrorPayload(),
      snapshots: mirrorSnapshots.map(summarizeMirrorSnapshot),
    });
  });

  app.patch('/api/mirror/rules', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    mirrorRules = normalizeMirrorRules((req.body ?? {}) as Record<string, unknown>, mirrorRules);
    persistMirrorSnapshotsFile();
    recordServerLog(
      'info',
      'server',
      `Updated protection rules (autoMerge=${mirrorRules.allowClientUpdates ? 'ON' : 'PAUSED'}, autoSnap=${mirrorRules.autoSnapshotOnChange ? 'ON' : 'OFF'}, maxLinkH=${mirrorRules.maxPortalExpiryHours}h, maxLinksPerZone=${mirrorRules.maxLinksPerZone}, shrinkGuard=${mirrorRules.protectMassShrinkPct}%, pushLimit=${mirrorRules.rateLimitPushesPer5s}/5s).`
    );
    res.json({ ok: true, rules: mirrorRules });
  });

  app.post('/api/mirror/reset', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    const body = (req.body ?? {}) as {
      sourceClientId?: string;
      zones?: unknown[];
      portals?: unknown[];
      resetRooms?: boolean;
    };
    const nowMs = Date.now();
    recordMirrorSnapshot('Before server reset', true);
    const clientId = String(body.sourceClientId ?? '').trim().slice(0, 64) || 'default-peer';
    const zones = Array.isArray(body.zones) ? body.zones.slice(0, MAX_MIRROR_ZONES) : [];
    const portals = Array.isArray(body.portals) ? pruneExpiredPortalsRaw(body.portals, nowMs) : [];

    peersByClient.clear();
    peersByClient.set(clientId, {
      clientId,
      updatedAtMs: nowMs,
      zones,
      portals,
    });

    liveMirrorState = {
      version: liveMirrorState.version + 1,
      updatedAtMs: nowMs,
      sourceClientId: clientId,
      zones,
      portals,
      peers: [peersByClient.get(clientId)!],
      deletedZones: {},
      deletedPortals: {},
      resetAtMs: nowMs,
    };
    persistLiveMirrorState();
    broadcastMirrorState();

    let resetRoomCount = 0;
    if (body.resetRooms) {
      for (const room of roomsByCode.values()) {
        room.zones = [];
        room.portals = [];
        room.deletedZones = {};
        room.deletedPortals = {};
        room.systemMergedZoneKeys = [];
        room.resetAtMs = nowMs;
        room.updatedAtMs = nowMs;
        room.lastActivityAtMs = nowMs;
        room.version += 1;
        lastSyncedRoomVersionByCode.set(room.code, room.version);
        room.lastMirroredVersion = room.version;
        broadcastRoomState(room);
        resetRoomCount += 1;
      }
      if (resetRoomCount > 0) {
        persistRoomsStore();
      }
    }

    recordServerLog(
      'warn',
      'server',
      `Server mirror reset to clean state v${liveMirrorState.version}${resetRoomCount > 0 ? ` (cleared ${resetRoomCount} active room${resetRoomCount === 1 ? '' : 's'})` : ''}.`
    );
    broadcastMirrorOnline();

    res.json({
      ok: true,
      version: liveMirrorState.version,
      resetAtMs: nowMs,
      resetRoomCount,
      onlineClients: getOnlineMirrorClientCount(),
    });
  });

  app.post('/api/mirror/clear-tombstones', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    const nowMs = Date.now();
    recordMirrorSnapshot('Before Force Pull All', true);
    const clearedZoneCount = Object.keys(liveMirrorState.deletedZones ?? {}).length;
    const clearedPortalCount = Object.keys(liveMirrorState.deletedPortals ?? {}).length;
    liveMirrorState = {
      ...liveMirrorState,
      version: liveMirrorState.version + 1,
      updatedAtMs: nowMs,
      deletedZones: {},
      deletedPortals: {},
    };
    let syncedRooms = 0;
    for (const room of roomsByCode.values()) {
      if (syncRoomIntoServerMirror(room, nowMs)) {
        syncedRooms += 1;
      }
    }
    liveMirrorState = {
      ...liveMirrorState,
      version: liveMirrorState.version + 1,
      updatedAtMs: nowMs,
      peers: rebuildSortedPeers(nowMs),
      deletedZones: {},
      deletedPortals: {},
    };
    persistLiveMirrorState();
    broadcastMirrorState();
    recordServerLog(
      'info',
      'sync',
      `Force Pull cleared ${clearedZoneCount} zone & ${clearedPortalCount} portal delete marker(s), re-synced ${syncedRooms} active room(s).`
    );
    res.json({
      ok: true,
      clearedZoneCount,
      clearedPortalCount,
      syncedRooms,
      state: getLiveMirrorPayload(),
    });
  });

  app.get('/api/mirror/events', (req, res) => {
    if (!requireAdminMirrorAccess(req, res)) return;
    const clientId = String(req.query.clientId ?? '').trim().slice(0, 64);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    if (clientId) {
      for (const [oldRes, cid] of Array.from(mirrorSseClients.entries())) {
        if (cid === clientId && oldRes !== res) {
          mirrorSseClients.delete(oldRes);
          try {
            oldRes.end();
          } catch {
            // Ignore closed socket
          }
        }
      }
    }

    mirrorSseClients.set(res, clientId);
    ensureActiveRoomsSyncedToMirror();
    res.write(`event: mirror\ndata: ${JSON.stringify(getLiveMirrorPayload())}\n\n`);
    broadcastMirrorOnline(res);

    const keepAliveTimer = setInterval(() => {
      try {
        if (res.destroyed || res.writableEnded) {
          throw new Error('closed');
        }
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveTimer);
        if (mirrorSseClients.delete(res)) {
          broadcastMirrorOnline();
        }
      }
    }, 10_000);

    res.on('close', () => {
      clearInterval(keepAliveTimer);
      if (mirrorSseClients.delete(res)) {
        broadcastMirrorOnline();
      }
    });
  });

  // =========================================================================
  // Multi-Room Team Engine (Server-Controlled Rules, Unique Codes, Jump Merge)
  // =========================================================================

  app.get('/api/rooms/admin/status', (req, res) => {
    if (!isDevAdminHostRequest(req)) {
      res.json({
        ok: true,
        configured: true,
        claimed: true,
        authenticated: false,
        restricted: true,
      });
      return;
    }
    const auth = getRoomAdminAuthStatus(req, true);
    if (!auth.authenticated) {
      res.json({
        ok: true,
        configured: auth.configured,
        claimed: auth.claimed,
        authenticated: false,
        restricted: false,
      });
      return;
    }
    res.json({
      ok: true,
      ...auth,
      defaultRules: roomsStore.defaultRules,
      roomClientsOnline: getTotalConnectedRoomClients(),
      roomCount: roomsByCode.size,
    });
  });

  app.post('/api/rooms/admin/claim', (req, res) => {
    if (!requireDevAdminHostOnly(req, res)) return;
    const lock = checkSecurityLockout('admin-auth', req);
    if (lock.locked) {
      sendLockoutResponse(res, lock.retryAfterSec, lock.lockedUntilMs, lock.strikes);
      return;
    }
    const ipKey = `admin-claim:${getClientIpKey(req)}`;
    if (!checkRateLimit(ipKey, 10, 60_000)) {
      recordServerLog('warn', 'auth', 'Rate-limited admin claim attempt.');
      res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
      return;
    }
    if (getConfiguredAdminPasscode() || roomsStore.adminAuth) {
      const fail = recordBadSecurityAttempt('admin-auth', req, 'Duplicate admin claim');
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      recordServerLog('warn', 'auth', 'Rejected duplicate admin claim attempt.');
      res.status(409).json({
        error: 'Authentication failed.',
      });
      return;
    }
    const password = String((req.body as { password?: unknown } | undefined)?.password ?? '');
    if (password.length < 12 || password.length > 1024) {
      const fail = recordBadSecurityAttempt('admin-auth', req, 'Invalid claim length');
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      recordServerLog('warn', 'auth', `Rejected admin claim (invalid length ${password.length}).`);
      res.status(400).json({ error: 'Room not found or already closed because everyone disconnected.' });
      return;
    }
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashAdminPassword(password, saltHex);
    roomsStore.adminAuth = { saltHex, hashHex };
    persistRoomsStore();
    clearSecurityAttempts('admin-auth', req);
    const token = issueAdminToken();
    recordServerLog('info', 'auth', 'Admin password claimed and session started.');
    res.json({ ok: true, token, defaultRules: roomsStore.defaultRules });
  });

  app.post('/api/rooms/admin/login', (req, res) => {
    if (!requireDevAdminHostOnly(req, res)) return;
    const lock = checkSecurityLockout('admin-auth', req);
    if (lock.locked) {
      sendLockoutResponse(res, lock.retryAfterSec, lock.lockedUntilMs, lock.strikes);
      return;
    }
    const ipKey = `admin-login:${getClientIpKey(req)}`;
    if (!checkRateLimit(ipKey, 10, 60_000)) {
      recordServerLog('warn', 'auth', 'Rate-limited admin login attempt.');
      res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
      return;
    }
    if (!checkRateLimit('admin-login-global-attempts', 30, 10 * 60_000)) {
      recordServerLog('warn', 'auth', 'Global admin login rate limit triggered.');
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
      return;
    }
    const password = String((req.body as { password?: unknown } | undefined)?.password ?? '');
    if (!password || password.length > 1024 || !verifyAdminPassword(password)) {
      const fail = recordBadSecurityAttempt('admin-auth', req, 'Bad admin login');
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      recordServerLog('warn', 'auth', `Failed admin login attempt (${fail.attemptsLeft} left before restriction).`);
      res.status(401).json({ error: 'Authentication failed.' });
      return;
    }
    clearSecurityAttempts('admin-auth', req);
    const token = issueAdminToken();
    recordServerLog('info', 'auth', 'Admin signed in.');
    res.json({ ok: true, token, defaultRules: roomsStore.defaultRules });
  });

  app.post('/api/rooms/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token && adminSessions.delete(hashSessionToken(token))) {
      persistRoomsStore();
      recordServerLog('info', 'auth', 'Admin signed out.');
    }
    res.json({ ok: true });
  });

  app.get('/api/rooms/admin/logs', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    res.setHeader('Cache-Control', 'no-store');
    const scopeFilter = String(req.query.scope ?? '').trim().toLowerCase();
    const items =
      scopeFilter && scopeFilter !== 'all'
        ? serverLogs.filter((l) => l.scope === scopeFilter)
        : serverLogs;
    res.json({
      ok: true,
      serverBootId: SERVER_BOOT_ID,
      uptimeSec: Math.max(0, Math.round((Date.now() - serverStartedAtMs) / 1000)),
      roomCount: roomsByCode.size,
      roomClientsOnline: getTotalConnectedRoomClients(),
      mirrorVersion: liveMirrorState.version,
      mirrorPeerCount: liveMirrorState.peers.length,
      logs: items.slice(-120).reverse(),
    });
  });

  app.post('/api/rooms/admin/logs/clear', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    serverLogs.length = 0;
    recordServerLog('info', 'server', 'Server logs cleared by admin.');
    res.json({ ok: true });
  });

  app.post('/api/rooms/admin/clean-empty', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    let cleaned = evictStaleEmptyRooms(false);
    for (const [code] of Array.from(roomsByCode.entries())) {
      if (countDistinctRoomMembers(code) === 0) {
        deleteRoomCompletely(code);
        cleaned += 1;
      }
    }
    if (cleaned > 0) {
      schedulePersistRoomsStore();
      recordServerLog('info', 'room', `Cleaned ${cleaned} empty room${cleaned === 1 ? '' : 's'} (admin).`);
      broadcastMirrorOnline();
    }
    res.json({ ok: true, cleaned, remaining: roomsByCode.size });
  });

  app.get('/api/rooms/admin/lockouts', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    res.setHeader('Cache-Control', 'no-store');
    const nowMs = Date.now();
    const active = Array.from(securityLockouts.values())
      .filter((r) => r.lockedUntilMs > nowMs)
      .sort((a, b) => b.lockedUntilMs - a.lockedUntilMs)
      .map((r) => ({
        key: r.key,
        scope: r.scope,
        ip: r.ip,
        failedAttempts: r.failedAttempts,
        strikes: r.strikes,
        lockedUntilMs: r.lockedUntilMs,
        retryAfterSec: Math.max(1, Math.ceil((r.lockedUntilMs - nowMs) / 1000)),
        lastReason: r.lastReason,
      }));
    res.json({ ok: true, lockouts: active });
  });

  app.delete('/api/rooms/admin/lockouts', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const key = String(req.query.key ?? '').trim();
    if (key) {
      const removed = securityLockouts.delete(key);
      if (removed) {
        persistSecurityLockouts();
        recordServerLog('info', 'security', `Cleared restriction lock for ${key} (admin).`);
      }
      res.json({ ok: true, cleared: removed ? 1 : 0 });
      return;
    }
    const nowMs = Date.now();
    let cleared = 0;
    for (const [k, rec] of Array.from(securityLockouts.entries())) {
      if (rec.lockedUntilMs > nowMs || rec.failedAttempts > 0) {
        securityLockouts.delete(k);
        cleared += 1;
      }
    }
    persistSecurityLockouts();
    if (cleared > 0) {
      recordServerLog('info', 'security', `Cleared ${cleared} security restriction(s) (admin).`);
    }
    res.json({ ok: true, cleared });
  });

  app.get('/api/rooms/admin/list', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    ensureActiveRoomsSyncedToMirror();
    const rooms = Array.from(roomsByCode.values())
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .map((room) => buildRoomAdminSummary(room));
    const totalRoomClients = rooms.reduce((acc, r) => acc + r.onlineCount, 0);
    res.json({
      ok: true,
      defaultRules: roomsStore.defaultRules,
      rooms,
      totalRoomClients,
      maxRooms: MAX_ROOMS,
      serverMapCount: collectServerPool().zones.length,
    });
  });

  app.patch('/api/rooms/admin/defaults', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const applyToActive = Boolean(body.applyToActive);
    roomsStore.defaultRules = normalizeRoomRules(body, roomsStore.defaultRules);
    let updatedCount = 0;
    if (applyToActive) {
      const nowMs = Date.now();
      for (const room of roomsByCode.values()) {
        room.rules = {
          ...roomsStore.defaultRules,
          locked: room.rules.locked,
        };
        room.updatedAtMs = nowMs;
        room.lastActivityAtMs = nowMs;
        room.version += 1;
        broadcastRoomState(room);
        tryAutoExpandRoomFromServer(room);
        updatedCount += 1;
      }
    }
    persistRoomsStore();
    res.json({ ok: true, defaultRules: roomsStore.defaultRules, updatedCount });
  });

  app.get('/api/rooms/admin/:code/inspect', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json({
      ok: true,
      summary: buildRoomAdminSummary(room),
      state: buildRoomPublicState(room, { includeTeamAttribution: true }),
    });
  });

  app.patch('/api/rooms/admin/:code/rules', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const nowMs = Date.now();
    room.rules = normalizeRoomRules(req.body, room.rules);
    room.updatedAtMs = nowMs;
    room.lastActivityAtMs = nowMs;
    room.version += 1;
    persistRoomsStore();
    broadcastRoomState(room);
    tryAutoExpandRoomFromServer(room);
    broadcastMirrorOnline();
    res.json({
      ok: true,
      summary: buildRoomAdminSummary(room),
      state: buildRoomPublicState(room, { includeTeamAttribution: true }),
    });
  });

  app.post('/api/rooms/admin/:code/reset', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const nowMs = Date.now();
    room.zones = createStarterRoomZones(nowMs);
    room.portals = [];
    room.deletedZones = {};
    room.deletedPortals = {};
    room.systemMergedZoneKeys = [];
    room.resetAtMs = nowMs;
    room.updatedAtMs = nowMs;
    room.lastActivityAtMs = nowMs;
    room.version += 1;
    lastSyncedRoomVersionByCode.set(room.code, room.version);
    room.lastMirroredVersion = room.version;
    persistRoomsStore();
    broadcastRoomState(room);
    res.json({
      ok: true,
      summary: buildRoomAdminSummary(room),
      state: buildRoomPublicState(room, { includeTeamAttribution: true }),
    });
  });

  app.post('/api/rooms/:code/reset', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const token = extractRoomMemberToken(req);
    const memberRec = verifyRoomMemberToken(code, token);
    if (!memberRec) {
      res.status(401).json({
        error: 'Join this room with its code before clearing jumps.',
        code: 'ROOM_SESSION_EXPIRED',
      });
      return;
    }
    if (room.creatorClientId && memberRec.clientId !== room.creatorClientId) {
      res.status(403).json({
        error: 'Only the room creator can clear all jumps in this room.',
        code: 'CREATOR_ONLY',
      });
      return;
    }
    const nowMs = Math.max(Date.now(), (room.resetAtMs ?? 0) + 1);
    room.zones = [];
    room.portals = [];
    room.deletedZones = {};
    room.deletedPortals = {};
    room.systemMergedZoneKeys = [];
    room.resetAtMs = nowMs;
    room.updatedAtMs = nowMs;
    room.lastActivityAtMs = nowMs;
    room.version += 1;
    lastSyncedRoomVersionByCode.set(room.code, room.version);
    room.lastMirroredVersion = room.version;
    persistRoomsStore();
    broadcastRoomState(room);
    recordServerLog('info', 'room', `Room ${room.code} cleared all jumps (v${room.version}).`);
    res.json({
      ok: true,
      resetAtMs: nowMs,
      state: buildRoomPublicState(room),
    });
  });

  app.post('/api/rooms/:code/kick', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const token = extractRoomMemberToken(req);
    const memberRec = verifyRoomMemberToken(code, token);
    if (!memberRec) {
      res.status(401).json({ error: 'Unauthorized room session.' });
      return;
    }
    if (!room.creatorClientId || memberRec.clientId !== room.creatorClientId) {
      res.status(403).json({ error: 'Only the room creator can remove teammates.' });
      return;
    }
    const targetClientId = String((req.body as { targetClientId?: unknown } | undefined)?.targetClientId ?? '').trim().slice(0, 64);
    if (!targetClientId || targetClientId === memberRec.clientId) {
      res.status(400).json({ error: 'Select another teammate to remove.' });
      return;
    }
    const disconnected = kickClientFromRoom(room, targetClientId, 'You were removed from this room by the room creator.');
    recordServerLog('warn', 'room', `Room ${code} creator removed member ${targetClientId} (${disconnected} socket closed).`);
    res.json({ ok: true, targetClientId, disconnected, state: buildRoomPublicState(room) });
  });

  app.post('/api/rooms/admin/:code/kick', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const targetClientId = String((req.body as { targetClientId?: unknown } | undefined)?.targetClientId ?? '').trim().slice(0, 64);
    if (!targetClientId) {
      res.status(400).json({ error: 'targetClientId is required.' });
      return;
    }
    const disconnected = kickClientFromRoom(room, targetClientId, 'You were removed from this room by the server admin.');
    recordServerLog('warn', 'room', `Server admin removed member ${targetClientId} from ${code} (${disconnected} socket closed).`);
    res.json({ ok: true, targetClientId, disconnected, room: buildRoomAdminSummary(room) });
  });

  app.delete('/api/rooms/admin/:code', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    closeAllRoomSse(code, 'Room was closed.');
    deleteRoomCompletely(code);
    persistRoomsStore();
    res.json({ ok: true, code });
  });

  app.post('/api/rooms/admin/:code/merge-to-server', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json({
      ok: true,
      code: room.code,
      name: room.name,
      zones: room.zones,
      portals: room.portals,
    });
  });

  app.post('/api/rooms/admin/:code/send-help', (req, res) => {
    if (!requireDevAdminHostOnly(req, res) || !requireRoomAdmin(req, res, true)) return;
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const body = (req.body ?? {}) as {
      count?: number;
      maxHops?: number;
      raiseLimitIfNeeded?: boolean;
    };
    const requested = clampInt(body.count, 10, 1, 100);
    const raiseLimitIfNeeded = Boolean(body.raiseLimitIfNeeded);
    const usedBefore = room.systemMergedZoneKeys.length;
    let remaining = Math.max(0, room.rules.maxMergedMaps - usedBefore);

    if (raiseLimitIfNeeded && remaining < requested) {
      room.rules = {
        ...room.rules,
        maxMergedMaps: Math.min(500, usedBefore + requested),
        allowSystemMergeHelp: true,
      };
      remaining = Math.max(0, room.rules.maxMergedMaps - usedBefore);
    }
    if (remaining <= 0) {
      res.status(400).json({
        error: `Room "${room.name}" is already at its merge limit (${usedBefore}/${room.rules.maxMergedMaps}). Enable "Raise limit" or increase Max Merge first.`,
        code: 'MERGE_QUOTA_REACHED',
      });
      return;
    }

    const toAdd = Math.min(requested, remaining);
    const hopOverride =
      typeof body.maxHops === 'number'
        ? clampInt(body.maxHops, room.rules.maxMergeHops ?? 2, 1, 100)
        : raiseLimitIfNeeded
        ? Math.max(room.rules.maxMergeHops ?? 2, 4)
        : room.rules.maxMergeHops ?? 2;
    const result = expandRoomWithConnectedServerMaps(room, toAdd, 'admin-send-help', hopOverride);
    if (result.addedZones === 0 && result.addedPortals === 0) {
      persistRoomsStore();
      broadcastRoomState(room);
      res.json({
        ok: true,
        ...result,
        summary: buildRoomAdminSummary(room),
        state: buildRoomPublicState(room, { includeTeamAttribution: true }),
        message:
          result.skippedByHopLimit > 0
            ? `No maps found within ${hopOverride} jump(s) (${result.skippedByHopLimit} further away). Raise Max Jumps to send deeper links.`
            : `No additional connected server maps found beyond what "${room.name}" already has.`,
      });
      return;
    }
    res.json({
      ok: true,
      ...result,
      summary: buildRoomAdminSummary(room),
      state: buildRoomPublicState(room, { includeTeamAttribution: true }),
      message: `Sent +${result.addedZones} connected map${result.addedZones === 1 ? '' : 's'} & +${result.addedPortals} link${result.addedPortals === 1 ? '' : 's'} (up to ${result.maxHopsUsed} jump${result.maxHopsUsed === 1 ? '' : 's'}) to "${room.name}" (${result.remainingQuota} left in limit).`,
    });
  });

  // Public Room Client Endpoints (strictly isolated per room code + per-room memberToken)

  app.post('/api/rooms/create', (req, res) => {
    const body = (req.body ?? {}) as {
      name?: string;
      clientId?: string;
      passcode?: string;
    };
    const bearer = extractBearerToken(req);
    if (bearer && isValidAdminToken(bearer)) {
      res.status(403).json({
        error: 'Rooms can only be created from the client user side, not the server admin side.',
      });
      return;
    }
    const creatorClientId = String(body.clientId ?? '').trim().slice(0, 64);
    if (!creatorClientId) {
      res.status(400).json({ error: 'Client ID is required to create a room.' });
      return;
    }
    const clientIp = getClientIpKey(req);
    const ipKey = `room-create:${clientIp}`;
    if (!checkRateLimit(ipKey, 10, 60_000)) {
      res.status(429).json({ error: 'Too many rooms created recently. Please wait a minute.' });
      return;
    }
    if (findOtherActiveRoomForIp(clientIp)) {
      res.status(409).json({
        error: 'Your IP is already connected to another room. Leave that room first before creating a new one.',
        code: 'IP_ALREADY_IN_ROOM',
      });
      return;
    }
    if (roomsByCode.size >= MAX_ROOMS) {
      evictStaleEmptyRooms(true);
    }
    if (roomsByCode.size >= MAX_ROOMS) {
      res.status(429).json({ error: 'Server is full (maximum active rooms reached). Try again shortly.' });
      return;
    }
    const nowMs = Date.now();
    const code = generateUniqueRoomCode();
    const rawName = String(body.name ?? '').trim().slice(0, 48);
    const name = rawName || `Team ${code.slice(-4)}`;
    // All rooms are created by client users under server-managed default rules and auto-close when empty.
    const rules = { ...roomsStore.defaultRules, locked: false };
    const room: RoomRecord = {
      code,
      name,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      lastActivityAtMs: nowMs,
      version: 1,
      rules,
      zones: createStarterRoomZones(nowMs),
      portals: [],
      deletedZones: {},
      deletedPortals: {},
      systemMergedZoneKeys: [],
      ephemeral: true,
      hadConnectedMember: false,
      emptySinceMs: nowMs,
      creatorClientId,
    };
    roomsByCode.set(code, room);
    scheduleEphemeralRoomCleanup(room, NEW_ROOM_JOIN_GRACE_MS);
    const memberToken = issueRoomMemberToken(code, creatorClientId);
    persistRoomsStore();
    recordServerLog('info', 'room', `Created room ${code} ("${room.name}") [active: ${roomsByCode.size}].`);
    broadcastMirrorOnline();
    res.json({
      ok: true,
      code,
      memberToken,
      ephemeral: true,
      emptyGraceMs: EMPTY_ROOM_GRACE_MS,
      state: buildRoomPublicState(room),
    });
  });

  app.post('/api/rooms/:code/join', (req, res) => {
    const lock = checkSecurityLockout('room-connect', req);
    if (lock.locked) {
      sendLockoutResponse(res, lock.retryAfterSec, lock.lockedUntilMs, lock.strikes);
      return;
    }
    const ipKey = `room-join:${getClientIpKey(req)}`;
    if (!checkRateLimit(ipKey, 20, 60_000)) {
      res.status(429).json({ error: 'Too many join attempts. Please wait a minute.' });
      return;
    }
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      const fail = recordBadSecurityAttempt('room-connect', req, `Bad room code ${code || 'empty'}`);
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      res.status(404).json({
        error: `Room not found or already closed (${fail.attemptsLeft} attempt${fail.attemptsLeft === 1 ? '' : 's'} left before restriction timer).`,
        attemptsLeft: fail.attemptsLeft,
      });
      return;
    }
    const body = (req.body ?? {}) as { clientId?: string; callsign?: string; memberToken?: string; passcode?: string };
    const clientId = String(body.clientId ?? '').trim().slice(0, 64);
    if (!clientId) {
      res.status(400).json({ error: 'Client ID is required to join a room.' });
      return;
    }
    if (Array.isArray(room.kickedClientIds) && room.kickedClientIds.includes(clientId)) {
      res.status(403).json({
        error: 'You were removed from this room.',
        code: 'ROOM_KICKED',
      });
      return;
    }
    const existingTok = extractRoomMemberToken(req);
    const validExistingMember = Boolean(verifyRoomMemberToken(code, existingTok, clientId));
    if (!validExistingMember && room.passcodeHashHex && room.passcodeSaltHex) {
      const providedPasscode = typeof body.passcode === 'string' ? body.passcode.trim().slice(0, 64) : '';
      if (!providedPasscode) {
        res.status(401).json({
          error: 'This room requires a passcode.',
          code: 'PASSCODE_REQUIRED',
        });
        return;
      }
      if (!verifyRoomPasscode(room, providedPasscode)) {
        const fail = recordBadSecurityAttempt('room-connect', req, `Wrong passcode for ${code}`, clientId);
        if (fail.triggeredLock) {
          sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
          return;
        }
        res.status(403).json({
          error: `Incorrect room passcode (${fail.attemptsLeft} attempt${fail.attemptsLeft === 1 ? '' : 's'} left before restriction timer).`,
          code: 'INVALID_PASSCODE',
          attemptsLeft: fail.attemptsLeft,
        });
        return;
      }
    }
    const onlineCount = countDistinctRoomMembers(code);
    const clientIp = getClientIpKey(req);
    if (findOtherActiveRoomForIp(clientIp, code)) {
      res.status(409).json({
        error: 'Your IP is already connected to another room. Leave that room first before joining a different one.',
        code: 'IP_ALREADY_IN_ROOM',
      });
      return;
    }
    const liveMap = roomSseClients.get(code);
    const slotTakenByOther =
      !validExistingMember &&
      Boolean(liveMap && Array.from(liveMap.values()).some((m) => m.clientId === clientId));
    if (slotTakenByOther) {
      const fail = recordBadSecurityAttempt('room-connect', req, `Session hijack attempt on ${code}`, clientId);
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      res.status(409).json({
        error: `This session ID is already active in this room (${fail.attemptsLeft} attempt${fail.attemptsLeft === 1 ? '' : 's'} left before restriction timer).`,
        attemptsLeft: fail.attemptsLeft,
      });
      return;
    }
    if (room.rules.locked && !validExistingMember) {
      const fail = recordBadSecurityAttempt('room-connect', req, `Blocked join on locked room ${code}`, clientId);
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      res.status(403).json({
        error: `Room "${room.name}" is currently locked by the server (${fail.attemptsLeft} attempt${fail.attemptsLeft === 1 ? '' : 's'} left before restriction timer).`,
        code: 'ROOM_LOCKED',
        attemptsLeft: fail.attemptsLeft,
      });
      return;
    }
    if (!validExistingMember && onlineCount >= room.rules.maxPlayers) {
      res.status(403).json({
        error: `Room "${room.name}" is full (${onlineCount}/${room.rules.maxPlayers}). Ask the server owner to raise the limit.`,
        code: 'ROOM_FULL',
        onlineCount,
        maxPlayers: room.rules.maxPlayers,
      });
      return;
    }
    clearSecurityAttempts('room-connect', req, clientId);
    const memberToken = validExistingMember ? existingTok : issueRoomMemberToken(code, clientId);
    room.lastActivityAtMs = Date.now();
    if (!validExistingMember) {
      persistRoomsStore();
    }
    if (room.ephemeral && onlineCount === 0) {
      scheduleEphemeralRoomCleanup(room, EMPTY_ROOM_GRACE_MS);
    }
    recordServerLog('info', 'room', `Player joined ${code} ("${room.name}") [online: ${onlineCount}/${room.rules.maxPlayers}].`);
    broadcastMirrorOnline();
    res.json({
      ok: true,
      memberToken,
      state: buildRoomPublicState(room),
    });
  });

  app.get('/api/rooms/:code/events', (req, res) => {
    const lock = checkSecurityLockout('room-connect', req);
    if (lock.locked) {
      sendLockoutResponse(res, lock.retryAfterSec, lock.lockedUntilMs, lock.strikes);
      return;
    }
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      const fail = recordBadSecurityAttempt('room-connect', req, `Bad SSE room ${code || 'empty'}`);
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const clientId = String(req.query.clientId ?? '').trim().slice(0, 64);
    if (!clientId) {
      res.status(400).json({ error: 'Missing clientId.' });
      return;
    }
    const token = extractRoomMemberToken(req);
    if (!verifyRoomMemberToken(code, token, clientId)) {
      const fail = recordBadSecurityAttempt('room-connect', req, `Invalid SSE token for ${code}`);
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      res.status(401).json({
        error: 'Invalid or expired room session. Rejoin with the room code.',
        code: 'ROOM_SESSION_EXPIRED',
      });
      return;
    }
    const rawRole = String(req.query.callsign ?? '').trim().toLowerCase();
    const callsign =
      rawRole === 'sup' || rawRole === 'support'
        ? 'Sup'
        : rawRole === 'healer' || rawRole === 'heal'
        ? 'Healer'
        : rawRole === 'tank'
        ? 'Tank'
        : 'DPS';
    const activeZoneName = String(req.query.activeZone ?? '').trim().slice(0, 48) || undefined;

    if (Array.isArray(room.kickedClientIds) && room.kickedClientIds.includes(clientId)) {
      res.status(403).json({ error: 'You were removed from this room.' });
      return;
    }
    const onlineCount = countDistinctRoomMembers(code);
    const existingMap = roomSseClients.get(code);
    const alreadyConnected = Boolean(
      existingMap && Array.from(existingMap.values()).some((m) => m.clientId === clientId)
    );
    if (room.rules.locked && !alreadyConnected) {
      res.status(403).json({ error: 'Room is locked by server.' });
      return;
    }
    if (!alreadyConnected && onlineCount >= room.rules.maxPlayers) {
      res.status(403).json({ error: `Room is full (${onlineCount}/${room.rules.maxPlayers}).` });
      return;
    }

    const clientIp = getClientIpKey(req);
    if (findOtherActiveRoomForIp(clientIp, code)) {
      res.status(409).json({
        error: 'Your IP is already connected to another room. Leave that room first.',
        code: 'IP_ALREADY_IN_ROOM',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const liveMap = getRoomClientMap(code);
    for (const [oldRes, info] of Array.from(liveMap.entries())) {
      if (info.clientId === clientId && oldRes !== res) {
        liveMap.delete(oldRes);
        try {
          oldRes.end();
        } catch {
          // Ignore closed socket
        }
      }
    }

    roomSseClientIpByRes.set(res, clientIp);
    liveMap.set(res, {
      clientId,
      callsign,
      activeZoneName,
      joinedAtMs: Date.now(),
    });
    roomSseClients.set(code, liveMap);
    clearSecurityAttempts('room-connect', req, clientId);
    const wasFirstConnect = !room.hadConnectedMember;
    room.hadConnectedMember = true;
    restoredFromDiskRoomCodes.delete(code);
    room.lastActivityAtMs = Date.now();
    cancelEphemeralRoomCleanup(code);
    if (wasFirstConnect) {
      persistRoomsStore();
    }
    tryAutoExpandRoomFromServer(room);

    res.write(`event: room_state\ndata: ${JSON.stringify(buildRoomPublicState(room))}\n\n`);
    broadcastRoomPresence(room, res);
    broadcastMirrorOnline();

    const handleDisconnect = () => {
      if (liveMap.delete(res)) {
        if (liveMap.size === 0) roomSseClients.delete(code);
        broadcastRoomPresence(room);
        broadcastMirrorOnline();
        if (countDistinctRoomMembers(code) === 0) {
          scheduleEphemeralRoomCleanup(room, EMPTY_ROOM_GRACE_MS);
        }
      }
    };

    const keepAliveTimer = setInterval(() => {
      try {
        if (res.destroyed || res.writableEnded) {
          throw new Error('closed');
        }
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveTimer);
        handleDisconnect();
      }
    }, 10_000);

    res.on('close', () => {
      clearInterval(keepAliveTimer);
      handleDisconnect();
    });
  });

  app.post('/api/rooms/:code/leave', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const clientId = String(req.query.clientId ?? (req.body as { clientId?: unknown } | undefined)?.clientId ?? '')
      .trim()
      .slice(0, 64);
    const room = roomsByCode.get(code);
    if (!room || !clientId) {
      res.json({ ok: true });
      return;
    }
    const token = extractRoomMemberToken(req);
    if (!verifyRoomMemberToken(code, token, clientId)) {
      res.status(401).json({ error: 'Invalid room member session.' });
      return;
    }
    roomMemberTokensByCode.get(code)?.delete(hashSessionToken(token));
    schedulePersistRoomsStore();
    const liveMap = roomSseClients.get(code);
    let removed = false;
    if (liveMap) {
      for (const [sseRes, info] of Array.from(liveMap.entries())) {
        if (info.clientId === clientId) {
          liveMap.delete(sseRes);
          removed = true;
          try {
            sseRes.end();
          } catch {
            // Ignore closed socket
          }
        }
      }
      if (liveMap.size === 0) roomSseClients.delete(code);
    }
    const remaining = countDistinctRoomMembers(code);
    if (removed) {
      broadcastRoomPresence(room);
      broadcastMirrorOnline();
    }
    if (remaining === 0) {
      scheduleEphemeralRoomCleanup(room, EMPTY_ROOM_GRACE_MS);
    }
    res.json({ ok: true, onlineCount: remaining });
  });

  app.post('/api/rooms/:code/presence', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const body = (req.body ?? {}) as {
      clientId?: string;
      callsign?: string;
      activeZoneName?: string;
    };
    const clientId = String(body.clientId ?? '').trim().slice(0, 64);
    if (!clientId) {
      res.status(400).json({ error: 'Missing clientId.' });
      return;
    }
    const token = extractRoomMemberToken(req);
    if (!verifyRoomMemberToken(code, token, clientId)) {
      res.status(401).json({ error: 'Invalid or expired room session.', code: 'ROOM_SESSION_EXPIRED' });
      return;
    }
    const liveMap = roomSseClients.get(code);
    let changed = false;
    if (liveMap) {
      for (const info of liveMap.values()) {
        if (info.clientId === clientId) {
          const rawRole =
            typeof body.callsign === 'string' ? body.callsign.trim().toLowerCase() : '';
          const nextCallsign =
            rawRole === 'sup' || rawRole === 'support'
              ? 'Sup'
              : rawRole === 'dps'
              ? 'DPS'
              : rawRole === 'healer' || rawRole === 'heal'
              ? 'Healer'
              : rawRole === 'tank'
              ? 'Tank'
              : info.callsign;
          const nextZone =
            typeof body.activeZoneName === 'string'
              ? body.activeZoneName.trim().slice(0, 48) || undefined
              : info.activeZoneName;
          if (nextCallsign !== info.callsign || nextZone !== info.activeZoneName) {
            info.callsign = nextCallsign;
            info.activeZoneName = nextZone;
            changed = true;
          }
        }
      }
    }
    room.lastActivityAtMs = Date.now();
    if (changed) {
      broadcastRoomPresence(room);
      broadcastMirrorOnline();
    }
    res.json({ ok: true, onlineCount: countDistinctRoomMembers(code) });
  });

  app.post('/api/rooms/:code/push', (req, res) => {
    const lock = checkSecurityLockout('room-connect', req);
    if (lock.locked) {
      sendLockoutResponse(res, lock.retryAfterSec, lock.lockedUntilMs, lock.strikes);
      return;
    }
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const body = (req.body ?? {}) as {
      clientId?: string;
      zones?: unknown[];
      portals?: unknown[];
      updatedAtMs?: number;
      baseResetAtMs?: number;
      deletedZones?: Record<string, number>;
      deletedPortals?: Record<string, number>;
      clearedZones?: string[];
      clearedPortals?: string[];
    };
    const clientId = String(body.clientId ?? '').trim().slice(0, 64);
    const token = extractRoomMemberToken(req);
    if (!verifyRoomMemberToken(code, token, clientId || undefined)) {
      const fail = recordBadSecurityAttempt('room-connect', req, `Bad push token for ${code}`);
      if (fail.triggeredLock) {
        sendLockoutResponse(res, fail.retryAfterSec, fail.lockedUntilMs, fail.strikes);
        return;
      }
      res.status(401).json({
        error: 'Join this room with its code before editing.',
        code: 'ROOM_SESSION_EXPIRED',
      });
      return;
    }
    if (!Array.isArray(body.zones) || !Array.isArray(body.portals)) {
      res.status(400).json({ error: 'Room payload must include zones[] and portals[].' });
      return;
    }
    const nowMs = Date.now();
    const stampRaw =
      typeof body.updatedAtMs === 'number' && Number.isFinite(body.updatedAtMs)
        ? body.updatedAtMs
        : nowMs;
    const stamp = Math.min(stampRaw, nowMs);
    const hasBaseReset =
      typeof body.baseResetAtMs === 'number' && Number.isFinite(body.baseResetAtMs);
    if (
      room.resetAtMs &&
      ((hasBaseReset && body.baseResetAtMs! < room.resetAtMs) || stamp < room.resetAtMs)
    ) {
      res.json({
        ok: true,
        staleIgnored: true,
        state: buildRoomPublicState(room),
      });
      return;
    }

    if (!checkRateLimit(`room-push:${code}:${clientId || getClientIpKey(req)}`, mirrorRules.rateLimitPushesPer5s, 5_000)) {
      recordServerLog('warn', 'security', `Rate-limited push spam in room ${code} (${clientId || 'unknown'}).`);
      res.status(429).json({ error: 'Too many updates at once. Slow down slightly.' });
      return;
    }

    const sanitizedZones: Record<string, unknown>[] = [];
    const seenZoneIds = new Set<string>();
    const seenZoneCanons = new Set<string>();
    for (const rawZ of body.zones.slice(0, MAX_ROOM_ZONES)) {
      const sz = sanitizeZoneEntry(rawZ);
      if (!sz || seenZoneIds.has(String(sz.id))) continue;
      const canon = getCanonicalZoneKeyRaw(sz);
      if (canon && seenZoneCanons.has(canon)) continue;
      seenZoneIds.add(String(sz.id));
      if (canon) seenZoneCanons.add(canon);
      sanitizedZones.push(sz);
    }

    const sanitizedPortals: Record<string, unknown>[] = [];
    const seenPortalIds = new Set<string>();
    const seenPortalPairs = new Set<string>();
    const linkCountByZone = new Map<string, number>();
    for (const rawP of pruneExpiredPortalsRaw(body.portals, nowMs).slice(0, MAX_ROOM_PORTALS)) {
      const sp = sanitizePortalEntry(rawP, nowMs);
      if (!sp || seenPortalIds.has(String(sp.id))) continue;
      const f = String(sp.fromZoneId);
      const t = String(sp.toZoneId);
      if (!seenZoneIds.has(f) || !seenZoneIds.has(t)) continue;
      const pairKey = f <= t ? `${f}||${t}` : `${t}||${f}`;
      if (seenPortalPairs.has(pairKey)) continue;
      const fc = linkCountByZone.get(f) ?? 0;
      const tc = linkCountByZone.get(t) ?? 0;
      if (fc >= mirrorRules.maxLinksPerZone || tc >= mirrorRules.maxLinksPerZone) continue;
      seenPortalIds.add(String(sp.id));
      seenPortalPairs.add(pairKey);
      linkCountByZone.set(f, fc + 1);
      linkCountByZone.set(t, tc + 1);
      sanitizedPortals.push(sp);
    }

    if (
      room.zones.length >= 4 &&
      sanitizedZones.length < room.zones.length * (1 - mirrorRules.protectMassShrinkPct / 100)
    ) {
      recordMirrorSnapshot(`Safety before shrink in ${room.code}`, true);
      recordServerLog(
        'warn',
        'sync',
        `Saved safety restore point before sharp drop in ${room.code} (${room.zones.length} -> ${sanitizedZones.length} zones).`
      );
    }

    if (JSON.stringify(sanitizedZones).length + JSON.stringify(sanitizedPortals).length > MAX_ROOM_STATE_BYTES) {
      res.status(413).json({ error: 'Room map payload is too large. Remove extra notes or zones.' });
      return;
    }

    const currentBridgeCount = countWorldBridgePortals(room.portals);
    const nextBridgeCount = countWorldBridgePortals(sanitizedPortals);
    if (
      nextBridgeCount > room.rules.maxWorldBridgeLinks &&
      nextBridgeCount > currentBridgeCount
    ) {
      res.status(400).json({
        error: `World Bridge limit reached (${currentBridgeCount}/${room.rules.maxWorldBridgeLinks}) for this room.`,
        code: 'WORLD_BRIDGE_LIMIT',
        used: currentBridgeCount,
        max: room.rules.maxWorldBridgeLinks,
        state: buildRoomPublicState(room),
      });
      return;
    }

    const nextDeletedZones = sanitizeTombstoneMap(room.deletedZones, nowMs);
    const nextDeletedPortals = sanitizeTombstoneMap(room.deletedPortals, nowMs);
    const minTombstoneTs = room.resetAtMs ?? 0;
    let addedNewTombstone = false;
    if (Array.isArray(body.clearedZones)) {
      for (const ck of body.clearedZones) {
        if (typeof ck === 'string' && ck) delete nextDeletedZones[ck];
      }
    }
    if (Array.isArray(body.clearedPortals)) {
      for (const cp of body.clearedPortals) {
        if (typeof cp === 'string' && cp) delete nextDeletedPortals[cp];
      }
    }
    for (const [k, ts] of Object.entries(sanitizeTombstoneMap(body.deletedZones, nowMs))) {
      const clampedTs = Math.min(ts, nowMs + 5000);
      // Ignore stale tombstones created before the room's last Clean All reset
      if (minTombstoneTs > 0 && clampedTs <= minTombstoneTs) continue;
      if ((nextDeletedZones[k] ?? 0) < clampedTs) {
        nextDeletedZones[k] = clampedTs;
        addedNewTombstone = true;
      }
    }
    for (const [k, ts] of Object.entries(sanitizeTombstoneMap(body.deletedPortals, nowMs))) {
      const clampedTs = Math.min(ts, nowMs + 5000);
      if (minTombstoneTs > 0 && clampedTs <= minTombstoneTs) continue;
      if ((nextDeletedPortals[k] ?? 0) < clampedTs) {
        nextDeletedPortals[k] = clampedTs;
        addedNewTombstone = true;
      }
    }

    const survivingZones = sanitizedZones.filter((z) => {
      const key = getCanonicalZoneKeyRaw(z);
      if (!key) return true;
      return !nextDeletedZones[key];
    });
    const survivingIds = new Set<string>(
      survivingZones.map((z) => String(z.id)).filter(Boolean)
    );
    const survivingCanonById = new Map<string, string>();
    for (const z of survivingZones) {
      const id = String(z.id ?? '');
      const zKey = getCanonicalZoneKeyRaw(z);
      if (id && zKey) survivingCanonById.set(id, zKey);
    }
    const survivingPortals = sanitizedPortals.filter((p) => {
      const f = String(p.fromZoneId ?? '');
      const t = String(p.toZoneId ?? '');
      if (!survivingIds.has(f) || !survivingIds.has(t)) return false;
      const fc = survivingCanonById.get(f);
      const tc = survivingCanonById.get(t);
      if (fc && tc && fc !== tc) {
        const canonPair = fc <= tc ? `${fc}||${tc}` : `${tc}||${fc}`;
        if (nextDeletedPortals[canonPair]) return false;
      }
      return true;
    });

    const survivingCanonicalKeys = new Set<string>();
    for (const z of survivingZones) {
      const zKey = getCanonicalZoneKeyRaw(z);
      if (zKey) survivingCanonicalKeys.add(zKey);
    }
    // Preserve server-stored attribution for merged zones; never trust client-supplied teamName/teamRoomCode
    const existingAttrByCanon = new Map<string, { teamName?: string; teamRoomCode?: string }>();
    for (const oldRaw of room.zones) {
      if (!oldRaw || typeof oldRaw !== 'object') continue;
      const oldZ = oldRaw as Record<string, unknown>;
      const k = getCanonicalZoneKeyRaw(oldZ);
      if (!k) continue;
      const attr: { teamName?: string; teamRoomCode?: string } = {};
      if (typeof oldZ.teamName === 'string' && oldZ.teamName.trim()) {
        attr.teamName = oldZ.teamName.trim().slice(0, 64);
      }
      if (typeof oldZ.teamRoomCode === 'string' && oldZ.teamRoomCode.trim()) {
        attr.teamRoomCode = oldZ.teamRoomCode.trim().slice(0, 24);
      }
      if (attr.teamName || attr.teamRoomCode) existingAttrByCanon.set(k, attr);
    }
    // Reclaim quota for merged zones that players removed from this room
    const reclaimedMergedKeys = room.systemMergedZoneKeys.filter((k) =>
      survivingCanonicalKeys.has(k)
    );
    const mergedKeySet = new Set(reclaimedMergedKeys);
    const stampedZones = survivingZones.map((z) => {
      const { teamName: _omitTn, teamRoomCode: _omitTc, ...cleanZ } = z;
      void _omitTn;
      void _omitTc;
      const zKey = getCanonicalZoneKeyRaw(cleanZ);
      if (zKey && mergedKeySet.has(zKey)) {
        const preserved = existingAttrByCanon.get(zKey);
        return preserved ? { ...cleanZ, ...preserved } : cleanZ;
      }
      return {
        ...cleanZ,
        ...(room.name && room.name.trim() ? { teamName: room.name.trim().slice(0, 64) } : {}),
        teamRoomCode: room.code.slice(0, 24),
      };
    });

    const didShrinkMap =
      survivingZones.length < room.zones.length ||
      survivingPortals.length < room.portals.length;
    const isDeleteOrCleanPush = addedNewTombstone || didShrinkMap;

    room.systemMergedZoneKeys = reclaimedMergedKeys;
    room.zones = stampedZones;
    room.portals = survivingPortals;
    room.deletedZones = nextDeletedZones;
    room.deletedPortals = nextDeletedPortals;
    room.updatedAtMs = Math.max(room.updatedAtMs, stamp);
    room.lastActivityAtMs = nowMs;
    room.version += 1;

    schedulePersistRoomsStore();
    broadcastRoomState(room, clientId || undefined);
    syncRoomIntoServerMirror(room, nowMs);
    // Never auto-merge maps right back in when the client is cleaning/deleting zones or links
    const autoMerge = isDeleteOrCleanPush ? null : tryAutoExpandRoomFromServer(room);
    res.json({
      ok: true,
      version: room.version,
      worldBridgeCount: countWorldBridgePortals(room.portals),
      autoMergedZones: autoMerge?.addedZones ?? 0,
      autoMergedPortals: autoMerge?.addedPortals ?? 0,
      state: buildRoomPublicState(room),
    });
  });

  app.post('/api/rooms/:code/merge-help', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const room = roomsByCode.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const token = extractRoomMemberToken(req);
    if (!verifyRoomMemberToken(code, token)) {
      res.status(401).json({
        error: 'Join this room with its code before using Jump Merge.',
        code: 'ROOM_SESSION_EXPIRED',
      });
      return;
    }
    if (!room.rules.allowSystemMergeHelp) {
      res.status(403).json({
        error: 'Jump Merge is turned off for this room by the server.',
        code: 'MERGE_HELP_DISABLED',
      });
      return;
    }
    const nowMs = Date.now();
    const lastMerge = roomLastMergeAtMs.get(code) ?? 0;
    if (nowMs - lastMerge < ROOM_MERGE_COOLDOWN_MS || !checkRateLimit(`merge:${code}`, 12, 60_000)) {
      res.status(429).json({
        error: 'Jump Merge is cooling down. Please wait a moment and try again.',
        code: 'MERGE_COOLDOWN',
      });
      return;
    }
    const usedCount = room.systemMergedZoneKeys.length;
    const remainingQuota = Math.max(0, room.rules.maxMergedMaps - usedCount);
    if (remainingQuota <= 0) {
      res.status(403).json({
        error: `Merge quota reached (${usedCount}/${room.rules.maxMergedMaps}). Ask the server owner to raise this room's merge limit.`,
        code: 'MERGE_QUOTA_REACHED',
        remainingQuota: 0,
      });
      return;
    }

    if (room.zones.length === 0) {
      res.json({
        ok: true,
        addedZones: 0,
        addedPortals: 0,
        newZoneNames: [],
        remainingQuota,
        maxHopsUsed: 0,
        skippedByHopLimit: 0,
        skippedByBridgeLimit: 0,
        room: buildRoomPublicState(room),
        message: 'Add at least one map first, then use Jump Merge to load connected roads.',
      });
      return;
    }

    roomLastMergeAtMs.set(code, nowMs);
    const result = expandRoomWithConnectedServerMaps(
      room,
      remainingQuota,
      'server-merge-help',
      room.rules.maxMergeHops ?? 2
    );
    if (result.addedZones === 0 && result.addedPortals === 0) {
      const maxHops = room.rules.maxMergeHops ?? 2;
      const message =
        result.skippedByHopLimit > 0
          ? `No more connected maps within ${maxHops} jump(s) — server limit reached (${result.skippedByHopLimit} further away).`
          : result.skippedByBridgeLimit > 0
          ? `All remaining connected maps require more world-bridge links than this room allows (${room.rules.maxWorldBridgeLinks} max).`
          : room.systemMergedZoneKeys.length > 0
          ? `All connected server maps within ${maxHops} jump(s) of your scouted roads are already in your room.`
          : 'No matching connected system maps found for your current zones yet. Map an Ava Road or city first, then try again.';
      res.json({
        ok: true,
        ...result,
        room: buildRoomPublicState(room),
        message,
      });
      return;
    }

    res.json({
      ok: true,
      ...result,
      room: buildRoomPublicState(room),
      message: `Jump Merge added +${result.addedZones} connected map${result.addedZones === 1 ? '' : 's'} & +${result.addedPortals} link${result.addedPortals === 1 ? '' : 's'} within ${result.maxHopsUsed}/${room.rules.maxMergeHops ?? 2} jump(s) (${result.remainingQuota} quota left).`,
    });
  });

  app.post('/api/ava-intel', async (req, res) => {
    if (!checkRateLimit(`ava-intel:${getClientIpKey(req)}`, 10, 60_000)) {
      res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
      return;
    }
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Road Scout.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      question?: string;
      focusZoneName?: string;
      huntFilter?: 'gold' | 'green' | 'gathering' | 'all';
      resourceFilter?: 'all' | 'fiber' | 'ore' | 'hide' | 'wood' | 'stone';
      skipHostiles?: boolean;
      zones?: Array<{
        name: string;
        tier: string;
        zoneKind: string;
        chestStatus: string;
        chestRespawnMins?: number;
        redsCount?: number;
        isHome?: boolean;
      }>;
      portals?: Array<{
        fromName: string;
        toName: string;
        size: number;
        charges: number;
        minsLeft: number;
      }>;
    };

    const question = String(body.question ?? '').trim().slice(0, 800);
    if (!question) {
      res.status(400).json({ error: 'Please provide a question or road name to analyze.' });
      return;
    }

    const safeZones = Array.isArray(body.zones) ? body.zones.slice(0, 80) : [];
    const safePortals = Array.isArray(body.portals) ? body.portals.slice(0, 120) : [];
    const allowedHunts = new Set(['gold', 'green', 'gathering', 'all']);
    const allowedResources = new Set(['all', 'fiber', 'ore', 'hide', 'wood', 'stone']);
    const huntFilter = allowedHunts.has(String(body.huntFilter)) ? (body.huntFilter ?? 'gold') : 'gold';
    const resourceFilter = allowedResources.has(String(body.resourceFilter))
      ? (body.resourceFilter ?? 'all')
      : 'all';
    const skipHostiles = Boolean(body.skipHostiles ?? true);
    const focusZoneName = String(body.focusZoneName ?? '').trim().slice(0, 100);

    const referencedDbEntries: ServerMapEntry[] = [];
    const searchPool = [question, focusZoneName, ...safeZones.map((z) => String(z?.name ?? '').slice(0, 80))]
      .join(' ')
      .toLowerCase();

    for (const [lowerName, entry] of mapByNameLower.entries()) {
      if (lowerName.length >= 4 && searchPool.includes(lowerName)) {
        referencedDbEntries.push(entry);
        if (referencedDbEntries.length >= 16) break;
      }
    }

    const zonesContext = safeZones.slice(0, 40).map((z) => {
      const zName = String(z?.name ?? '').trim().slice(0, 80);
      const db = mapByNameLower.get(zName.toLowerCase());
      return {
        name: zName,
        tier: String(z?.tier ?? '').slice(0, 12),
        kind: String(z?.zoneKind ?? '').slice(0, 24),
        lore: db?.roadConnectionType ?? db?.mapType ?? 'roads',
        counts: db?.counts ?? null,
        chest: String(z?.chestStatus ?? '').slice(0, 24),
        respawnMins: Number(z?.chestRespawnMins ?? 0) || 0,
        pvpHostiles: Number(z?.redsCount ?? 0) || 0,
        home: Boolean(z?.isHome),
      };
    });

    const portalsContext = safePortals.slice(0, 60).map((p) => ({
      link: `${String(p?.fromName ?? '').slice(0, 80)} <-> ${String(p?.toName ?? '').slice(0, 80)}`,
      slots: Number(p?.size ?? 0) || 0,
      charges: Number(p?.charges ?? 0) || 0,
      minsLeft: Number(p?.minsLeft ?? 0) || 0,
    }));

    const filterDirective =
      huntFilter === 'gold'
        ? 'ACTIVE FILTER = GOLDEN CHEST ONLY: Analyze ONLY Large Gold and Small Gold chests, respawn status, and Golden routes. Ignore Green chests and Gathering nodes unless asked.'
        : huntFilter === 'green'
        ? 'ACTIVE FILTER = GREEN CHEST ONLY: Analyze ONLY Green Chest counts (counts.green), solo/small-group clear efficiency, and timers. Ignore Gathering nodes and Blue chests.'
        : huntFilter === 'gathering'
        ? `ACTIVE FILTER = GATHERING ONLY (${resourceFilter}): Analyze ONLY Gathering node counts (${resourceFilter === 'all' ? 'fiber, ore, hide, wood, stone' : resourceFilter}), zone tiers, and safe transport exits back to Home/City.`
        : 'ACTIVE FILTER = ALL TARGETS: Prioritize highest-value Gold/Green/Gathering opportunities based on albionmaps.com.br counts.';

    const safetyDirective = skipHostiles
      ? 'SKIP HOSTILES = ON: Do NOT route through or recommend any zone where pvpHostiles > 0 or chest == "contested".'
      : 'SKIP HOSTILES = OFF: You may route near pvpHostiles > 0 zones if worthwhile, but clearly flag PvP Hostile counts.';

    const systemInstruction = `You are a veteran Albion Online Shotcaller & Ava Hunter strategist (Albion Americas US Server) grounded in verified albionmaps.com.br data.
${filterDirective}
${safetyDirective}
Core rules:
- Use exact chest & resource counts from the DB (counts.largeGold, counts.smallGold, counts.green, counts.fiber/ore/hide/wood/stone) and road lore (BLACK, ROYAL, BRECILIEN, TUNNEL, HO).
- Albion Americas (US Server) Dynamic Spawn Rate Checks:
  • Peak Hours (22:00–05:00 UTC): Fast checks every 7.5 minutes.
  • Moderate Hours (16:00–22:00 & 05:00–08:00 UTC): Medium checks every 15 minutes.
  • Off-Peak Hours (08:00–16:00 UTC): Slow checks every 22.5 minutes (daily maintenance at 10:00 UTC).
- Chest Respawn Windows (no fake % odds): Despawn 15m, Fast Roll +3m (2–4m), Green 15–40m, Blue 45–75m, Gold Small 1h45m–2h15m, Gold Large 2h–4h.
- Standard hunting portals have 7 slots (or 2 / 20 slots); flag closing links <30m or <60m.
- Distinguish Royal Red Zones (zone type) from PvP Hostiles (pvpHostiles > 0).
Be concise, concrete, and tactical with bullet points and exact zone names/counts.`;

    const userPrompt = `User Question: ${question}
${body.focusZoneName ? `Focus Zone: ${body.focusZoneName}` : ''}
Active Filter: ${huntFilter}${huntFilter === 'gathering' ? ` (${resourceFilter})` : ''} | Skip Hostiles: ${skipHostiles}

Active Mapped Zones (${zonesContext.length}):
${JSON.stringify(zonesContext)}

Active Portal Links (${portalsContext.length}):
${JSON.stringify(portalsContext)}

Verified AlbionMaps Context (${referencedDbEntries.length} matched maps):
${JSON.stringify(referencedDbEntries)}`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const answer = response.text?.trim();
      if (!answer) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      res.json({
        answer,
        matchedMaps: referencedDbEntries.map((m) => ({
          mapName: m.mapName,
          tier: m.tier,
          mapType: m.mapType,
          mapShape: m.mapShape,
          socketCount: m.socketCount,
          largeSocketCount: m.largeSocketCount,
          smallSocketCount: m.smallSocketCount,
          albionMapsSummary: m.albionMapsSummary,
        })),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gemini request failed.';
      res.status(500).json({ error: message });
    }
  });

  app.use((req, res, next) => {
    if (
      req.path === '/' ||
      req.path === '/index.html' ||
      req.path === '/sw.js' ||
      req.path === '/manifest.webmanifest'
    ) {
      const origSetHeader = res.setHeader.bind(res);
      res.setHeader = ((name: string, value: number | string | readonly string[]) => {
        if (name.toLowerCase() === 'cache-control') {
          return origSetHeader(name, 'no-store, no-cache, must-revalidate');
        }
        return origSetHeader(name, value);
      }) as typeof res.setHeader;
      origSetHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
    next();
  });

  if (isProduction) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const safeClientCode = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in AI Studio */'
          )
          .replace('ws.send(JSON.stringify(data));', 'ws?.send(JSON.stringify(data));');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(safeClientCode);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  }

  // Background portal expiry sweep (every 60s) so dead links clear even without active edits
  const portalExpirySweepTimer = setInterval(() => {
    const nowMs = Date.now();
    let sweptRoomPortals = 0;
    let sweptRooms = 0;
    for (const room of roomsByCode.values()) {
      const before = room.portals.length;
      if (before === 0) continue;
      const pruned = pruneExpiredPortalsRaw(room.portals, nowMs);
      if (pruned.length < before) {
        sweptRoomPortals += before - pruned.length;
        sweptRooms += 1;
        room.portals = pruned;
        room.updatedAtMs = Math.max(room.updatedAtMs, nowMs);
        room.version += 1;
        lastSyncedRoomVersionByCode.set(room.code, room.version);
        room.lastMirroredVersion = room.version;
        broadcastRoomState(room);
      }
    }
    if (sweptRooms > 0) {
      schedulePersistRoomsStore();
    }

    let sweptMirrorPortals = 0;
    for (const peer of Array.from(peersByClient.values())) {
      const before = peer.portals.length;
      if (before === 0) continue;
      const pruned = pruneExpiredPortalsRaw(peer.portals, nowMs);
      if (pruned.length < before) {
        sweptMirrorPortals += before - pruned.length;
        peersByClient.set(peer.clientId, { ...peer, portals: pruned });
      }
    }
    const directMirrorPruned = pruneExpiredPortalsRaw(liveMirrorState.portals, nowMs);
    const directMirrorSwept = Math.max(0, liveMirrorState.portals.length - directMirrorPruned.length);
    if (sweptMirrorPortals > 0 || directMirrorSwept > 0) {
      sweptMirrorPortals += directMirrorSwept;
      const sortedPeers = rebuildSortedPeers(nowMs);
      const latest = sortedPeers[0];
      liveMirrorState = {
        ...liveMirrorState,
        version: liveMirrorState.version + 1,
        updatedAtMs: nowMs,
        zones: latest?.zones ?? liveMirrorState.zones,
        portals: latest?.portals ?? directMirrorPruned,
        peers: sortedPeers,
      };
      persistLiveMirrorState();
      broadcastMirrorState();
    }
    if (sweptRoomPortals > 0 || sweptMirrorPortals > 0) {
      recordServerLog(
        'info',
        'sync',
        `Expiry sweep cleared ${sweptRoomPortals} room portal(s) across ${sweptRooms} room(s) and ${sweptMirrorPortals} server portal(s).`
      );
    }
  }, 60_000);
  portalExpirySweepTimer.unref?.();

  app.listen(PORT, '0.0.0.0', () => {
    recordServerLog(
      'info',
      'server',
      `AurumRoad started on port ${PORT} (boot ${SERVER_BOOT_ID}, rooms ${roomsByCode.size}, mirror v${liveMirrorState.version}, maps ${cachedMaps.length}, dataDir ${DATA_DIR}).`
    );
  });
}

void createServer();
