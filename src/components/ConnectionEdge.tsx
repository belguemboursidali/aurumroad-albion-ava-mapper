import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  getCubicEdgePath,
  getDiamondBoundaryPoint,
  getPortalTimingVisual,
  NON_ROADS_NODE_SIZE,
  ROADS_NODE_SIZE,
} from '../data/mapShapes';
import {
  formatShortDuration,
  isWorldPortal,
  lookupAlbionMap,
} from '../utils/avaDecoder';
import { isVirtualBridgePortalId } from '../utils/worldMapGraph';
import type { MappedZone, PortalConnection, PortalSize } from '../types/ava';

interface ConnectionEdgeLayerProps {
  zones: MappedZone[];
  allZones?: MappedZone[];
  portals: PortalConnection[];
  plottedPortalIds: Set<string>;
  rotationPortalIds?: Set<string>;
  nowMs: number;
  selectedPortalId: string | null;
  onSelectPortal: (portalId: string | null) => void;
  onUpdatePortal: (
    portalId: string,
    updates: Partial<
      Pick<
        PortalConnection,
        'size' | 'charges' | 'maxCharges' | 'expiresAtMs' | 'fromHandleId' | 'toHandleId'
      >
    >
  ) => Promise<void>;
  onMovePortal: (
    portalId: string,
    nextFromZoneId: string,
    nextToZoneId: string
  ) => Promise<void>;
  onStartPickPortalEndpoint: (portalId: string, end: 'from' | 'to') => void;
  onDeletePortal: (portalId: string, recursive?: boolean) => Promise<void>;
  onSaveVirtualMerges?: () => Promise<void>;
}

function getZoneDiamondSize(zone: MappedZone): number {
  const dbEntry = lookupAlbionMap(zone.name);
  const effectiveMapType = dbEntry?.isRoadsHideout
    ? 'roadsHideout'
    : dbEntry?.mapType ??
      (zone.zoneKind === 'rest'
        ? 'roadsHideout'
        : zone.zoneKind === 'portal_city'
        ? 'other'
        : 'roads');
  const isRoads =
    effectiveMapType === 'roads' ||
    effectiveMapType === 'roadsHideout' ||
    zone.zoneKind === 'gold_chest' ||
    zone.zoneKind === 'blue_chest' ||
    zone.zoneKind === 'green_chest' ||
    zone.zoneKind === 'resource' ||
    zone.zoneKind === 'rest';
  return isRoads ? ROADS_NODE_SIZE : NON_ROADS_NODE_SIZE;
}

function computePairOffsets(portals: PortalConnection[]): Map<string, number> {
  const groups = new Map<string, PortalConnection[]>();
  for (const p of portals) {
    const key = [p.fromZoneId, p.toZoneId].sort().join('::');
    const arr = groups.get(key) ?? [];
    arr.push(p);
    groups.set(key, arr);
  }
  const offsets = new Map<string, number>();
  for (const list of groups.values()) {
    const count = list.length;
    list.forEach((p, idx) => {
      offsets.set(p.id, count > 1 ? (idx - (count - 1) / 2) * 38 : 0);
    });
  }
  return offsets;
}

