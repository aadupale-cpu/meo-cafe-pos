import {
  AuditLogSchema,
  CompanionSessionCatSchema,
  CompanionSessionSchema,
  DEFAULT_OVERTIME_RULE,
  OrderLineSchema,
  OrderSchema,
  OvertimeRuleSchema,
  computeSessionElapsedSec,
  generateUlid,
  nowUtcIso,
  type Cat,
  type CompanionSession,
  type CompanionSessionCat,
  type MenuItem,
  type Order,
  type OrderLine,
  type OvertimeRule,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';
import {
  computeCatWelfareSnapshot,
  getCatTierConfigs,
  getStoreDateKey,
  getWelfareSettings,
} from './welfareRepo.ts';

export interface SessionWithDetails {
  session: CompanionSession;
  order: Order;
  lines: OrderLine[];
  currentCat: Cat | null;
  catHistory: CompanionSessionCat[];
  overtimeRule: OvertimeRule;
}

export function parseOvertimeRule(json: string): OvertimeRule {
  try {
    return OvertimeRuleSchema.parse(JSON.parse(json));
  } catch {
    return DEFAULT_OVERTIME_RULE;
  }
}

/**
 * Pure integer VND overtime calculation derived strictly from elapsed timestamps.
 */
export function computeOvertimeChargeVnd(params: {
  elapsedSec: number;
  durationMin: number;
  rule: OvertimeRule;
}): { overtimeSec: number; overtimeMin: number; feeVnd: number } {
  const allowedSec = params.durationMin * 60;
  const overtimeSec = Math.max(0, Math.floor(params.elapsedSec) - allowedSec);
  if (overtimeSec <= 0 || params.rule.fee_vnd <= 0) {
    return { overtimeSec: 0, overtimeMin: 0, feeVnd: 0 };
  }
  const overtimeMin = Math.ceil(overtimeSec / 60);
  if (params.rule.mode === 'flat') {
    return { overtimeSec, overtimeMin, feeVnd: Math.trunc(params.rule.fee_vnd) };
  }
  const blockSec = Math.max(1, params.rule.block_min) * 60;
  const blocks = Math.ceil(overtimeSec / blockSec);
  return {
    overtimeSec,
    overtimeMin,
    feeVnd: blocks * Math.trunc(params.rule.fee_vnd),
  };
}

export async function getOvertimeRule(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<OvertimeRule> {
  const row = await db.settings
    .where('[store_id+key]')
    .equals([storeId, 'overtime_rule'])
    .first();
  if (!row) return DEFAULT_OVERTIME_RULE;
  return parseOvertimeRule(row.value_json);
}

export async function saveOvertimeRule(
  db: MeoCafeDatabase,
  storeId: string,
  rule: OvertimeRule,
): Promise<OvertimeRule> {
  const parsed = OvertimeRuleSchema.parse(rule);
  const now = nowUtcIso();
  await db.transaction('rw', [db.settings, db.sync_outbox], async () => {
    const existing = await db.settings
      .where('[store_id+key]')
      .equals([storeId, 'overtime_rule'])
      .first();
    const row = {
      id: existing?.id ?? generateUlid(),
      store_id: storeId,
      key: 'overtime_rule',
      value_json: JSON.stringify(parsed),
      updated_at: now,
    };
    await db.settings.put(row);
    await enqueueOutbox(db, 'setting', row.id, existing ? 'update' : 'insert', row);
  });
  return parsed;
}

async function assertCatEligibleForSession(
  db: MeoCafeDatabase,
  storeId: string,
  catId: string,
  nowMs = Date.now(),
): Promise<Cat> {
  const cat = await db.cats.get(catId);
  if (!cat) {
    throw new Error('CAT_NOT_FOUND');
  }
  const [settings, floorLogs, healthRecords] = await Promise.all([
    getWelfareSettings(db, storeId),
    db.cat_floor_logs.where('cat_id').equals(catId).toArray(),
    db.cat_health_records.where('cat_id').equals(catId).toArray(),
  ]);
  const snapshot = computeCatWelfareSnapshot({
    cat,
    floorLogs,
    healthRecords,
    settings,
    nowMs,
  });
  if (!snapshot.isEligibleForAssignment) {
    throw new Error(`CAT_NOT_ELIGIBLE:${snapshot.blockReason ?? 'blocked'}`);
  }
  return cat;
}

export async function getCatTodayTreatsCount(
  db: MeoCafeDatabase,
  catId: string,
  nowMs = Date.now(),
): Promise<number> {
  const todayKey = getStoreDateKey(nowMs);
  const sessions = await db.companion_sessions.where('cat_id').equals(catId).toArray();
  return sessions
    .filter((s) => getStoreDateKey(Date.parse(s.started_at)) === todayKey)
    .reduce((sum, s) => sum + s.treats_used, 0);
}

export interface StartCompanionSessionInput {
  storeId: string;
  tableId?: string | null;
  shiftId?: string | null;
  customerId?: string | null;
  userId: string;
  packageItem: MenuItem;
  bundledDrinkItem?: MenuItem | null;
  catId?: string | null;
  treatItem?: MenuItem | null;
  treatsQty?: number;
  wasGacha?: boolean;
  locale?: 'vi' | 'en';
  nowMs?: number;
}

/**
 * Starts a timed companion session: validates cat welfare eligibility and treat caps,
 * then atomically creates order, order_lines, companion_session, companion_session_cat,
 * audit_log, and sync_outbox rows in one Dexie transaction.
 */
export async function startCompanionSession(
  db: MeoCafeDatabase,
  input: StartCompanionSessionInput,
): Promise<{
  session: CompanionSession;
  order: Order;
  lines: OrderLine[];
}> {
  if (input.packageItem.kind !== 'session' || !input.packageItem.duration_min) {
    throw new Error('Package item must be of kind session with duration_min');
  }

  const nowMs = input.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const locale = input.locale ?? 'vi';
  const treatsQty = Math.max(0, Math.trunc(input.treatsQty ?? 0));

  const [welfareSettings, overtimeRule, tierConfigs] = await Promise.all([
    getWelfareSettings(db, input.storeId),
    getOvertimeRule(db, input.storeId),
    getCatTierConfigs(db, input.storeId),
  ]);

  if (treatsQty > welfareSettings.max_treats_per_session) {
    throw new Error('TREAT_SESSION_LIMIT_EXCEEDED');
  }
  if (treatsQty > 0 && (!input.treatItem || input.treatItem.kind !== 'treat')) {
    throw new Error('TREAT_NOT_APPROVED');
  }

  let selectedCat: Cat | null = null;
  if (input.catId) {
    selectedCat = await assertCatEligibleForSession(db, input.storeId, input.catId, nowMs);
    if (treatsQty > 0) {
      const usedToday = await getCatTodayTreatsCount(db, selectedCat.id, nowMs);
      if (usedToday + treatsQty > selectedCat.daily_treat_limit) {
        throw new Error('TREAT_CAT_DAILY_LIMIT_EXCEEDED');
      }
    }
  }

  const orderId = generateUlid(nowMs);
  const packageLineId = generateUlid(nowMs);
  const sessionId = generateUlid(nowMs);

  const lines: OrderLine[] = [];
  const pkgLine = OrderLineSchema.parse({
    id: packageLineId,
    order_id: orderId,
    item_id: input.packageItem.id,
    name_snapshot: locale === 'vi' ? input.packageItem.name_vi : input.packageItem.name_en,
    unit_price_snapshot_vnd: input.packageItem.price_vnd,
    qty: 1,
    note: selectedCat ? `Companion: ${selectedCat.name}` : '',
    status: 'active',
    created_at: now,
  });
  lines.push(pkgLine);

  // Optional cat tier surcharge line
  if (selectedCat) {
    const tierMeta = tierConfigs.find((t) => t.tier === selectedCat!.tier);
    if (tierMeta && tierMeta.surcharge_vnd > 0) {
      lines.push(
        OrderLineSchema.parse({
          id: generateUlid(nowMs),
          order_id: orderId,
          item_id: input.packageItem.id,
          name_snapshot:
            locale === 'vi'
              ? `Phụ thu hạng ${tierMeta.label_vi} (${selectedCat.name})`
              : `${tierMeta.label_en} Tier (${selectedCat.name})`,
          unit_price_snapshot_vnd: tierMeta.surcharge_vnd,
          qty: 1,
          note: '',
          status: 'active',
          created_at: now,
        }),
      );
    }
  }

  // Optional bundled drink (0 VND when included in package)
  if (input.bundledDrinkItem) {
    const isFreeBundle = input.packageItem.includes_drink;
    lines.push(
      OrderLineSchema.parse({
        id: generateUlid(nowMs),
        order_id: orderId,
        item_id: input.bundledDrinkItem.id,
        name_snapshot:
          locale === 'vi' ? input.bundledDrinkItem.name_vi : input.bundledDrinkItem.name_en,
        unit_price_snapshot_vnd: isFreeBundle ? 0 : input.bundledDrinkItem.price_vnd,
        qty: 1,
        note: isFreeBundle ? (locale === 'vi' ? 'Kèm trong gói' : 'Included in package') : '',
        status: 'active',
        created_at: now,
      }),
    );
  }

  // Optional approved cat treats
  if (treatsQty > 0 && input.treatItem) {
    lines.push(
      OrderLineSchema.parse({
        id: generateUlid(nowMs),
        order_id: orderId,
        item_id: input.treatItem.id,
        name_snapshot: locale === 'vi' ? input.treatItem.name_vi : input.treatItem.name_en,
        unit_price_snapshot_vnd: input.treatItem.price_vnd,
        qty: treatsQty,
        note: '',
        status: 'active',
        created_at: now,
      }),
    );
  }

  const subtotalVnd = lines.reduce((sum, l) => sum + l.unit_price_snapshot_vnd * l.qty, 0);

  const order = OrderSchema.parse({
    id: orderId,
    store_id: input.storeId,
    table_id: input.tableId ?? null,
    shift_id: input.shiftId ?? null,
    customer_id: input.customerId ?? null,
    opened_by: input.userId,
    status: 'open',
    opened_at: now,
    closed_at: null,
    subtotal_vnd: subtotalVnd,
    discount_vnd: 0,
    discount_type: 'none',
    discount_reason: null,
    total_vnd: subtotalVnd,
    void_reason: null,
    updated_at: now,
  });

  const session = CompanionSessionSchema.parse({
    id: sessionId,
    order_line_id: packageLineId,
    table_id: input.tableId ?? null,
    cat_id: selectedCat?.id ?? null,
    status: 'active',
    duration_min: input.packageItem.duration_min,
    started_at: now,
    paused_at: null,
    ended_at: null,
    paused_total_sec: 0,
    was_gacha: Boolean(input.wasGacha),
    treats_used: treatsQty,
    overtime_rule_json: JSON.stringify(overtimeRule),
    updated_at: now,
  });

  const sessionCat: CompanionSessionCat | null = selectedCat
    ? CompanionSessionCatSchema.parse({
        id: generateUlid(nowMs),
        session_id: sessionId,
        cat_id: selectedCat.id,
        assigned_at: now,
        unassigned_at: null,
        reason: input.wasGacha ? 'gacha_start' : 'session_start',
      })
    : null;

  const audit = AuditLogSchema.parse({
    id: generateUlid(nowMs),
    store_id: input.storeId,
    user_id: input.userId,
    action: 'session.start',
    entity: 'companion_session',
    entity_id: session.id,
    before_json: null,
    after_json: JSON.stringify(session),
    reason: selectedCat ? `Assigned ${selectedCat.name}` : 'Any available cat',
    created_at: now,
  });

  await db.transaction(
    'rw',
    [
      db.orders,
      db.order_lines,
      db.companion_sessions,
      db.companion_session_cats,
      db.audit_logs,
      db.sync_outbox,
    ],
    async () => {
      await db.orders.add(order);
      await enqueueOutbox(db, 'order', order.id, 'insert', order);

      for (const line of lines) {
        await db.order_lines.add(line);
        await enqueueOutbox(db, 'order_line', line.id, 'insert', line);
      }

      await db.companion_sessions.add(session);
      await enqueueOutbox(db, 'companion_session', session.id, 'insert', session);

      if (sessionCat) {
        await db.companion_session_cats.add(sessionCat);
        await enqueueOutbox(db, 'companion_session_cat', sessionCat.id, 'insert', sessionCat);
      }

      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);
    },
  );

  return { session, order, lines };
}

export async function pauseCompanionSession(
  db: MeoCafeDatabase,
  params: { sessionId: string; storeId: string; userId: string; nowMs?: number },
): Promise<CompanionSession> {
  const nowMs = params.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();

  return db.transaction(
    'rw',
    [db.companion_sessions, db.audit_logs, db.sync_outbox],
    async () => {
      const existing = await db.companion_sessions.get(params.sessionId);
      if (!existing) throw new Error('SESSION_NOT_FOUND');
      if (existing.status !== 'active') return existing;

      const updated = CompanionSessionSchema.parse({
        ...existing,
        status: 'paused',
        paused_at: now,
        updated_at: now,
      });

      const audit = AuditLogSchema.parse({
        id: generateUlid(nowMs),
        store_id: params.storeId,
        user_id: params.userId,
        action: 'session.pause',
        entity: 'companion_session',
        entity_id: existing.id,
        before_json: JSON.stringify(existing),
        after_json: JSON.stringify(updated),
        reason: 'Paused session',
        created_at: now,
      });

      await db.companion_sessions.put(updated);
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'companion_session', updated.id, 'update', updated);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);
      return updated;
    },
  );
}

