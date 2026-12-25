import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Compass,
  Flame,
  Info,
  LayoutGrid,
  Moon,
  Settings,
  ShieldAlert,
  Sparkles,
  Tag,
  Timer,
  Volume2,
  Zap,
} from 'lucide-react';
import { getAlbionMapCounts } from '../data/avaRoadsCatalog';
import {
  buildZoneChestSlots,
  CHEST_RESPAWN_SPECS,
  evaluateChestTimer,
  evaluateZoneChestSummary,
  formatCountdown,
  formatLocalClockHHMM,
  formatShortDuration,
  formatUtcClockHHMM,
  formatZoneShorthand,
  getActiveRedsCount,
  getAmericasServerSchedule,
  getZoneFilterMatch,
  isWorldPortal,
  lookupAlbionMap,
  scoreZoneQueryMatch,
  type EvaluatedChestTimer,
} from '../utils/avaDecoder';
import { playWindowOpenChime } from '../utils/soundChime';
import type { ZoneGroup } from '../utils/avaGroups';
import type { MergedOriginMeta, WorldJumpFilterLevel } from '../utils/worldMapGraph';
import type {
  AlbionMapEntry,
  GatheringFilterResource,
  HuntFilterMode,
  MappedZone,
  PathResult,
  ServerScheduleOverride,
  StandaloneChestTimer,
} from '../types/ava';
import {
  ChestIcon,
  ResourceIcon,
  RoadLoreBadge,
  ScoutCharacterIcon,
  TagTierBadge,
  TagZoneBadge,
} from './AvaIcons';
import { PWAInstallButton } from './PWAInstallButton';

interface CanvasToolbarsProps {
  zones: MappedZone[];
  visibleZones?: MappedZone[];
  nowMs: number;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  skipHostiles: boolean;
  onChangeHuntFilter: (mode: HuntFilterMode) => void;
  onChangeResourceFilter: (res: GatheringFilterResource) => void;
  onToggleSkipHostiles: () => void;
  plotRouteMode: boolean;
  plotFromZoneId: string | null;
  activeRoute: PathResult | null;
  groups: ZoneGroup[];
  activeJumpId: string | null;
  playerZoneId: string | null;
  selectedZoneId: string | null;
  onSetPlayerZone: (zoneId: string | null) => void;
  onJumpToPlayer: () => void;
  isolateActiveJump: boolean;
  onToggleIsolateActiveJump: () => void;
  onToggleGroupHome: (group: ZoneGroup) => void;
  onRequestDeleteGroup: (group: ZoneGroup) => void;
  onFitView: () => void;
  onFocusGroup: (group: ZoneGroup) => void;
  onTidyGroups: () => void;
  autoOrganizeMaps?: boolean;
  onToggleAutoOrganizeMaps?: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onTogglePlotRoute: () => void;
  onClearRoute: () => void;
  onSelectZone: (zoneId: string) => void;
  onOpenAddZoneModal: () => void;
  onOpenNewJumpModal: () => void;
  onOpenAvaNamer: () => void;
  onOpenGoldenFinder: (initialTab?: 'finder' | 'timers') => void;
  onOpenAiScout: () => void;
  onOpenRoomSync: () => void;
  onOpenServerRooms?: () => void;
  onOpenResetAll?: () => void;
  isRoomClientMode?: boolean;
  onOpenWorldBridges: () => void;
  worldBridgeCount?: number;
  worldJumpFilter?: WorldJumpFilterLevel;
  maxLiveWorldJumps?: number | null;
  onChangeWorldJumpFilter?: (level: WorldJumpFilterLevel) => void;
  mergeCountsByHop?: Record<1 | 2 | 3 | 4 | 5 | 6, number>;
  mergeCountAll?: number;
  originGroupCount?: number;
  mergedMetaByZoneId?: Map<string, MergedOriginMeta>;
  onSaveVirtualMerges?: () => Promise<void>;
  onBestRoute: () => void;
  goldRotationOpen?: boolean;
  goldRotationCount?: number;
  goldRotationTarget?: number;
  onToggleGoldRotation?: () => void;
  isModalOpen?: boolean;
  jumpListOpen?: boolean;
  onChangeJumpListOpen?: (open: boolean) => void;
  filterMenuOpen?: boolean;
  onChangeFilterMenuOpen?: (open: boolean) => void;
  rightTab?: 'targets' | 'exits' | null;
  onChangeRightTab?: (tab: 'targets' | 'exits' | null) => void;
  scheduleOverride: ServerScheduleOverride;
  onChangeScheduleOverride: (mode: ServerScheduleOverride) => void;
  showLocalTime: boolean;
  onToggleShowLocalTime: () => void;
  soundEnabled: boolean;
  onToggleSoundEnabled: () => void;
  activeChestTimerCount?: number;
  standaloneChestTimers?: StandaloneChestTimer[];
  relinkPortalLabel?: string | null;
  onCancelRelink?: () => void;
  mirrorLiveStatus?: 'connected' | 'reconnecting' | 'idle';
  mirrorPeerCount?: number;
  roomClientsOnline?: number;
  activeRoomCount?: number;
}

interface InfoChestRow {
  rowKey: string;
  zoneId?: string;
  zoneName: string;
  slotLabel: string;
  evaluated: EvaluatedChestTimer;
}

