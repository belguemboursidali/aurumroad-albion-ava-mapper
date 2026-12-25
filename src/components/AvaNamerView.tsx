import React, { useMemo, useState } from 'react';
import { Plus, Search, Crown, Layers, CheckCircle2 } from 'lucide-react';
import { getGoldChestCounts } from '../data/avaRoadsCatalog';
import { decodeAvaRoadName, lookupAlbionMap } from '../utils/avaDecoder';
import type { DecodedAvaRoad } from '../types/ava';

interface AvaNamerViewProps {
  existingZoneNames: string[];
  onAddRoadToMap: (decoded: DecodedAvaRoad) => Promise<void>;
}

const SAMPLE_ROADS = [
  'feb opa',
  'fon opa',
  'seb oyo',
  'hur iea',
  'feb aca',
  'ava inc',
];

const SUFFIX_GUIDE = [
  { code: '-un', title: 'Golden Chest Map (1–2 Large Gold, 0–1 Small Gold)', tier: 'T4 / T8', highlight: true },
  { code: '-am / -los', title: 'Avalonian Link Corridor (connects to Ava / Blackzone)', tier: 'T4 / T6 / T8', highlight: false },
  { code: '3+3 Code', title: 'First 3 letters + Second 3 letters (e.g. feb opa -> Febites-Opavun)', tier: 'All 820 Maps', highlight: false },
  { code: 'Blackzone', title: 'Outlands Blackzone connection (e.g. ava inc -> Avalanche Incline)', tier: 'T5–T8 BZ', highlight: false },
];