export async function resumeCompanionSession(
  db: MeoCafeDatabase,
  params: { sessionId: string; storeId: string; userId: string; nowMs?: number },
): Promise<CompanionSession> {
  const nowMs = params.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();

  return db.transaction(
    'rw',
    [db.companion_sessions, db.audit_logs, db.sync_outbox],
    async () => {
      const existing = await db.companion_sessions.get(params.sessionId);
      if (!existing) throw new Error('SESSION_NOT_FOUND');
      if (existing.status !== 'paused' || !existing.paused_at) return existing;

      const addedPauseSec = Math.max(
        0,
        Math.floor((nowMs - Date.parse(existing.paused_at)) / 1000),
      );
      const updated = CompanionSessionSchema.parse({
        ...existing,
        status: 'active',
        paused_at: null,
        paused_total_sec: existing.paused_total_sec + addedPauseSec,
        updated_at: now,
      });

      const audit = AuditLogSchema.parse({
        id: generateUlid(nowMs),
        store_id: params.storeId,
        user_id: params.userId,
        action: 'session.resume',
        entity: 'companion_session',
        entity_id: existing.id,
        before_json: JSON.stringify(existing),
        after_json: JSON.stringify(updated),
        reason: `Resumed after ${addedPauseSec}s pause`,
        created_at: now,
      });

      await db.companion_sessions.put(updated);
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'companion_session', updated.id, 'update', updated);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);
      return updated;
    },
  );
}

