import React from 'react';
import { CITY_CATEGORY_COLORS } from '../data/mapShapes';
import type { AlbionMapEntry, ResourceType, RoadConnectionLore, ZoneTier } from '../types/ava';

export const CoreIcon: React.FC<{
  color: 'green' | 'blue' | 'purple' | 'yellow' | 'gold';
  className?: string;
}> = ({ color, className = 'w-5 h-5' }) => {
  const palette = {
    green: { fill: '#22c55e', stroke: '#86efac', inner: '#dcfce7' },
    blue: { fill: '#38bdf8', stroke: '#bae6fd', inner: '#e0f2fe' },
    purple: { fill: '#a855f7', stroke: '#e9d5ff', inner: '#f3e8ff' },
    yellow: { fill: '#eab308', stroke: '#fef08a', inner: '#fef9c3' },
    gold: { fill: '#eab308', stroke: '#fef08a', inner: '#fef9c3' },
  }[color];

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <polygon
        points="12,2 20,8 17,20 7,20 4,8"
        fill={palette.fill}
        stroke={palette.stroke}
        strokeWidth="1.5"
      />
      <polygon points="12,6 16,10 14,17 10,17 8,10" fill={palette.inner} opacity="0.8" />
    </svg>
  );
};

export const ChestIcon: React.FC<{
  tier?: 'green' | 'blue' | 'yellow' | 'timed';
  className?: string;
}> = ({ tier = 'timed', className = 'w-5 h-5' }) => {
  const colors = {
    green: { body: '#15803d', lid: '#22c55e', trim: '#86efac' },
    blue: { body: '#0369a1', lid: '#38bdf8', trim: '#bae6fd' },
    yellow: { body: '#b45309', lid: '#f59e0b', trim: '#fde047' },
    timed: { body: '#92400e', lid: '#eab308', trim: '#fef08a' },
  }[tier];

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect x="3" y="9" width="18" height="11" rx="2" fill={colors.body} stroke={colors.trim} strokeWidth="1.5" />
      <path d="M4 9 C4 5.5 7 4 12 4 C17 4 20 5.5 20 9 Z" fill={colors.lid} stroke={colors.trim} strokeWidth="1.5" />
      <rect x="10.5" y="10.5" width="3" height="4" rx="0.7" fill={colors.trim} />
    </svg>
  );
};

export const CrystalIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <polygon points="12,2 17,9 15,21 9,21 7,9" fill="#0ea5e9" stroke="#bae6fd" strokeWidth="1.4" />
    <polygon points="6,11 9,14 8,21 4,19" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.2" />
    <polygon points="18,11 20,19 16,21 15,14" fill="#0284c7" stroke="#bae6fd" strokeWidth="1.2" />
  </svg>
);

export const RedsIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <path
      d="M5 19L19 5M15 5H19V9M5 5L19 19M9 5H5V9"
      stroke="#f472b6"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DungeonIcon: React.FC<{ kind: 'static' | 'group'; className?: string }> = ({
  kind,
  className = 'w-5 h-5',
}) => {
  const stroke = kind === 'static' ? '#60a5fa' : '#38bdf8';
  const fill = kind === 'static' ? '#1e3a8a' : '#0c4a6e';
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path d="M5 20V11a7 7 0 0 1 14 0v9H5Z" fill={fill} stroke={stroke} strokeWidth="1.6" />
      <path d="M9 20v-6a3 3 0 0 1 6 0v6" fill="#030712" stroke={stroke} strokeWidth="1.2" />
      {kind === 'group' && (
        <circle cx="12" cy="7.5" r="1.4" fill="#93c5fd" />
      )}
    </svg>
  );
};

