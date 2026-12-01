import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  generateUlid,
  matchesBankMemo,
  nowUtcIso,
  type BankEvent,
  type Payment,
} from '../../../../packages/shared/src/index.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface CreatePendingQrInput {
  id?: string;
  order_id: string;
  shift_id?: string | null;
  amount_vnd: number;
  memo_code: string;
  created_at?: string;
}

export interface ProcessWebhookInput {
  provider: string;
  provider_txn_id: string;
  amount_vnd: number;
  memo_raw: string;
  received_at: string;
  payload_json: string;
}

export interface ProcessWebhookOutcome {
  duplicate: boolean;
  bankEvent: BankEvent;
  matchedPayment: Payment | null;
}

export interface ServerDbAdapter {
  readonly engine: 'sqlite' | 'postgres';
  init(): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
  createPendingQrPayment(input: CreatePendingQrInput): Promise<Payment>;
  getPayment(paymentId: string): Promise<Payment | null>;
  processBankWebhook(input: ProcessWebhookInput): Promise<ProcessWebhookOutcome>;
  manualConfirmPayment(params: {
    paymentId: string;
    confirmedBy: string;
    reason: string;
    proofPhotoUri?: string | null;
  }): Promise<Payment | null>;
  listReviewItems(): Promise<{ bankEvents: BankEvent[]; payments: Payment[] }>;
}

function rowToPayment(row: Record<string, unknown>): Payment {
  return {
    id: String(row.id),
    order_id: String(row.order_id),
    shift_id: row.shift_id ? String(row.shift_id) : null,
    method: row.method as Payment['method'],
    amount_vnd: Number(row.amount_vnd),
    tendered_vnd: row.tendered_vnd !== null && row.tendered_vnd !== undefined ? Number(row.tendered_vnd) : null,
    change_vnd: row.change_vnd !== null && row.change_vnd !== undefined ? Number(row.change_vnd) : null,
    status: row.status as Payment['status'],
    memo_code: row.memo_code ? String(row.memo_code) : null,
    confirm_source: (row.confirm_source as Payment['confirm_source']) ?? null,
    confirmed_by: row.confirmed_by ? String(row.confirmed_by) : null,
    confirmed_at: row.confirmed_at ? String(row.confirmed_at) : null,
    manual_reason: row.manual_reason ? String(row.manual_reason) : null,
    proof_photo_uri: row.proof_photo_uri ? String(row.proof_photo_uri) : null,
    created_at: String(row.created_at),
  };
}

function rowToBankEvent(row: Record<string, unknown>): BankEvent {
  return {
    id: String(row.id),
    provider: String(row.provider),
    provider_txn_id: String(row.provider_txn_id),
    amount_vnd: Number(row.amount_vnd),
    memo_raw: String(row.memo_raw),
    received_at: String(row.received_at),
    payload_json: String(row.payload_json),
    matched_payment_id: row.matched_payment_id ? String(row.matched_payment_id) : null,
    match_status: row.match_status as BankEvent['match_status'],
  };
}

/**
 * Embedded SQLite adapter powered by Node 24's built-in `node:sqlite`.
 * Implements the full Phase 1C payment + idempotent bank_event matching contract.
 */
export class SqliteServerDb implements ServerDbAdapter {
  readonly engine = 'sqlite' as const;
  readonly sqlite: DatabaseSync;

  constructor(filename = ':memory:') {
    this.sqlite = new DatabaseSync(filename);
  }

  async init(): Promise<void> {
    const ddl = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
    this.sqlite.exec(ddl);
  }

