export const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function nowUtcIso(): string {
  return new Date().toISOString();
}

/**
 * Formats an integer VND amount using clean Vietnamese or English grouping.
 */
export function formatVnd(amountVnd: number, locale: 'vi' | 'en' = 'vi'): string {
  const rounded = Math.trunc(amountVnd);
  if (locale === 'vi') {
    return `${new Intl.NumberFormat('vi-VN').format(rounded)} ₫`;
  }
  return `${new Intl.NumberFormat('en-US').format(rounded)} VND`;
}

/**
 * Formats a UTC ISO timestamp in Asia/Ho_Chi_Minh (or custom store timezone).
 */
export function formatStoreDateTime(
  isoUtc: string,
  locale: 'vi' | 'en' = 'vi',
  timeZone = DEFAULT_TIMEZONE,
): string {
  const date = new Date(isoUtc);
  return new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Computes derived elapsed seconds for a companion session from timestamps only.
 * Never relies on a persisted running counter.
 */
export function computeSessionElapsedSec(params: {
  startedAt: string;
  endedAt?: string | null;
  pausedAt?: string | null;
  pausedTotalSec: number;
  nowMs?: number;
}): number {
  const startMs = Date.parse(params.startedAt);
  const effectiveEndMs = params.endedAt
    ? Date.parse(params.endedAt)
    : params.pausedAt
      ? Date.parse(params.pausedAt)
      : (params.nowMs ?? Date.now());
  const rawSec = Math.floor((effectiveEndMs - startMs) / 1000) - params.pausedTotalSec;
  return Math.max(0, rawSec);
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}
