import React from 'react';
import {
  Check,
  Compass,
  Home,
  Minus,
  Plus,
  RotateCcw,
  SkipForward,
  Timer,
  X,
} from 'lucide-react';
import { formatShortDuration } from '../utils/avaDecoder';
import type { GoldRotationPlan, GoldRotationStop } from '../utils/goldRotation';
import type { WorldJumpFilterLevel } from '../utils/worldMapGraph';
import { TagTierBadge } from './AvaIcons';

interface GoldRotationPanelProps {
  isOpen: boolean;
  plan: GoldRotationPlan;
  targetCount: number;
  includeWaiting: boolean;
  activeLegStep: number | null;
  skippedCount: number;
  nowMs: number;
  worldJumpFilter: WorldJumpFilterLevel;
  worldBridgeCount: number;
  isRoomClientMode?: boolean;
  onChangeTargetCount: (next: number) => void;
  onToggleIncludeWaiting: () => void;
  onFocusStopLeg: (stop: GoldRotationStop) => void;
  onFocusReturnHome: () => void;
  onShowFullLoop: () => void;
  onClearStopGold: (stop: GoldRotationStop) => Promise<void>;
  onSkipStop: (zoneId: string) => void;
  onResetSkipped: () => void;
  onSetStartAsHome?: (zoneId: string) => void;
  onExpandWorldAll?: () => void;
  onClose: () => void;
}

