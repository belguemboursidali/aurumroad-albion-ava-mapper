export type ZoneTier = 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8' | 'Royal' | 'BZ' | 'Brecilien';

export type ZoneKind =
  | 'gold_chest'
  | 'blue_chest'
  | 'green_chest'
  | 'resource'
  | 'rest'
  | 'portal_city'
  | 'standard';

export type HuntFilterMode = 'gold' | 'green' | 'gathering' | 'all';

export type GatheringFilterResource = 'all' | 'fiber' | 'ore' | 'hide' | 'wood' | 'stone';

export type ChestStatus = 'available' | 'respawning' | 'contested' | 'none';

export type PowerCoreType = 'none' | 'green' | 'blue' | 'purple' | 'gold';

export type PortalSize = 2 | 7 | 20;

export type ServerRegion = 'Americas' | 'Europe' | 'Asia';

export type HuntAction =
  | 'chest_cleared'
  | 'chest_available'
  | 'pvp_spotted'
  | 'portal_mapped'
  | 'loot_logged';

export type ResourceType = 'fibre' | 'leather' | 'ore' | 'stone' | 'wood';

export type ChestTimerKind = 'green' | 'blue' | 'gold_small' | 'gold_large';

export type ServerScheduleTier = 'peak' | 'moderate' | 'offpeak';
export type ServerScheduleOverride = 'auto' | ServerScheduleTier;

export interface ChestTimerEntry {
  id: string;
  kind: ChestTimerKind;
  label?: string;
  clearedAtMs: number;
  notes?: string;
}

export interface StandaloneChestTimer {
  id: string;
  zoneName: string;
  kind: ChestTimerKind;
  clearedAtMs: number;
  notes?: string;
}

export interface ZoneResourceEntry {
  type: ResourceType;
  small?: number;
  large?: number;
}

export interface ZoneFeatures {
  resources?: ZoneResourceEntry[];
  treasuresGreenCount?: number;
  treasuresBlueCount?: number;
  treasuresYellowCount?: number;
  dungeonStaticCount?: number;
  dungeonGroupCount?: number;
  crystalCreaturePresent?: boolean;
  powercoreGreen?: boolean;
  powercoreBlue?: boolean;
  powercorePurple?: boolean;
  powercoreYellow?: boolean;
  powercoreTimerGreen?: number;
  powercoreTimerBlue?: number;
  powercoreTimerPurple?: number;
  powercoreTimerYellow?: number;
  timedChest?: {
    size: 'S' | 'M' | 'L';
    timer: number;
  };
  chestTimers?: ChestTimerEntry[];
  reds?: number | null;
  redsTimer?: number;
  disabledHandles?: string[];
  lastUpdatedAt?: number;
  intelUpdatedAt?: number;
  clearedResources?: Partial<Record<ResourceType, number>>;
}

export type ResourceClearFilter = 'all' | 'open' | 'cleared';

export interface AlbionMapCounts {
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

export type RoadConnectionLore = 'BLACK' | 'ROYAL' | 'BRECILIEN' | 'TUNNEL' | 'HO';

export interface AlbionMapEntry {
  mapID: string;
  mapName: string;
  mapType: 'roads' | 'royalBlue' | 'royalYellow' | 'royalRed' | 'outlands' | 'other';
  tier: number;
  category?: string;
  isRoadsHideout?: boolean;
  knownFeatures?: string[];
  mapShape?: string;
  socketCount?: number;
  largeSocketCount?: number;
  smallSocketCount?: number;
  albionMapsSummary?: string;
  albionMapsTags?: Record<string, number>;
  counts?: AlbionMapCounts;
  roadConnectionType?: RoadConnectionLore;
}

export type RoomViewRole = 'master' | 'normal';

export interface ExpeditionMeta {
  id: string;
  name: string;
  ownerId: string;
  serverRegion: ServerRegion;
  isJoinable: boolean;
  updatedAtMs?: number;
}

export interface ExpeditionMember {
  uid: string;
  displayName: string;
  role: 'owner' | 'scout';
  joinedAtMs: number;
  revealLimit?: number;
  lastSeenMs?: number;
  activeZoneName?: string;
  mappedCount?: number;
}

export interface MasterRoomSummary {
  id: string;
  name: string;
  ownerId: string;
  serverRegion: ServerRegion;
  isJoinable: boolean;
  updatedAtMs: number;
  memberCount?: number;
  onlineCount?: number;
  zoneCount?: number;
}

export interface UserExpeditionRef {
  expeditionId: string;
  name: string;
  role: 'owner' | 'scout';
  serverRegion: ServerRegion;
}

export interface MappedZone {
  id: string;
  name: string;
  tier: ZoneTier;
  zoneKind: ZoneKind;
  chestStatus: ChestStatus;
  chestRespawnMs: number;
  powerCore: PowerCoreType;
  crystalCreature: boolean;
  redsCount: number;
  x: number;
  y: number;
  notes: string;
  createdBy?: string;
  updatedBy: string;
  rotation?: number;
  isHome?: boolean;
  features?: ZoneFeatures;
  sharedWithUids?: string[];
  missingCreatedByOnServer?: boolean;
  teamName?: string;
  teamRoomCode?: string;
}

export interface PortalConnection {
  id: string;
  fromZoneId: string;
  toZoneId: string;
  fromHandleId?: string;
  toHandleId?: string;
  size: PortalSize;
  charges: number;
  maxCharges: number;
  expiresAtMs: number;
  isBidirectional: boolean;
  createdBy: string;
  createdAtMs?: number;
  sharedWithUids?: string[];
}

export interface HuntLog {
  id: string;
  zoneId: string;
  zoneName: string;
  action: HuntAction;
  note: string;
  scoutName: string;
  createdBy: string;
  createdAtMs: number;
}

export interface DecodedAvaRoad {
  rawName: string;
  normalizedName: string;
  isExactDbMatch: boolean;
  isValidAvaFormat: boolean;
  isGoldenChest: boolean;
  zoneKind: ZoneKind;
  suggestedTier: ZoneTier;
  primaryObjective: string;
  recommendedParty: string;
  suffixCode: string | null;
  suffixMeaning: string;
  prefixCode: string | null;
  restTierLabel: string | null;
  primeTimeWindow: string | null;
  resourceFocus: string | null;
  tacticalNotes: string;
  mapShape?: string;
  socketCount?: number;
  largeSocketCount?: number;
  smallSocketCount?: number;
  knownFeatures?: string[];
  albionMapsSummary?: string;
}

export interface CatalogRoadEntry {
  mapID: string;
  name: string;
  tier: ZoneTier;
  mapType: AlbionMapEntry['mapType'];
  zoneKind: ZoneKind;
  chestCountLabel: string;
  partySize: string;
  resourceFocus: string;
  mapShape: string;
  socketCount: number;
  largeSocketCount: number;
  smallSocketCount: number;
  knownFeatures: string[];
  counts?: AlbionMapCounts;
  roadConnectionType?: RoadConnectionLore;
  avgRespawnMins: number;
  notes: string;
}

export interface PathStep {
  portal: PortalConnection;
  fromZone: MappedZone;
  toZone: MappedZone;
}

export interface PathResult {
  found: boolean;
  targetZone: MappedZone | null;
  steps: PathStep[];
  totalHops: number;
  bottleneckSize: PortalSize | null;
  soonestExpiryMs: number | null;
  hasRedsOnRoute?: boolean;
  totalRedsOnRoute?: number;
  reason?: string;
}
