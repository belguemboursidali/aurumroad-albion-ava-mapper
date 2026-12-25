import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  GitMerge,
  HelpCircle,
  History,
  Link2,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import type {
  MirrorProtectionRules,
  MirrorSnapshotSummary,
  RoomAdminStatus,
  RoomAdminSummary,
  RoomPublicState,
  RoomRules,
  SecurityLockoutEntry,
  ServerLogEntry,
} from '../types/rooms';
import { DEFAULT_ROOM_RULES, ROOM_RULE_LIMITS } from '../types/rooms';
import type { MappedZone, PortalConnection } from '../types/ava';
import type { CloudRoomRecord } from '../services/liveRoomSyncService';

interface ServerRoomsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onMergeRoomIntoServer: (
    roomCode: string,
    roomName: string,
    zones: MappedZone[],
    portals: PortalConnection[]
  ) => void;
  embedded?: boolean;
  liveSyncTick?: number;
  externalAdminToken?: string;
  onAdminSignedOut?: () => void;
  cloudUserEmail?: string | null;
  isCloudMaster?: boolean;
  cloudRooms?: CloudRoomRecord[];
  cloudLogs?: ServerLogEntry[];
  onConnectCloudSync?: () => Promise<void>;
  onClearCloudLogs?: () => void;
  onSaveCloudDefaults?: (rules: RoomRules) => Promise<void>;
  onSaveCloudRoomRules?: (code: string, rules: RoomRules) => Promise<void>;
  onResetCloudRoom?: (code: string) => Promise<void>;
  onDeleteCloudRoom?: (code: string) => Promise<void>;
}

