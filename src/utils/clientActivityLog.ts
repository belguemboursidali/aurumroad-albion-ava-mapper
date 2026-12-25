export type ClientLogLevel = 'info' | 'warn' | 'error';
export type ClientLogScope = 'room' | 'sync' | 'map' | 'session';

export interface ClientLogEntry {
  id: number;
  tsMs: number;
  level: ClientLogLevel;
  scope: ClientLogScope;
  message: string;
}

const MAX_CLIENT_LOGS = 150;

let seq = 0;
let entries: ClientLogEntry[] = [];
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

/**
 * Records a secret-free client-side event for the live Logs panel.
 * Never pass passwords, bearer tokens, or raw API keys into `message`.
 */
export function recordClientLog(
  level: ClientLogLevel,
  scope: ClientLogScope,
  message: string
): void {
  const safeMsg = String(message ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[a-f0-9]{32,}/gi, '[redacted]')
    .slice(0, 240);
  const entry: ClientLogEntry = {
    id: (seq += 1),
    tsMs: Date.now(),
    level,
    scope,
    message: safeMsg,
  };
  entries = [...entries, entry];
  if (entries.length > MAX_CLIENT_LOGS) {
    entries = entries.slice(entries.length - MAX_CLIENT_LOGS);
  }
  const tag = `[AurumRoad Client] [${level.toUpperCase()}] [${scope}] ${safeMsg}`;
  if (level === 'error') console.error(tag);
  else if (level === 'warn') console.warn(tag);
  else console.log(tag);
  notify();
}

export function getClientLogs(): ClientLogEntry[] {
  return entries;
}

export function clearClientLogs(): void {
  entries = [];
  recordClientLog('info', 'session', 'Client logs cleared.');
}

export function subscribeClientLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