export const ConnectionEdgeSvgLayer: React.FC<{
  zones: MappedZone[];
  portals: PortalConnection[];
  plottedPortalIds: Set<string>;
  rotationPortalIds?: Set<string>;
  nowMs: number;
  onTogglePopover: (portalId: string) => void;
}> = memo(({ zones, portals, plottedPortalIds, rotationPortalIds, nowMs, onTogglePopover }) => {
  const zoneById = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const pairOffsets = useMemo(() => computePairOffsets(portals), [portals]);

  return (
    <svg className="overflow-visible pointer-events-none absolute inset-0 w-full h-full">
      {portals.map((p) => {
        const fromZ = zoneById.get(p.fromZoneId);
        const toZ = zoneById.get(p.toZoneId);
        if (!fromZ || !toZ) return null;

        const src = getDiamondBoundaryPoint(
          fromZ.x,
          fromZ.y,
          toZ.x,
          toZ.y,
          getZoneDiamondSize(fromZ)
        );
        const tgt = getDiamondBoundaryPoint(
          toZ.x,
          toZ.y,
          fromZ.x,
          fromZ.y,
          getZoneDiamondSize(toZ)
        );
        const { path } = getCubicEdgePath({
          sourceX: src.x,
          sourceY: src.y,
          targetX: tgt.x,
          targetY: tgt.y,
          sourceFacing: 'center',
          targetFacing: 'center',
          perpOffset: pairOffsets.get(p.id) ?? 0,
        });

        const isPlotted = plottedPortalIds.has(p.id);
        const isRotation = Boolean(rotationPortalIds?.has(p.id));
        const isWorld = isWorldPortal(p);
        const isVirtual = isVirtualBridgePortalId(p.id);
        const remaining = p.expiresAtMs - nowMs;
        const vis = getPortalTimingVisual(remaining, p.charges <= 0);
        const strokeColor = isPlotted
          ? '#3b82f6'
          : isRotation
          ? '#f59e0b'
          : isVirtual
          ? '#22d3ee'
          : isWorld
          ? '#2dd4bf'
          : vis.stroke;
        const dashArray = isPlotted || isRotation
          ? undefined
          : isVirtual
          ? '6 4'
          : isWorld
          ? '9 5'
          : vis.strokeDasharray;
        const isExpired = isWorld ? false : remaining <= 0 || p.charges <= 0;

        return (
          <g key={p.id}>
            <path
              d={path}
              fill="none"
              stroke="transparent"
              strokeWidth={22}
              className="pointer-events-auto cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePopover(p.id);
              }}
            />
            <path
              d={path}
              fill="none"
              stroke={strokeColor}
              strokeWidth={
                isPlotted ? 3.5 : isRotation ? 3.1 : isWorld ? 2.6 : p.size === 20 ? 2.8 : 2.1
              }
              strokeDasharray={dashArray}
              opacity={isExpired ? 0.35 : 0.95}
              className={isPlotted ? 'route-edge-pulse' : undefined}
            />
            {!isExpired && (
              <path
                d={isPlotted || isRotation ? 'M -10 -7 L 0 0 L -10 7' : 'M -6 -5 L 0 0 L -6 5'}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isPlotted ? 3 : isRotation ? 2.6 : 2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <animateMotion
                  dur={
                    isPlotted
                      ? '1.8s'
                      : isRotation
                      ? '2.2s'
                      : isWorld
                      ? '5.2s'
                      : remaining < 30 * 60000
                      ? '2.4s'
                      : '4s'
                  }
                  repeatCount="indefinite"
                  path={path}
                  rotate="auto"
                />
              </path>
            )}
          </g>
        );
      })}
    </svg>
  );
});

ConnectionEdgeSvgLayer.displayName = 'ConnectionEdgeSvgLayer';

