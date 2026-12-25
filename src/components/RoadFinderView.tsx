import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Crown,
  MapPin,
  Navigation,
  Plus,
  Search,
} from 'lucide-react';
import {
  ALL_ALBION_MAPS,
  AVA_ROADS_CATALOG,
  deriveZoneKindFromDb,
  formatTierFromDb,
  getAlbionMapCounts,
} from '../data/avaRoadsCatalog';
import {
  evaluateZoneChestSummary,
  findBestRouteForFilter,
  findShortestRoadPath,
  formatShortDuration,
  getZoneFilterMatch,
  isWorldPortal,
  lookupAlbionMap,
  scoreZoneQueryMatch,
} from '../utils/avaDecoder';
import type {
  CatalogRoadEntry,
  GatheringFilterResource,
  HuntFilterMode,
  MappedZone,
  PathResult,
  PortalConnection,
  PortalSize,
  ZoneKind,
  ZoneTier,
} from '../types/ava';

interface RoadFinderViewProps {
  zones: MappedZone[];
  portals: PortalConnection[];
  nowMs: number;
  huntFilter: HuntFilterMode;
  resourceFilter: GatheringFilterResource;
  skipHostiles: boolean;
  onChangeHuntFilter: (mode: HuntFilterMode) => void;
  onChangeResourceFilter: (res: GatheringFilterResource) => void;
  onToggleSkipHostiles: () => void;
  onHighlightRoute: (route: PathResult) => void;
  onAddCatalogRoad: (entry: CatalogRoadEntry) => Promise<void>;
  onJumpToZone: (zoneId: string) => void;
}

type FinderCategoryFilter =
  | 'gold_chest'
  | 'green_chest'
  | 'gathering'
  | 'blackzone'
  | 'red'
  | 'yellow'
  | 'blue'
  | 'ava'
  | 'ALL';

function defaultCategoryFromHunt(h: HuntFilterMode): FinderCategoryFilter {
  if (h === 'green') return 'green_chest';
  if (h === 'gathering') return 'gathering';
  if (h === 'gold') return 'gold_chest';
  return 'ALL';
}