export const GoldRotationPanel: React.FC<GoldRotationPanelProps> = ({
  isOpen,
  plan,
  targetCount,
  includeWaiting,
  activeLegStep,
  skippedCount,
  nowMs,
  worldJumpFilter,
  worldBridgeCount,
  isRoomClientMode = false,
  onChangeTargetCount,
  onToggleIncludeWaiting,
  onFocusStopLeg,
  onFocusReturnHome,
  onShowFullLoop,
  onClearStopGold,
  onSkipStop,
  onResetSkipped,
  onSetStartAsHome,
  onExpandWorldAll,
  onClose,
}) => {
  const [clearingZoneId, setClearingZoneId] = React.useState<string | null>(null);

  if (!isOpen) return null;

  const isLowerThanTarget = plan.actualCount < targetCount;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`fixed right-[4.75rem] md:right-[5.25rem] z-40 w-[min(24rem,calc(100vw-6rem))] max-h-[calc(100vh-9.5rem)] rounded-2xl bg-[#0c1424]/96 border border-slate-700/70 shadow-[0_24px_56px_-18px_rgba(2,6,23,0.95)] backdrop-blur-xl flex flex-col overflow-hidden text-white pointer-events-auto ${
        isRoomClientMode ? 'top-[calc(var(--room-bar-offset,56px)+64px)]' : 'top-16'
      }`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-slate-950/60 border-b border-slate-800/85 flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-display text-[13px] font-semibold tracking-tight text-amber-200">
            <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="truncate">Home Gold Rotation</span>
            <span className="font-mono tabular-nums text-[11px] text-slate-300 shrink-0">
              {plan.actualCount}/{targetCount}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
            <Home className="w-3 h-3 text-emerald-300 shrink-0" />
            <span className="truncate">
              Start: <b className="text-slate-200">{plan.startZone?.name ?? 'None'}</b>
              {plan.isHomeStart ? ' (Home)' : ' (Active Anchor)'}
            </span>
            {plan.startZone && !plan.isHomeStart && onSetStartAsHome && (
              <button
                type="button"
                onClick={() => onSetStartAsHome(plan.startZone!.id)}
                className="text-emerald-300 hover:text-emerald-200 underline font-semibold shrink-0 whitespace-nowrap"
              >
                Set Home
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close Gold Rotation"
          className="text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-800 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Target Stops Stepper (1..10) + Presets + Waiting Toggle */}
      <div className="px-3.5 py-2 bg-slate-950/45 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-slate-400 mr-1 whitespace-nowrap">Max Stops</span>
          <button
            type="button"
            onClick={() => onChangeTargetCount(Math.max(1, targetCount - 1))}
            disabled={targetCount <= 1}
            title="Decrease target stops"
            className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 flex items-center justify-center text-slate-200 transition-colors shrink-0"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="w-6 text-center font-mono tabular-nums text-xs font-bold text-amber-200">
            {targetCount}
          </span>
          <button
            type="button"
            onClick={() => onChangeTargetCount(Math.min(10, targetCount + 1))}
            disabled={targetCount >= 10}
            title="Increase target stops (up to 10)"
            className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 flex items-center justify-center text-slate-200 transition-colors shrink-0"
          >
            <Plus className="w-3 h-3" />
          </button>

          <div className="hidden sm:flex items-center gap-0.5 ml-1">
            {[3, 5, 7, 10].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeTargetCount(preset)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-colors whitespace-nowrap shrink-0 ${
                  targetCount === preset
                    ? 'bg-amber-500/25 border border-amber-400/75 text-amber-200'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleIncludeWaiting}
          title={
            includeWaiting
              ? 'Showing both Ready and Respawning Gold maps'
              : 'Ready Gold maps only — click to also include respawning Gold timers'
          }
          className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
            includeWaiting
              ? 'bg-sky-500/20 border-sky-400/70 text-sky-100'
              : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
          }`}
        >
          <Timer className="w-3 h-3 shrink-0" />
          <span>{includeWaiting ? 'Timers: Included' : 'Ready Only'}</span>
        </button>
      </div>

      {/* Live Summary Metrics (Tabular Figures) */}
      <div className="px-3.5 py-2 border-b border-slate-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
        <span>
          Hops: <b className="text-white">{plan.totalHops}</b>
          {plan.returnHomeHops > 0 ? ` (+${plan.returnHomeHops} back)` : ''}
        </span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span className="text-amber-300 font-bold">{plan.totalLargeGold}L</span>
        <span className="text-yellow-200">{plan.totalSmallGold}S</span>
        {plan.bottleneckSize && (
          <>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>Min {plan.bottleneckSize}-man</span>
          </>
        )}
        {plan.soonestPortalExpiryMs && (
          <>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>TTL {formatShortDuration(plan.soonestPortalExpiryMs - nowMs)}</span>
          </>
        )}
      </div>

      {/* Auto-Lowered / World Expand Advisory */}
      {isLowerThanTarget && plan.actualCount > 0 && (
        <div className="px-3.5 py-1.5 bg-amber-950/35 border-b border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-100 shrink-0">
          <span>
            Showing <b>{plan.actualCount}</b> of {targetCount} ({plan.shortfallReason})
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {!includeWaiting && plan.upcomingWaitingCount > 0 && (
              <button
                type="button"
                onClick={onToggleIncludeWaiting}
                className="text-sky-300 hover:text-sky-200 underline font-semibold whitespace-nowrap"
              >
                +{plan.upcomingWaitingCount} timed
              </button>
            )}
            {worldJumpFilter !== 99 && worldBridgeCount > 0 && onExpandWorldAll && (
              <button
                type="button"
                onClick={onExpandWorldAll}
                className="text-cyan-300 hover:text-cyan-200 underline font-semibold whitespace-nowrap"
              >
                Use World All
              </button>
            )}
          </div>
        </div>
      )}

      {/* Stops List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
        {plan.stops.length === 0 ? (
          <div className="px-4 py-6 text-center space-y-2.5">
            <p className="text-xs text-slate-300 leading-relaxed">
              {plan.shortfallReason || 'No ready Golden Chest maps reachable from your Home anchor.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {!includeWaiting && plan.upcomingWaitingCount > 0 && (
                <button
                  type="button"
                  onClick={onToggleIncludeWaiting}
                  className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/70 text-sky-100 text-xs font-semibold whitespace-nowrap"
                >
                  Include {plan.upcomingWaitingCount} Respawning
                </button>
              )}
              {worldJumpFilter !== 99 && worldBridgeCount > 0 && onExpandWorldAll && (
                <button
                  type="button"
                  onClick={onExpandWorldAll}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/70 text-cyan-100 text-xs font-semibold whitespace-nowrap"
                >
                  Merge All World Bridges
                </button>
              )}
              {skippedCount > 0 && (
                <button
                  type="button"
                  onClick={onResetSkipped}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-semibold whitespace-nowrap"
                >
                  Restore {skippedCount} Skipped
                </button>
              )}
            </div>
          </div>
        ) : (
          plan.stops.map((stop) => {
            const isActiveLeg = activeLegStep === stop.stepNumber;
            const isClearing = clearingZoneId === stop.zone.id;
            const statusText =
              stop.state === 'open_window'
                ? 'OPEN NOW'
                : stop.state === 'overdue'
                ? 'OVERDUE'
                : stop.state === 'waiting'
                ? `Opens ${formatShortDuration(stop.openInMs ?? 0)}`
                : 'Ready';

            return (
              <div
                key={stop.zone.id}
                className={`px-3.5 py-2 flex items-center gap-2 transition-colors ${
                  isActiveLeg ? 'bg-amber-500/15' : 'hover:bg-slate-800/55'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onFocusStopLeg(stop)}
                  className="flex-1 min-w-0 text-left space-y-0.5"
                >
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-mono tabular-nums font-extrabold text-amber-300 w-5 shrink-0">
                      #{stop.stepNumber}
                    </span>
                    <TagTierBadge tier={stop.zone.tier} />
                    <span className="font-semibold text-white truncate">{stop.zone.name}</span>
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 ml-auto shrink-0">
                      +{stop.legFromPrev.totalHops}j
                    </span>
                  </div>
                  <div className="flex items-center gap-2 pl-6 text-[11px] font-mono tabular-nums text-slate-400">
                    {stop.largeGold > 0 && (
                      <span className="text-amber-300 font-bold">{stop.largeGold}L</span>
                    )}
                    {stop.smallGold > 0 && (
                      <span className="text-yellow-200">{stop.smallGold}S</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        stop.state === 'open_window'
                          ? 'text-emerald-300 font-bold'
                          : stop.state === 'overdue'
                          ? 'text-orange-300 font-semibold'
                          : stop.state === 'waiting'
                          ? 'text-sky-300'
                          : 'text-slate-300'
                      }
                    >
                      {statusText}
                    </span>
                    {stop.redsCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-fuchsia-300 font-bold">{stop.redsCount} PvP</span>
                      </>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isClearing}
                    onClick={async () => {
                      setClearingZoneId(stop.zone.id);
                      try {
                        await onClearStopGold(stop);
                      } finally {
                        setClearingZoneId(null);
                      }
                    }}
                    title={`Mark ${stop.actionSlot.label} cleared in ${stop.zone.name} and advance rotation`}
                    className="h-7 px-2 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-50 border border-emerald-400/70 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Check className="w-3 h-3 shrink-0" />
                    <span>Clear</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSkipStop(stop.zone.id)}
                    title={`Skip ${stop.zone.name} for this run`}
                    className="h-7 w-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
                  >
                    <SkipForward className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Actions */}
      <div className="px-3.5 py-2 bg-slate-950/80 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          {plan.stops.length > 0 && (
            <button
              type="button"
              onClick={onShowFullLoop}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-100 text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              Full Loop
            </button>
          )}
          {plan.returnHomeLeg && (
            <button
              type="button"
              onClick={onFocusReturnHome}
              title={`Show path back to ${plan.startZone?.name ?? 'Home'}`}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Return Home (+{plan.returnHomeHops}j)
            </button>
          )}
        </div>
        {skippedCount > 0 && (
          <button
            type="button"
            onClick={onResetSkipped}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span>Reset ({skippedCount})</span>
          </button>
        )}
      </div>
    </div>
  );
};
