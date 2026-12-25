import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Globe,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { ZoneGroup } from '../utils/avaGroups';
import type { WorldJumpFilterLevel } from '../utils/worldMapGraph';
import type { GatheringFilterResource, HuntFilterMode } from '../types/ava';
import { ChestIcon, ResourceIcon } from './AvaIcons';

export interface LeftCommandMenuProps {
  groups: ZoneGroup[];
  isRoomClientMode?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  skipHostiles: boolean;
  onChangeHuntFilter: (mode: HuntFilterMode) => void;
  onChangeResourceFilter: (res: GatheringFilterResource) => void;
  onToggleSkipHostiles: () => void;
  onBestRoute: () => void;
  goldRotationOpen?: boolean;
  goldRotationCount?: number;
  goldRotationTarget?: number;
  onToggleGoldRotation?: () => void;
  clearAllMode: boolean;
  onToggleClearAllMode: () => void;
  worldJumpFilter: WorldJumpFilterLevel;
  maxLiveWorldJumps?: number | null;
  onChangeWorldJumpFilter?: (level: WorldJumpFilterLevel) => void;
  mergeCountsByHop?: Record<1 | 2 | 3 | 4 | 5 | 6, number>;
  mergeCountAll?: number;
  originGroupCount?: number;
  worldBridgeCount?: number;
  onOpenWorldBridges: () => void;
  onSaveVirtualMerges?: () => Promise<void>;
}

const FOCUS_OPTIONS: Array<{
  id: HuntFilterMode;
  label: string;
  activeClass: string;
  inactiveIcon?: React.ReactNode;
}> = [
  {
    id: 'gold',
    label: 'Gold Chest',
    activeClass: 'bg-amber-500/18 border-amber-400/75 text-amber-100',
  },
  {
    id: 'green',
    label: 'Green Chest',
    activeClass: 'bg-emerald-500/18 border-emerald-400/75 text-emerald-100',
  },
  {
    id: 'gathering',
    label: 'Gathering',
    activeClass: 'bg-teal-500/18 border-teal-400/75 text-teal-100',
  },
  {
    id: 'all',
    label: 'All Maps',
    activeClass: 'bg-slate-700/80 border-slate-400/60 text-white',
  },
];

const RESOURCE_OPTIONS: Array<{ id: GatheringFilterResource; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'fiber', label: 'Fiber' },
  { id: 'ore', label: 'Ore' },
  { id: 'hide', label: 'Hide' },
  { id: 'wood', label: 'Wood' },
  { id: 'stone', label: 'Stone' },
];

