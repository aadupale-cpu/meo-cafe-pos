import {
  CatHealthRecordSchema,
  CatShiftSchema,
  CatTierMetaSchema,
  DEFAULT_CAT_TIERS,
  DEFAULT_WELFARE_SETTINGS,
  DEFAULT_TIMEZONE,
  WelfareSettingsSchema,
  generateUlid,
  nowUtcIso,
  type Cat,
  type CatFloorLog,
  type CatHealthRecord,
  type CatShift,
  type CatTier,
  type CatTierMeta,
  type WelfareSettings,
} from '@meo/shared';
import { z } from 'zod';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';

export type WelfareAlertKind =
  | 'session_limit_reached'
  | 'daily_limit_reached'
  | 'rest_due_soon'
  | 'health_due';

export interface WelfareAlert {
  kind: WelfareAlertKind;
  catId: string;
  catName: string;
  severity: 'warn' | 'urgent';
  detailMinutes?: number;
  dueOn?: string;
  note?: string;
}

export interface CatWelfareSnapshot {
  cat: Cat;
  currentStintMin: number;
  dailyFloorMin: number;
  restRemainingMin: number;
  nextRestInMin: number | null;
  nextVaccineDue: CatHealthRecord | null;
  upcomingHealthRecords: CatHealthRecord[];
  alerts: WelfareAlert[];
  isEligibleForAssignment: boolean;
  blockReason: 'inactive' | 'resting' | 'off' | 'session_limit' | 'daily_limit' | null;
}

/**
 * Returns YYYY-MM-DD in Asia/Ho_Chi_Minh (or configured timezone).
 */
