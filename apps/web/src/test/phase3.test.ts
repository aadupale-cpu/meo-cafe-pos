import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { computeSessionElapsedSec } from '@meo/shared';
import { createDatabase, type MeoCafeDatabase } from '../db/database.ts';
import {
  applyAutoConfirmedQrPaymentLocal,
  createPendingQrPaymentLocal,
} from '../db/repositories/paymentRepo.ts';
import {
  addTreatToSession,
  computeOvertimeChargeVnd,
  endCompanionSession,
  pauseCompanionSession,
  resumeCompanionSession,
  saveOvertimeRule,
  startCompanionSession,
  swapSessionCat,
} from '../db/repositories/sessionRepo.ts';
import { seedDatabaseIfEmpty } from '../db/seed.ts';

let activeDbs: MeoCafeDatabase[] = [];

function freshDb(): MeoCafeDatabase {
  const db = createDatabase(`test_p3_${Date.now()}_${Math.random().toString(36).slice(2)}`);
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

describe('Phase 3 — Companion sessions, offline timer, overtime, welfare swap & treats', () => {
  it('preserves exact elapsed time across offline reload and pause/resume cycles', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const pkg = (await db.menu_items.where('kind').equals('session').first())!;
    const eligibleCat = (await db.cats.where('status').equals('on_floor').first())!;

    const t0 = Date.parse('2026-12-01T10:00:00.000Z');
    const { session } = await startCompanionSession(db, {
      storeId: store.id,
      userId: staff.id,
      packageItem: pkg,
      catId: eligibleCat.id,
      nowMs: t0,
    });

    // Pause after 10 minutes
    await pauseCompanionSession(db, {
      sessionId: session.id,
      storeId: store.id,
      userId: staff.id,
      nowMs: t0 + 10 * 60_000,
    });

    // Simulate reload 15 minutes later while still paused -> elapsed must still be 600s
    const reloadedPaused = (await db.companion_sessions.get(session.id))!;
    expect(
      computeSessionElapsedSec({
        startedAt: reloadedPaused.started_at,
        pausedAt: reloadedPaused.paused_at,
        pausedTotalSec: reloadedPaused.paused_total_sec,
        nowMs: t0 + 25 * 60_000,
      }),
    ).toBe(600);

    // Resume at t0 + 25m (15m pause accumulated), check at t0 + 35m -> 20m = 1200s
    const resumed = await resumeCompanionSession(db, {
      sessionId: session.id,
      storeId: store.id,
      userId: staff.id,
      nowMs: t0 + 25 * 60_000,
    });
    expect(resumed.paused_total_sec).toBe(900);
    expect(
      computeSessionElapsedSec({
        startedAt: resumed.started_at,
        pausedAt: resumed.paused_at,
        pausedTotalSec: resumed.paused_total_sec,
        nowMs: t0 + 35 * 60_000,
      }),
    ).toBe(1200);
  });

  it('adds configured overtime charge to the order on session end and confirms via Phase 1C QR flow', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const pkg30 = (await db.menu_items.toArray()).find(
      (i) => i.kind === 'session' && i.duration_min === 30,
    )!;

    // Configure 25,000 VND per 15-min block
    await saveOvertimeRule(db, store.id, {
      mode: 'per_block',
      block_min: 15,
      fee_vnd: 25_000,
    });

    const t0 = Date.parse('2026-12-01T11:00:00.000Z');
    const { session, order } = await startCompanionSession(db, {
      storeId: store.id,
      userId: staff.id,
      packageItem: pkg30,
      catId: null, // Any available
      nowMs: t0,
    });
    expect(order.total_vnd).toBe(pkg30.price_vnd);

    // End 47 minutes later -> 17 minutes overtime -> rounds up to 2 blocks = 50,000 VND
    const ended = await endCompanionSession(db, {
      sessionId: session.id,
      storeId: store.id,
      userId: staff.id,
      nowMs: t0 + 47 * 60_000,
    });
    expect(ended.overtimeVnd).toBe(50_000);
    expect(ended.order.total_vnd).toBe(pkg30.price_vnd + 50_000);

    // Flat overtime rule unit check
    expect(
      computeOvertimeChargeVnd({
        elapsedSec: 40 * 60,
        durationMin: 30,
        rule: { mode: 'flat', block_min: 15, fee_vnd: 30_000 },
      }).feeVnd,
    ).toBe(30_000);

    // Pay session order through Phase 1C QR auto-confirm flow
    const pendingQr = await createPendingQrPaymentLocal(db, {
      orderId: ended.order.id,
      amountVnd: ended.order.total_vnd,
      memoCode: 'ORDSESS99',
    });
    const paid = await applyAutoConfirmedQrPaymentLocal(db, { paymentId: pendingQr.id });
    expect(paid.payment.status).toBe('confirmed');
    expect(paid.order?.status).toBe('paid');
  });

  it('rejects swapping to a resting cat and enforces approved treat caps', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const pkg = (await db.menu_items.where('kind').equals('session').first())!;
    const treat = (await db.menu_items.where('kind').equals('treat').first())!;
    const onFloorCats = await db.cats.where('status').equals('on_floor').toArray();
    const restingCat = (await db.cats.where('status').equals('resting').first())!;

    const { session } = await startCompanionSession(db, {
      storeId: store.id,
      userId: staff.id,
      packageItem: pkg,
      catId: onFloorCats[0]!.id,
      treatItem: treat,
      treatsQty: 1,
    });

    // Swapping to resting cat MUST be rejected
    await expect(
      swapSessionCat(db, {
        sessionId: session.id,
        storeId: store.id,
        newCatId: restingCat.id,
        userId: staff.id,
      }),
    ).rejects.toThrow(/CAT_NOT_ELIGIBLE:resting/);

    // Swapping to another eligible cat succeeds and preserves history
    const swapped = await swapSessionCat(db, {
      sessionId: session.id,
      storeId: store.id,
      newCatId: onFloorCats[1]!.id,
      userId: staff.id,
    });
    expect(swapped.cat_id).toBe(onFloorCats[1]!.id);
    const history = await db.companion_session_cats.where('session_id').equals(session.id).toArray();
    expect(history).toHaveLength(2);
    expect(history[0]!.unassigned_at).not.toBeNull();
    expect(history[1]!.unassigned_at).toBeNull();

    // Default max_treats_per_session is 2; 1 already used -> 2nd succeeds, 3rd rejected
    await addTreatToSession(db, {
      sessionId: session.id,
      storeId: store.id,
      treatItem: treat,
      qty: 1,
      userId: staff.id,
    });

    await expect(
      addTreatToSession(db, {
        sessionId: session.id,
        storeId: store.id,
        treatItem: treat,
        qty: 1,
        userId: staff.id,
      }),
    ).rejects.toThrow(/TREAT_SESSION_LIMIT_EXCEEDED/);

    // All session actions wrote audit_log entries
    const auditActions = (await db.audit_logs.toArray()).map((a) => a.action);
    expect(auditActions).toContain('session.start');
    expect(auditActions).toContain('session.swap_cat');
    expect(auditActions).toContain('session.add_treat');
  });
});
