import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Heart,
  Link2,
  Lock,
  LogOut,
  Plus,
  Shield,
  Sparkles,
  Sword,
  Terminal,
  Trash2,
  Undo2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { ROOM_ROLES, normalizeRoomRole, type RoomPublicState, type RoomRole } from '../types/rooms';
import {
  clearClientLogs,
  getClientLogs,
  subscribeClientLogs,
  type ClientLogEntry,
  type ClientLogScope,
} from '../utils/clientActivityLog';

const ROLE_META: Record<
  RoomRole,
  { label: RoomRole; activeClass: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  Sup: {
    label: 'Sup',
    activeClass: 'bg-amber-500/25 border-amber-400 text-amber-200 shadow-sm shadow-amber-500/20',
    badgeClass: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
    Icon: Sparkles,
  },
  DPS: {
    label: 'DPS',
    activeClass: 'bg-rose-500/25 border-rose-400 text-rose-200 shadow-sm shadow-rose-500/20',
    badgeClass: 'bg-rose-500/20 border-rose-400/50 text-rose-200',
    Icon: Sword,
  },
  Healer: {
    label: 'Healer',
    activeClass: 'bg-emerald-500/25 border-emerald-400 text-emerald-200 shadow-sm shadow-emerald-500/20',
    badgeClass: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
    Icon: Heart,
  },
  Tank: {
    label: 'Tank',
    activeClass: 'bg-sky-500/25 border-sky-400 text-sky-200 shadow-sm shadow-sky-500/20',
    badgeClass: 'bg-sky-500/20 border-sky-400/50 text-sky-200',
    Icon: Shield,
  },
};

interface RoomClientLobbyProps {
  initialCode?: string;
  defaultCallsign?: RoomRole;
  busy: boolean;
  error: string | null;
  lockUntilMs?: number;
  cloudUserEmail?: string | null;
  cloudAuthBusy?: boolean;
  onSignInCloud?: () => Promise<void>;
  onSignOutCloud?: () => Promise<void>;
  onCreateRoom: (roomName: string, callsign: string) => Promise<void>;
  onJoinRoom: (code: string, callsign: string) => Promise<void>;
  onClearError: () => void;
}