export const CanvasToolbars: React.FC<CanvasToolbarsProps> = ({
  zones,
  visibleZones,
  nowMs,
  huntFilter,
  resourceFilter,
  skipHostiles,
  onChangeHuntFilter,
  onChangeResourceFilter,
  onToggleSkipHostiles,
  plotRouteMode,
  plotFromZoneId,
  activeRoute,
  groups,
  activeJumpId,
  playerZoneId,
  selectedZoneId,
  onSetPlayerZone,
  onJumpToPlayer,
  isolateActiveJump,
  onToggleIsolateActiveJump,
  onToggleGroupHome,
  onRequestDeleteGroup,
  onFitView,
  onFocusGroup,
  onTidyGroups,
  autoOrganizeMaps = true,
  onToggleAutoOrganizeMaps,
  onZoomIn,
  onZoomOut,
  onTogglePlotRoute,
  onClearRoute,
  onSelectZone,
  onOpenAddZoneModal,
  onOpenNewJumpModal,
  onOpenAvaNamer,
  onOpenGoldenFinder,
  onOpenAiScout,
  onOpenRoomSync,
  onOpenServerRooms,
  onOpenResetAll,
  isRoomClientMode = false,
  onOpenWorldBridges,
  worldBridgeCount = 0,
  worldJumpFilter = 0,
  maxLiveWorldJumps = null,
  onChangeWorldJumpFilter,
  mergeCountsByHop,
  mergeCountAll = 0,
  originGroupCount,
  mergedMetaByZoneId,
  onSaveVirtualMerges,
  onBestRoute,
  goldRotationOpen = false,
  goldRotationCount = 0,
  goldRotationTarget = 10,
  onToggleGoldRotation,
  isModalOpen = false,
  jumpListOpen: controlledJumpListOpen,
  onChangeJumpListOpen,
  filterMenuOpen: controlledFilterMenuOpen,
  onChangeFilterMenuOpen,
  rightTab: controlledRightTab,
  onChangeRightTab,
  scheduleOverride,
  onChangeScheduleOverride,
  showLocalTime,
  onToggleShowLocalTime,
  soundEnabled,
  onToggleSoundEnabled,
  activeChestTimerCount = 0,
  standaloneChestTimers = [],
  relinkPortalLabel = null,
  onCancelRelink,
  mirrorLiveStatus = 'idle',
  mirrorPeerCount = 0,
  roomClientsOnline = 0,
  activeRoomCount = 0,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [inlineFindOpen, setInlineFindOpen] = useState(false);
  const [searchScope, setSearchScope] = useState<'group' | 'all'>('group');
  const [moveMeOnPick, setMoveMeOnPick] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const inlineSearchInputRef = useRef<HTMLInputElement>(null);
  const inlineFindContainerRef = useRef<HTMLDivElement>(null);
  const [localJumpListOpen, setLocalJumpListOpen] = useState(false);
  const [localFilterMenuOpen, setLocalFilterMenuOpen] = useState(false);
  const [localRightTab, setLocalRightTab] = useState<'targets' | 'exits' | null>(null);
  const [infoMenuOpen, setInfoMenuOpen] = useState(false);
  const [worldMenuOpen, setWorldMenuOpen] = useState(false);
  const worldMenuRef = useRef<HTMLDivElement>(null);

  const serverSched = useMemo(
    () => getAmericasServerSchedule(nowMs, scheduleOverride),
    [nowMs, scheduleOverride]
  );

  const jumpListOpen = controlledJumpListOpen ?? localJumpListOpen;
  const setJumpListOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const val = typeof next === 'function' ? next(jumpListOpen) : next;
    if (onChangeJumpListOpen) {
      onChangeJumpListOpen(val);
    } else {
      setLocalJumpListOpen(val);
    }
  };

  const filterMenuOpen = controlledFilterMenuOpen ?? localFilterMenuOpen;
  const setFilterMenuOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const val = typeof next === 'function' ? next(filterMenuOpen) : next;
    if (onChangeFilterMenuOpen) {
      onChangeFilterMenuOpen(val);
    } else {
      setLocalFilterMenuOpen(val);
    }
  };

  const rightTab = controlledRightTab !== undefined ? controlledRightTab : localRightTab;
  const setRightTab = (next: 'targets' | 'exits' | null) => {
    if (next) {
      setInfoMenuOpen(false);
      setWorldMenuOpen(false);
      setJumpListOpen(false);
      setFilterMenuOpen(false);
    }
    if (onChangeRightTab) {
      onChangeRightTab(next);
    } else {
      setLocalRightTab(next);
    }
  };

  const dockZones = visibleZones ?? zones;
  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeJumpId) ?? groups[0] ?? null,
    [groups, activeJumpId]
  );
  const playerZone = useMemo(
    () => (playerZoneId ? zones.find((z) => z.id === playerZoneId) ?? null : null),
    [zones, playerZoneId]
  );
  const selectedZone = useMemo(
    () => (selectedZoneId ? zones.find((z) => z.id === selectedZoneId) ?? null : null),
    [zones, selectedZoneId]
  );

  const hostileZones = useMemo(() => {
    return dockZones
      .map((z) => {
        const count = getActiveRedsCount(z, nowMs);
        const timerMs = z.features?.redsTimer ?? 0;
        return {
          zone: z,
          count,
          remainingMs: timerMs > nowMs ? timerMs - nowMs : 0,
        };
      })
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [dockZones, nowMs]);

  const totalHostileCount = useMemo(
    () => hostileZones.reduce((sum, item) => sum + item.count, 0),
    [hostileZones]
  );

  const infoChestRows = useMemo<InfoChestRow[]>(() => {
    const rows: InfoChestRow[] = [];
    for (const z of dockZones) {
      const slots = buildZoneChestSlots(z, nowMs, 'all');
      for (const s of slots) {
        if (!s.evaluated || !s.entry) continue;
        rows.push({
          rowKey: `z-${z.id}-${s.id}`,
          zoneId: z.id,
          zoneName: z.name,
          slotLabel: s.label,
          evaluated: s.evaluated,
        });
      }
    }
    for (const st of standaloneChestTimers) {
      rows.push({
        rowKey: `s-${st.id}`,
        zoneName: st.zoneName,
        slotLabel: CHEST_RESPAWN_SPECS[st.kind].shortLabel,
        evaluated: evaluateChestTimer(st.kind, st.clearedAtMs, nowMs),
      });
    }
    rows.sort((a, b) => {
      const rank = (s: EvaluatedChestTimer['stage']) =>
        s === 'window_open' ? 0 : s === 'despawning' ? 1 : s === 'waiting' ? 2 : 3;
      const ra = rank(a.evaluated.stage);
      const rb = rank(b.evaluated.stage);
      if (ra !== rb) return ra - rb;
      return a.evaluated.windowOpenAtMs - b.evaluated.windowOpenAtMs;
    });
    return rows;
  }, [dockZones, standaloneChestTimers, nowMs]);

  const openChestWindowCount = useMemo(
    () => infoChestRows.filter((r) => r.evaluated.stage === 'window_open').length,
    [infoChestRows]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isModalOpen) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        Boolean(target) &&
        (target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.tagName === 'SELECT' ||
          target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth >= 768 && inlineSearchInputRef.current) {
          setInlineFindOpen(true);
          window.setTimeout(() => inlineSearchInputRef.current?.focus(), 10);
        } else {
          setSearchModalOpen(true);
        }
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping) {
        e.preventDefault();
        if (window.innerWidth >= 768 && inlineSearchInputRef.current) {
          setInlineFindOpen(true);
          window.setTimeout(() => inlineSearchInputRef.current?.focus(), 10);
        } else {
          setSearchModalOpen(true);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (searchModalOpen) setSearchModalOpen(false);
        if (inlineFindOpen) {
          setInlineFindOpen(false);
          setSearchQuery('');
          inlineSearchInputRef.current?.blur();
        }
        if (infoMenuOpen) setInfoMenuOpen(false);
        if (worldMenuOpen) setWorldMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, searchModalOpen, inlineFindOpen, infoMenuOpen, worldMenuOpen]);

  useEffect(() => {
    if (!inlineFindOpen && !worldMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (inlineFindOpen) {
        const container = inlineFindContainerRef.current;
        if (container && !container.contains(e.target as Node)) {
          setInlineFindOpen(false);
        }
      }
      if (worldMenuOpen) {
        const wContainer = worldMenuRef.current;
        if (wContainer && !wContainer.contains(e.target as Node)) {
          setWorldMenuOpen(false);
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [inlineFindOpen, worldMenuOpen]);

  useEffect(() => {
    if (jumpListOpen || filterMenuOpen) {
      setWorldMenuOpen(false);
    }
  }, [jumpListOpen, filterMenuOpen]);

  useEffect(() => {
    if (searchModalOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    } else if (!inlineFindOpen) {
      setSearchQuery('');
    }
  }, [searchModalOpen, inlineFindOpen]);

  const zoneToGroupMap = useMemo(() => {
    const map = new Map<string, ZoneGroup>();
    for (const g of groups) {
      for (const z of g.zones) {
        map.set(z.id, g);
      }
    }
    return map;
  }, [groups]);

  const searchState = useMemo(() => {
    const q = searchQuery.trim();
    const scoreAndSort = (list: MappedZone[]) => {
      if (!q) {
        return [...list].sort((a, b) => {
          const aInActive = activeGroup?.zoneIds.has(a.id) ? 0 : 1;
          const bInActive = activeGroup?.zoneIds.has(b.id) ? 0 : 1;
          if (aInActive !== bInActive) return aInActive - bInActive;
          const aPlayer = a.id === playerZoneId ? 0 : 1;
          const bPlayer = b.id === playerZoneId ? 0 : 1;
          if (aPlayer !== bPlayer) return aPlayer - bPlayer;
          return a.name.localeCompare(b.name);
        });
      }
      const qLower = q.toLowerCase();
      return list
        .map((z) => {
          const db = lookupAlbionMap(z.name);
          let score = scoreZoneQueryMatch(q, z.name);
          if (score === 0) {
            if (z.tier.toLowerCase().includes(qLower)) score = 150;
            else if (db?.mapType === 'outlands' && 'blackzone bz outlands'.includes(qLower)) score = 150;
          }
          return { zone: z, score };
        })
        .filter((item) => item.score > 0)
        .sort((a, b) => {
          const aInActive = activeGroup?.zoneIds.has(a.zone.id) ? 0 : 1;
          const bInActive = activeGroup?.zoneIds.has(b.zone.id) ? 0 : 1;
          if (a.score !== b.score) return b.score - a.score;
          if (aInActive !== bInActive) return aInActive - bInActive;
          return a.zone.name.localeCompare(b.zone.name);
        })
        .map((item) => item.zone);
    };

    const scopedList =
      searchScope === 'group' && activeGroup ? activeGroup.zones : zones;
    const primary = scoreAndSort(scopedList);
    if (
      q &&
      searchScope === 'group' &&
      activeGroup &&
      primary.length === 0 &&
      zones.length > activeGroup.zones.length
    ) {
      const otherZones = zones.filter((z) => !activeGroup.zoneIds.has(z.id));
      const fallback = scoreAndSort(otherZones);
      return { primary, fallback };
    }
    return { primary, fallback: [] as MappedZone[] };
  }, [zones, activeGroup, searchQuery, searchScope, playerZoneId]);

  const searchResults =
    searchState.primary.length > 0 ? searchState.primary : searchState.fallback;
  const showingCrossGroupFallback =
    searchState.primary.length === 0 && searchState.fallback.length > 0;

  const handlePickZoneFromFinder = (zoneId: string, forceMoveMe: boolean) => {
    if (forceMoveMe || moveMeOnPick) {
      onSetPlayerZone(zoneId);
    }
    onSelectZone(zoneId);
    setSearchModalOpen(false);
    setInlineFindOpen(false);
    setSearchQuery('');
    inlineSearchInputRef.current?.blur();
  };

  const quickIndex = useMemo(() => {
    const targetZones: Array<{
      zone: MappedZone;
      label: string;
      score: number;
      timerMs: number;
      hasReds: boolean;
    }> = [];
    const exitZones: Array<{
      zone: MappedZone;
      isBlackzone: boolean;
      mapType?: AlbionMapEntry['mapType'];
    }> = [];

    for (const z of dockZones) {
      const db = lookupAlbionMap(z.name);
      const match = getZoneFilterMatch(
        z,
        huntFilter === 'all' ? 'gold' : huntFilter,
        resourceFilter
      );
      const activeReds = getActiveRedsCount(z, nowMs);
      const hasReds = activeReds > 0;

      if (match.matches) {
        const effectiveTargetFilter = huntFilter === 'all' ? 'gold' : huntFilter;
        const summary = evaluateZoneChestSummary(z, nowMs, effectiveTargetFilter);
        const f = z.features ?? {};
        const legacyTimer =
          effectiveTargetFilter !== 'gathering' &&
          summary.totalChests > 0 &&
          summary.timedCount === 0
            ? f.timedChest?.timer && f.timedChest.timer > 0
              ? f.timedChest.timer
              : z.chestStatus === 'respawning' && z.chestRespawnMs > 0
              ? z.chestRespawnMs
              : 0
            : 0;
        const timerMs =
          effectiveTargetFilter === 'gathering'
            ? 0
            : summary.soonestOpenAtMs ?? (legacyTimer > nowMs ? legacyTimer : 0);
        const isFinished =
          effectiveTargetFilter !== 'gathering' &&
          (summary.openWindowCount > 0 ||
            (summary.totalChests > 0 &&
              summary.timedCount === 0 &&
              z.chestStatus === 'respawning' &&
              legacyTimer > 0 &&
              legacyTimer <= nowMs));
        targetZones.push({
          zone: z,
          label: isFinished
            ? `${match.label} · Window Open`
            : effectiveTargetFilter !== 'gathering' && summary.timedCount > 0
            ? `${match.label} · ${summary.timedCount}/${summary.totalChests} timed`
            : match.label,
          score: match.score,
          timerMs,
          hasReds,
        });
      }

      if (
        db?.mapType === 'outlands' ||
        db?.mapType === 'other' ||
        db?.mapType === 'royalBlue' ||
        db?.mapType === 'royalYellow' ||
        db?.mapType === 'royalRed' ||
        z.zoneKind === 'portal_city' ||
        z.tier === 'BZ' ||
        z.tier === 'Royal' ||
        z.tier === 'Brecilien'
      ) {
        exitZones.push({
          zone: z,
          isBlackzone: db?.mapType === 'outlands' || z.tier === 'BZ',
          mapType: db?.mapType,
        });
      }
    }

    targetZones.sort((a, b) => b.score - a.score);
    return { targetZones, exitZones };
  }, [dockZones, nowMs, huntFilter, resourceFilter]);

  const filterTitle =
    huntFilter === 'gold'
      ? 'Golden Chests'
      : huntFilter === 'green'
      ? 'Green Chests'
      : huntFilter === 'gathering'
      ? 'Gathering Nodes'
      : 'Golden Targets';

  const bestRouteButtonLabel =
    huntFilter === 'gold'
      ? 'Best Gold Route'
      : huntFilter === 'green'
      ? 'Best Green Route'
      : huntFilter === 'gathering'
      ? 'Best Gather Route'
      : 'Best Route';

  return (
    <>
      {/* UNIFIED TOP BAR: Single Responsive Row (Zero Overlap on Narrow Screens) */}
      <div
        className={`fixed inset-x-3 md:inset-x-4 z-40 flex items-start justify-between gap-2 pointer-events-none ${
          isRoomClientMode ? 'top-[calc(var(--room-bar-offset,56px)+8px)]' : 'top-2.5'
        }`}
      >
        {/* TOP-LEFT: Compact Active Jump, + Jump & Run Filter */}
        <div className="min-w-0 flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
            {activeGroup && (
              <button
                type="button"
                onClick={() => {
                  const next = !jumpListOpen;
                  setJumpListOpen(next);
                  setFilterMenuOpen(false);
                  setInfoMenuOpen(false);
                  setWorldMenuOpen(false);
                  if (next) setRightTab(null);
                }}
                title="Open Jump Groups Watch List"
                style={{
                  backgroundColor: activeGroup.palette.badgeBg,
                  borderColor: jumpListOpen ? '#ffffff' : activeGroup.palette.badgeBorder,
                  color: activeGroup.palette.badgeText,
                }}
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-bold shadow-lg backdrop-blur-md hover:brightness-110 transition-all whitespace-nowrap shrink-0 max-w-[44vw] sm:max-w-[230px]"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0 ring-2 ring-white/25"
                  style={{ backgroundColor: activeGroup.palette.dot }}
                />
                <span className="truncate">{activeGroup.label}</span>
                {activeGroup.hasHome && (
                  <span title={`Home: ${activeGroup.homeZone?.name ?? ''}`} className="shrink-0">
                    🏠
                  </span>
                )}
                <span className="text-white/45 shrink-0">·</span>
                <span className="font-mono text-[11px] tabular-nums opacity-90 shrink-0">
                  {activeGroup.zones.length}m
                </span>
                <span className="text-[10px] opacity-80 shrink-0">
                  {jumpListOpen ? '▴' : '▾'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenNewJumpModal}
              title="Start a new separate Jump Group"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/75 text-sky-100 text-xs font-bold shadow-lg backdrop-blur-md transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">+ Jump</span>
              <span className="hidden sm:inline">+ New Jump</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !filterMenuOpen;
                setFilterMenuOpen(next);
                setJumpListOpen(false);
                setInfoMenuOpen(false);
                setWorldMenuOpen(false);
                if (next) setRightTab(null);
              }}
              title={filterMenuOpen ? 'Hide filter menu' : 'Show run filter menu'}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-bold shadow-lg backdrop-blur-md transition-all whitespace-nowrap shrink-0 ${
                huntFilter === 'gold'
                  ? 'bg-amber-950/90 border-amber-400/80 text-amber-200 hover:bg-amber-900'
                  : huntFilter === 'green'
                  ? 'bg-emerald-950/90 border-emerald-400/80 text-emerald-200 hover:bg-emerald-900'
                  : huntFilter === 'gathering'
                  ? 'bg-teal-950/90 border-teal-400/80 text-teal-200 hover:bg-teal-900'
                  : 'bg-gray-900/90 border-gray-500/80 text-white hover:bg-gray-800'
              }`}
            >
              {huntFilter === 'green' ? (
                <ChestIcon tier="green" className="w-3.5 h-3.5 shrink-0" />
              ) : huntFilter === 'gathering' ? (
                <ResourceIcon type="fibre" className="w-3.5 h-3.5 shrink-0" />
              ) : huntFilter === 'gold' ? (
                <ChestIcon tier="yellow" className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <span className="text-xs leading-none">🌐</span>
              )}
              <span className="sm:hidden">
                {huntFilter === 'gold'
                  ? 'Gold'
                  : huntFilter === 'green'
                  ? 'Green'
                  : huntFilter === 'gathering'
                  ? 'Gather'
                  : 'All'}
              </span>
              <span className="hidden sm:inline">
                {huntFilter === 'gold'
                  ? 'Gold Chest'
                  : huntFilter === 'green'
                  ? 'Green Chest'
                  : huntFilter === 'gathering'
                  ? resourceFilter === 'all'
                    ? 'Gathering'
                    : `Gather: ${resourceFilter.charAt(0).toUpperCase() + resourceFilter.slice(1)}`
                  : 'All Maps'}
              </span>
              <span className="text-[10px] opacity-80">{filterMenuOpen ? '▴' : '▾'}</span>
            </button>

            {onChangeWorldJumpFilter &&
              (() => {
                const effectiveCap = isRoomClientMode ? (maxLiveWorldJumps ?? 2) : null;
                if (effectiveCap !== null && effectiveCap <= 0) return null;
                const allowedLevels = ([0, 1, 2, 3, 4, 5, 6, 99] as WorldJumpFilterLevel[]).filter(
                  (lvl) =>
                    effectiveCap === null
                      ? true
                      : lvl === 0
                      ? true
                      : lvl === 99
                      ? effectiveCap >= 100
                      : lvl <= effectiveCap
                );

                if (isRoomClientMode) {
                  const activeLabel =
                    worldJumpFilter === 0
                      ? 'World'
                      : worldJumpFilter === 99
                      ? 'World: All'
                      : `World ≤${worldJumpFilter}J`;
                  const hasUnlockedHigher = allowedLevels.some((lvl) => {
                    if (lvl === 0 || lvl <= worldJumpFilter) return false;
                    const count =
                      lvl === 99 ? mergeCountAll : mergeCountsByHop?.[lvl] ?? 0;
                    const prev =
                      lvl <= 1
                        ? 0
                        : lvl === 99
                        ? mergeCountsByHop?.[6] ?? 0
                        : mergeCountsByHop?.[(lvl - 1) as 1 | 2 | 3 | 4 | 5] ?? 0;
                    return count > prev;
                  });
                  return (
                    <div ref={worldMenuRef} className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !worldMenuOpen;
                          setWorldMenuOpen(next);
                          if (next) {
                            setJumpListOpen(false);
                            setFilterMenuOpen(false);
                            setInfoMenuOpen(false);
                            setRightTab(null);
                          }
                        }}
                        title={`World Jump Filter (server max: ${
                          effectiveCap !== null && effectiveCap >= 100
                            ? 'All'
                            : `≤${effectiveCap} jump${effectiveCap === 1 ? '' : 's'}`
                        })`}
                        className={`relative inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-bold shadow-lg backdrop-blur-md transition-all whitespace-nowrap shrink-0 ${
                          worldMenuOpen || worldJumpFilter > 0
                            ? 'bg-cyan-950/90 border-cyan-400/80 text-cyan-100 hover:bg-cyan-900'
                            : 'bg-slate-900/92 border-teal-500/45 text-slate-200 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <span className="text-xs leading-none" aria-hidden="true">
                          🌍
                        </span>
                        <span className="sm:hidden">
                          {worldJumpFilter === 0
                            ? 'World'
                            : worldJumpFilter === 99
                            ? 'All'
                            : `≤${worldJumpFilter}J`}
                        </span>
                        <span className="hidden sm:inline">{activeLabel}</span>
                        <span className="text-[10px] opacity-80">{worldMenuOpen ? '▴' : '▾'}</span>
                        {worldJumpFilter === 0 && hasUnlockedHigher && (
                          <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-cyan-300 ring-2 ring-slate-950" />
                        )}
                      </button>

                      {worldMenuOpen && (
                        <div
                          onPointerDown={(e) => e.stopPropagation()}
                          className="absolute left-0 top-full mt-2 w-60 rounded-2xl frosted-background border border-teal-500/50 shadow-2xl p-2.5 space-y-2 z-50 text-xs text-white"
                        >
                          <div className="flex items-center justify-between gap-2 px-1">
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-200">
                              World Jump
                            </span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-200">
                              Max:{' '}
                              {effectiveCap !== null && effectiveCap >= 100
                                ? 'All'
                                : `≤${effectiveCap}J`}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-1">
                            {allowedLevels.map((lvl) => {
                              const isActive = worldJumpFilter === lvl;
                              const hopCount =
                                lvl === 0
                                  ? 0
                                  : lvl === 99
                                  ? mergeCountAll
                                  : mergeCountsByHop?.[lvl] ?? 0;
                              const prevHopCount =
                                lvl <= 1
                                  ? 0
                                  : lvl === 99
                                  ? mergeCountsByHop?.[6] ?? 0
                                  : mergeCountsByHop?.[(lvl - 1) as 1 | 2 | 3 | 4 | 5] ?? 0;
                              const unlocksMore = lvl > 0 && hopCount > prevHopCount;
                              return (
                                <button
                                  key={lvl}
                                  type="button"
                                  onClick={() => {
                                    onChangeWorldJumpFilter(lvl);
                                    setWorldMenuOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left font-bold transition-all ${
                                    isActive
                                      ? lvl === 0
                                        ? 'bg-emerald-500/25 border-emerald-300/80 text-emerald-100'
                                        : 'bg-cyan-400 border-cyan-200 text-slate-950'
                                      : 'bg-slate-900/80 border-slate-700/80 text-slate-200 hover:bg-slate-800 hover:border-cyan-500/50'
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5">
                                    <span>
                                      {lvl === 0
                                        ? 'Off (Origin only)'
                                        : lvl === 99
                                        ? 'All reachable'
                                        : `Within ${lvl} jump${lvl === 1 ? '' : 's'}`}
                                    </span>
                                    {!isActive && unlocksMore && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 shrink-0" />
                                    )}
                                  </span>
                                  {lvl > 0 && (
                                    <span
                                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                                        isActive
                                          ? 'bg-slate-950/20 text-slate-950'
                                          : 'bg-cyan-500/15 text-cyan-200'
                                      }`}
                                    >
                                      {hopCount}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    title="Live World-Jump Filter: switch between Off (Origin Jump Groups), 1–6 Open-World jumps, or All reachable groups"
                    className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-xl bg-slate-900/92 border border-teal-500/45 shadow-lg backdrop-blur-md whitespace-nowrap shrink-0"
                  >
                    <span className="text-[11px] px-0.5 select-none" aria-hidden="true">
                      🌍
                    </span>
                    {allowedLevels.map((lvl) => {
                      const isActive = worldJumpFilter === lvl;
                      const hopCount =
                        lvl === 0 ? 0 : lvl === 99 ? mergeCountAll : mergeCountsByHop?.[lvl] ?? 0;
                      const prevHopCount =
                        lvl <= 1
                          ? 0
                          : lvl === 99
                          ? mergeCountsByHop?.[6] ?? 0
                          : mergeCountsByHop?.[(lvl - 1) as 1 | 2 | 3 | 4 | 5] ?? 0;
                      const unlocksMore = lvl > 0 && hopCount > prevHopCount;

                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => onChangeWorldJumpFilter(lvl)}
                          title={
                            lvl === 0
                              ? 'Off — Show Origin Jump Groups only'
                              : lvl === 99
                              ? `All — Merge ALL reachable Jump Groups across the World Map (${hopCount} merge${
                                  hopCount === 1 ? '' : 's'
                                } available)`
                              : `Merge Jump Groups within ≤${lvl} Open-World jump${
                                  lvl === 1 ? '' : 's'
                                } (${hopCount} merge${hopCount === 1 ? '' : 's'} available)`
                          }
                          className={`relative px-1.5 py-0.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-all ${
                            isActive
                              ? lvl === 0
                                ? 'bg-emerald-500/30 border border-emerald-300 text-emerald-100 shadow-sm'
                                : 'bg-cyan-400 border border-cyan-200 text-slate-950 font-extrabold shadow-sm'
                              : unlocksMore
                              ? 'text-cyan-200 hover:text-white hover:bg-cyan-500/20 border border-cyan-500/40'
                              : 'text-slate-300 hover:text-white hover:bg-slate-800 border border-transparent'
                          }`}
                        >
                          {lvl === 0 ? 'Off' : lvl === 99 ? 'All' : lvl}
                          {!isActive && unlocksMore && (
                            <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-cyan-300" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

            {playerZone ? (
              <button
                type="button"
                onClick={onJumpToPlayer}
                title={`Jump to your character in ${playerZone.name} (Shortcut: J)`}
                className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-300/85 text-cyan-100 text-xs font-bold shadow-[0_0_14px_rgba(34,211,238,0.35)] backdrop-blur-md transition-all whitespace-nowrap shrink-0 max-w-[36vw] sm:max-w-[180px]"
              >
                <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{playerZone.name}</span>
              </button>
            ) : selectedZone ? (
              <button
                type="button"
                onClick={() => onSetPlayerZone(selectedZone.id)}
                title={`Mark your character in ${selectedZone.name} (Shortcut: M)`}
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl bg-cyan-950/85 hover:bg-cyan-600/50 border border-cyan-500/65 text-cyan-200 hover:text-white text-xs font-bold shadow-lg backdrop-blur-md transition-colors whitespace-nowrap shrink-0"
              >
                <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">I&apos;m Here</span>
                <span className="hidden sm:inline">Me: {selectedZone.name}</span>
              </button>
            ) : null}
          </div>

          {/* Watchable Jump Groups List Panel */}
          {jumpListOpen && groups.length > 0 && (
            <div className="w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl frosted-background border border-slate-600/85 shadow-2xl p-2.5 space-y-2 pointer-events-auto">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-white whitespace-nowrap">Jump Groups</span>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap">
                    {groups.length}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setJumpListOpen(false);
                      onOpenWorldBridges();
                    }}
                    title="Find 1/2/3/4/6-jump Open-World bridges to merge Jump Groups"
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors whitespace-nowrap flex items-center gap-1 ${
                      worldBridgeCount > 0
                        ? 'bg-teal-500/25 border-teal-400 text-teal-100 hover:bg-teal-500/40'
                        : 'bg-slate-800 border-slate-600 text-teal-200 hover:text-white'
                    }`}
                  >
                    <span>🌍</span>
                    <span>{worldBridgeCount > 0 ? `${worldBridgeCount} Bridge` : 'Bridges'}</span>
                  </button>
                  {zones.length >= 2 && (
                    <button
                      type="button"
                      onClick={onTidyGroups}
                      title="Organize all maps inside every Jump Group cleanly (Shift+O)"
                      className="px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/60 text-emerald-100 text-[10px] font-bold whitespace-nowrap shrink-0"
                    >
                      Organize
                    </button>
                  )}
                  {groups.length > 1 && (
                    <button
                      type="button"
                      onClick={onToggleIsolateActiveJump}
                      title={
                        isolateActiveJump
                          ? 'Focused on Active Jump — click to show all jump groups'
                          : 'Showing all jump groups — click to watch only the Active Jump'
                      }
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                        isolateActiveJump
                          ? 'bg-amber-500/25 border-amber-400/80 text-amber-200'
                          : 'bg-slate-800 border-slate-600 text-slate-200 hover:text-white'
                      }`}
                    >
                      {isolateActiveJump ? 'Active Only' : 'Show All'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setJumpListOpen(false)}
                    className="text-xs text-slate-400 hover:text-white px-1.5 py-0.5"
                    title="Close Jump List"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {onChangeWorldJumpFilter && (
                <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-xl bg-slate-950/75 border border-slate-800">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeWorldJumpFilter(0)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                        worldJumpFilter === 0
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      Origin ({originGroupCount ?? groups.length})
                    </button>
                    {worldJumpFilter > 0 && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-cyan-500/20 border border-cyan-400/70 text-cyan-200">
                        Merged ({groups.length}) ·{' '}
                        {worldJumpFilter === 99 ? 'All World' : `≤${worldJumpFilter}J`}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {worldJumpFilter > 0 &&
                      (originGroupCount ?? groups.length) > groups.length &&
                      onSaveVirtualMerges && (
                        <button
                          type="button"
                          onClick={() => void onSaveVirtualMerges()}
                          title="Save these filtered World merges permanently to your map"
                          className="px-2 py-0.5 rounded-md bg-teal-500 hover:bg-teal-400 text-slate-950 text-[10px] font-extrabold transition-colors"
                        >
                          💾 Save
                        </button>
                      )}
                  </div>
                </div>
              )}

              <div className="max-h-[52vh] overflow-y-auto flex flex-col gap-1 pr-0.5">
                {groups.map((grp) => {
                  const isCurrent = activeGroup?.id === grp.id;
                  const pvpZoneCount = grp.zones.filter(
                    (z) => getActiveRedsCount(z, nowMs) > 0
                  ).length;
                  const mergedMeta =
                    grp.zones.length > 0 ? mergedMetaByZoneId?.get(grp.zones[0].id) : undefined;
                  const isMergedGroup = Boolean(mergedMeta && mergedMeta.originGroupCount > 1);

                  return (
                    <div
                      key={grp.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xl border transition-colors ${
                        isCurrent
                          ? 'bg-sky-500/15 border-sky-400/90 shadow-md'
                          : 'bg-slate-900/85 border-slate-700/80 hover:border-slate-500'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onFocusGroup(grp)}
                        className="flex-1 min-w-0 text-left space-y-0.5"
                      >
                        <div className="flex items-center gap-1.5 text-xs">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: grp.palette.dot }}
                          />
                          <span className="font-bold text-white shrink-0">{grp.label}</span>
                          {!isRoomClientMode && grp.teamNames.length > 0 && (
                            <span
                              title={`Mapped by: ${grp.teamNames.join(', ')}`}
                              className="px-1.5 py-0 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10px] font-bold truncate max-w-[120px]"
                            >
                              👥 {grp.teamNames.slice(0, 2).join(', ')}
                              {grp.teamNames.length > 2 ? ` +${grp.teamNames.length - 2}` : ''}
                            </span>
                          )}
                          {grp.hasHome ? (
                            <span className="text-[10px] font-bold text-emerald-300 truncate">
                              · 🏠 {grp.homeZone?.name ?? 'Home'}
                            </span>
                          ) : grp.zones.length === 1 ? (
                            <span className="text-[10px] font-medium text-amber-300/90 shrink-0">
                              · Temp (1m)
                            </span>
                          ) : isCurrent ? (
                            <span className="text-[10px] font-semibold text-sky-300 shrink-0">
                              · Viewing
                            </span>
                          ) : null}
                          {playerZone && grp.zoneIds.has(playerZone.id) && (
                            <span
                              title={`Your character is in ${playerZone.name}`}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-500/25 border border-cyan-400/75 text-cyan-200 text-[10px] font-extrabold shrink-0"
                            >
                              <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                              <span className="max-w-[74px] truncate">{playerZone.name}</span>
                            </span>
                          )}
                          <span className="text-slate-400 font-mono text-[11px] ml-auto tabular-nums shrink-0">
                            {grp.zones.length}m
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums">
                          {grp.largeGoldCount > 0 && (
                            <span className="text-amber-300 font-extrabold">
                              👑 {grp.largeGoldCount} Large
                            </span>
                          )}
                          {grp.smallGoldCount > 0 && (
                            <span className="text-yellow-200 font-semibold">
                              {grp.smallGoldCount} Small
                            </span>
                          )}
                          {grp.greenCount > 0 && (
                            <span className="text-emerald-300 font-semibold">
                              {grp.greenCount} Green
                            </span>
                          )}
                          {pvpZoneCount > 0 && (
                            <span className="text-fuchsia-300 font-bold">
                              ⚔️ {pvpZoneCount} PvP
                            </span>
                          )}
                          {grp.openWindowCount > 0 && (
                            <span className="text-emerald-300 font-bold">
                              🔔 {grp.openWindowCount} Open
                            </span>
                          )}
                          {grp.nextChestOpenAtMs && grp.nextChestOpenAtMs > nowMs && (
                            <span className="text-amber-200 font-bold">
                              ⏱ {formatShortDuration(grp.nextChestOpenAtMs - nowMs)}
                              {grp.nextChestZoneName ? ` (${grp.nextChestZoneName})` : ''}
                            </span>
                          )}
                          {grp.overdueCount > 0 && (
                            <span className="text-orange-300 font-semibold">
                              ⏳ {grp.overdueCount} Overdue
                            </span>
                          )}
                          {grp.largeGoldCount === 0 &&
                            grp.smallGoldCount === 0 &&
                            grp.greenCount === 0 &&
                            pvpZoneCount === 0 &&
                            grp.timedChestCount === 0 && (
                              <span className="text-slate-400 font-sans">Road links</span>
                            )}
                        </div>

                        {isMergedGroup && mergedMeta && (
                          <div className="flex items-center gap-1 text-[10px] font-bold text-cyan-200 truncate">
                            <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 border border-dashed border-cyan-400/60 shrink-0">
                              ✨ Upgraded ({mergedMeta.originLabels.join(' + ')})
                            </span>
                          </div>
                        )}

                        {grp.previewNames.length > 0 && (
                          <div className="text-[10px] text-slate-400 truncate">
                            {grp.previewNames.join(' → ')}
                            {grp.zones.length > grp.previewNames.length ? ' …' : ''}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        title={
                          grp.hasHome
                            ? `Deactivate Active Home (${grp.homeZone?.name ?? grp.label})`
                            : `Set ${grp.label} as the single Active Home`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleGroupHome(grp);
                        }}
                        className={`h-7 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                          grp.hasHome
                            ? 'bg-emerald-600/40 hover:bg-emerald-600/55 border-emerald-400 text-emerald-100'
                            : 'bg-slate-800/80 hover:bg-slate-700 border-slate-700 hover:border-emerald-400/60 text-slate-400 hover:text-white'
                        }`}
                      >
                        <span>🏠</span>
                        <span>{grp.hasHome ? 'Active' : 'Off'}</span>
                      </button>

                      <button
                        type="button"
                        title={`Delete ${grp.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestDeleteGroup(grp);
                        }}
                        className="w-7 h-7 rounded-lg bg-slate-800/80 hover:bg-red-600/85 border border-slate-700 hover:border-red-400 text-slate-300 hover:text-white flex items-center justify-center text-xs shrink-0 transition-colors"
                      >
                        🗑
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Collapsible Run Filter Menu */}
          {filterMenuOpen && (
            <div className="w-60 rounded-2xl frosted-background border border-gray-600/80 shadow-2xl p-2.5 space-y-2.5 pointer-events-auto">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-300">
                  Run Filter
                </span>
                <button
                  type="button"
                  onClick={() => setFilterMenuOpen(false)}
                  className="text-xs text-gray-400 hover:text-white px-1"
                  title="Hide filter menu"
                >
                  ✕
                </button>
              </div>

              <div className="flex flex-col gap-1">
                {(
                  [
                    {
                      id: 'gold',
                      label: 'Gold Chest',
                      active: 'bg-amber-500 text-slate-950 font-bold border-amber-300',
                      icon: <ChestIcon tier="yellow" className="w-4 h-4 shrink-0" />,
                    },
                    {
                      id: 'green',
                      label: 'Green Chest',
                      active: 'bg-emerald-500 text-slate-950 font-bold border-emerald-300',
                      icon: <ChestIcon tier="green" className="w-4 h-4 shrink-0" />,
                    },
                    {
                      id: 'gathering',
                      label: 'Gathering',
                      active: 'bg-teal-400 text-slate-950 font-bold border-teal-200',
                      icon: <ResourceIcon type="fibre" className="w-4 h-4 shrink-0" />,
                    },
                    {
                      id: 'all',
                      label: 'All',
                      active: 'bg-white text-slate-950 font-bold border-white',
                      icon: <span className="w-4 text-center text-xs leading-none">🌐</span>,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onChangeHuntFilter(tab.id)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs border transition-colors text-left ${
                      huntFilter === tab.id
                        ? tab.active
                        : 'bg-gray-800/80 border-gray-700/80 text-gray-200 hover:text-white hover:bg-gray-700/90 font-medium'
                    }`}
                  >
                    {tab.icon}
                    <span className="flex-1">{tab.label}</span>
                    {huntFilter === tab.id && <span className="text-[10px]">✓</span>}
                  </button>
                ))}
              </div>

              {huntFilter === 'gathering' && (
                <div className="pt-1 border-t border-gray-700/70">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-teal-300/90 px-1 mb-1">
                    Resource Type
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'all', label: 'All Nodes' },
                        { id: 'fiber', label: 'Fiber' },
                        { id: 'ore', label: 'Ore' },
                        { id: 'hide', label: 'Hide' },
                        { id: 'wood', label: 'Wood' },
                        { id: 'stone', label: 'Stone' },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onChangeResourceFilter(r.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                          resourceFilter === r.id
                            ? 'bg-teal-500 text-slate-950 font-bold'
                            : 'bg-gray-800/80 text-gray-200 hover:text-white hover:bg-gray-700'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-1.5 border-t border-gray-700/70 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={onToggleSkipHostiles}
                  title="Skip zones with flagged PvP hostiles when calculating Best Route"
                  className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors text-left flex items-center justify-between ${
                    skipHostiles
                      ? 'bg-fuchsia-600/35 border-fuchsia-400 text-fuchsia-100'
                      : 'bg-gray-800/85 border-gray-600 text-gray-200 hover:text-white'
                  }`}
                >
                  <span>{skipHostiles ? '🛡 Skip PvP' : '⚔️ Include PvP'}</span>
                  <span className="text-[10px] uppercase">{skipHostiles ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onBestRoute();
                    setFilterMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 border border-indigo-400/70 text-white transition-colors text-center"
                >
                  👑 {bestRouteButtonLabel}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* TOP-RIGHT: Client App Installer + Unified Info Menu Trigger + Drawer */}
        <div className="relative shrink-0 flex flex-col items-end pointer-events-auto">
          <div className="flex items-center gap-1.5">
            {!isRoomClientMode && onOpenServerRooms && (
              <button
                type="button"
                onClick={onOpenServerRooms}
                title={`Server Admin — ${roomClientsOnline} client${roomClientsOnline === 1 ? '' : 's'} connected in ${activeRoomCount} active room${activeRoomCount === 1 ? '' : 's'}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-950/90 hover:bg-indigo-900 border border-indigo-400/60 text-indigo-100 text-xs font-bold shadow-lg backdrop-blur-md transition-colors whitespace-nowrap shrink-0"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    roomClientsOnline > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                  }`}
                />
                <span>Team Rooms</span>
                <span
                  className={`px-1.5 py-0 rounded border font-mono text-[10px] ${
                    roomClientsOnline > 0
                      ? 'bg-emerald-500/25 border-emerald-400/50 text-emerald-200'
                      : 'bg-slate-800/90 border-slate-600 text-slate-300'
                  }`}
                >
                  {roomClientsOnline} on{activeRoomCount > 0 ? ` · ${activeRoomCount}r` : ''}
                </span>
              </button>
            )}
            {!isRoomClientMode && onOpenResetAll && (
              <button
                type="button"
                onClick={onOpenResetAll}
                title="Clean all jumps and reset app to empty"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-950/90 hover:bg-rose-900 border border-rose-500/50 text-rose-100 text-xs font-bold shadow-lg backdrop-blur-md transition-colors whitespace-nowrap shrink-0"
              >
                <span>Clean All</span>
              </button>
            )}
            {!isRoomClientMode && (
              <PWAInstallButton
                variant="toolbar"
                mirrorLiveStatus={mirrorLiveStatus}
                mirrorPeerCount={mirrorPeerCount}
                onOpenSyncPanel={onOpenRoomSync}
              />
            )}
            <button
              type="button"
              onClick={() => {
                const next = !infoMenuOpen;
                setInfoMenuOpen(next);
                if (next) {
                  setJumpListOpen(false);
                  setFilterMenuOpen(false);
                  setWorldMenuOpen(false);
                  setRightTab(null);
                }
              }}
              title={`Info Menu · ${serverSched.tierLabel} (${serverSched.utcClockShort})`}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold shadow-lg backdrop-blur-md transition-all whitespace-nowrap shrink-0 ${
              infoMenuOpen
                ? 'bg-slate-800 border-white/80 text-white'
                : totalHostileCount > 0
                ? 'bg-fuchsia-950/90 border-fuchsia-400/80 text-fuchsia-100 hover:bg-fuchsia-900'
                : openChestWindowCount > 0
                ? 'bg-emerald-950/90 border-emerald-400/80 text-emerald-100 hover:bg-emerald-900'
                : 'bg-slate-900/92 border-slate-600/85 text-slate-100 hover:bg-slate-800'
            }`}
          >
            {serverSched.effectiveTier === 'peak' ? (
              <Flame className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            ) : serverSched.effectiveTier === 'moderate' ? (
              <Zap className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
            )}
            <Info className="w-3.5 h-3.5 text-slate-300 shrink-0 sm:hidden" />
            <span>Info</span>
            {totalHostileCount > 0 && (
              <>
                <span className="text-white/35">·</span>
                <span className="font-mono tabular-nums text-fuchsia-300 font-extrabold">
                  ⚔️ {totalHostileCount}
                </span>
              </>
            )}
            {openChestWindowCount > 0 ? (
              <>
                <span className="text-white/35">·</span>
                <span className="font-mono tabular-nums text-emerald-300 font-extrabold">
                  🔔 {openChestWindowCount}
                </span>
              </>
            ) : infoChestRows.length > 0 ? (
              <>
                <span className="text-white/35">·</span>
                <span className="font-mono tabular-nums text-amber-300">
                  ⏱ {infoChestRows.length}
                </span>
              </>
            ) : null}
            <span className="text-[10px] opacity-80">{infoMenuOpen ? '▴' : '▾'}</span>
          </button>
          </div>

          {infoMenuOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-2 w-[min(23rem,calc(100vw-1.5rem))] max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-2xl frosted-background border border-slate-600/85 shadow-2xl divide-y divide-slate-800 text-xs text-white"
            >
              {/* 1. Server Activity & UTC Clock */}
              <div className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-100 flex items-center gap-1.5">
                      {serverSched.effectiveTier === 'peak' ? (
                        <Flame className="w-4 h-4 text-amber-300 shrink-0" />
                      ) : serverSched.effectiveTier === 'moderate' ? (
                        <Zap className="w-4 h-4 text-sky-300 shrink-0" />
                      ) : (
                        <Moon className="w-4 h-4 text-indigo-300 shrink-0" />
                      )}
                      <span>Americas · {serverSched.tierLabel}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {serverSched.scheduleSummary}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInfoMenuOpen(false)}
                    className="text-slate-400 hover:text-white px-1.5 py-0.5"
                    title="Close Info Menu"
                  >
                    ✕
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 font-mono">
                  <div>
                    <div className="text-[10px] text-slate-400 font-sans">UTC Server Clock</div>
                    <div className="text-sm font-bold text-white tabular-nums">
                      {serverSched.utcClockFull}
                    </div>
                    {showLocalTime && (
                      <div className="text-[10px] text-sky-300 tabular-nums">
                        Local: {serverSched.localClockFull}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-slate-400 font-sans">Next Spawn Tick</div>
                    <div className="text-sm font-bold text-amber-300 tabular-nums">
                      {formatCountdown(serverSched.nextTickInMs).slice(3)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      Every {serverSched.checkIntervalMins}m
                    </div>
                  </div>
                </div>

                {serverSched.isMaintenanceWindow && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-red-950/80 border border-red-500/60 text-[11px] text-red-200">
                    Daily Maintenance window (~10:00 UTC) in progress or imminent.
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-400">
                    Activity Override {serverSched.isManualOverride ? '(Manual)' : '(Auto UTC)'}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'peak', label: 'Peak 7.5m' },
                        { id: 'moderate', label: 'Mod 15m' },
                        { id: 'offpeak', label: 'Off 22.5m' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeScheduleOverride(opt.id)}
                        className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border transition-colors whitespace-nowrap ${
                          scheduleOverride === opt.id
                            ? 'bg-amber-500 text-slate-950 border-amber-300'
                            : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={onToggleShowLocalTime}
                    className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                      showLocalTime
                        ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {showLocalTime ? 'Local + UTC: On' : 'Show Local Time'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleSoundEnabled}
                    className={`flex items-center gap-1 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                      soundEnabled
                        ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    {soundEnabled ? (
                      <Bell className="w-3.5 h-3.5" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5" />
                    )}
                    <span>{soundEnabled ? 'Chime On' : 'Muted'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => playWindowOpenChime()}
                    title="Test chime sound"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 shrink-0"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* 2. PvP Hostiles (Only shown when active hostiles are spotted) */}
              {hostileZones.length > 0 && (
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-fuchsia-200">
                      <ShieldAlert className="w-4 h-4 text-fuchsia-300 shrink-0" />
                      <span>PvP Hostiles</span>
                      <span className="text-slate-400 font-normal">·</span>
                      <span className="font-mono tabular-nums text-fuchsia-300">
                        {totalHostileCount} in {hostileZones.length}{' '}
                        {hostileZones.length === 1 ? 'map' : 'maps'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onToggleSkipHostiles}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors whitespace-nowrap ${
                        skipHostiles
                          ? 'bg-fuchsia-600/35 border-fuchsia-400 text-fuchsia-100'
                          : 'bg-slate-800 border-slate-600 text-slate-300 hover:text-white'
                      }`}
                    >
                      {skipHostiles ? 'Skip PvP: On' : 'Skip PvP: Off'}
                    </button>
                  </div>

                  <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                    {hostileZones.map((item) => (
                      <button
                        key={item.zone.id}
                        type="button"
                        onClick={() => {
                          onSelectZone(item.zone.id);
                          setInfoMenuOpen(false);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-fuchsia-950/50 hover:bg-fuchsia-900/60 border border-fuchsia-500/35 text-left transition-colors"
                      >
                        <span className="font-semibold text-fuchsia-100 truncate">
                          {item.zone.name}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-fuchsia-300 shrink-0">
                          {item.count} PvP
                          {item.remainingMs > 0
                            ? ` · ${formatShortDuration(item.remainingMs)}`
                            : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Active Chest Timers Summary + Dashboard Link */}
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-slate-100">
                    <Timer className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>Chest Timers</span>
                    {infoChestRows.length > 0 && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className="font-mono tabular-nums text-emerald-300">
                          {infoChestRows.length} active
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenGoldenFinder('timers');
                    }}
                    className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline whitespace-nowrap"
                  >
                    {infoChestRows.length > 0 ? 'Manage All' : 'Quick Add'}
                  </button>
                </div>

                {infoChestRows.length > 0 && (
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                    {infoChestRows.slice(0, 6).map((row) => {
                      const ev = row.evaluated;
                      const statusText =
                        ev.stage === 'window_open'
                          ? 'Open Now'
                          : ev.stage === 'overdue'
                          ? 'Max Window'
                          : formatShortDuration(Math.max(0, ev.windowOpenAtMs - nowMs));
                      const statusColor =
                        ev.stage === 'window_open'
                          ? 'text-emerald-300 font-bold'
                          : ev.stage === 'overdue'
                          ? 'text-orange-300 font-semibold'
                          : ev.stage === 'despawning'
                          ? 'text-sky-300'
                          : 'text-amber-300';

                      return (
                        <button
                          key={row.rowKey}
                          type="button"
                          onClick={() => {
                            if (row.zoneId) {
                              onSelectZone(row.zoneId);
                              setInfoMenuOpen(false);
                            } else {
                              setInfoMenuOpen(false);
                              onOpenGoldenFinder('timers');
                            }
                          }}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-left transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-white truncate">
                              {row.zoneName}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {row.slotLabel} · @{formatUtcClockHHMM(ev.windowOpenAtMs)}
                              {showLocalTime
                                ? ` (${formatLocalClockHHMM(ev.windowOpenAtMs)})`
                                : ''}
                            </div>
                          </div>
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${statusColor}`}
                          >
                            {statusText}
                          </span>
                        </button>
                      );
                    })}
                    {infoChestRows.length > 6 && (
                      <div className="text-[11px] text-slate-400 text-center pt-0.5">
                        +{infoChestRows.length - 6} more in Chest Timers
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setInfoMenuOpen(false);
                    onOpenGoldenFinder('timers');
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/65 text-emerald-100 font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Timer className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Open Chest Timers
                    {activeChestTimerCount > 0 ? ` (${activeChestTimerCount})` : ''}
                  </span>
                </button>
              </div>

              {/* 4. Quick Tools & Group View Controls */}
              <div className="p-3.5 space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Tools &amp; Views
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenGoldenFinder('finder');
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Compass className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    <span className="truncate">Finder &amp; Routes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenAiScout();
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/50 text-indigo-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0 text-indigo-300" />
                    <span className="truncate">Ava AI Scout</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenAvaNamer();
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-800/85 hover:bg-slate-700 border border-slate-600/80 text-slate-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Tag className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                    <span className="truncate">Ava Namer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenRoomSync();
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-800/85 hover:bg-slate-700 border border-slate-600/80 text-slate-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                    <span className="truncate">Server Client &amp; Sync</span>
                  </button>
                </div>

                {(groups.length > 1 || zones.length >= 2) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {groups.length > 1 && (
                      <button
                        type="button"
                        onClick={onToggleIsolateActiveJump}
                        className={`flex-1 py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap ${
                          isolateActiveJump
                            ? 'bg-amber-500/25 border-amber-400/80 text-amber-200'
                            : 'bg-slate-800/90 border-slate-700 text-slate-200 hover:text-white'
                        }`}
                      >
                        {isolateActiveJump ? 'Active Jump Only' : 'Showing All Jumps'}
                      </button>
                    )}
                    {zones.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          onTidyGroups();
                          setInfoMenuOpen(false);
                        }}
                        className="py-1.5 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/60 text-emerald-100 text-[11px] font-bold whitespace-nowrap"
                      >
                        Organize Map
                      </button>
                    )}
                    {onToggleAutoOrganizeMaps && (
                      <button
                        type="button"
                        onClick={onToggleAutoOrganizeMaps}
                        className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-colors ${
                          autoOrganizeMaps
                            ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                            : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                      >
                        Auto-Fix: {autoOrganizeMaps ? 'ON' : 'OFF'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM-CENTER STACK: Relink / Route Banners + Clean Action Bar (Top-Center Stays Completely Open) */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-2 pointer-events-none max-w-[92vw]">
        {relinkPortalLabel && (
          <div className="pointer-events-auto max-w-full px-3.5 py-1.5 rounded-full bg-sky-950/95 border border-sky-400 text-xs text-sky-100 backdrop-blur-md shadow-xl flex items-center gap-2 whitespace-nowrap overflow-hidden">
            <span className="truncate">
              🎯 Moving link <b>{relinkPortalLabel}</b> (keeps timer) — Click destination map
            </span>
            {onCancelRelink && (
              <button
                type="button"
                onClick={onCancelRelink}
                className="underline text-sky-200 hover:text-white font-semibold shrink-0"
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {plotRouteMode && (
          <div className="pointer-events-auto max-w-full px-4 py-1.5 rounded-full bg-blue-950/95 border border-blue-400 text-xs text-white backdrop-blur-md shadow-xl flex items-center gap-2 whitespace-nowrap">
            <span className="truncate">
              {!plotFromZoneId
                ? '🗺️ Click a zone on the map to start route'
                : '🗺️ Click destination zone to plot shortest path'}
            </span>
            <button
              type="button"
              onClick={onTogglePlotRoute}
              className="underline text-blue-200 hover:text-white font-semibold shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {!plotRouteMode && activeRoute?.found && (
          <div className="pointer-events-auto max-w-full px-4 py-1.5 rounded-full bg-blue-950/95 border border-blue-400 text-xs text-blue-100 backdrop-blur-md shadow-xl flex items-center gap-2 whitespace-nowrap overflow-hidden">
            <span className="shrink-0">⏱</span>
            <span className="truncate">
              Route ({activeRoute.totalHops} hops to{' '}
              <b>{activeRoute.targetZone?.name}</b>)
              {activeRoute.bottleneckSize ? ` · Min ${activeRoute.bottleneckSize}-man` : ''} · Open:{' '}
              <b className="font-mono tabular-nums">
                {activeRoute.soonestExpiryMs
                  ? formatShortDuration(activeRoute.soonestExpiryMs - nowMs)
                  : activeRoute.steps.some((s) => isWorldPortal(s.portal))
                  ? '∞ World'
                  : '—'}
              </b>
            </span>
            {activeRoute.hasRedsOnRoute && (
              <span className="px-1.5 py-0.5 rounded bg-fuchsia-600/90 border border-fuchsia-300 text-[10px] font-bold text-white shrink-0">
                ⚔️ {activeRoute.totalRedsOnRoute} PvP
              </span>
            )}
            <button
              type="button"
              onClick={onClearRoute}
              className="ml-1 text-blue-300 hover:text-white underline font-semibold shrink-0"
            >
              Clear
            </button>
          </div>
        )}

        <div
          ref={inlineFindContainerRef}
          className="relative pointer-events-auto hidden md:flex items-center gap-1.5 px-2 py-1.5 rounded-2xl frosted-background border border-slate-600/80 shadow-2xl"
        >
          {/* Upward Floating 3+3 Group Quick Finder Results */}
          {inlineFindOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-[min(28rem,calc(100vw-1.5rem))] rounded-2xl bg-slate-900/95 border border-slate-600/90 shadow-2xl backdrop-blur-xl overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-2 border-b border-slate-800 bg-slate-950/60 text-[11px]">
                <div className="flex items-center gap-1">
                  {activeGroup && (
                    <button
                      type="button"
                      onClick={() => setSearchScope('group')}
                      className={`px-2 py-0.5 rounded-md font-bold border transition-colors ${
                        searchScope === 'group'
                          ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      {activeGroup.label} ({activeGroup.zones.length}m)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSearchScope('all')}
                    className={`px-2 py-0.5 rounded-md font-bold border transition-colors ${
                      searchScope === 'all' || !activeGroup
                        ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    All ({zones.length}m)
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMoveMeOnPick((v) => !v)}
                    title="When ON, clicking a map or pressing Enter moves your character there right away"
                    className={`px-2 py-0.5 rounded-md font-bold border flex items-center gap-1 transition-colors ${
                      moveMeOnPick
                        ? 'bg-cyan-400 border-white text-slate-950'
                        : 'bg-slate-800/80 border-cyan-500/45 text-cyan-200 hover:text-white'
                    }`}
                  >
                    <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                    <span>{moveMeOnPick ? 'Auto-Me: ON' : 'Auto-Me: OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInlineFindOpen(false)}
                    className="text-slate-400 hover:text-white px-1"
                    title="Close (Esc)"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {showingCrossGroupFallback && activeGroup && (
                <div className="px-3 py-1 bg-amber-500/15 border-b border-amber-500/30 text-[10px] font-semibold text-amber-200">
                  No match in {activeGroup.label} — showing matches in other groups:
                </div>
              )}

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70">
                {searchResults.length === 0 ? (
                  <div className="px-4 py-5 text-center text-xs text-slate-400">
                    No mapped zones match (try 3+3 like <span className="font-mono text-slate-200">feb opa</span> or <span className="font-mono text-slate-200">febopa</span>)
                  </div>
                ) : (
                  searchResults.map((z, idx) => {
                    const db = lookupAlbionMap(z.name);
                    const counts = getAlbionMapCounts(db, z.name);
                    const isPlayer = z.id === playerZoneId;
                    const grp = zoneToGroupMap.get(z.id);
                    const shorthand = formatZoneShorthand(z.name);
                    return (
                      <div
                        key={z.id}
                        className={`w-full flex items-center gap-1.5 px-3 py-2 text-xs text-white transition-colors ${
                          isPlayer
                            ? 'bg-cyan-950/60'
                            : idx === 0 && searchQuery.trim()
                            ? 'bg-slate-800/70'
                            : 'hover:bg-slate-800/85'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handlePickZoneFromFinder(z.id, false)}
                          className="flex-1 min-w-0 flex items-center gap-1.5 text-left"
                        >
                          <TagTierBadge tier={z.tier} mapType={db?.mapType} />
                          <span className="truncate font-semibold">{z.name}</span>
                          {shorthand && (
                            <span className="font-mono text-[10px] text-slate-400 bg-slate-800/90 px-1 py-0.2 rounded shrink-0">
                              {shorthand}
                            </span>
                          )}
                          {grp && grp.id !== activeGroup?.id && (
                            <span className="text-[10px] font-semibold text-slate-300 bg-slate-800 px-1.5 py-0.2 rounded shrink-0">
                              {grp.label}
                            </span>
                          )}
                          {isPlayer && (
                            <span className="px-1.5 py-0.2 rounded bg-cyan-400 text-slate-950 text-[10px] font-extrabold shrink-0">
                              YOU
                            </span>
                          )}
                          {counts.largeGold > 0 && (
                            <span className="font-mono text-[11px] font-bold text-amber-300 shrink-0 ml-auto">
                              👑 {counts.largeGold}L
                            </span>
                          )}
                          {counts.smallGold > 0 && counts.largeGold === 0 && (
                            <span className="font-mono text-[11px] text-yellow-200 shrink-0 ml-auto">
                              {counts.smallGold}S
                            </span>
                          )}
                          {counts.green > 0 && huntFilter === 'green' && (
                            <span className="font-mono text-[11px] text-emerald-300 shrink-0 ml-auto">
                              {counts.green}G
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPlayer) {
                              onSetPlayerZone(null);
                              setInlineFindOpen(false);
                            } else {
                              handlePickZoneFromFinder(z.id, true);
                            }
                          }}
                          title={
                            isPlayer
                              ? 'Clear character from this map'
                              : `Put character in ${z.name} & jump there (Shift+Enter)`
                          }
                          className={`px-2 py-1 rounded-md border text-[10px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                            isPlayer
                              ? 'bg-cyan-400 border-white text-slate-950'
                              : 'bg-cyan-950/85 hover:bg-cyan-500/80 border-cyan-400/75 text-cyan-200 hover:text-white'
                          }`}
                        >
                          <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                          <span>{isPlayer ? 'Here' : 'Me'}</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="px-3 py-1.5 border-t border-slate-800 bg-slate-950/60 text-[10px] text-slate-400 flex items-center justify-between">
                <span>Type 3+3 (e.g. feb opa or febopa)</span>
                <span>Enter: Jump · Shift+Enter: Move Me</span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenAddZoneModal}
            title="Connect a new road or merge jumps"
            className="h-9 px-3 rounded-xl bg-blue-600/85 hover:bg-blue-500 border border-blue-400/70 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span>➕</span>
            <span>Add Link</span>
          </button>
          <button
            type="button"
            onClick={onOpenWorldBridges}
            title="World Bridges & Far-Jump Group Merge (1–100 Jumps)"
            className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              worldBridgeCount > 0
                ? 'bg-teal-500/25 hover:bg-teal-500/40 border-teal-400/80 text-teal-100'
                : 'bg-slate-800/85 hover:bg-slate-700 border-teal-500/40 text-teal-200'
            }`}
          >
            <span>🌍</span>
            <span className="hidden lg:inline">Bridges</span>
            {worldBridgeCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-teal-400 text-slate-950 font-mono text-[10px] font-extrabold">
                {worldBridgeCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onBestRoute}
            title={`Find ${bestRouteButtonLabel} (${skipHostiles ? 'skipping PvP' : 'all paths'})`}
            className="h-9 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span>👑</span>
            <span>{bestRouteButtonLabel}</span>
          </button>
          {onToggleGoldRotation && (
            <button
              type="button"
              onClick={onToggleGoldRotation}
              title="Home Gold Rotation — optimal loop for up to next 10 Golden Chests"
              className={`h-9 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                goldRotationOpen
                  ? 'bg-amber-400 border-amber-200 text-slate-950 font-extrabold shadow-lg'
                  : 'bg-slate-800/90 hover:bg-slate-700 border-amber-400/55 text-amber-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>Gold Tour</span>
              <span
                className={`px-1.5 py-0 rounded font-mono tabular-nums text-[10px] font-extrabold ${
                  goldRotationOpen
                    ? 'bg-slate-950/20 text-slate-950'
                    : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                {goldRotationCount}/{goldRotationTarget}
              </span>
            </button>
          )}

          {/* Inline Fast 3+3 Map Finder */}
          <div className="relative flex items-center h-9 px-2.5 rounded-xl bg-slate-900/90 border border-slate-600/90 focus-within:border-cyan-400 transition-colors">
            <span className="text-slate-400 text-xs mr-1.5 shrink-0">🔍</span>
            <input
              ref={inlineSearchInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setInlineFindOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!inlineFindOpen) setInlineFindOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults.length > 0) {
                  e.preventDefault();
                  handlePickZoneFromFinder(searchResults[0].id, e.shiftKey);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setInlineFindOpen(false);
                  setSearchQuery('');
                  inlineSearchInputRef.current?.blur();
                }
              }}
              placeholder={
                activeGroup
                  ? `3+3 ${activeGroup.label} (feb opa) · /`
                  : '3+3 Find (feb opa) · /'
              }
              className="w-36 lg:w-44 bg-transparent outline-none text-xs text-white placeholder-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  inlineSearchInputRef.current?.focus();
                }}
                className="text-slate-400 hover:text-white text-[11px] px-1"
                title="Clear"
              >
                ✕
              </button>
            )}
          </div>

          {selectedZone && selectedZone.id !== playerZoneId && (
            <button
              type="button"
              onClick={() => onSetPlayerZone(selectedZone.id)}
              title={`Put your character in ${selectedZone.name} (Shortcut: M)`}
              className="h-9 px-2.5 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/80 text-cyan-100 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <ScoutCharacterIcon className="w-4 h-4 shrink-0" />
              <span>I&apos;m Here</span>
            </button>
          )}
          <button
            type="button"
            onClick={onTogglePlotRoute}
            title={plotRouteMode ? 'Cancel route plotting' : 'Plot route between two maps'}
            className={`h-9 px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              plotRouteMode
                ? 'bg-blue-600 border-blue-300 text-white'
                : 'bg-slate-800/85 hover:bg-slate-700 border-slate-600 text-slate-200'
            }`}
          >
            <span>🗺️</span>
            <span className="hidden lg:inline">Plot</span>
          </button>
          {zones.length >= 2 && (
            <div className="flex items-center rounded-xl border border-slate-600/90 bg-slate-800/85 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={onTidyGroups}
                title="Auto-organize all maps & branches into the cleanest layout (Shift+O)"
                className="h-9 px-2.5 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Organize</span>
              </button>
              {onToggleAutoOrganizeMaps && (
                <button
                  type="button"
                  onClick={onToggleAutoOrganizeMaps}
                  title={
                    autoOrganizeMaps
                      ? 'Auto-Fix ON: dragging or adding maps automatically snaps them back into clean order'
                      : 'Auto-Fix OFF: click to auto-fix maps whenever moved or added'
                  }
                  className={`h-9 px-2 border-l border-slate-600/90 text-[11px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                    autoOrganizeMaps
                      ? 'bg-emerald-500/25 text-emerald-200 hover:bg-emerald-500/35'
                      : 'bg-slate-900/60 text-slate-400 hover:text-white'
                  }`}
                >
                  {autoOrganizeMaps ? 'Auto' : 'Manual'}
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onFitView}
            title="Center and fit map"
            className="h-9 w-9 rounded-xl bg-slate-800/85 hover:bg-slate-700 border border-slate-600 text-slate-200 text-sm flex items-center justify-center shrink-0 transition-colors"
          >
            🔄
          </button>
        </div>
      </div>

      {/* HIDDEN SEARCH PALETTE MODAL (Opens on mobile 🔍 click or Ctrl+K) */}
      {searchModalOpen && (
        <div
          onClick={() => setSearchModalOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-16 p-4 pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-600 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-800">
              <span className="text-slate-400 text-sm">🔍</span>
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchResults.length > 0) {
                    handlePickZoneFromFinder(searchResults[0].id, e.shiftKey);
                  }
                }}
                placeholder="3+3 Find in group (e.g. feb opa, febopa)…"
                className="flex-1 bg-transparent outline-none text-sm text-white placeholder-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-400 hover:text-white text-xs px-1.5 py-0.5"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchModalOpen(false)}
                className="text-slate-400 hover:text-white text-sm px-1"
              >
                ✕
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-2 border-b border-slate-800 bg-slate-950/60 text-[11px]">
              <div className="flex items-center gap-1">
                {activeGroup && (
                  <button
                    type="button"
                    onClick={() => setSearchScope('group')}
                    className={`px-2 py-0.5 rounded-md font-bold border transition-colors ${
                      searchScope === 'group'
                        ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {activeGroup.label} ({activeGroup.zones.length}m)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchScope('all')}
                  className={`px-2 py-0.5 rounded-md font-bold border transition-colors ${
                    searchScope === 'all' || !activeGroup
                      ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                      : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  All ({zones.length}m)
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMoveMeOnPick((v) => !v)}
                className={`px-2 py-0.5 rounded-md font-bold border flex items-center gap-1 transition-colors ${
                  moveMeOnPick
                    ? 'bg-cyan-400 border-white text-slate-950'
                    : 'bg-slate-800/80 border-cyan-500/45 text-cyan-200 hover:text-white'
                }`}
              >
                <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                <span>{moveMeOnPick ? 'Auto-Me: ON' : 'Auto-Me: OFF'}</span>
              </button>
            </div>
            {showingCrossGroupFallback && activeGroup && (
              <div className="px-3 py-1 bg-amber-500/15 border-b border-amber-500/30 text-[10px] font-semibold text-amber-200">
                No match in {activeGroup.label} — showing matches in other groups:
              </div>
            )}
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
              {searchResults.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-400">
                  No mapped zones match
                </div>
              ) : (
                searchResults.map((z) => {
                  const db = lookupAlbionMap(z.name);
                  const counts = getAlbionMapCounts(db, z.name);
                  const isPlayer = z.id === playerZoneId;
                  const grp = zoneToGroupMap.get(z.id);
                  const shorthand = formatZoneShorthand(z.name);
                  return (
                    <div
                      key={z.id}
                      className={`w-full flex items-center gap-1.5 px-3 py-2 text-xs text-white transition-colors ${
                        isPlayer ? 'bg-cyan-950/60' : 'hover:bg-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handlePickZoneFromFinder(z.id, false)}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left"
                      >
                        <TagTierBadge tier={z.tier} mapType={db?.mapType} />
                        <span className="truncate flex-1 font-semibold">{z.name}</span>
                        {shorthand && (
                          <span className="font-mono text-[10px] text-slate-400 bg-slate-800/90 px-1 py-0.2 rounded shrink-0">
                            {shorthand}
                          </span>
                        )}
                        {grp && grp.id !== activeGroup?.id && (
                          <span className="text-[10px] font-semibold text-slate-300 bg-slate-800 px-1.5 py-0.2 rounded shrink-0">
                            {grp.label}
                          </span>
                        )}
                        {isPlayer && (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-400 text-slate-950 text-[10px] font-extrabold shrink-0">
                            YOU
                          </span>
                        )}
                        {counts.largeGold > 0 && (
                          <span className="font-mono text-[11px] font-bold text-amber-300 shrink-0">
                            👑 {counts.largeGold} Large
                          </span>
                        )}
                        {counts.smallGold > 0 && (
                          <span className="font-mono text-[11px] text-yellow-200 shrink-0">
                            {counts.smallGold} Small
                          </span>
                        )}
                        {counts.green > 0 && huntFilter === 'green' && (
                          <span className="font-mono text-[11px] text-emerald-300 shrink-0">
                            {counts.green} Green
                          </span>
                        )}
                        <RoadLoreBadge lore={db?.roadConnectionType} />
                        <TagZoneBadge
                          zoneName={z.name}
                          mapType={db?.mapType}
                          category={db?.category}
                          mapShape={db?.mapShape}
                          isGoldChest={counts.largeGold > 0 || counts.smallGold > 0}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isPlayer) {
                            onSetPlayerZone(null);
                            setSearchModalOpen(false);
                          } else {
                            handlePickZoneFromFinder(z.id, true);
                          }
                        }}
                        title={
                          isPlayer
                            ? 'Clear character from this map'
                            : `Set your character in ${z.name}`
                        }
                        className={`px-2 py-1 rounded-md border text-[10px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                          isPlayer
                            ? 'bg-cyan-400 border-white text-slate-950'
                            : 'bg-slate-800 hover:bg-cyan-700/60 border-cyan-500/50 text-cyan-200 hover:text-white'
                        }`}
                      >
                        <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                        <span>{isPlayer ? 'Here' : 'Me'}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* RIGHT VERTICAL DOCK: Filter-Aware Targets + Blackzone/Royal Exits */}
      <div
        className={`fixed right-3 md:right-4 z-30 flex flex-row-reverse items-start gap-2.5 pointer-events-none ${
          isRoomClientMode ? 'top-[calc(var(--room-bar-offset,56px)+64px)]' : 'top-16'
        }`}
      >
        <div className="frosted-background border border-gray-700/60 rounded-xl p-1.5 shadow-2xl pointer-events-auto flex flex-col gap-1.5">
          <button
            type="button"
            disabled={quickIndex.targetZones.length === 0}
            title={filterTitle}
            onClick={() => setRightTab(rightTab === 'targets' ? null : 'targets')}
            className={`flex items-center justify-center gap-1.5 p-2 rounded-lg border text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              rightTab === 'targets'
                ? 'bg-amber-600/30 border-amber-400 text-amber-200'
                : quickIndex.targetZones.length > 0
                ? 'bg-gray-700/50 border-gray-600 text-amber-200 hover:bg-gray-600/60'
                : 'bg-gray-800/50 border-transparent text-gray-500'
            }`}
          >
            {huntFilter === 'green' ? (
              <ChestIcon tier="green" className="w-5 h-5" />
            ) : huntFilter === 'gathering' ? (
              <ResourceIcon type="fibre" className="w-5 h-5" />
            ) : (
              <ChestIcon tier="yellow" className="w-5 h-5" />
            )}
            <span className="font-mono text-sm tabular-nums">{quickIndex.targetZones.length}</span>
          </button>

          <button
            type="button"
            disabled={quickIndex.exitZones.length === 0}
            title="Blackzone / Royal / Brecilien Exits"
            onClick={() => setRightTab(rightTab === 'exits' ? null : 'exits')}
            className={`flex items-center justify-center gap-1.5 p-2 rounded-lg border text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              rightTab === 'exits'
                ? 'bg-orange-600/30 border-orange-400 text-orange-200'
                : quickIndex.exitZones.length > 0
                ? 'bg-gray-700/50 border-gray-600 text-gray-200 hover:bg-gray-600/60'
                : 'bg-gray-800/50 border-transparent text-gray-500'
            }`}
          >
            <span className="text-sm leading-none">🌐</span>
            <span className="font-mono text-sm tabular-nums">{quickIndex.exitZones.length}</span>
          </button>

          <button
            type="button"
            title="World Bridges & Far-Jump Merge Finder (1–100 Jumps)"
            onClick={onOpenWorldBridges}
            className={`flex items-center justify-center gap-1.5 p-2 rounded-lg border text-xs font-bold transition-colors ${
              worldBridgeCount > 0
                ? 'bg-teal-500/20 border-teal-400/75 text-teal-100 hover:bg-teal-500/35'
                : 'bg-gray-700/50 border-gray-600 text-gray-200 hover:bg-gray-600/60'
            }`}
          >
            <span className="text-sm leading-none">🌍</span>
            <span className="font-mono text-sm tabular-nums">{worldBridgeCount}</span>
          </button>
        </div>

        {rightTab && (
          <div className="frosted-background border border-gray-700/60 rounded-xl p-3 shadow-2xl pointer-events-auto w-72 max-h-[65vh] overflow-y-auto space-y-2">
            <div className="flex items-center justify-between text-xs font-bold uppercase text-gray-300">
              <span>
                {rightTab === 'targets' ? filterTitle : 'Blackzone & City Exits'}
              </span>
              <button
                type="button"
                onClick={() => setRightTab(null)}
                className="text-gray-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              {rightTab === 'targets' &&
                quickIndex.targetZones.map((item) => {
                  const isPlayer = item.zone.id === playerZoneId;
                  return (
                    <div
                      key={item.zone.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded bg-gray-800/75 border text-xs text-white ${
                        isPlayer
                          ? 'border-cyan-400/85 bg-cyan-950/35'
                          : item.hasReds && skipHostiles
                          ? 'border-fuchsia-500/60 opacity-65'
                          : 'border-gray-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectZone(item.zone.id);
                          setRightTab(null);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left hover:opacity-90"
                      >
                        <TagTierBadge tier={item.zone.tier} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="truncate font-semibold text-amber-200">
                              {item.zone.name}
                            </span>
                            {isPlayer && (
                              <span className="px-1 py-0.2 rounded bg-cyan-400 text-slate-950 text-[9px] font-extrabold shrink-0">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-gray-300 font-mono">{item.label}</div>
                        </div>
                        <span
                          className={`font-mono text-[11px] tabular-nums shrink-0 text-right ${
                            item.hasReds
                              ? 'text-fuchsia-300 font-bold'
                              : item.timerMs > nowMs
                              ? 'text-amber-300'
                              : item.label.includes('Window Open')
                              ? 'text-emerald-300 font-extrabold'
                              : huntFilter === 'gathering'
                              ? 'text-teal-300 font-bold'
                              : 'text-emerald-400 font-bold'
                          }`}
                        >
                          {item.hasReds ? (
                            'PVP'
                          ) : item.label.includes('Window Open') ? (
                            <span className="text-emerald-300 font-extrabold">OPEN!</span>
                          ) : item.timerMs > nowMs ? (
                            <span className="flex flex-col leading-tight">
                              <span>{formatShortDuration(item.timerMs - nowMs)}</span>
                              <span className="text-[9px] text-amber-200/80">
                                @{formatUtcClockHHMM(item.timerMs).replace(' UTC', 'u')}
                                {showLocalTime ? ` (${formatLocalClockHHMM(item.timerMs)})` : ''}
                              </span>
                            </span>
                          ) : huntFilter === 'gathering' ? (
                            'GATHER'
                          ) : (
                            'READY'
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetPlayerZone(isPlayer ? null : item.zone.id)}
                        title={
                          isPlayer
                            ? 'Clear character marker'
                            : `Set your character in ${item.zone.name}`
                        }
                        className={`p-1 rounded border transition-colors shrink-0 ${
                          isPlayer
                            ? 'bg-cyan-400 border-white text-slate-950'
                            : 'bg-gray-900/80 hover:bg-cyan-700/60 border-cyan-500/40 text-cyan-200'
                        }`}
                      >
                        <ScoutCharacterIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}

              {rightTab === 'exits' &&
                quickIndex.exitZones.map((item) => {
                  const isPlayer = item.zone.id === playerZoneId;
                  return (
                    <div
                      key={item.zone.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded bg-gray-800/75 border text-xs text-white ${
                        isPlayer ? 'border-cyan-400/85 bg-cyan-950/35' : 'border-gray-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectZone(item.zone.id);
                          setRightTab(null);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left hover:opacity-90"
                      >
                        <TagTierBadge tier={item.zone.tier} mapType={item.mapType} />
                        <span className="truncate flex-1 font-medium">{item.zone.name}</span>
                        {isPlayer && (
                          <span className="px-1 py-0.2 rounded bg-cyan-400 text-slate-950 text-[9px] font-extrabold shrink-0">
                            YOU
                          </span>
                        )}
                        <TagZoneBadge
                          zoneName={item.zone.name}
                          mapType={item.mapType}
                          isGoldChest={false}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetPlayerZone(isPlayer ? null : item.zone.id)}
                        title={
                          isPlayer
                            ? 'Clear character marker'
                            : `Set your character in ${item.zone.name}`
                        }
                        className={`p-1 rounded border transition-colors shrink-0 ${
                          isPlayer
                            ? 'bg-cyan-400 border-white text-slate-950'
                            : 'bg-gray-900/80 hover:bg-cyan-700/60 border-cyan-500/40 text-cyan-200'
                        }`}
                      >
                        <ScoutCharacterIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>



      {/* BOTTOM-LEFT Settings & Mobile Quick Search */}
      <div className="fixed bottom-4 left-3 md:left-4 z-40 flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={onOpenRoomSync}
          title="Server Client, Live Sync &amp; Backups"
          className="w-11 h-11 rounded-full frosted-button flex items-center justify-center text-lg shadow-lg"
        >
          ⚙️
        </button>
        <button
          type="button"
          onClick={() => setSearchModalOpen(true)}
          title="Search mapped zones"
          className="w-11 h-11 rounded-full frosted-button flex items-center justify-center text-base shadow-lg md:hidden"
        >
          🔍
        </button>
        <button
          type="button"
          onClick={onOpenAddZoneModal}
          title="Add Link / Zone"
          className="w-11 h-11 rounded-full frosted-button flex items-center justify-center text-lg shadow-lg md:hidden"
        >
          ➕
        </button>
      </div>

      {/* BOTTOM-RIGHT Zoom & Quick Pins */}
      <div className="fixed bottom-4 right-3 md:right-4 z-40 flex flex-col items-end gap-2 pointer-events-auto">
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom in"
            className="w-10 h-10 rounded-full frosted-button flex items-center justify-center text-base font-bold shadow-lg"
          >
            +
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom out"
            className="w-10 h-10 rounded-full frosted-button flex items-center justify-center text-base font-bold shadow-lg"
          >
            −
          </button>
        </div>
        {(selectedZone || playerZone) && (
          <button
            type="button"
            onClick={() => {
              if (selectedZone && selectedZone.id !== playerZoneId) {
                onSetPlayerZone(selectedZone.id);
              } else if (playerZone) {
                onJumpToPlayer();
              }
            }}
            title={
              selectedZone && selectedZone.id !== playerZoneId
                ? `Put character in ${selectedZone.name}`
                : playerZone
                ? `Jump to character in ${playerZone.name}`
                : 'Character location'
            }
            className="w-11 h-11 rounded-full bg-cyan-500/30 hover:bg-cyan-500/45 border border-cyan-300/80 backdrop-blur-md flex items-center justify-center shadow-lg md:hidden"
          >
            <ScoutCharacterIcon className="w-6 h-6" />
          </button>
        )}
        <button
          type="button"
          onClick={onBestRoute}
          title={bestRouteButtonLabel}
          className="w-11 h-11 rounded-full frosted-button flex items-center justify-center text-lg shadow-lg md:hidden"
        >
          👑
        </button>
        {onToggleGoldRotation && (
          <button
            type="button"
            onClick={onToggleGoldRotation}
            title={`Home Gold Rotation (${goldRotationCount}/${goldRotationTarget})`}
            className={`w-11 h-11 rounded-full flex items-center justify-center shadow-lg md:hidden border ${
              goldRotationOpen
                ? 'bg-amber-400 border-white text-slate-950'
                : 'frosted-button border-amber-400/50 text-amber-200'
            }`}
          >
            <Compass className="w-5 h-5" />
          </button>
        )}
        {zones.length >= 2 && (
          <button
            type="button"
            onClick={onTidyGroups}
            title="Auto-organize maps (Shift+O)"
            className="w-11 h-11 rounded-full frosted-button flex items-center justify-center text-emerald-300 shadow-lg md:hidden"
          >
            <LayoutGrid className="w-5 h-5" />
          </button>
        )}
        <button
          type="button"
          onClick={onFitView}
          title="Fit View"
          className="w-11 h-11 rounded-full frosted-button flex items-center justify-center text-lg shadow-lg md:hidden"
        >
          🔄
        </button>
        <button
          type="button"
          onClick={onTogglePlotRoute}
          title="Plot Route"
          className={`w-11 h-11 rounded-full flex items-center justify-center text-lg shadow-lg md:hidden ${
            plotRouteMode ? 'bg-blue-600 text-white' : 'frosted-button'
          }`}
        >
          🗺️
        </button>
        <button
          type="button"
          onClick={() => onOpenGoldenFinder('finder')}
          title="Finder & Best Routes"
          className="w-11 h-11 rounded-full bg-indigo-600/75 hover:bg-indigo-500/85 border border-indigo-400/70 backdrop-blur-md flex items-center justify-center shadow-lg"
        >
          <ChestIcon tier="yellow" className="w-6 h-6" />
        </button>
      </div>
    </>
  );
};
