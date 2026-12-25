import React, { useEffect, useState } from 'react';
import {
  Compass,
  Globe,
  HelpCircle,
  Keyboard,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';

interface AppGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type GuideTab = 'start' | 'filters' | 'world' | 'shortcuts';

const TABS: Array<{ id: GuideTab; label: string; icon: React.ReactNode }> = [
  { id: 'start', label: 'Basics', icon: <HelpCircle className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'filters', label: 'Filters & Clear', icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'world', label: 'Routes & World', icon: <Globe className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'shortcuts', label: 'Shortcuts', icon: <Keyboard className="w-3.5 h-3.5 shrink-0" /> },
];

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: '/  or  Ctrl+K', desc: 'Open fast 3+3 map finder' },
  { keys: 'Enter', desc: 'Jump camera to top search result' },
  { keys: 'Shift + Enter', desc: 'Move your character (Me) & jump there' },
  { keys: 'M', desc: 'Set your character in the selected map' },
  { keys: 'J', desc: 'Jump camera to your character' },
  { keys: 'Shift + O', desc: 'Auto-organize map layout' },
  { keys: '?', desc: 'Open or close this Quick Guide' },
  { keys: 'Esc', desc: 'Close open popovers, menus, or guide' },
];

export const AppGuideModal: React.FC<AppGuideModalProps> = ({ isOpen, onClose }) => {
  const [tab, setTab] = useState<GuideTab>('start');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-guide-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-[#0c1424]/98 border border-slate-700/75 shadow-[0_28px_64px_-20px_rgba(2,6,23,0.95)] overflow-hidden text-slate-100"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-800/85">
          <div>
            <h2
              id="app-guide-title"
              className="font-display text-base font-semibold tracking-tight text-white flex items-center gap-2"
            >
              <HelpCircle className="w-4 h-4 text-teal-300 shrink-0" />
              <span>Quick Guide</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              How every bar and menu works without crowding your map.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/85 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-4 py-2.5 border-b border-slate-800/80 overflow-x-auto">
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-teal-500/20 text-teal-100'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/65'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs text-slate-300 leading-relaxed max-h-[60vh] overflow-y-auto">
          {tab === 'start' && (
            <div className="divide-y divide-slate-800/80">
              <div className="pb-3.5 space-y-1">
                <div className="font-semibold text-white">1. Top Bar — Jump Groups &amp; Character</div>
                <p>
                  Switch or organize connected road groups using <b className="text-slate-100">Jump Groups</b>,
                  start a fresh chain with <b className="text-slate-100">New Jump</b>, and track where you are
                  standing with <b className="text-cyan-200">Me: [zone]</b>.
                </p>
              </div>
              <div className="py-3.5 space-y-1">
                <div className="font-semibold text-white">2. Bottom Bar — Core Daily Actions</div>
                <p>
                  Use <b className="text-sky-200">Add Link</b> to connect a new portal, type 3+3 shorthand
                  (like <span className="font-mono text-slate-100">feb opa</span>) in the finder to jump fast,
                  and open <b className="text-teal-200">Tools</b> for secondary actions like Plot Route,
                  Organize Maps, and Auto-Fix Layout.
                </p>
              </div>
              <div className="py-3.5 space-y-1">
                <div className="font-semibold text-white">3. Right Dock — Targets &amp; Exits</div>
                <p>
                  The right-edge icons list matching chests/resources for your current filter and all
                  Blackzone, Royal, or Brecilien exits.
                </p>
              </div>
              <div className="pt-3.5 space-y-1">
                <div className="font-semibold text-white">4. Info Menu — Clock, Timers &amp; Reset</div>
                <p>
                  Check the US Server (Americas) UTC clock, active PvP reports, chest respawn timers,
                  extra utilities (<b className="text-slate-100">Ava AI Scout</b>, <b className="text-slate-100">Ava Namer</b>),
                  and safely tucked-away <b className="text-rose-200">Clean All Jumps</b> inside <b className="text-slate-100">Info</b>.
                </p>
              </div>
            </div>
          )}

          {tab === 'filters' && (
            <div className="divide-y divide-slate-800/80">
              <div className="pb-3.5 space-y-1">
                <div className="font-semibold text-amber-200 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span>Clear All at Once (ON / OFF)</span>
                </div>
                <p>
                  Inside <b className="text-slate-100">Road Filters</b> on the left, this single switch controls
                  how clearing works directly on map cards:
                </p>
                <p className="text-slate-400">
                  <b className="text-amber-300">ON</b> clears every untimed chest (or all resource nodes) on that
                  map at the same time. <b className="text-slate-200">OFF</b> clears them one by one on each click.
                </p>
              </div>
              <div className="py-3.5 space-y-1">
                <div className="font-semibold text-white">Focus Filter</div>
                <p>
                  Choose <b className="text-amber-200">Gold Chest</b>, <b className="text-emerald-200">Green Chest</b>,
                  <b className="text-teal-200"> Gathering</b> (with Fiber/Ore/Hide/Wood/Stone sub-filters), or
                  <b className="text-slate-100"> All Maps</b> to highlight the exact zones you care about.
                </p>
              </div>
              <div className="pt-3.5 space-y-1">
                <div className="font-semibold text-white">Skip PvP</div>
                <p>
                  Turn <b className="text-fuchsia-200">Skip PvP</b> ON to steer routes around zones with
                  active hostile player reports.
                </p>
              </div>
            </div>
          )}

          {tab === 'world' && (
            <div className="divide-y divide-slate-800/80">
              <div className="pb-3.5 space-y-1">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Best Route, Safe Exit &amp; Gold Tour</span>
                </div>
                <p>
                  <b className="text-amber-200">Best Route</b> finds the quickest valuable target from your
                  location. <b className="text-emerald-200">Safe Exit</b> (in <b className="text-slate-100">Tools</b> or the
                  right <b className="text-slate-100">Exits</b> panel) plots the shortest path from <b className="text-cyan-200">Me</b> to
                  the closest <b className="text-slate-100">City</b>, <b className="text-amber-200">Yellow</b>, or{' '}
                  <b className="text-sky-200">Blue</b> zone. <b className="text-amber-200">Gold Tour</b> builds a multi-stop
                  loop covering up to 10 golden chest maps.
                </p>
              </div>
              <div className="py-3.5 space-y-1">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span>Live World Jump (Off / 1J–6J / All)</span>
                </div>
                <p>
                  Inside <b className="text-slate-100">Road Filters</b>, pick how many open-world jumps may
                  bridge separate road groups together. <b className="text-slate-100">Off</b> keeps only
                  direct Avalonian links.
                </p>
              </div>
              <div className="pt-3.5 space-y-1">
                <div className="font-semibold text-white">Bridges &amp; Save Merges</div>
                <p>
                  Click <b className="text-teal-200">Bridges</b> to inspect connecting outland/royal paths.
                  When temporary bridges connect multiple groups, click <b className="text-teal-200">Save Merges</b> to
                  persist them into one group.
                </p>
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="divide-y divide-slate-800/80">
              {SHORTCUTS.map((item) => (
                <div key={item.keys} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="text-slate-300">{item.desc}</span>
                  <kbd className="font-mono tabular-nums text-[11px] text-slate-100 bg-slate-900 border border-slate-700/80 rounded-md px-2 py-0.5 whitespace-nowrap shrink-0">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800/85 bg-slate-950/50 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Press <kbd className="font-mono text-slate-300">?</kbd> anytime to open this guide
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