export const RoomClientLobby: React.FC<RoomClientLobbyProps> = ({
  initialCode = '',
  defaultCallsign = 'DPS',
  busy,
  error,
  lockUntilMs = 0,
  cloudUserEmail = null,
  cloudAuthBusy = false,
  onSignInCloud,
  onSignOutCloud,
  onCreateRoom,
  onJoinRoom,
  onClearError,
}) => {
  const [tab, setTab] = useState<'join' | 'create'>(initialCode ? 'join' : 'create');
  const [joinCode, setJoinCode] = useState(initialCode.toUpperCase());
  const [roomName, setRoomName] = useState('');
  const [callsign, setCallsign] = useState<RoomRole>(() => normalizeRoomRole(defaultCallsign));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const isMaskedSecret = joinCode.length > 24;

  useEffect(() => {
    if (!lockUntilMs || lockUntilMs <= Date.now()) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t >= lockUntilMs) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockUntilMs]);

  const lockRemainingSec = lockUntilMs > nowMs ? Math.ceil((lockUntilMs - nowMs) / 1000) : 0;
  const isRestricted = lockRemainingSec > 0;
  const lockTimerText = `${String(Math.floor(lockRemainingSec / 60)).padStart(2, '0')}:${String(lockRemainingSec % 60).padStart(2, '0')}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === 'join' && isRestricted) return;
    onClearError();
    const safeCallsign: RoomRole = normalizeRoomRole(callsign);
    if (tab === 'create') {
      await onCreateRoom(roomName.trim(), safeCallsign);
    } else {
      const submitted = joinCode.trim();
      if (submitted.length > 24) {
        setJoinCode('');
      }
      await onJoinRoom(submitted, safeCallsign);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const focusRoomCard = (nextTab: 'create' | 'join') => {
    setTab(nextTab);
    onClearError();
    scrollToSection('room-portal');
  };

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-[#060b14] text-slate-100">
      {/* Subtle atmospheric backdrop on the top hero */}
      <div className="relative overflow-hidden border-b border-slate-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-cover bg-right opacity-45"
          style={{ backgroundImage: 'url(/og-banner.jpg)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#060b14] via-[#060b14]/90 to-[#060b14]/65"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060b14] via-transparent to-[#060b14]/70"
        />

        {/* Top Website Header */}
        <header className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4 border-b border-slate-800/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icon.svg"
              alt="AurumRoad"
              className="w-8 h-8 rounded-lg shrink-0"
            />
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-display text-lg font-bold tracking-tight text-white">
                AurumRoad
              </span>
              <span className="hidden sm:inline text-xs text-slate-400 truncate">
                Avalonian Roads Mapper
              </span>
            </div>
          </div>

          <nav className="flex items-center gap-5 text-sm">
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="hidden sm:inline text-slate-300 hover:text-white transition-colors"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('safety')}
              className="hidden sm:inline text-slate-300 hover:text-white transition-colors"
            >
              Safety
            </button>
            <button
              type="button"
              onClick={() => focusRoomCard('join')}
              className="text-slate-200 hover:text-white font-medium transition-colors"
            >
              Join room
            </button>
            <button
              type="button"
              onClick={() => focusRoomCard('create')}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors"
            >
              Create room
            </button>
          </nav>
        </header>

        {/* Main Hero & Live Room Form */}
        <section
          id="room-portal"
          className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center"
        >
          {/* Left Editorial Column */}
          <div className="lg:col-span-7 space-y-6">
            <p className="text-sm font-medium text-amber-300">
              Community tool for Albion Online
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.08] max-w-xl">
              Avalonian Roads, mapped live with your squad.
            </h1>
            <p className="text-base text-slate-300 leading-relaxed max-w-xl">
              Chart portals, track golden chest respawn timers, and route your party safely in real time. Everything runs directly in your browser using private squad rooms.
            </p>

            <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-5 max-w-xl text-sm">
              <div className="space-y-1">
                <div className="font-semibold text-white">No game login</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Never asks for your Albion email, password, or account data.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-white">Zero downloads</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  No overlays, installers, or browser extensions needed.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-white">Private rooms</div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  12-character room codes with automatic cleanup when empty.
                </p>
              </div>
            </div>
          </div>

          {/* Right Room Portal Card */}
          <div className="lg:col-span-5">
            <div className="w-full max-w-md mx-auto lg:ml-auto lg:mr-0 rounded-2xl bg-[#0c1320]/95 border border-slate-700/80 shadow-2xl p-6 space-y-5 backdrop-blur-md">
              <div className="space-y-1">
                <h2 className="font-display text-xl font-bold text-white">
                  {tab === 'create' ? 'Create a squad room' : 'Join with a room code'}
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {tab === 'create'
                    ? 'Start a fresh map and share the generated code with your team.'
                    : 'Enter the room code shared by your squad leader to sync live.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setTab('create');
                    onClearError();
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'create'
                      ? 'bg-cyan-500 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Create room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('join');
                    onClearError();
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'join'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Join with code
                </button>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Squad role
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ROOM_ROLES.map((roleOption) => {
                      const { label, activeClass, Icon } = ROLE_META[roleOption];
                      const selected = callsign === roleOption;
                      return (
                        <button
                          key={roleOption}
                          type="button"
                          onClick={() => setCallsign(roleOption)}
                          className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl border text-xs font-semibold transition-colors ${
                            selected
                              ? activeClass
                              : 'bg-slate-900/90 border-slate-700/80 text-slate-400 hover:text-white hover:border-slate-500'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {tab === 'create' ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Team room name
                    </label>
                    <input
                      type="text"
                      maxLength={48}
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="e.g. Gold Squad Alpha"
                      className="w-full px-3 py-2.5 rounded-lg bg-slate-950/90 border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Room code
                    </label>
                    <input
                      type={isMaskedSecret ? 'password' : 'text'}
                      maxLength={1024}
                      autoComplete="off"
                      spellCheck={false}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value)}
                      placeholder="AVA-XXXXXXXXXXXX"
                      required
                      className={`w-full px-3 py-2.5 rounded-lg bg-slate-950/90 border border-slate-700 focus:border-emerald-400 focus:outline-none text-sm font-mono tracking-wider text-emerald-200 placeholder:text-slate-500 ${
                        isMaskedSecret ? '' : 'uppercase'
                      }`}
                    />
                  </div>
                )}

                {isRestricted && (
                  <div className="rounded-lg border border-amber-500/60 bg-amber-950/60 px-3 py-2.5 text-xs text-amber-100 font-medium flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span>Temporarily paused after repeated attempts</span>
                    </span>
                    <span className="font-mono text-sm font-bold text-amber-300 tabular-nums shrink-0">
                      {lockTimerText}
                    </span>
                  </div>
                )}

                {error && !isRestricted && (
                  <div className="rounded-lg border border-red-500/50 bg-red-950/60 px-3 py-2 text-xs text-red-200 font-medium">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || (tab === 'join' && (isRestricted || !joinCode.trim()))}
                  className={`w-full py-2.5 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                    tab === 'create'
                      ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                      : isRestricted
                      ? 'bg-amber-600/40 text-amber-100 cursor-not-allowed'
                      : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  }`}
                >
                  {tab === 'create' ? (
                    <Plus className="w-4 h-4" />
                  ) : isRestricted ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <Link2 className="w-4 h-4" />
                  )}
                  <span>
                    {busy
                      ? 'Connecting...'
                      : tab === 'create'
                      ? 'Create room and get code'
                      : isRestricted
                      ? `Wait ${lockTimerText}`
                      : 'Join squad room'}
                  </span>
                </button>
              </form>

              <p className="pt-3 border-t border-slate-800/80 text-xs text-slate-400 leading-relaxed">
                Rooms stay private to members with the code and automatically close when everyone disconnects.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* How It Works */}
      <section
        id="how-it-works"
        className="max-w-6xl mx-auto px-5 sm:px-8 py-14 border-b border-slate-800/70"
      >
        <div className="max-w-xl mb-8">
          <h2 className="font-display text-2xl font-bold text-white">
            How AurumRoad works
          </h2>
          <p className="text-sm text-slate-400 mt-1.5 leading-relaxed">
            Built for fast roaming sessions where nobody wants to install software or create an account just to track portals.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <div className="font-mono text-xs text-amber-300 tabular-nums">01</div>
            <h3 className="font-display text-lg font-semibold text-white">
              Open a private room
            </h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              Generate a unique 12-character room code in one click for fast, private squad access.
            </p>
          </div>
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <div className="font-mono text-xs text-amber-300 tabular-nums">02</div>
            <h3 className="font-display text-lg font-semibold text-white">
              Share with your party
            </h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              Send the code or invite link to your teammates. Everyone picks a role (Sup, DPS, Healer, Tank) and connects live.
            </p>
          </div>
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <div className="font-mono text-xs text-amber-300 tabular-nums">03</div>
            <h3 className="font-display text-lg font-semibold text-white">
              Map, time, and route
            </h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              Log Avalonian roads, chest respawn windows, hostile sightings, and portal expiry timers synced across every screen.
            </p>
          </div>
        </div>
      </section>

      {/* Safety & Privacy */}
      <section
        id="safety"
        className="max-w-6xl mx-auto px-5 sm:px-8 py-14 grid grid-cols-1 md:grid-cols-12 gap-8 items-start"
      >
        <div className="md:col-span-5 space-y-2">
          <h2 className="font-display text-2xl font-bold text-white">
            Safe to open in any browser
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            AurumRoad is strictly a companion map canvas. It never connects to your game client or asks for personal credentials.
          </p>
        </div>
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
          <div className="border-t border-slate-800 pt-3 space-y-1">
            <div className="font-semibold text-white">Encrypted HTTPS connection</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              All room updates are sent over standard HTTPS with secure session tokens.
            </p>
          </div>
          <div className="border-t border-slate-800 pt-3 space-y-1">
            <div className="font-semibold text-white">No Albion credentials</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              We never ask for your game login, email, Steam account, or payment information.
            </p>
          </div>
          <div className="border-t border-slate-800 pt-3 space-y-1">
            <div className="font-semibold text-white">Brute-force protection</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Rate limits and escalating cooldowns protect rooms from code guessing and unwanted joins.
            </p>
          </div>
          <div className="border-t border-slate-800 pt-3 space-y-1">
            <div className="font-semibold text-white">Automatic room cleanup</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Temporary squad rooms close automatically once everyone disconnects, and expired portals clear themselves.
            </p>
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="border-t border-slate-800/80 bg-[#050911]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <img src="/icon.svg" alt="" className="w-5 h-5 rounded" />
            <span className="font-semibold text-slate-200">AurumRoad</span>
            <span aria-hidden="true">·</span>
            <span>Avalonian Roads companion tool</span>
          </div>
          <div>
            Independent fan-made utility for Albion Online. Not affiliated with Sandbox Interactive.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface RoomClientBarProps {
  room: RoomPublicState;
  role: RoomRole;
  onChangeRole: (role: RoomRole) => void;
  liveStatus: 'connected' | 'reconnecting' | 'idle';
  isCreator: boolean;
  currentClientId: string;
  canUndo: boolean;
  onUndo: () => void;
  onKickMember: (targetClientId: string) => Promise<void>;
  onRequestResetRoom: () => void;
  onLeaveRoom: () => void;
}

export const RoomClientBar: React.FC<RoomClientBarProps> = ({
  room,
  role,
  onChangeRole,
  liveStatus,
  isCreator,
  currentClientId,
  canUndo,
  onUndo,
  onKickMember,
  onRequestResetRoom,
  onLeaveRoom,
}) => {
  const activeRoleMeta = ROLE_META[normalizeRoomRole(role)];
  const ActiveRoleIcon = activeRoleMeta.Icon;
  const [copiedMode, setCopiedMode] = useState<'none' | 'code' | 'link' | 'logs'>('none');
  const [logsOpen, setLogsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [kickBusyId, setKickBusyId] = useState<string | null>(null);
  const [logScope, setLogScope] = useState<'all' | ClientLogScope>('all');
  const [clientLogs, setClientLogs] = useState<ClientLogEntry[]>(() => getClientLogs());
  const barAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = barAnchorRef.current;
    const root = document.documentElement;
    const updateOffset = () => {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const offsetPx = Math.max(52, Math.ceil(rect.height + 10));
      root.style.setProperty('--room-bar-offset', `${offsetPx}px`);
    };
    updateOffset();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && el) {
      ro = new ResizeObserver(updateOffset);
      ro.observe(el);
    }
    window.addEventListener('resize', updateOffset);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateOffset);
      root.style.setProperty('--room-bar-offset', '0px');
    };
  }, [liveStatus, room.zones.length, room.rules.locked]);

  useEffect(() => {
    if (!membersOpen && !logsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMembersOpen(false);
        setLogsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [membersOpen, logsOpen]);

  useEffect(() => {
    setClientLogs(getClientLogs());
    return subscribeClientLogs(() => {
      setClientLogs(getClientLogs());
    });
  }, []);

  const copyText = async (txt: string, mode: 'code' | 'link' | 'logs') => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode('none'), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const publicOrigin =
    typeof window !== 'undefined' ? window.location.origin : '';
  const shareUrl = publicOrigin
    ? `${publicOrigin}/?mode=room&room=${encodeURIComponent(room.code)}`
    : `/?mode=room&room=${encodeURIComponent(room.code)}`;

  const mergeRemaining = Math.max(0, room.rules.maxMergedMaps - room.systemMergedCount);
  const bridgeFull = room.worldBridgeCount >= room.rules.maxWorldBridgeLinks;
  const mergeBlocked = !room.rules.allowSystemMergeHelp || mergeRemaining <= 0;
  const visibleLogs = (
    logScope === 'all' ? clientLogs : clientLogs.filter((l) => l.scope === logScope)
  )
    .slice(-100)
    .reverse();

  return (
    <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[45] max-w-[97vw] w-fit pointer-events-none">
      <div ref={barAnchorRef} className="flex flex-col items-center pointer-events-none">
      <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-slate-950/94 border border-cyan-500/45 shadow-2xl backdrop-blur-md text-xs text-white max-w-[97vw]">
        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-700/80">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              liveStatus === 'connected'
                ? 'bg-emerald-400 animate-pulse'
                : liveStatus === 'reconnecting'
                ? 'bg-amber-400'
                : 'bg-slate-500'
            }`}
          />
          <span className="font-extrabold text-cyan-200 max-w-[140px] truncate">{room.name}</span>
          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300 flex items-center gap-1">
            {room.hasPasscode && <Lock className="w-2.5 h-2.5 text-amber-300" aria-label="Passcode protected" />}
            {room.code}
          </span>
          <button
            type="button"
            onClick={() => void copyText(room.code, 'code')}
            title="Copy room code"
            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            {copiedMode === 'code' ? (
              <Check className="w-3.5 h-3.5 text-emerald-300" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void copyText(shareUrl, 'link')}
            title="Copy shareable room link"
            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-cyan-200 flex items-center gap-1"
          >
            <Link2 className="w-3 h-3" />
            <span>{copiedMode === 'link' ? 'Copied!' : 'Share'}</span>
          </button>
        </div>

        <label
          className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg border text-[11px] font-bold transition-colors ${activeRoleMeta.badgeClass}`}
          title="Switch your role"
        >
          <ActiveRoleIcon className="w-3 h-3 shrink-0" />
          <select
            aria-label="Your role"
            value={activeRoleMeta.label}
            onChange={(e) => onChangeRole(normalizeRoomRole(e.target.value))}
            className="bg-transparent text-inherit font-bold focus:outline-none cursor-pointer pr-0.5"
          >
            {ROOM_ROLES.map((r) => (
              <option key={r} value={r} className="bg-slate-900 text-white">
                {r}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() =>
            setMembersOpen((prev) => {
              const next = !prev;
              if (next) setLogsOpen(false);
              return next;
            })
          }
          className={`px-2 py-0.5 rounded-lg border font-mono text-[11px] font-bold flex items-center gap-1 transition-colors ${
            membersOpen
              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
              : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/40 text-emerald-200'
          }`}
          title="View connected teammates"
        >
          <Users className="w-3 h-3" />
          <span>
            {room.onlineCount}/{room.rules.maxPlayers}
          </span>
        </button>

        {room.rules.locked && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[10px] font-bold flex items-center gap-1">
            <Lock className="w-3 h-3" />
            Locked
          </span>
        )}

        <span
          className={`px-2 py-0.5 rounded-lg border font-mono text-[11px] font-bold ${
            bridgeFull
              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
              : 'bg-teal-500/15 border-teal-400/35 text-teal-200'
          }`}
          title="World Bridge links allowed by server rules"
        >
          Bridges {room.worldBridgeCount}/{room.rules.maxWorldBridgeLinks}
        </span>

        <span
          className={`px-2 py-0.5 rounded-lg border font-mono text-[11px] font-bold ${
            !room.rules.allowSystemMergeHelp
              ? 'bg-slate-800 border-slate-600 text-slate-400'
              : mergeBlocked
              ? 'bg-slate-800 border-slate-600 text-slate-300'
              : 'bg-indigo-500/15 border-indigo-400/35 text-indigo-200'
          }`}
          title={
            !room.rules.allowSystemMergeHelp
              ? 'Automatic server map merge is turned off for this room'
              : `Auto-merging connected server maps automatically (${room.systemMergedCount}/${room.rules.maxMergedMaps}) within ${room.rules.maxMergeHops} jump${room.rules.maxMergeHops === 1 ? '' : 's'} of your scouted roads`
          }
        >
          {!room.rules.allowSystemMergeHelp
            ? 'Auto Off'
            : `Auto ${room.systemMergedCount}/${room.rules.maxMergedMaps} · ${room.rules.maxMergeHops}j`}
        </span>

        <button
          type="button"
          onClick={() =>
            setLogsOpen((prev) => {
              const next = !prev;
              if (next) setMembersOpen(false);
              return next;
            })
          }
          title="View client activity logs"
          className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors ${
            logsOpen
              ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
          }`}
        >
          <Terminal className="w-3 h-3" />
          <span>Logs</span>
        </button>

        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo last map change in this room (Ctrl+Z)"
          className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 transition-colors disabled:opacity-40"
        >
          <Undo2 className="w-3 h-3" />
          <span>Undo</span>
        </button>

        {isCreator && (
          <button
            type="button"
            onClick={onRequestResetRoom}
            title="Clean all jumps in this room (room creator)"
            className="px-2 py-0.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-500/45 text-rose-200 text-[11px] font-bold flex items-center gap-1 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clean All</span>
          </button>
        )}

        <button
          type="button"
          onClick={onLeaveRoom}
          title="Leave team room"
          className="p-1 rounded-lg bg-slate-800 hover:bg-red-900/60 border border-slate-700 hover:border-red-500/50 text-slate-300 hover:text-red-200 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Offline / Empty Room Inline Banners */}
      {liveStatus === 'reconnecting' && (
        <div className="pointer-events-auto mt-1.5 mx-auto w-fit max-w-[92vw] px-3 py-1 rounded-full bg-amber-950/94 border border-amber-400/60 text-amber-100 text-[11px] font-semibold shadow-lg backdrop-blur-md flex items-center gap-1.5">
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Reconnecting to live room stream… changes will sync once back online.</span>
        </div>
      )}
      {liveStatus === 'connected' && room.zones.length === 0 && (
        <div className="pointer-events-auto mt-1.5 mx-auto w-fit max-w-[92vw] px-3 py-1 rounded-full bg-slate-900/94 border border-cyan-500/45 text-cyan-100 text-[11px] font-medium shadow-lg backdrop-blur-md">
          This room is empty — add or link a map to start scouting together.
        </div>
      )}
      </div>

      {membersOpen && (
        <div className="pointer-events-auto mt-2 mx-auto w-[min(360px,92vw)] rounded-xl bg-slate-950/96 border border-emerald-500/45 shadow-2xl backdrop-blur-md p-3 space-y-2 text-xs text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold uppercase tracking-wider text-emerald-200 text-[11px] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Connected Teammates ({room.onlineCount}/{room.rules.maxPlayers})
            </span>
            <button
              type="button"
              onClick={() => setMembersOpen(false)}
              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
              aria-label="Close teammates list"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          {room.members.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-1">No teammates connected yet.</div>
          ) : (
            <div className="space-y-1 max-h-44 overflow-y-auto">
              {room.members.map((m) => {
                const isSelf = m.clientId === currentClientId;
                const isMemberCreator = Boolean(room.creatorClientId && m.clientId === room.creatorClientId);
                return (
                  <div
                    key={m.clientId}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px]"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold text-white">{m.callsign}</span>
                      {isMemberCreator && (
                        <span className="ml-1 text-[9px] px-1 py-0 rounded bg-amber-500/20 text-amber-200 font-bold">
                          Creator
                        </span>
                      )}
                      {isSelf && <span className="ml-1 text-[10px] text-cyan-300">(you)</span>}
                      {m.activeZoneName && (
                        <span className="ml-1.5 text-slate-400">@ {m.activeZoneName}</span>
                      )}
                    </div>
                    {isCreator && !isSelf && (
                      <button
                        type="button"
                        disabled={kickBusyId === m.clientId}
                        onClick={async () => {
                          setKickBusyId(m.clientId);
                          try {
                            await onKickMember(m.clientId);
                          } finally {
                            setKickBusyId(null);
                          }
                        }}
                        title={`Remove ${m.callsign} from room`}
                        className="px-1.5 py-0.5 rounded bg-rose-950/90 hover:bg-rose-800 border border-rose-500/50 text-rose-200 text-[10px] font-bold shrink-0 disabled:opacity-50"
                      >
                        {kickBusyId === m.clientId ? '...' : 'Kick'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {logsOpen && (
        <div className="pointer-events-auto mt-2 mx-auto w-[min(680px,94vw)] rounded-xl bg-slate-950/96 border border-cyan-500/45 shadow-2xl backdrop-blur-md p-3 space-y-2 text-xs text-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-cyan-300" />
              <span className="font-bold uppercase tracking-wider text-cyan-200 text-[11px]">
                Client Activity Logs
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {room.code} · {liveStatus} · v{room.version}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Filter client logs by scope"
                value={logScope}
                onChange={(e) => setLogScope(e.target.value as 'all' | ClientLogScope)}
                className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
              >
                <option value="all">All</option>
                <option value="room">Room</option>
                <option value="sync">Sync</option>
                <option value="map">Map</option>
                <option value="session">Session</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    visibleLogs
                      .slice()
                      .reverse()
                      .map(
                        (l) =>
                          `${new Date(l.tsMs).toLocaleTimeString()} [${l.level.toUpperCase()}] [${l.scope}] ${l.message}`
                      )
                      .join('\n'),
                    'logs'
                  )
                }
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
              >
                {copiedMode === 'logs' ? (
                  <Check className="w-3 h-3 text-emerald-300" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedMode === 'logs' ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => clearClientLogs()}
                title="Clear client logs"
                className="p-1 rounded bg-slate-800 hover:bg-red-950 border border-slate-700 hover:border-red-500/50 text-slate-300 hover:text-red-200"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setLogsOpen(false)}
                title="Close logs"
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto rounded-lg bg-[#05080d] border border-slate-800 p-2 font-mono text-[11px] space-y-1">
            {visibleLogs.length === 0 ? (
              <div className="text-slate-500 px-1 py-2">No client events yet.</div>
            ) : (
              visibleLogs.map((entry) => (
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
    </div>
  );
};