export const ResourceIcon: React.FC<{ type: ResourceType; className?: string }> = ({
  type,
  className = 'w-5 h-5',
}) => {
  switch (type) {
    case 'fibre':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path d="M12 20V10" stroke="#4ade80" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 12C9 12 6 9.5 6 6.5C9 6.5 11.5 8.5 12 12Z" fill="#22c55e" stroke="#bbf7d0" strokeWidth="1.2" />
          <path d="M12 12C15 12 18 9.5 18 6.5C15 6.5 12.5 8.5 12 12Z" fill="#4ade80" stroke="#dcfce7" strokeWidth="1.2" />
          <circle cx="12" cy="6" r="2.2" fill="#f8fafc" />
        </svg>
      );
    case 'leather':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M7 4L12 6L17 4L19 9L17 13L19 18L14 20L12 18L10 20L5 18L7 13L5 9Z"
            fill="#b45309"
            stroke="#fde68a"
            strokeWidth="1.4"
          />
        </svg>
      );
    case 'ore':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <polygon points="5,18 7,8 14,5 19,11 17,19" fill="#475569" stroke="#cbd5e1" strokeWidth="1.4" />
          <polygon points="10,10 13,8 15,12 11,14" fill="#38bdf8" />
        </svg>
      );
    case 'stone':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <polygon points="4,17 6,10 11,7 18,10 20,17 13,20" fill="#64748b" stroke="#e2e8f0" strokeWidth="1.4" />
          <path d="M11 7L12 14L20 17" stroke="#cbd5e1" strokeWidth="1.2" />
        </svg>
      );
    case 'wood':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <rect x="4" y="9" width="16" height="7" rx="2.5" fill="#78350f" stroke="#fcd34d" strokeWidth="1.4" />
          <circle cx="7.5" cy="12.5" r="2" fill="#d97706" />
        </svg>
      );
  }
};

export const TagTierBadge: React.FC<{
  tier: ZoneTier;
  mapType?: AlbionMapEntry['mapType'] | 'roadsHideout';
}> = ({ tier, mapType }) => {
  const colorClass = (() => {
    if (mapType === 'royalBlue') return 'bg-blue-600 text-white font-bold border border-blue-400/60';
    if (mapType === 'royalYellow') return 'bg-yellow-400 text-slate-950 font-bold border border-yellow-200/80';
    if (mapType === 'royalRed') return 'bg-red-600 text-white font-bold border border-red-400/60';
    if (mapType === 'outlands' || tier === 'BZ') return 'bg-zinc-950 text-zinc-100 font-bold border border-zinc-500';
    if (tier === 'Brecilien') return 'bg-purple-600 text-white font-bold border border-purple-300/60';
    if (tier === 'T8') return 'bg-slate-200 text-slate-950 font-bold';
    if (tier === 'T7') return 'bg-yellow-500 text-slate-950 font-bold';
    if (tier === 'T6') return 'bg-orange-500 text-white font-bold';
    if (tier === 'T5') return 'bg-red-600 text-white font-bold';
    if (tier === 'T4') return 'bg-sky-600 text-white font-bold';
    return 'bg-gray-700 text-white';
  })();

  return (
    <span className={`inline-flex items-center h-5 px-1.5 rounded text-[11px] leading-none whitespace-nowrap ${colorClass}`}>
      {tier}
    </span>
  );
};

