import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_WELFARE_SETTINGS, type Cat, type CatFloorLog, type CatHealthRecord } from '@meo/shared';
import { createDatabase, type MeoCafeDatabase } from '../db/database.ts';
import {
  addCatHealthRecord,
  computeCatWelfareSnapshot,
  getStoreDateKey,
  getWelfareSettings,
  rollMysteryCat,
  saveWelfareSettings,
  upsertCatShift,
} from '../db/repositories/welfareRepo.ts';
import { seedDatabaseIfEmpty } from '../db/seed.ts';

let activeDbs: MeoCafeDatabase[] = [];

function freshDb(): MeoCafeDatabase {
  const db = createDatabase(`test_p2_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  activeDbs.push(db);
  return db;
}

afterEach(async () => {
  for (const db of activeDbs) {
    db.close();
    await db.delete();
  }
  activeDbs = [];
});

function makeCat(overrides: Partial<Cat> = {}): Cat {
  const now = '2026-12-01T08:00:00.000Z';
  return {
    id: '01JCATTEST0000000000000001',
    store_id: '01JSTORE000000000000000001',
    name: 'Mochi',
    breed: 'Ragdoll',
    tier: 'vip',
    status: 'on_floor',
    status_changed_at: now,
    rest_until: null,
    photo_uri: '/art/cat-mochi.jpg',
    tags: ['calm'],
    bio_vi: '',
    bio_en: '',
    favorite_treat: '',
    daily_treat_limit: 4,
    notes: '',
    active: true,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('Phase 2 — Cat welfare limits, health alerts, shifts, and Mystery Cat Gacha', () => {
  it('blocks a cat at its session floor limit and emits urgent alert', () => {
    const nowMs = Date.parse('2026-12-01T09:05:00.000Z'); // 65 min after 08:00
    const cat = makeCat({ status: 'on_floor' });
    const logs: CatFloorLog[] = [
      {
        id: '01JLOG00000000000000000001',
        cat_id: cat.id,
        session_id: null,
        on_floor_at: '2026-12-01T08:00:00.000Z',
        off_floor_at: null,
        reason: 'shift',
      },
    ];

    const snap = computeCatWelfareSnapshot({
      cat,
      floorLogs: logs,
      healthRecords: [],
      settings: DEFAULT_WELFARE_SETTINGS, // max_floor_min_per_session = 60
      nowMs,
    });

    expect(snap.currentStintMin).toBe(65);
    expect(snap.dailyFloorMin).toBe(65);
    expect(snap.isEligibleForAssignment).toBe(false);
    expect(snap.blockReason).toBe('session_limit');
    expect(snap.alerts.some((a) => a.kind === 'session_limit_reached')).toBe(true);
  });

  it('warns when rest is due within warn_before_min and detects upcoming vaccine due date', () => {
    const nowMs = Date.parse('2026-12-01T08:52:00.000Z'); // 52 min -> 8 min remaining <= 10 min warn
    const cat = makeCat({ status: 'on_floor' });
    const logs: CatFloorLog[] = [
      {
        id: '01JLOG00000000000000000002',
        cat_id: cat.id,
        session_id: null,
        on_floor_at: '2026-12-01T08:00:00.000Z',
        off_floor_at: null,
        reason: 'shift',
      },
    ];
    const health: CatHealthRecord[] = [
      {
        id: '01JHR000000000000000000001',
        cat_id: cat.id,
        type: 'vaccine',
        recorded_on: '2025-12-10',
        due_on: '2026-12-10', // 9 days away <= 14 day warning window
        note: 'Annual booster',
        created_at: '2025-12-10T00:00:00.000Z',
      },
    ];

    const snap = computeCatWelfareSnapshot({
      cat,
      floorLogs: logs,
      healthRecords: health,
      settings: DEFAULT_WELFARE_SETTINGS,
      nowMs,
    });

    expect(snap.isEligibleForAssignment).toBe(true);
    expect(snap.nextRestInMin).toBe(8);
    expect(snap.alerts.some((a) => a.kind === 'rest_due_soon')).toBe(true);
    expect(snap.alerts.some((a) => a.kind === 'health_due')).toBe(true);
  });

  it('strictly excludes resting, off, and over-limit cats from Mystery Cat Gacha', () => {
    const nowMs = Date.parse('2026-12-01T08:20:00.000Z');
    const eligibleCat = makeCat({ id: '01JCAT_ELIGIBLE_0000000001', name: 'Yuzu', status: 'on_floor', tier: 'standard' });
    const restingCat = makeCat({ id: '01JCAT_RESTING_00000000002', name: 'Boba', status: 'resting', tier: 'standard' });
    const offCat = makeCat({ id: '01JCAT_OFF_000000000000003', name: 'Kuro', status: 'off', tier: 'vip' });

    const snapshots = [eligibleCat, restingCat, offCat].map((cat) =>
      computeCatWelfareSnapshot({
        cat,
        floorLogs: [],
        healthRecords: [],
        settings: DEFAULT_WELFARE_SETTINGS,
        nowMs,
      }),
    );

    const rolled = rollMysteryCat({ snapshots, tierFilter: 'all' });
    expect(rolled?.cat.id).toBe(eligibleCat.id);

    // VIP filter has only Kuro (off), so Gacha returns null instead of forcing an off cat
    const rolledVip = rollMysteryCat({ snapshots, tierFilter: 'vip' });
    expect(rolledVip).toBeNull();
  });

  it('persists editable welfare settings, cat shifts, and health records atomically with outbox', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const cat = (await db.cats.toCollection().first())!;

    await saveWelfareSettings(db, store.id, {
      ...DEFAULT_WELFARE_SETTINGS,
      max_floor_min_per_session: 45,
      min_rest_min: 35,
    });
    const loaded = await getWelfareSettings(db, store.id);
    expect(loaded.max_floor_min_per_session).toBe(45);
    expect(loaded.min_rest_min).toBe(35);

    await upsertCatShift(db, {
      cat_id: cat.id,
      date: getStoreDateKey(),
      start_time: '10:00',
      end_time: '18:00',
    });
    await addCatHealthRecord(db, {
      cat_id: cat.id,
      type: 'vet',
      recorded_on: '2026-12-01',
      due_on: '2026-12-12',
      note: 'Dental check',
    });

    expect(await db.cat_shifts.count()).toBe(1);
    const outboxEntities = (await db.sync_outbox.toArray()).map((o) => o.entity);
    expect(outboxEntities).toEqual(['setting', 'cat_shift', 'cat_health_record']);
  });
});
