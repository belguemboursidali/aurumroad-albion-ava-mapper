import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Flame,
  Link2,
  MapPin,
  Moon,
  Plus,
  RotateCcw,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  buildZoneChestSlots,
  CHEST_RESPAWN_SPECS,
  evaluateChestTimer,
  formatCountdown,
  formatLocalClockHHMM,
  formatUtcClockHHMM,
  getAmericasServerSchedule,
  isWorldPortal,
  lookupAlbionMap,
  type EvaluatedChestTimer,
} from '../utils/avaDecoder';
import { ChestIcon } from './AvaIcons';
import type {
  ChestTimerKind,
  HuntLog,
  MappedZone,
  PortalConnection,
  PortalSize,
  ServerScheduleOverride,
  StandaloneChestTimer,
} from '../types/ava';

interface TimersViewProps {
  zones: MappedZone[];
  portals: PortalConnection[];
  logs: HuntLog[];
  nowMs: number;
  scheduleOverride: ServerScheduleOverride;
  onChangeScheduleOverride: (mode: ServerScheduleOverride) => void;
  showLocalTime: boolean;
  onToggleShowLocalTime: () => void;
  soundEnabled: boolean;
  onToggleSoundEnabled: () => void;
  standaloneChestTimers: StandaloneChestTimer[];
  onQuickAddChestCleared: (payload: {
    zoneName: string;
    kind: ChestTimerKind;
    notes?: string;
  }) => Promise<void>;
  onRestartZoneChestSlot: (
    zoneId: string,
    slotId: string,
    kind: ChestTimerKind,
    label: string,
    notes?: string
  ) => Promise<void>;
  onClearZoneChestSlot: (zoneId: string, slotId: string) => Promise<void>;
  onRestartStandaloneChest: (id: string) => void;
  onDeleteStandaloneChest: (id: string) => void;
  onUpdatePortal: (
    portalId: string,
    updates: Partial<
      Pick<
        PortalConnection,
        'size' | 'charges' | 'maxCharges' | 'expiresAtMs' | 'fromHandleId' | 'toHandleId'
      >
    >
  ) => Promise<void>;
  onDeletePortal: (portalId: string) => Promise<void>;
  onJumpToZone: (zoneId: string) => void;
}

interface UnifiedActiveChestRow {
  rowKey: string;
  source: 'zone' | 'standalone';
  zoneId?: string;
  slotId: string;
  zoneName: string;
  zoneTier?: string;
  slotLabel: string;
  notes?: string;
  evaluated: EvaluatedChestTimer;
}

interface PortalRowProps {
  portal: PortalConnection;
  fromName: string;
  toName: string;
  nowMs: number;
  onUpdatePortal: TimersViewProps['onUpdatePortal'];
  onDeletePortal: TimersViewProps['onDeletePortal'];
}