export const LeftCommandMenu: React.FC<LeftCommandMenuProps> = ({
  groups,
  isRoomClientMode = false,
  open: controlledOpen,
  onOpenChange,
  huntFilter,
  resourceFilter,
  skipHostiles,
  onChangeHuntFilter,
  onChangeResourceFilter,
  onToggleSkipHostiles,
  onBestRoute,
  goldRotationOpen = false,
  goldRotationCount = 0,
  goldRotationTarget = 10,
  onToggleGoldRotation,
  clearAllMode,
  onToggleClearAllMode,
  worldJumpFilter,
  maxLiveWorldJumps = null,
  onChangeWorldJumpFilter,
  mergeCountsByHop,
  mergeCountAll = 0,
  originGroupCount,
  worldBridgeCount = 0,
  onOpenWorldBridges,
  onSaveVirtualMerges,
}) => {
  const [localMenuOpen, setLocalMenuOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const menuOpen = controlledOpen ?? localMenuOpen;
  const setMenuOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setLocalMenuOpen(next);
  };

  const [focusOpen, setFocusOpen] = useState<boolean>(true);
  const [worldOpen, setWorldOpen] = useState<boolean>(true);

  const effectiveCap = isRoomClientMode ? (maxLiveWorldJumps ?? 2) : null;
  const allowedWorldLevels = useMemo(() => {
    if (effectiveCap !== null && effectiveCap <= 0) return [] as WorldJumpFilterLevel[];
    return ([0, 1, 2, 3, 4, 5, 6, 99] as WorldJumpFilterLevel[]).filter((lvl) =>
      effectiveCap === null
        ? true
        : lvl === 0
        ? true
        : lvl === 99
        ? effectiveCap >= 100
        : lvl <= effectiveCap
    );
  }, [effectiveCap]);

  const huntSummaryLabel =
    huntFilter === 'gold'
      ? 'Gold'
      : huntFilter === 'green'
      ? 'Green'
      : huntFilter === 'gathering'
      ? resourceFilter === 'all'
        ? 'Gather'
        : resourceFilter.charAt(0).toUpperCase() + resourceFilter.slice(1)
      : 'All';

  const worldSummaryLabel =
    worldJumpFilter === 0
      ? 'Off'
      : worldJumpFilter === 99
      ? 'All'
      : `≤${worldJumpFilter}J`;

  const goldPct =
    goldRotationTarget > 0
      ? Math.min(100, Math.round((goldRotationCount / goldRotationTarget) * 100))
      : 0;

  const canSaveMerges =
    worldJumpFilter > 0 &&
    (originGroupCount ?? groups.length) > groups.length &&
    Boolean(onSaveVirtualMerges);

  const topOffsetClass = isRoomClientMode
    ? 'top-[calc(var(--room-bar-offset,56px)+10px)]'
    : 'top-2.5';

  if (!menuOpen) {
    return (
      <div
        className={`fixed left-3 z-40 flex items-center pointer-events-auto ${topOffsetClass}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-expanded={false}
          title="Open Road Filters"
          className="h-9 px-3 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800/95 border border-slate-700/70 hover:border-slate-500/80 text-slate-100 text-xs font-semibold flex items-center gap-2 shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
        >
          <PanelLeftOpen className="w-3.5 h-3.5 text-teal-300 shrink-0" />
          <span className="font-display tracking-tight">Filters</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      onPointerDown={(e) => e.stopPropagation()}
      aria-label="Road Filters"
      className={`fixed left-3 z-40 w-[272px] max-w-[calc(100vw-1.5rem)] flex flex-col rounded-2xl bg-[#0c1424]/92 border border-slate-700/65 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.92)] backdrop-blur-xl text-slate-100 pointer-events-auto overflow-hidden ${topOffsetClass}`}
      style={{
        maxHeight: isRoomClientMode
          ? 'calc(100vh - var(--room-bar-offset, 56px) - 5.2rem)'
          : 'calc(100vh - 5rem)',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800/85 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-teal-300 shrink-0" />
            <h2 className="font-display text-[13px] font-semibold tracking-tight text-slate-50 truncate">
              Road Filters
            </h2>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
            <span>{huntSummaryLabel}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{clearAllMode ? 'Clear all' : 'One by one'}</span>
            {worldJumpFilter > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-cyan-300 font-mono tabular-nums">{worldSummaryLabel}</span>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen(false)}
          aria-label="Collapse Road Filters"
          title="Collapse Road Filters"
          className="w-8 h-8 rounded-lg hover:bg-slate-800/80 text-slate-400 hover:text-slate-100 flex items-center justify-center transition-colors duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
        {/* Clear All at Once Switch */}
        <section className="px-4 py-3">
          <button
            type="button"
            role="switch"
            aria-checked={clearAllMode}
            onClick={onToggleClearAllMode}
            className="w-full flex items-center justify-between gap-3 text-left py-0.5 rounded-lg group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Zap
                  className={`w-3.5 h-3.5 shrink-0 transition-colors duration-150 ${
                    clearAllMode ? 'text-amber-300' : 'text-slate-500'
                  }`}
                />
                <span className="text-[12px] font-semibold text-slate-100 group-hover:text-white truncate">
                  Clear All at Once
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400 leading-snug">
                {clearAllMode
                  ? 'Map clear starts all timers together'
                  : 'Clears one chest or node at a time'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[10px] font-semibold tracking-wide transition-colors duration-150 ${
                  clearAllMode ? 'text-amber-300' : 'text-slate-500'
                }`}
              >
                {clearAllMode ? 'ON' : 'OFF'}
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-150 ${
                  clearAllMode ? 'bg-amber-400' : 'bg-slate-700/90'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-slate-950 shadow-sm transition-transform duration-150 ${
                    clearAllMode ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
            </div>
          </button>
        </section>

        {/* Focus Filter */}
        <section className="px-4 py-3">
          <button
            type="button"
            aria-expanded={focusOpen}
            onClick={() => setFocusOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left py-0.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
          >
            <span className="text-[12px] font-semibold text-slate-100 truncate">
              Focus Filter
            </span>
            <span className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] font-medium text-amber-300/95">
                {huntSummaryLabel}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                  focusOpen ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </span>
          </button>

          {focusOpen && (
            <div className="mt-3 space-y-2.5">
              {/* 2x2 Hunt Mode Selector */}
              <div className="grid grid-cols-2 gap-1.5">
                {FOCUS_OPTIONS.map((item) => {
                  const active = huntFilter === item.id;
                  const icon =
                    item.id === 'gold' ? (
                      <ChestIcon tier="yellow" className="w-3.5 h-3.5 shrink-0" />
                    ) : item.id === 'green' ? (
                      <ChestIcon tier="green" className="w-3.5 h-3.5 shrink-0" />
                    ) : item.id === 'gathering' ? (
                      <ResourceIcon type="fibre" className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                    );
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onChangeHuntFilter(item.id)}
                      aria-pressed={active}
                      className={`h-9 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 ${
                        active
                          ? item.activeClass
                          : 'bg-slate-900/70 border-slate-800/90 text-slate-300 hover:bg-slate-800/70 hover:text-white hover:border-slate-600/80'
                      }`}
                    >
                      {icon}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Resource Sub-Filter when Gathering is active */}
              {huntFilter === 'gathering' && (
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-900/80">
                  {RESOURCE_OPTIONS.map((r) => {
                    const active = resourceFilter === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onChangeResourceFilter(r.id)}
                        aria-pressed={active}
                        className={`h-7 px-1.5 rounded-md text-[11px] font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 ${
                          active
                            ? 'bg-teal-500/25 text-teal-100 font-semibold'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Skip Hostiles Switch + Best Route CTA */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={skipHostiles}
                  onClick={onToggleSkipHostiles}
                  className="flex-1 h-8 px-2.5 rounded-lg border border-slate-800/90 bg-slate-900/70 hover:bg-slate-800/70 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-200 transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400/70"
                >
                  <span>Skip PvP</span>
                  <span
                    className={`text-[10px] font-semibold ${
                      skipHostiles ? 'text-fuchsia-300' : 'text-slate-500'
                    }`}
                  >
                    {skipHostiles ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onBestRoute}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/60 text-amber-100 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
                >
                  <Route className="w-3.5 h-3.5 shrink-0" />
                  <span>Best Route</span>
                </button>
              </div>

              {/* Gold Tour Action Row with clean progress bar */}
              {onToggleGoldRotation && (
                <button
                  type="button"
                  onClick={onToggleGoldRotation}
                  aria-pressed={goldRotationOpen}
                  className={`w-full px-2.5 py-2 rounded-lg border text-[11px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
                    goldRotationOpen
                      ? 'bg-amber-400 border-amber-200 text-slate-950'
                      : 'bg-slate-900/70 hover:bg-slate-800/80 border-slate-800/90 text-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Compass
                        className={`w-3.5 h-3.5 shrink-0 ${
                          goldRotationOpen ? 'text-slate-950' : 'text-amber-300'
                        }`}
                      />
                      <span>Gold Tour</span>
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[10px] ${
                        goldRotationOpen ? 'text-slate-900' : 'text-amber-200'
                      }`}
                    >
                      {goldRotationCount}/{goldRotationTarget}
                    </span>
                  </div>
                  <div
                    className={`mt-1.5 h-1 w-full rounded-full overflow-hidden ${
                      goldRotationOpen ? 'bg-slate-950/20' : 'bg-slate-800'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-200 ${
                        goldRotationOpen ? 'bg-slate-950' : 'bg-amber-400'
                      }`}
                      style={{ width: `${goldPct}%` }}
                    />
                  </div>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Live World Jump */}
        {onChangeWorldJumpFilter && allowedWorldLevels.length > 0 && (
          <section className="px-4 py-3">
            <button
              type="button"
              aria-expanded={worldOpen}
              onClick={() => setWorldOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left py-0.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Globe className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span className="text-[12px] font-semibold text-slate-100 truncate">
                  Live World Jump
                </span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-mono tabular-nums text-cyan-300">
                  {worldSummaryLabel}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                    worldOpen ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </span>
            </button>

            {worldOpen && (
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-900/80">
                  {allowedWorldLevels.map((lvl) => {
                    const isActive = worldJumpFilter === lvl;
                    const hopCount =
                      lvl === 0
                        ? 0
                        : lvl === 99
                        ? mergeCountAll
                        : mergeCountsByHop?.[lvl] ?? 0;
                    const prevCount =
                      lvl <= 1
                        ? 0
                        : lvl === 99
                        ? mergeCountsByHop?.[6] ?? 0
                        : mergeCountsByHop?.[(lvl - 1) as 1 | 2 | 3 | 4 | 5] ?? 0;
                    const hasMore = lvl > 0 && hopCount > prevCount;

                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onChangeWorldJumpFilter(lvl)}
                        aria-pressed={isActive}
                        title={
                          lvl === 0
                            ? 'Off — Origin jump groups only'
                            : lvl === 99
                            ? `All reachable groups (${hopCount})`
                            : `Within ${lvl} world jump${lvl === 1 ? '' : 's'} (${hopCount})`
                        }
                        className={`h-9 px-1 rounded-md text-[11px] font-semibold flex flex-col items-center justify-center leading-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                          isActive
                            ? lvl === 0
                              ? 'bg-emerald-500/25 text-emerald-100'
                              : 'bg-cyan-400 text-slate-950 font-bold'
                            : hasMore
                            ? 'bg-cyan-950/65 text-cyan-200 hover:bg-cyan-900/75'
                            : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
                        }`}
                      >
                        <span>{lvl === 0 ? 'Off' : lvl === 99 ? 'All' : `${lvl}J`}</span>
                        {lvl > 0 && (
                          <span
                            className={`text-[9px] font-mono tabular-nums mt-0.5 ${
                              isActive ? 'text-slate-900/80' : 'text-slate-400'
                            }`}
                          >
                            {hopCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Quiet unboxed summary line */}
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 px-0.5">
                  <span className="font-mono tabular-nums">
                    {worldJumpFilter === 0
                      ? `${originGroupCount ?? groups.length} origin grp`
                      : `${groups.length} merged grp`}
                  </span>
                  {effectiveCap !== null && (
                    <span className="font-mono tabular-nums text-cyan-300">
                      Max {effectiveCap >= 100 ? 'All' : `≤${effectiveCap}J`}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onOpenWorldBridges}
                    className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900/75 hover:bg-slate-800 border border-slate-800/90 hover:border-slate-600 text-teal-200 text-[11px] font-semibold transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
                  >
                    Bridges{worldBridgeCount > 0 ? ` (${worldBridgeCount})` : ''}
                  </button>
                  {canSaveMerges && onSaveVirtualMerges && (
                    <button
                      type="button"
                      onClick={() => void onSaveVirtualMerges()}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-slate-950 text-[11px] font-bold transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                    >
                      Save Merges
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
};
