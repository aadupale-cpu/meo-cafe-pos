import { describe, expect, it } from 'vitest';
import {
  MenuItemSchema,
  buildDemoCafeSeedBundle,
  computeSessionElapsedSec,
  formatVnd,
  generateMemoCode,
  generateUlid,
  hashPin,
  matchesBankMemo,
  verifyPin,
} from './index.ts';

describe('@meo/shared utilities and schemas', () => {
  it('generates monotonic 26-char Crockford Base32 ULIDs', () => {
    const ids = Array.from({ length: 20 }, () => generateUlid(1_764_590_400_000));
    expect(new Set(ids).size).toBe(20);
    for (let i = 1; i < ids.length; i += 1) {
      expect(ids[i]!.length).toBe(26);
      expect(ids[i]! > ids[i - 1]!).toBe(true);
    }
  });

  it('normalizes Vietnamese bank transfer memos reliably', () => {
    const code = generateMemoCode('ORD');
    expect(code).toMatch(/^ORD[2-9A-HJ-NP-Z]{6}$/);
    expect(matchesBankMemo(`FT2633501234 ${code.toLowerCase()} thanh toan`, code)).toBe(true);
    expect(matchesBankMemo(`ORD-${code.slice(3)}`, code)).toBe(true);
    expect(matchesBankMemo('FT2633501234 WRONG999', code)).toBe(false);
  });

  it('hashes and verifies staff PINs with WebCrypto PBKDF2-SHA256', async () => {
    const hashed = await hashPin('1234', 20_000);
    expect(hashed.startsWith('pbkdf2_sha256$20000$')).toBe(true);
    expect(await verifyPin('1234', hashed)).toBe(true);
    expect(await verifyPin('9999', hashed)).toBe(false);
  });

  it('enforces integer VND and session duration constraints', () => {
    const validSession = MenuItemSchema.safeParse({
      id: generateUlid(),
      store_id: generateUlid(),
      category_id: generateUlid(),
      name_vi: 'Gói 60 phút',
      name_en: '60 min session',
      price_vnd: 119_000,
      kind: 'session',
      duration_min: 60,
      sort_order: 1,
      updated_at: new Date().toISOString(),
    });
    expect(validSession.success).toBe(true);

    const missingDuration = MenuItemSchema.safeParse({
      id: generateUlid(),
      store_id: generateUlid(),
      category_id: generateUlid(),
      name_vi: 'Gói lỗi',
      name_en: 'Broken session',
      price_vnd: 119_000,
      kind: 'session',
      duration_min: null,
      sort_order: 1,
      updated_at: new Date().toISOString(),
    });
    expect(missingDuration.success).toBe(false);

    const floatMoney = MenuItemSchema.safeParse({
      id: generateUlid(),
      store_id: generateUlid(),
      category_id: generateUlid(),
      name_vi: 'Cà phê',
      name_en: 'Coffee',
      price_vnd: 35_000.5,
      kind: 'drink',
      duration_min: null,
      sort_order: 1,
      updated_at: new Date().toISOString(),
    });
    expect(floatMoney.success).toBe(false);
  });

  it('derives companion session elapsed seconds strictly from timestamps', () => {
    const start = '2026-12-01T10:00:00.000Z';
    const pause = '2026-12-01T10:15:00.000Z';
    const now = Date.parse('2026-12-01T10:30:00.000Z');
    // While paused at 10:15 with 60s previously paused, elapsed stays 14m (840s) even at 10:30
    expect(
      computeSessionElapsedSec({
        startedAt: start,
        pausedAt: pause,
        pausedTotalSec: 60,
        nowMs: now,
      }),
    ).toBe(840);
  });

  it('formats VND cleanly and builds a complete demo seed bundle', async () => {
    expect(formatVnd(45_000, 'vi')).toContain('45');
    const bundle = await buildDemoCafeSeedBundle(15_000);
    expect(bundle.users).toHaveLength(3);
    expect(bundle.categories).toHaveLength(5);
    expect(bundle.items.length).toBeGreaterThanOrEqual(18);
    expect(bundle.cats).toHaveLength(6);
    expect(bundle.tables).toHaveLength(6);
  });
});
