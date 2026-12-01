import { generateUlid, nowUtcIso, type SyncOutbox } from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';

export async function enqueueOutbox(
  db: MeoCafeDatabase,
  entity: string,
  entityId: string,
  op: SyncOutbox['op'],
  payload: unknown,
): Promise<SyncOutbox> {
  const row: SyncOutbox = {
    id: generateUlid(),
    entity,
    entity_id: entityId,
    op,
    payload_json: JSON.stringify(payload),
    created_at: nowUtcIso(),
    synced_at: null,
  };
  await db.sync_outbox.add(row);
  return row;
}

export async function getPendingOutboxCount(db: MeoCafeDatabase): Promise<number> {
  const all = await db.sync_outbox.toArray();
  return all.filter((item) => item.synced_at === null).length;
}