export const RoadFinderView: React.FC<RoadFinderViewProps> = ({
  zones,
  portals,
  nowMs,
  huntFilter,
  resourceFilter,
  skipHostiles,
  onChangeHuntFilter,
  onChangeResourceFilter,
  onToggleSkipHostiles,
  onHighlightRoute,
  onAddCatalogRoad,
  onJumpToZone,
}) => {
  const [fromZoneId, setFromZoneId] = useState<string>(zones[0]?.id ?? '');
  const [targetMode, setTargetMode] = useState<string>('best_filter');
  const [minPortalSize, setMinPortalSize] = useState<PortalSize | 0>(7);

  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | ZoneTier>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<FinderCategoryFilter>(() =>
    defaultCategoryFromHunt(huntFilter)
  );
  const [addingRoad, setAddingRoad] = useState<string | null>(null);

  const effectiveFromId = zones.some((z) => z.id === fromZoneId)
    ? fromZoneId
    : zones[0]?.id ?? '';

  const routeResult = useMemo(() => {
    if (!effectiveFromId) return null;
    if (targetMode === 'best_filter') {
      return findBestRouteForFilter(
        zones,
        portals,
        effectiveFromId,
        huntFilter,
        resourceFilter,
        skipHostiles,
        minPortalSize,
        nowMs
      );
    }
    return findShortestRoadPath(
      zones,
      portals,
      effectiveFromId,
      targetMode,
      minPortalSize,
      nowMs
    );
  }, [
    zones,
    portals,
    effectiveFromId,
    targetMode,
    huntFilter,
    resourceFilter,
    skipHostiles,
    minPortalSize,
    nowMs,
  ]);

  const mappedNamesSet = useMemo(
    () => new Set(zones.map((z) => z.name.toLowerCase())),
    [zones]
  );

  // Combined index covering all AlbionMaps roads, Blackzones, and Royal/Brecilien anchors
  const directoryEntries = useMemo(() => {
    const roadById = new Map(AVA_ROADS_CATALOG.map((r) => [r.mapID, r]));
    return ALL_ALBION_MAPS.map((m): CatalogRoadEntry => {
      const existingRoad = roadById.get(m.mapID);
      if (existingRoad) return existingRoad;
      const tier = formatTierFromDb(m);
      const kind: ZoneKind = deriveZoneKindFromDb(m);
      const counts = getAlbionMapCounts(m);
      const isBz = m.mapType === 'outlands';
      return {
        mapID: m.mapID,
        name: m.mapName,
        tier,
        mapType: m.mapType,
        zoneKind: kind,
        chestCountLabel: isBz ? 'Blackzone (Outlands)' : m.category || 'Royal / City',
        partySize: 'Any',
        resourceFocus: isBz ? `T${m.tier} Outlands` : m.category || 'Portal',
        mapShape: isBz ? 'BZ' : 'PORTAL',
        socketCount: m.socketCount ?? 0,
        largeSocketCount: m.largeSocketCount ?? 0,
        smallSocketCount: m.smallSocketCount ?? 0,
        knownFeatures: m.knownFeatures ?? [],
        counts,
        roadConnectionType: m.roadConnectionType,
        avgRespawnMins: 0,
        notes: isBz
          ? `Tier ${m.tier} Outlands Blackzone portal connection`
          : m.category || 'Overworld staging zone',
      };
    });
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim();
    return directoryEntries
      .map((entry) => {
        if (tierFilter !== 'ALL' && entry.tier !== tierFilter) return null;
        const c = entry.counts ?? getAlbionMapCounts(lookupAlbionMap(entry.name), entry.name);
        const isGold = c.largeGold > 0 || c.smallGold > 0 || entry.zoneKind === 'gold_chest';
        const resSum = c.fiber + c.ore + c.hide + c.wood + c.stone;

        if (categoryFilter === 'gold_chest' && !isGold) return null;
        if (categoryFilter === 'green_chest' && c.green === 0) return null;
        if (categoryFilter === 'gathering') {
          if (resourceFilter === 'fiber' && c.fiber === 0) return null;
          else if (resourceFilter === 'ore' && c.ore === 0) return null;
          else if (resourceFilter === 'hide' && c.hide === 0) return null;
          else if (resourceFilter === 'wood' && c.wood === 0) return null;
          else if (resourceFilter === 'stone' && c.stone === 0) return null;
          else if (resSum === 0) return null;
        }
        if (categoryFilter === 'blackzone' && entry.mapType !== 'outlands') return null;
        if (categoryFilter === 'red' && entry.mapType !== 'royalRed') return null;
        if (categoryFilter === 'yellow' && entry.mapType !== 'royalYellow') return null;
        if (categoryFilter === 'blue' && entry.mapType !== 'royalBlue') return null;
        if (categoryFilter === 'ava' && entry.mapType !== 'roads') return null;

        const queryScore = q ? scoreZoneQueryMatch(q, entry.name) : 1;
        if (q && queryScore <= 0 && !entry.notes.toLowerCase().includes(q.toLowerCase())) {
          return null;
        }
        const valueBoost =
          categoryFilter === 'green_chest'
            ? c.green * 10
            : categoryFilter === 'gathering'
            ? resSum * 5
            : c.largeGold * 10 + c.smallGold * 4;
        return { entry, score: queryScore * 100 + valueBoost };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.entry.name.localeCompare(b.entry.name);
      })
      .slice(0, 140)
      .map((x) => x.entry);
  }, [directoryEntries, searchQuery, tierFilter, categoryFilter, resourceFilter]);

  const handleAdd = async (entry: CatalogRoadEntry) => {
    setAddingRoad(entry.name);
    try {
      await onAddCatalogRoad(entry);
    } finally {
      setAddingRoad(null);
    }
  };

  const stats = useMemo(() => {
    let gold = 0;
    let green = 0;
    let gathering = 0;
    for (const e of AVA_ROADS_CATALOG) {
      const c = e.counts;
      if (!c) continue;
      if (c.largeGold > 0 || c.smallGold > 0) gold++;
      if (c.green > 0) green++;
      if (c.fiber + c.ore + c.hide + c.wood + c.stone > 0) gathering++;
    }
    return { gold, green, gathering };
  }, []);

  const mappedFilterMatches = useMemo(() => {
    const mode = huntFilter === 'all' ? 'gold' : huntFilter;
    return zones
      .map((z) => ({
        zone: z,
        match: getZoneFilterMatch(z, mode, resourceFilter),
      }))
      .filter((x) => x.match.matches)
      .sort((a, b) => b.match.score - a.match.score);
  }, [zones, huntFilter, resourceFilter]);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-8">
      <div className="border-b border-white/8 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100 tracking-tight">
            AlbionMaps Route Planner &amp; Zone Directory
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Filter-optimized best routes and verified Chest &amp; Gathering counts from{' '}
            <span className="text-amber-300 font-medium">albionmaps.com.br</span> across all{' '}
            {ALL_ALBION_MAPS.length} Albion maps.
          </p>
        </div>
        <div className="text-xs font-mono text-amber-300 tabular-nums">
          {stats.gold} Gold · {stats.green} Green · {stats.gathering} Gathering
        </div>
      </div>

      {/* Filter-Aware Best Route Planner */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Navigation className="w-4 h-4 text-amber-400" />
            Best Route for Active Run Filter
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-[#0b1017] border border-white/10 rounded-lg">
              {(
                [
                  { id: 'gold', label: 'Gold' },
                  { id: 'green', label: 'Green' },
                  { id: 'gathering', label: 'Gathering' },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onChangeHuntFilter(f.id);
                    setCategoryFilter(defaultCategoryFromHunt(f.id));
                    setTargetMode('best_filter');
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                    huntFilter === f.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleSkipHostiles}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors ${
                skipHostiles
                  ? 'bg-fuchsia-600/30 border-fuchsia-400 text-fuchsia-100'
                  : 'bg-[#0b1017] border-white/10 text-slate-300'
              }`}
            >
              {skipHostiles ? 'Skip PvP Hostiles: ON' : 'Skip PvP Hostiles: OFF'}
            </button>
          </div>
        </div>

        {huntFilter === 'gathering' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1">Resource Focus:</span>
            {(['all', 'fiber', 'ore', 'hide', 'wood', 'stone'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onChangeResourceFilter(r)}
                className={`px-2.5 py-1 text-xs rounded-md border capitalize transition-colors ${
                  resourceFilter === r
                    ? 'bg-teal-500 text-slate-950 border-teal-400 font-bold'
                    : 'bg-[#0b1017] border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Start From</label>
            <select
              value={effectiveFromId}
              onChange={(e) => setFromZoneId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#0b1017] border border-white/10 rounded-lg text-slate-100"
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} ({z.tier})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Destination</label>
            <select
              value={targetMode}
              onChange={(e) => setTargetMode(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#0b1017] border border-white/10 rounded-lg text-slate-100"
            >
              <option value="best_filter">
                Best {huntFilter.toUpperCase()} Route ({skipHostiles ? 'Safe' : 'Any'})
              </option>
              <option value="nearest_gold">Nearest Ready Golden Chest</option>
              {zones
                .filter((z) => z.id !== effectiveFromId)
                .map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.tier})
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Min Portal Slots</label>
            <select
              value={minPortalSize}
              onChange={(e) => setMinPortalSize(Number(e.target.value) as PortalSize | 0)}
              className="w-full px-3 py-2 text-sm bg-[#0b1017] border border-white/10 rounded-lg text-slate-100"
            >
              <option value={0}>All Gates (7 / 20)</option>
              <option value={7}>7-Slot Gate (Standard)</option>
              <option value={20}>20-Slot Raid Gate</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              disabled={!routeResult?.found}
              onClick={() => routeResult && onHighlightRoute(routeResult)}
              className="w-full py-2 px-4 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              Plot Route on Map
            </button>
          </div>
        </div>

        {/* Route Result Output */}
        {routeResult && (
          <div className="pt-4 border-t border-white/8">
            {routeResult.found ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <span className="font-semibold text-amber-300">
                    Target: {routeResult.targetZone?.name} ({routeResult.targetZone?.tier})
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{routeResult.totalHops} Hops</span>
                  {routeResult.bottleneckSize && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono">Bottleneck: {routeResult.bottleneckSize} slots</span>
                    </>
                  )}
                  {routeResult.soonestExpiryMs && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">
                        Soonest closing: {formatShortDuration(routeResult.soonestExpiryMs - nowMs)}
                      </span>
                    </>
                  )}
                  {routeResult.hasRedsOnRoute && (
                    <span className="px-2 py-0.5 rounded bg-fuchsia-600/80 text-white font-bold">
                      ⚔️ {routeResult.totalRedsOnRoute} PvP on route
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {routeResult.steps.map((step, idx) => (
                    <React.Fragment key={step.portal.id}>
                      {idx === 0 && (
                        <button
                          type="button"
                          onClick={() => onJumpToZone(step.fromZone.id)}
                          className="px-3 py-1.5 text-xs font-medium bg-[#0b1017] border border-white/10 rounded-lg text-slate-200 hover:border-amber-500/40"
                        >
                          {step.fromZone.name}
                        </button>
                      )}
                      <div className="flex items-center gap-1 text-[11px] font-mono text-amber-300 px-1.5">
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>
                          {isWorldPortal(step.portal)
                            ? '∞ World'
                            : `${step.portal.size}p (${formatShortDuration(step.portal.expiresAtMs - nowMs)})`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToZone(step.toZone.id)}
                        className={`px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors ${
                          step.toZone.zoneKind === 'gold_chest'
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                            : 'bg-[#0b1017] border-white/10 text-slate-200 hover:border-white/25'
                        }`}
                      >
                        {step.toZone.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-300/90">{routeResult.reason}</p>
            )}
          </div>
        )}
      </section>

      {/* Mapped Filter Targets Quick Summary */}
      {mappedFilterMatches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">
            Mapped Targets for {huntFilter.toUpperCase()} ({mappedFilterMatches.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {mappedFilterMatches.map(({ zone: z, match }) => {
              const db = lookupAlbionMap(z.name);
              const chestSummary = evaluateZoneChestSummary(z, nowMs, huntFilter);
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => onJumpToZone(z.id)}
                  className="text-left p-4 bg-[#131b26] border border-amber-500/25 hover:border-amber-500/60 rounded-xl transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-amber-200 flex items-center gap-1.5">
                      <Crown className="w-3.5 h-3.5 text-amber-400" />
                      {z.name}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      {z.tier}{db?.roadConnectionType ? ` · ${db.roadConnectionType}` : ''}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-amber-300/90">{match.label}</div>
                  <div className="text-xs text-slate-400 flex items-center gap-2">
                    {z.chestStatus === 'contested' ? (
                      <span className="text-fuchsia-300 font-semibold">PvP Contested</span>
                    ) : huntFilter === 'gathering' ? (
                      <span className="text-teal-300">Active Gathering Zone</span>
                    ) : chestSummary.openWindowCount > 0 ? (
                      <span className="text-emerald-300 font-semibold">
                        Window Open! ({chestSummary.openWindowCount})
                      </span>
                    ) : chestSummary.timedCount > 0 && chestSummary.soonestOpenAtMs ? (
                      <span className="text-amber-300">
                        Next opens in {formatShortDuration(chestSummary.soonestOpenAtMs - nowMs)}
                      </span>
                    ) : chestSummary.totalChests > 0 ? (
                      <span className="text-emerald-400">
                        Ready ({chestSummary.totalChests})
                      </span>
                    ) : (
                      <span className="text-teal-300">Active Road</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Full AlbionMaps Directory */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-white/8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name or 3+3 shorthand (e.g. feb opa, ava inc)..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-[#0b1017] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-[#0b1017] border border-white/8 rounded-lg">
              {(['ALL', 'T8', 'T6', 'T4', 'BZ'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTierFilter(t)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    tierFilter === t
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#0b1017] border border-white/8 rounded-lg">
              {(
                [
                  { id: 'gold_chest', label: 'Gold Chest', active: 'bg-amber-500/25 text-amber-200 border border-amber-400/60' },
                  { id: 'green_chest', label: 'Green Chest', active: 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/60' },
                  { id: 'gathering', label: 'Gathering', active: 'bg-teal-500/25 text-teal-200 border border-teal-400/60' },
                  { id: 'blackzone', label: 'Blackzone', active: 'bg-zinc-900 text-zinc-100 border border-zinc-400' },
                  { id: 'red', label: 'Red', active: 'bg-red-600/30 text-red-200 border border-red-400/60' },
                  { id: 'yellow', label: 'Yellow', active: 'bg-yellow-500/25 text-yellow-200 border border-yellow-400/60' },
                  { id: 'blue', label: 'Blue', active: 'bg-blue-600/30 text-blue-200 border border-blue-400/60' },
                  { id: 'ava', label: 'Ava Roads', active: 'bg-white/12 text-white' },
                  { id: 'ALL', label: 'All', active: 'bg-white/12 text-white' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setCategoryFilter(k.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === k.id ? k.active : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/8 bg-[#0d131b] text-xs text-slate-400">
                <th className="py-3 px-4 font-medium">Zone Name</th>
                <th className="py-3 px-3 font-medium">Tier</th>
                <th className="py-3 px-3 font-medium">Gold (L/S)</th>
                <th className="py-3 px-3 font-medium">Green</th>
                <th className="py-3 px-3 font-medium">Gathering</th>
                <th className="py-3 px-3 font-medium">Lore / Region</th>
                <th className="py-3 px-4 font-medium text-right">Map</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-xs">
              {filteredCatalog.map((entry) => {
                const isMapped = mappedNamesSet.has(entry.name.toLowerCase());
                const db = lookupAlbionMap(entry.name);
                const c = entry.counts ?? getAlbionMapCounts(db, entry.name);
                const isGold = c.largeGold > 0 || c.smallGold > 0;
                const gatherList: string[] = [];
                if (c.fiber > 0) gatherList.push(`Fib×${c.fiber}`);
                if (c.ore > 0) gatherList.push(`Ore×${c.ore}`);
                if (c.hide > 0) gatherList.push(`Hid×${c.hide}`);
                if (c.wood > 0) gatherList.push(`Wod×${c.wood}`);
                if (c.stone > 0) gatherList.push(`Stn×${c.stone}`);

                return (
                  <tr key={entry.mapID} className="hover:bg-white/[0.025] transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold whitespace-nowrap">
                      <span
                        className={
                          isGold
                            ? 'text-amber-300'
                            : entry.mapType === 'royalBlue'
                            ? 'text-blue-400'
                            : entry.mapType === 'royalYellow'
                            ? 'text-yellow-300'
                            : entry.mapType === 'royalRed'
                            ? 'text-red-400'
                            : entry.mapType === 'outlands'
                            ? 'text-zinc-200'
                            : entry.tier === 'Brecilien'
                            ? 'text-purple-300'
                            : 'text-slate-200'
                        }
                      >
                        {entry.name}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {entry.tier}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold whitespace-nowrap">
                      {isGold ? (
                        <span className="inline-flex items-center gap-1.5">
                          {c.largeGold > 0 && (
                            <span className="text-amber-300 font-extrabold">
                              {c.largeGold} Large
                            </span>
                          )}
                          {c.largeGold > 0 && c.smallGold > 0 && (
                            <span className="text-slate-600">·</span>
                          )}
                          {c.smallGold > 0 && (
                            <span className="text-yellow-200 font-semibold">
                              {c.smallGold} Small
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold whitespace-nowrap">
                      {c.green > 0 ? (
                        <span className="text-emerald-300">{c.green} Grn</span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-teal-200 whitespace-nowrap">
                      {gatherList.length > 0 ? gatherList.join(' ') : <span className="text-slate-600">—</span>}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {entry.roadConnectionType ? (
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] border ${
                            entry.roadConnectionType === 'BLACK'
                              ? 'bg-zinc-950 border-zinc-500 text-zinc-200'
                              : entry.roadConnectionType === 'BRECILIEN'
                              ? 'bg-purple-600/25 border-purple-400/60 text-purple-200'
                              : entry.roadConnectionType === 'ROYAL'
                              ? 'bg-sky-600/25 border-sky-400/60 text-sky-200'
                              : 'bg-slate-800 border-slate-600 text-slate-200'
                          }`}
                        >
                          {entry.roadConnectionType}
                        </span>
                      ) : entry.mapType === 'outlands' ? (
                        <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-500 text-zinc-200 font-semibold">
                          Blackzone
                        </span>
                      ) : entry.mapType === 'royalBlue' ? (
                        <span className="px-2 py-0.5 rounded bg-blue-600/25 border border-blue-400/60 text-blue-200 font-semibold">
                          Blue Zone
                        </span>
                      ) : entry.mapType === 'royalYellow' ? (
                        <span className="px-2 py-0.5 rounded bg-yellow-500/20 border border-yellow-400/60 text-yellow-200 font-semibold">
                          Yellow Zone
                        </span>
                      ) : entry.mapType === 'royalRed' ? (
                        <span className="px-2 py-0.5 rounded bg-red-600/25 border border-red-400/60 text-red-200 font-semibold">
                          Red Zone
                        </span>
                      ) : entry.tier === 'Brecilien' ? (
                        <span className="px-2 py-0.5 rounded bg-purple-600/25 border border-purple-400/60 text-purple-200 font-semibold">
                          Brecilien
                        </span>
                      ) : (
                        <span className="text-slate-300">Ava Link</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isMapped ? (
                        <button
                          type="button"
                          onClick={() => {
                            const found = zones.find(
                              (z) => z.name.toLowerCase() === entry.name.toLowerCase()
                            );
                            if (found) onJumpToZone(found.id);
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-emerald-300 bg-emerald-500/10 rounded-md inline-flex items-center gap-1"
                        >
                          <MapPin className="w-3 h-3" />
                          View
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={addingRoad === entry.name}
                          onClick={() => void handleAdd(entry)}
                          className="px-2.5 py-1 text-xs font-medium text-amber-300 border border-amber-500/30 hover:bg-amber-500/15 rounded-md inline-flex items-center gap-1 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          {addingRoad === entry.name ? 'Adding...' : 'Add'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredCatalog.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No zones match your search or filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