/**
 * Swaps the assigned cat mid-session after verifying welfare eligibility.
 * Preserves full history in companion_session_cats for accurate per-cat reports.
 */
export async function swapSessionCat(
  db: MeoCafeDatabase,
  params: {
    sessionId: string;
    storeId: string;
    newCatId: string;
    userId: string;
    reason?: string;
    nowMs?: number;
  },
): Promise<CompanionSession> {
  const nowMs = params.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();

  // Enforce welfare guard BEFORE swap
  const newCat = await assertCatEligibleForSession(db, params.storeId, params.newCatId, nowMs);

  return db.transaction(
    'rw',
    [db.companion_sessions, db.companion_session_cats, db.audit_logs, db.sync_outbox],
    async () => {
      const existing = await db.companion_sessions.get(params.sessionId);
      if (!existing) throw new Error('SESSION_NOT_FOUND');
      if (existing.status === 'ended') throw new Error('SESSION_ALREADY_ENDED');

      const history = await db.companion_session_cats
        .where('session_id')
        .equals(existing.id)
        .toArray();
      const openAssignment = history.find((h) => h.unassigned_at === null);
      if (openAssignment) {
        const closed = CompanionSessionCatSchema.parse({
          ...openAssignment,
          unassigned_at: now,
          reason: params.reason ?? 'swapped',
        });
        await db.companion_session_cats.put(closed);
        await enqueueOutbox(db, 'companion_session_cat', closed.id, 'update', closed);
      }

      const newAssignment = CompanionSessionCatSchema.parse({
        id: generateUlid(nowMs),
        session_id: existing.id,
        cat_id: newCat.id,
        assigned_at: now,
        unassigned_at: null,
        reason: params.reason ?? 'mid_session_swap',
      });
      await db.companion_session_cats.add(newAssignment);
      await enqueueOutbox(db, 'companion_session_cat', newAssignment.id, 'insert', newAssignment);

      const updated = CompanionSessionSchema.parse({
        ...existing,
        cat_id: newCat.id,
        updated_at: now,
      });
      await db.companion_sessions.put(updated);
      await enqueueOutbox(db, 'companion_session', updated.id, 'update', updated);

      const audit = AuditLogSchema.parse({
        id: generateUlid(nowMs),
        store_id: params.storeId,
        user_id: params.userId,
        action: 'session.swap_cat',
        entity: 'companion_session',
        entity_id: existing.id,
        before_json: JSON.stringify({ cat_id: existing.cat_id }),
        after_json: JSON.stringify({ cat_id: newCat.id }),
        reason: params.reason ?? `Swapped to ${newCat.name}`,
        created_at: now,
      });
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);

      return updated;
    },
  );
}