const PortalRow: React.FC<PortalRowProps> = ({
  portal,
  fromName,
  toName,
  nowMs,
  onUpdatePortal,
  onDeletePortal,
}) => {
  const isWorld = isWorldPortal(portal);
  const remaining = portal.expiresAtMs - nowMs;
  const expired = !isWorld && remaining <= 0;
  const totalRemMins = Math.max(0, Math.round(remaining / 60000));

  const [hoursDraft, setHoursDraft] = useState(String(Math.floor(totalRemMins / 60)));
  const [minsDraft, setMinsDraft] = useState(String(totalRemMins % 60).padStart(2, '0'));
  const draftDirtyRef = useRef(false);
  const lastSyncedExpiresRef = useRef(portal.expiresAtMs);

  useEffect(() => {
    if (draftDirtyRef.current && lastSyncedExpiresRef.current === portal.expiresAtMs) {
      return;
    }
    if (draftDirtyRef.current) {
      return;
    }
    lastSyncedExpiresRef.current = portal.expiresAtMs;
    const remMs = Math.max(0, portal.expiresAtMs - Date.now());
    const mins = remMs > 0 ? Math.max(1, Math.round(remMs / 60000)) : 0;
    setHoursDraft(String(Math.floor(mins / 60)));
    setMinsDraft(String(mins % 60).padStart(2, '0'));
  }, [portal.expiresAtMs]);

  const applyTimer = () => {
    const h = Math.max(0, Math.min(24, parseInt(hoursDraft || '0', 10) || 0));
    const m = Math.max(0, Math.min(1440, parseInt(minsDraft || '0', 10) || 0));
    const totalMins = Math.min(24 * 60, h * 60 + m);
    if (totalMins <= 0) return;
    const nextExpiresAtMs = Date.now() + totalMins * 60000;
    draftDirtyRef.current = false;
    lastSyncedExpiresRef.current = nextExpiresAtMs;
    setHoursDraft(String(Math.floor(totalMins / 60)));
    setMinsDraft(String(totalMins % 60).padStart(2, '0'));
    void onUpdatePortal(portal.id, {
      expiresAtMs: nextExpiresAtMs,
    });
  };

  return (
    <tr className="hover:bg-white/[0.025] transition-colors">
      <td className="py-3 px-4 font-medium text-slate-200 whitespace-nowrap">
        <span>{fromName}</span>
        <span className="mx-2 text-slate-500" aria-hidden="true">
          {portal.isBidirectional ? '↔' : '→'}
        </span>
        <span>{toName}</span>
      </td>
      <td className="py-3 px-3 whitespace-nowrap">
        {isWorld ? (
          <span className="px-2 py-1 text-[11px] font-mono font-bold rounded border bg-teal-500/15 border-teal-400/50 text-teal-200">
            ∞ World
          </span>
        ) : (
          <div className="inline-flex items-center gap-1">
            {([7, 20] as PortalSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() =>
                  void onUpdatePortal(portal.id, {
                    size: sz,
                    maxCharges: sz,
                    charges: sz,
                  })
                }
                className={`px-2 py-1 text-[11px] font-mono font-bold rounded border transition-colors ${
                  portal.size === sz
                    ? sz === 20
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#0b1017] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        )}
      </td>
      <td className="py-3 px-3 font-mono text-sm tabular-nums whitespace-nowrap">
        {isWorld ? (
          <span className="text-teal-300 font-semibold">∞ No Expiry</span>
        ) : (
          <span
            className={
              expired
                ? 'text-slate-500'
                : remaining < 3600000
                ? 'text-red-400 font-semibold'
                : remaining < 14400000
                ? 'text-amber-300'
                : 'text-emerald-400'
            }
          >
            {expired ? 'EXPIRED' : formatCountdown(remaining)}
          </span>
        )}
      </td>
      <td className="py-3 px-4 text-right whitespace-nowrap">
        {isWorld ? (
          <div className="inline-flex items-center gap-2">
            <span className="text-[11px] text-teal-300/75">World Map Border</span>
            <button
              type="button"
              onClick={() => void onDeletePortal(portal.id)}
              aria-label="Delete link"
              className="p-1.5 text-slate-500 hover:text-red-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5">
            <div className="flex items-center bg-[#0b1017] border border-white/10 rounded px-1.5 py-0.5">
              <input
                type="text"
                inputMode="numeric"
                value={hoursDraft}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  draftDirtyRef.current = true;
                  setHoursDraft(e.target.value.replace(/\D/g, '').slice(0, 2));
                }}
                onKeyDown={(e) => e.key === 'Enter' && applyTimer()}
                aria-label="Hours"
                className="w-8 bg-transparent text-center font-mono text-xs text-slate-100 focus:outline-none"
              />
              <span className="text-[10px] font-bold text-slate-400">h</span>
            </div>
            <div className="flex items-center bg-[#0b1017] border border-white/10 rounded px-1.5 py-0.5">
              <input
                type="text"
                inputMode="numeric"
                value={minsDraft}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  draftDirtyRef.current = true;
                  setMinsDraft(e.target.value.replace(/\D/g, '').slice(0, 3));
                }}
                onKeyDown={(e) => e.key === 'Enter' && applyTimer()}
                aria-label="Minutes"
                className="w-8 bg-transparent text-center font-mono text-xs text-slate-100 focus:outline-none"
              />
              <span className="text-[10px] font-bold text-slate-400">m</span>
            </div>
            <button
              type="button"
              onClick={applyTimer}
              className="px-2 py-1 text-[11px] font-semibold bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 rounded"
            >
              Set
            </button>
            <button
              type="button"
              onClick={() => void onDeletePortal(portal.id)}
              aria-label="Delete link"
              className="p-1.5 text-slate-500 hover:text-red-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </td>
    </tr>
  );
};

export const TimersView: React.FC<TimersViewProps> = ({
  zones,
  portals,
  logs,
  nowMs,
  scheduleOverride,
  onChangeScheduleOverride,
  showLocalTime,
  onToggleShowLocalTime,
  soundEnabled,
  onToggleSoundEnabled,
  standaloneChestTimers,
  onQuickAddChestCleared,
  onRestartZoneChestSlot,
  onClearZoneChestSlot,
  onRestartStandaloneChest,
  onDeleteStandaloneChest,
  onUpdatePortal,
  onDeletePortal,
  onJumpToZone,
}) => {
  const zoneById = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  // Quick Add Form State
  const [quickZoneName, setQuickZoneName] = useState('');
  const [quickKind, setQuickKind] = useState<ChestTimerKind>('gold_large');
  const [quickNotes, setQuickNotes] = useState('');
  const [submittingQuickAdd, setSubmittingQuickAdd] = useState(false);

  const serverSched = useMemo(
    () => getAmericasServerSchedule(nowMs, scheduleOverride),
    [nowMs, scheduleOverride]
  );

  // Build unified list of ALL tracked chest timers (from mapped zones + Quick Add standalone)
  const activeChestRows = useMemo<UnifiedActiveChestRow[]>(() => {
    const rows: UnifiedActiveChestRow[] = [];

    for (const z of zones) {
      const slots = buildZoneChestSlots(z, nowMs);
      for (const s of slots) {
        if (!s.evaluated || !s.entry) continue;
        rows.push({
          rowKey: `z-${z.id}-${s.id}`,
          source: 'zone',
          zoneId: z.id,
          slotId: s.id,
          zoneName: z.name,
          zoneTier: z.tier,
          slotLabel: s.label,
          notes: s.entry.notes,
          evaluated: s.evaluated,
        });
      }
    }

    for (const st of standaloneChestTimers) {
      const ev = evaluateChestTimer(st.kind, st.clearedAtMs, nowMs);
      rows.push({
        rowKey: `s-${st.id}`,
        source: 'standalone',
        slotId: st.id,
        zoneName: st.zoneName,
        slotLabel: CHEST_RESPAWN_SPECS[st.kind].shortLabel,
        notes: st.notes,
        evaluated: ev,
      });
    }

    // Sort: Window Open first, then soonest Window Open, then Overdue
    rows.sort((a, b) => {
      const rank = (s: EvaluatedChestTimer['stage']) =>
        s === 'window_open' ? 0 : s === 'despawning' ? 1 : s === 'waiting' ? 2 : 3;
      const ra = rank(a.evaluated.stage);
      const rb = rank(b.evaluated.stage);
      if (ra !== rb) return ra - rb;
      return a.evaluated.windowOpenAtMs - b.evaluated.windowOpenAtMs;
    });

    return rows;
  }, [zones, standaloneChestTimers, nowMs]);

  const sortedPortals = useMemo(() => {
    return [...portals].sort((a, b) => {
      const aw = isWorldPortal(a);
      const bw = isWorldPortal(b);
      if (aw !== bw) return aw ? 1 : -1;
      return a.expiresAtMs - b.expiresAtMs;
    });
  }, [portals]);

  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickZoneName.trim();
    if (!cleaned || submittingQuickAdd) return;
    setSubmittingQuickAdd(true);
    try {
      const matchedDb = lookupAlbionMap(cleaned);
      await onQuickAddChestCleared({
        zoneName: matchedDb ? matchedDb.mapName : cleaned,
        kind: quickKind,
        notes: quickNotes.trim() || undefined,
      });
      setQuickZoneName('');
      setQuickNotes('');
    } finally {
      setSubmittingQuickAdd(false);
    }
  };

  const renderClockAt = (targetMs: number) => {
    const utc = formatUtcClockHHMM(targetMs);
    if (!showLocalTime) return utc;
    return `${utc} (${formatLocalClockHHMM(targetMs)})`;
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Live UTC Clock & Server Status Banner */}
      <div className="border-b border-white/10 pb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100 tracking-tight">
            Albion Americas Roads Chest Respawn Tracker
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Manual-trigger UTC tracker using verified community probability stages &amp; respawn windows (no fake % odds).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2.5 ${
              serverSched.effectiveTier === 'peak'
                ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-100'
                : serverSched.effectiveTier === 'moderate'
                ? 'bg-sky-950/40 border-sky-500/50 text-sky-100'
                : 'bg-slate-900/90 border-slate-600 text-slate-200'
            }`}
          >
            {serverSched.effectiveTier === 'peak' ? (
              <Flame className="w-4 h-4 text-amber-300 shrink-0" />
            ) : serverSched.effectiveTier === 'moderate' ? (
              <Zap className="w-4 h-4 text-sky-300 shrink-0" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-300 shrink-0" />
            )}
            <div>
              <div className="font-bold leading-tight">{serverSched.tierLabel}</div>
              <div className="text-[10px] opacity-80 font-mono">
                {serverSched.utcClockFull}
                {showLocalTime ? ` · Local ${serverSched.localClockFull}` : ''}
              </div>
            </div>
            <div className="pl-2 border-l border-white/15 text-right font-mono">
              <div className="text-[9px] uppercase text-slate-400 font-sans">Next Tick</div>
              <div className="font-bold text-amber-300">
                {formatCountdown(serverSched.nextTickInMs).slice(3)}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleShowLocalTime}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
              showLocalTime
                ? 'bg-sky-500/20 border-sky-400 text-sky-100'
                : 'bg-[#131b26] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            {showLocalTime ? 'Local Time: ON' : 'UTC Only'}
          </button>

          <button
            type="button"
            onClick={onToggleSoundEnabled}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors ${
              soundEnabled
                ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                : 'bg-[#131b26] border-white/10 text-slate-400'
            }`}
          >
            {soundEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            <span>{soundEnabled ? 'Chime On' : 'Muted'}</span>
          </button>
        </div>
      </div>

      {/* Americas Dynamic Spawn Schedule + Manual Override */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Dynamic Spawn Rates (Americas UTC Schedule)
          </div>
          <div className="inline-flex items-center gap-1 bg-[#0d131b] p-1 rounded-lg border border-white/10">
            {(
              [
                { id: 'auto', label: 'Auto UTC' },
                { id: 'peak', label: 'Force Peak (7.5m)' },
                { id: 'moderate', label: 'Force Mod (15m)' },
                { id: 'offpeak', label: 'Force Off (22.5m)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeScheduleOverride(opt.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                  scheduleOverride === opt.id
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div
            className={`p-3.5 rounded-xl border ${
              serverSched.effectiveTier === 'peak'
                ? 'bg-emerald-950/30 border-emerald-500/60'
                : 'bg-[#131b26] border-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-emerald-300">PEAK (22:00–05:00 UTC)</span>
              {serverSched.effectiveTier === 'peak' && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-mono text-[10px]">
                  ACTIVE
                </span>
              )}
            </div>
            <div className="mt-1 text-sm font-mono font-bold text-white">
              7.5m Server Checks
            </div>
          </div>

          <div
            className={`p-3.5 rounded-xl border ${
              serverSched.effectiveTier === 'moderate'
                ? 'bg-sky-950/30 border-sky-500/60'
                : 'bg-[#131b26] border-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-sky-300">MODERATE (16–22 &amp; 05–08 UTC)</span>
              {serverSched.effectiveTier === 'moderate' && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 font-mono text-[10px]">
                  ACTIVE
                </span>
              )}
            </div>
            <div className="mt-1 text-sm font-mono font-bold text-white">
              15m Server Checks
            </div>
          </div>

          <div
            className={`p-3.5 rounded-xl border ${
              serverSched.isMaintenanceWindow
                ? 'bg-red-950/35 border-red-500/60'
                : serverSched.effectiveTier === 'offpeak'
                ? 'bg-indigo-950/30 border-indigo-400/60'
                : 'bg-[#131b26] border-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-indigo-300">OFF-PEAK (08:00–16:00 UTC)</span>
              {serverSched.effectiveTier === 'offpeak' && (
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 font-mono text-[10px]">
                  ACTIVE
                </span>
              )}
            </div>
            <div className="mt-1 text-sm font-mono font-bold text-white">
              22.5m Checks{' '}
              <span className="text-xs font-normal text-red-300">(Maint 10:00 UTC)</span>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Add Form */}
      <section className="bg-[#131b26] border border-amber-500/30 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-amber-200 flex items-center gap-2">
            <Plus className="w-4 h-4 text-amber-400" />
            Quick Add Cleared Chest
          </h2>
          <span className="text-[11px] text-slate-400">
            Matches mapped zones automatically or tracks standalone in your browser
          </span>
        </div>

        <form
          onSubmit={(e) => void handleQuickAddSubmit(e)}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-4 space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              Zone Name (full or 3+3 shorthand)
            </label>
            <input
              type="text"
              value={quickZoneName}
              onChange={(e) => setQuickZoneName(e.target.value)}
              placeholder="e.g. Ouyos-Umyos or feb opa"
              list="timers-mapped-zones"
              className="w-full bg-[#0b1017] border border-white/15 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none"
            />
            <datalist id="timers-mapped-zones">
              {zones.map((z) => (
                <option key={z.id} value={z.name} />
              ))}
            </datalist>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              Chest Type (Verified Window)
            </label>
            <select
              value={quickKind}
              onChange={(e) => setQuickKind(e.target.value as ChestTimerKind)}
              className="w-full bg-[#0b1017] border border-white/15 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
            >
              <option value="green">Green — 15–40m (Solo 1–3)</option>
              <option value="blue">Blue — 45–75m (Group 4+)</option>
              <option value="gold_small">Gold Small — 1h45m–2h15m (7+)</option>
              <option value="gold_large">Gold Large — 2h00m–4h00m (7+)</option>
            </select>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">
              Notes (optional)
            </label>
            <input
              type="text"
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value)}
              placeholder="e.g. portal 3h left"
              maxLength={72}
              className="w-full bg-[#0b1017] border border-white/15 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={!quickZoneName.trim() || submittingQuickAdd}
              className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold shadow transition-colors"
            >
              Chest Cleared Now
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-400 border-t border-white/8">
          <span>
            <b className="text-slate-200">Despawn:</b> 15m
          </span>
          <span>·</span>
          <span>
            <b className="text-sky-300">Fast Roll:</b> +3m (2–4m check)
          </span>
          <span>·</span>
          <span className="text-amber-200/90">
            <b>Gold Large:</b> Earlier respawn = weak previous loot roll; closer to 4h = high-rarity previous loot roll.
          </span>
        </div>
      </section>

      {/* Active Chest Timers Dashboard */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/8 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400" />
            Active Chest Timers Dashboard
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {activeChestRows.length} Active {activeChestRows.length === 1 ? 'Chest' : 'Chests'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/8 bg-[#0d131b] text-[11px] text-slate-400">
                <th className="py-3 px-4 font-medium">Zone / Chest</th>
                <th className="py-3 px-3 font-medium">Status Stage</th>
                <th className="py-3 px-3 font-medium">Fast Roll (+3m)</th>
                <th className="py-3 px-3 font-medium">Window Open</th>
                <th className="py-3 px-3 font-medium">Max Window Close</th>
                <th className="py-3 px-3 font-medium">Next Server Tick</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-xs">
              {activeChestRows.map((row) => {
                const ev = row.evaluated;
                const stageBadge =
                  ev.stage === 'window_open'
                    ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200 animate-pulse'
                    : ev.stage === 'overdue'
                    ? 'bg-orange-500/20 border-orange-400/70 text-orange-200'
                    : ev.stage === 'despawning'
                    ? 'bg-sky-500/15 border-sky-400/60 text-sky-200'
                    : 'bg-amber-500/15 border-amber-400/60 text-amber-200';

                return (
                  <tr
                    key={row.rowKey}
                    className={`hover:bg-white/[0.025] transition-colors ${
                      ev.stage === 'window_open' ? 'bg-emerald-500/[0.04]' : ''
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <ChestIcon
                          tier={
                            ev.kind === 'green'
                              ? 'green'
                              : ev.kind === 'blue'
                              ? 'blue'
                              : 'yellow'
                          }
                          className="w-4 h-4 shrink-0"
                        />
                        <div>
                          <div className="font-mono font-semibold text-slate-100 flex items-center gap-1.5">
                            <span>{row.zoneName}</span>
                            {row.zoneTier && (
                              <span className="text-[10px] px-1 rounded bg-slate-800 text-slate-300">
                                {row.zoneTier}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-amber-200/90">
                              {row.slotLabel}
                            </span>
                            <span>({ev.spec.windowLabel})</span>
                            {row.notes && (
                              <span className="text-slate-300 italic">· {row.notes}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-bold ${stageBadge}`}
                      >
                        {ev.stageLabel}
                      </span>
                      {ev.despawnRemainingMs > 0 && (
                        <div className="text-[10px] font-mono text-sky-300 mt-0.5">
                          Despawns in {formatCountdown(ev.despawnRemainingMs).slice(3)}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 font-mono whitespace-nowrap">
                      {ev.isFastRollNow ? (
                        <span className="px-2 py-0.5 rounded bg-sky-500/25 border border-sky-400 text-sky-200 font-bold text-[11px] animate-pulse">
                          CHECK +3m NOW
                        </span>
                      ) : ev.isFastRollDone ? (
                        <span className="text-slate-500">Checked (2–4m)</span>
                      ) : (
                        <span className="text-sky-300 font-semibold">
                          {formatCountdown(ev.fastRollRemainingMs).slice(3)}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      {ev.openRemainingMs > 0 ? (
                        <div>
                          <div className="text-amber-300 font-semibold">
                            {formatCountdown(ev.openRemainingMs)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            @{renderClockAt(ev.windowOpenAtMs)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-emerald-300 font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          OPEN NOW
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      {ev.closeRemainingMs > 0 ? (
                        <div>
                          <div className="text-slate-200">
                            {formatCountdown(ev.closeRemainingMs)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            @{renderClockAt(ev.windowCloseAtMs)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-orange-300 font-semibold">Max Reached</span>
                      )}
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      <span className="text-slate-200">
                        {formatCountdown(serverSched.nextTickInMs).slice(3)}
                      </span>
                      <div className="text-[10px] text-slate-500">
                        every {serverSched.checkIntervalMins}m
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {row.zoneId && (
                          <button
                            type="button"
                            onClick={() => onJumpToZone(row.zoneId!)}
                            className="px-2 py-1 text-[11px] text-slate-300 hover:text-white border border-white/10 rounded inline-flex items-center gap-1"
                          >
                            <MapPin className="w-3 h-3" />
                            Map
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (row.source === 'zone' && row.zoneId) {
                              void onRestartZoneChestSlot(
                                row.zoneId,
                                row.slotId,
                                ev.kind,
                                row.slotLabel,
                                row.notes
                              );
                            } else {
                              onRestartStandaloneChest(row.slotId);
                            }
                          }}
                          title="Reset to Cleared Now"
                          className="p-1.5 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (row.source === 'zone' && row.zoneId) {
                              void onClearZoneChestSlot(row.zoneId, row.slotId);
                            } else {
                              onDeleteStandaloneChest(row.slotId);
                            }
                          }}
                          title="Mark Ready / Remove Timer"
                          className="px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold"
                        >
                          Ready
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {activeChestRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No active chest timers yet. Use the Quick Add Form above or click ✓ Clear on any mapped road node.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Link Timer Watchlist */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-sky-400" />
            Link Decay Watchlist (Ava / Blackzone / Royal)
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {sortedPortals.filter((p) => isWorldPortal(p) || p.expiresAtMs > nowMs).length} Active Links
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/8 bg-[#0d131b] text-xs text-slate-400">
                <th className="py-3 px-4 font-medium">Connection</th>
                <th className="py-3 px-3 font-medium">Gate Slots</th>
                <th className="py-3 px-3 font-medium">Link Timer</th>
                <th className="py-3 px-4 font-medium text-right">Update (H / M)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-xs">
              {sortedPortals.map((p) => {
                const fromZ = zoneById.get(p.fromZoneId);
                const toZ = zoneById.get(p.toZoneId);

                return (
                  <PortalRow
                    key={p.id}
                    portal={p}
                    fromName={fromZ?.name ?? p.fromZoneId}
                    toName={toZ?.name ?? p.toZoneId}
                    nowMs={nowMs}
                    onUpdatePortal={onUpdatePortal}
                    onDeletePortal={onDeletePortal}
                  />
                );
              })}
              {sortedPortals.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">
                    No links logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Activity Log */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/8">
          <h3 className="text-sm font-semibold text-slate-100">
            Recent Chest &amp; Link Log
          </h3>
        </div>
        <div className="divide-y divide-white/6">
          {logs.slice(0, 12).map((log) => (
            <div
              key={log.id}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono font-semibold text-amber-300">
                  {log.zoneName}
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-300">{log.note}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-500 font-mono whitespace-nowrap">
                <span>{log.scoutName}</span>
                <span aria-hidden="true">·</span>
                <span>{renderClockAt(log.createdAtMs)}</span>
              </div>
            </div>
          ))}
          {logs.length === 0 && (
            <div className="py-6 text-center text-xs text-slate-500">
              No events logged yet.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
