import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  ChevronDown,
  Compass,
  Crosshair,
  Crown,
  Flame,
  Globe,
  HelpCircle,
  Info,
  LayoutGrid,
  Lock,
  Maximize2,
  Minus,
  Moon,
  Plus,
  Route,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  Tag,
  Timer,
  Trash2,
  Volume2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { getAlbionMapCounts } from '../data/avaRoadsCatalog';
import {
  buildZoneChestSlots,
  CHEST_RESPAWN_SPECS,
  classifySafeExit,
  computeZoneHopsFromStart,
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
  type SafeExitKind,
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
  PortalConnection,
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
import { AppGuideModal } from './AppGuideModal';
import { PWAInstallButton } from './PWAInstallButton';

interface CanvasToolbarsProps {
  zones: MappedZone[];
  visibleZones?: MappedZone[];
  portals?: PortalConnection[];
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
  onFindSafeExit?: (mode: 'any' | SafeExitKind) => void;
  goldRotationOpen?: boolean;
  goldRotationCount?: number;
  goldRotationTarget?: number;
  onToggleGoldRotation?: () => void;
  isModalOpen?: boolean;
  leftMenuOpen?: boolean;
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
  portals = [],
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
  onFindSafeExit,
  goldRotationOpen = false,
  goldRotationCount = 0,
  goldRotationTarget = 10,
  onToggleGoldRotation,
  isModalOpen = false,
  leftMenuOpen = false,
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const mobileToolsRef = useRef<HTMLDivElement>(null);
  const jumpMenuRef = useRef<HTMLDivElement>(null);

  const serverSched = useMemo(
    () => getAmericasServerSchedule(nowMs, 'auto'),
    [nowMs]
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
      setToolsMenuOpen(false);
      setMobileToolsOpen(false);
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
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping) {
        e.preventDefault();
        setGuideOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (guideOpen) setGuideOpen(false);
        if (searchModalOpen) setSearchModalOpen(false);
        if (inlineFindOpen) {
          setInlineFindOpen(false);
          setSearchQuery('');
          inlineSearchInputRef.current?.blur();
        }
        if (infoMenuOpen) setInfoMenuOpen(false);
        if (toolsMenuOpen) setToolsMenuOpen(false);
        if (mobileToolsOpen) setMobileToolsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, guideOpen, searchModalOpen, inlineFindOpen, infoMenuOpen, toolsMenuOpen, mobileToolsOpen]);

  useEffect(() => {
    if (!inlineFindOpen && !toolsMenuOpen && !mobileToolsOpen && !jumpListOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (inlineFindOpen) {
        const container = inlineFindContainerRef.current;
        if (container && !container.contains(e.target as Node)) {
          setInlineFindOpen(false);
        }
      }
      if (toolsMenuOpen) {
        const tContainer = toolsMenuRef.current;
        if (tContainer && !tContainer.contains(e.target as Node)) {
          setToolsMenuOpen(false);
        }
      }
      if (mobileToolsOpen) {
        const mContainer = mobileToolsRef.current;
        if (mContainer && !mContainer.contains(e.target as Node)) {
          setMobileToolsOpen(false);
        }
      }
      if (jumpListOpen) {
        const jContainer = jumpMenuRef.current;
        if (jContainer && !jContainer.contains(e.target as Node)) {
          setJumpListOpen(false);
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [inlineFindOpen, toolsMenuOpen, mobileToolsOpen, jumpListOpen]);

  useEffect(() => {
    if (jumpListOpen || filterMenuOpen) {
      setToolsMenuOpen(false);
      setMobileToolsOpen(false);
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
      safeKind: SafeExitKind | null;
      hopsFromMe: number | null;
    }> = [];

    const hopAnchorId = playerZoneId ?? selectedZoneId ?? activeGroup?.homeZone?.id ?? null;
    const hopsMap =
      hopAnchorId && portals.length > 0
        ? computeZoneHopsFromStart(zones, portals, hopAnchorId, nowMs, skipHostiles)
        : new Map<string, number>();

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
        const rawHops = hopsMap.get(z.id);
        exitZones.push({
          zone: z,
          isBlackzone: db?.mapType === 'outlands' || z.tier === 'BZ',
          mapType: db?.mapType,
          safeKind: classifySafeExit(z),
          hopsFromMe: rawHops !== undefined ? rawHops : null,
        });
      }
    }

    targetZones.sort((a, b) => b.score - a.score);
    exitZones.sort((a, b) => {
      const aSafe = a.safeKind ? 0 : 1;
      const bSafe = b.safeKind ? 0 : 1;
      const aHops = a.hopsFromMe ?? 999;
      const bHops = b.hopsFromMe ?? 999;
      if (aHops !== bHops) return aHops - bHops;
      if (aSafe !== bSafe) return aSafe - bSafe;
      return a.zone.name.localeCompare(b.zone.name);
    });
    return { targetZones, exitZones };
  }, [dockZones, zones, portals, playerZoneId, selectedZoneId, activeGroup, skipHostiles, nowMs, huntFilter, resourceFilter]);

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
        {/* TOP-LEFT BAR (Outside Road Filters): Jump Groups + New Jump + Player / Me */}
        <div
          className={`min-w-0 flex items-center gap-1.5 pointer-events-none transition-[padding] duration-150 ${
            leftMenuOpen ? 'pl-[96px] lg:pl-[284px]' : 'pl-[96px]'
          }`}
        >
          {groups.length > 0 && (
            <div ref={jumpMenuRef} className="relative pointer-events-auto shrink-0">
              <button
                type="button"
                aria-expanded={jumpListOpen}
                onClick={() => {
                  const next = !jumpListOpen;
                  setJumpListOpen(next);
                  if (next) {
                    setInfoMenuOpen(false);
                    setToolsMenuOpen(false);
                    setMobileToolsOpen(false);
                    setRightTab(null);
                  }
                }}
                title="View and switch between Jump Groups"
                style={
                  activeGroup
                    ? {
                        borderColor: activeGroup.palette.badgeBorder,
                        color: activeGroup.palette.badgeText,
                      }
                    : undefined
                }
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800/95 border border-slate-700/70 text-slate-100 text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap max-w-[210px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
              >
                <span className="truncate font-display tracking-tight">
                  {activeGroup ? activeGroup.label : 'Jumps'}
                </span>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className="font-mono tabular-nums text-[11px] opacity-85">
                  {groups.length}g
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 opacity-80 shrink-0 transition-transform duration-150 ${
                    jumpListOpen ? 'rotate-180' : 'rotate-0'
                  }`}
                />
              </button>

              {jumpListOpen && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute left-0 top-full mt-2 w-[272px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#0c1424]/96 border border-slate-700/70 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl p-3 space-y-2.5 text-xs text-slate-100 z-50"
                >
                  <div className="flex items-baseline justify-between gap-2 px-0.5">
                    <span className="font-display text-[13px] font-semibold tracking-tight text-white">
                      Jump Groups
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400">
                      {groups.length} grp · {zones.length}m
                    </span>
                  </div>

                  {(groups.length > 1 || zones.length >= 2) && (
                    <div className="flex items-center gap-1.5">
                      {groups.length > 1 && (
                        <button
                          type="button"
                          onClick={onToggleIsolateActiveJump}
                          className={`flex-1 h-8 px-2.5 rounded-lg border text-[11px] font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
                            isolateActiveJump
                              ? 'bg-amber-500/20 border-amber-400/70 text-amber-100'
                              : 'bg-slate-900/75 border-slate-800/90 text-slate-300 hover:text-white hover:border-slate-600'
                          }`}
                        >
                          {isolateActiveJump ? 'Active Only' : 'Show All'}
                        </button>
                      )}
                      {zones.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            onTidyGroups();
                            setJumpListOpen(false);
                          }}
                          className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900/75 hover:bg-slate-800 border border-slate-800/90 hover:border-slate-600 text-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                        >
                          <LayoutGrid className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                          <span>Organize</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/75 pr-0.5">
                    {groups.map((grp) => {
                      const isCurrent = activeGroup?.id === grp.id;
                      const mergedMeta =
                        grp.zones.length > 0
                          ? mergedMetaByZoneId?.get(grp.zones[0].id)
                          : undefined;
                      return (
                        <div
                          key={grp.id}
                          className={`flex items-center gap-1.5 py-2 px-2 rounded-lg transition-colors duration-150 ${
                            isCurrent
                              ? 'bg-slate-800/80'
                              : 'hover:bg-slate-900/80'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onFocusGroup(grp);
                              setJumpListOpen(false);
                            }}
                            className="flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 rounded"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span
                                className={`truncate ${
                                  isCurrent
                                    ? 'font-semibold text-white'
                                    : 'font-medium text-slate-200'
                                }`}
                              >
                                {grp.label}
                              </span>
                              <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                                {grp.zones.length}m
                              </span>
                            </div>
                            {mergedMeta && mergedMeta.originGroupCount > 1 && (
                              <div className="mt-0.5 text-[10px] text-cyan-300/90 truncate">
                                Merged: {mergedMeta.originLabels.join(' + ')}
                              </div>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleGroupHome(grp)}
                            title={grp.hasHome ? 'Clear Home' : 'Set as Home'}
                            className={`h-6 px-2 rounded-md text-[10px] font-semibold border transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 ${
                              grp.hasHome
                                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                : 'border-slate-700/80 text-slate-400 hover:text-white hover:border-slate-500'
                            }`}
                          >
                            Home
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onRequestDeleteGroup(grp);
                              setJumpListOpen(false);
                            }}
                            aria-label={`Delete ${grp.label}`}
                            title={`Delete ${grp.label}`}
                            className="w-6 h-6 rounded-md text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 flex items-center justify-center transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onOpenNewJumpModal}
            title="Start a new Jump Group"
            className="pointer-events-auto inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/55 text-sky-100 text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>
              <span className="hidden sm:inline">New </span>Jump
            </span>
          </button>

          {playerZone ? (
            <button
              type="button"
              onClick={onJumpToPlayer}
              title={`Jump to your character in ${playerZone.name} (Shortcut: J)`}
              className="pointer-events-auto hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/32 border border-cyan-400/70 text-cyan-100 text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 max-w-[190px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
            >
              <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{playerZone.name}</span>
            </button>
          ) : selectedZone ? (
            <button
              type="button"
              onClick={() => onSetPlayerZone(selectedZone.id)}
              title={`Mark your character in ${selectedZone.name} (Shortcut: M)`}
              className="pointer-events-auto hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800/95 border border-cyan-500/50 text-cyan-200 hover:text-white text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 max-w-[190px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
            >
              <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Me: {selectedZone.name}</span>
            </button>
          ) : null}
        </div>

        {/* TOP-RIGHT: Client App Installer + Unified Info Menu Trigger + Drawer */}
        <div className="relative shrink-0 flex flex-col items-end pointer-events-auto">
          <div className="flex items-center gap-1.5">
            {!isRoomClientMode && onOpenServerRooms && (
              <button
                type="button"
                onClick={onOpenServerRooms}
                title={`Server Admin — ${roomClientsOnline} client${roomClientsOnline === 1 ? '' : 's'} connected in ${activeRoomCount} active room${activeRoomCount === 1 ? '' : 's'}`}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#0c1424]/92 hover:bg-indigo-950/95 border border-indigo-400/50 text-indigo-100 text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    roomClientsOnline > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                  }`}
                />
                <span>Team Rooms</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    roomClientsOnline > 0 ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {roomClientsOnline} on{activeRoomCount > 0 ? ` · ${activeRoomCount}r` : ''}
                </span>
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
                setInfoMenuOpen(false);
                setJumpListOpen(false);
                setToolsMenuOpen(false);
                setMobileToolsOpen(false);
                setRightTab(null);
                setGuideOpen(true);
              }}
              title="Quick Guide (Shortcut: ?)"
              aria-label="Open Quick Guide"
              className="inline-flex items-center justify-center h-9 w-9 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800/95 border border-slate-700/70 text-slate-300 hover:text-teal-200 shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
            >
              <HelpCircle className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !infoMenuOpen;
                setInfoMenuOpen(next);
                if (next) {
                  setJumpListOpen(false);
                  setFilterMenuOpen(false);
                  setToolsMenuOpen(false);
                  setMobileToolsOpen(false);
                  setRightTab(null);
                }
              }}
              title={`Info Menu · US Server (Americas) · ${serverSched.tierLabel} (${serverSched.utcClockShort})`}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 ${
                infoMenuOpen
                  ? 'bg-slate-800/95 border-slate-400/70 text-white'
                  : totalHostileCount > 0
                  ? 'bg-fuchsia-950/90 border-fuchsia-400/70 text-fuchsia-100 hover:bg-fuchsia-900/90'
                  : openChestWindowCount > 0
                  ? 'bg-emerald-950/90 border-emerald-400/70 text-emerald-100 hover:bg-emerald-900/90'
                  : 'bg-[#0c1424]/92 border-slate-700/70 text-slate-100 hover:bg-slate-800/95'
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
            <span className="font-display tracking-tight">Info</span>
            {totalHostileCount > 0 && (
              <>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-fuchsia-300 font-bold">
                  <Swords className="w-3 h-3 shrink-0" />
                  {totalHostileCount}
                </span>
              </>
            )}
            {openChestWindowCount > 0 ? (
              <>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-emerald-300 font-bold">
                  <Bell className="w-3 h-3 shrink-0" />
                  {openChestWindowCount}
                </span>
              </>
            ) : infoChestRows.length > 0 ? (
              <>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-300">
                  <Timer className="w-3 h-3 shrink-0" />
                  {infoChestRows.length}
                </span>
              </>
            ) : null}
            <ChevronDown
              className={`w-3.5 h-3.5 opacity-80 shrink-0 transition-transform duration-150 ${
                infoMenuOpen ? 'rotate-180' : 'rotate-0'
              }`}
            />
          </button>
          </div>

          {infoMenuOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-2 w-[min(22.5rem,calc(100vw-1.5rem))] max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-2xl bg-[#0c1424]/96 border border-slate-700/70 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl divide-y divide-slate-800/85 text-xs text-slate-100"
            >
              {/* 1. Server Activity & UTC Clock */}
              <div className="p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-[13px] font-semibold tracking-tight text-white flex items-center gap-1.5">
                      {serverSched.effectiveTier === 'peak' ? (
                        <Flame className="w-4 h-4 text-amber-300 shrink-0" />
                      ) : serverSched.effectiveTier === 'moderate' ? (
                        <Zap className="w-4 h-4 text-sky-300 shrink-0" />
                      ) : (
                        <Moon className="w-4 h-4 text-indigo-300 shrink-0" />
                      )}
                      <span>US Server (Americas) · {serverSched.tierLabel}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {serverSched.scheduleSummary}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInfoMenuOpen(false)}
                    className="w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 flex items-center justify-center transition-colors shrink-0"
                    title="Close Info Menu"
                    aria-label="Close Info Menu"
                  >
                    <X className="w-4 h-4" />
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

                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-950/60 border border-slate-800/90 text-[11px] text-slate-300 select-none cursor-default">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-semibold text-slate-200 truncate">
                      US Server · Fixed Auto UTC
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-[10px] font-semibold text-amber-300 shrink-0">
                    {serverSched.effectiveTier === 'peak'
                      ? 'Peak 7.5m'
                      : serverSched.effectiveTier === 'moderate'
                      ? 'Mod 15m'
                      : 'Off 22.5m'}
                  </span>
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

              {/* 4. Quick Launchers */}
              <div className="p-3.5 space-y-2">
                <div className="text-[11px] font-semibold text-slate-400">
                  Utilities
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenGoldenFinder('finder');
                    }}
                    className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-amber-500/14 hover:bg-amber-500/24 border border-amber-400/45 text-amber-100 font-semibold transition-colors whitespace-nowrap"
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
                    className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-indigo-500/16 hover:bg-indigo-500/28 border border-indigo-400/45 text-indigo-100 font-semibold transition-colors whitespace-nowrap"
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
                    className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-slate-700/80 text-slate-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Tag className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                    <span className="truncate">Ava Namer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenWorldBridges();
                    }}
                    className="flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-teal-500/40 text-teal-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0 text-teal-300" />
                    <span className="truncate">
                      Bridges{worldBridgeCount > 0 ? ` (${worldBridgeCount})` : ''}
                    </span>
                  </button>
                </div>
              </div>

              {/* 5. Guide & Reset (Safely tucked away) */}
              <div className="p-3 bg-slate-950/45 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setInfoMenuOpen(false);
                    setGuideOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg hover:bg-slate-800/80 text-teal-200 hover:text-teal-100 font-semibold transition-colors whitespace-nowrap"
                >
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Quick Guide</span>
                </button>
                {!isRoomClientMode && onOpenResetAll && (
                  <button
                    type="button"
                    onClick={() => {
                      setInfoMenuOpen(false);
                      onOpenResetAll();
                    }}
                    title="Clean all jumps and reset app to empty"
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg hover:bg-rose-950/80 text-rose-300/90 hover:text-rose-100 font-semibold transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Clean All</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM-CENTER STACK: Relink / Route Banners + Sleek Core Action Bar */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-2 pointer-events-none max-w-[92vw]">
        {relinkPortalLabel && (
          <div className="pointer-events-auto max-w-full px-3.5 py-2 rounded-xl bg-[#0c1424]/95 border border-sky-400/65 text-xs text-sky-100 backdrop-blur-xl shadow-[0_14px_36px_-12px_rgba(2,6,23,0.9)] flex items-center gap-2 whitespace-nowrap overflow-hidden">
            <Crosshair className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="truncate">
              Moving link <b className="text-white">{relinkPortalLabel}</b> (keeps timer) — click destination
            </span>
            {onCancelRelink && (
              <button
                type="button"
                onClick={onCancelRelink}
                className="ml-1 underline text-sky-200 hover:text-white font-semibold shrink-0"
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {plotRouteMode && (
          <div className="pointer-events-auto max-w-full px-3.5 py-2 rounded-xl bg-[#0c1424]/95 border border-blue-400/65 text-xs text-slate-100 backdrop-blur-xl shadow-[0_14px_36px_-12px_rgba(2,6,23,0.9)] flex items-center gap-2 whitespace-nowrap">
            <Route className="w-3.5 h-3.5 text-blue-300 shrink-0" />
            <span className="truncate">
              {!plotFromZoneId
                ? 'Click a starting zone on the map'
                : 'Click a destination zone to plot path'}
            </span>
            <button
              type="button"
              onClick={onTogglePlotRoute}
              className="ml-1 underline text-blue-200 hover:text-white font-semibold shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {!plotRouteMode && activeRoute?.found && (
          <div className="pointer-events-auto max-w-full px-3.5 py-2 rounded-xl bg-[#0c1424]/95 border border-blue-400/65 text-xs text-blue-100 backdrop-blur-xl shadow-[0_14px_36px_-12px_rgba(2,6,23,0.9)] flex items-center gap-2 whitespace-nowrap overflow-hidden">
            <Timer className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="truncate">
              <span className="font-mono tabular-nums">{activeRoute.totalHops}j</span> to{' '}
              <b className="text-white">{activeRoute.targetZone?.name}</b>
              {activeRoute.bottleneckSize ? ` · Min ${activeRoute.bottleneckSize}-man` : ''} ·{' '}
              <b className="font-mono tabular-nums text-sky-200">
                {activeRoute.soonestExpiryMs
                  ? formatShortDuration(activeRoute.soonestExpiryMs - nowMs)
                  : activeRoute.steps.some((s) => isWorldPortal(s.portal))
                  ? '∞ World'
                  : '—'}
              </b>
            </span>
            {activeRoute.hasRedsOnRoute && (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px] font-bold text-fuchsia-300 shrink-0">
                <Swords className="w-3 h-3 shrink-0" />
                {activeRoute.totalRedsOnRoute} PvP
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
          className="relative pointer-events-auto hidden md:flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#0c1424]/92 border border-slate-700/65 shadow-[0_18px_44px_-14px_rgba(2,6,23,0.92)] backdrop-blur-xl"
        >
          {/* Upward Floating 3+3 Group Quick Finder Results */}
          {inlineFindOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-[min(27rem,calc(100vw-1.5rem))] rounded-2xl bg-[#0c1424]/96 border border-slate-700/70 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-2 border-b border-slate-800/85 text-[11px]">
                <div className="flex items-center gap-1">
                  {activeGroup && (
                    <button
                      type="button"
                      onClick={() => setSearchScope('group')}
                      className={`h-6 px-2 rounded-md font-semibold transition-colors ${
                        searchScope === 'group'
                          ? 'bg-sky-500/20 text-sky-100'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
                      }`}
                    >
                      {activeGroup.label} ({activeGroup.zones.length}m)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSearchScope('all')}
                    className={`h-6 px-2 rounded-md font-semibold transition-colors ${
                      searchScope === 'all' || !activeGroup
                        ? 'bg-sky-500/20 text-sky-100'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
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
                    className={`h-6 px-2 rounded-md font-semibold flex items-center gap-1 transition-colors ${
                      moveMeOnPick
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-slate-800/80 text-cyan-200 hover:text-white'
                    }`}
                  >
                    <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                    <span>Auto-Me {moveMeOnPick ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInlineFindOpen(false)}
                    className="w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80 flex items-center justify-center transition-colors"
                    title="Close (Esc)"
                    aria-label="Close finder"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {showingCrossGroupFallback && activeGroup && (
                <div className="px-3 py-1.5 bg-amber-500/12 border-b border-amber-500/25 text-[11px] font-medium text-amber-200">
                  No match in {activeGroup.label} — showing other groups
                </div>
              )}

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70">
                {searchResults.length === 0 ? (
                  <div className="px-4 py-5 text-center text-xs text-slate-400">
                    No mapped zones match (try <span className="font-mono text-slate-200">feb opa</span>)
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
                        className={`w-full flex items-center gap-1.5 px-3 py-2 text-xs text-slate-100 transition-colors ${
                          isPlayer
                            ? 'bg-cyan-950/55'
                            : idx === 0 && searchQuery.trim()
                            ? 'bg-slate-800/65'
                            : 'hover:bg-slate-800/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handlePickZoneFromFinder(z.id, false)}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left"
                        >
                          <TagTierBadge tier={z.tier} mapType={db?.mapType} />
                          <span className="truncate font-semibold">{z.name}</span>
                          {shorthand && (
                            <span className="font-mono text-[10px] text-slate-500 shrink-0">
                              {shorthand}
                            </span>
                          )}
                          {grp && grp.id !== activeGroup?.id && (
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {grp.label}
                            </span>
                          )}
                          {isPlayer && (
                            <span className="text-[10px] font-bold text-cyan-300 shrink-0">
                              YOU
                            </span>
                          )}
                          {counts.largeGold > 0 && (
                            <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-bold text-amber-300 shrink-0 ml-auto">
                              <Crown className="w-3 h-3 shrink-0" />
                              {counts.largeGold}L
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
                          className={`h-6 px-2 rounded-md text-[10px] font-semibold flex items-center gap-1 shrink-0 transition-colors ${
                            isPlayer
                              ? 'bg-cyan-400 text-slate-950'
                              : 'bg-slate-800/90 hover:bg-cyan-500/25 text-cyan-200 hover:text-white'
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

              <div className="px-3 py-1.5 border-t border-slate-800/80 text-[10px] text-slate-500 flex items-center justify-between">
                <span>Type 3+3 (e.g. feb opa)</span>
                <span>Enter: Jump · Shift+Enter: Move Me</span>
              </div>
            </div>
          )}

          {/* Core Action 1: Add Link */}
          <button
            type="button"
            onClick={onOpenAddZoneModal}
            title="Connect a new road or merge jumps"
            className="h-9 px-3 rounded-xl bg-sky-600/90 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Add Link</span>
          </button>

          {/* Core Action 2: 3+3 Quick Map Finder */}
          <div className="relative flex items-center h-9 px-2.5 rounded-xl bg-slate-900/85 border border-slate-800/90 focus-within:border-cyan-400/70 transition-colors">
            <Search className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />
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
                  ? `Find in ${activeGroup.label} · /`
                  : '3+3 Find · /'
              }
              className="w-40 lg:w-52 bg-transparent outline-none text-xs text-slate-100 placeholder-slate-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  inlineSearchInputRef.current?.focus();
                }}
                className="text-slate-400 hover:text-white p-0.5 rounded transition-colors"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Core Action 3: Consolidated Tools Popover (Hides secondary controls cleanly) */}
          <div ref={toolsMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-expanded={toolsMenuOpen}
              onClick={() => {
                const next = !toolsMenuOpen;
                setToolsMenuOpen(next);
                if (next) {
                  setInlineFindOpen(false);
                  setInfoMenuOpen(false);
                  setJumpListOpen(false);
                  setRightTab(null);
                }
              }}
              title="More map tools (Best Route, Gold Tour, Plot, Organize, Bridges)"
              className={`h-9 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 ${
                toolsMenuOpen || plotRouteMode || goldRotationOpen
                  ? 'bg-slate-800 border-slate-500/80 text-white'
                  : 'bg-slate-900/75 hover:bg-slate-800 border-slate-800/90 text-slate-200 hover:text-white'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 text-teal-300 shrink-0" />
              <span>Tools</span>
              {worldBridgeCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-teal-300">
                  ·{worldBridgeCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 opacity-70 transition-transform duration-150 ${
                  toolsMenuOpen ? 'rotate-180' : 'rotate-0'
                }`}
              />
            </button>

            {toolsMenuOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute bottom-full right-0 mb-2.5 w-[244px] rounded-2xl bg-[#0c1424]/96 border border-slate-700/70 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl p-2 space-y-1 text-xs text-slate-100"
              >
                <button
                  type="button"
                  onClick={() => {
                    onBestRoute();
                    setToolsMenuOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 text-amber-200 font-medium transition-colors"
                >
                  <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="truncate">{bestRouteButtonLabel}</span>
                </button>
                {onFindSafeExit && (
                  <button
                    type="button"
                    onClick={() => {
                      onFindSafeExit('any');
                      setToolsMenuOpen(false);
                    }}
                    className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 text-emerald-200 font-medium transition-colors"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span className="truncate">Safe Exit (City / Y / B)</span>
                  </button>
                )}
                {onToggleGoldRotation && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleGoldRotation();
                      setToolsMenuOpen(false);
                    }}
                    className={`w-full h-9 px-2.5 rounded-xl text-left flex items-center justify-between gap-2 font-medium transition-colors ${
                      goldRotationOpen
                        ? 'bg-amber-500/20 text-amber-100'
                        : 'hover:bg-slate-800/85 text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span>Gold Tour</span>
                    </span>
                    <span className="font-mono tabular-nums text-[10px] text-amber-300">
                      {goldRotationCount}/{goldRotationTarget}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onTogglePlotRoute();
                    setToolsMenuOpen(false);
                  }}
                  className={`w-full h-9 px-2.5 rounded-xl text-left flex items-center gap-2.5 font-medium transition-colors ${
                    plotRouteMode
                      ? 'bg-blue-500/25 text-blue-100'
                      : 'hover:bg-slate-800/85 text-slate-200'
                  }`}
                >
                  <Route className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span>{plotRouteMode ? 'Cancel Plot Route' : 'Plot Route'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenWorldBridges();
                    setToolsMenuOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center justify-between gap-2 font-medium text-slate-200 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Globe className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                    <span>World Bridges</span>
                  </span>
                  {worldBridgeCount > 0 && (
                    <span className="font-mono tabular-nums text-[10px] text-teal-300">
                      {worldBridgeCount}
                    </span>
                  )}
                </button>

                {zones.length >= 2 && (
                  <>
                    <div className="my-1 border-t border-slate-800/85" />
                    <button
                      type="button"
                      onClick={() => {
                        onTidyGroups();
                        setToolsMenuOpen(false);
                      }}
                      className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 font-medium text-slate-200 transition-colors"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      <span>Organize Maps</span>
                    </button>
                    {onToggleAutoOrganizeMaps && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={autoOrganizeMaps}
                        onClick={onToggleAutoOrganizeMaps}
                        className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center justify-between gap-2 font-medium text-slate-200 transition-colors"
                      >
                        <span>Auto-Fix Layout</span>
                        <span
                          className={`text-[10px] font-semibold ${
                            autoOrganizeMaps ? 'text-emerald-300' : 'text-slate-500'
                          }`}
                        >
                          {autoOrganizeMaps ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Core Action 4: Fit View */}
          <button
            type="button"
            onClick={onFitView}
            title="Center and fit map"
            aria-label="Fit view"
            className="h-9 w-9 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-slate-800/90 text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* SEARCH PALETTE MODAL (Opens on mobile search click or Ctrl+K) */}
      {searchModalOpen && (
        <div
          onClick={() => setSearchModalOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-16 p-4 pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0c1424]/96 border border-slate-700/75 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] overflow-hidden"
          >
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-800/85">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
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
                placeholder="3+3 Find in group (e.g. feb opa)…"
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
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
                aria-label="Close search"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-2 border-b border-slate-800/85 text-[11px]">
              <div className="flex items-center gap-1">
                {activeGroup && (
                  <button
                    type="button"
                    onClick={() => setSearchScope('group')}
                    className={`h-6 px-2 rounded-md font-semibold transition-colors ${
                      searchScope === 'group'
                        ? 'bg-sky-500/20 text-sky-100'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
                    }`}
                  >
                    {activeGroup.label} ({activeGroup.zones.length}m)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchScope('all')}
                  className={`h-6 px-2 rounded-md font-semibold transition-colors ${
                    searchScope === 'all' || !activeGroup
                      ? 'bg-sky-500/20 text-sky-100'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  All ({zones.length}m)
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMoveMeOnPick((v) => !v)}
                className={`h-6 px-2 rounded-md font-semibold flex items-center gap-1 transition-colors ${
                  moveMeOnPick
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-slate-800/80 text-cyan-200 hover:text-white'
                }`}
              >
                <ScoutCharacterIcon className="w-3 h-3 shrink-0" />
                <span>Auto-Me {moveMeOnPick ? 'ON' : 'OFF'}</span>
              </button>
            </div>
            {showingCrossGroupFallback && activeGroup && (
              <div className="px-3 py-1.5 bg-amber-500/12 border-b border-amber-500/25 text-[11px] font-medium text-amber-200">
                No match in {activeGroup.label} — showing other groups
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
                        isPlayer ? 'bg-cyan-950/55' : 'hover:bg-slate-800/70'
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
                          <span className="font-mono text-[10px] text-slate-500 shrink-0">
                            {shorthand}
                          </span>
                        )}
                        {grp && grp.id !== activeGroup?.id && (
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {grp.label}
                          </span>
                        )}
                        {isPlayer && (
                          <span className="text-[10px] font-bold text-cyan-300 shrink-0">
                            YOU
                          </span>
                        )}
                        {counts.largeGold > 0 && (
                          <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-bold text-amber-300 shrink-0">
                            <Crown className="w-3 h-3 shrink-0" />
                            {counts.largeGold}L
                          </span>
                        )}
                        {counts.smallGold > 0 && (
                          <span className="font-mono text-[11px] text-yellow-200 shrink-0">
                            {counts.smallGold}S
                          </span>
                        )}
                        {counts.green > 0 && huntFilter === 'green' && (
                          <span className="font-mono text-[11px] text-emerald-300 shrink-0">
                            {counts.green}G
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
                        className={`h-6 px-2 rounded-md text-[10px] font-semibold flex items-center gap-1 shrink-0 transition-colors ${
                          isPlayer
                            ? 'bg-cyan-400 text-slate-950'
                            : 'bg-slate-800/90 hover:bg-cyan-500/25 text-cyan-200 hover:text-white'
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

      {/* RIGHT VERTICAL DOCK: Filter-Aware Targets + Blackzone/Royal Exits (Bridges moved to Filters & Tools) */}
      <div
        className={`fixed right-3 md:right-4 z-30 flex flex-row-reverse items-start gap-2.5 pointer-events-none ${
          isRoomClientMode ? 'top-[calc(var(--room-bar-offset,56px)+64px)]' : 'top-16'
        }`}
      >
        <div className="bg-[#0c1424]/92 border border-slate-700/65 rounded-2xl p-1.5 shadow-[0_14px_36px_-12px_rgba(2,6,23,0.9)] backdrop-blur-xl pointer-events-auto flex flex-col gap-1.5">
          <button
            type="button"
            disabled={quickIndex.targetZones.length === 0}
            title={filterTitle}
            onClick={() => setRightTab(rightTab === 'targets' ? null : 'targets')}
            className={`h-9 px-2.5 flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              rightTab === 'targets'
                ? 'bg-amber-500/20 border-amber-400/75 text-amber-100'
                : quickIndex.targetZones.length > 0
                ? 'bg-slate-900/75 border-slate-800/90 text-amber-200 hover:bg-slate-800 hover:border-slate-600'
                : 'bg-slate-900/40 border-transparent text-slate-600'
            }`}
          >
            {huntFilter === 'green' ? (
              <ChestIcon tier="green" className="w-4 h-4 shrink-0" />
            ) : huntFilter === 'gathering' ? (
              <ResourceIcon type="fibre" className="w-4 h-4 shrink-0" />
            ) : (
              <ChestIcon tier="yellow" className="w-4 h-4 shrink-0" />
            )}
            <span className="font-mono text-xs tabular-nums">{quickIndex.targetZones.length}</span>
          </button>

          <button
            type="button"
            disabled={quickIndex.exitZones.length === 0}
            title="Blackzone / Royal / Brecilien Exits"
            onClick={() => setRightTab(rightTab === 'exits' ? null : 'exits')}
            className={`h-9 px-2.5 flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              rightTab === 'exits'
                ? 'bg-orange-500/20 border-orange-400/75 text-orange-100'
                : quickIndex.exitZones.length > 0
                ? 'bg-slate-900/75 border-slate-800/90 text-slate-200 hover:bg-slate-800 hover:border-slate-600'
                : 'bg-slate-900/40 border-transparent text-slate-600'
            }`}
          >
            <Globe className="w-4 h-4 shrink-0 text-orange-300" />
            <span className="font-mono text-xs tabular-nums">{quickIndex.exitZones.length}</span>
          </button>
        </div>

        {rightTab && (
          <div className="bg-[#0c1424]/96 border border-slate-700/70 rounded-2xl p-3 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl pointer-events-auto w-72 max-h-[65vh] overflow-y-auto space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="font-display text-[13px] font-semibold tracking-tight text-white">
                {rightTab === 'targets' ? filterTitle : 'Blackzone & City Exits'}
              </span>
              <button
                type="button"
                onClick={() => setRightTab(null)}
                className="w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
                aria-label="Close panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-800/75">
              {rightTab === 'targets' &&
                quickIndex.targetZones.map((item) => {
                  const isPlayer = item.zone.id === playerZoneId;
                  return (
                    <div
                      key={item.zone.id}
                      className={`flex items-center gap-1.5 px-2 py-2 rounded-lg text-xs text-white transition-colors ${
                        isPlayer
                          ? 'bg-cyan-950/45'
                          : item.hasReds && skipHostiles
                          ? 'opacity-60 hover:bg-slate-800/60'
                          : 'hover:bg-slate-800/65'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectZone(item.zone.id);
                          setRightTab(null);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left"
                      >
                        <TagTierBadge tier={item.zone.tier} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-amber-200">
                              {item.zone.name}
                            </span>
                            {isPlayer && (
                              <span className="text-[9px] font-bold text-cyan-300 shrink-0">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono truncate">
                            {item.label}
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[11px] tabular-nums shrink-0 text-right ${
                            item.hasReds
                              ? 'text-fuchsia-300 font-bold'
                              : item.timerMs > nowMs
                              ? 'text-amber-300'
                              : item.label.includes('Window Open')
                              ? 'text-emerald-300 font-bold'
                              : huntFilter === 'gathering'
                              ? 'text-teal-300 font-semibold'
                              : 'text-emerald-400 font-semibold'
                          }`}
                        >
                          {item.hasReds ? (
                            'PVP'
                          ) : item.label.includes('Window Open') ? (
                            'OPEN!'
                          ) : item.timerMs > nowMs ? (
                            <span className="flex flex-col leading-tight">
                              <span>{formatShortDuration(item.timerMs - nowMs)}</span>
                              <span className="text-[9px] text-amber-200/75">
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
                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                          isPlayer
                            ? 'bg-cyan-400 text-slate-950'
                            : 'bg-slate-900/80 hover:bg-cyan-500/25 text-cyan-200'
                        }`}
                      >
                        <ScoutCharacterIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}

              {rightTab === 'exits' && (
                <div className="space-y-2">
                  {onFindSafeExit && (
                    <div className="p-1.5 rounded-xl bg-slate-950/65 border border-slate-800/90 space-y-1.5">
                      <div className="flex items-center justify-between px-1 text-[10px] font-semibold text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" />
                          <span>Way out from {playerZone?.name ?? selectedZone?.name ?? 'start'}</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onFindSafeExit('any');
                            setRightTab(null);
                          }}
                          className="h-7 px-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/32 border border-emerald-400/55 text-emerald-100 text-[10px] font-semibold transition-colors whitespace-nowrap"
                        >
                          Nearest
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onFindSafeExit('city');
                            setRightTab(null);
                          }}
                          className="h-7 px-1 rounded-lg bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[10px] font-semibold transition-colors whitespace-nowrap"
                        >
                          City
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onFindSafeExit('yellow');
                            setRightTab(null);
                          }}
                          className="h-7 px-1 rounded-lg bg-amber-500/18 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[10px] font-semibold transition-colors whitespace-nowrap"
                        >
                          Yellow
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onFindSafeExit('blue');
                            setRightTab(null);
                          }}
                          className="h-7 px-1 rounded-lg bg-sky-500/18 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-[10px] font-semibold transition-colors whitespace-nowrap"
                        >
                          Blue
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="divide-y divide-slate-800/75">
                    {quickIndex.exitZones.map((item) => {
                      const isPlayer = item.zone.id === playerZoneId;
                      return (
                        <div
                          key={item.zone.id}
                          className={`flex items-center gap-1.5 px-2 py-2 rounded-lg text-xs text-white transition-colors ${
                            isPlayer ? 'bg-cyan-950/45' : 'hover:bg-slate-800/65'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectZone(item.zone.id);
                              setRightTab(null);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2 text-left"
                          >
                            <TagTierBadge tier={item.zone.tier} mapType={item.mapType} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium">{item.zone.name}</span>
                                {isPlayer && (
                                  <span className="text-[9px] font-bold text-cyan-300 shrink-0">
                                    YOU
                                  </span>
                                )}
                              </div>
                              {item.safeKind && (
                                <div
                                  className={`text-[10px] font-medium ${
                                    item.safeKind === 'city'
                                      ? 'text-emerald-300'
                                      : item.safeKind === 'yellow'
                                      ? 'text-amber-300'
                                      : 'text-sky-300'
                                  }`}
                                >
                                  {item.safeKind === 'city'
                                    ? 'City / Safe'
                                    : item.safeKind === 'yellow'
                                    ? 'Yellow Zone'
                                    : 'Blue Zone'}
                                </div>
                              )}
                            </div>
                            {item.hopsFromMe !== null && item.hopsFromMe > 0 && (
                              <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-300 shrink-0">
                                {item.hopsFromMe}j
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
                            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                              isPlayer
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-900/80 hover:bg-cyan-500/25 text-cyan-200'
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
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT: Mobile Quick Actions (Desktop uses Top Bar) */}
      <div className="fixed bottom-4 left-3 md:left-4 z-40 flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={onOpenRoomSync}
          title="Server Client, Live Sync &amp; Backups"
          aria-label="Sync and settings"
          className={`w-10 h-10 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800 border border-slate-700/70 text-slate-200 hover:text-white flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(2,6,23,0.9)] backdrop-blur-xl transition-colors ${
            isRoomClientMode ? '' : 'md:hidden'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setSearchModalOpen(true)}
          title="Search mapped zones"
          aria-label="Search zones"
          className="w-10 h-10 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800 border border-slate-700/70 text-slate-200 hover:text-white flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(2,6,23,0.9)] backdrop-blur-xl transition-colors md:hidden"
        >
          <Search className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenAddZoneModal}
          title="Add Link / Zone"
          aria-label="Add link"
          className="w-10 h-10 rounded-xl bg-sky-600/90 hover:bg-sky-500 border border-sky-400/60 text-white flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(2,6,23,0.9)] transition-colors md:hidden"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* BOTTOM-RIGHT: Clean Grouped Zoom + Finder + Single Mobile Tools Menu */}
      <div className="fixed bottom-4 right-3 md:right-4 z-40 flex flex-col items-end gap-2 pointer-events-auto">
        <div className="flex flex-col rounded-xl bg-[#0c1424]/92 border border-slate-700/70 shadow-[0_12px_28px_-10px_rgba(2,6,23,0.9)] backdrop-blur-xl overflow-hidden">
          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom in"
            aria-label="Zoom in"
            className="w-10 h-9 hover:bg-slate-800/90 text-slate-200 hover:text-white flex items-center justify-center transition-colors border-b border-slate-800/90"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom out"
            aria-label="Zoom out"
            className="w-10 h-9 hover:bg-slate-800/90 text-slate-200 hover:text-white flex items-center justify-center transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        <div ref={mobileToolsRef} className="relative md:hidden">
          <button
            type="button"
            aria-expanded={mobileToolsOpen}
            onClick={() => {
              const next = !mobileToolsOpen;
              setMobileToolsOpen(next);
              if (next) {
                setInfoMenuOpen(false);
                setJumpListOpen(false);
                setRightTab(null);
              }
            }}
            title="Map Tools"
            aria-label="Open map tools"
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(2,6,23,0.9)] backdrop-blur-xl transition-colors ${
              mobileToolsOpen || plotRouteMode || goldRotationOpen
                ? 'bg-slate-800 border-teal-400/75 text-teal-200'
                : 'bg-[#0c1424]/92 hover:bg-slate-800 border-slate-700/70 text-slate-200'
            }`}
          >
            <Wrench className="w-4 h-4" />
          </button>

          {mobileToolsOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-0 right-12 w-56 rounded-2xl bg-[#0c1424]/96 border border-slate-700/70 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl p-2 space-y-1 text-xs text-slate-100"
            >
              {(selectedZone || playerZone) && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedZone && selectedZone.id !== playerZoneId) {
                      onSetPlayerZone(selectedZone.id);
                    } else if (playerZone) {
                      onJumpToPlayer();
                    }
                    setMobileToolsOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 text-cyan-200 font-medium transition-colors"
                >
                  <ScoutCharacterIcon className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {selectedZone && selectedZone.id !== playerZoneId
                      ? `Me: ${selectedZone.name}`
                      : `Jump to ${playerZone?.name ?? 'Me'}`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onBestRoute();
                  setMobileToolsOpen(false);
                }}
                className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 text-amber-200 font-medium transition-colors"
              >
                <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="truncate">{bestRouteButtonLabel}</span>
              </button>
              {onFindSafeExit && (
                <button
                  type="button"
                  onClick={() => {
                    onFindSafeExit('any');
                    setMobileToolsOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 text-emerald-200 font-medium transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="truncate">Safe Exit (City / Y / B)</span>
                </button>
              )}
              {onToggleGoldRotation && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleGoldRotation();
                    setMobileToolsOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center justify-between gap-2 font-medium text-slate-200 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>Gold Tour</span>
                  </span>
                  <span className="font-mono tabular-nums text-[10px] text-amber-300">
                    {goldRotationCount}/{goldRotationTarget}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onTogglePlotRoute();
                  setMobileToolsOpen(false);
                }}
                className={`w-full h-9 px-2.5 rounded-xl text-left flex items-center gap-2.5 font-medium transition-colors ${
                  plotRouteMode
                    ? 'bg-blue-500/25 text-blue-100'
                    : 'hover:bg-slate-800/85 text-slate-200'
                }`}
              >
                <Route className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>{plotRouteMode ? 'Cancel Plot Route' : 'Plot Route'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenWorldBridges();
                  setMobileToolsOpen(false);
                }}
                className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center justify-between gap-2 font-medium text-slate-200 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Globe className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                  <span>World Bridges</span>
                </span>
                {worldBridgeCount > 0 && (
                  <span className="font-mono tabular-nums text-[10px] text-teal-300">
                    {worldBridgeCount}
                  </span>
                )}
              </button>
              <div className="my-1 border-t border-slate-800/85" />
              {zones.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    onTidyGroups();
                    setMobileToolsOpen(false);
                  }}
                  className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 font-medium text-slate-200 transition-colors"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>Organize Maps</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onFitView();
                  setMobileToolsOpen(false);
                }}
                className="w-full h-9 px-2.5 rounded-xl hover:bg-slate-800/85 text-left flex items-center gap-2.5 font-medium text-slate-200 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                <span>Fit View</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenGoldenFinder('finder')}
          title="Finder & Best Routes"
          aria-label="Open Finder and Best Routes"
          className="w-10 h-10 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 backdrop-blur-xl flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(2,6,23,0.9)] transition-colors"
        >
          <ChestIcon tier="yellow" className="w-5 h-5" />
        </button>
      </div>

      <AppGuideModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </>
  );
};