/**
 * Adds an approved cat treat to an active session, enforcing session & daily cat caps.
 */
export async function addTreatToSession(
  db: MeoCafeDatabase,
  params: {
    sessionId: string;
    storeId: string;
    treatItem: MenuItem;
    qty?: number;
    userId: string;
    locale?: 'vi' | 'en';
    nowMs?: number;
  },
): Promise<{ session: CompanionSession; order: Order }> {
  if (params.treatItem.kind !== 'treat') {
    throw new Error('TREAT_NOT_APPROVED');
  }
  const qty = Math.max(1, Math.trunc(params.qty ?? 1));
  const nowMs = params.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const locale = params.locale ?? 'vi';

  const existing = await db.companion_sessions.get(params.sessionId);
  if (!existing) throw new Error('SESSION_NOT_FOUND');
  if (existing.status === 'ended') throw new Error('SESSION_ALREADY_ENDED');

  const welfare = await getWelfareSettings(db, params.storeId);
  if (existing.treats_used + qty > welfare.max_treats_per_session) {
    throw new Error('TREAT_SESSION_LIMIT_EXCEEDED');
  }

  if (existing.cat_id) {
    const cat = await db.cats.get(existing.cat_id);
    if (cat) {
      const usedToday = await getCatTodayTreatsCount(db, cat.id, nowMs);
      if (usedToday + qty > cat.daily_treat_limit) {
        throw new Error('TREAT_CAT_DAILY_LIMIT_EXCEEDED');
      }
    }
  }

  const pkgLine = await db.order_lines.get(existing.order_line_id);
  if (!pkgLine) throw new Error('ORDER_LINE_NOT_FOUND');

  return db.transaction(
    'rw',
    [db.orders, db.order_lines, db.companion_sessions, db.audit_logs, db.sync_outbox],
    async () => {
      const order = await db.orders.get(pkgLine.order_id);
      if (!order) throw new Error('ORDER_NOT_FOUND');

      const treatLine = OrderLineSchema.parse({
        id: generateUlid(nowMs),
        order_id: order.id,
        item_id: params.treatItem.id,
        name_snapshot: locale === 'vi' ? params.treatItem.name_vi : params.treatItem.name_en,
        unit_price_snapshot_vnd: params.treatItem.price_vnd,
        qty,
        note: '',
        status: 'active',
        created_at: now,
      });

      const addedVnd = treatLine.unit_price_snapshot_vnd * treatLine.qty;
      const updatedOrder = OrderSchema.parse({
        ...order,
        subtotal_vnd: order.subtotal_vnd + addedVnd,
        total_vnd: Math.max(0, order.subtotal_vnd + addedVnd - order.discount_vnd),
        updated_at: now,
      });

      const updatedSession = CompanionSessionSchema.parse({
        ...existing,
        treats_used: existing.treats_used + qty,
        updated_at: now,
      });

      const audit = AuditLogSchema.parse({
        id: generateUlid(nowMs),
        store_id: params.storeId,
        user_id: params.userId,
        action: 'session.add_treat',
        entity: 'companion_session',
        entity_id: existing.id,
        before_json: JSON.stringify({ treats_used: existing.treats_used }),
        after_json: JSON.stringify({ treats_used: updatedSession.treats_used }),
        reason: `${qty}x ${treatLine.name_snapshot}`,
        created_at: now,
      });

      await db.order_lines.add(treatLine);
      await db.orders.put(updatedOrder);
      await db.companion_sessions.put(updatedSession);
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'order_line', treatLine.id, 'insert', treatLine);
      await enqueueOutbox(db, 'order', updatedOrder.id, 'update', updatedOrder);
      await enqueueOutbox(db, 'companion_session', updatedSession.id, 'update', updatedSession);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);

      return { session: updatedSession, order: updatedOrder };
    },
  );
}

