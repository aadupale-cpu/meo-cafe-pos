import {
  CatFloorLogSchema,
  CatSchema,
  generateUlid,
  nowUtcIso,
  type Cat,
  type CatFloorLog,
  type CatStatus,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';

export async function listActiveCats(db: MeoCafeDatabase, storeId: string): Promise<Cat[]> {
  const all = await db.cats.where('store_id').equals(storeId).toArray();
  return all.filter((c) => c.active);
}

/**
 * One-tap cat status transition (on_floor | resting | off).
 * Atomically updates cat status, closes/opens cat_floor_log, and enqueues sync_outbox.
 */
export async function updateCatStatus(
  db: MeoCafeDatabase,
  params: {
    catId: string;
    newStatus: CatStatus;
    reason?: string;
    minRestMin?: number;
  },
): Promise<{ cat: Cat; floorLog: CatFloorLog | null }> {
  return db.transaction('rw', [db.cats, db.cat_floor_logs, db.sync_outbox], async () => {
    const existing = await db.cats.get(params.catId);
    if (!existing) {
      throw new Error(`Cat not found: ${params.catId}`);
    }

    const now = nowUtcIso();
    const restUntil =
      params.newStatus === 'resting'
        ? new Date(Date.now() + (params.minRestMin ?? 30) * 60_000).toISOString()
        : null;

    const updatedCat = CatSchema.parse({
      ...existing,
      status: params.newStatus,
      status_changed_at: now,
      rest_until: restUntil,
      updated_at: now,
    });

    await db.cats.put(updatedCat);
    await enqueueOutbox(db, 'cat', updatedCat.id, 'update', updatedCat);

    // Close any open floor log for this cat
    const logs = await db.cat_floor_logs.where('cat_id').equals(existing.id).toArray();
    const openLog = logs.find((l) => l.off_floor_at === null);
    let resultLog: CatFloorLog | null = null;

    if (openLog && params.newStatus !== 'on_floor') {
      const closedLog = CatFloorLogSchema.parse({
        ...openLog,
        off_floor_at: now,
        reason: params.reason ?? params.newStatus,
      });
      await db.cat_floor_logs.put(closedLog);
      await enqueueOutbox(db, 'cat_floor_log', closedLog.id, 'update', closedLog);
      resultLog = closedLog;
    } else if (!openLog && params.newStatus === 'on_floor') {
      const newLog = CatFloorLogSchema.parse({
        id: generateUlid(),
        cat_id: existing.id,
        session_id: null,
        on_floor_at: now,
        off_floor_at: null,
        reason: params.reason ?? 'on_floor',
      });
      await db.cat_floor_logs.add(newLog);
      await enqueueOutbox(db, 'cat_floor_log', newLog.id, 'insert', newLog);
      resultLog = newLog;
    }

    return { cat: updatedCat, floorLog: resultLog };
  });
}

export async function upsertCat(db: MeoCafeDatabase, cat: Cat): Promise<Cat> {
  const parsed = CatSchema.parse({ ...cat, updated_at: nowUtcIso() });
  await db.transaction('rw', [db.cats, db.sync_outbox], async () => {
    const exists = Boolean(await db.cats.get(parsed.id));
    await db.cats.put(parsed);
    await enqueueOutbox(db, 'cat', parsed.id, exists ? 'update' : 'insert', parsed);
  });
  return parsed;
}
