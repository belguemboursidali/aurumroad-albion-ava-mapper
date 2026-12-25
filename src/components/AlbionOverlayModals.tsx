import React, { useEffect, useState } from 'react';
import { AvaNamerView } from './AvaNamerView';
import { RoadFinderView } from './RoadFinderView';
import { TimersView } from './TimersView';
import { PWAInstallButton } from './PWAInstallButton';
import type {
  CatalogRoadEntry,
  ChestTimerKind,
  DecodedAvaRoad,
  GatheringFilterResource,
  HuntFilterMode,
  HuntLog,
  MappedZone,
  PathResult,
  PortalConnection,
  ServerScheduleOverride,
  StandaloneChestTimer,
} from '../types/ava';

export type OverlayModalKind = 'none' | 'room' | 'namer' | 'finder' | 'ai';

interface RoomSyncModalProps {
  isOpen: boolean;
  zones: MappedZone[];
  portals: PortalConnection[];
  onClose: () => void;
  onResetLocalStarter: () => void;
  onResetServerMirror?: () => Promise<void>;
  onImportLocalSnapshot: (zones: MappedZone[], portals: PortalConnection[]) => void;
  onRecoverLocalBackup?: () => Promise<void>;
  autoMirrorSameMaps?: boolean;
  mirrorLiveStatus?: 'connected' | 'reconnecting' | 'idle';
  mirrorPeerCount?: number;
  roomClientsOnline?: number;
  activeRoomCount?: number;
  onToggleAutoMirrorSameMaps?: () => void;
  onSyncMirrorNow?: () => Promise<void>;
  onForcePullAllMirror?: () => Promise<void>;
  onOpenServerRooms?: () => void;
}

