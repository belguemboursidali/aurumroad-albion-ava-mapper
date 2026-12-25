import React, { useMemo, useState } from 'react';
import {
  analyzeRoomScouts,
  predictTeamPathRisks,
  type ScoutOverwatchSummary,
  type TeamPathPrediction,
} from '../utils/masterOverwatch';
import type { ZoneGroup } from '../utils/avaGroups';
import type {
  ExpeditionMember,
  ExpeditionMeta,
  HuntLog,
  MappedZone,
  MasterRoomSummary,
  PortalConnection,
  RoomViewRole,
} from '../types/ava';

interface MasterOverwatchModalProps {
  isOpen: boolean;
  currentUserUid: string | null;
  cloudMeta: ExpeditionMeta | null;
  members: ExpeditionMember[];
  zones: MappedZone[];
  portals: PortalConnection[];
  logs: HuntLog[];
  originGroups: ZoneGroup[];
  ownerNameByUid: Map<string, string>;
  nowMs: number;
  effectiveViewRole: RoomViewRole;
  allSystemRooms: MasterRoomSummary[];
  roomStatsById: Map<string, { memberCount: number; onlineCount: number; zoneCount: number }>;
  onRefreshSystemStats: () => Promise<void>;
  onSelectRoom: (expeditionId: string, viewAs: RoomViewRole) => void;
  onChangeRoomViewRole: (role: RoomViewRole) => void;
  onSetScoutRevealLimit: (scoutUid: string, limit: number) => Promise<void>;
  onSetAllScoutsRevealLimit: (limit: number) => Promise<void>;
  onFocusZone: (zoneId: string) => void;
  onClose: () => void;
}

