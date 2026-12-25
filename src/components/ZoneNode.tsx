import React, { memo, useEffect, useMemo, useState } from 'react';
import { getAlbionMapCounts } from '../data/avaRoadsCatalog';
import {
  getShapeSilhouettePaths,
  NON_ROADS_NODE_SIZE,
  ROADS_NODE_SIZE,
} from '../data/mapShapes';
import {
  CHEST_RESPAWN_SPECS,
  compactChestTimersForSave,
  evaluateChestTimer,
  evaluateZoneChestSummary,
  formatCountdown,
  formatLocalClockHHMM,
  formatUtcClockHHMM,
  getZoneFilterMatch,
  lookupAlbionMap,
} from '../utils/avaDecoder';
import { isVirtualBridgeZoneId } from '../utils/worldMapGraph';
import type {
  ChestStatus,
  ChestTimerEntry,
  ChestTimerKind,
  GatheringFilterResource,
  HuntFilterMode,
  MappedZone,
  PowerCoreType,
  ResourceType,
  ZoneFeatures,
} from '../types/ava';
import {
  ChestIcon,
  RedsIcon,
  ResourceIcon,
  RoadLoreBadge,
  ScoutCharacterIcon,
  TagTierBadge,
  TagZoneBadge,
} from './AvaIcons';

interface ZoneNodeProps {
  zone: MappedZone;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  clearAllMode?: boolean;
  showLocalTime?: boolean;
  isRouteEnd: boolean;
  isPlotRouteMode: boolean;
  isSelected: boolean;
  isPlayerHere: boolean;
  isPinged: boolean;
  rotationStepNumber?: number | null;
  isRotationStart?: boolean;
  nowMs: number;
  onPointerDownNode: (e: React.PointerEvent, zone: MappedZone) => void;
  onPingZone: (zone: MappedZone) => void;
  onSetPlayerHere: (zoneId: string) => void;
  onSaveZone: (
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
  ) => Promise<void>;
  onDeleteZone: (zoneId: string) => Promise<void>;
  onOpenConnectModalFromNode: (zoneId: string) => void;
  onSaveVirtualMerges?: () => Promise<void>;
}