export const RoomSyncModal: React.FC<RoomSyncModalProps> = ({
  isOpen,
  zones,
  portals,
  onClose,
  onResetLocalStarter,
  onResetServerMirror,
  onImportLocalSnapshot,
  onRecoverLocalBackup,
  autoMirrorSameMaps = true,
  mirrorLiveStatus = 'idle',
  mirrorPeerCount = 0,
  roomClientsOnline = 0,
  activeRoomCount = 0,
  onToggleAutoMirrorSameMaps,
  onSyncMirrorNow,
  onForcePullAllMirror,
  onOpenServerRooms,
}) => {
  const [copied, setCopied] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [importJson, setImportJson] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);

  if (!isOpen) return null;

  const handleCopy = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleExport = async () => {
    const payload = JSON.stringify({ zones, portals }, null, 2);
    await handleCopy(payload);
  };

  const handleImportSubmit = () => {
    try {
      const parsed = JSON.parse(importJson) as {
        zones?: MappedZone[];
        portals?: PortalConnection[];
      };
      if (!Array.isArray(parsed.zones) || !Array.isArray(parsed.portals)) {
        setLocalError('JSON must contain zones[] and portals[].');
        return;
      }
      onImportLocalSnapshot(parsed.zones, parsed.portals);
      setShowImport(false);
      setImportJson('');
      setLocalError(null);
      onClose();
    } catch {
      setLocalError('Invalid JSON payload.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-gray-900 border border-gray-700 rounded-xl shadow-2xl p-5 text-white space-y-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-gray-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-white">
              {onOpenServerRooms ? 'Live Server Client & Sync' : 'Map Backup & Reset'}
            </h2>
            <p className="text-xs text-gray-400">
              {onOpenServerRooms
                ? 'Full real-time sync with your server across every open browser & PC client'
                : 'Export, import, or clear your current map layout'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="zone-button px-2.5 py-1 text-xs font-semibold"
          >
            ✕
          </button>
        </div>

        {onToggleAutoMirrorSameMaps && (
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 px-3.5 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      mirrorLiveStatus === 'connected'
                        ? 'bg-emerald-400 animate-pulse'
                        : mirrorLiveStatus === 'reconnecting'
                        ? 'bg-amber-400'
                        : 'bg-slate-500'
                    }`}
                  />
                  <span>Server Client Live Sync</span>
                  {mirrorLiveStatus === 'connected' && mirrorPeerCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/45 text-[10px] font-mono text-emerald-200">
                      {mirrorPeerCount} on now
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                  Access to all server maps, Jump Groups, portal timers, chest respawns, reds &amp; deletions live.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onSyncMirrorNow && autoMirrorSameMaps && (
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => {
                      if (syncBusy) return;
                      setSyncBusy(true);
                      void onSyncMirrorNow().finally(() => setSyncBusy(false));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-600 text-xs font-semibold text-slate-100"
                  >
                    {syncBusy ? 'Syncing...' : 'Sync Now'}
                  </button>
                )}
                {onForcePullAllMirror && autoMirrorSameMaps && (
                  <button
                    type="button"
                    disabled={syncBusy}
                    title="Clear old delete markers and pull every map stored on the server & active rooms"
                    onClick={() => {
                      if (syncBusy) return;
                      setSyncBusy(true);
                      void onForcePullAllMirror().finally(() => setSyncBusy(false));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-cyan-600/30 hover:bg-cyan-500/45 disabled:opacity-50 border border-cyan-400/60 text-xs font-bold text-cyan-100"
                  >
                    Force Pull All
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleAutoMirrorSameMaps}
                  className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors ${
                    autoMirrorSameMaps
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                      : 'bg-slate-800 border-slate-600 text-slate-300'
                  }`}
                >
                  {autoMirrorSameMaps ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </div>
        )}

        {onOpenServerRooms && (
          <div className="rounded-lg border border-indigo-500/40 bg-indigo-950/25 px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-indigo-200 flex items-center gap-2">
                <span>Server Admin — Team Rooms &amp; Rules</span>
                <span
                  className={`px-1.5 py-0 rounded border font-mono text-[10px] ${
                    roomClientsOnline > 0
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-slate-800 border-slate-600 text-slate-300'
                  }`}
                >
                  {roomClientsOnline} client{roomClientsOnline === 1 ? '' : 's'} · {activeRoomCount} room{activeRoomCount === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                Client room updates sync live into your server map. Set default rules, control World Bridge &amp; Merge limits, and monitor live teams.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenServerRooms();
              }}
              className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold shrink-0"
            >
              Manage Rooms
            </button>
          </div>
        )}

        <PWAInstallButton variant="panel" />

        {/* Local & Server Utilities */}
        <div className="space-y-2.5">
          <div className="text-xs font-bold uppercase text-gray-400 tracking-wider">
            Map Backup &amp; Reset
          </div>
          <div className="flex flex-wrap gap-2">
            {onRecoverLocalBackup && (
              <button
                type="button"
                onClick={() => {
                  void onRecoverLocalBackup().then(() => onClose());
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/70 text-emerald-100 text-xs font-bold"
              >
                ♻️ Recover Backup Maps
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onResetLocalStarter();
                onClose();
              }}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-semibold"
            >
              Reset Local Only
            </button>
            {onResetServerMirror && (
              <button
                type="button"
                onClick={() => {
                  void onResetServerMirror().then(() => onClose());
                }}
                className="px-3 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/70 border border-red-500/50 text-red-200 text-xs font-semibold"
              >
                Reset Server + All Clients
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExport()}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-semibold"
            >
              {copied ? 'Copied JSON!' : 'Copy Map JSON'}
            </button>
            <button
              type="button"
              onClick={() => setShowImport((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-semibold"
            >
              Import JSON
            </button>
          </div>

          {showImport && (
            <div className="space-y-2 pt-2">
              <textarea
                rows={4}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder='{"zones": [...], "portals": [...]}'
                className="w-full bg-gray-950 border border-gray-700 rounded-lg p-2.5 text-xs font-mono text-white"
              />
              <button
                type="button"
                onClick={handleImportSubmit}
                className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white"
              >
                Load Snapshot
              </button>
            </div>
          )}
        </div>

        {localError && (
          <div className="px-3 py-2 rounded bg-red-950/80 border border-red-500/60 text-xs text-red-200">
            {localError}
          </div>
        )}
      </div>
    </div>
  );
};

interface AvaNamerModalProps {
  isOpen: boolean;
  existingZoneNames: string[];
  onClose: () => void;
  onAddRoadToMap: (decoded: DecodedAvaRoad) => Promise<void>;
}

export const AvaNamerModal: React.FC<AvaNamerModalProps> = ({
  isOpen,
  existingZoneNames,
  onClose,
  onAddRoadToMap,
}) => {
  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 md:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl max-h-[90vh] bg-[#0b1017] border border-gray-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3 bg-gray-900 border-b border-gray-800 shrink-0">
          <span className="text-sm font-bold text-white">
            Ava Namer &amp; Batch Portal Scanner
          </span>
          <button
            type="button"
            onClick={onClose}
            className="zone-button px-3 py-1 text-xs font-semibold"
          >
            Close ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <AvaNamerView
            existingZoneNames={existingZoneNames}
            onAddRoadToMap={async (decoded) => {
              await onAddRoadToMap(decoded);
              onClose();
            }}
          />
        </div>
      </div>
    </div>
  );
};

interface GoldenFinderModalProps {
  isOpen: boolean;
  initialSubTab?: 'finder' | 'timers';
  zones: MappedZone[];
  portals: PortalConnection[];
  logs: HuntLog[];
  nowMs: number;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  skipHostiles: boolean;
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
  onChangeHuntFilter: (mode: HuntFilterMode) => void;
  onChangeResourceFilter: (res: GatheringFilterResource) => void;
  onToggleSkipHostiles: () => void;
  onClose: () => void;
  onHighlightRoute: (route: PathResult) => void;
  onAddCatalogRoad: (entry: CatalogRoadEntry) => Promise<void>;
  onJumpToZone: (zoneId: string) => void;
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
}

export const GoldenFinderModal: React.FC<GoldenFinderModalProps> = ({
  isOpen,
  initialSubTab = 'finder',
  zones,
  portals,
  logs,
  nowMs,
  huntFilter,
  resourceFilter,
  skipHostiles,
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
  onChangeHuntFilter,
  onChangeResourceFilter,
  onToggleSkipHostiles,
  onClose,
  onHighlightRoute,
  onAddCatalogRoad,
  onJumpToZone,
  onUpdatePortal,
  onDeletePortal,
}) => {
  const [subTab, setSubTab] = useState<'finder' | 'timers'>(initialSubTab);

  useEffect(() => {
    if (isOpen) {
      setSubTab(initialSubTab);
    }
  }, [isOpen, initialSubTab]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 md:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl max-h-[90vh] bg-[#0b1017] border border-gray-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3 bg-gray-900 border-b border-gray-800 shrink-0 gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('finder')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                subTab === 'finder'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-gray-800 text-gray-300 hover:text-white'
              }`}
            >
              Zone Finder &amp; Best Route
            </button>
            <button
              type="button"
              onClick={() => setSubTab('timers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                subTab === 'timers'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-gray-800 text-gray-300 hover:text-white'
              }`}
            >
              Chest Respawn &amp; Portal Timers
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

        <div className="flex-1 overflow-y-auto">
          {subTab === 'finder' ? (
            <RoadFinderView
              zones={zones}
              portals={portals}
              nowMs={nowMs}
              huntFilter={huntFilter}
              resourceFilter={resourceFilter}
              skipHostiles={skipHostiles}
              onChangeHuntFilter={onChangeHuntFilter}
              onChangeResourceFilter={onChangeResourceFilter}
              onToggleSkipHostiles={onToggleSkipHostiles}
              onHighlightRoute={(route) => {
                onHighlightRoute(route);
                onClose();
              }}
              onAddCatalogRoad={async (entry) => {
                await onAddCatalogRoad(entry);
                onClose();
              }}
              onJumpToZone={(id) => {
                onJumpToZone(id);
                onClose();
              }}
            />
          ) : (
            <TimersView
              zones={zones}
              portals={portals}
              logs={logs}
              nowMs={nowMs}
              scheduleOverride={scheduleOverride}
              onChangeScheduleOverride={onChangeScheduleOverride}
              showLocalTime={showLocalTime}
              onToggleShowLocalTime={onToggleShowLocalTime}
              soundEnabled={soundEnabled}
              onToggleSoundEnabled={onToggleSoundEnabled}
              standaloneChestTimers={standaloneChestTimers}
              onQuickAddChestCleared={onQuickAddChestCleared}
              onRestartZoneChestSlot={onRestartZoneChestSlot}
              onClearZoneChestSlot={onClearZoneChestSlot}
              onRestartStandaloneChest={onRestartStandaloneChest}
              onDeleteStandaloneChest={onDeleteStandaloneChest}
              onUpdatePortal={onUpdatePortal}
              onDeletePortal={onDeletePortal}
              onJumpToZone={(id) => {
                onJumpToZone(id);
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
