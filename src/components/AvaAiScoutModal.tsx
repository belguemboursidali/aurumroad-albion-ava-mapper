import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, Send, AlertTriangle, Crown, MapPin, Loader2 } from 'lucide-react';
import { evaluateZoneChestSummary } from '../utils/avaDecoder';
import type {
  GatheringFilterResource,
  HuntFilterMode,
  MappedZone,
  PortalConnection,
} from '../types/ava';

interface AvaAiScoutModalProps {
  isOpen: boolean;
  zones: MappedZone[];
  portals: PortalConnection[];
  selectedZoneId: string | null;
  nowMs: number;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  skipHostiles: boolean;
  onClose: () => void;
  onJumpToZone: (zoneId: string) => void;
}

interface MatchedMapSummary {
  mapName: string;
  tier: number;
  mapType: string;
  mapShape?: string;
  socketCount?: number;
  largeSocketCount?: number;
  smallSocketCount?: number;
  albionMapsSummary?: string;
}

function buildQuickPrompts(
  huntFilter: HuntFilterMode,
  resourceFilter: GatheringFilterResource,
  skipHostiles: boolean
) {
  const safetyNote = skipHostiles
    ? 'Skip all PvP-flagged zones.'
    : 'Warn about any PvP-flagged zones.';

  if (huntFilter === 'green') {
    return [
      {
        label: 'Best Green Chest Route',
        prompt: `Analyze my mapped links strictly for Green Chest farming. Give the best route from my Home zone with exact Green Chest counts, portal slot limits, and link timers. ${safetyNote}`,
      },
      {
        label: 'Safe Solo Exits',
        prompt: `List safe Royal / Brecilien / Blackzone exits near my Green Chest zones with remaining portal timers. ${safetyNote}`,
      },
    ];
  }

  if (huntFilter === 'gathering') {
    const resLabel = resourceFilter === 'all' ? 'all resources' : resourceFilter;
    return [
      {
        label: `Best Gathering Route (${resLabel})`,
        prompt: `Analyze my mapped links strictly for Gathering (${resLabel}). Recommend the highest-node route from Home with exact Fiber/Ore/Hide/Wood/Stone node counts and portal timers. ${safetyNote}`,
      },
      {
        label: 'Safe Bank & Transport Path',
        prompt: `Find the safest return path to Brecilien or Royal cities for hauling gathered resources, checking portal slots and closing timers. ${safetyNote}`,
      },
    ];
  }

  return [
    {
      label: 'Best Golden Chest Route',
      prompt: `Analyze my mapped loop strictly for Golden Chests and give me the safest, highest-value route from Home, listing Large & Small Gold counts, 7-slot limits, and link timers. ${safetyNote}`,
    },
    {
      label: 'Blackzone & City Exits',
      prompt: `Show all active Blackzone (BZ), Brecilien, and Royal (Blue/Yellow/Red) links from my Golden Chest zones, calling out timers under 60m. ${safetyNote}`,
    },
    {
      label: '7-Man Gold Chest Comp',
      prompt: `Based on the tier and Golden Chests in my active zones, recommend an optimal 7-man Albion Online comp and rotation order.`,
    },
  ];
}

