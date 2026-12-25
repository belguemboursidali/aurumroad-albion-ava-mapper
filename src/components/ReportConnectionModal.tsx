import React, { useMemo, useState } from 'react';
import {
  ALL_ALBION_MAPS,
  deriveZoneKindFromDb,
  formatTierFromDb,
  getAlbionMapCounts,
} from '../data/avaRoadsCatalog';
import {
  canonicalZoneKey,
  decodeAvaRoadName,
  lookupAlbionMap,
  scoreZoneQueryMatch,
} from '../utils/avaDecoder';
import {
  buildMappedZoneMetaFromWorldNode,
  findWorldMapShortestPath,
  getWorldMapNeighbors,
  isWorldMapZoneName,
  WORLD_PORTAL_HANDLE,
} from '../utils/worldMapGraph';
import type { ZoneGroup } from '../utils/avaGroups';
import type {
  AlbionMapCounts,
  AlbionMapEntry,
  HuntFilterMode,
  MappedZone,
  PortalSize,
  RoadConnectionLore,
  ZoneFeatures,
  ZoneKind,
  ZoneTier,
} from '../types/ava';
import { RoadLoreBadge, TagTierBadge, TagZoneBadge } from './AvaIcons';

export interface ConnectionSubmitPayload {
  mode: 'link' | 'new_jump';
  fromZoneId: string;
  fromHandleId: string;
  // Used when mode === 'new_jump'
  jumpStartZoneName?: string;
  jumpStartZoneTier?: ZoneTier;
  jumpStartZoneKind?: ZoneKind;
  jumpStartZoneFeatures?: ZoneFeatures;
  jumpStartZoneNotes?: string;
  jumpStartIsHome?: boolean;
  // Optional destination zone (required in 'link', optional in 'new_jump')
  toZoneExistingId?: string;
  toZoneName: string;
  toZoneTier: ZoneTier;
  toZoneKind: ZoneKind;
  toZoneFeatures?: ZoneFeatures;
  toZoneNotes: string;
  toHandleId: string;
  targetX?: number;
  targetY?: number;
  portalSize: PortalSize;
  durationMinutes: number;
  isBidirectional: boolean;
  keepOpenForChain: boolean;
  isWorldGate?: boolean;
  intermediateNodes?: Array<{
    name: string;
    tier: ZoneTier;
    zoneKind: ZoneKind;
    notes: string;
  }>;
}

interface ReportConnectionModalProps {
  isOpen: boolean;
  zones: MappedZone[];
  zoneToGroup: Map<string, ZoneGroup>;
  activeHuntFilter?: HuntFilterMode;
  initialMode?: 'link' | 'new_jump';
  initialFromZoneId?: string;
  initialTargetPos?: { x: number; y: number } | null;
  onClose: () => void;
  onSubmitConnection: (payload: ConnectionSubmitPayload) => Promise<string | null>;
}

type ZoneTypeFilter =
  | 'all'
  | 'gold'
  | 'green'
  | 'gathering'
  | 'blackzone'
  | 'red'
  | 'yellow'
  | 'blue'
  | 'ava';

interface DropdownOption {
  key: string;
  existingZone?: MappedZone;
  groupLabel?: string;
  groupDot?: string;
  name: string;
  tier: ZoneTier;
  mapType: AlbionMapEntry['mapType'];
  category?: string;
  mapShape?: string;
  roadConnectionType?: RoadConnectionLore;
  isGold: boolean;
  counts: AlbionMapCounts;
  isMapped: boolean;
}

function getInitialTypeFilter(hunt?: HuntFilterMode): ZoneTypeFilter {
  if (hunt === 'gold') return 'all';
  if (hunt === 'green') return 'green';
  if (hunt === 'gathering') return 'gathering';
  return 'all';
}