function formatMMSS(targetMs: number | undefined, nowMs: number): string {
  if (!targetMs || targetMs <= nowMs) return '';
  const totalSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatClockLabel(targetMs: number, showLocal: boolean): string {
  const utc = formatUtcClockHHMM(targetMs);
  if (!showLocal) return utc;
  return `${utc} (${formatLocalClockHHMM(targetMs)})`;
}

export const ZoneNode: React.FC<ZoneNodeProps> = memo(({
  zone,
  huntFilter,
  resourceFilter,
  clearAllMode = false,
  showLocalTime = false,
  isRouteEnd,
  isPlotRouteMode,
  isSelected,
  isPlayerHere,
  isPinged,
  rotationStepNumber = null,
  isRotationStart = false,
  nowMs,
  onPointerDownNode,
  onPingZone,
  onSetPlayerHere,
  onSaveZone,
  onDeleteZone,
  onOpenConnectModalFromNode,
  onSaveVirtualMerges,
}) => {
  const isVirtualNode = isVirtualBridgeZoneId(zone.id);
  const dbEntry = useMemo(() => lookupAlbionMap(zone.name), [zone.name]);
  const mapType =
    dbEntry?.mapType ??
    (zone.zoneKind === 'rest'
      ? 'roadsHideout'
      : zone.zoneKind === 'portal_city'
      ? 'other'
      : 'roads');
  const effectiveMapType = dbEntry?.isRoadsHideout ? 'roadsHideout' : mapType;
  const isRoads =
    effectiveMapType === 'roads' ||
    effectiveMapType === 'roadsHideout' ||
    zone.zoneKind === 'gold_chest' ||
    zone.zoneKind === 'rest' ||
    zone.zoneKind === 'standard' ||
    zone.zoneKind === 'blue_chest' ||
    zone.zoneKind === 'green_chest' ||
    zone.zoneKind === 'resource';
  const nodeSize = isRoads ? ROADS_NODE_SIZE : NON_ROADS_NODE_SIZE;
  const mapShape = dbEntry?.mapShape ?? (zone.zoneKind === 'rest' ? 'rest' : undefined);

  const counts = useMemo(
    () => getAlbionMapCounts(dbEntry, zone.name),
    [dbEntry, zone.name]
  );

  const isGoldZone =
    counts.largeGold > 0 ||
    counts.smallGold > 0 ||
    zone.zoneKind === 'gold_chest' ||
    zone.name.toLowerCase().endsWith('un');
  const hasGreenChests = counts.green > 0 || zone.zoneKind === 'green_chest';
  const hasBlueChests = counts.blue > 0 || zone.zoneKind === 'blue_chest';
  const filterMatch = useMemo(
    () => getZoneFilterMatch(zone, huntFilter, resourceFilter),
    [zone, huntFilter, resourceFilter]
  );

  const features: ZoneFeatures = useMemo(() => zone.features ?? {}, [zone.features]);

  const [chestModalOpen, setChestModalOpen] = useState(false);
  const [showAllModalChests, setShowAllModalChests] = useState(false);
  const [redsOpen, setRedsOpen] = useState(false);
  const [redsInput, setRedsInput] = useState<string>(
    zone.redsCount > 0 ? String(zone.redsCount) : ''
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmQuickDelete, setConfirmQuickDelete] = useState(false);

  const hasReds = useMemo(() => {
    if (features.redsTimer && features.redsTimer <= nowMs) return false;
    return (features.reds ?? zone.redsCount) > 0;
  }, [features.reds, features.redsTimer, nowMs, zone.redsCount]);

  const activeRedsCount = hasReds ? features.reds ?? zone.redsCount : 0;

  useEffect(() => {
    if (!redsOpen) {
      setRedsInput(activeRedsCount > 0 ? String(activeRedsCount) : '');
    }
  }, [activeRedsCount, redsOpen]);

  useEffect(() => {
    if (!confirmQuickDelete) return;
    const id = window.setTimeout(() => setConfirmQuickDelete(false), 2800);
    return () => window.clearTimeout(id);
  }, [confirmQuickDelete]);

  const hasOpenPopover = chestModalOpen || redsOpen;

  useEffect(() => {
    if (!hasOpenPopover) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setChestModalOpen(false);
        setRedsOpen(false);
        setConfirmDelete(false);
        setConfirmQuickDelete(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasOpenPopover]);

  // Pure Albion Color Lore: NEVER overwrite zone frame with Red when hostile PvP is flagged.
  // Hostiles use distinct Magenta/Fuchsia glow + badge so Royal Red Zones stay unambiguous.
  const outerBorderClass = useMemo(() => {
    if (isVirtualNode) return 'bg-cyan-400';
    if (zone.name.toLowerCase() === 'brecilien') return 'bg-purple-500';
    if (effectiveMapType === 'royalBlue') return 'bg-blue-500';
    if (effectiveMapType === 'royalYellow') return 'bg-yellow-400';
    if (effectiveMapType === 'royalRed') return 'bg-red-500';
    if (effectiveMapType === 'outlands' || zone.tier === 'BZ') return 'bg-zinc-400';
    if (huntFilter === 'green' && hasGreenChests) return 'bg-emerald-400';
    if (huntFilter === 'gathering' && filterMatch.matches) return 'bg-teal-400';
    if (isGoldZone) return 'bg-amber-400';
    if (zone.isHome) return 'bg-green-500';
    return 'bg-gray-500';
  }, [
    isVirtualNode,
    zone.name,
    zone.tier,
    zone.isHome,
    effectiveMapType,
    huntFilter,
    hasGreenChests,
    filterMatch.matches,
    isGoldZone,
  ]);

  const innerFillClass = useMemo(() => {
    if (zone.name.toLowerCase() === 'brecilien') return 'bg-purple-950/90';
    if (effectiveMapType === 'royalBlue') return 'bg-blue-950/90';
    if (effectiveMapType === 'royalYellow') return 'bg-yellow-950/85';
    if (effectiveMapType === 'royalRed') return 'bg-red-950/90';
    if (effectiveMapType === 'outlands' || zone.tier === 'BZ') return 'bg-zinc-950/95';
    if (huntFilter === 'green' && hasGreenChests) return 'bg-emerald-950/55';
    if (huntFilter === 'gathering' && filterMatch.matches) return 'bg-teal-950/55';
    if (isGoldZone) return 'bg-amber-950/35';
    return 'bg-gray-800';
  }, [
    zone.name,
    zone.tier,
    effectiveMapType,
    huntFilter,
    hasGreenChests,
    filterMatch.matches,
    isGoldZone,
  ]);

  const chestSummary = useMemo(
    () => evaluateZoneChestSummary(zone, nowMs, huntFilter),
    [zone, nowMs, huntFilter]
  );
  const allChestSummary = useMemo(
    () => (chestModalOpen ? evaluateZoneChestSummary(zone, nowMs, 'all') : chestSummary),
    [zone, nowMs, chestModalOpen, chestSummary]
  );
  const activeModalSummary = showAllModalChests ? allChestSummary : chestSummary;

  // Legacy fallback if older zone timer exists without per-chest entries
  const legacyRawChestTimerMs =
    huntFilter !== 'gathering' && chestSummary.totalChests > 0 && chestSummary.timedCount === 0
      ? features.timedChest?.timer && features.timedChest.timer > 0
        ? features.timedChest.timer
        : zone.chestStatus === 'respawning' && zone.chestRespawnMs > 0
        ? zone.chestRespawnMs
        : 0
      : 0;
  const legacyActiveMs = legacyRawChestTimerMs > nowMs ? legacyRawChestTimerMs : 0;

  const soonestOpenMs = chestSummary.soonestOpenAtMs ?? legacyActiveMs;
  const hasWaitingTimer = soonestOpenMs > nowMs;
  const hasOpenWindow = chestSummary.openWindowCount > 0;
  const hasOverdue = chestSummary.overdueCount > 0;
  const isRespawnFinished =
    hasOpenWindow ||
    (huntFilter !== 'gathering' &&
      chestSummary.totalChests > 0 &&
      chestSummary.timedCount === 0 &&
      zone.chestStatus === 'respawning' &&
      legacyRawChestTimerMs > 0 &&
      legacyRawChestTimerMs <= nowMs);

  const chestCountdown = hasWaitingTimer ? formatMMSS(soonestOpenMs, nowMs) : '';
  const comeBackClock = hasWaitingTimer
    ? formatUtcClockHHMM(soonestOpenMs).replace(' UTC', 'u')
    : '';
  const hasActiveChest = hasWaitingTimer || hasOpenWindow || hasOverdue;
  const redsTimer = formatMMSS(features.redsTimer, nowMs);

  const commitFeaturesUpdate = (
    nextFeatures: ZoneFeatures,
    opts?: {
      chestStatus?: ChestStatus;
      respawnMins?: number;
      chestRespawnMsOverride?: number;
      redsCount?: number;
      isHome?: boolean;
      logAction?: 'chest_cleared' | 'chest_available' | 'pvp_spotted';
    }
  ) => {
    if (isVirtualNode) return;
    const mergedFeatures: ZoneFeatures = {
      ...features,
      ...nextFeatures,
      lastUpdatedAt: Date.now(),
    };
    const fallbackRespawnMs =
      zone.chestRespawnMs > nowMs ? zone.chestRespawnMs : 0;

    void onSaveZone(
      zone.id,
      {
        chestStatus: opts?.chestStatus ?? zone.chestStatus,
        respawnMins:
          opts?.respawnMins ??
          (fallbackRespawnMs > 0 ? Math.ceil((fallbackRespawnMs - nowMs) / 60000) : 0),
        chestRespawnMsOverride: opts?.chestRespawnMsOverride,
        powerCore: zone.powerCore,
        crystalCreature: zone.crystalCreature,
        redsCount: opts?.redsCount ?? zone.redsCount,
        notes: zone.notes,
        rotation: zone.rotation,
        isHome: opts?.isHome ?? zone.isHome,
        features: mergedFeatures,
      },
      opts?.logAction
    );
  };

  const applyChestEntriesUpdate = (
    nextEntries: ChestTimerEntry[],
    logAction: 'chest_cleared' | 'chest_available'
  ) => {
    const compacted = compactChestTimersForSave(nextEntries);
    const now = Date.now();
    const evals = compacted.map((e) => evaluateChestTimer(e.kind, e.clearedAtMs, now));
    const futureOpens = evals
      .map((ev) => ev.windowOpenAtMs)
      .filter((t) => t > now);
    const soonestTarget = futureOpens.length > 0 ? Math.min(...futureOpens) : 0;
    const anyOpenNow = evals.some((ev) => ev.stage === 'window_open');
    const nextStatus: ChestStatus =
      compacted.length === 0 || anyOpenNow
        ? 'available'
        : futureOpens.length > 0
        ? 'respawning'
        : 'available';

    commitFeaturesUpdate(
      {
        chestTimers: compacted,
        timedChest: undefined,
      },
      {
        chestStatus: nextStatus,
        respawnMins:
          soonestTarget > now ? Math.max(1, Math.ceil((soonestTarget - now) / 60000)) : 0,
        chestRespawnMsOverride: soonestTarget,
        logAction,
      }
    );
  };

  const handleMarkChestSlotCleared = (
    slotId: string,
    kind: ChestTimerKind,
    label: string,
    notes?: string
  ) => {
    const now = Date.now();
    const existing = features.chestTimers ?? [];
    const filtered = existing.filter((e) => e.id !== slotId);
    const nextEntries: ChestTimerEntry[] = [
      ...filtered,
      { id: slotId, kind, label, clearedAtMs: now, notes },
    ];
    applyChestEntriesUpdate(nextEntries, 'chest_cleared');
  };

  const handleResetChestSlot = (slotId: string) => {
    const existing = features.chestTimers ?? [];
    applyChestEntriesUpdate(
      existing.filter((e) => e.id !== slotId),
      'chest_available'
    );
  };

  const handleResetVisibleZoneChests = () => {
    const dropIds = new Set(activeModalSummary.slots.map((s) => s.id));
    const existing = features.chestTimers ?? [];
    applyChestEntriesUpdate(
      existing.filter((e) => !dropIds.has(e.id)),
      'chest_available'
    );
  };

  const handleUpdateReds = (nextCount: number) => {
    const clamped = Math.max(0, Math.min(99, nextCount));
    setRedsInput(clamped > 0 ? String(clamped) : '');
    commitFeaturesUpdate(
      {
        reds: clamped,
        redsTimer: clamped > 0 ? Date.now() + 15 * 60000 : 0,
      },
      {
        redsCount: clamped,
        chestStatus:
          clamped > 0 && (isGoldZone || hasGreenChests)
            ? 'contested'
            : zone.chestStatus === 'contested' && clamped === 0
            ? 'available'
            : zone.chestStatus,
        logAction: clamped > 0 ? 'pvp_spotted' : undefined,
      }
    );
  };

  const silhouettePaths = useMemo(() => getShapeSilhouettePaths(mapShape), [mapShape]);

  const gatheringChips = useMemo(() => {
    const items: Array<{ key: GatheringFilterResource; type: ResourceType; count: number; label: string }> = [
      { key: 'fiber', type: 'fibre', count: counts.fiber, label: 'Fiber' },
      { key: 'ore', type: 'ore', count: counts.ore, label: 'Ore' },
      { key: 'hide', type: 'leather', count: counts.hide, label: 'Hide' },
      { key: 'wood', type: 'wood', count: counts.wood, label: 'Wood' },
      { key: 'stone', type: 'stone', count: counts.stone, label: 'Stone' },
    ];
    return items.filter(
      (it) => it.count > 0 && (resourceFilter === 'all' || resourceFilter === it.key)
    );
  }, [counts, resourceFilter]);

  const isDimmed =
    isRoads && !zone.isHome && huntFilter !== 'all' && !filterMatch.matches;

  const glowClass = hasReds
    ? 'pvp-magenta-glow'
    : isPlayerHere
    ? 'cyan-glow'
    : huntFilter === 'green' && hasGreenChests
    ? 'green-glow'
    : huntFilter === 'gathering' && filterMatch.matches
    ? 'gather-glow'
    : isGoldZone
    ? 'gold-glow'
    : '';

  const showChestTimerBtn =
    huntFilter !== 'gathering' &&
    (chestSummary.totalChests > 0 || hasActiveChest || isRespawnFinished);

  return (
    <div
      style={{
        position: 'absolute',
        left: zone.x - nodeSize / 2,
        top: zone.y - nodeSize / 2,
        width: nodeSize,
        height: nodeSize,
        zIndex: hasOpenPopover ? 50 : isPlayerHere ? 25 : isSelected ? 20 : 10,
      }}
      onPointerDown={(e) => onPointerDownNode(e, zone)}
      className={`select-none text-white text-xs text-center transition-all duration-200 ${glowClass} ${
        isDimmed && !isPlayerHere ? 'opacity-80 hover:opacity-100' : ''
      } ${isPinged ? 'node-ping-flash' : ''} ${
        isPlotRouteMode ? 'cursor-pointer hover:brightness-125' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      {/* Selected / Route Endpoint Diamond Aura */}
      {(isSelected || isRouteEnd) && (
        <div className="absolute -inset-[5px] diamond-shape bg-sky-400/55 pointer-events-none" />
      )}

      {/* Gold Rotation Tour Diamond Aura */}
      {rotationStepNumber !== null && !isPlayerHere && !isSelected && !isRouteEnd && (
        <div className="absolute -inset-[5px] diamond-shape bg-amber-400/45 pointer-events-none" />
      )}

      {/* Active Player Character Diamond Beacon (Unmistakable When Zoomed Out) */}
      {isPlayerHere && (
        <div className="absolute -inset-[8px] diamond-shape bg-cyan-400/65 pointer-events-none animate-pulse" />
      )}

      {/* Outer Colored Diamond Frame (True Albion Lore) */}
      <div
        className={`absolute inset-0 diamond-shape transition-colors duration-300 pointer-events-none ${outerBorderClass}`}
      />

      {/* Inner Zone Fill */}
      <div
        className={`absolute inset-[4px] diamond-shape transition-colors duration-300 pointer-events-none ${innerFillClass}`}
      />

      {/* Hostile PvP Ring (Magenta/Fuchsia — Distinct from Red Zone) */}
      {hasReds && (
        <div className="absolute -inset-1 diamond-shape pointer-events-none ring-2 ring-fuchsia-400/90 animate-pulse" />
      )}

      {/* Floating Character Avatar Marker Above Top Peak When Player Is Here */}
      {isPlayerHere && (
        <div
          title={`Your character is in ${zone.name}`}
          className="absolute -top-7 left-1/2 -translate-x-1/2 z-30 pointer-events-none flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-400 border-2 border-white text-slate-950 font-extrabold text-[11px] shadow-[0_0_20px_rgba(34,211,238,0.95)] whitespace-nowrap tracking-wide"
        >
          <ScoutCharacterIcon className="w-4 h-4 shrink-0" />
          <span>YOU ARE HERE</span>
        </div>
      )}

      {/* Gold Rotation Order / Start Badge */}
      {(rotationStepNumber !== null || isRotationStart) && (
        <div className="absolute top-1 left-1/2 -translate-x-1/2 z-30 pointer-events-none flex items-center gap-1 whitespace-nowrap">
          {isRotationStart && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500 border border-white text-slate-950 font-extrabold text-[10px] shadow-md leading-none">
              START
            </span>
          )}
          {rotationStepNumber !== null && (
            <span className="px-2 py-0.5 rounded-full bg-amber-400 border border-white text-slate-950 font-mono tabular-nums font-extrabold text-[11px] shadow-lg leading-none">
              #{rotationStepNumber}
            </span>
          )}
        </div>
      )}

      {/* Subtle Road Corridor Silhouette */}
      {isRoads && (
        <svg
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full p-2 pointer-events-none opacity-15"
        >
          {silhouettePaths.map((d, idx) => (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke={
                huntFilter === 'green' && hasGreenChests
                  ? '#34d399'
                  : isGoldZone
                  ? '#fbbf24'
                  : '#94a3b8'
              }
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      )}

      {/* Top Controls: Ping, Verify, I'm Here, + Link, 2-Tap Delete */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 ${
          isRoads ? 'top-9' : 'top-8'
        } flex flex-col items-center gap-0.5 z-20`}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Ping zone to party"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onPingZone(zone);
            }}
            className={`w-6 h-6 flex items-center justify-center zone-button rounded-full shadow-md text-[11px] ${
              hasReds ? 'zone-button-pvp' : ''
            }`}
          >
            🔔
          </button>
          {!isVirtualNode && (
            <button
              type="button"
              title="Mark zone info fresh"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                commitFeaturesUpdate({});
              }}
              className={`w-6 h-6 flex items-center justify-center zone-button rounded-full shadow-md text-[11px] ${
                hasReds ? 'zone-button-pvp' : ''
              }`}
            >
              ✅
            </button>
          )}
          <button
            type="button"
            title={
              isPlayerHere
                ? 'Your character is here — click to clear marker'
                : 'Mark I am here (put character on this map)'
            }
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSetPlayerHere(zone.id);
            }}
            className={`h-6 px-1.5 flex items-center justify-center gap-0.5 rounded-full shadow-md text-[10px] font-extrabold border transition-all whitespace-nowrap ${
              isPlayerHere
                ? 'bg-cyan-400 border-white text-slate-950 shadow-[0_0_12px_rgba(34,211,238,0.9)]'
                : 'bg-cyan-950/85 hover:bg-cyan-600/80 border-cyan-400/75 text-cyan-200 hover:text-white'
            }`}
          >
            <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{isPlayerHere ? 'You' : 'Me'}</span>
          </button>
          {isVirtualNode ? (
            onSaveVirtualMerges && (
              <button
                type="button"
                title="Save filtered World bridges permanently"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  void onSaveVirtualMerges();
                }}
                className="h-6 px-1.5 flex items-center justify-center gap-0.5 rounded-full shadow-md text-[10px] font-extrabold bg-teal-500 hover:bg-teal-400 border border-teal-200 text-slate-950 transition-colors whitespace-nowrap"
              >
                <span>💾</span>
                <span>Save</span>
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                title="Add link from this zone"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmQuickDelete(false);
                  onOpenConnectModalFromNode(zone.id);
                }}
                className="h-6 px-1.5 flex items-center justify-center gap-0.5 rounded-full shadow-md text-[10px] font-bold bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-300/75 text-white transition-colors whitespace-nowrap"
              >
                <span>+</span>
                <span>Link</span>
              </button>
              <button
                type="button"
                title={confirmQuickDelete ? 'Click again to delete zone' : 'Delete zone from map'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!confirmQuickDelete) {
                    setConfirmQuickDelete(true);
                    return;
                  }
                  setConfirmQuickDelete(false);
                  void onDeleteZone(zone.id);
                }}
                className={`h-6 flex items-center justify-center rounded-full shadow-md text-[10px] font-bold border transition-colors whitespace-nowrap ${
                  confirmQuickDelete
                    ? 'px-1.5 bg-red-600 border-red-300 text-white animate-pulse'
                    : 'w-6 bg-gray-800/90 hover:bg-red-700 border-gray-600 hover:border-red-400 text-gray-300 hover:text-white'
                }`}
              >
                {confirmQuickDelete ? 'Del?' : '✕'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Center Zone Header: Name, Tier, Connection Lore, and Filter-Relevant Intel */}
      <div
        className={`absolute inset-x-0 pointer-events-none flex flex-col items-center px-5 ${
          isRoads ? 'top-[35%]' : 'top-[38%]'
        }`}
      >
        <div className="flex flex-col items-center gap-1 max-w-[245px]">
          {isVirtualNode && (
            <div className="px-2 py-0.5 rounded-full bg-cyan-950/95 border border-dashed border-cyan-300 text-[9px] font-extrabold text-cyan-200 shadow whitespace-nowrap leading-none">
              🌍 Filter Bridge
            </div>
          )}
          {hasReds && (
            <div className="px-2 py-0.5 rounded-full bg-fuchsia-600 border border-fuchsia-300 text-[10px] font-bold text-white shadow-md whitespace-nowrap leading-none">
              ⚔️ {activeRedsCount} PvP Hostiles
            </div>
          )}

          <div className="flex items-center gap-1 font-bold text-white text-sm leading-tight drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
            {zone.isHome && <span title="Home Zone">🏠</span>}
            <span
              className={`truncate max-w-[195px] ${
                isGoldZone
                  ? 'text-amber-200'
                  : effectiveMapType === 'royalBlue'
                  ? 'text-blue-200'
                  : effectiveMapType === 'royalYellow'
                  ? 'text-yellow-200'
                  : effectiveMapType === 'royalRed'
                  ? 'text-red-200'
                  : zone.name.toLowerCase() === 'brecilien'
                  ? 'text-purple-200'
                  : 'text-white'
              }`}
            >
              {zone.name}
            </span>
          </div>

          <div className={`flex flex-wrap items-center justify-center gap-1 ${!isRoads ? 'scale-90' : ''}`}>
            <TagTierBadge tier={zone.tier} mapType={effectiveMapType} />
            <TagZoneBadge
              zoneName={zone.name}
              mapType={effectiveMapType}
              category={dbEntry?.category}
              mapShape={mapShape}
              isGoldChest={isGoldZone}
            />
            {isRoads && <RoadLoreBadge lore={dbEntry?.roadConnectionType} />}
          </div>

          {/* Filter-Aware Intel Inside Diamond */}
          {(huntFilter === 'gold' || huntFilter === 'all') &&
            (counts.largeGold > 0 || counts.smallGold > 0) && (
              <div className="flex items-center justify-center gap-1.5 mt-0.5 pointer-events-auto">
                {counts.largeGold > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/30 border border-amber-300 text-amber-100 text-[11px] font-extrabold whitespace-nowrap shadow">
                    <ChestIcon tier="yellow" className="w-3.5 h-3.5 shrink-0" />
                    <span>{counts.largeGold} Large</span>
                  </span>
                )}
                {counts.smallGold > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-yellow-500/15 border border-yellow-400/55 text-yellow-200 text-[11px] font-semibold whitespace-nowrap shadow-sm">
                    <span>{counts.smallGold} Small</span>
                  </span>
                )}
              </div>
            )}

          {(huntFilter === 'green' || (huntFilter === 'all' && !isGoldZone)) &&
            counts.green > 0 && (
              <div className="flex items-center justify-center gap-1.5 mt-0.5 pointer-events-auto">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-[11px] font-bold whitespace-nowrap shadow-sm">
                  <ChestIcon tier="green" className="w-3.5 h-3.5 shrink-0" />
                  <span>{counts.green} Green</span>
                </span>
              </div>
            )}

          {huntFilter === 'gathering' && gatheringChips.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-1 mt-0.5 pointer-events-auto">
              {gatheringChips.slice(0, 4).map((g) => {
                const isCleared = Number(features.clearedResources?.[g.type] ?? 0) > 0;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const now = Date.now();
                      const nextCleared = { ...(features.clearedResources ?? {}) };
                      if (clearAllMode) {
                        for (const chip of gatheringChips) {
                          if (isCleared) delete nextCleared[chip.type];
                          else nextCleared[chip.type] = now;
                        }
                      } else if (isCleared) {
                        delete nextCleared[g.type];
                      } else {
                        nextCleared[g.type] = now;
                      }
                      void onSaveZone(zone.id, {
                        chestStatus: zone.chestStatus,
                        respawnMins: 0,
                        chestRespawnMsOverride: zone.chestRespawnMs,
                        powerCore: zone.powerCore,
                        crystalCreature: zone.crystalCreature,
                        redsCount: zone.redsCount,
                        notes: zone.notes,
                        rotation: zone.rotation,
                        isHome: zone.isHome,
                        features: {
                          ...features,
                          clearedResources: nextCleared,
                          lastUpdatedAt: now,
                        },
                      });
                    }}
                    title={
                      clearAllMode
                        ? isCleared
                          ? `Undo all resources on ${zone.name}`
                          : `Clear all resources on ${zone.name} at once`
                        : isCleared
                        ? `${g.label} cleared — click to undo`
                        : `Click to mark ${g.label} cleared`
                    }
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap shadow-sm transition-colors ${
                      isCleared
                        ? 'bg-slate-800/80 border-slate-600/70 text-slate-400 line-through'
                        : 'bg-teal-500/20 border-teal-400/50 text-teal-100 hover:bg-teal-500/35'
                    }`}
                  >
                    <ResourceIcon
                      type={g.type}
                      className={`w-3 h-3 shrink-0 ${isCleared ? 'opacity-40' : ''}`}
                    />
                    <span>×{g.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Zone Actions */}
      {isRoads ? (
        <div
          className="absolute bottom-[56px] left-1/2 -translate-x-1/2 z-20 flex items-center justify-center gap-2"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Hostile PvP Flag (Magenta/Fuchsia — Distinct from Red Zone) */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              setRedsOpen((v) => !v);
            }}
            title="Flag hostile PvP players (Fuchsia alert, distinct from Red Zone)"
            className={`h-8 px-2.5 rounded-md flex items-center gap-1.5 border cursor-pointer transition-all ${
              hasReds || redsOpen
                ? 'bg-fuchsia-600/35 border-fuchsia-400 shadow-[0_4px_12px_-2px_rgba(236,72,153,0.65)]'
                : 'bg-gray-700/80 border-gray-600 hover:bg-gray-600/85'
            }`}
          >
            <RedsIcon className="w-4 h-4 shrink-0" />
            {(hasReds || redsOpen) && (
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => handleUpdateReds(activeRedsCount - 1)}
                  className="w-4 h-4 bg-gray-900/70 rounded text-[10px] font-bold hover:bg-gray-800"
                >
                  -
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={redsInput}
                  placeholder="0"
                  onChange={(e) => {
                    setRedsInput(e.target.value);
                    const num = parseInt(e.target.value, 10);
                    if (!Number.isNaN(num)) handleUpdateReds(num);
                  }}
                  className="w-5 h-4 bg-gray-950/70 border border-gray-600 rounded text-center text-[10px] font-mono font-bold text-white"
                />
                <button
                  type="button"
                  onClick={() => handleUpdateReds(activeRedsCount + 1)}
                  className="w-4 h-4 bg-gray-900/70 rounded text-[10px] font-bold hover:bg-gray-800"
                >
                  +
                </button>
              </div>
            )}
            {redsTimer && !redsOpen && (
              <span className="text-[9px] font-mono font-bold text-fuchsia-200 leading-none">
                {redsTimer}
              </span>
            )}
          </div>

          {/* Chest Timer / Zone Settings Trigger */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setConfirmDelete(false);
              setShowAllModalChests(false);
              setChestModalOpen(true);
            }}
            title={
              hasOpenWindow
                ? `${chestSummary.openWindowCount} chest window(s) OPEN — click to view/reset`
                : hasWaitingTimer
                ? `Next chest window opens in ${chestCountdown} (@${formatClockLabel(soonestOpenMs, showLocalTime)})`
                : showChestTimerBtn
                ? 'Individual Per-Chest Timers & Zone Options'
                : 'Zone Options'
            }
            className={`h-8 px-2.5 rounded-md flex items-center gap-1.5 border cursor-pointer transition-all whitespace-nowrap ${
              hasOpenWindow || isRespawnFinished
                ? 'bg-emerald-500/35 border-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.65)] animate-pulse'
                : chestSummary.fastRollNowCount > 0
                ? 'bg-sky-500/30 border-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.6)] animate-pulse'
                : hasWaitingTimer
                ? 'bg-amber-500/25 border-amber-400 shadow-[0_4px_10px_-2px_rgba(245,158,11,0.5)]'
                : hasOverdue
                ? 'bg-orange-500/30 border-orange-400'
                : showChestTimerBtn && !hasReds
                ? 'bg-emerald-900/50 border-emerald-400/70 hover:bg-emerald-800/60'
                : hasReds
                ? 'bg-fuchsia-900/75 border-fuchsia-400/70 hover:bg-fuchsia-800/80'
                : 'bg-gray-700/80 border-gray-600 hover:bg-gray-600/85'
            }`}
          >
            {showChestTimerBtn ? (
              <>
                <ChestIcon
                  tier={
                    huntFilter === 'green'
                      ? 'green'
                      : huntFilter === 'gold'
                      ? 'yellow'
                      : hasGreenChests && !isGoldZone
                      ? 'green'
                      : hasBlueChests && !isGoldZone
                      ? 'blue'
                      : 'yellow'
                  }
                  className="w-4 h-4 shrink-0"
                />
                {hasOpenWindow || isRespawnFinished ? (
                  <span className="text-[10px] font-mono font-extrabold text-emerald-100 leading-none">
                    OPEN{chestSummary.openWindowCount > 1 ? ` (${chestSummary.openWindowCount})` : '!'}
                  </span>
                ) : hasWaitingTimer ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-200 leading-none">
                    <span>{chestCountdown}</span>
                    <span className="text-[9px] text-amber-100/80">@{comeBackClock}</span>
                    {chestSummary.totalChests > 1 && (
                      <span className="px-1 rounded bg-black/40 text-[9px] text-white/90">
                        {chestSummary.timedCount}/{chestSummary.totalChests}
                      </span>
                    )}
                  </span>
                ) : hasOverdue ? (
                  <span className="text-[10px] font-mono font-bold text-orange-200 leading-none">
                    MAX WIN
                  </span>
                ) : hasReds ? (
                  <span className="text-[10px] font-mono font-bold text-fuchsia-200 leading-none">
                    PVP
                  </span>
                ) : (
                  <span className="text-[10px] font-mono font-bold text-emerald-300 leading-none">
                    READY{chestSummary.totalChests > 1 ? ` (${chestSummary.totalChests})` : ''}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[10px] font-semibold text-gray-200">Options</span>
            )}
          </button>

          {/* 1-Click Clear / Clear All Button (controlled by Clear All at Once ON/OFF toggle) */}
          {showChestTimerBtn && chestSummary.firstUntimedSlot && (() => {
            const untimedSlots = chestSummary.slots.filter((s) => !s.entry);
            const willClearAll = clearAllMode && untimedSlots.length > 1;
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (clearAllMode && untimedSlots.length > 1) {
                    const now = Date.now();
                    const existing = features.chestTimers ?? [];
                    const dropIds = new Set(untimedSlots.map((s) => s.id));
                    const nextEntries: ChestTimerEntry[] = [
                      ...existing.filter((entry) => !dropIds.has(entry.id)),
                      ...untimedSlots.map((s) => ({
                        id: s.id,
                        kind: s.kind,
                        label: s.label,
                        clearedAtMs: now,
                      })),
                    ];
                    applyChestEntriesUpdate(nextEntries, 'chest_cleared');
                  } else {
                    const slot = chestSummary.firstUntimedSlot;
                    if (!slot) return;
                    handleMarkChestSlotCleared(slot.id, slot.kind, slot.label);
                  }
                }}
                title={
                  willClearAll
                    ? `Clear all ${untimedSlots.length} chests on ${zone.name} and start respawn timers together`
                    : `Mark ${chestSummary.firstUntimedSlot.label} cleared now (${CHEST_RESPAWN_SPECS[chestSummary.firstUntimedSlot.kind].windowLabel})`
                }
                className={`h-8 px-2 rounded-md flex items-center gap-1 border text-[10px] font-mono font-bold shadow transition-colors whitespace-nowrap ${
                  willClearAll
                    ? 'bg-amber-400 hover:bg-amber-300 border-amber-200 text-slate-950'
                    : 'bg-amber-500/25 hover:bg-amber-500/45 border-amber-400/80 text-amber-100'
                }`}
              >
                <span>✓</span>
                <span>
                  {willClearAll
                    ? `All (${untimedSlots.length})`
                    : chestSummary.totalChests > 1
                    ? chestSummary.firstUntimedSlot.id.toUpperCase()
                    : 'Clear'}
                </span>
              </button>
            );
          })()}

          {/* 1-Click Group Home toggle on Hideout / staging / non-chest roads */}
          {!showChestTimerBtn && (
            <button
              type="button"
              title={zone.isHome ? 'Unset Group Home' : 'Set as Home for this Jump Group'}
              onClick={(e) => {
                e.stopPropagation();
                commitFeaturesUpdate({}, { isHome: !zone.isHome });
              }}
              className={`h-8 px-2 rounded-md flex items-center justify-center border text-xs transition-colors ${
                zone.isHome
                  ? 'bg-green-700/75 border-green-400 text-white'
                  : 'bg-gray-700/80 border-gray-600 text-gray-300 hover:text-white'
              }`}
            >
              🏠
            </button>
          )}
        </div>
      ) : isVirtualNode ? (
        <div
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 pointer-events-none"
        >
          <span className="px-2 py-0.5 rounded-full bg-cyan-950/90 border border-dashed border-cyan-400/60 text-[9px] font-bold text-cyan-200 whitespace-nowrap">
            Preview
          </span>
        </div>
      ) : (
        /* Non-Road Nodes (Blackzone / Royal / Brecilien): Set Home Control */
        <div
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title={zone.isHome ? 'Unset Home' : 'Set as Home'}
            onClick={(e) => {
              e.stopPropagation();
              commitFeaturesUpdate({}, { isHome: !zone.isHome });
            }}
            className={`w-6 h-6 rounded flex items-center justify-center border text-[11px] transition-colors ${
              zone.isHome
                ? 'bg-green-700/70 border-green-400 text-white'
                : 'bg-gray-700/80 border-gray-600 text-gray-300 hover:text-white'
            }`}
          >
            🏠
          </button>
        </div>
      )}

      {/* Individual Per-Chest Timers & Zone Options Modal */}
      {chestModalOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[318px] max-w-[92vw] rounded-xl shadow-2xl backdrop-blur-xl border p-3 text-left space-y-2 z-50 ${
            hasReds ? 'bg-fuchsia-950/95 border-fuchsia-500/60' : 'bg-gray-900/95 border-gray-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ChestIcon
                tier={
                  huntFilter === 'green'
                    ? 'green'
                    : huntFilter === 'gold'
                    ? 'yellow'
                    : hasGreenChests && !isGoldZone
                    ? 'green'
                    : hasBlueChests && !isGoldZone
                    ? 'blue'
                    : 'yellow'
                }
                className="w-5 h-5 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[11px] uppercase text-white font-bold tracking-wider truncate">
                  {zone.name}
                </div>
                <div className="text-[10px] text-gray-400">
                  Per-Chest Timers · {zone.tier}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {allChestSummary.totalChests > chestSummary.totalChests && (
                <button
                  type="button"
                  onClick={() => setShowAllModalChests((v) => !v)}
                  className="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 border border-gray-600 text-[10px] font-semibold text-gray-200"
                >
                  {showAllModalChests
                    ? 'Filter Only'
                    : `All (${allChestSummary.totalChests})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => setChestModalOpen(false)}
                className="zone-button px-2 py-0.5 text-[10px] font-bold shrink-0"
              >
                ✕
              </button>
            </div>
          </div>

          {(activeModalSummary.totalChests > 0 || showChestTimerBtn) && (
            <>
              {counts.largeGold > 0 && huntFilter !== 'green' && (
                <div className="px-2.5 py-1.5 rounded bg-amber-500/10 border border-amber-500/35 text-[10px] text-amber-200 leading-snug">
                  <span className="font-bold">Gold Large Rule:</span> Earlier respawn = weak previous loot roll; closer to 4h = high-rarity previous loot roll.
                </div>
              )}

              <div className="max-h-60 overflow-y-auto space-y-2 pr-0.5">
                {activeModalSummary.slots.map((slot) => {
                  const spec = CHEST_RESPAWN_SPECS[slot.kind];
                  const ev = slot.evaluated;
                  const badgeCls = !ev
                    ? 'bg-gray-800 border-gray-600 text-gray-300'
                    : ev.stage === 'window_open'
                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                    : ev.stage === 'overdue'
                    ? 'bg-orange-500/25 border-orange-400 text-orange-200'
                    : ev.stage === 'despawning'
                    ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                    : 'bg-amber-500/20 border-amber-400/70 text-amber-200';

                  return (
                    <div
                      key={slot.id}
                      className="rounded-lg border border-gray-700/90 bg-gray-950/75 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ChestIcon
                            tier={
                              slot.kind === 'green'
                                ? 'green'
                                : slot.kind === 'blue'
                                ? 'blue'
                                : 'yellow'
                            }
                            className="w-4 h-4 shrink-0"
                          />
                          <span className="text-xs font-bold text-white truncate">
                            {slot.label}
                          </span>
                          <span className="text-[10px] font-mono text-gray-400">
                            ({spec.windowLabel})
                          </span>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap ${badgeCls}`}
                        >
                          {ev ? ev.stageLabel : 'Untimed'}
                        </span>
                      </div>

                      {ev && (
                        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono bg-gray-900/90 rounded px-2 py-1.5">
                          <div className="text-gray-400">
                            Fast Roll (+3m):{' '}
                            <span
                              className={
                                ev.isFastRollNow
                                  ? 'text-sky-300 font-bold animate-pulse'
                                  : ev.isFastRollDone
                                  ? 'text-gray-500'
                                  : 'text-sky-200 font-semibold'
                              }
                            >
                              {ev.isFastRollNow
                                ? 'CHECK NOW'
                                : ev.isFastRollDone
                                ? 'Done'
                                : formatCountdown(ev.fastRollRemainingMs).slice(3)}
                            </span>
                          </div>
                          <div className="text-gray-400 text-right">
                            Despawn:{' '}
                            <span className="text-gray-200">
                              {ev.despawnRemainingMs > 0
                                ? formatCountdown(ev.despawnRemainingMs).slice(3)
                                : 'Gone'}
                            </span>
                          </div>
                          <div className="text-amber-200">
                            Open:{' '}
                            <b>
                              {ev.openRemainingMs > 0
                                ? formatCountdown(ev.openRemainingMs)
                                : 'NOW'}
                            </b>
                          </div>
                          <div className="text-gray-300 text-right">
                            Max:{' '}
                            <span>
                              {ev.closeRemainingMs > 0
                                ? formatCountdown(ev.closeRemainingMs)
                                : 'Overdue'}
                            </span>
                          </div>
                          <div className="col-span-2 text-[9px] text-amber-100/80 pt-0.5 border-t border-gray-800 flex items-center justify-between">
                            <span>Opens @{formatClockLabel(ev.windowOpenAtMs, showLocalTime)}</span>
                            <span>Max @{formatUtcClockHHMM(ev.windowCloseAtMs)}</span>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleMarkChestSlotCleared(slot.id, slot.kind, slot.label)
                          }
                          className="flex-1 py-1 rounded text-[11px] font-bold border border-amber-400/75 bg-amber-500/20 text-amber-100 hover:bg-amber-500/35 transition-colors"
                        >
                          {ev ? 'Restart Cleared Now' : '✓ Chest Cleared Now'}
                        </button>
                        {ev && (
                          <button
                            type="button"
                            onClick={() => handleResetChestSlot(slot.id)}
                            title="Mark this chest ready / clear timer"
                            className="px-2 py-1 rounded text-[11px] font-bold border border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/30"
                          >
                            Ready
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeModalSummary.timedCount > 1 && (
                <button
                  type="button"
                  onClick={handleResetVisibleZoneChests}
                  className="w-full py-1 rounded text-[11px] font-semibold border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                >
                  Reset {activeModalSummary.timedCount} Shown Chests to Ready
                </button>
              )}
            </>
          )}

          <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-gray-700/80">
            <button
              type="button"
              onClick={() => {
                onSetPlayerHere(zone.id);
                setChestModalOpen(false);
              }}
              className={`px-2.5 py-1.5 rounded text-xs font-bold border flex items-center gap-1 whitespace-nowrap ${
                isPlayerHere
                  ? 'bg-cyan-500/35 border-cyan-300 text-cyan-100'
                  : 'bg-gray-800 border-cyan-500/50 text-cyan-200 hover:bg-cyan-900/40'
              }`}
            >
              <ScoutCharacterIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{isPlayerHere ? 'Here' : "I'm Here"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                commitFeaturesUpdate({}, { isHome: !zone.isHome });
                setChestModalOpen(false);
              }}
              className={`flex-1 py-1.5 rounded text-xs font-semibold border truncate ${
                zone.isHome
                  ? 'bg-green-700/60 border-green-400 text-green-100'
                  : 'bg-gray-800 border-gray-600 text-gray-300 hover:text-white'
              }`}
            >
              {zone.isHome ? '🏠 Active Home' : 'Set Active Home'}
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="px-2.5 py-1.5 rounded bg-red-900/60 hover:bg-red-700 text-xs text-red-200 font-semibold border border-red-500/40 shrink-0"
              >
                Delete
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setChestModalOpen(false);
                  void onDeleteZone(zone.id);
                }}
                className="px-2.5 py-1.5 rounded bg-red-600 hover:bg-red-500 text-xs text-white font-bold shrink-0"
              >
                Confirm
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

ZoneNode.displayName = 'ZoneNode';
