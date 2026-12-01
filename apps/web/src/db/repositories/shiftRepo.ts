import {
  CashMovementSchema,
  ShiftSchema,
  generateUlid,
  nowUtcIso,
  type CashMovement,
  type Shift,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';

export interface ShiftCashSummary {
  openingCashVnd: number;
  cashSalesVnd: number;
  cashInVnd: number;
  cashOutVnd: number;
  expectedCashVnd: number;
  cashOrderCount: number;
}

export async function getOpenShift(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<Shift | null> {
  const shifts = await db.shifts.where('store_id').equals(storeId).toArray();
  const open = shifts
    .filter((s) => s.clock_out === null)
    .sort((a, b) => b.clock_in.localeCompare(a.clock_in));
  return open[0] ?? null;
}

export async function listRecentShifts(
  db: MeoCafeDatabase,
  storeId: string,
  limit = 15,
): Promise<Shift[]> {
  const shifts = await db.shifts.where('store_id').equals(storeId).toArray();
  return shifts.sort((a, b) => b.clock_in.localeCompare(a.clock_in)).slice(0, limit);
}

export async function openShift(
  db: MeoCafeDatabase,
  params: {
    storeId: string;
    userId: string;
    openingCashVnd: number;
    notes?: string;
  },
): Promise<Shift> {
  const existingOpen = await getOpenShift(db, params.storeId);
  if (existingOpen) {
    throw new Error('A shift is already open for this store');
  }

  const now = nowUtcIso();
  const shift = ShiftSchema.parse({
    id: generateUlid(),
    store_id: params.storeId,
    user_id: params.userId,
    clock_in: now,
    clock_out: null,
    opening_cash_vnd: Math.trunc(params.openingCashVnd),
    closing_cash_vnd: null,
    expected_cash_vnd: null,
    notes: params.notes ?? '',
    updated_at: now,
  });

  await db.transaction('rw', [db.shifts, db.sync_outbox], async () => {
    await db.shifts.add(shift);
    await enqueueOutbox(db, 'shift', shift.id, 'insert', shift);
  });

  return shift;
}

export async function recordCashMovement(
  db: MeoCafeDatabase,
  params: {
    shiftId: string;
    userId: string;
    kind: 'cash_in' | 'cash_out';
    amountVnd: number;
    reason: string;
  },
): Promise<CashMovement> {
  if (!params.reason.trim()) {
    throw new Error('Cash movement reason is required');
  }
  const movement = CashMovementSchema.parse({
    id: generateUlid(),
    shift_id: params.shiftId,
    user_id: params.userId,
    kind: params.kind,
    amount_vnd: Math.trunc(params.amountVnd),
    reason: params.reason.trim(),
    created_at: nowUtcIso(),
  });

  await db.transaction('rw', [db.cash_movements, db.sync_outbox], async () => {
    await db.cash_movements.add(movement);
    await enqueueOutbox(db, 'cash_movement', movement.id, 'insert', movement);
  });

  return movement;
}

export async function computeShiftCashSummary(
  db: MeoCafeDatabase,
  shiftId: string,
): Promise<ShiftCashSummary> {
  const shift = await db.shifts.get(shiftId);
  if (!shift) {
    throw new Error(`Shift not found: ${shiftId}`);
  }

  const [payments, movements] = await Promise.all([
    db.payments.where('shift_id').equals(shiftId).toArray(),
    db.cash_movements.where('shift_id').equals(shiftId).toArray(),
  ]);

  const cashPayments = payments.filter(
    (p) => p.method === 'cash' && p.status === 'confirmed',
  );
  const cashSalesVnd = cashPayments.reduce((sum, p) => sum + p.amount_vnd, 0);
  const cashInVnd = movements
    .filter((m) => m.kind === 'cash_in')
    .reduce((sum, m) => sum + m.amount_vnd, 0);
  const cashOutVnd = movements
    .filter((m) => m.kind === 'cash_out')
    .reduce((sum, m) => sum + m.amount_vnd, 0);

  const expectedCashVnd = Math.max(
    0,
    shift.opening_cash_vnd + cashSalesVnd + cashInVnd - cashOutVnd,
  );

  return {
    openingCashVnd: shift.opening_cash_vnd,
    cashSalesVnd,
    cashInVnd,
    cashOutVnd,
    expectedCashVnd,
    cashOrderCount: cashPayments.length,
  };
}

export async function closeShift(
  db: MeoCafeDatabase,
  params: {
    shiftId: string;
    closingCashVnd: number;
    notes?: string;
  },
): Promise<{ shift: Shift; summary: ShiftCashSummary; varianceVnd: number }> {
  const summary = await computeShiftCashSummary(db, params.shiftId);
  const now = nowUtcIso();

  const updated = await db.transaction('rw', [db.shifts, db.sync_outbox], async () => {
    const existing = await db.shifts.get(params.shiftId);
    if (!existing) throw new Error(`Shift not found: ${params.shiftId}`);
    if (existing.clock_out) throw new Error('Shift is already closed');

    const closed = ShiftSchema.parse({
      ...existing,
      clock_out: now,
      closing_cash_vnd: Math.trunc(params.closingCashVnd),
      expected_cash_vnd: summary.expectedCashVnd,
      notes: params.notes ?? existing.notes,
      updated_at: now,
    });

    await db.shifts.put(closed);
    await enqueueOutbox(db, 'shift', closed.id, 'update', closed);
    return closed;
  });

  return {
    shift: updated,
    summary,
    varianceVnd: (updated.closing_cash_vnd ?? 0) - summary.expectedCashVnd,
  };
}