export const ServerRoomsPanel: React.FC<ServerRoomsPanelProps> = ({
  isOpen,
  onClose,
  onMergeRoomIntoServer,
  embedded = false,
  liveSyncTick = 0,
  externalAdminToken = '',
  onAdminSignedOut,
  cloudUserEmail = null,
  isCloudMaster = false,
  cloudRooms = [],
  cloudLogs = [],
  onConnectCloudSync,
  onClearCloudLogs,
  onSaveCloudDefaults,
  onSaveCloudRoomRules,
  onResetCloudRoom,
  onDeleteCloudRoom,
}) => {
  const adminToken = externalAdminToken;
  const cloudRoomsRef = useRef(cloudRooms);
  cloudRoomsRef.current = cloudRooms;
  const [authStatus, setAuthStatus] = useState<RoomAdminStatus | null>(null);
  const [cloudConnecting, setCloudConnecting] = useState(false);

  const [rooms, setRooms] = useState<RoomAdminSummary[]>([]);
  const [defaultRules, setDefaultRules] = useState<RoomRules>(DEFAULT_ROOM_RULES);
  const [serverMapCount, setServerMapCount] = useState(0);
  const [listError, setListError] = useState<string | null>(null);

  const [newMaxPlayers, setNewMaxPlayers] = useState(7);
  const [newMaxBridges, setNewMaxBridges] = useState(2);
  const [newMaxMerged, setNewMaxMerged] = useState(8);
  const [newMaxHops, setNewMaxHops] = useState(2);
  const [newMaxWorldJumps, setNewMaxWorldJumps] = useState(2);
  const [newAllowMerge, setNewAllowMerge] = useState(true);
  const [maxRoomsCap, setMaxRoomsCap] = useState(60);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [applyDefaultsToActive, setApplyDefaultsToActive] = useState(false);

  const [draftRulesByCode, setDraftRulesByCode] = useState<Record<string, RoomRules>>({});
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inspectedRoom, setInspectedRoom] = useState<RoomPublicState | null>(null);
  const [raiseLimitOnHelp, setRaiseLimitOnHelp] = useState(true);
  const [logsOpen, setLogsOpen] = useState(true);
  const [logScope, setLogScope] = useState<'all' | 'server' | 'room' | 'sync' | 'auth' | 'security'>('all');
  const [serverLogs, setServerLogs] = useState<ServerLogEntry[]>([]);
  const [serverMeta, setServerMeta] = useState<{
    serverBootId: string;
    uptimeSec: number;
    mirrorVersion: number;
    mirrorPeerCount: number;
  } | null>(null);
  const [snapshots, setSnapshots] = useState<MirrorSnapshotSummary[]>([]);
  const [mirrorRules, setMirrorRules] = useState<MirrorProtectionRules>({
    allowClientUpdates: true,
    autoSnapshotOnChange: true,
    maxPortalExpiryHours: 24,
    maxLinksPerZone: 12,
    protectMassShrinkPct: 60,
    rateLimitPushesPer5s: 20,
  });
  const [savingMirrorRules, setSavingMirrorRules] = useState(false);
  const [snapshotBusy, setSnapshotBusy] = useState<string | null>(null);
  const [lockouts, setLockouts] = useState<SecurityLockoutEntry[]>([]);
  const [unlockBusy, setUnlockBusy] = useState<string | null>(null);
  const [rulesGuideOpen, setRulesGuideOpen] = useState(true);
  const [roomSearchQuery, setRoomSearchQuery] = useState('');
  const [roomSortBy, setRoomSortBy] = useState<'recent' | 'name' | 'zones' | 'players' | 'version'>('recent');

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 3200);
  };

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
    }),
    [adminToken]
  );

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/rooms/admin/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as RoomAdminStatus;
      setAuthStatus(data);
      if (data.defaultRules) {
        setDefaultRules(data.defaultRules);
        setNewMaxPlayers(data.defaultRules.maxPlayers);
        setNewMaxBridges(data.defaultRules.maxWorldBridgeLinks);
        setNewMaxMerged(data.defaultRules.maxMergedMaps);
        setNewMaxHops(data.defaultRules.maxMergeHops ?? 2);
        setNewMaxWorldJumps(data.defaultRules.maxLiveWorldJumps ?? 2);
        setNewAllowMerge(data.defaultRules.allowSystemMergeHelp);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [adminToken]);

  const adminReady = Boolean(adminToken || authStatus?.devBypass);

  const loadRooms = useCallback(async () => {
    if (!adminReady) return;
    try {
      const res = await fetch('/api/rooms/admin/list', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
        cache: 'no-store',
      });
      if (res.status === 401) {
        onAdminSignedOut?.();
        return;
      }
      if (!res.ok) {
        setListError('Failed to load rooms from server.');
        return;
      }
      const data = (await res.json()) as {
        rooms: RoomAdminSummary[];
        defaultRules: RoomRules;
        serverMapCount: number;
        maxRooms?: number;
      };
      setRooms(data.rooms);
      setDefaultRules(data.defaultRules);
      setServerMapCount(data.serverMapCount);
      if (typeof data.maxRooms === 'number' && data.maxRooms > 0) {
        setMaxRoomsCap(data.maxRooms);
      }
      setListError(null);
      setDraftRulesByCode((prev) => {
        const activeCodes = new Set(data.rooms.map((r) => r.code));
        const next: Record<string, RoomRules> = {};
        for (const r of data.rooms) {
          next[r.code] = prev[r.code] ? prev[r.code] : { ...r.rules };
        }
        // Keep cloud room drafts if any are not in Express list
        for (const [c, rules] of Object.entries(prev)) {
          if (!activeCodes.has(c) && cloudRoomsRef.current.some((cr) => cr.code === c)) {
            next[c] = rules;
          }
        }
        return next;
      });
    } catch {
      setListError('Server temporarily unreachable.');
    }
  }, [adminReady, adminToken, onAdminSignedOut]);

  useEffect(() => {
    if (!isOpen) return;
    void loadAuthStatus();
  }, [isOpen, loadAuthStatus]);

  useEffect(() => {
    if (!isOpen || !adminReady) return;
    void loadRooms();
    const timer = window.setInterval(() => {
      void loadRooms();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isOpen, adminReady, loadRooms]);

  const loadLogs = useCallback(async () => {
    if (!adminReady || !adminToken) return;
    try {
      const qs = logScope !== 'all' ? `?scope=${encodeURIComponent(logScope)}` : '';
      const res = await fetch(`/api/rooms/admin/logs${qs}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        serverBootId?: string;
        uptimeSec?: number;
        mirrorVersion?: number;
        mirrorPeerCount?: number;
        logs?: ServerLogEntry[];
      };
      setServerLogs(Array.isArray(data.logs) ? data.logs : []);
      if (data.serverBootId) {
        setServerMeta({
          serverBootId: data.serverBootId,
          uptimeSec: data.uptimeSec ?? 0,
          mirrorVersion: data.mirrorVersion ?? 0,
          mirrorPeerCount: data.mirrorPeerCount ?? 0,
        });
      }
    } catch {
      // Ignore transient log poll error
    }
  }, [adminReady, adminToken, logScope]);

  const handleClearLogs = async () => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/rooms/admin/logs/clear', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        void loadLogs();
      }
    } catch {
      // Ignore transient error
    }
  };

  const handleCleanEmptyRooms = useCallback(async () => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/rooms/admin/clean-empty', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { cleaned?: number };
      const count = data.cleaned ?? 0;
      setNotice(
        count > 0
          ? `Cleaned ${count} empty room${count === 1 ? '' : 's'}.`
          : 'No empty rooms to clean — all rooms are active.'
      );
      void loadRooms();
      if (logsOpen) void loadLogs();
    } catch {
      setListError('Could not clean empty rooms.');
    }
  }, [adminToken, loadRooms, loadLogs, logsOpen]);

  const loadSnapshotsAndRules = useCallback(async () => {
    if (!adminReady || !adminToken) return;
    try {
      const res = await fetch('/api/mirror/snapshots', {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        rules?: MirrorProtectionRules;
        snapshots?: MirrorSnapshotSummary[];
      };
      if (data.rules) setMirrorRules(data.rules);
      if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
    } catch {
      // Ignore transient snapshot fetch error
    }
  }, [adminReady, adminToken]);

  const handleSaveManualSnapshot = useCallback(async () => {
    if (!adminToken) return;
    setSnapshotBusy('create');
    try {
      const res = await fetch('/api/mirror/snapshots', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ label: 'Manual restore point' }),
      });
      if (!res.ok) {
        flashNotice('Could not save restore point.');
        return;
      }
      const data = (await res.json()) as { snapshots?: MirrorSnapshotSummary[] };
      if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
      flashNotice('Saved restore point.');
      if (logsOpen) void loadLogs();
    } catch {
      flashNotice('Server unreachable.');
    } finally {
      setSnapshotBusy(null);
    }
  }, [adminToken, authHeaders, loadLogs, logsOpen]);

  const handleRestoreSnapshot = useCallback(
    async (snap: MirrorSnapshotSummary) => {
      if (!adminToken) return;
      setSnapshotBusy(snap.id);
      try {
        const res = await fetch(
          `/api/mirror/snapshots/${encodeURIComponent(snap.id)}/restore`,
          {
            method: 'POST',
            headers: authHeaders(),
          }
        );
        if (!res.ok) {
          flashNotice('Restore failed.');
          return;
        }
        const data = (await res.json()) as { snapshots?: MirrorSnapshotSummary[] };
        if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
        flashNotice(`Restored server to v${snap.version} (${snap.zoneCount}m, ${snap.portalCount}l).`);
        void loadRooms();
        if (logsOpen) void loadLogs();
      } catch {
        flashNotice('Server unreachable.');
      } finally {
        setSnapshotBusy(null);
      }
    },
    [adminToken, authHeaders, loadRooms, loadLogs, logsOpen]
  );

  const handleSaveMirrorRules = useCallback(
    async (override?: Partial<MirrorProtectionRules>) => {
      if (!adminToken) return;
      const next = { ...mirrorRules, ...(override ?? {}) };
      setMirrorRules(next);
      setSavingMirrorRules(true);
      try {
        const res = await fetch('/api/mirror/rules', {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify(next),
        });
        if (!res.ok) {
          flashNotice('Could not save protection rules.');
          return;
        }
        const data = (await res.json()) as { rules?: MirrorProtectionRules };
        if (data.rules) setMirrorRules(data.rules);
        flashNotice(
          override?.allowClientUpdates === false
            ? 'Client auto-merge paused (rooms still run locally).'
            : override?.allowClientUpdates === true
            ? 'Client auto-merge resumed.'
            : 'Saved server protection rules.'
        );
        if (logsOpen) void loadLogs();
      } catch {
        flashNotice('Server unreachable.');
      } finally {
        setSavingMirrorRules(false);
      }
    },
    [adminToken, authHeaders, mirrorRules, loadLogs, logsOpen]
  );

  const loadLockouts = useCallback(async () => {
    if (!adminReady || !adminToken) return;
    try {
      const res = await fetch('/api/rooms/admin/lockouts', {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { lockouts?: SecurityLockoutEntry[] };
      setLockouts(Array.isArray(data.lockouts) ? data.lockouts : []);
    } catch {
      // Ignore transient lockout fetch error
    }
  }, [adminReady, adminToken]);

  const handleClearLockout = useCallback(
    async (key?: string) => {
      if (!adminToken) return;
      setUnlockBusy(key || 'all');
      try {
        const qs = key ? `?key=${encodeURIComponent(key)}` : '';
        const res = await fetch(`/api/rooms/admin/lockouts${qs}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        if (res.ok) {
          flashNotice(key ? 'Unlocked restriction.' : 'Cleared all restrictions.');
          void loadLockouts();
          if (logsOpen) void loadLogs();
        }
      } catch {
        flashNotice('Server unreachable.');
      } finally {
        setUnlockBusy(null);
      }
    },
    [adminToken, loadLockouts, loadLogs, logsOpen]
  );

  useEffect(() => {
    if (!isOpen || !adminReady || liveSyncTick === 0) return;
    void loadRooms();
    void loadSnapshotsAndRules();
    void loadLockouts();
  }, [isOpen, adminReady, liveSyncTick, loadRooms, loadSnapshotsAndRules, loadLockouts]);

  useEffect(() => {
    if (!isOpen || !adminReady) return;
    void loadSnapshotsAndRules();
    void loadLockouts();
  }, [isOpen, adminReady, loadSnapshotsAndRules, loadLockouts]);

  useEffect(() => {
    if (!isOpen || !adminReady || !logsOpen) return;
    void loadLogs();
    const timer = window.setInterval(() => {
      void loadLogs();
      void loadLockouts();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isOpen, adminReady, logsOpen, loadLogs, loadLockouts]);

  if (!isOpen) return null;

  const handleSaveDefaultRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDefaults(true);
    try {
      const nextRules: RoomRules = {
        maxPlayers: Math.max(
          ROOM_RULE_LIMITS.maxPlayers.min,
          Math.min(ROOM_RULE_LIMITS.maxPlayers.max, Math.round(newMaxPlayers) || DEFAULT_ROOM_RULES.maxPlayers)
        ),
        maxWorldBridgeLinks: Math.max(
          ROOM_RULE_LIMITS.maxWorldBridgeLinks.min,
          Math.min(ROOM_RULE_LIMITS.maxWorldBridgeLinks.max, Math.round(newMaxBridges) || 0)
        ),
        maxMergedMaps: Math.max(
          ROOM_RULE_LIMITS.maxMergedMaps.min,
          Math.min(ROOM_RULE_LIMITS.maxMergedMaps.max, Math.round(newMaxMerged) || 0)
        ),
        maxMergeHops: Math.max(
          ROOM_RULE_LIMITS.maxMergeHops.min,
          Math.min(ROOM_RULE_LIMITS.maxMergeHops.max, Math.round(newMaxHops) || 2)
        ),
        maxLiveWorldJumps: Math.max(
          ROOM_RULE_LIMITS.maxLiveWorldJumps.min,
          Math.min(
            ROOM_RULE_LIMITS.maxLiveWorldJumps.max,
            Number.isFinite(newMaxWorldJumps) ? Math.round(newMaxWorldJumps) : 2
          )
        ),
        allowSystemMergeHelp: newAllowMerge,
        locked: false,
      };
      if (onSaveCloudDefaults && isCloudMaster) {
        await onSaveCloudDefaults(nextRules);
      }
      const res = await fetch('/api/rooms/admin/defaults', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ ...nextRules, applyToActive: applyDefaultsToActive }),
      });
      const data = (await res.json()) as {
        defaultRules?: RoomRules;
        updatedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.defaultRules) {
        flashNotice(data.error || 'Could not save default rules.');
        return;
      }
      setDefaultRules(data.defaultRules);
      setNewMaxPlayers(data.defaultRules.maxPlayers);
      setNewMaxBridges(data.defaultRules.maxWorldBridgeLinks);
      setNewMaxMerged(data.defaultRules.maxMergedMaps);
      setNewMaxHops(data.defaultRules.maxMergeHops ?? 2);
      setNewMaxWorldJumps(data.defaultRules.maxLiveWorldJumps ?? 2);
      setNewAllowMerge(data.defaultRules.allowSystemMergeHelp);
      if (applyDefaultsToActive && (data.updatedCount ?? 0) > 0) {
        setDraftRulesByCode((prev) => {
          const updated: Record<string, RoomRules> = {};
          for (const [code, existing] of Object.entries(prev)) {
            updated[code] = { ...data.defaultRules!, locked: existing.locked };
          }
          return updated;
        });
        await loadRooms();
        flashNotice(
          `Saved defaults and updated ${data.updatedCount} active room${
            data.updatedCount === 1 ? '' : 's'
          } live.`
        );
      } else {
        flashNotice('Saved default rules for new client-created rooms.');
      }
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleSaveRules = async (code: string, overrideRules?: RoomRules) => {
    const rules = overrideRules ?? draftRulesByCode[code];
    if (!rules) return;
    setBusyCode(code);
    try {
      const isCloud = cloudRooms.some((r) => r.code === code);
      if (isCloud && onSaveCloudRoomRules) {
        await onSaveCloudRoomRules(code, rules);
        setDraftRulesByCode((prev) => ({ ...prev, [code]: { ...rules } }));
        flashNotice(`Updated cloud room rules for ${code} live.`);
        return;
      }
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}/rules`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(rules),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          summary?: RoomAdminSummary;
          state?: RoomPublicState;
        };
        const savedRules = data.summary?.rules ?? data.state?.rules ?? rules;
        setDraftRulesByCode((prev) => ({ ...prev, [code]: { ...savedRules } }));
        flashNotice(`Updated rules for ${code} live.`);
        await loadRooms();
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleInspect = async (code: string) => {
    setBusyCode(code);
    try {
      const cloudMatch = cloudRooms.find((r) => r.code === code);
      if (cloudMatch) {
        setInspectedRoom({
          code: cloudMatch.code,
          name: cloudMatch.name,
          createdAtMs: cloudMatch.updatedAtMs,
          updatedAtMs: cloudMatch.updatedAtMs,
          version: cloudMatch.version,
          rules: cloudMatch.rules,
          onlineCount: 1,
          members: [],
          worldBridgeCount: cloudMatch.worldBridgeCount,
          systemMergedCount: cloudMatch.systemMergedCount,
          systemMergedZoneKeys: cloudMatch.systemMergedZoneKeys,
          zones: cloudMatch.zones,
          portals: cloudMatch.portals,
          deletedZones: cloudMatch.deletedZones,
          deletedPortals: cloudMatch.deletedPortals,
        });
        return;
      }
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}/inspect`, {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { state: RoomPublicState };
        setInspectedRoom(data.state);
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleMergeToServer = async (code: string) => {
    setBusyCode(code);
    try {
      const cloudMatch = cloudRooms.find((r) => r.code === code);
      if (cloudMatch) {
        onMergeRoomIntoServer(cloudMatch.code, cloudMatch.name, cloudMatch.zones, cloudMatch.portals);
        flashNotice(`Merged "${cloudMatch.name}" (${cloudMatch.zones.length} maps) into Server Admin map.`);
        return;
      }
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}/merge-to-server`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          code: string;
          name: string;
          zones: MappedZone[];
          portals: PortalConnection[];
        };
        onMergeRoomIntoServer(data.code, data.name, data.zones, data.portals);
        flashNotice(`Merged "${data.name}" (${data.zones.length} maps) into Server Admin map.`);
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleSendHelp = async (code: string, count: number) => {
    setBusyCode(code);
    try {
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}/send-help`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          count,
          raiseLimitIfNeeded: raiseLimitOnHelp,
        }),
      });
      const data = (await res.json()) as {
        message?: string;
        error?: string;
        summary?: RoomAdminSummary;
        state?: RoomPublicState;
      };
      if (!res.ok) {
        flashNotice(data.error || 'Could not send connected help maps.');
        return;
      }
      if (data.summary) {
        setDraftRulesByCode((prev) => ({ ...prev, [code]: { ...data.summary!.rules } }));
      }
      if (data.state && inspectedRoom?.code === code) {
        setInspectedRoom(data.state);
      }
      flashNotice(data.message || `Sent help to ${code}.`);
      await loadRooms();
    } finally {
      setBusyCode(null);
    }
  };

  const handleResetRoom = async (code: string) => {
    setBusyCode(code);
    try {
      const isCloud = cloudRooms.some((r) => r.code === code);
      if (isCloud && onResetCloudRoom) {
        await onResetCloudRoom(code);
        flashNotice(`Reset cloud room ${code} back to empty.`);
        return;
      }
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}/reset`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) {
        flashNotice(`Reset room ${code} back to empty.`);
        await loadRooms();
        if (inspectedRoom?.code === code) {
          await handleInspect(code);
        }
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleDeleteRoom = async (code: string) => {
    setBusyCode(code);
    try {
      const isCloud = cloudRooms.some((r) => r.code === code);
      if (isCloud && onDeleteCloudRoom) {
        await onDeleteCloudRoom(code);
        flashNotice(`Closed cloud room ${code}.`);
        if (inspectedRoom?.code === code) setInspectedRoom(null);
        return;
      }
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        flashNotice(`Closed room ${code}.`);
        if (inspectedRoom?.code === code) setInspectedRoom(null);
        await loadRooms();
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleKickMemberAdmin = async (code: string, targetClientId: string, label: string) => {
    setBusyCode(code);
    try {
      const res = await fetch(`/api/rooms/admin/${encodeURIComponent(code)}/kick`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ targetClientId }),
      });
      if (res.ok) {
        flashNotice(`Removed ${label} from ${code}.`);
        await loadRooms();
      }
    } finally {
      setBusyCode(null);
    }
  };

  const handleCopy = async (txt: string, key: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  const publicPlayerOrigin = () =>
    typeof window !== 'undefined' ? window.location.origin : '';

  const clientLobbyLink = () =>
    publicPlayerOrigin() ? `${publicPlayerOrigin()}/?mode=room` : '/?mode=room';

  const roomShareLink = (code: string) =>
    publicPlayerOrigin()
      ? `${publicPlayerOrigin()}/?mode=room&room=${encodeURIComponent(code)}`
      : `/?mode=room&room=${encodeURIComponent(code)}`;

  const mergedCloudSummaries: RoomAdminSummary[] = cloudRooms.map((cr) => ({
    code: cr.code,
    name: cr.name,
    createdAtMs: cr.updatedAtMs,
    updatedAtMs: cr.updatedAtMs,
    lastActivityAtMs: cr.updatedAtMs,
    version: cr.version,
    rules: cr.rules,
    onlineCount: 0,
    members: [],
    zoneCount: cr.zoneCount,
    portalCount: cr.portalCount,
    worldBridgeCount: cr.worldBridgeCount,
    systemMergedCount: cr.systemMergedCount,
    homeZoneName: cr.homeZoneName || null,
    zoneNames: cr.zones.map((z) => z.name).slice(0, 60),
    ephemeral: false,
  }));
  const cloudCodeSet = new Set(cloudRooms.map((r) => r.code));
  const allCombinedRooms: RoomAdminSummary[] = [
    ...mergedCloudSummaries,
    ...rooms.filter((r) => !cloudCodeSet.has(r.code)),
  ];
  const normalizedQuery = roomSearchQuery.trim().toLowerCase();
  const combinedRooms: RoomAdminSummary[] = allCombinedRooms
    .filter((r) => {
      if (!normalizedQuery) return true;
      return (
        r.name.toLowerCase().includes(normalizedQuery) ||
        r.code.toLowerCase().includes(normalizedQuery) ||
        (r.homeZoneName ?? '').toLowerCase().includes(normalizedQuery)
      );
    })
    .sort((a, b) => {
      if (roomSortBy === 'name') return a.name.localeCompare(b.name);
      if (roomSortBy === 'zones') return b.zoneCount - a.zoneCount || b.updatedAtMs - a.updatedAtMs;
      if (roomSortBy === 'players') return b.onlineCount - a.onlineCount || b.updatedAtMs - a.updatedAtMs;
      if (roomSortBy === 'version') return b.version - a.version || b.updatedAtMs - a.updatedAtMs;
      return b.updatedAtMs - a.updatedAtMs;
    });
  const totalOnline = allCombinedRooms.reduce((acc, r) => acc + r.onlineCount, 0);
  const combinedLogs: ServerLogEntry[] = [...cloudLogs, ...serverLogs]
    .filter((entry) => logScope === 'all' || entry.scope === logScope)
    .sort((a, b) => b.tsMs - a.tsMs || b.id - a.id)
    .slice(0, 150);

  const panelContent = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={
        embedded
          ? 'w-full h-full bg-[#0b1017] flex flex-col overflow-hidden text-white'
          : 'w-full max-w-4xl max-h-[92vh] bg-[#0b1017] border border-cyan-500/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white'
      }
    >
      <div className="flex items-center justify-between px-5 py-3.5 bg-slate-900 border-b border-slate-800 shrink-0 gap-3">
        <div>
          <h2 className="text-base font-extrabold text-white flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-300" />
            <span>Server Admin — Team Rooms Control</span>
            {adminReady && (
              <>
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-mono text-emerald-200">
                  {combinedRooms.length}/{maxRoomsCap} room{combinedRooms.length === 1 ? '' : 's'} · {totalOnline} client{totalOnline === 1 ? '' : 's'} on
                </span>
                <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                  All Auto
                </span>
              </>
            )}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Auto-cleans empty rooms, auto-connects to active teams, and auto-merges every jump
            straight into your Server Admin map.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {adminReady && (
            <>
              <button
                type="button"
                onClick={() => void handleCleanEmptyRooms()}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1 whitespace-nowrap"
                title="Remove any rooms with 0 connected players right now"
              >
                <Trash2 className="w-3.5 h-3.5 text-amber-300" />
                Clean Empty
              </button>
              <button
                type="button"
                onClick={() => setLogsOpen((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1 whitespace-nowrap ${
                  logsOpen
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                Logs
              </button>
              {onAdminSignedOut && (
                <button
                  type="button"
                  onClick={onAdminSignedOut}
                  className="px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-500/40 text-xs font-bold text-rose-100 flex items-center gap-1 whitespace-nowrap"
                  title="Sign out of Server Admin and return to the room lobby"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-300" />
                  Sign Out
                </button>
              )}
            </>
          )}
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <>
              {notice && (
                <div className="rounded-lg border border-emerald-400/50 bg-emerald-950/60 px-3.5 py-2 text-xs font-semibold text-emerald-100">
                  {notice}
                </div>
              )}

              {listError && (
                <div className="rounded-lg border border-red-500/50 bg-red-950/60 px-3.5 py-2 text-xs text-red-200">
                  {listError}
                </div>
              )}

              {/* Default Rules for Client-Created Rooms */}
              <form
                onSubmit={(e) => void handleSaveDefaultRules(e)}
                className="rounded-xl border border-slate-700/80 bg-slate-900/75 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                      Default Rules for Client-Created Rooms
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Rooms are created only from the player client side and auto-close when empty.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span>
                      Server merge pool:{' '}
                      <span className="font-mono text-white">{serverMapCount}</span> live map
                      {serverMapCount === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(clientLobbyLink(), 'client-lobby-link')}
                      className="px-2 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/45 text-[11px] font-bold text-cyan-200 flex items-center gap-1"
                    >
                      {copiedKey === 'client-lobby-link' ? (
                        <Check className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Link2 className="w-3 h-3" />
                      )}
                      {copiedKey === 'client-lobby-link' ? 'Copied!' : 'Copy Client Link'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end">
                  <div>
                    <label
                      className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                      title="Maximum players allowed online inside one room at the same time."
                    >
                      Max Players (1–{ROOM_RULE_LIMITS.maxPlayers.max})
                    </label>
                    <input
                      type="number"
                      min={ROOM_RULE_LIMITS.maxPlayers.min}
                      max={ROOM_RULE_LIMITS.maxPlayers.max}
                      value={newMaxPlayers}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewMaxPlayers(raw === '' ? 0 : Math.min(ROOM_RULE_LIMITS.maxPlayers.max, Math.max(0, Number(raw))));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                      title="Max permanent open-world shortcut links (Blackzone/Royal bridges) connecting separate Jump Groups in a room."
                    >
                      Max Bridges (0–{ROOM_RULE_LIMITS.maxWorldBridgeLinks.max})
                    </label>
                    <input
                      type="number"
                      min={ROOM_RULE_LIMITS.maxWorldBridgeLinks.min}
                      max={ROOM_RULE_LIMITS.maxWorldBridgeLinks.max}
                      value={newMaxBridges}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewMaxBridges(raw === '' ? 0 : Math.min(ROOM_RULE_LIMITS.maxWorldBridgeLinks.max, Math.max(0, Number(raw))));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                      title="Max total server maps a room can pull from the server pool using Sync Server Maps or Send Connected Help."
                    >
                      Max Merge (0–{ROOM_RULE_LIMITS.maxMergedMaps.max})
                    </label>
                    <input
                      type="number"
                      min={ROOM_RULE_LIMITS.maxMergedMaps.min}
                      max={ROOM_RULE_LIMITS.maxMergedMaps.max}
                      value={newMaxMerged}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewMaxMerged(raw === '' ? 0 : Math.min(ROOM_RULE_LIMITS.maxMergedMaps.max, Math.max(0, Number(raw))));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                      title="How many portal hops outward from a room's own scouted maps the server searches when pulling connected maps."
                    >
                      Max Jumps (1–{ROOM_RULE_LIMITS.maxMergeHops.max})
                    </label>
                    <input
                      type="number"
                      min={ROOM_RULE_LIMITS.maxMergeHops.min}
                      max={ROOM_RULE_LIMITS.maxMergeHops.max}
                      value={newMaxHops}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewMaxHops(raw === '' ? 0 : Math.min(ROOM_RULE_LIMITS.maxMergeHops.max, Math.max(0, Number(raw))));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[10px] font-bold uppercase text-slate-400 mb-1"
                      title="Max World Jump filter level shown in the client World menu (0 = hidden, 1–99 = cap hops, 100 = allows All)."
                    >
                      World Jumps (0–{ROOM_RULE_LIMITS.maxLiveWorldJumps.max})
                    </label>
                    <input
                      type="number"
                      min={ROOM_RULE_LIMITS.maxLiveWorldJumps.min}
                      max={ROOM_RULE_LIMITS.maxLiveWorldJumps.max}
                      value={newMaxWorldJumps}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewMaxWorldJumps(
                          raw === ''
                            ? 0
                            : Math.min(ROOM_RULE_LIMITS.maxLiveWorldJumps.max, Math.max(0, Number(raw)))
                        );
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={
                      savingDefaults ||
                      (!applyDefaultsToActive &&
                        newMaxPlayers === defaultRules.maxPlayers &&
                        newMaxBridges === defaultRules.maxWorldBridgeLinks &&
                        newMaxMerged === defaultRules.maxMergedMaps &&
                        newMaxHops === (defaultRules.maxMergeHops ?? 2) &&
                        newMaxWorldJumps === (defaultRules.maxLiveWorldJumps ?? 2) &&
                        newAllowMerge === defaultRules.allowSystemMergeHelp)
                    }
                    className="py-1.5 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-45"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {savingDefaults
                        ? 'Saving...'
                        : applyDefaultsToActive
                        ? 'Save & Apply Live'
                        : 'Save Defaults'}
                    </span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newAllowMerge}
                        onChange={(e) => setNewAllowMerge(e.target.checked)}
                        className="accent-cyan-400"
                      />
                      <span>Allow rule-limited System Merge Help</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-cyan-200">
                      <input
                        type="checkbox"
                        checked={applyDefaultsToActive}
                        onChange={(e) => setApplyDefaultsToActive(e.target.checked)}
                        className="accent-cyan-400"
                      />
                      <span>Also update all active rooms now</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setRulesGuideOpen((v) => !v)}
                      className="inline-flex items-center gap-1 text-slate-300 hover:text-cyan-200 font-semibold"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>{rulesGuideOpen ? 'Hide Guide' : 'Rule Guide'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadRooms()}
                      className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-semibold"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>
                </div>
                {rulesGuideOpen && (
                  <div className="pt-2.5 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px]">
                    <div className="rounded-lg bg-slate-950/80 border border-indigo-500/30 p-2.5 space-y-0.5">
                      <div className="font-bold text-indigo-200">
                        Max Jumps (1–{ROOM_RULE_LIMITS.maxMergeHops.max})
                      </div>
                      <p className="text-slate-300 leading-snug">
                        How many <strong className="text-white">portal hops</strong> away from a room&apos;s own scouted maps the server searches. <span className="text-slate-400">1 = direct neighbor only, 2 = 2 portals out.</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-950/80 border border-sky-500/30 p-2.5 space-y-0.5">
                      <div className="font-bold text-sky-200">
                        World Jumps (0–{ROOM_RULE_LIMITS.maxLiveWorldJumps.max})
                      </div>
                      <p className="text-slate-300 leading-snug">
                        Max <strong className="text-white">World menu</strong> filter level on the client side. <span className="text-slate-400">0 = hidden, 1–99 = cap hops, 100 = allows All.</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-950/80 border border-cyan-500/30 p-2.5 space-y-0.5">
                      <div className="font-bold text-cyan-200">
                        Max Merge (0–{ROOM_RULE_LIMITS.maxMergedMaps.max})
                      </div>
                      <p className="text-slate-300 leading-snug">
                        Total <strong className="text-white">server maps</strong> a room can pull in <span className="text-slate-400">automatically as players scout</span> or via <span className="text-slate-400">Send Connected Help</span>. <span className="text-slate-400">0 = scout-only room.</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-950/80 border border-teal-500/30 p-2.5 space-y-0.5">
                      <div className="font-bold text-teal-200">
                        Max Bridges (0–{ROOM_RULE_LIMITS.maxWorldBridgeLinks.max})
                      </div>
                      <p className="text-slate-300 leading-snug">
                        Max permanent <strong className="text-white">World Bridge</strong> links (open-world Blackzone/Royal shortcuts joining separate jump groups). <span className="text-slate-400">0 = Ava roads only.</span>
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-950/80 border border-emerald-500/30 p-2.5 space-y-0.5">
                      <div className="font-bold text-emerald-200">
                        Max Players (1–{ROOM_RULE_LIMITS.maxPlayers.max})
                      </div>
                      <p className="text-slate-300 leading-snug">
                        Maximum teammates allowed <strong className="text-white">online together</strong> in one room at the same time before extra joins are blocked.
                      </p>
                    </div>
                  </div>
                )}
              </form>

              {/* Inspected Team Drawer */}
              {inspectedRoom && (
                <div className="rounded-xl border border-indigo-400/50 bg-indigo-950/25 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-extrabold text-indigo-100 flex items-center gap-2">
                      <Eye className="w-4 h-4 text-indigo-300" />
                      <span>
                        Inspecting: {inspectedRoom.name}{' '}
                        <span className="font-mono text-xs text-emerald-300">
                          ({inspectedRoom.code})
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleMergeToServer(inspectedRoom.code)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                      >
                        <GitMerge className="w-3.5 h-3.5" />
                        Merge into Admin Map
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectedRoom(null)}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {inspectedRoom.zones.map((z) => (
                      <span
                        key={z.id}
                        className={`px-2 py-0.5 rounded border font-medium ${
                          z.isHome
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 font-bold'
                            : inspectedRoom.systemMergedZoneKeys.includes(
                                z.name.trim().toLowerCase().replace(/\s+/g, ' ')
                              )
                            ? 'bg-indigo-500/20 border-indigo-400/45 text-indigo-100'
                            : 'bg-slate-900 border-slate-700 text-slate-200'
                        }`}
                      >
                        {z.isHome ? '🏠 ' : ''}
                        {z.name}
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    {inspectedRoom.portals.length} link{inspectedRoom.portals.length === 1 ? '' : 's'}{' '}
                    · {inspectedRoom.worldBridgeCount}/{inspectedRoom.rules.maxWorldBridgeLinks}{' '}
                    World Bridges · {inspectedRoom.systemMergedCount}/
                    {inspectedRoom.rules.maxMergedMaps} System Merged
                  </div>
                </div>
              )}

              {/* Active Rooms Search & Sort Bar */}
              {allCombinedRooms.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={roomSearchQuery}
                    onChange={(e) => setRoomSearchQuery(e.target.value)}
                    placeholder="Search rooms by name, code, or home..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white"
                  />
                  <select
                    aria-label="Sort active rooms"
                    value={roomSortBy}
                    onChange={(e) =>
                      setRoomSortBy(
                        e.target.value as 'recent' | 'name' | 'zones' | 'players' | 'version'
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                  >
                    <option value="recent">Sort: Recent</option>
                    <option value="name">Sort: Name</option>
                    <option value="zones">Sort: Maps</option>
                    <option value="players">Sort: Players</option>
                    <option value="version">Sort: Version</option>
                  </select>
                  <span className="text-[11px] font-mono text-slate-400 px-1">
                    {combinedRooms.length}/{allCombinedRooms.length}
                  </span>
                </div>
              )}

              {/* Active Rooms List */}
              {combinedRooms.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-xs text-slate-400">
                  {allCombinedRooms.length > 0
                    ? 'No rooms match your search filter.'
                    : 'No active client rooms yet. Share the player link so users can create a room from the client side — rooms sync here live.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {combinedRooms.map((room) => {
                    const isCloudRoom = cloudCodeSet.has(room.code);
                    const draft = draftRulesByCode[room.code] ?? room.rules;
                    const dirty =
                      draft.maxPlayers !== room.rules.maxPlayers ||
                      draft.maxWorldBridgeLinks !== room.rules.maxWorldBridgeLinks ||
                      draft.maxMergedMaps !== room.rules.maxMergedMaps ||
                      (draft.maxMergeHops ?? 2) !== (room.rules.maxMergeHops ?? 2) ||
                      (draft.maxLiveWorldJumps ?? 2) !== (room.rules.maxLiveWorldJumps ?? 2) ||
                      draft.allowSystemMergeHelp !== room.rules.allowSystemMergeHelp ||
                      draft.locked !== room.rules.locked;
                    return (
                      <div
                        key={room.code}
                        className="rounded-xl border border-slate-700/80 bg-slate-900/65 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-extrabold text-white">{room.name}</span>
                              <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-emerald-300">
                                {room.code}
                              </span>
                              {room.hasPasscode && (
                                <span
                                  title="Protected with a room passcode"
                                  className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-bold text-amber-200 flex items-center gap-1"
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                  Passcode
                                </span>
                              )}
                              {isCloudRoom && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-[10px] font-bold text-cyan-200">
                                  Cloud Live
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleCopy(room.code, `c-${room.code}`)}
                                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-200 flex items-center gap-1"
                              >
                                {copiedKey === `c-${room.code}` ? (
                                  <Check className="w-3 h-3 text-emerald-300" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                Code
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopy(roomShareLink(room.code), `l-${room.code}`)
                                }
                                className="px-1.5 py-0.5 rounded bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/40 text-[10px] font-semibold text-cyan-200 flex items-center gap-1"
                              >
                                <Link2 className="w-3 h-3" />
                                {copiedKey === `l-${room.code}` ? 'Copied!' : 'Copy Link'}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 font-mono font-bold text-emerald-200 flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                {room.onlineCount}/{room.rules.maxPlayers} on
                              </span>
                              <span>
                                Home:{' '}
                                <strong className="text-amber-200">
                                  {room.homeZoneName || 'Unset'}
                                </strong>
                              </span>
                              <span>
                                {room.zoneCount} map{room.zoneCount === 1 ? '' : 's'} ·{' '}
                                {room.portalCount} link{room.portalCount === 1 ? '' : 's'}
                              </span>
                              <span className="font-mono text-teal-200">
                                Bridges {room.worldBridgeCount}/{room.rules.maxWorldBridgeLinks}
                              </span>
                              <span className="font-mono text-indigo-200">
                                Merge {room.systemMergedCount}/{room.rules.maxMergedMaps} ·{' '}
                                {room.rules.maxMergeHops ?? 2}j
                              </span>
                              <span className="font-mono text-sky-200">
                                {(room.rules.maxLiveWorldJumps ?? 2) <= 0
                                  ? 'WJ Off'
                                  : (room.rules.maxLiveWorldJumps ?? 2) >= 100
                                  ? 'WJ All'
                                  : `WJ ≤${room.rules.maxLiveWorldJumps ?? 2}`}
                              </span>
                              {room.ephemeral && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                                    room.emptySinceMs
                                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                      : 'bg-slate-800 border-slate-600 text-slate-300'
                                  }`}
                                  title="Client-created room automatically closes after all players disconnect (main server map data stays untouched)."
                                >
                                  {room.emptySinceMs ? 'Empty · closing soon' : 'Auto-close on empty'}
                                </span>
                              )}
                            </div>
                            {room.members.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {room.members.map((m) => (
                                  <span
                                    key={m.clientId}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700 text-[10px] text-slate-200"
                                  >
                                    <span>
                                      {m.callsign}
                                      {m.activeZoneName ? ` @ ${m.activeZoneName}` : ''}
                                    </span>
                                    {!isCloudRoom && (
                                      <button
                                        type="button"
                                        disabled={busyCode === room.code}
                                        onClick={() =>
                                          void handleKickMemberAdmin(room.code, m.clientId, m.callsign)
                                        }
                                        title={`Remove ${m.callsign} from ${room.code}`}
                                        className="text-rose-300 hover:text-rose-100 hover:bg-rose-900/70 rounded px-0.5 leading-none"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busyCode === room.code}
                              onClick={() => void handleInspect(room.code)}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-400/45 text-indigo-100 text-xs font-bold flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Inspect
                            </button>
                            <button
                              type="button"
                              disabled={busyCode === room.code}
                              onClick={() => void handleMergeToServer(room.code)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/45 text-emerald-100 text-xs font-bold flex items-center gap-1"
                            >
                              <GitMerge className="w-3.5 h-3.5" />
                              Merge to Admin
                            </button>
                            <button
                              type="button"
                              disabled={busyCode === room.code}
                              onClick={() => void handleResetRoom(room.code)}
                              title="Reset room maps to empty"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-amber-900/50 border border-slate-700 text-slate-200 hover:text-amber-200"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyCode === room.code}
                              onClick={() => void handleDeleteRoom(room.code)}
                              title="Close and delete room"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-900/60 border border-slate-700 text-slate-200 hover:text-red-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Rule Controls Row */}
                        <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center gap-3 text-[11px]">
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Max Players</span>
                            <input
                              type="number"
                              min={ROOM_RULE_LIMITS.maxPlayers.min}
                              max={ROOM_RULE_LIMITS.maxPlayers.max}
                              value={draft.maxPlayers}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setDraftRulesByCode((prev) => ({
                                  ...prev,
                                  [room.code]: {
                                    ...draft,
                                    maxPlayers: raw === '' ? 0 : Math.min(ROOM_RULE_LIMITS.maxPlayers.max, Math.max(0, Number(raw))),
                                  },
                                }));
                              }}
                              className="w-16 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Max Bridges</span>
                            <input
                              type="number"
                              min={ROOM_RULE_LIMITS.maxWorldBridgeLinks.min}
                              max={ROOM_RULE_LIMITS.maxWorldBridgeLinks.max}
                              value={draft.maxWorldBridgeLinks}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setDraftRulesByCode((prev) => ({
                                  ...prev,
                                  [room.code]: {
                                    ...draft,
                                    maxWorldBridgeLinks:
                                      raw === ''
                                        ? 0
                                        : Math.min(ROOM_RULE_LIMITS.maxWorldBridgeLinks.max, Math.max(0, Number(raw))),
                                  },
                                }));
                              }}
                              className="w-16 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Max Merge</span>
                            <input
                              type="number"
                              min={ROOM_RULE_LIMITS.maxMergedMaps.min}
                              max={ROOM_RULE_LIMITS.maxMergedMaps.max}
                              value={draft.maxMergedMaps}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setDraftRulesByCode((prev) => ({
                                  ...prev,
                                  [room.code]: {
                                    ...draft,
                                    maxMergedMaps:
                                      raw === ''
                                        ? 0
                                        : Math.min(ROOM_RULE_LIMITS.maxMergedMaps.max, Math.max(0, Number(raw))),
                                  },
                                }));
                              }}
                              className="w-16 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-slate-300">
                            <span>Max Jumps</span>
                            <input
                              type="number"
                              min={ROOM_RULE_LIMITS.maxMergeHops.min}
                              max={ROOM_RULE_LIMITS.maxMergeHops.max}
                              value={draft.maxMergeHops ?? 2}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setDraftRulesByCode((prev) => ({
                                  ...prev,
                                  [room.code]: {
                                    ...draft,
                                    maxMergeHops:
                                      raw === ''
                                        ? 0
                                        : Math.min(ROOM_RULE_LIMITS.maxMergeHops.max, Math.max(0, Number(raw))),
                                  },
                                }));
                              }}
                              className="w-16 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label
                            className="flex items-center gap-1.5 text-slate-300"
                            title="0 = hide World Jump menu on client, 1–99 = cap hops, 100 = allows All"
                          >
                            <span>World Jumps</span>
                            <input
                              type="number"
                              min={ROOM_RULE_LIMITS.maxLiveWorldJumps.min}
                              max={ROOM_RULE_LIMITS.maxLiveWorldJumps.max}
                              value={draft.maxLiveWorldJumps ?? 2}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setDraftRulesByCode((prev) => ({
                                  ...prev,
                                  [room.code]: {
                                    ...draft,
                                    maxLiveWorldJumps:
                                      raw === ''
                                        ? 0
                                        : Math.min(
                                            ROOM_RULE_LIMITS.maxLiveWorldJumps.max,
                                            Math.max(0, Number(raw))
                                          ),
                                  },
                                }));
                              }}
                              className="w-16 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-white"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.allowSystemMergeHelp}
                              onChange={(e) =>
                                setDraftRulesByCode((prev) => ({
                                  ...prev,
                                  [room.code]: {
                                    ...draft,
                                    allowSystemMergeHelp: e.target.checked,
                                  },
                                }))
                              }
                              className="accent-cyan-400"
                            />
                            <span>Merge Help</span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSaveRules(room.code, {
                                ...draft,
                                locked: !draft.locked,
                              })
                            }
                            className={`px-2 py-0.5 rounded border font-semibold flex items-center gap-1 ${
                              draft.locked
                                ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                                : 'bg-slate-800 border-slate-700 text-slate-300'
                            }`}
                          >
                            {draft.locked ? (
                              <>
                                <Lock className="w-3 h-3" /> Locked
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3" /> Open
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={!dirty || busyCode === room.code}
                            onClick={() => void handleSaveRules(room.code)}
                            className={`px-2.5 py-0.5 rounded font-bold transition-colors ${
                              dirty
                                ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                                : 'bg-slate-800 text-slate-500'
                            }`}
                          >
                            Save Rules
                          </button>
                        </div>

                        {/* Admin Push Connected Help Maps (+5 / +10 / +15) */}
                        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-indigo-200 mr-1">
                              Send Connected Help:
                            </span>
                            {[5, 10, 15].map((cnt) => (
                              <button
                                key={cnt}
                                type="button"
                                disabled={busyCode === room.code}
                                onClick={() => void handleSendHelp(room.code, cnt)}
                                className="px-2 py-0.5 rounded bg-indigo-600/30 hover:bg-indigo-500/50 border border-indigo-400/50 text-indigo-100 font-bold disabled:opacity-50"
                              >
                                +{cnt} Maps
                              </button>
                            ))}
                            <span className="text-slate-400 ml-1">
                              (Quota left:{' '}
                              <strong className="font-mono text-white">
                                {Math.max(0, room.rules.maxMergedMaps - room.systemMergedCount)}
                              </strong>
                              )
                            </span>
                          </div>
                          <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={raiseLimitOnHelp}
                              onChange={(e) => setRaiseLimitOnHelp(e.target.checked)}
                              className="accent-indigo-400"
                            />
                            <span>Raise limit if needed</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="rounded-xl border border-rose-500/35 bg-rose-950/15 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-rose-300" />
                    <span className="text-xs font-bold uppercase tracking-wider text-rose-200">
                      3-Strike Anti-Hijack Lockouts
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${
                        lockouts.length > 0
                          ? 'bg-rose-500/25 border-rose-400/55 text-rose-200'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {lockouts.length} restricted
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {lockouts.length > 0 && (
                      <button
                        type="button"
                        disabled={unlockBusy !== null}
                        onClick={() => void handleClearLockout()}
                        className="px-2 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-500/40 border border-emerald-400/50 text-[11px] font-bold text-emerald-100 disabled:opacity-50"
                      >
                        Unlock All
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void loadLockouts()}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>
                </div>
                {lockouts.length === 0 ? (
                  <div className="text-[11px] text-slate-400">
                    Active: every 3 bad room codes, hijack attempts, or wrong admin passwords triggers an escalating restriction timer (1m → 5m → 15m → 60m).
                  </div>
                ) : (
                  <div className="rounded-lg bg-[#05080d] border border-slate-800 divide-y divide-slate-800/80 text-[11px]">
                    {lockouts.map((entry) => {
                      const mm = String(Math.floor(entry.retryAfterSec / 60)).padStart(2, '0');
                      const ss = String(entry.retryAfterSec % 60).padStart(2, '0');
                      return (
                        <div
                          key={entry.key}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-mono font-bold text-rose-200">{entry.ip}</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300">
                              {entry.scope}
                            </span>
                            <span className="font-mono text-amber-300 font-bold">
                              {mm}:{ss} left
                            </span>
                            <span className="text-slate-400 truncate">
                              strike #{entry.strikes} ({entry.failedAttempts} bad tries) · {entry.lastReason}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={unlockBusy !== null}
                            onClick={() => void handleClearLockout(entry.key)}
                            className="px-2 py-0.5 rounded bg-emerald-600/25 hover:bg-emerald-500/45 border border-emerald-400/50 text-emerald-100 font-bold disabled:opacity-50 shrink-0"
                          >
                            Unlock
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-amber-300" />
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-200">
                      Restore Points &amp; Protection Rules
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                        mirrorRules.allowClientUpdates
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                      }`}
                    >
                      {mirrorRules.allowClientUpdates ? 'Auto-Merge ON' : 'Auto-Merge PAUSED'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={savingMirrorRules}
                      onClick={() =>
                        void handleSaveMirrorRules({
                          allowClientUpdates: !mirrorRules.allowClientUpdates,
                        })
                      }
                      className={`px-2 py-1 rounded-lg border text-[11px] font-bold disabled:opacity-50 ${
                        mirrorRules.allowClientUpdates
                          ? 'bg-amber-600/25 hover:bg-amber-500/40 border-amber-400/50 text-amber-100'
                          : 'bg-emerald-600/30 hover:bg-emerald-500/45 border-emerald-400/55 text-emerald-100'
                      }`}
                    >
                      {mirrorRules.allowClientUpdates ? 'Pause Client Merge' : 'Resume Client Merge'}
                    </button>
                    <button
                      type="button"
                      disabled={snapshotBusy === 'create'}
                      onClick={() => void handleSaveManualSnapshot()}
                      className="px-2.5 py-1 rounded-lg bg-cyan-600/25 hover:bg-cyan-500/40 border border-cyan-400/50 text-[11px] font-bold text-cyan-100 disabled:opacity-50"
                    >
                      {snapshotBusy === 'create' ? 'Saving...' : 'Save Snapshot'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadSnapshotsAndRules()}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mirrorRules.autoSnapshotOnChange}
                      onChange={(e) =>
                        setMirrorRules((prev) => ({
                          ...prev,
                          autoSnapshotOnChange: e.target.checked,
                        }))
                      }
                      className="accent-cyan-400"
                    />
                    <span>Auto-snapshot</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span>Max link hrs</span>
                    <input
                      type="number"
                      min={1}
                      max={72}
                      value={mirrorRules.maxPortalExpiryHours}
                      onChange={(e) =>
                        setMirrorRules((prev) => ({
                          ...prev,
                          maxPortalExpiryHours: Math.max(1, Math.min(72, Number(e.target.value) || 24)),
                        }))
                      }
                      className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-white"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span>Max links/map</span>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      value={mirrorRules.maxLinksPerZone}
                      onChange={(e) =>
                        setMirrorRules((prev) => ({
                          ...prev,
                          maxLinksPerZone: Math.max(1, Math.min(40, Number(e.target.value) || 12)),
                        }))
                      }
                      className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-white"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span>Shrink guard %</span>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={mirrorRules.protectMassShrinkPct}
                      onChange={(e) =>
                        setMirrorRules((prev) => ({
                          ...prev,
                          protectMassShrinkPct: Math.max(10, Math.min(100, Number(e.target.value) || 60)),
                        }))
                      }
                      className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-white"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span>Push limit /5s</span>
                    <input
                      type="number"
                      min={3}
                      max={120}
                      value={mirrorRules.rateLimitPushesPer5s}
                      onChange={(e) =>
                        setMirrorRules((prev) => ({
                          ...prev,
                          rateLimitPushesPer5s: Math.max(3, Math.min(120, Number(e.target.value) || 20)),
                        }))
                      }
                      className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-white"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={savingMirrorRules}
                    onClick={() => void handleSaveMirrorRules()}
                    className="ml-auto px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold disabled:opacity-50"
                  >
                    {savingMirrorRules ? 'Saving...' : 'Save Rules'}
                  </button>
                </div>

                <div className="max-h-40 overflow-y-auto rounded-lg bg-[#05080d] border border-slate-800 divide-y divide-slate-800/80 text-[11px]">
                  {snapshots.length === 0 ? (
                    <div className="px-3 py-2.5 text-slate-500">
                      No restore points yet — saved automatically before updates, resets, or manual snapshots.
                    </div>
                  ) : (
                    snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 hover:bg-slate-900/60"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono text-slate-500">
                            {new Date(snap.tsMs).toLocaleTimeString()}
                          </span>
                          <span className="font-mono font-bold text-amber-200">
                            v{snap.version}
                          </span>
                          <span className="text-slate-200 truncate">{snap.reason}</span>
                          <span className="font-mono text-slate-400">
                            {snap.zoneCount}m · {snap.portalCount}l
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={snapshotBusy !== null}
                          onClick={() => void handleRestoreSnapshot(snap)}
                          className="px-2 py-0.5 rounded bg-amber-600/25 hover:bg-amber-500/45 border border-amber-400/50 text-amber-100 font-bold disabled:opacity-50 shrink-0"
                        >
                          {snapshotBusy === snap.id ? 'Restoring...' : 'Restore'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {logsOpen && (
                <div className="rounded-xl border border-slate-700/80 bg-slate-950/90 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-cyan-300" />
                      <span className="text-xs font-bold uppercase tracking-wider text-cyan-200">
                        Server Logs
                      </span>
                      {serverMeta && (
                        <span className="text-[11px] font-mono text-slate-400">
                          boot {serverMeta.serverBootId} · up {serverMeta.uptimeSec}s · mirror v
                          {serverMeta.mirrorVersion} ({serverMeta.mirrorPeerCount} peers)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="Filter server logs by scope"
                        value={logScope}
                        onChange={(e) =>
                          setLogScope(
                            e.target.value as 'all' | 'server' | 'room' | 'sync' | 'auth' | 'security'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                      >
                        <option value="all">All events</option>
                        <option value="room">Rooms</option>
                        <option value="sync">Sync</option>
                        <option value="auth">Auth</option>
                        <option value="security">Security</option>
                        <option value="server">Server</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            combinedLogs
                              .slice()
                              .reverse()
                              .map(
                                (l) =>
                                  `${new Date(l.tsMs).toLocaleTimeString()} [${l.level.toUpperCase()}] [${l.scope}] ${l.message}`
                              )
                              .join('\n'),
                            'server-logs'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
                      >
                        {copiedKey === 'server-logs' ? (
                          <Check className="w-3 h-3 text-emerald-300" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedKey === 'server-logs' ? 'Copied!' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void loadLogs()}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClearCloudLogs?.();
                          void handleClearLogs();
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-red-950 border border-slate-700 hover:border-red-500/50 text-[11px] text-slate-200 hover:text-red-200"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-lg bg-[#05080d] border border-slate-800 p-2 font-mono text-[11px] space-y-1">
                    {combinedLogs.length === 0 ? (
                      <div className="text-slate-500 px-1 py-2">No log entries yet.</div>
                    ) : (
                      combinedLogs.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-start gap-2 px-1 py-0.5 rounded hover:bg-slate-900/70"
                        >
                          <span className="text-slate-500 shrink-0">
                            {new Date(entry.tsMs).toLocaleTimeString()}
                          </span>
                          <span
                            className={`shrink-0 font-bold uppercase ${
                              entry.level === 'error'
                                ? 'text-red-400'
                                : entry.level === 'warn'
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            {entry.level}
                          </span>
                          <span className="text-cyan-300 shrink-0">[{entry.scope}]</span>
                          <span className="text-slate-200 break-words">{entry.message}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
        </div>
      </div>
  );

  if (embedded) {
    return panelContent;
  }

  return (
    <div
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 pointer-events-auto"
    >
      {panelContent}
    </div>
  );
};
