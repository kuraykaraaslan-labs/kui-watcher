import 'server-only';

type Level = 'info' | 'warn' | 'error';

function write(level: Level, message: string, error?: unknown): void {
  const detail = error instanceof Error ? (error.stack ?? error.message) : error;
  console[level](JSON.stringify({ time: new Date().toISOString(), level, message, detail }));
}

/** One JSON object per line; systemd's journal keeps them. */
export const logger = {
  info: (message: string) => write('info', message),
  warn: (message: string, error?: unknown) => write('warn', message, error),
  error: (message: string, error?: unknown) => write('error', message, error),
};
