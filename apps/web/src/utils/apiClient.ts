import type { BankEvent, Payment } from '@meo/shared';

const API_URL_STORAGE_KEY = 'meo_cafe_api_url';

export function getApiBaseUrl(): string {
  try {
    const saved = globalThis.localStorage?.getItem(API_URL_STORAGE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  } catch {
    // Ignore storage errors
  }
  const host = globalThis.location?.hostname || 'localhost';
  return `http://${host}:3001`;
}

export function setApiBaseUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      globalThis.localStorage?.setItem(API_URL_STORAGE_KEY, clean);
    } else {
      globalThis.localStorage?.removeItem(API_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface ServerHealthResponse {
  ok: boolean;
  service: string;
  phase: string;
  dbEngine: string;
  webhookConfigured: boolean;
  devSimulatorEnabled: boolean;
}

export async function checkServerHealth(baseUrl = getApiBaseUrl()): Promise<ServerHealthResponse | null> {
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    return (await res.json()) as ServerHealthResponse;
  } catch {
    return null;
  }
}

export async function registerServerQrPayment(params: {
  id: string;
  order_id: string;
  shift_id?: string | null;
  amount_vnd: number;
  memo_code: string;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
}): Promise<{ ok: true; payment: Payment; qrUrl: string } | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/payments/qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { ok: true; payment: Payment; qrUrl: string };
  } catch {
    return null;
  }
}

export async function pollServerPayment(paymentId: string): Promise<Payment | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/payments/${encodeURIComponent(paymentId)}`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; payment?: Payment };
    return data.payment ?? null;
  } catch {
    return null;
  }
}

export async function simulateServerBankWebhook(params: {
  payment_id: string;
  mode: 'exact' | 'wrong_amount' | 'unmatched';
}): Promise<{ ok: boolean; match_status?: string; payment_status?: string } | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/dev/simulate-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { ok: boolean; match_status?: string; payment_status?: string };
  } catch {
    return null;
  }
}

export async function fetchServerBankReview(): Promise<{
  bankEvents: BankEvent[];
  payments: Payment[];
} | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/api/bank-events/review`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; bankEvents: BankEvent[]; payments: Payment[] };
    return { bankEvents: data.bankEvents ?? [], payments: data.payments ?? [] };
  } catch {
    return null;
  }
}

export async function notifyServerManualConfirm(params: {
  paymentId: string;
  confirmedBy: string;
  reason: string;
  proofPhotoUri?: string | null;
}): Promise<boolean> {
  try {
    const res = await fetch(
      `${getApiBaseUrl()}/api/payments/${encodeURIComponent(params.paymentId)}/manual-confirm`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmed_by: params.confirmedBy,
          reason: params.reason,
          proof_photo_uri: params.proofPhotoUri ?? null,
        }),
        signal: AbortSignal.timeout(3500),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}