export const AvaAiScoutModal: React.FC<AvaAiScoutModalProps> = ({
  isOpen,
  zones,
  portals,
  selectedZoneId,
  nowMs,
  huntFilter,
  resourceFilter,
  skipHostiles,
  onClose,
  onJumpToZone,
}) => {
  const quickPrompts = useMemo(
    () => buildQuickPrompts(huntFilter, resourceFilter, skipHostiles),
    [huntFilter, resourceFilter, skipHostiles]
  );

  const [question, setQuestion] = useState(quickPrompts[0].prompt);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [matchedMaps, setMatchedMaps] = useState<MatchedMapSummary[]>([]);

  useEffect(() => {
    setQuestion(quickPrompts[0].prompt);
  }, [quickPrompts]);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) ?? null,
    [zones, selectedZoneId]
  );

  const zoneNameById = useMemo(
    () => new Map(zones.map((z) => [z.id, z.name])),
    [zones]
  );

  if (!isOpen) return null;

  const runQuery = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setErrorMsg(null);
    setQuestion(trimmed);

    try {
      const payload = {
        question: trimmed,
        focusZoneName: selectedZone?.name,
        huntFilter,
        resourceFilter,
        skipHostiles,
        zones: zones.map((z) => {
          const summary = evaluateZoneChestSummary(z, nowMs);
          return {
            name: z.name,
            tier: z.tier,
            zoneKind: z.zoneKind,
            chestStatus:
              summary.openWindowCount > 0
                ? 'window_open'
                : summary.timedCount > 0
                ? 'respawning'
                : z.chestStatus,
            chestRespawnMins:
              summary.soonestOpenAtMs && summary.soonestOpenAtMs > nowMs
                ? Math.ceil((summary.soonestOpenAtMs - nowMs) / 60000)
                : 0,
            redsCount: z.features?.reds ?? z.redsCount ?? 0,
            isHome: Boolean(z.isHome),
          };
        }),
        portals: portals
          .filter((p) => p.expiresAtMs === 0 || p.fromHandleId === 'world' || (p.expiresAtMs > nowMs && p.charges > 0))
          .map((p) => ({
            fromName: zoneNameById.get(p.fromZoneId) ?? p.fromZoneId,
            toName: zoneNameById.get(p.toZoneId) ?? p.toZoneId,
            size: p.size,
            charges: p.charges,
            minsLeft:
              p.expiresAtMs === 0 || p.fromHandleId === 'world'
                ? 99999
                : Math.max(0, Math.round((p.expiresAtMs - nowMs) / 60000)),
          })),
      };

      const res = await fetch('/api/ava-intel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        answer?: string;
        matchedMaps?: MatchedMapSummary[];
        error?: string;
      };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      setAnswer(data.answer);
      setMatchedMaps(Array.isArray(data.matchedMaps) ? data.matchedMaps : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach AI Road Scout.');
    } finally {
      setLoading(false);
    }
  };

  const filterLabel =
    huntFilter === 'gold'
      ? 'Golden Chest Mode'
      : huntFilter === 'green'
      ? 'Green Chest Mode'
      : huntFilter === 'gathering'
      ? `Gathering Mode (${resourceFilter})`
      : 'All Targets Mode';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 md:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-[#0b1017] border border-gray-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-gray-900 border-b border-gray-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Albion Ava AI Tactical Scout</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200">
                  {filterLabel}
                </span>
                {skipHostiles && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200">
                    Skip PvP
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-gray-400">
                Analyzes strictly for your active filter using {zones.length} mapped zones and AlbionMaps truth data
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="zone-button px-3 py-1 text-xs font-semibold"
          >
            Close ✕
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-5">
          {/* Quick Presets */}
          <div className="flex flex-wrap gap-2">
            {quickPrompts.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={loading}
                onClick={() => void runQuery(item.prompt)}
                className="px-3 py-1.5 rounded-lg bg-gray-800/80 hover:bg-gray-700 border border-gray-700 text-xs font-semibold text-amber-200 transition-colors disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Prompt Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runQuery(question);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about your active filter route, chest counts, or safe exits..."
              maxLength={800}
              className="flex-1 bg-gray-900 border border-gray-700 focus:border-amber-400 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              {loading ? 'Analyzing...' : 'Analyze'}
            </button>
          </form>

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-950/80 border border-red-500/60 text-xs text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div>{errorMsg}</div>
            </div>
          )}

          {/* Output Area */}
          {loading && (
            <div className="p-5 rounded-xl bg-gray-900/70 border border-gray-800 space-y-2.5 animate-pulse">
              <div className="h-3.5 bg-gray-800 rounded w-1/3" />
              <div className="h-3 bg-gray-800 rounded w-5/6" />
              <div className="h-3 bg-gray-800 rounded w-4/6" />
              <div className="h-3 bg-gray-800 rounded w-3/4" />
            </div>
          )}

          {!loading && answer && (
            <div className="space-y-4">
              <div className="p-5 rounded-xl bg-gray-900/80 border border-gray-700/80 text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                {answer}
              </div>

              {matchedMaps.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-gray-400">
                    Verified AlbionMaps Referenced
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {matchedMaps.map((m) => {
                      const mapped = zones.find(
                        (z) => z.name.toLowerCase() === m.mapName.toLowerCase()
                      );
                      return (
                        <div
                          key={m.mapName}
                          className="p-3 rounded-lg bg-gray-900 border border-gray-800 flex items-start justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-amber-300 flex items-center gap-1.5">
                              {m.mapName.toLowerCase().endsWith('un') && (
                                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              )}
                              <span>{m.mapName}</span>
                              <span className="text-gray-400 font-normal">
                                · T{m.tier}
                                {m.mapShape ? ` ${m.mapShape.toUpperCase()}` : ''}
                              </span>
                            </div>
                            {m.albionMapsSummary && (
                              <div className="text-gray-400 mt-1 line-clamp-2">
                                {m.albionMapsSummary}
                              </div>
                            )}
                          </div>
                          {mapped && (
                            <button
                              type="button"
                              onClick={() => {
                                onJumpToZone(mapped.id);
                                onClose();
                              }}
                              className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 border border-gray-700 text-[11px] text-white shrink-0 inline-flex items-center gap-1"
                            >
                              <MapPin className="w-3 h-3" />
                              Focus
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {!loading && !answer && !errorMsg && (
            <div className="p-6 rounded-xl bg-gray-900/40 border border-gray-800 text-center text-xs text-gray-400 space-y-2">
              <p>
                Click any quick preset above or type a question to analyze your active links strictly for{' '}
                <b className="text-amber-200">{filterLabel}</b>.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
