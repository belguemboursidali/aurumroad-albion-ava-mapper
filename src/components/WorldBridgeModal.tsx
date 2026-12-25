import React, { useMemo, useState } from 'react';
import {
  findGroupWorldBridges,
  findNearestWorldHubBridges,
  findUnneededWorldBridgeCleanup,
  isWorldZone,
  WORLD_ALL_MAX_HOPS,
  type GroupWorldBridgeSuggestion,
  type HubWorldBridgeSuggestion,
  type WorldJumpFilterLevel,
} from '../utils/worldMapGraph';
import type { ZoneGroup } from '../utils/avaGroups';
import type { MappedZone, PortalConnection } from '../types/ava';
import { TagTierBadge } from './AvaIcons';

export type BridgeHopFilter = number;

interface WorldBridgeModalProps {
  isOpen: boolean;
  groups: ZoneGroup[];
  zones: MappedZone[];
  portals: PortalConnection[];
  playerZoneId: string | null;
  autoPruneDeadBridges: boolean;
  worldJumpFilter?: WorldJumpFilterLevel;
  onChangeWorldJumpFilter?: (level: WorldJumpFilterLevel) => void;
  virtualMergeCount?: number;
  onSaveVirtualMerges?: () => Promise<void>;
  onToggleAutoPrune: () => void;
  onApplyGroupBridge: (bridge: GroupWorldBridgeSuggestion) => Promise<void>;
  onApplyHubBridge: (bridge: HubWorldBridgeSuggestion) => Promise<void>;
  onCleanDeadWorldBridges: (includeHubs?: boolean) => Promise<number>;
  onOpenNewJumpWithWorld: () => void;
  onClose: () => void;
  roomBridgeLimit?: { used: number; max: number } | null;
  maxLiveWorldJumps?: number | null;
}

const HOP_OPTIONS: Array<{ value: BridgeHopFilter; label: string }> = [
  { value: 1, label: '0–1 Jump' },
  { value: 2, label: '2 Jumps' },
  { value: 3, label: '3 Jumps' },
  { value: 4, label: '4 Jumps' },
  { value: 5, label: '5 Jumps' },
  { value: 6, label: '6 Jumps' },
  { value: WORLD_ALL_MAX_HOPS, label: `All (≤${WORLD_ALL_MAX_HOPS})` },
];