  async ping(): Promise<boolean> {
    const row = this.sqlite.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  async close(): Promise<void> {
    this.sqlite.close();
  }

  async createPendingQrPayment(input: CreatePendingQrInput): Promise<Payment> {
    const payment: Payment = {
      id: input.id ?? generateUlid(),
      order_id: input.order_id,
      shift_id: input.shift_id ?? null,
      method: 'qr_transfer',
      amount_vnd: Math.trunc(input.amount_vnd),
      tendered_vnd: null,
      change_vnd: null,
      status: 'pending',
      memo_code: input.memo_code.trim().toUpperCase(),
      confirm_source: null,
      confirmed_by: null,
      confirmed_at: null,
      manual_reason: null,
      proof_photo_uri: null,
      created_at: input.created_at ?? nowUtcIso(),
    };

    this.sqlite
      .prepare(
        `INSERT INTO payments (
          id, order_id, shift_id, method, amount_vnd, tendered_vnd, change_vnd,
          status, memo_code, confirm_source, confirmed_by, confirmed_at,
          manual_reason, proof_photo_uri, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        payment.id,
        payment.order_id,
        payment.shift_id,
        payment.method,
        payment.amount_vnd,
        payment.tendered_vnd,
        payment.change_vnd,
        payment.status,
        payment.memo_code,
        payment.confirm_source,
        payment.confirmed_by,
        payment.confirmed_at,
        payment.manual_reason,
        payment.proof_photo_uri,
        payment.created_at,
      );

    return payment;
  }

  async getPayment(paymentId: string): Promise<Payment | null> {
    const row = this.sqlite
      .prepare('SELECT * FROM payments WHERE id = ?')
      .get(paymentId) as Record<string, unknown> | undefined;
    return row ? rowToPayment(row) : null;
  }

  async processBankWebhook(input: ProcessWebhookInput): Promise<ProcessWebhookOutcome> {
    // 1. Idempotency check on UNIQUE(provider, provider_txn_id)
    const existingEventRow = this.sqlite
      .prepare('SELECT * FROM bank_events WHERE provider = ? AND provider_txn_id = ?')
      .get(input.provider, input.provider_txn_id) as Record<string, unknown> | undefined;

    if (existingEventRow) {
      const bankEvent = rowToBankEvent(existingEventRow);
      const matchedPayment = bankEvent.matched_payment_id
        ? await this.getPayment(bankEvent.matched_payment_id)
        : null;
      return { duplicate: true, bankEvent, matchedPayment };
    }

    // 2. Find matching pending QR payment via normalized memo substring
    const pendingRows = this.sqlite
      .prepare(
        `SELECT * FROM payments
         WHERE status = 'pending' AND method = 'qr_transfer' AND memo_code IS NOT NULL
         ORDER BY created_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    const candidateRow = pendingRows.find((r) =>
      matchesBankMemo(input.memo_raw, String(r.memo_code)),
    );

    const now = nowUtcIso();
    let matchStatus: BankEvent['match_status'] = 'unmatched';
    let matchedPayment: Payment | null = null;

    this.sqlite.exec('BEGIN');
    try {
      if (candidateRow) {
        const candidate = rowToPayment(candidateRow);
        if (Math.trunc(input.amount_vnd) === candidate.amount_vnd) {
          matchStatus = 'matched';
          this.sqlite
            .prepare(
              `UPDATE payments
               SET status = 'confirmed', confirm_source = 'auto', confirmed_at = ?
               WHERE id = ?`,
            )
            .run(now, candidate.id);
          matchedPayment = {
            ...candidate,
            status: 'confirmed',
            confirm_source: 'auto',
            confirmed_at: now,
          };
        } else {
          // Wrong amount NEVER auto-confirms -> becomes needs_review
          matchStatus = 'amount_mismatch';
          this.sqlite
            .prepare(`UPDATE payments SET status = 'needs_review' WHERE id = ?`)
            .run(candidate.id);
          matchedPayment = {
            ...candidate,
            status: 'needs_review',
          };
        }
      }

      const bankEvent: BankEvent = {
        id: generateUlid(),
        provider: input.provider,
        provider_txn_id: input.provider_txn_id,
        amount_vnd: Math.trunc(input.amount_vnd),
        memo_raw: input.memo_raw,
        received_at: input.received_at || now,
        payload_json: input.payload_json,
        matched_payment_id: matchedPayment?.id ?? null,
        match_status: matchStatus,
      };

      this.sqlite
        .prepare(
          `INSERT INTO bank_events (
            id, provider, provider_txn_id, amount_vnd, memo_raw,
            received_at, payload_json, matched_payment_id, match_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          bankEvent.id,
          bankEvent.provider,
          bankEvent.provider_txn_id,
          bankEvent.amount_vnd,
          bankEvent.memo_raw,
          bankEvent.received_at,
          bankEvent.payload_json,
          bankEvent.matched_payment_id,
          bankEvent.match_status,
        );

      this.sqlite.exec('COMMIT');
      return { duplicate: false, bankEvent, matchedPayment };
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  async manualConfirmPayment(params: {
    paymentId: string;
    confirmedBy: string;
    reason: string;
    proofPhotoUri?: string | null;
  }): Promise<Payment | null> {
    const existing = await this.getPayment(params.paymentId);
    if (!existing) return null;
    const now = nowUtcIso();
    this.sqlite
      .prepare(
        `UPDATE payments
         SET status = 'confirmed',
             confirm_source = 'manual',
             confirmed_by = ?,
             confirmed_at = ?,
             manual_reason = ?,
             proof_photo_uri = ?
         WHERE id = ?`,
      )
      .run(
        params.confirmedBy,
        now,
        params.reason.trim(),
        params.proofPhotoUri ?? null,
        params.paymentId,
      );
    return this.getPayment(params.paymentId);
  }

  async listReviewItems(): Promise<{ bankEvents: BankEvent[]; payments: Payment[] }> {
    const eventRows = this.sqlite
      .prepare(
        `SELECT * FROM bank_events
         WHERE match_status IN ('unmatched', 'amount_mismatch')
         ORDER BY received_at DESC
         LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;

    const paymentRows = this.sqlite
      .prepare(
        `SELECT * FROM payments
         WHERE status = 'needs_review'
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;

    return {
      bankEvents: eventRows.map(rowToBankEvent),
      payments: paymentRows.map(rowToPayment),
    };
  }
}
