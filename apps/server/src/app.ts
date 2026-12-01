import { EventEmitter } from 'node:events';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  buildVietQrImageUrl,
  generateMemoCode,
  generateUlid,
  getBankProviderAdapter,
  type Payment,
} from '../../../packages/shared/src/index.ts';
import { SqliteServerDb, type ServerDbAdapter } from './db/adapter.ts';

export interface BuildServerOptions {
  db?: ServerDbAdapter;
  logger?: boolean;
  sepayWebhookSecret?: string;
  allowDevSimulator?: boolean;
}

const CreateQrPaymentBodySchema = z.object({
  id: z.string().min(10).max(32).optional(),
  order_id: z.string().min(10).max(32),
  shift_id: z.string().nullable().optional(),
  amount_vnd: z.number().int().positive(),
  memo_code: z.string().min(4).max(32).optional(),
  bank_bin: z.string().min(4).max(16).default('970422'),
  bank_account_no: z.string().min(4).max(32).default('0000123456789'),
  bank_account_name: z.string().min(1).max(80).default('MEO MAY CAFE DEMO'),
});

const ManualConfirmBodySchema = z.object({
  confirmed_by: z.string().min(1),
  reason: z.string().min(1),
  proof_photo_uri: z.string().nullable().optional(),
});

const SimulateWebhookBodySchema = z.object({
  payment_id: z.string().optional(),
  mode: z.enum(['exact', 'wrong_amount', 'unmatched']).default('exact'),
  memo_code: z.string().optional(),
  amount_vnd: z.number().int().positive().optional(),
});