export const ReportConnectionModal: React.FC<ReportConnectionModalProps> = ({
  isOpen,
  zones,
  zoneToGroup,
  activeHuntFilter,
  initialMode = 'link',
  initialFromZoneId,
  initialTargetPos,
  onClose,
  onSubmitConnection,
}) => {
  const [mode, setMode] = useState<'link' | 'new_jump'>(
    zones.length === 0 ? 'new_jump' : initialMode
  );
  const [fromZoneId, setFromZoneId] = useState<string>(
    initialFromZoneId || zones[0]?.id || ''
  );

  // Used for New Jump entry zone
  const [jumpStartQuery, setJumpStartQuery] = useState('');
  const [jumpDropdownOpen, setJumpDropdownOpen] = useState(false);
  const [jumpStartIsHome, setJumpStartIsHome] = useState(true);

  // Used for To Zone
  const [zoneTypeFilter, setZoneTypeFilter] = useState<ZoneTypeFilter>(() =>
    getInitialTypeFilter(activeHuntFilter)
  );
  const [toQuery, setToQuery] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [chainedFromZone, setChainedFromZone] = useState<{
    id: string;
    name: string;
    tier: ZoneTier;
  } | null>(null);

  const [hoursStr, setHoursStr] = useState('4');
  const [minsStr, setMinsStr] = useState('00');
  const [portalSize, setPortalSize] = useState<PortalSize>(7);
  const [isBidirectional, setIsBidirectional] = useState(true);
  const [forceTimedAva, setForceTimedAva] = useState(false);
  const [autoBridgePath, setAutoBridgePath] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveFromId = useMemo(() => {
    if (zones.some((z) => z.id === fromZoneId)) return fromZoneId;
    if (chainedFromZone && chainedFromZone.id === fromZoneId) return fromZoneId;
    return zones[0]?.id || '';
  }, [zones, fromZoneId, chainedFromZone]);

  const effectiveFromZone = useMemo(() => {
    if (mode !== 'link') return undefined;
    return (
      zones.find((z) => z.id === effectiveFromId) ??
      (chainedFromZone && chainedFromZone.id === effectiveFromId
        ? ({ id: chainedFromZone.id, name: chainedFromZone.name, tier: chainedFromZone.tier } as MappedZone)
        : undefined)
    );
  }, [mode, zones, effectiveFromId, chainedFromZone]);

  const effectiveFromName =
    mode === 'link' ? effectiveFromZone?.name ?? '' : jumpStartQuery.trim();

  const fromGroup = zoneToGroup.get(effectiveFromId);

  const buildDbOptions = (
    queryStr: string,
    excludeMapped: boolean,
    filterOverride?: ZoneTypeFilter
  ): DropdownOption[] => {
    const q = queryStr.trim();
    const mappedNames = new Set(zones.map((z) => z.name.toLowerCase()));
    const filter = filterOverride ?? zoneTypeFilter;

    return ALL_ALBION_MAPS.map((m) => {
      if (excludeMapped && mappedNames.has(m.mapName.toLowerCase())) return null;
      const counts = getAlbionMapCounts(m);
      const isGold = counts.largeGold > 0 || counts.smallGold > 0 || deriveZoneKindFromDb(m) === 'gold_chest';
      const totalRes = counts.fiber + counts.ore + counts.hide + counts.wood + counts.stone;

      if (filter === 'gold' && !isGold) return null;
      if (filter === 'green' && counts.green === 0) return null;
      if (filter === 'gathering' && totalRes === 0) return null;
      if (filter === 'blackzone' && m.mapType !== 'outlands') return null;
      if (filter === 'red' && m.mapType !== 'royalRed') return null;
      if (filter === 'yellow' && m.mapType !== 'royalYellow') return null;
      if (filter === 'blue' && m.mapType !== 'royalBlue') return null;
      if (filter === 'ava' && m.mapType !== 'roads') return null;

      if (!q) {
        if (filter === 'all') {
          const isFeatured =
            isGold ||
            m.mapType === 'outlands' ||
            m.mapType === 'other' ||
            m.mapType === 'royalRed' ||
            m.mapType === 'royalYellow' ||
            m.mapType === 'royalBlue' ||
            m.mapName.toLowerCase() === 'brecilien';
          if (!isFeatured) return null;
        }
        const priorityScore =
          filter === 'green'
            ? counts.green * 10
            : filter === 'gathering'
            ? totalRes * 5
            : isGold
            ? counts.largeGold * 10 + counts.smallGold * 4
            : 5;
        return { m, isGold, counts, score: priorityScore };
      }

      const score = scoreZoneQueryMatch(q, m.mapName);
      if (score <= 0) return null;
      return { m, isGold, counts, score };
    })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        if (a.score !== b.score) return b.score - a.score;
        if (a.isGold !== b.isGold) return a.isGold ? -1 : 1;
        return a.m.mapName.localeCompare(b.m.mapName);
      })
      .slice(0, 35)
      .map(({ m, isGold, counts }) => ({
        key: `db-${m.mapID}`,
        name: m.mapName,
        tier: formatTierFromDb(m),
        mapType: m.mapType,
        category: m.category,
        mapShape: m.mapShape,
        roadConnectionType: m.roadConnectionType,
        isGold,
        counts,
        isMapped: false,
      }));
  };

  const jumpStartOptions = useMemo(() => {
    return buildDbOptions(jumpStartQuery, false, 'all').slice(0, 25);
  }, [jumpStartQuery]);

  const matchingOptions = useMemo((): DropdownOption[] => {
    const q = toQuery.trim();
    const mappedMatches: DropdownOption[] = zones
      .filter((z) => mode === 'new_jump' || z.id !== effectiveFromId)
      .map((z) => {
        const db = lookupAlbionMap(z.name);
        const counts = getAlbionMapCounts(db, z.name);
        const grp = zoneToGroup.get(z.id);
        const score = q ? scoreZoneQueryMatch(q, z.name) : 1;
        return {
          key: `existing-${z.id}`,
          existingZone: z,
          groupLabel: grp?.label,
          groupDot: grp?.palette.dot,
          name: z.name,
          tier: z.tier,
          mapType: db?.mapType ?? 'roads',
          category: db?.category,
          mapShape: db?.mapShape,
          roadConnectionType: db?.roadConnectionType,
          isGold:
            z.zoneKind === 'gold_chest' ||
            counts.largeGold > 0 ||
            counts.smallGold > 0,
          counts,
          isMapped: true,
          score,
        };
      })
      .filter((opt) => {
        if (q && opt.score <= 0) return false;
        const totalRes =
          opt.counts.fiber +
          opt.counts.ore +
          opt.counts.hide +
          opt.counts.wood +
          opt.counts.stone;
        if (zoneTypeFilter === 'gold') return opt.isGold;
        if (zoneTypeFilter === 'green') return opt.counts.green > 0;
        if (zoneTypeFilter === 'gathering') return totalRes > 0;
        if (zoneTypeFilter === 'blackzone')
          return opt.mapType === 'outlands' || opt.tier === 'BZ';
        if (zoneTypeFilter === 'red') return opt.mapType === 'royalRed';
        if (zoneTypeFilter === 'yellow') return opt.mapType === 'royalYellow';
        if (zoneTypeFilter === 'blue') return opt.mapType === 'royalBlue';
        if (zoneTypeFilter === 'ava') return opt.mapType === 'roads';
        return true;
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);

    const dbMatches = buildDbOptions(toQuery, true);
    return [...mappedMatches, ...dbMatches];
  }, [toQuery, zones, effectiveFromId, zoneTypeFilter, mode, zoneToGroup]);

  // Detect whether current target matches an already-mapped zone (including cross-group merge)
  const detectedExistingTarget = useMemo(() => {
    if (selectedExistingId) {
      return zones.find(
        (z) => z.id === selectedExistingId && (mode === 'new_jump' || z.id !== effectiveFromId)
      );
    }
    const rawKey = canonicalZoneKey(toQuery);
    if (!rawKey) return undefined;
    return zones.find(
      (z) =>
        (mode === 'new_jump' || z.id !== effectiveFromId) &&
        canonicalZoneKey(z.name) === rawKey
    );
  }, [mode, selectedExistingId, toQuery, zones, effectiveFromId]);

  const detectedExistingJumpStart = useMemo(() => {
    if (mode !== 'new_jump') return undefined;
    const rawKey = canonicalZoneKey(jumpStartQuery);
    if (!rawKey) return undefined;
    return zones.find((z) => canonicalZoneKey(z.name) === rawKey);
  }, [mode, jumpStartQuery, zones]);

  const targetGroup = detectedExistingTarget
    ? zoneToGroup.get(detectedExistingTarget.id)
    : undefined;
  const jumpStartGroup = detectedExistingJumpStart
    ? zoneToGroup.get(detectedExistingJumpStart.id)
    : undefined;
  const willMergeGroups = Boolean(
    (mode === 'link' && fromGroup && targetGroup && fromGroup.id !== targetGroup.id) ||
      (mode === 'new_jump' && (targetGroup || jumpStartGroup))
  );

  const effectiveFromIsWorld = useMemo(
    () => Boolean(effectiveFromName && isWorldMapZoneName(effectiveFromName)),
    [effectiveFromName]
  );
  const effectiveToIsWorld = useMemo(
    () => Boolean(toQuery.trim() && isWorldMapZoneName(toQuery.trim())),
    [toQuery]
  );
  const isAutoWorldPair = effectiveFromIsWorld && effectiveToIsWorld;
  const isPermanentWorldLink = isAutoWorldPair && !forceTimedAva;

  const worldNeighbors = useMemo(() => {
    if (!effectiveFromName || !effectiveFromIsWorld) return [];
    const mappedByKey = new Map(zones.map((z) => [canonicalZoneKey(z.name), z]));
    return getWorldMapNeighbors(effectiveFromName).map((nb) => {
      const existing = mappedByKey.get(canonicalZoneKey(nb.name));
      const grp = existing ? zoneToGroup.get(existing.id) : undefined;
      return { node: nb, existing, grp };
    });
  }, [effectiveFromName, effectiveFromIsWorld, zones, zoneToGroup]);

  const worldBridgePath = useMemo(() => {
    if (!isPermanentWorldLink || !effectiveFromName || !toQuery.trim()) return null;
    const resolvedFrom = lookupAlbionMap(effectiveFromName)?.mapName ?? effectiveFromName;
    const resolvedTo = lookupAlbionMap(toQuery.trim())?.mapName ?? toQuery.trim();
    if (resolvedFrom.toLowerCase() === resolvedTo.toLowerCase()) return null;
    const path = findWorldMapShortestPath(resolvedFrom, resolvedTo, 6);
    if (!path.found || path.hops < 2) return null;
    const mappedKeys = new Set(zones.map((z) => canonicalZoneKey(z.name)));
    const intermediateNodes = path.nodes.slice(1, -1);
    const missingCount = intermediateNodes.filter(
      (n) => !mappedKeys.has(canonicalZoneKey(n.name))
    ).length;
    return { ...path, intermediateNodes, missingCount };
  }, [isPermanentWorldLink, effectiveFromName, toQuery, zones]);

  if (!isOpen) return null;

  const resolveZonePayload = (rawInput: string) => {
    const dbEntry = lookupAlbionMap(rawInput);
    const decoded = decodeAvaRoadName(rawInput);
    const kind = dbEntry ? deriveZoneKindFromDb(dbEntry) : decoded.zoneKind;
    const tier = dbEntry ? formatTierFromDb(dbEntry) : decoded.suggestedTier;
    const name = dbEntry ? dbEntry.mapName : decoded.normalizedName;
    const counts = getAlbionMapCounts(dbEntry, name);
    const features: ZoneFeatures = {
      treasuresYellowCount: counts.largeGold > 0 ? counts.largeGold : undefined,
      treasuresBlueCount: counts.blue > 0 ? counts.blue : undefined,
      treasuresGreenCount: counts.green > 0 ? counts.green : undefined,
      lastUpdatedAt: Date.now(),
    };
    return { name, tier, kind, features, notes: decoded.tacticalNotes };
  };

  const buildIntermediateMeta = () => {
    if (!isPermanentWorldLink || !autoBridgePath || !worldBridgePath) return undefined;
    return worldBridgePath.intermediateNodes.map((node) => {
      const meta = buildMappedZoneMetaFromWorldNode(node);
      return {
        name: meta.name,
        tier: meta.tier,
        zoneKind: meta.zoneKind,
        notes: meta.notes,
      };
    });
  };

  const handleSubmit = async (keepOpenForChain: boolean) => {
    const h = Math.max(0, Math.min(24, parseInt(hoursStr || '0', 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(minsStr || '0', 10) || 0));
    const mins = h * 60 + m;
    const needsLinkTimer = (mode === 'link' || Boolean(toQuery.trim())) && !isPermanentWorldLink;
    if (needsLinkTimer && (!mins || mins <= 0)) {
      setErrorMsg('Enter link hours and/or minutes (must be greater than 0).');
      return;
    }

    const intermediateNodes = buildIntermediateMeta();

    if (mode === 'new_jump') {
      const rawStart = jumpStartQuery.trim();
      if (!rawStart) {
        setErrorMsg('Enter a starting zone for this new jump group (e.g. Martlock, ava inc, feb opa).');
        return;
      }
      const startInfo = resolveZonePayload(rawStart);
      const rawTo = toQuery.trim();
      const existingTo = rawTo ? detectedExistingTarget ?? undefined : undefined;
      const toInfo = rawTo ? resolveZonePayload(rawTo) : null;

      setErrorMsg(null);
      setBusy(true);
      try {
        const createdZoneId = await onSubmitConnection({
          mode: 'new_jump',
          fromZoneId: '',
          fromHandleId: isPermanentWorldLink ? WORLD_PORTAL_HANDLE : 'center',
          jumpStartZoneName: startInfo.name,
          jumpStartZoneTier: startInfo.tier,
          jumpStartZoneKind: startInfo.kind,
          jumpStartZoneFeatures: startInfo.features,
          jumpStartZoneNotes: startInfo.notes,
          jumpStartIsHome,
          toZoneExistingId: existingTo?.id,
          toZoneName: existingTo ? existingTo.name : toInfo?.name ?? '',
          toZoneTier: existingTo ? existingTo.tier : toInfo?.tier ?? 'T6',
          toZoneKind: existingTo ? existingTo.zoneKind : toInfo?.kind ?? 'standard',
          toZoneFeatures: toInfo?.features,
          toZoneNotes: toInfo?.notes ?? '',
          toHandleId: isPermanentWorldLink ? WORLD_PORTAL_HANDLE : 'center',
          portalSize: isPermanentWorldLink ? 20 : portalSize,
          durationMinutes: isPermanentWorldLink ? 0 : mins > 0 ? mins : 240,
          isBidirectional: isPermanentWorldLink ? true : isBidirectional,
          keepOpenForChain,
          isWorldGate: isPermanentWorldLink,
          intermediateNodes,
        });

        if (keepOpenForChain && createdZoneId) {
          const nextName = existingTo ? existingTo.name : toInfo?.name || startInfo.name;
          const nextTier = existingTo ? existingTo.tier : toInfo?.tier || startInfo.tier;
          setMode('link');
          setChainedFromZone({ id: createdZoneId, name: nextName, tier: nextTier });
          setFromZoneId(createdZoneId);
          setJumpStartQuery('');
          setToQuery('');
          setSelectedExistingId(null);
          setForceTimedAva(false);
          setDropdownOpen(true);
        } else {
          onClose();
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to create jump group.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // Standard 'link' mode (Extend or Merge Groups)
    const rawName = toQuery.trim();
    if (!rawName) {
      setErrorMsg('Type a zone name or 3+3 shorthand (e.g. feb opa, ava inc).');
      return;
    }

    setErrorMsg(null);
    setBusy(true);
    try {
      const existing = detectedExistingTarget;
      const resolved = resolveZonePayload(rawName);

      const newZoneId = await onSubmitConnection({
        mode: 'link',
        fromZoneId: effectiveFromId,
        fromHandleId: isPermanentWorldLink ? WORLD_PORTAL_HANDLE : 'center',
        toZoneExistingId: existing?.id,
        toZoneName: existing ? existing.name : resolved.name,
        toZoneTier: existing ? existing.tier : resolved.tier,
        toZoneKind: existing ? existing.zoneKind : resolved.kind,
        toZoneFeatures: resolved.features,
        toZoneNotes: resolved.notes,
        toHandleId: isPermanentWorldLink ? WORLD_PORTAL_HANDLE : 'center',
        targetX: initialTargetPos?.x,
        targetY: initialTargetPos?.y,
        portalSize: isPermanentWorldLink ? 20 : portalSize,
        durationMinutes: isPermanentWorldLink ? 0 : mins,
        isBidirectional: isPermanentWorldLink ? true : isBidirectional,
        keepOpenForChain,
        isWorldGate: isPermanentWorldLink,
        intermediateNodes,
      });

      if (keepOpenForChain && newZoneId) {
        setChainedFromZone({
          id: newZoneId,
          name: existing ? existing.name : resolved.name,
          tier: existing ? existing.tier : resolved.tier,
        });
        setFromZoneId(newZoneId);
        setToQuery('');
        setSelectedExistingId(null);
        setForceTimedAva(false);
        setDropdownOpen(true);
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create connection.');
    } finally {
      setBusy(false);
    }
  };

  const renderDropdownRow = (
    opt: DropdownOption,
    onPick: (opt: DropdownOption) => void
  ) => {
    const totalRes =
      opt.counts.fiber +
      opt.counts.ore +
      opt.counts.hide +
      opt.counts.wood +
      opt.counts.stone;
    return (
      <button
        key={opt.key}
        type="button"
        onMouseDown={(e) => {
          e.preventDefault();
          onPick(opt);
        }}
        className="w-full flex items-center gap-1.5 px-3 py-2 text-xs hover:bg-gray-800 border-b border-gray-800/70 last:border-0 text-left"
      >
        <TagTierBadge tier={opt.tier} mapType={opt.mapType} />
        <span
          className={`truncate flex-1 font-medium ${
            opt.isGold
              ? 'text-amber-300'
              : opt.mapType === 'royalBlue'
              ? 'text-blue-300'
              : opt.mapType === 'royalYellow'
              ? 'text-yellow-300'
              : opt.mapType === 'royalRed'
              ? 'text-red-300'
              : opt.mapType === 'outlands'
              ? 'text-zinc-200'
              : 'text-white'
          }`}
        >
          {opt.name}
        </span>
        {(opt.counts.largeGold > 0 || opt.counts.smallGold > 0) && (
          <span className="text-[10px] font-mono text-amber-200 bg-amber-500/15 border border-amber-500/30 rounded px-1.5 py-0.5 shrink-0">
            {opt.counts.largeGold}L{opt.counts.smallGold > 0 ? `·${opt.counts.smallGold}S` : ''}
          </span>
        )}
        {opt.counts.green > 0 && zoneTypeFilter === 'green' && (
          <span className="text-[10px] font-mono text-emerald-200 bg-emerald-500/15 border border-emerald-500/30 rounded px-1.5 py-0.5 shrink-0">
            {opt.counts.green}G
          </span>
        )}
        {totalRes > 0 && zoneTypeFilter === 'gathering' && (
          <span className="text-[10px] font-mono text-teal-200 bg-teal-500/15 border border-teal-500/30 rounded px-1.5 py-0.5 shrink-0">
            {totalRes} Res
          </span>
        )}
        {opt.isMapped && opt.groupLabel && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded px-1.5 py-0.5 shrink-0">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: opt.groupDot ?? '#34d399' }}
            />
            {opt.groupLabel}
          </span>
        )}
        <RoadLoreBadge lore={opt.roadConnectionType} />
        <TagZoneBadge
          zoneName={opt.name}
          mapType={opt.mapType}
          category={opt.category}
          mapShape={opt.mapShape}
          isGoldChest={opt.isGold}
        />
      </button>
    );
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-gray-900 border border-gray-700 rounded-xl shadow-2xl p-4 text-white space-y-3 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-gray-800 pb-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              {mode === 'new_jump' ? 'Start New Jump Group' : 'Add Link & Timer'}
            </h2>
            <p className="text-[11px] text-gray-400">
              Links across groups merge automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="zone-button px-2 py-1 text-xs font-semibold"
          >
            ✕
          </button>
        </div>

        {/* Mode Switcher: Extend/Merge vs New Jump Group */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-gray-950 rounded-lg border border-gray-800">
          <button
            type="button"
            onClick={() => {
              setMode('link');
              setErrorMsg(null);
            }}
            className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
              mode === 'link'
                ? 'bg-blue-600 text-white shadow'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            Add Link / Merge
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('new_jump');
              setErrorMsg(null);
            }}
            className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
              mode === 'new_jump'
                ? 'bg-sky-500 text-slate-950 shadow'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            + New Jump (Group)
          </button>
        </div>

        {/* Mode 1: From Zone OR Mode 2: New Jump Starting Zone */}
        {mode === 'link' ? (
          <div>
            <label className="block text-[11px] text-gray-400 uppercase font-bold mb-1">
              From Zone {fromGroup ? `(${fromGroup.label})` : ''}
            </label>
            <select
              value={effectiveFromId}
              onChange={(e) => setFromZoneId(e.target.value)}
              className="w-full bg-gray-800 border border-gray-600 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-blue-400"
            >
              {chainedFromZone && !zones.some((z) => z.id === chainedFromZone.id) && (
                <option value={chainedFromZone.id}>
                  [New] {chainedFromZone.name} ({chainedFromZone.tier})
                </option>
              )}
              {zones.map((z) => {
                const grp = zoneToGroup.get(z.id);
                return (
                  <option key={z.id} value={z.id}>
                    [{grp?.label ?? 'Jump 1'}] {z.name} ({z.tier})
                  </option>
                );
              })}
            </select>
          </div>
        ) : (
          <div className="relative space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[11px] text-sky-300 uppercase font-bold">
                1. Starting Map
              </label>
              <button
                type="button"
                onClick={() => setJumpStartIsHome((v) => !v)}
                title="Make this new Jump Group the single Active Home (auto-switches from previous Home)"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold transition-colors ${
                  jumpStartIsHome
                    ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100'
                    : 'bg-gray-800 border-gray-600 text-gray-300 hover:text-white'
                }`}
              >
                <span>🏠</span>
                <span>{jumpStartIsHome ? 'Active Home: On' : 'Active Home: Off'}</span>
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={jumpStartQuery}
              onFocus={() => setJumpDropdownOpen(true)}
              onBlur={() => window.setTimeout(() => setJumpDropdownOpen(false), 160)}
              onChange={(e) => {
                setJumpStartQuery(e.target.value);
                setJumpDropdownOpen(true);
              }}
              placeholder="Tap city or type map (e.g. ava inc, feb opa)..."
              className="w-full bg-gray-800 border border-sky-500/60 focus:border-sky-400 rounded-lg px-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none"
            />
            <div className="flex flex-wrap gap-1">
              {['Brecilien', 'Martlock', 'Bridgewatch', 'Lymhurst', 'Fort Sterling', 'Thetford'].map(
                (city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => {
                      setJumpStartQuery(city);
                      setJumpDropdownOpen(false);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                      jumpStartQuery.toLowerCase() === city.toLowerCase()
                        ? 'bg-sky-500 border-sky-300 text-slate-950 font-bold'
                        : 'bg-gray-800/90 border-gray-700 text-gray-200 hover:border-sky-400 hover:text-white'
                    }`}
                  >
                    {city}
                  </button>
                )
              )}
            </div>
            {!toQuery.trim() && !jumpStartIsHome && (
              <div className="text-[11px] text-amber-300/90">
                Add a 2nd map below or turn 🏠 Active Home On so this 1-map jump stays kept.
              </div>
            )}
            {jumpDropdownOpen && jumpStartOptions.length > 0 && (
              <div className="absolute left-0 right-0 top-[62px] bg-gray-900 border border-gray-600 rounded-lg shadow-2xl max-h-48 overflow-y-auto z-50">
                {jumpStartOptions.map((opt) =>
                  renderDropdownRow(opt, (picked) => {
                    setJumpStartQuery(picked.name);
                    setJumpDropdownOpen(false);
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* Color & Hunt Filter Chips + To Zone */}
        <div className="relative space-y-1.5">
          <div className="flex flex-col gap-1.5">
            <label className="block text-[11px] text-gray-400 uppercase font-bold">
              {mode === 'new_jump'
                ? '2. First Road Inside (Optional)'
                : 'To Zone (3+3 Shorthand · AlbionMaps Truth)'}
            </label>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All', active: 'bg-white/20 border-white text-white' },
                  { id: 'gold', label: 'Gold', active: 'bg-amber-500/25 border-amber-400 text-amber-200' },
                  { id: 'green', label: 'Green', active: 'bg-emerald-500/25 border-emerald-400 text-emerald-200' },
                  { id: 'gathering', label: 'Gather', active: 'bg-teal-500/25 border-teal-400 text-teal-200' },
                  { id: 'blackzone', label: 'Black', active: 'bg-zinc-950 border-zinc-400 text-zinc-100' },
                  { id: 'red', label: 'Red', active: 'bg-red-600/30 border-red-400 text-red-200' },
                  { id: 'yellow', label: 'Yellow', active: 'bg-yellow-500/25 border-yellow-400 text-yellow-200' },
                  { id: 'blue', label: 'Blue', active: 'bg-blue-600/30 border-blue-400 text-blue-200' },
                  { id: 'ava', label: 'Ava', active: 'bg-slate-600/30 border-slate-400 text-slate-200' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setZoneTypeFilter(tab.id);
                    setDropdownOpen(true);
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                    zoneTypeFilter === tab.id
                      ? tab.active
                      : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {worldNeighbors.length > 0 && (
            <div className="rounded-lg border border-teal-500/35 bg-teal-950/25 px-2.5 py-1.5 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-teal-300 flex items-center justify-between">
                <span>🌍 1-Hop World Borders ({effectiveFromName})</span>
                <span className="text-teal-200/70 font-mono">∞ No Expiry</span>
              </div>
              <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                {worldNeighbors.map(({ node, existing, grp }) => {
                  const isPicked =
                    toQuery.trim().toLowerCase() === node.name.toLowerCase();
                  return (
                    <button
                      key={node.name}
                      type="button"
                      onClick={() => {
                        setToQuery(node.name);
                        setSelectedExistingId(existing?.id ?? null);
                        setDropdownOpen(false);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                        isPicked
                          ? 'bg-teal-400 border-white text-slate-950 font-bold'
                          : grp
                          ? 'bg-emerald-950/80 border-emerald-400/75 text-emerald-100 hover:bg-emerald-900'
                          : 'bg-gray-800/90 border-teal-500/35 text-gray-200 hover:border-teal-300 hover:text-white'
                      }`}
                    >
                      {grp && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: grp.palette.dot }}
                        />
                      )}
                      <span>{node.name}</span>
                      {grp && (
                        <span className="text-[9px] opacity-85 font-mono">
                          ({grp.label})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <input
            type="text"
            autoFocus={mode === 'link'}
            value={toQuery}
            onFocus={() => setDropdownOpen(true)}
            onBlur={() => window.setTimeout(() => setDropdownOpen(false), 160)}
            onChange={(e) => {
              setToQuery(e.target.value);
              setSelectedExistingId(null);
              setDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && dropdownOpen && matchingOptions.length > 0) {
                const exact = matchingOptions.find(
                  (o) => o.name.toLowerCase() === toQuery.trim().toLowerCase()
                );
                if (!exact) {
                  e.preventDefault();
                  const first = matchingOptions[0];
                  setToQuery(first.name);
                  setSelectedExistingId(first.existingZone?.id ?? null);
                  setDropdownOpen(false);
                }
              }
            }}
            placeholder={
              mode === 'new_jump'
                ? 'Optional first road (e.g. feb opa, cas ugu)...'
                : 'e.g. feb opa, ava inc, bow fel (Red), asp (Yellow)...'
            }
            className="w-full bg-gray-800 border border-gray-600 focus:border-amber-400 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none"
          />

          {dropdownOpen && matchingOptions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1 bg-gray-900 border border-gray-600 rounded-lg shadow-2xl max-h-52 overflow-y-auto z-50">
              {matchingOptions.map((opt) =>
                renderDropdownRow(opt, (picked) => {
                  setToQuery(picked.name);
                  setSelectedExistingId(picked.existingZone?.id ?? null);
                  setDropdownOpen(false);
                })
              )}
            </div>
          )}
        </div>

        {/* Auto-Merge Banner */}
        {willMergeGroups && (
          <div className="px-3 py-2 rounded-lg bg-emerald-950/75 border border-emerald-400/70 text-xs text-emerald-200 font-semibold flex items-center gap-2">
            <span>🔗</span>
            <span>
              {mode === 'link' && fromGroup && targetGroup ? (
                <>
                  Connects <b>{fromGroup.label}</b> ↔ <b>{targetGroup.label}</b> — both groups will merge automatically!
                </>
              ) : (
                <>
                  Connects directly into existing <b>{(targetGroup ?? jumpStartGroup)?.label}</b> — merges automatically!
                </>
              )}
            </span>
          </div>
        )}

        {/* Multi-Hop Far World Bridge Detection */}
        {worldBridgePath && (
          <div className="px-3 py-2 rounded-lg bg-teal-950/70 border border-teal-400/60 text-xs text-teal-100 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-teal-200">
                🌍 Far World Bridge ({worldBridgePath.hops} Jumps)
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-500/20 border border-teal-400/40">
                {worldBridgePath.missingCount} Missing Maps
              </span>
            </div>
            <div className="text-[11px] text-teal-100/90 font-mono leading-relaxed break-words">
              {worldBridgePath.pathNames.join(' → ')}
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-teal-200 cursor-pointer">
              <input
                type="checkbox"
                checked={autoBridgePath}
                onChange={(e) => setAutoBridgePath(e.target.checked)}
                className="rounded border-teal-500 bg-gray-800"
              />
              Auto-insert {worldBridgePath.intermediateNodes.length} intermediate World map
              {worldBridgePath.intermediateNodes.length === 1 ? '' : 's'} (∞ Bridge)
            </label>
          </div>
        )}

        {/* Permanent World Gate Info OR 2-Box Link Timer (H / M) & Gate Counter (7 / 20) */}
        {isPermanentWorldLink ? (
          <div className="rounded-xl border border-teal-400/50 bg-teal-950/45 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-teal-200 flex items-center gap-1.5">
                <span>∞ Permanent World Gate</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-500/20 border border-teal-400/40 text-teal-100">
                  No Expiry · Unlimited
                </span>
              </div>
              <div className="text-[11px] text-teal-200/80 mt-0.5">
                Open-World borders never expire and have no player cap.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setForceTimedAva(true)}
              className="text-[11px] underline text-slate-300 hover:text-white"
            >
              Use timed Ava portal
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {isAutoWorldPair && forceTimedAva && (
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-slate-800/85 border border-slate-700 text-[11px] text-slate-300">
                <span>Timed Ava portal override active</span>
                <button
                  type="button"
                  onClick={() => setForceTimedAva(false)}
                  className="text-teal-300 hover:text-teal-200 underline font-semibold"
                >
                  Use ∞ Permanent World Gate
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-gray-400 uppercase font-bold mb-1">
                  Link Timer (Hours &amp; Minutes)
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 flex items-center bg-gray-800 border border-gray-600 focus-within:border-blue-400 rounded-lg px-2.5 py-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={hoursStr}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        setHoursStr(e.target.value.replace(/\D/g, '').slice(0, 2))
                      }
                      placeholder="4"
                      className="w-full bg-transparent text-sm font-mono font-bold text-center text-white focus:outline-none"
                    />
                    <span className="text-xs font-bold text-gray-400 ml-1">h</span>
                  </div>
                  <span className="font-bold text-gray-500">:</span>
                  <div className="flex-1 flex items-center bg-gray-800 border border-gray-600 focus-within:border-blue-400 rounded-lg px-2.5 py-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={minsStr}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) =>
                        setMinsStr(e.target.value.replace(/\D/g, '').slice(0, 2))
                      }
                      placeholder="00"
                      className="w-full bg-transparent text-sm font-mono font-bold text-center text-white focus:outline-none"
                    />
                    <span className="text-xs font-bold text-gray-400 ml-1">m</span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-gray-400 uppercase font-bold mb-1">
                  Gate Counter
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([7, 20] as PortalSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setPortalSize(sz)}
                      className={`py-2 rounded-lg text-xs font-bold border transition-colors ${
                        portalSize === sz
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
                <label className="flex items-center gap-1.5 mt-2.5 text-[11px] text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBidirectional}
                    onChange={(e) => setIsBidirectional(e.target.checked)}
                    className="rounded border-gray-600 bg-gray-800"
                  />
                  Two-way link
                </label>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="px-3 py-2 rounded bg-red-950/80 border border-red-500/60 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center gap-2 pt-2 border-t border-gray-800">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(true)}
            className="flex-1 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-semibold text-gray-100 disabled:opacity-50"
          >
            {mode === 'new_jump' ? 'Create & Chain' : 'Add & More'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit(false)}
            className={`flex-1 py-2 rounded-lg text-xs font-bold disabled:opacity-50 ${
              willMergeGroups
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : mode === 'new_jump'
                ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                : 'bg-blue-600 hover:bg-blue-500 text-white'
            }`}
          >
            {busy
              ? 'Saving...'
              : willMergeGroups
              ? 'Link & Merge Groups'
              : mode === 'new_jump'
              ? 'Create Jump Group'
              : 'Add Link'}
          </button>
        </div>
      </div>
    </div>
  );
};