export const WorldBridgeModal: React.FC<WorldBridgeModalProps> = ({
  isOpen,
  groups,
  zones,
  portals,
  playerZoneId,
  autoPruneDeadBridges,
  worldJumpFilter = 0,
  onChangeWorldJumpFilter,
  virtualMergeCount = 0,
  onSaveVirtualMerges,
  onToggleAutoPrune,
  onApplyGroupBridge,
  onApplyHubBridge,
  onCleanDeadWorldBridges,
  onOpenNewJumpWithWorld,
  onClose,
  roomBridgeLimit = null,
  maxLiveWorldJumps = null,
}) => {
  const hasWorldJumpCap = maxLiveWorldJumps !== null && maxLiveWorldJumps !== undefined;
  const effectiveMaxInspectHops = hasWorldJumpCap
    ? Math.max(0, Math.min(WORLD_ALL_MAX_HOPS, maxLiveWorldJumps))
    : WORLD_ALL_MAX_HOPS;
  const allowedFilterLevels: WorldJumpFilterLevel[] = hasWorldJumpCap
    ? ([0, 1, 2, 3, 4, 5, 6, 99] as WorldJumpFilterLevel[]).filter((lvl) =>
        lvl === 0 ? true : lvl === 99 ? maxLiveWorldJumps >= 100 : lvl <= maxLiveWorldJumps
      )
    : ([0, 1, 2, 3, 4, 5, 6, 99] as WorldJumpFilterLevel[]);

  const [maxHops, setMaxHops] = useState<BridgeHopFilter>(() => {
    const base =
      worldJumpFilter === 99 ? WORLD_ALL_MAX_HOPS : worldJumpFilter !== 0 ? worldJumpFilter : 6;
    if (hasWorldJumpCap && maxLiveWorldJumps > 0) {
      return Math.min(base, maxLiveWorldJumps);
    }
    return base;
  });
  const [exactMatchOnly, setExactMatchOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const allGroupBridges = useMemo(
    () => (isOpen ? findGroupWorldBridges(groups, zones, WORLD_ALL_MAX_HOPS) : []),
    [isOpen, groups, zones]
  );

  const allHubBridges = useMemo(
    () => (isOpen ? findNearestWorldHubBridges(groups, zones, 6) : []),
    [isOpen, groups, zones]
  );

  const clampedMaxHops = hasWorldJumpCap
    ? effectiveMaxInspectHops <= 0
      ? 0
      : Math.min(maxHops, effectiveMaxInspectHops)
    : maxHops;

  const filteredGroupBridges = useMemo(() => {
    if (clampedMaxHops <= 0) return [];
    return allGroupBridges.filter((b) =>
      exactMatchOnly && clampedMaxHops < WORLD_ALL_MAX_HOPS
        ? b.hops === clampedMaxHops
        : b.hops <= clampedMaxHops
    );
  }, [allGroupBridges, clampedMaxHops, exactMatchOnly]);

  const filteredHubBridges = useMemo(() => {
    if (clampedMaxHops <= 0) return [];
    const cap = Math.min(6, clampedMaxHops);
    return allHubBridges.filter((b) =>
      exactMatchOnly && clampedMaxHops < WORLD_ALL_MAX_HOPS ? b.hops === cap : b.hops <= cap
    );
  }, [allHubBridges, clampedMaxHops, exactMatchOnly]);

  const cleanupPreview = useMemo(() => {
    if (!isOpen) return { removeZoneIds: [], removeZones: [], removePortalIds: [] };
    const protectedIds = new Set<string>();
    if (playerZoneId) protectedIds.add(playerZoneId);
    return findUnneededWorldBridgeCleanup(zones, portals, {
      protectedZoneIds: protectedIds,
      includeWorldHubs: false,
    });
  }, [isOpen, zones, portals, playerZoneId]);

  const strictCleanupPreview = useMemo(() => {
    if (!isOpen) return { removeZoneIds: [], removeZones: [], removePortalIds: [] };
    const protectedIds = new Set<string>();
    if (playerZoneId) protectedIds.add(playerZoneId);
    return findUnneededWorldBridgeCleanup(zones, portals, {
      protectedZoneIds: protectedIds,
      includeWorldHubs: true,
    });
  }, [isOpen, zones, portals, playerZoneId]);

  const worldZoneCount = useMemo(
    () => zones.filter((z) => isWorldZone(z)).length,
    [zones]
  );

  if (!isOpen) return null;

  const formatNodeTier = (mapType: string, tier: number): string => {
    if (mapType === 'outlands') return 'BZ';
    if (mapType === 'other') return 'Royal';
    return `T${Math.max(1, Math.min(8, tier || 4))}`;
  };

  return (
    <div
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 pointer-events-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] bg-[#0b1017] border border-teal-500/45 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-900/95 border-b border-slate-800 shrink-0 gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <span className="text-teal-300">🌍</span>
              <span>World Map Bridges &amp; Far-Jump Merge</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-teal-500/15 border border-teal-400/40 text-teal-200">
                ∞ No Expiry
              </span>
              {roomBridgeLimit && (
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                    roomBridgeLimit.used >= roomBridgeLimit.max
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                  }`}
                >
                  Room Rule: {roomBridgeLimit.used}/{roomBridgeLimit.max}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Connect Open-World exits &amp; same-map overlaps across {groups.length} Jump Group{groups.length === 1 ? '' : 's'} ({worldZoneCount} World maps on canvas).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="zone-button px-3 py-1 text-xs font-semibold shrink-0"
          >
            Close ✕
          </button>
        </div>

        {roomBridgeLimit && roomBridgeLimit.used >= roomBridgeLimit.max && (
          <div className="px-5 py-2 bg-amber-950/60 border-b border-amber-500/40 text-xs text-amber-200 font-semibold shrink-0">
            World Bridge limit reached for this room ({roomBridgeLimit.used}/{roomBridgeLimit.max}).
          </div>
        )}

        {/* Live Canvas Merge Filter + Far-Jump Hop Bar */}
        <div className="px-5 py-3 bg-slate-950/75 border-b border-slate-800 space-y-2.5 shrink-0">
          {onChangeWorldJumpFilter && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] uppercase tracking-wider font-bold text-cyan-300 mr-1">
                  Live Canvas Filter:
                </span>
                {hasWorldJumpCap && maxLiveWorldJumps <= 0 ? (
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-400">
                    Disabled by server room rule
                  </span>
                ) : (
                  allowedFilterLevels.map((lvl) => {
                    const isActive = worldJumpFilter === lvl;
                    const count =
                      lvl === 0
                        ? 0
                        : lvl === 99
                        ? allGroupBridges.length
                        : allGroupBridges.filter((b) => b.hops <= lvl).length;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          onChangeWorldJumpFilter(lvl);
                          if (lvl === 99) setMaxHops(WORLD_ALL_MAX_HOPS);
                          else if (lvl !== 0) setMaxHops(lvl);
                        }}
                        className={`px-2 py-0.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 ${
                          isActive
                            ? lvl === 0
                              ? 'bg-emerald-500/30 border-emerald-300 text-emerald-100'
                              : 'bg-cyan-400 border-cyan-200 text-slate-950 font-extrabold'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                      >
                        {lvl === 0
                          ? 'Off (Origin)'
                          : lvl === 99
                          ? `All${count > 0 ? ` (${count})` : ''}`
                          : `${lvl}J${count > 0 ? ` (${count})` : ''}`}
                      </button>
                    );
                  })
                )}
              </div>

              {worldJumpFilter > 0 && virtualMergeCount > 0 && onSaveVirtualMerges && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={async () => {
                    setBusyId('save-virtual');
                    try {
                      await onSaveVirtualMerges();
                      setNotice(
                        `Saved ${virtualMergeCount} live World-filter bridge(s) permanently!`
                      );
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="px-3 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-extrabold shadow transition-colors disabled:opacity-50"
                >
                  💾 Save {virtualMergeCount} Filter Merge{virtualMergeCount === 1 ? '' : 's'}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] uppercase tracking-wider font-bold text-slate-400 mr-1">
                Inspect Suggestions:
              </span>
              {HOP_OPTIONS.filter((opt) =>
                hasWorldJumpCap ? opt.value <= effectiveMaxInspectHops : true
              ).map((opt) => {
                const count = allGroupBridges.filter((b) =>
                  exactMatchOnly && opt.value < WORLD_ALL_MAX_HOPS ? b.hops === opt.value : b.hops <= opt.value
                ).length;
                const isActive = maxHops === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMaxHops(opt.value)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-teal-500 border-teal-300 text-slate-950 shadow'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {count > 0 && (
                      <span
                        className={`font-mono text-[10px] px-1 rounded ${
                          isActive ? 'bg-slate-950/20 text-slate-950' : 'bg-teal-500/20 text-teal-200'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 ml-1">
                <span>Max:</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, effectiveMaxInspectHops)}
                  value={Math.min(maxHops, Math.max(1, effectiveMaxInspectHops))}
                  disabled={hasWorldJumpCap && effectiveMaxInspectHops <= 0}
                  onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    if (Number.isFinite(n)) {
                      setMaxHops(
                        Math.max(1, Math.min(Math.max(1, effectiveMaxInspectHops), n))
                      );
                    }
                  }}
                  className="w-14 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-xs font-mono text-white disabled:opacity-45"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => setExactMatchOnly((v) => !v)}
              title="Switch between Up To N jumps vs Exact N jumps"
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                exactMatchOnly
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              {exactMatchOnly ? 'Mode: Exact Hops' : 'Mode: Up to N Hops'}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {notice && (
            <div className="px-3.5 py-2 rounded-xl bg-teal-950/80 border border-teal-400/60 text-xs font-semibold text-teal-100">
              {notice}
            </div>
          )}

          {/* Section 1: Mergeable Jump Groups */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-teal-300">
                1. Possible Merges ({filteredGroupBridges.length})
              </h3>
              {groups.length < 2 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenNewJumpWithWorld();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-[11px] font-bold"
                >
                  + Start 2nd Jump Group
                </button>
              )}
            </div>

            {filteredGroupBridges.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400 space-y-1">
                <div className="font-semibold text-slate-200">
                  {groups.length < 2
                    ? 'Map at least 2 Jump Groups with Open-World (BZ / Royal / City) exits or matching maps to discover merges.'
                    : `No Jump Groups within ${exactMatchOnly && maxHops !== 10 ? '' : '≤'}${maxHops === 10 ? '10' : maxHops} Open-World jump(s).`}
                </div>
                <div>
                  Try selecting <b className="text-teal-300">6 Jumps</b> or <b className="text-teal-300">All</b>, or ensure each Ava Jump has a Blackzone / Royal exit mapped.
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredGroupBridges.map((bridge) => {
                  const isBusy = busyId === bridge.id;
                  return (
                    <div
                      key={bridge.id}
                      className="rounded-xl border border-slate-700/85 bg-slate-900/75 p-3.5 space-y-2.5 hover:border-teal-400/60 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-white">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: bridge.fromGroupDot }}
                            />
                            {bridge.fromGroupLabel}
                          </span>
                          <span className="text-teal-300 font-mono">
                            ({bridge.fromZone.name})
                          </span>
                          <span className="text-slate-500">↔</span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-white">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: bridge.toGroupDot }}
                            />
                            {bridge.toGroupLabel}
                          </span>
                          <span className="text-teal-300 font-mono">
                            ({bridge.toZone.name})
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {bridge.unlockedGoldCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[11px] font-bold">
                              👑 {bridge.unlockedGoldCount} Gold
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                              bridge.hops === 0
                                ? 'bg-cyan-500/20 border-cyan-400/75 text-cyan-100'
                                : 'bg-teal-500/20 border-teal-400/70 text-teal-100'
                            }`}
                          >
                            {bridge.hops === 0
                              ? '0 Jumps · Same Map'
                              : `${bridge.hops} ${bridge.hops === 1 ? 'Jump' : 'Jumps'}`}
                          </span>
                        </div>
                      </div>

                      {/* Exact Open-World Bridge Path */}
                      <div className="flex flex-wrap items-center gap-1 text-[11px] bg-slate-950/75 border border-slate-800/90 rounded-lg px-2.5 py-2">
                        {bridge.hops === 0 ? (
                          <span className="text-cyan-200 font-semibold">
                            Exact Shared Map Match: Both Jump Groups mapped{' '}
                            <b className="text-white">{bridge.fromZone.name}</b> — ready to bridge across sides.
                          </span>
                        ) : (
                          bridge.pathNames.map((pName, idx) => {
                            const isEndpoint = idx === 0 || idx === bridge.pathNames.length - 1;
                            const isMissing = bridge.missingNodes.some((n) => n.name === pName);
                            return (
                              <React.Fragment key={`${bridge.id}-${pName}-${idx}`}>
                                {idx > 0 && (
                                  <span className="text-teal-400/80 font-mono px-0.5">→</span>
                                )}
                                <span
                                  className={`px-1.5 py-0.5 rounded font-medium ${
                                    isEndpoint
                                      ? 'bg-slate-800 text-white border border-slate-600'
                                      : isMissing
                                      ? 'bg-teal-500/20 text-teal-100 border border-teal-400/60 font-semibold'
                                      : 'bg-slate-800/60 text-slate-300 border border-slate-700'
                                  }`}
                                >
                                  {isMissing ? `+ ${pName}` : pName}
                                </span>
                              </React.Fragment>
                            );
                          })
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">
                          {bridge.hops === 0
                            ? '0-jump overlap link across sides (adds 0 new maps; keeps both Scouts’ sides).'
                            : bridge.missingNodes.length === 0
                            ? `Direct permanent border link (adds 0 new maps).`
                            : `Adds ${bridge.missingNodes.length} missing ${
                                bridge.continentKind === 'outlands' ? 'BZ' : 'World'
                              } map${bridge.missingNodes.length === 1 ? '' : 's'} + ${bridge.hops} ∞ World link${
                                bridge.hops === 1 ? '' : 's'
                              }.`}
                        </span>
                        <button
                          type="button"
                          disabled={
                            busyId !== null ||
                            Boolean(roomBridgeLimit && roomBridgeLimit.used >= roomBridgeLimit.max)
                          }
                          onClick={async () => {
                            setBusyId(bridge.id);
                            setNotice(null);
                            try {
                              await onApplyGroupBridge(bridge);
                              setNotice(
                                `Merged ${bridge.fromGroupLabel} ↔ ${bridge.toGroupLabel} (${
                                  bridge.hops === 0
                                    ? '0-jump same-map link'
                                    : `${bridge.hops} World jump${bridge.hops === 1 ? '' : 's'}`
                                })!`
                              );
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-extrabold shadow transition-colors disabled:opacity-50"
                        >
                          {isBusy
                            ? 'Merging...'
                            : bridge.hops === 0
                            ? 'Link Same Map (0J)'
                            : bridge.missingNodes.length > 0
                            ? `Merge (+${bridge.missingNodes.length} Maps)`
                            : 'Direct Link & Merge'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: Nearest Portal Towns / Rests / Royal Cities */}
          {filteredHubBridges.length > 0 && (
            <section className="space-y-2.5 pt-2 border-t border-slate-800/80">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                2. Nearest Portal Cities, Rests &amp; Safe Hubs ({filteredHubBridges.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filteredHubBridges.map((hub) => {
                  const isBusy = busyId === hub.id;
                  return (
                    <div
                      key={hub.id}
                      className="rounded-xl border border-slate-700/80 bg-slate-900/65 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 text-xs font-bold">
                          <TagTierBadge
                            tier={formatNodeTier(hub.hubNode.mapType, hub.hubNode.tier) as MappedZone['tier']}
                            mapType={hub.hubNode.mapType}
                          />
                          <span className="truncate text-white">{hub.hubNode.name}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/50 text-sky-200 text-[10px] font-mono font-bold shrink-0">
                          {hub.hops} {hub.hops === 1 ? 'Jump' : 'Jumps'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 truncate">
                        <span className="text-slate-400">{hub.groupLabel} ({hub.fromZone.name})</span>
                        {' → '}
                        <span className="text-teal-200">{hub.pathNames.slice(1).join(' → ')}</span>
                      </div>
                      <button
                        type="button"
                        disabled={
                          busyId !== null ||
                          Boolean(roomBridgeLimit && roomBridgeLimit.used >= roomBridgeLimit.max)
                        }
                        onClick={async () => {
                          setBusyId(hub.id);
                          setNotice(null);
                          try {
                            await onApplyHubBridge(hub);
                            setNotice(
                              `Bridged ${hub.groupLabel} to ${hub.hubNode.name} (${hub.hops} World jump${
                                hub.hops === 1 ? '' : 's'
                              }).`
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-sky-600/35 border border-sky-500/45 text-sky-100 text-[11px] font-bold transition-colors disabled:opacity-50"
                      >
                        {isBusy
                          ? 'Bridging...'
                          : `Bridge to ${hub.hubNode.name} (+${hub.missingNodes.length} Maps)`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 3: Pro World-Map Mix & Auto-Cleanup Rules */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                <span>⚙️</span>
                <span>World Map Mix &amp; Cleanup Rules</span>
              </div>
              <button
                type="button"
                onClick={onToggleAutoPrune}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                  autoPruneDeadBridges
                    ? 'bg-emerald-600/30 border-emerald-400 text-emerald-100'
                    : 'bg-slate-800 border-slate-600 text-slate-300'
                }`}
              >
                Auto-Clean Dead Bridges: {autoPruneDeadBridges ? 'ON' : 'OFF'}
              </button>
            </div>

            <ul className="text-[11px] text-slate-400 space-y-1 list-disc pl-4">
              <li>
                <b className="text-teal-200">No Expiry Between World Maps:</b> Links between two open-world maps use permanent <span className="font-mono text-teal-300">∞ World</span> borders and never auto-expire or cap party size.
              </li>
              <li>
                <b className="text-amber-200">Ava Road Expiry Prunes Dead Bridges:</b> When an Ava portal expires, leftover pass-through BZ/Royal bridges that no longer connect two Ava Roads (or Home) are automatically cleaned, while direct 1-hop road exits stay intact.
              </li>
            </ul>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={busyId !== null || cleanupPreview.removeZoneIds.length === 0}
                onClick={async () => {
                  setBusyId('clean');
                  try {
                    const count = await onCleanDeadWorldBridges(false);
                    setNotice(
                      count > 0
                        ? `Cleaned ${count} unneeded World bridge map(s).`
                        : 'Canvas has zero dead World bridges.'
                    );
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-200 text-[11px] font-bold disabled:opacity-40"
              >
                Clean Dead World Tails ({cleanupPreview.removeZoneIds.length})
              </button>

              {strictCleanupPreview.removeZoneIds.length > cleanupPreview.removeZoneIds.length && (
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={async () => {
                    setBusyId('clean-strict');
                    try {
                      const count = await onCleanDeadWorldBridges(true);
                      setNotice(`Cleaned ${count} World bridge map(s) including outer hub tails.`);
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-red-600/30 border border-slate-600 hover:border-red-400 text-slate-200 text-[11px] font-semibold disabled:opacity-40"
                >
                  Strict Clean incl. Hubs ({strictCleanupPreview.removeZoneIds.length})
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
