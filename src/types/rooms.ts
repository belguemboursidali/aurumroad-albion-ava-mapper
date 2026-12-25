import type { MappedZone, PortalConnection } from './ava';

export interface RoomRules {
  maxPlayers: number;
  maxWorldBridgeLinks: number;
  maxMergedMaps: number;
  maxMergeHops: number;
  maxLiveWorldJumps?: number;
  allowSystemMergeHelp: boolean;
  locked: boolean;
}

export const DEFAULT_ROOM_RULES: RoomRules = {
  maxPlayers: 7,
  maxWorldBridgeLinks: 2,
  maxMergedMaps: 8,
  maxMergeHops: 2,
  maxLiveWorldJumps: 2,
  allowSystemMergeHelp: true,
  locked: false,
};

export const ROOM_RULE_LIMITS = {
  maxPlayers: { min: 1, max: 500 },
  maxWorldBridgeLinks: { min: 0, max: 500 },
  maxMergedMaps: { min: 0, max: 500 },
  maxMergeHops: { min: 1, max: 100 },
  maxLiveWorldJumps: { min: 0, max: 100 },
} as const;

export const ROOM_ROLES = ['Sup', 'DPS', 'Healer', 'Tank'] as const;
export type RoomRole = (typeof ROOM_ROLES)[number];

export function normalizeRoomRole(raw?: string | null): RoomRole {
  const key = String(raw ?? '').trim().toLowerCase();
  if (key === 'sup' || key === 'support') return 'Sup';
  if (key === 'dps') return 'DPS';
  if (key === 'healer' || key === 'heal') return 'Healer';
  if (key === 'tank') return 'Tank';
  return 'DPS';
}

export interface RoomMemberSummary {
  clientId: string;
  callsign: string;
  activeZoneName?: string;
  joinedAtMs: number;
}

export interface RoomPublicState {
  code: string;
  name: string;
  createdAtMs: number;
  updatedAtMs: number;
  version: number;
  rules: RoomRules;
  onlineCount: number;
  members: RoomMemberSummary[];
  worldBridgeCount: number;
  systemMergedCount: number;
  systemMergedZoneKeys: string[];
  zones: MappedZone[];
  portals: PortalConnection[];
  deletedZones: Record<string, number>;
  deletedPortals: Record<string, number>;
  resetAtMs?: number;
  ephemeral?: boolean;
  emptySinceMs?: number;
  hasPasscode?: boolean;
  isCreator?: boolean;
  creatorClientId?: string;
  sourceClientId?: string;
}

export interface RoomAdminSummary {
  code: string;
  name: string;
  createdAtMs: number;
  updatedAtMs: number;
  lastActivityAtMs?: number;
  version: number;
  rules: RoomRules;
  onlineCount: number;
  members: RoomMemberSummary[];
  zoneCount: number;
  portalCount: number;
  worldBridgeCount: number;
  systemMergedCount: number;
  homeZoneName: string | null;
  zoneNames: string[];
  ephemeral?: boolean;
  emptySinceMs?: number;
  hasPasscode?: boolean;
  creatorClientId?: string;
}

export interface RoomAdminStatus {
  configured: boolean;
  claimed: boolean;
  authenticated: boolean;
  restricted?: boolean;
  devBypass?: boolean;
  defaultRules: RoomRules;
}

export interface RoomMergeHelpResult {
  ok: boolean;
  addedZones: number;
  addedPortals: number;
  newZoneNames: string[];
  remainingQuota: number;
  maxHopsUsed?: number;
  skippedByHopLimit?: number;
  skippedByBridgeLimit?: number;
  room: RoomPublicState;
  message: string;
}

export type ServerLogLevel = 'info' | 'warn' | 'error';
export type ServerLogScope = 'server' | 'room' | 'sync' | 'auth' | 'security';

export interface ServerLogEntry {
  id: number;
  tsMs: number;
  level: ServerLogLevel;
  scope: ServerLogScope;
  message: string;
}

export interface MirrorProtectionRules {
  allowClientUpdates: boolean;
  autoSnapshotOnChange: boolean;
  maxPortalExpiryHours: number;
  maxLinksPerZone: number;
  protectMassShrinkPct: number;
  rateLimitPushesPer5s: number;
}

export interface MirrorSnapshotSummary {
  id: string;
  version: number;
  tsMs: number;
  reason: string;
  sourceClientId: string;
  zoneCount: number;
  portalCount: number;
  peerCount: number;
  deletedZoneCount: number;
  deletedPortalCount: number;
}

export interface SecurityLockoutEntry {
  key: string;
  scope: 'room-connect' | 'admin-auth';
  ip: string;
  failedAttempts: number;
  strikes: number;
  lockedUntilMs: number;
  retryAfterSec: number;
  lastReason: string;
}