export const AvaNamerView: React.FC<AvaNamerViewProps> = ({
  existingZoneNames,
  onAddRoadToMap,
}) => {
  const [singleInput, setSingleInput] = useState('feb opa');
  const [batchInput, setBatchInput] = useState(
    'feb opa\nfon opa\nseb oyo\nfeb aca\nava inc'
  );
  const [addingName, setAddingName] = useState<string | null>(null);

  const decoded = useMemo(() => decodeAvaRoadName(singleInput), [singleInput]);
  const singleCounts = useMemo(() => {
    const db = lookupAlbionMap(decoded.normalizedName || singleInput);
    return getGoldChestCounts(db, decoded.normalizedName);
  }, [decoded.normalizedName, singleInput]);

  const batchResults = useMemo(() => {
    const lines = batchInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const unique = Array.from(new Set(lines));
    return unique
      .map((line) => decodeAvaRoadName(line))
      .sort((a, b) => Number(b.isGoldenChest) - Number(a.isGoldenChest));
  }, [batchInput]);

  const existingLower = useMemo(
    () => new Set(existingZoneNames.map((n) => n.toLowerCase())),
    [existingZoneNames]
  );

  const handleAdd = async (item: DecodedAvaRoad) => {
    if (!item.normalizedName) return;
    setAddingName(item.normalizedName);
    try {
      await onAddRoadToMap(item);
    } finally {
      setAddingName(null);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/8 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100 tracking-tight">
            Ava Namer · 3+3 Shorthand &amp; Golden Chest Decoder
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Type any full name or 3+3 shorthand (<span className="font-mono text-amber-300">feb opa</span>, <span className="font-mono text-orange-300">ava inc</span>) to see Large &amp; Small Gold Chest counts or Blackzone links.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {SAMPLE_ROADS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setSingleInput(sample)}
              className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                singleInput.toLowerCase() === sample.toLowerCase()
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-[#131b26] border-white/10 text-slate-400 hover:text-slate-100'
              }`}
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      {/* Single Road Instant Decoder */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-[#131b26] border border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <label className="block text-xs font-medium text-slate-300">
              Decode Zone Name or 3+3 Shorthand
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={singleInput}
                onChange={(e) => setSingleInput(e.target.value)}
                placeholder="e.g. feb opa or Febites-Opavun"
                maxLength={80}
                className="w-full pl-10 pr-4 py-2.5 text-sm font-mono bg-[#0b1017] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Matches albionmaps shorthand (first 3 letters + second 3 letters) across all Ava Roads and Blackzone Outlands maps.
            </p>
          </div>

          <div className="pt-3 border-t border-white/8 flex items-center justify-between">
            <span className="text-xs text-slate-400">
              {existingLower.has(decoded.normalizedName.toLowerCase())
                ? 'Already mapped on canvas'
                : 'Ready to add to map'}
            </span>
            <button
              type="button"
              disabled={!decoded.normalizedName || addingName === decoded.normalizedName}
              onClick={() => void handleAdd(decoded)}
              className="px-3.5 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {addingName === decoded.normalizedName ? 'Adding...' : 'Add to Map'}
            </button>
          </div>
        </div>

        <div
          className={`lg:col-span-7 rounded-xl p-6 border flex flex-col justify-between space-y-5 ${
            decoded.isGoldenChest
              ? 'bg-[#19160d] border-amber-500/40'
              : 'bg-[#131b26] border-white/10'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-mono text-slate-200">{decoded.suggestedTier}</span>
                {decoded.isGoldenChest && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-amber-300 font-semibold">
                      {singleCounts.largeGold} Large Gold · {singleCounts.smallGold} Small Gold
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-xl font-semibold text-slate-100 mt-1 flex items-center gap-2">
                {decoded.isGoldenChest && <Crown className="w-5 h-5 text-amber-400 shrink-0" />}
                <span>{decoded.normalizedName || 'Awaiting Input'}</span>
              </h2>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {decoded.isExactDbMatch && (
                <span className="text-xs text-emerald-400 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Verified
                </span>
              )}
              {decoded.suffixCode && (
                <span
                  className={`font-mono text-sm font-semibold px-2.5 py-1 rounded-md border ${
                    decoded.isGoldenChest
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {decoded.suffixCode}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-white/8 text-sm">
            <div>
              <div className="text-xs text-slate-400">Large Golden Chests</div>
              <div className={`font-mono font-bold mt-0.5 ${singleCounts.largeGold > 0 ? 'text-amber-300' : 'text-slate-400'}`}>
                {decoded.isGoldenChest ? `${singleCounts.largeGold} Large Gold` : '0'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Small Golden Chests</div>
              <div className={`font-mono font-bold mt-0.5 ${singleCounts.smallGold > 0 ? 'text-yellow-300' : 'text-slate-400'}`}>
                {decoded.isGoldenChest ? `${singleCounts.smallGold} Small Gold` : '0'}
              </div>
            </div>
            <div className="sm:col-span-2">
              <div className="text-xs text-slate-400">Zone Summary</div>
              <div className="text-slate-300 mt-0.5">{decoded.tacticalNotes}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Batch Scout Scanner */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-400" />
              Batch 3+3 Shorthand &amp; Portal Scanner
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Paste multiple shorthand codes or full road names (e.g. <span className="font-mono">feb opa</span>, <span className="font-mono">fon opa</span>, <span className="font-mono">ava inc</span>). Golden Chest (<span className="font-mono text-amber-400">-un</span>) matches surface first.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            {batchResults.filter((r) => r.isGoldenChest).length} Golden / {batchResults.length} Total
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4">
            <textarea
              value={batchInput}
              onChange={(e) => setBatchInput(e.target.value)}
              rows={7}
              placeholder="Paste road names or 3+3 codes..."
              className="w-full h-full min-h-[180px] p-3.5 text-sm font-mono bg-[#0b1017] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-y"
            />
          </div>

          <div className="lg:col-span-8 overflow-x-auto border border-white/8 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 bg-[#0d131b] text-xs text-slate-400">
                  <th className="py-2.5 px-3.5 font-medium">Zone Name</th>
                  <th className="py-2.5 px-3 font-medium">Tier</th>
                  <th className="py-2.5 px-3 font-medium">Large Gold</th>
                  <th className="py-2.5 px-3 font-medium">Small Gold</th>
                  <th className="py-2.5 px-3.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs">
                {batchResults.map((row) => {
                  const mapped = existingLower.has(row.normalizedName.toLowerCase());
                  const db = lookupAlbionMap(row.normalizedName);
                  const counts = getGoldChestCounts(db, row.normalizedName);
                  return (
                    <tr
                      key={row.normalizedName}
                      className={`hover:bg-white/[0.03] transition-colors ${
                        row.isGoldenChest ? 'bg-amber-500/[0.04]' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3.5 font-mono font-medium text-slate-100 whitespace-nowrap">
                        <span className={row.isGoldenChest ? 'text-amber-300' : ''}>
                          {row.normalizedName}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                        {row.suggestedTier}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-amber-300 whitespace-nowrap">
                        {row.isGoldenChest ? `${counts.largeGold} Large` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-yellow-300 whitespace-nowrap">
                        {row.isGoldenChest && counts.smallGold > 0 ? `${counts.smallGold} Small` : '—'}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={mapped || addingName === row.normalizedName}
                          onClick={() => void handleAdd(row)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                            mapped
                              ? 'text-emerald-400 bg-emerald-500/10 cursor-default'
                              : 'text-amber-300 hover:bg-amber-500/15 border border-amber-500/30'
                          }`}
                        >
                          {mapped ? 'Mapped' : 'Add to Map'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {batchResults.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Paste at least one road name or 3+3 code.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Focused Naming Quick Reference */}
      <section className="bg-[#131b26] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/8">
          <h3 className="text-sm font-semibold text-slate-100">
            Golden Chest &amp; 3+3 Shorthand Guide
          </h3>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-white/8 text-slate-400 bg-[#0d131b]">
              <th className="py-2 px-4 font-medium">Pattern</th>
              <th className="py-2 px-3 font-medium">Meaning</th>
              <th className="py-2 px-4 font-medium text-right">Tier</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/6">
            {SUFFIX_GUIDE.map((s) => (
              <tr
                key={s.code}
                className={s.highlight ? 'bg-amber-500/[0.06]' : ''}
              >
                <td
                  className={`py-2.5 px-4 font-mono font-semibold whitespace-nowrap ${
                    s.highlight ? 'text-amber-400' : 'text-slate-200'
                  }`}
                >
                  {s.code}
                </td>
                <td className="py-2.5 px-3 text-slate-200">{s.title}</td>
                <td className="py-2.5 px-4 font-mono text-slate-400 text-right whitespace-nowrap">
                  {s.tier}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};