export function getStoreDateKey(nowMs = Date.now(), timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function getDayBoundsUtcMs(dateKey: string): { startMs: number; endMs: number } {
  // Asia/Ho_Chi_Minh is fixed UTC+07:00 with no DST
  const startMs = Date.parse(`${dateKey}T00:00:00+07:00`);
  const endMs = startMs + 86_400_000;
  return { startMs, endMs };
}

function diffDaysDateKeys(fromKey: string, toKey: string): number {
  const a = Date.parse(`${fromKey}T00:00:00Z`);
  const b = Date.parse(`${toKey}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Pure, deterministic welfare calculation derived solely from UTC timestamps and settings.
 * Works identically offline and across page reloads.
 */
export function computeCatWelfareSnapshot(params: {
  cat: Cat;
  floorLogs: CatFloorLog[];
  healthRecords: CatHealthRecord[];
  settings: WelfareSettings;
  nowMs?: number;
}): CatWelfareSnapshot {
  const { cat, floorLogs, healthRecords, settings } = params;
  const nowMs = params.nowMs ?? Date.now();
  const todayKey = getStoreDateKey(nowMs);
  const { startMs: dayStartMs, endMs: dayEndMs } = getDayBoundsUtcMs(todayKey);

  // 1. Current active floor stint
  const openLog = floorLogs.find((l) => l.off_floor_at === null);
  const currentStintMin =
    cat.status === 'on_floor' && openLog
      ? Math.max(0, Math.floor((nowMs - Date.parse(openLog.on_floor_at)) / 60_000))
      : 0;

  // 2. Total daily floor minutes overlapping today (Asia/Ho_Chi_Minh)
  let dailyFloorMs = 0;
  for (const log of floorLogs) {
    const start = Date.parse(log.on_floor_at);
    const end = log.off_floor_at ? Date.parse(log.off_floor_at) : nowMs;
    const overlapStart = Math.max(start, dayStartMs);
    const overlapEnd = Math.min(end, dayEndMs);
    if (overlapEnd > overlapStart) {
      dailyFloorMs += overlapEnd - overlapStart;
    }
  }
  const dailyFloorMin = Math.floor(dailyFloorMs / 60_000);

  // 3. Rest timer remaining
  const restRemainingMin =
    cat.status === 'resting' && cat.rest_until
      ? Math.max(0, Math.ceil((Date.parse(cat.rest_until) - nowMs) / 60_000))
      : 0;

  // 4. Remaining floor allowance
  const sessionRem = settings.max_floor_min_per_session - currentStintMin;
  const dailyRem = settings.max_floor_min_per_day - dailyFloorMin;
  const minRem = Math.min(sessionRem, dailyRem);
  const nextRestInMin = cat.status === 'on_floor' ? Math.max(0, minRem) : null;

  // 5. Health / vaccine due alerts
  const recordsWithDue = healthRecords
    .filter((r) => r.due_on !== null)
    .sort((a, b) => (a.due_on ?? '').localeCompare(b.due_on ?? ''));

  const nextVaccineDue =
    recordsWithDue.find((r) => r.type === 'vaccine') ?? recordsWithDue[0] ?? null;

  const upcomingHealthRecords = recordsWithDue.filter((r) => {
    if (!r.due_on) return false;
    const daysUntil = diffDaysDateKeys(todayKey, r.due_on);
    return daysUntil <= settings.health_due_warning_days;
  });

  // 6. Build alerts
  const alerts: WelfareAlert[] = [];
  if (cat.status === 'on_floor') {
    if (dailyFloorMin >= settings.max_floor_min_per_day) {
      alerts.push({
        kind: 'daily_limit_reached',
        catId: cat.id,
        catName: cat.name,
        severity: 'urgent',
        detailMinutes: dailyFloorMin,
      });
    } else if (currentStintMin >= settings.max_floor_min_per_session) {
      alerts.push({
        kind: 'session_limit_reached',
        catId: cat.id,
        catName: cat.name,
        severity: 'urgent',
        detailMinutes: currentStintMin,
      });
    } else if (minRem <= settings.warn_before_min) {
      alerts.push({
        kind: 'rest_due_soon',
        catId: cat.id,
        catName: cat.name,
        severity: 'warn',
        detailMinutes: Math.max(0, minRem),
      });
    }
  }

  for (const hr of upcomingHealthRecords) {
    alerts.push({
      kind: 'health_due',
      catId: cat.id,
      catName: cat.name,
      severity: diffDaysDateKeys(todayKey, hr.due_on!) <= 0 ? 'urgent' : 'warn',
      dueOn: hr.due_on ?? undefined,
      note: hr.note,
    });
  }

  // 7. Strict assignment eligibility
  let blockReason: CatWelfareSnapshot['blockReason'] = null;
  if (!cat.active) blockReason = 'inactive';
  else if (cat.status === 'resting') blockReason = 'resting';
  else if (cat.status === 'off') blockReason = 'off';
  else if (dailyFloorMin >= settings.max_floor_min_per_day) blockReason = 'daily_limit';
  else if (currentStintMin >= settings.max_floor_min_per_session) blockReason = 'session_limit';

  return {
    cat,
    currentStintMin,
    dailyFloorMin,
    restRemainingMin,
    nextRestInMin,
    nextVaccineDue,
    upcomingHealthRecords,
    alerts,
    isEligibleForAssignment: blockReason === null,
    blockReason,
  };
}

/**
 * Welfare-safe Mystery Cat Gacha roller.
 * Strictly filters out resting, off, inactive, or over-limit cats before rolling.
 */
export function rollMysteryCat(params: {
  snapshots: CatWelfareSnapshot[];
  tierFilter?: CatTier | 'all';
  excludeCatId?: string | null;
  randomIndexFn?: (length: number) => number;
}): CatWelfareSnapshot | null {
  const tierFilter = params.tierFilter ?? 'all';
  let eligible = params.snapshots.filter(
    (s) => s.isEligibleForAssignment && (tierFilter === 'all' || s.cat.tier === tierFilter),
  );
  if (eligible.length === 0) return null;

  if (params.excludeCatId && eligible.length > 1) {
    eligible = eligible.filter((s) => s.cat.id !== params.excludeCatId);
  }

  const pickIndex =
    params.randomIndexFn ??
    ((len: number) => {
      const arr = new Uint32Array(1);
      globalThis.crypto.getRandomValues(arr);
      return arr[0]! % len;
    });

  return eligible[pickIndex(eligible.length)] ?? eligible[0] ?? null;
}

// ---- Settings & Persistence Repositories ----

export async function getWelfareSettings(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<WelfareSettings> {
  const row = await db.settings.where('[store_id+key]').equals([storeId, 'welfare']).first();
  if (!row) return DEFAULT_WELFARE_SETTINGS;
  try {
    return WelfareSettingsSchema.parse(JSON.parse(row.value_json));
  } catch {
    return DEFAULT_WELFARE_SETTINGS;
  }
}

export async function saveWelfareSettings(
  db: MeoCafeDatabase,
  storeId: string,
  settings: WelfareSettings,
): Promise<WelfareSettings> {
  const parsed = WelfareSettingsSchema.parse(settings);
  const now = nowUtcIso();
  await db.transaction('rw', [db.settings, db.sync_outbox], async () => {
    const existing = await db.settings.where('[store_id+key]').equals([storeId, 'welfare']).first();
    const row = {
      id: existing?.id ?? generateUlid(),
      store_id: storeId,
      key: 'welfare',
      value_json: JSON.stringify(parsed),
      updated_at: now,
    };
    await db.settings.put(row);
    await enqueueOutbox(db, 'setting', row.id, existing ? 'update' : 'insert', row);
  });
  return parsed;
}

export async function getCatTierConfigs(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<CatTierMeta[]> {
  const row = await db.settings.where('[store_id+key]').equals([storeId, 'cat_tiers']).first();
  if (!row) return DEFAULT_CAT_TIERS;
  try {
    return z.array(CatTierMetaSchema).parse(JSON.parse(row.value_json));
  } catch {
    return DEFAULT_CAT_TIERS;
  }
}

export async function saveCatTierConfigs(
  db: MeoCafeDatabase,
  storeId: string,
  tiers: CatTierMeta[],
): Promise<CatTierMeta[]> {
  const parsed = z.array(CatTierMetaSchema).parse(tiers);
  const now = nowUtcIso();
  await db.transaction('rw', [db.settings, db.sync_outbox], async () => {
    const existing = await db.settings
      .where('[store_id+key]')
      .equals([storeId, 'cat_tiers'])
      .first();
    const row = {
      id: existing?.id ?? generateUlid(),
      store_id: storeId,
      key: 'cat_tiers',
      value_json: JSON.stringify(parsed),
      updated_at: now,
    };
    await db.settings.put(row);
    await enqueueOutbox(db, 'setting', row.id, existing ? 'update' : 'insert', row);
  });
  return parsed;
}

export async function addCatHealthRecord(
  db: MeoCafeDatabase,
  input: {
    cat_id: string;
    type: CatHealthRecord['type'];
    recorded_on: string;
    due_on?: string | null;
    note?: string;
  },
): Promise<CatHealthRecord> {
  const record = CatHealthRecordSchema.parse({
    id: generateUlid(),
    cat_id: input.cat_id,
    type: input.type,
    recorded_on: input.recorded_on,
    due_on: input.due_on || null,
    note: input.note?.trim() ?? '',
    created_at: nowUtcIso(),
  });
  await db.transaction('rw', [db.cat_health_records, db.sync_outbox], async () => {
    await db.cat_health_records.add(record);
    await enqueueOutbox(db, 'cat_health_record', record.id, 'insert', record);
  });
  return record;
}

export async function upsertCatShift(
  db: MeoCafeDatabase,
  input: {
    id?: string;
    cat_id: string;
    date: string;
    start_time: string;
    end_time: string;
  },
): Promise<CatShift> {
  const shift = CatShiftSchema.parse({
    id: input.id ?? generateUlid(),
    cat_id: input.cat_id,
    date: input.date,
    start_time: input.start_time,
    end_time: input.end_time,
    updated_at: nowUtcIso(),
  });
  await db.transaction('rw', [db.cat_shifts, db.sync_outbox], async () => {
    const exists = Boolean(await db.cat_shifts.get(shift.id));
    await db.cat_shifts.put(shift);
    await enqueueOutbox(db, 'cat_shift', shift.id, exists ? 'update' : 'insert', shift);
  });
  return shift;
}

export async function loadStoreWelfareSnapshots(
  db: MeoCafeDatabase,
  storeId: string,
  nowMs = Date.now(),
): Promise<{
  settings: WelfareSettings;
  tierConfigs: CatTierMeta[];
  snapshots: CatWelfareSnapshot[];
  todayShifts: CatShift[];
}> {
  const todayKey = getStoreDateKey(nowMs);
  const [settings, tierConfigs, cats, allFloorLogs, allHealthRecords, todayShifts] =
    await Promise.all([
      getWelfareSettings(db, storeId),
      getCatTierConfigs(db, storeId),
      db.cats.where('store_id').equals(storeId).toArray(),
      db.cat_floor_logs.toArray(),
      db.cat_health_records.toArray(),
      db.cat_shifts.where('date').equals(todayKey).toArray(),
    ]);

  const logsByCat = new Map<string, CatFloorLog[]>();
  for (const l of allFloorLogs) {
    const arr = logsByCat.get(l.cat_id) ?? [];
    arr.push(l);
    logsByCat.set(l.cat_id, arr);
  }

  const healthByCat = new Map<string, CatHealthRecord[]>();
  for (const h of allHealthRecords) {
    const arr = healthByCat.get(h.cat_id) ?? [];
    arr.push(h);
    healthByCat.set(h.cat_id, arr);
  }

  const snapshots = cats
    .filter((c) => c.active)
    .map((cat) =>
      computeCatWelfareSnapshot({
        cat,
        floorLogs: logsByCat.get(cat.id) ?? [],
        healthRecords: healthByCat.get(cat.id) ?? [],
        settings,
        nowMs,
      }),
    );

  return { settings, tierConfigs, snapshots, todayShifts };
}
