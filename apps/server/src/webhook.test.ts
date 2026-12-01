import { describe, expect, it } from 'vitest';
import { generateUlid } from '../../../packages/shared/src/index.ts';
import { buildServer } from './app.ts';

describe('Phase 1C — Bank webhooks, idempotency, memo normalization & review queue', () => {
  const SECRET = 'test_sepay_secret_key_2026';

  it('replays the same SePay webhook 3 times and confirms the payment exactly once', async () => {
    const { app } = await buildServer({ sepayWebhookSecret: SECRET });
    try {
      const orderId = generateUlid();
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/payments/qr',
        payload: {
          order_id: orderId,
          amount_vnd: 85_000,
          memo_code: 'ORD7K4M9P',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const { payment, qrUrl } = createRes.json();
      expect(payment.status).toBe('pending');
      expect(qrUrl).toContain('amount=85000');
      expect(qrUrl).toContain('addInfo=ORD7K4M9P');

      // Realistic Vietnamese bank transfer string with extra prefix & lowercase hyphenated memo
      const webhookPayload = {
        id: 99887766,
        transferType: 'in',
        transferAmount: 85_000,
        content: 'FT26335998877 ord-7k4m9p thanh toan ca phe',
        transactionDate: '2026-12-01 20:30:00',
      };

      const r1 = await app.inject({
        method: 'POST',
        url: '/webhooks/bank',
        headers: { authorization: `Apikey ${SECRET}` },
        payload: webhookPayload,
      });
      expect(r1.statusCode).toBe(200);
      expect(r1.json().duplicate).toBe(false);
      expect(r1.json().match_status).toBe('matched');
      expect(r1.json().payment_status).toBe('confirmed');

      // Replay 2nd and 3rd times — idempotent 200 with duplicate=true
      const r2 = await app.inject({
        method: 'POST',
        url: '/webhooks/bank',
        headers: { authorization: `Apikey ${SECRET}` },
        payload: webhookPayload,
      });
      const r3 = await app.inject({
        method: 'POST',
        url: '/webhooks/bank',
        headers: { authorization: `Apikey ${SECRET}` },
        payload: webhookPayload,
      });
      expect(r2.statusCode).toBe(200);
      expect(r2.json().duplicate).toBe(true);
      expect(r3.statusCode).toBe(200);
      expect(r3.json().duplicate).toBe(true);

      const getRes = await app.inject({ method: 'GET', url: `/api/payments/${payment.id}` });
      expect(getRes.json().payment.status).toBe('confirmed');
      expect(getRes.json().payment.confirm_source).toBe('auto');
    } finally {
      await app.close();
    }
  });

  it('flags wrong amount as needs_review / amount_mismatch and NEVER auto-confirms', async () => {
    const { app } = await buildServer({ sepayWebhookSecret: SECRET });
    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/payments/qr',
        payload: {
          order_id: generateUlid(),
          amount_vnd: 119_000,
          memo_code: 'ORD9A8B7C',
        },
      });
      const { payment } = createRes.json();

      const hookRes = await app.inject({
        method: 'POST',
        url: '/webhooks/bank',
        headers: { authorization: `Apikey ${SECRET}` },
        payload: {
          id: 55443322,
          transferType: 'in',
          transferAmount: 100_000, // Short by 19,000 VND!
          content: 'ORD9A8B7C',
        },
      });

      expect(hookRes.statusCode).toBe(200);
      expect(hookRes.json().match_status).toBe('amount_mismatch');
      expect(hookRes.json().payment_status).toBe('needs_review');

      const reviewRes = await app.inject({ method: 'GET', url: '/api/bank-events/review' });
      expect(reviewRes.json().payments).toHaveLength(1);
      expect(reviewRes.json().payments[0].id).toBe(payment.id);
      expect(reviewRes.json().bankEvents[0].match_status).toBe('amount_mismatch');
    } finally {
      await app.close();
    }
  });

  it('creates an unmatched bank_event for unknown memos and rejects bad webhook auth', async () => {
    const { app } = await buildServer({ sepayWebhookSecret: SECRET });
    try {
      const badAuth = await app.inject({
        method: 'POST',
        url: '/webhooks/bank',
        headers: { authorization: 'Apikey WRONG_KEY' },
        payload: { id: 1, transferType: 'in', transferAmount: 50_000, content: 'HELLO' },
      });
      expect(badAuth.statusCode).toBe(401);

      const unknownRes = await app.inject({
        method: 'POST',
        url: '/webhooks/bank',
        headers: { authorization: `Apikey ${SECRET}` },
        payload: {
          id: 77112233,
          transferType: 'in',
          transferAmount: 45_000,
          content: 'NGUYEN VAN A CHUYEN KHOAN',
        },
      });
      expect(unknownRes.statusCode).toBe(200);
      expect(unknownRes.json().match_status).toBe('unmatched');

      const reviewRes = await app.inject({ method: 'GET', url: '/api/bank-events/review' });
      expect(reviewRes.json().bankEvents).toHaveLength(1);
      expect(reviewRes.json().bankEvents[0].match_status).toBe('unmatched');
    } finally {
      await app.close();
    }
  });

  it('supports built-in dev simulator and manager manual confirmation', async () => {
    const { app } = await buildServer({ sepayWebhookSecret: SECRET, allowDevSimulator: true });
    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/payments/qr',
        payload: {
          order_id: generateUlid(),
          amount_vnd: 60_000,
          memo_code: 'ORDSIM123',
        },
      });
      const { payment } = createRes.json();

      const simRes = await app.inject({
        method: 'POST',
        url: '/api/dev/simulate-webhook',
        payload: { payment_id: payment.id, mode: 'wrong_amount' },
      });
      expect(simRes.statusCode).toBe(200);
      expect(simRes.json().payment_status).toBe('needs_review');

      const manualRes = await app.inject({
        method: 'POST',
        url: `/api/payments/${payment.id}/manual-confirm`,
        payload: {
          confirmed_by: generateUlid(),
          reason: 'Customer paid remaining 5k in cash',
        },
      });
      expect(manualRes.statusCode).toBe(200);
      expect(manualRes.json().payment.status).toBe('confirmed');
      expect(manualRes.json().payment.confirm_source).toBe('manual');
    } finally {
      await app.close();
    }
  });
});
