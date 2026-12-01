import {
  DEFAULT_SECURITY_SETTINGS,
  SecuritySettingsSchema,
  nowUtcIso,
  verifyPin,
  type SecuritySettings,
  type User,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';

export interface PinAuthResult {
  ok: boolean;
  user?: User;
  lockedUntil?: string | null;
  remainingAttempts?: number;
  errorCode?: 'USER_NOT_FOUND' | 'LOCKED' | 'INVALID_PIN';
}

export async function getSecuritySettings(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<SecuritySettings> {
  const row = await db.settings.where('[store_id+key]').equals([storeId, 'security']).first();
  if (!row) return DEFAULT_SECURITY_SETTINGS;
  try {
    return SecuritySettingsSchema.parse(JSON.parse(row.value_json));
  } catch {
    return DEFAULT_SECURITY_SETTINGS;
  }
}

export async function getUserLockoutRemainingSec(
  db: MeoCafeDatabase,
  userId: string,
  nowMs = Date.now(),
): Promise<number> {
  const lock = await db.auth_lockouts.get(userId);
  if (!lock?.locked_until) return 0;
  const remaining = Math.ceil((Date.parse(lock.locked_until) - nowMs) / 1000);
  return Math.max(0, remaining);
}

/**
 * Verifies a user's PIN offline using PBKDF2-SHA256 with persisted lockout in IndexedDB.
 * Lockout survives page reloads (5 failed PINs -> 60s lock by default).
 */
export async function verifyUserPinWithLockout(
  db: MeoCafeDatabase,
  params: {
    userId: string;
    pin: string;
    nowMs?: number;
  },
): Promise<PinAuthResult> {
  const nowMs = params.nowMs ?? Date.now();
  const user = await db.users.get(params.userId);
  if (!user || !user.active) {
    return { ok: false, errorCode: 'USER_NOT_FOUND' };
  }

  const security = await getSecuritySettings(db, user.store_id);
  const existingLock = await db.auth_lockouts.get(user.id);

  if (existingLock?.locked_until && Date.parse(existingLock.locked_until) > nowMs) {
    return {
      ok: false,
      errorCode: 'LOCKED',
      lockedUntil: existingLock.locked_until,
      remainingAttempts: 0,
    };
  }

  const matched = await verifyPin(params.pin, user.pin_hash);
  if (matched) {
    await db.auth_lockouts.delete(user.id);
    return { ok: true, user };
  }

  // If an old lock expired, restart count from 1
  const priorFailed =
    existingLock?.locked_until && Date.parse(existingLock.locked_until) <= nowMs
      ? 0
      : (existingLock?.failed_attempts ?? 0);
  const nextFailed = priorFailed + 1;
  const shouldLock = nextFailed >= security.max_pin_attempts;
  const lockedUntil = shouldLock
    ? new Date(nowMs + security.lockout_sec * 1000).toISOString()
    : null;

  await db.auth_lockouts.put({
    user_id: user.id,
    failed_attempts: nextFailed,
    locked_until: lockedUntil,
    updated_at: nowUtcIso(),
  });

  return {
    ok: false,
    errorCode: shouldLock ? 'LOCKED' : 'INVALID_PIN',
    lockedUntil,
    remainingAttempts: Math.max(0, security.max_pin_attempts - nextFailed),
  };
}

/**
 * Verifies a Manager or Owner PIN for sensitive actions (void, discount, manual confirm).
 * Staff PINs are strictly rejected.
 */
export async function verifyManagerPin(
  db: MeoCafeDatabase,
  params: { storeId: string; pin: string },
): Promise<User | null> {
  const users = await db.users.where('store_id').equals(params.storeId).toArray();
  const managers = users.filter((u) => u.active && (u.role === 'manager' || u.role === 'owner'));
  for (const manager of managers) {
    if (await verifyPin(params.pin, manager.pin_hash)) {
      return manager;
    }
  }
  return null;
}