/**
 * Ends a companion session, computes exact elapsed & overtime fee strictly from timestamps,
 * appends an overtime order line if applicable, and logs to audit_log + sync_outbox.
 */
export async function endCompanionSession(
  db: MeoCafeDatabase,
  params: {
    sessionId: string;
    storeId: string;
    userId: string;
    locale?: 'vi' | 'en';
    nowMs?: number;
  },
): Promise<{
  session: CompanionSession;
  order: Order;
  elapsedSec: number;
  overtimeVnd: number;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const locale = params.locale ?? 'vi';

  const existing = await db.companion_sessions.get(params.sessionId);
  if (!existing) throw new Error('SESSION_NOT_FOUND');

  const pkgLine = await db.order_lines.get(existing.order_line_id);
  if (!pkgLine) throw new Error('ORDER_LINE_NOT_FOUND');

  const elapsedSec = computeSessionElapsedSec({
    startedAt: existing.started_at,
    endedAt: existing.ended_at,
    pausedAt: existing.paused_at,
    pausedTotalSec: existing.paused_total_sec,
    nowMs,
  });

  const rule = parseOvertimeRule(existing.overtime_rule_json);
  const { overtimeMin, feeVnd } = computeOvertimeChargeVnd({
    elapsedSec,
    durationMin: existing.duration_min,
    rule,
  });

  return db.transaction(
    'rw',
    [
      db.orders,
      db.order_lines,
      db.companion_sessions,
      db.companion_session_cats,
      db.audit_logs,
      db.sync_outbox,
    ],
    async () => {
      const order = await db.orders.get(pkgLine.order_id);
      if (!order) throw new Error('ORDER_NOT_FOUND');

      if (existing.status === 'ended') {
        return { session: existing, order, elapsedSec, overtimeVnd: 0 };
      }

      // Close open cat assignment
      const history = await db.companion_session_cats
        .where('session_id')
        .equals(existing.id)
        .toArray();
      const openAssignment = history.find((h) => h.unassigned_at === null);
      if (openAssignment) {
        const closed = CompanionSessionCatSchema.parse({
          ...openAssignment,
          unassigned_at: now,
          reason: 'session_ended',
        });
        await db.companion_session_cats.put(closed);
        await enqueueOutbox(db, 'companion_session_cat', closed.id, 'update', closed);
      }

      let updatedOrder = order;
      if (feeVnd > 0) {
        const overtimeLine = OrderLineSchema.parse({
          id: generateUlid(nowMs),
          order_id: order.id,
          item_id: pkgLine.item_id,
          name_snapshot:
            locale === 'vi'
              ? `Phụ thu quá giờ (+${overtimeMin} phút)`
              : `Overtime Charge (+${overtimeMin} min)`,
          unit_price_snapshot_vnd: feeVnd,
          qty: 1,
          note: `Rule: ${rule.mode}`,
          status: 'active',
          created_at: now,
        });
        await db.order_lines.add(overtimeLine);
        await enqueueOutbox(db, 'order_line', overtimeLine.id, 'insert', overtimeLine);

        const nextSubtotal = order.subtotal_vnd + feeVnd;
        updatedOrder = OrderSchema.parse({
          ...order,
          subtotal_vnd: nextSubtotal,
          total_vnd: Math.max(0, nextSubtotal - order.discount_vnd),
          updated_at: now,
        });
        await db.orders.put(updatedOrder);
        await enqueueOutbox(db, 'order', updatedOrder.id, 'update', updatedOrder);
      }

      const finalPausedSec =
        existing.status === 'paused' && existing.paused_at
          ? existing.paused_total_sec +
            Math.max(0, Math.floor((nowMs - Date.parse(existing.paused_at)) / 1000))
          : existing.paused_total_sec;

      const updatedSession = CompanionSessionSchema.parse({
        ...existing,
        status: 'ended',
        paused_at: null,
        paused_total_sec: finalPausedSec,
        ended_at: now,
        updated_at: now,
      });
      await db.companion_sessions.put(updatedSession);
      await enqueueOutbox(db, 'companion_session', updatedSession.id, 'update', updatedSession);

      const audit = AuditLogSchema.parse({
        id: generateUlid(nowMs),
        store_id: params.storeId,
        user_id: params.userId,
        action: 'session.end',
        entity: 'companion_session',
        entity_id: existing.id,
        before_json: JSON.stringify(existing),
        after_json: JSON.stringify(updatedSession),
        reason: feeVnd > 0 ? `Ended with overtime +${overtimeMin}m (${feeVnd} VND)` : 'Ended on time',
        created_at: now,
      });
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);

      return { session: updatedSession, order: updatedOrder, elapsedSec, overtimeVnd: feeVnd };
    },
  );
}