export const ConnectionEdgePillsLayer: React.FC<ConnectionEdgeLayerProps> = memo(
  ({
    zones,
    allZones,
    portals,
    plottedPortalIds,
    rotationPortalIds,
    nowMs,
    selectedPortalId,
    onSelectPortal,
    onUpdatePortal,
    onMovePortal,
    onStartPickPortalEndpoint,
    onDeletePortal,
    onSaveVirtualMerges,
  }) => {
    const zoneById = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
    const selectableZones = useMemo(
      () => [...(allZones ?? zones)].sort((a, b) => a.name.localeCompare(b.name)),
      [allZones, zones]
    );
    const pairOffsets = useMemo(() => computePairOffsets(portals), [portals]);
    const [hoursDraft, setHoursDraft] = useState('4');
    const [minsDraft, setMinsDraft] = useState('00');
    const [timerError, setTimerError] = useState<string | null>(null);
    const draftDirtyRef = useRef(false);
    const lastSyncedRef = useRef<{ portalId: string | null; expiresAtMs: number | null }>({
      portalId: null,
      expiresAtMs: null,
    });

    const selectedPortal = useMemo(
      () => (selectedPortalId ? portals.find((p) => p.id === selectedPortalId) ?? null : null),
      [portals, selectedPortalId]
    );
    const selectedExpiresAtMs = selectedPortal?.expiresAtMs ?? null;

    const selectedIsWorld = selectedPortal ? isWorldPortal(selectedPortal) : false;

    useEffect(() => {
      if (!selectedPortalId || selectedExpiresAtMs === null || selectedIsWorld) {
        draftDirtyRef.current = false;
        lastSyncedRef.current = { portalId: null, expiresAtMs: null };
        setTimerError(null);
        return;
      }

      const isSamePortal = lastSyncedRef.current.portalId === selectedPortalId;
      const isSameExpires = lastSyncedRef.current.expiresAtMs === selectedExpiresAtMs;
      if (isSamePortal && (draftDirtyRef.current || isSameExpires)) {
        return;
      }

      const remMs = Math.max(0, selectedExpiresAtMs - Date.now());
      const totalMins = remMs > 0 ? Math.max(1, Math.round(remMs / 60000)) : 0;
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      setHoursDraft(String(h));
      setMinsDraft(String(m).padStart(2, '0'));
      setTimerError(null);
      draftDirtyRef.current = false;
      lastSyncedRef.current = { portalId: selectedPortalId, expiresAtMs: selectedExpiresAtMs };
    }, [selectedPortalId, selectedExpiresAtMs, selectedIsWorld]);

    const applyTimeUpdate = (portal: PortalConnection) => {
      const h = Math.max(0, Math.min(24, parseInt(hoursDraft || '0', 10) || 0));
      const m = Math.max(0, Math.min(1440, parseInt(minsDraft || '0', 10) || 0));
      const totalMins = Math.min(24 * 60, h * 60 + m);
      if (totalMins <= 0) {
        setTimerError('Enter at least 1 minute');
        return;
      }
      const nextExpiresAtMs = Date.now() + totalMins * 60000;
      draftDirtyRef.current = false;
      lastSyncedRef.current = { portalId: portal.id, expiresAtMs: nextExpiresAtMs };
      setTimerError(null);
      void onUpdatePortal(portal.id, { expiresAtMs: nextExpiresAtMs });
      onSelectPortal(null);
    };

    return (
      <>
        {portals.map((p) => {
          const fromZ = zoneById.get(p.fromZoneId);
          const toZ = zoneById.get(p.toZoneId);
          if (!fromZ || !toZ) return null;

          const src = getDiamondBoundaryPoint(
            fromZ.x,
            fromZ.y,
            toZ.x,
            toZ.y,
            getZoneDiamondSize(fromZ)
          );
          const tgt = getDiamondBoundaryPoint(
            toZ.x,
            toZ.y,
            fromZ.x,
            fromZ.y,
            getZoneDiamondSize(toZ)
          );
          const { labelX, labelY } = getCubicEdgePath({
            sourceX: src.x,
            sourceY: src.y,
            targetX: tgt.x,
            targetY: tgt.y,
            sourceFacing: 'center',
            targetFacing: 'center',
            perpOffset: pairOffsets.get(p.id) ?? 0,
          });

          const isPlotted = plottedPortalIds.has(p.id);
          const isRotation = Boolean(rotationPortalIds?.has(p.id));
          const isWorld = isWorldPortal(p);
          const isVirtual = isVirtualBridgePortalId(p.id);
          const remaining = p.expiresAtMs - nowMs;
          const vis = getPortalTimingVisual(remaining, p.charges <= 0);
          const isExpired = isWorld ? false : remaining <= 0 || p.charges <= 0;
          const isOpen = selectedPortalId === p.id;

          return (
            <div
              key={p.id}
              style={{
                position: 'absolute',
                left: labelX,
                top: labelY,
                transform: 'translate(-50%, -50%)',
                zIndex: isOpen ? 60 : 30,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* Floating Midpoint Link Timer / World Gate Pill */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPortal(isOpen ? null : p.id);
                }}
                style={
                  isPlotted
                    ? {
                        backgroundColor: 'rgba(29, 78, 216, 0.9)',
                        border: '1px solid #3b82f6',
                      }
                    : isRotation
                    ? {
                        backgroundColor: 'rgba(120, 53, 15, 0.92)',
                        border: '1.5px solid #f59e0b',
                      }
                    : isVirtual
                    ? {
                        backgroundColor: 'rgba(8, 51, 68, 0.94)',
                        border: '1.5px dashed #22d3ee',
                      }
                    : isWorld
                    ? {
                        backgroundColor: 'rgba(13, 74, 72, 0.92)',
                        border: '1px solid #2dd4bf',
                      }
                    : isExpired
                    ? {
                        backgroundColor: 'rgba(55, 65, 81, 0.82)',
                        border: '1px solid #6b7280',
                        opacity: 0.65,
                      }
                    : {
                        backgroundColor: `${vis.color}e0`,
                        border: `1px solid ${vis.stroke}`,
                      }
                }
                className="px-3 py-1.5 inline-flex flex-col items-center justify-center gap-0.5 rounded-full text-white text-xs cursor-pointer backdrop-blur-md shadow-lg hover:brightness-110 transition-all whitespace-nowrap"
              >
                {isWorld ? (
                  <>
                    <span
                      className={`font-mono font-bold leading-none ${
                        isVirtual ? 'text-cyan-100' : 'text-teal-100'
                      }`}
                    >
                      ∞ World
                    </span>
                    <span
                      className={`text-[9px] leading-none mt-0.5 px-1.5 py-0.5 rounded-full font-semibold border ${
                        isVirtual
                          ? 'bg-cyan-500/20 border-cyan-300/60 text-cyan-200'
                          : 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                      }`}
                    >
                      {isVirtual ? 'Filter Preview' : 'No Expiry'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-mono font-semibold leading-none tabular-nums">
                      {p.charges <= 0 ? 'Closed' : formatShortDuration(remaining)}
                    </span>
                    <span
                      className={`text-[10px] leading-none mt-0.5 px-1.5 py-0.5 rounded-full font-bold border ${
                        p.size === 20 ? 'portal-20-active' : 'portal-7-active'
                      }`}
                    >
                      {p.size} slots
                    </span>
                  </>
                )}
              </div>

              {/* Clean Inline Edit Link Timer, Endpoints & Gate Counter Popover */}
              {isOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-[52px] left-1/2 -translate-x-1/2 w-72 bg-gray-900/95 border border-gray-600 rounded-xl shadow-2xl p-3 text-xs text-white space-y-3 z-50 backdrop-blur-xl"
                >
                  <button
                    type="button"
                    onClick={() => onSelectPortal(null)}
                    className="absolute top-2 right-2 text-gray-400 hover:text-white p-1"
                  >
                    ✕
                  </button>

                  {isVirtual ? (
                    <div className="pr-4 space-y-2.5">
                      <div className="text-[11px] font-bold text-cyan-200 flex items-center gap-1.5">
                        <span>🌍</span>
                        <span>Virtual World-Filter Bridge</span>
                      </div>
                      <div className="px-2.5 py-2 rounded-lg bg-cyan-950/75 border border-dashed border-cyan-400/60 space-y-1">
                        <div className="text-[11px] font-semibold text-white">
                          {fromZ.name} ↔ {toZ.name}
                        </div>
                        <div className="text-[10px] text-cyan-200/85 leading-snug">
                          Live merge preview from your World-Jump filter. Lower the jump filter or switch to <b>Off</b> to un-merge back to Origin Jump Groups.
                        </div>
                      </div>
                      {onSaveVirtualMerges && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectPortal(null);
                            void onSaveVirtualMerges();
                          }}
                          className="w-full py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-extrabold shadow transition-colors"
                        >
                          💾 Save Merge Permanently
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Move / Reconnect Link Endpoints (keeps timer & slots) */}
                      <div className="pr-5 space-y-1.5">
                        <div className="text-[10px] uppercase tracking-wider text-sky-300/90 font-bold">
                          Connected Maps (Move if wrong)
                        </div>
                        <div className="flex items-center gap-1">
                          <select
                            value={p.fromZoneId}
                            onChange={(e) =>
                              void onMovePortal(p.id, e.target.value, p.toZoneId)
                            }
                            aria-label="From Map"
                            className="flex-1 min-w-0 bg-gray-800 border border-gray-600 focus:border-sky-400 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-100 outline-none"
                          >
                            {selectableZones
                              .filter((z) => z.id !== p.toZoneId)
                              .map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.name} ({z.tier})
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPortal(null);
                              onStartPickPortalEndpoint(p.id, 'from');
                            }}
                            title={`Move "${fromZ.name}" end by clicking another map`}
                            className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-[11px] font-bold whitespace-nowrap"
                          >
                            🎯 Move
                          </button>
                        </div>

                        <div className="text-center text-[10px] text-gray-400 leading-none">
                          {p.isBidirectional ? '↕' : '↓'}
                        </div>

                        <div className="flex items-center gap-1">
                          <select
                            value={p.toZoneId}
                            onChange={(e) =>
                              void onMovePortal(p.id, p.fromZoneId, e.target.value)
                            }
                            aria-label="To Map"
                            className="flex-1 min-w-0 bg-gray-800 border border-gray-600 focus:border-sky-400 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-100 outline-none"
                          >
                            {selectableZones
                              .filter((z) => z.id !== p.fromZoneId)
                              .map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.name} ({z.tier})
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPortal(null);
                              onStartPickPortalEndpoint(p.id, 'to');
                            }}
                            title={`Move "${toZ.name}" end by clicking another map`}
                            className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-[11px] font-bold whitespace-nowrap"
                          >
                            🎯 Move
                          </button>
                        </div>
                      </div>

                      {isWorld ? (
                        <div className="space-y-2 pt-2 border-t border-gray-800">
                          <div className="px-2.5 py-2 rounded-lg bg-teal-950/70 border border-teal-500/45 text-center space-y-0.5">
                            <div className="text-[11px] font-bold text-teal-200">
                              ∞ Permanent World Gate
                            </div>
                            <div className="text-[10px] text-teal-300/80">
                              Open-world borders never expire &amp; carry unlimited players.
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdatePortal(p.id, {
                                fromHandleId: 'center',
                                toHandleId: 'center',
                                size: 7,
                                maxCharges: 7,
                                charges: 7,
                                expiresAtMs: Date.now() + 4 * 3600000,
                              })
                            }
                            className="w-full py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-[11px] font-semibold text-gray-200"
                          >
                            Convert to Timed Ava Portal (4h)
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* 2 Timer Boxes: Hours + Minutes */}
                          <div className="space-y-1.5 pt-1 border-t border-gray-800">
                            <div className="text-[10px] uppercase tracking-wider text-gray-400 font-bold text-center">
                              Link Timer
                            </div>
                            <div className="flex items-center gap-1.5">
                              <div className="flex-1 flex items-center bg-gray-800 border border-gray-600 focus-within:border-blue-400 rounded-lg px-2 py-1">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={hoursDraft}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    draftDirtyRef.current = true;
                                    setTimerError(null);
                                    setHoursDraft(e.target.value.replace(/\D/g, '').slice(0, 2));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') applyTimeUpdate(p);
                                  }}
                                  placeholder="0"
                                  className="w-full bg-transparent text-sm font-mono font-bold text-center text-white focus:outline-none"
                                />
                                <span className="text-[11px] font-bold text-gray-400 ml-0.5">h</span>
                              </div>
                              <span className="font-bold text-gray-500">:</span>
                              <div className="flex-1 flex items-center bg-gray-800 border border-gray-600 focus-within:border-blue-400 rounded-lg px-2 py-1">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={minsDraft}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    draftDirtyRef.current = true;
                                    setTimerError(null);
                                    setMinsDraft(e.target.value.replace(/\D/g, '').slice(0, 3));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') applyTimeUpdate(p);
                                  }}
                                  placeholder="00"
                                  className="w-full bg-transparent text-sm font-mono font-bold text-center text-white focus:outline-none"
                                />
                                <span className="text-[11px] font-bold text-gray-400 ml-0.5">m</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => applyTimeUpdate(p)}
                                className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg px-2.5 py-1.5 font-bold"
                              >
                                Set
                              </button>
                            </div>
                            {timerError && (
                              <div className="text-[10px] text-amber-300 text-center font-semibold">
                                {timerError}
                              </div>
                            )}
                          </div>

                          {/* Gate Counter: 7 or 20 Slots */}
                          <div>
                            <div className="text-[10px] uppercase tracking-wider text-gray-400 font-bold mb-1 text-center">
                              Gate Counter
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {([7, 20] as PortalSize[]).map((sz) => (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() =>
                                    void onUpdatePortal(p.id, {
                                      size: sz,
                                      maxCharges: sz,
                                      charges: sz,
                                    })
                                  }
                                  className={`py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                                    p.size === sz
                                      ? sz === 20
                                        ? 'portal-20-active'
                                        : 'portal-7-active'
                                      : 'portal-7-inactive'
                                  }`}
                                >
                                  {sz} Slots
                                </button>
                              ))}
                            </div>
                          </div>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onSelectPortal(null);
                          void onDeletePortal(p.id, false);
                        }}
                        className="w-full py-1.5 rounded-lg bg-red-700/90 hover:bg-red-600 text-white text-xs font-bold transition-colors"
                      >
                        Delete Link
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </>
    );
  }
);

ConnectionEdgePillsLayer.displayName = 'ConnectionEdgePillsLayer';