export const TagZoneBadge: React.FC<{
  zoneName: string;
  mapType?: string;
  category?: string;
  mapShape?: string;
  isGoldChest?: boolean;
}> = ({ zoneName, mapType, category, mapShape, isGoldChest }) => {
  if (zoneName.toLowerCase() === 'brecilien') {
    return (
      <span className="inline-flex items-center h-5 px-1.5 rounded text-[11px] font-semibold text-white bg-purple-600 border border-purple-300 whitespace-nowrap leading-none">
        Brecilien
      </span>
    );
  }

  if (mapType === 'royalBlue') {
    return (
      <span className="inline-flex items-center h-5 px-1.5 rounded text-[11px] font-bold text-white bg-blue-600 border border-blue-300 whitespace-nowrap leading-none">
        Blue Safe
      </span>
    );
  }

  if (mapType === 'royalYellow') {
    return (
      <span className="inline-flex items-center h-5 px-1.5 rounded text-[11px] font-bold text-slate-950 bg-yellow-400 border border-yellow-200 whitespace-nowrap leading-none">
        Yellow
      </span>
    );
  }

  if (mapType === 'royalRed') {
    return (
      <span className="inline-flex items-center h-5 px-1.5 rounded text-[11px] font-bold text-white bg-red-600 border border-red-300 whitespace-nowrap leading-none">
        Red Danger
      </span>
    );
  }

  if (mapType === 'outlands') {
    return (
      <span className="inline-flex items-center h-5 px-1.5 rounded text-[11px] font-bold text-zinc-100 bg-zinc-950 border border-zinc-400 whitespace-nowrap leading-none">
        Blackzone
      </span>
    );
  }

  if (category && CITY_CATEGORY_COLORS[category]) {
    const c = CITY_CATEGORY_COLORS[category];
    return (
      <span
        className="inline-flex items-center h-5 px-1.5 rounded text-[11px] font-semibold text-white border whitespace-nowrap leading-none"
        style={{ backgroundColor: c.bgColor, borderColor: c.borderColor }}
      >
        {category}
      </span>
    );
  }

  let label = 'Ava Road';
  let cls = 'bg-gray-700 border border-gray-500 text-white';
  if (mapType === 'roadsHideout' || mapShape === 'rest') {
    label = 'Hideout';
    cls = 'bg-indigo-700 border border-indigo-400 text-white';
  } else if (isGoldChest) {
    label = 'Gold Chest';
    cls = 'bg-amber-500 border border-amber-300 text-slate-950 font-bold';
  } else {
    label = 'Ava Road';
    cls = 'bg-slate-700/95 border border-slate-500 text-slate-100';
  }

  return (
    <span className={`inline-flex items-center h-5 px-1.5 rounded text-[11px] font-semibold whitespace-nowrap leading-none ${cls}`}>
      {label}
    </span>
  );
};

export const RoadLoreBadge: React.FC<{ lore?: RoadConnectionLore }> = ({ lore }) => {
  if (!lore || lore === 'TUNNEL') return null;
  const meta: Record<Exclude<RoadConnectionLore, 'TUNNEL'>, { label: string; cls: string }> = {
    BLACK: {
      label: '→ Black',
      cls: 'bg-zinc-950 text-zinc-100 border-zinc-400',
    },
    ROYAL: {
      label: '→ Royal',
      cls: 'bg-sky-950 text-sky-200 border-sky-400/70',
    },
    BRECILIEN: {
      label: '→ Brecilien',
      cls: 'bg-purple-700 text-purple-100 border-purple-300/70',
    },
    HO: {
      label: 'Hideout',
      cls: 'bg-indigo-700 text-white border-indigo-400',
    },
  };
  const cfg = meta[lore];
  return (
    <span
      className={`inline-flex items-center h-5 px-1.5 rounded text-[10px] font-semibold border whitespace-nowrap leading-none ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
};

export const ScoutCharacterIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <path
      d="M12 2.5L7.2 7.4C6.4 8.2 6 9.3 6 10.5V12.2L4.4 18.8C4.2 19.6 4.8 20.5 5.7 20.5H18.3C19.2 20.5 19.8 19.6 19.6 18.8L18 12.2V10.5C18 9.3 17.6 8.2 16.8 7.4L12 2.5Z"
      fill="#0891b2"
      stroke="#cffafe"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M8.8 10.2C8.8 8.8 10.2 7.8 12 7.8C13.8 7.8 15.2 8.8 15.2 10.2C15.2 11.7 13.8 12.8 12 12.8C10.2 12.8 8.8 11.7 8.8 10.2Z"
      fill="#082f49"
      stroke="#67e8f9"
      strokeWidth="1.2"
    />
    <circle cx="10.8" cy="10.2" r="0.9" fill="#67e8f9" />
    <circle cx="13.2" cy="10.2" r="0.9" fill="#67e8f9" />
    <path
      d="M8.5 15.6L12 14.2L15.5 15.6"
      stroke="#ecfeff"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

