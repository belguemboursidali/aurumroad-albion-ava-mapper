import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MonitorSmartphone,
  Share,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'toolbar' | 'panel';
  mirrorLiveStatus?: 'connected' | 'reconnecting' | 'idle';
  mirrorPeerCount?: number;
  onOpenSyncPanel?: () => void;
}

function buildPermanentMirrorBat(serverUrl: string): string {
  const safeUrl = serverUrl.replace(/["&|<>^%]/g, '');
  return [
    '@echo off',
    'title AurumRoad - Live Mirror Client',
    `set "SERVER_URL=${safeUrl}"`,
    'for %%P in (',
    '  "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    '  "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    '  "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
    '  "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    '  "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    '  "%LocalAppData%\\Microsoft\\Edge\\Application\\msedge.exe"',
    ') do (',
    '  if exist "%%~P" (',
    '    start "" "%%~P" --app="%SERVER_URL%"',
    '    exit /b 0',
    '  )',
    ')',
    'start "" "%SERVER_URL%"',
    '',
  ].join('\r\n');
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'toolbar',
  mirrorLiveStatus = 'idle',
  mirrorPeerCount = 0,
  onOpenSyncPanel,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [downloadedBat, setDownloadedBat] = useState(false);

  const serverMirrorUrl = typeof window !== 'undefined' ? window.location.origin : '/';

  const handlePrimaryClick = async () => {
    if (variant === 'toolbar' && onOpenSyncPanel) {
      onOpenSyncPanel();
      return;
    }
    if (isInstallable) {
      const ok = await install();
      if (ok) return;
    }
    setGuideOpen(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(serverMirrorUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDownloadMirrorLauncher = () => {
    const content = buildPermanentMirrorBat(serverMirrorUrl);
    const blob = new Blob([content], { type: 'application/octet-stream' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = 'AurumRoad-Mirror-Client.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    setDownloadedBat(true);
    window.setTimeout(() => setDownloadedBat(false), 2600);
  };

  const handleDownloadRoomLauncher = () => {
    const roomUrl = `${serverMirrorUrl}/?mode=room`;
    const content = buildPermanentMirrorBat(roomUrl);
    const blob = new Blob([content], { type: 'application/octet-stream' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = 'AurumRoad-Room-Client.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    setDownloadedBat(true);
    window.setTimeout(() => setDownloadedBat(false), 2600);
  };

  if (isInstalled && variant === 'panel') {
    return (
      <div className="rounded-lg border border-emerald-500/45 bg-emerald-950/35 px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs text-emerald-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <div className="min-w-0">
            <div className="font-bold">Standalone Server Client Window Active</div>
            <div className="text-[11px] text-emerald-200/80">
              Connected directly to your live server — zero stored app files or updates needed.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyUrl()}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-semibold text-slate-100 shrink-0"
        >
          {copiedUrl ? 'Copied!' : 'Copy URL'}
        </button>
      </div>
    );
  }

  return (
    <>
      {variant === 'panel' ? (
        <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/25 p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                <MonitorSmartphone className="w-4 h-4 text-cyan-300 shrink-0" />
                <span>Windows Admin &amp; Team Room Launchers (Download Once)</span>
              </div>
              <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                Download the <strong className="text-cyan-200">Admin Server Client</strong> for full control, or share the <strong className="text-emerald-200">Team Room Client</strong> for players joining with a room code.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isIOS && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadMirrorLauncher}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {downloadedBat ? 'Saved Launcher!' : 'Owner Admin (.bat)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadRoomLauncher}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Share Room Client (.bat)</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handlePrimaryClick()}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/50 text-cyan-100 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <MonitorSmartphone className="w-3.5 h-3.5 shrink-0" />
              <span>{isInstallable ? 'Pin Desktop Window' : isIOS ? 'Add on iOS' : 'Pin App Window'}</span>
            </button>
            {isInIframe && (
              <a
                href={serverMirrorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Open Server Tab</span>
              </a>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void handlePrimaryClick()}
          title={
            mirrorLiveStatus === 'connected'
              ? `Live Server Client connected (${mirrorPeerCount} ${mirrorPeerCount === 1 ? 'window' : 'windows'} on now) — Sync settings & desktop client`
              : 'Live Server Client — Sync settings & Windows desktop launcher'
          }
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#0c1424]/92 hover:bg-slate-800/95 border border-cyan-400/45 text-cyan-100 text-xs font-semibold shadow-[0_10px_28px_-10px_rgba(2,6,23,0.85)] backdrop-blur-xl transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              mirrorLiveStatus === 'connected'
                ? 'bg-emerald-400'
                : mirrorLiveStatus === 'reconnecting'
                ? 'bg-amber-400'
                : 'bg-cyan-400/60'
            }`}
          />
          <MonitorSmartphone className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
          <span className="hidden sm:inline">Server Client</span>
          {mirrorLiveStatus === 'connected' && mirrorPeerCount > 0 && (
            <span className="font-mono tabular-nums text-[11px] text-emerald-300">
              {mirrorPeerCount} on
            </span>
          )}
        </button>
      )}

      {guideOpen && (
        <div
          onClick={() => setGuideOpen(false)}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-cyan-500/45 shadow-2xl p-5 text-white space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/60 flex items-center justify-center shrink-0">
                  <MonitorSmartphone className="w-5 h-5 text-cyan-300" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Windows Live Mirror Client
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Download once — zero stored code, zero updates needed
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="text-slate-400 hover:text-white p-1"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg border border-emerald-500/45 bg-emerald-950/30 px-3 py-2 text-[11px] text-emerald-100 leading-relaxed">
              This client contains <b>only your server link</b>—no bundled app, no offline cache, no updates needed even if you completely change what runs on this server.
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-2 text-xs text-slate-200 leading-relaxed">
                <div className="font-bold text-cyan-200 flex items-center gap-1.5">
                  <Share className="w-3.5 h-3.5" />
                  <span>Pin Mirror on iPhone / iPad (Safari):</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-300">
                  <li>
                    Tap <b>Share</b> in Safari&apos;s toolbar.
                  </li>
                  <li>
                    Tap <b>Add to Home Screen</b>.
                  </li>
                  <li>Every open loads straight from your live server.</li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-2 text-xs text-slate-200 leading-relaxed">
                  <div className="font-bold text-cyan-200">
                    Option 1 — Download Permanent Mirror Launcher (.bat)
                  </div>
                  <p className="text-slate-300">
                    Save once to your Desktop. Double-clicking opens a clean standalone window pointing directly at your live server—forever.
                  </p>
                  <button
                    type="button"
                    onClick={handleDownloadMirrorLauncher}
                    className="w-full py-2 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {downloadedBat
                        ? 'Saved AurumRoad-Mirror-Client.bat!'
                        : 'Download AurumRoad-Mirror-Client.bat'}
                    </span>
                  </button>
                </div>

                <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-2.5 text-xs text-slate-200 leading-relaxed">
                  <div className="font-bold text-amber-200">
                    Option 2 — Pin Pure Mirror App Window (Edge / Chrome)
                  </div>
                  {isInIframe ? (
                    <>
                      <p className="text-slate-300">
                        Open your server directly in a tab, then click the browser <b>Install (⊕)</b> icon to create a permanent live window shortcut:
                      </p>
                      <a
                        href={serverMirrorUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setGuideOpen(false)}
                        className="w-full py-2 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/70 text-amber-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Open Direct Mirror Tab</span>
                      </a>
                    </>
                  ) : (
                    <p className="text-slate-300">
                      Click the <b>Install (⊕)</b> icon in Chrome/Edge&apos;s address bar, or menu (<b>⋮</b>) → <b>Cast, save, and share → Install page as app</b>.
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{copiedUrl ? 'Server URL Copied!' : 'Copy Server URL'}</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-white transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 left-3 md:left-4 z-40 pointer-events-auto flex items-center gap-2 rounded-xl bg-amber-950/95 border border-amber-400/75 px-3 py-1.5 text-xs font-semibold text-amber-100 shadow-lg backdrop-blur-md">
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      <span>Server connection lost — waiting to reconnect live mirror</span>
    </div>
  );
};