export async function buildServer(options: BuildServerOptions = {}): Promise<{
  app: FastifyInstance;
  db: ServerDbAdapter;
}> {
  const db = options.db ?? new SqliteServerDb(process.env.SQLITE_PATH || ':memory:');
  await db.init();

  const sepaySecret = options.sepayWebhookSecret ?? process.env.SEPAY_WEBHOOK_SECRET ?? '';
  const allowDevSimulator =
    options.allowDevSimulator ?? process.env.ALLOW_DEV_SIMULATOR !== 'false';

  const paymentEvents = new EventEmitter();
  paymentEvents.setMaxListeners(200);

  const emitPaymentUpdate = (payment: Payment | null) => {
    if (!payment) return;
    paymentEvents.emit(`payment:${payment.id}`, payment);
  };

  const app = Fastify({ logger: options.logger ?? false });

  // Clean CORS headers for local PWA -> API communication
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  app.get('/health', async () => {
    const dbOk = await db.ping();
    return {
      ok: dbOk,
      service: 'meo-cafe-pos-server',
      phase: '1C',
      dbEngine: db.engine,
      webhookConfigured: Boolean(sepaySecret),
      devSimulatorEnabled: allowDevSimulator,
      timestamp: new Date().toISOString(),
    };
  });

  // Create pending QR payment and return dynamic VietQR image URL
  app.post('/api/payments/qr', async (request, reply) => {
    const parsed = CreateQrPaymentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: 'Invalid QR payment payload' });
    }
    const data = parsed.data;
    const memoCode = (data.memo_code ?? generateMemoCode('ORD')).toUpperCase();

    const payment = await db.createPendingQrPayment({
      id: data.id,
      order_id: data.order_id,
      shift_id: data.shift_id ?? null,
      amount_vnd: data.amount_vnd,
      memo_code: memoCode,
    });

    const qrUrl = buildVietQrImageUrl({
      bankBin: data.bank_bin,
      accountNo: data.bank_account_no,
      accountName: data.bank_account_name,
      amountVnd: payment.amount_vnd,
      memoCode,
    });

    return reply.code(201).send({ ok: true, payment, qrUrl });
  });

  // Polling fallback endpoint (called every 5s if SSE is unavailable)
  app.get<{ Params: { id: string } }>('/api/payments/:id', async (request, reply) => {
    const payment = await db.getPayment(request.params.id);
    if (!payment) {
      return reply.code(404).send({ ok: false, error: 'Payment not found' });
    }
    return { ok: true, payment };
  });

  // Real-time Server-Sent Events push for QR payment status changes
  app.get<{ Params: { id: string } }>('/api/payments/:id/events', async (request, reply) => {
    const payment = await db.getPayment(request.params.id);
    if (!payment) {
      return reply.code(404).send({ ok: false, error: 'Payment not found' });
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const sendEvent = (eventName: string, payload: unknown) => {
      reply.raw.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent('payment', payment);

    const listener = (updated: Payment) => {
      sendEvent('payment', updated);
    };
    const channel = `payment:${payment.id}`;
    paymentEvents.on(channel, listener);

    const heartbeat = setInterval(() => {
      reply.raw.write(': keepalive\n\n');
    }, 15_000);

    request.raw.on('close', () => {
      clearInterval(heartbeat);
      paymentEvents.off(channel, listener);
    });

    return reply;
  });

  // Bank webhook receiver (SePay default, swappable via provider adapter)
  const handleBankWebhook = async (
    providerName: string,
    headers: Record<string, string | string[] | undefined>,
    body: unknown,
  ) => {
    const adapter = getBankProviderAdapter(providerName);
    const rawBody = JSON.stringify(body ?? {});

    // Verify provider authentication when configured (or strictly for non-demo providers)
    if (adapter.name !== 'demo') {
      if (!sepaySecret) {
        return { statusCode: 503, payload: { ok: false, error: 'Webhook secret not configured' } };
      }
      if (!adapter.verify(headers, rawBody, sepaySecret)) {
        return { statusCode: 401, payload: { ok: false, error: 'Invalid webhook credentials' } };
      }
    }

    const transfer = adapter.parse(body);
    if (!transfer) {
      return { statusCode: 400, payload: { ok: false, error: 'Invalid webhook payload' } };
    }

    // Ignore outgoing transfers cleanly with 2xx
    if (transfer.transferType !== 'in') {
      return { statusCode: 200, payload: { ok: true, ignored: true, reason: 'outgoing_transfer' } };
    }

    const outcome = await db.processBankWebhook({
      provider: transfer.provider,
      provider_txn_id: transfer.providerTxnId,
      amount_vnd: transfer.amountVnd,
      memo_raw: transfer.memoRaw,
      received_at: transfer.receivedAt,
      payload_json: rawBody,
    });

    if (!outcome.duplicate && outcome.matchedPayment) {
      emitPaymentUpdate(outcome.matchedPayment);
    }

    return {
      statusCode: 200,
      payload: {
        ok: true,
        duplicate: outcome.duplicate,
        match_status: outcome.bankEvent.match_status,
        bank_event_id: outcome.bankEvent.id,
        payment_status: outcome.matchedPayment?.status ?? null,
      },
    };
  };

  app.post('/webhooks/bank', async (request, reply) => {
    const result = await handleBankWebhook('sepay', request.headers, request.body);
    return reply.code(result.statusCode).send(result.payload);
  });

  app.post<{ Params: { provider: string } }>('/webhooks/bank/:provider', async (request, reply) => {
    const result = await handleBankWebhook(
      request.params.provider,
      request.headers,
      request.body,
    );
    return reply.code(result.statusCode).send(result.payload);
  });

  // Manager review queue for unmatched / amount_mismatch events
  app.get('/api/bank-events/review', async () => {
    const review = await db.listReviewItems();
    return { ok: true, ...review };
  });

  // Manager manual confirm endpoint (requires manager PIN verified on client + reason)
  app.post<{ Params: { id: string } }>(
    '/api/payments/:id/manual-confirm',
    async (request, reply) => {
      const parsed = ManualConfirmBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ ok: false, error: 'Reason and manager ID are required' });
      }
      const updated = await db.manualConfirmPayment({
        paymentId: request.params.id,
        confirmedBy: parsed.data.confirmed_by,
        reason: parsed.data.reason,
        proofPhotoUri: parsed.data.proof_photo_uri ?? null,
      });
      if (!updated) {
        return reply.code(404).send({ ok: false, error: 'Payment not found' });
      }
      emitPaymentUpdate(updated);
      return { ok: true, payment: updated };
    },
  );

  // Built-in Demo / Dev Webhook Simulator
  app.post('/api/dev/simulate-webhook', async (request, reply) => {
    if (!allowDevSimulator) {
      return reply.code(403).send({ ok: false, error: 'Dev simulator disabled' });
    }
    const parsed = SimulateWebhookBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, error: 'Invalid simulation payload' });
    }

    const { payment_id, mode } = parsed.data;
    const payment = payment_id ? await db.getPayment(payment_id) : null;

    let amountVnd = parsed.data.amount_vnd ?? payment?.amount_vnd ?? 50_000;
    let memoRaw = parsed.data.memo_code ?? payment?.memo_code ?? 'ORDUNKNOWN';

    if (mode === 'exact' && payment) {
      amountVnd = payment.amount_vnd;
      memoRaw = `FT26335DEMO ${payment.memo_code ?? ''} THANH TOAN`;
    } else if (mode === 'wrong_amount' && payment) {
      amountVnd = Math.max(1000, payment.amount_vnd - 5000);
      memoRaw = `FT26335DEMO ${payment.memo_code ?? ''} SHORT`;
    } else if (mode === 'unmatched') {
      memoRaw = `FT26335DEMO UNKNOWN-${generateUlid().slice(-5)}`;
    }

    const result = await handleBankWebhook('demo', {}, {
      providerTxnId: `DEMO-${generateUlid()}`,
      amountVnd,
      memoRaw,
    });
    return reply.code(result.statusCode).send(result.payload);
  });

  app.addHook('onClose', async () => {
    await db.close();
  });

  return { app, db };
}