export async function listSessionsWithDetails(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<SessionWithDetails[]> {
  const [sessions, allOrders, allLines, allCats, allHistory] = await Promise.all([
    db.companion_sessions.toArray(),
    db.orders.where('store_id').equals(storeId).toArray(),
    db.order_lines.toArray(),
    db.cats.where('store_id').equals(storeId).toArray(),
    db.companion_session_cats.toArray(),
  ]);

  const orderMap = new Map(allOrders.map((o) => [o.id, o]));
  const catMap = new Map(allCats.map((c) => [c.id, c]));
  const lineById = new Map(allLines.map((l) => [l.id, l]));

  const linesByOrder = new Map<string, OrderLine[]>();
  for (const l of allLines) {
    const arr = linesByOrder.get(l.order_id) ?? [];
    arr.push(l);
    linesByOrder.set(l.order_id, arr);
  }

  const historyBySession = new Map<string, CompanionSessionCat[]>();
  for (const h of allHistory) {
    const arr = historyBySession.get(h.session_id) ?? [];
    arr.push(h);
    historyBySession.set(h.session_id, arr);
  }

  const results: SessionWithDetails[] = [];
  for (const session of sessions) {
    const pkgLine = lineById.get(session.order_line_id);
    if (!pkgLine) continue;
    const order = orderMap.get(pkgLine.order_id);
    if (!order) continue;
    results.push({
      session,
      order,
      lines: (linesByOrder.get(order.id) ?? []).filter((l) => l.status === 'active'),
      currentCat: session.cat_id ? (catMap.get(session.cat_id) ?? null) : null,
      catHistory: (historyBySession.get(session.id) ?? []).sort((a, b) =>
        a.assigned_at.localeCompare(b.assigned_at),
      ),
      overtimeRule: parseOvertimeRule(session.overtime_rule_json),
    });
  }

  return results.sort((a, b) => {
    const aActive = a.session.status !== 'ended' ? 0 : 1;
    const bActive = b.session.status !== 'ended' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return b.session.started_at.localeCompare(a.session.started_at);
  });
}