export const MasterOverwatchModal: React.FC<MasterOverwatchModalProps> = ({
  isOpen,
  currentUserUid,
  cloudMeta,
  members,
  zones,
  portals,
  logs,
  originGroups,
  ownerNameByUid,
  nowMs,
  effectiveViewRole,
  allSystemRooms,
  roomStatsById,
  onRefreshSystemStats,
  onSelectRoom,
  onChangeRoomViewRole,
  onSetScoutRevealLimit,
  onSetAllScoutsRevealLimit,
  onFocusZone,
  onClose,
}) => {
  const [tab, setTab] = useState<'scouts' | 'predictor' | 'rooms'>('scouts');
  const [pathQuery, setPathQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const scoutSummaries: ScoutOverwatchSummary[] = useMemo(
    () =>
      isOpen
        ? analyzeRoomScouts(members, zones, portals, logs, originGroups, nowMs, currentUserUid)
        : [],
    [isOpen, members, zones, portals, logs, originGroups, nowMs, currentUserUid]
  );

  const predictions: TeamPathPrediction[] = useMemo(
    () =>
      isOpen ? predictTeamPathRisks(zones, portals, ownerNameByUid, pathQuery) : [],
    [isOpen, zones, portals, ownerNameByUid, pathQuery]
  );

  if (!isOpen) return null;

  const liveCount = scoutSummaries.filter((s) => s.status === 'live').length;
  const criticalCount = predictions.filter((p) => p.level === 'critical').length;

  return (
    <div
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 pointer-events-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-[#0b1017] border border-amber-500/45 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-900/95 border-b border-slate-800 shrink-0">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <span className="text-amber-300">👁️</span>
              <span>Stealth Master Overwatch</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
                Stealth Active · Invisible to Scouts
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Room: <b className="text-slate-200">{cloudMeta?.name ?? 'Current Room'}</b> (
              <span className="font-mono text-amber-300">{cloudMeta?.id ?? '—'}</span>) ·{' '}
              {scoutSummaries.length} Scout{scoutSummaries.length === 1 ? '' : 's'} ({liveCount}{' '}
              live) · {originGroups.length} Jump Group{originGroups.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex items-center rounded-xl bg-slate-950 border border-slate-700 p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => onChangeRoomViewRole('master')}
                className={`px-2.5 py-1 rounded-lg transition-colors ${
                  effectiveViewRole === 'master'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                👑 Master
              </button>
              <button
                type="button"
                onClick={() => onChangeRoomViewRole('normal')}
                className={`px-2.5 py-1 rounded-lg transition-colors ${
                  effectiveViewRole === 'normal'
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                🧭 Normal
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="zone-button px-3 py-1 text-xs font-semibold"
            >
              Close ✕
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('scouts')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
              tab === 'scouts'
                ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            🧭 Room Scouts &amp; Reveal (+0..+10) · {scoutSummaries.length}
          </button>
          <button
            type="button"
            onClick={() => setTab('predictor')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 ${
              tab === 'predictor'
                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <span>🎯 Team Path Predictor</span>
            {predictions.length > 0 && (
              <span
                className={`px-1.5 py-0 rounded-full text-[10px] font-mono ${
                  criticalCount > 0
                    ? 'bg-red-500 text-white'
                    : 'bg-cyan-400 text-slate-950'
                }`}
              >
                {predictions.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('rooms');
              void onRefreshSystemStats();
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
              tab === 'rooms'
                ? 'bg-indigo-500/25 border-indigo-400 text-indigo-100'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            🌐 Big System Rooms ({allSystemRooms.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {notice && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-950/75 border border-amber-400/60 text-xs font-semibold text-amber-100 flex items-center justify-between">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-amber-300 hover:text-white"
              >
                ✕
              </button>
            </div>
          )}

          {/* TAB 1: Scouts & +0..+10 Controlled Reveal */}
          {tab === 'scouts' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-200">
                    Controlled Small-Merge Visibility (+0 to +10 Maps)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Normal Scouts only see their own mapping. Set +1..+10 to secretly push the nearest connecting maps to a Scout for small merges without showing them the full room.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <span className="text-[11px] text-slate-400 font-semibold mr-1">Set All:</span>
                  {[0, 2, 4, 6, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      disabled={busyKey !== null}
                      onClick={async () => {
                        setBusyKey(`all-${val}`);
                        try {
                          await onSetAllScoutsRevealLimit(val);
                          setNotice(
                            val === 0
                              ? 'Reset all Scouts to +0 (strictly own side only).'
                              : `Granted up to +${val} closest merge maps to Scouts in room.`
                          );
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-amber-500/25 border border-slate-600 hover:border-amber-400 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      +{val}
                    </button>
                  ))}
                </div>
              </div>

              {scoutSummaries.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
                  No Scouts in this room yet. Share code{' '}
                  <span className="font-mono text-amber-300">{cloudMeta?.id}</span> with players.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {scoutSummaries.map((s) => {
                    const isSelf = s.uid === currentUserUid;
                    return (
                      <div
                        key={s.uid}
                        className="rounded-xl border border-slate-700/85 bg-slate-900/80 p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-[220px] flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                s.status === 'live'
                                  ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                                  : s.status === 'active'
                                  ? 'bg-amber-400'
                                  : 'bg-slate-500'
                              }`}
                            />
                            <span className="text-white">{s.displayName}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[10px]">
                                You
                              </span>
                            )}
                            <span className="px-2 py-0.2 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 font-mono text-[10px]">
                              📍 {s.activeZoneName || 'Idle'}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400">
                              {s.mappedZoneCount}m · {s.portalCount} links
                            </span>
                            {s.goldCount > 0 && (
                              <span className="text-[11px] font-mono text-amber-300 font-bold">
                                👑 {s.goldCount}G
                              </span>
                            )}
                            {s.pvpCount > 0 && (
                              <span className="text-[11px] font-mono text-fuchsia-300 font-bold">
                                ⚔️ {s.pvpCount}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            Groups: {s.groupLabels.length > 0 ? s.groupLabels.join(', ') : 'None yet'} ·{' '}
                            <span className="text-slate-300">{s.latestActionLabel}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2">
                          <div className="text-right mr-1">
                            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                              Extra Maps Reveal
                            </div>
                            <div className="text-[11px] font-mono text-cyan-300">
                              Showing +{s.revealedForeignCount} / +{s.revealLimit}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busyKey !== null || s.revealLimit <= 0}
                            onClick={async () => {
                              const next = Math.max(0, s.revealLimit - 1);
                              setBusyKey(s.uid);
                              try {
                                await onSetScoutRevealLimit(s.uid, next);
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-bold disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="w-8 text-center font-mono text-sm font-extrabold text-amber-300">
                            +{s.revealLimit}
                          </span>
                          <button
                            type="button"
                            disabled={busyKey !== null || s.revealLimit >= 10}
                            onClick={async () => {
                              const next = Math.min(10, s.revealLimit + 1);
                              setBusyKey(s.uid);
                              try {
                                await onSetScoutRevealLimit(s.uid, next);
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-amber-500/30 border border-slate-600 hover:border-amber-400 font-bold disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Team Path Predictor */}
          {tab === 'predictor' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-cyan-500/35 bg-slate-900/75 p-3.5 space-y-2">
                <label className="block text-xs font-bold text-cyan-200">
                  Predict Team Presence on Any Map or Path
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={pathQuery}
                    onChange={(e) => setPathQuery(e.target.value)}
                    placeholder="Type Ava Road or Blackzone name (e.g. Ouyos-Aoeurm or Arthur's Rest)..."
                    className="flex-1 min-w-[220px] bg-slate-950 border border-slate-700 focus:border-cyan-400 rounded-lg px-3 py-2 text-xs text-white outline-none"
                  />
                  {pathQuery && (
                    <button
                      type="button"
                      onClick={() => setPathQuery('')}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  Automatically compares all Scouts&apos; live mapped paths (0–6 World &amp; Road hops) to warn when two groups share or converge on the same corridor.
                </p>
              </div>

              {predictions.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
                  No converging team paths detected within 6 jumps right now. Paths are isolated &amp; clear.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {predictions.map((pred) => (
                    <div
                      key={pred.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 ${
                        pred.level === 'critical'
                          ? 'bg-red-950/35 border-red-500/70'
                          : pred.level === 'high'
                          ? 'bg-amber-950/30 border-amber-400/60'
                          : 'bg-slate-900/75 border-teal-500/45'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-extrabold ${
                              pred.level === 'critical'
                                ? 'bg-red-500 text-white'
                                : pred.level === 'high'
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-teal-500/25 text-teal-200 border border-teal-400/60'
                            }`}
                          >
                            {pred.verdictLabel}
                          </span>
                          <span className="text-white">
                            🧭 {pred.scoutAName} ({pred.fromZone.name})
                          </span>
                          <span className="text-slate-400">↔</span>
                          <span className="text-cyan-200">
                            {pred.scoutBName === 'Queried Path'
                              ? 'Queried Target'
                              : `🧭 ${pred.scoutBName} (${pred.toZone.name})`}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onFocusZone(pred.fromZone.id);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold"
                          >
                            Focus Map
                          </button>
                          {pred.scoutBUid !== pred.scoutAUid && (
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={async () => {
                                setBusyKey(pred.id);
                                try {
                                  await Promise.all([
                                    onSetScoutRevealLimit(pred.scoutAUid, pred.recommendedRevealCount),
                                    onSetScoutRevealLimit(pred.scoutBUid, pred.recommendedRevealCount),
                                  ]);
                                  setNotice(
                                    `Granted +${pred.recommendedRevealCount} maps small-merge window to ${pred.scoutAName} & ${pred.scoutBName}.`
                                  );
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-[11px] font-extrabold disabled:opacity-50"
                            >
                              Grant Small Merge (+{pred.recommendedRevealCount})
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="text-[11px] font-mono text-slate-300 bg-slate-950/75 border border-slate-800 rounded-lg px-2.5 py-1.5 overflow-x-auto whitespace-nowrap">
                        Path: {pred.pathNames.join(' → ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Big System All Rooms */}
          {tab === 'rooms' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">
                  All Expedition Rooms across the system (click to inspect live in Master View or preview Normal View):
                </span>
                <button
                  type="button"
                  onClick={() => void onRefreshSystemStats()}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-semibold"
                >
                  ↻ Refresh Counts
                </button>
              </div>

              {allSystemRooms.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
                  No cloud rooms found yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {allSystemRooms.map((room) => {
                    const stats = roomStatsById.get(room.id);
                    const isCurrent = room.id === cloudMeta?.id;
                    return (
                      <div
                        key={room.id}
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                          isCurrent
                            ? 'bg-amber-950/25 border-amber-400/75'
                            : 'bg-slate-900/75 border-slate-700/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                              <span>{room.name}</span>
                              {isCurrent && (
                                <span className="px-1.5 py-0 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold">
                                  ACTIVE
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-amber-300">
                              {room.id} · {room.serverRegion}
                            </div>
                          </div>
                          {stats && (
                            <div className="text-right font-mono text-[11px] shrink-0">
                              <div className="text-emerald-300 font-bold">
                                👥 {stats.onlineCount}/{stats.memberCount} online
                              </div>
                              <div className="text-slate-400">{stats.zoneCount} maps</div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectRoom(room.id, 'master');
                              onClose();
                            }}
                            className="flex-1 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-100 text-[11px] font-bold"
                          >
                            👑 Open Master View
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectRoom(room.id, 'normal');
                              onClose();
                            }}
                            className="flex-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-bold"
                          >
                            🧭 Preview Normal
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
