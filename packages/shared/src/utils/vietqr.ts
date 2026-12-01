export interface VietnamBankInfo {
  bin: string;
  shortName: string;
  name: string;
}

export const VIETNAM_BANKS: readonly VietnamBankInfo[] = [
  { bin: '970422', shortName: 'MB Bank', name: 'Ngân hàng TMCP Quân Đội (MB)' },
  { bin: '970436', shortName: 'Vietcombank', name: 'Ngân hàng TMCP Ngoại Thương (VCB)' },
  { bin: '970407', shortName: 'Techcombank', name: 'Ngân hàng TMCP Kỹ Thương (TCB)' },
  { bin: '970416', shortName: 'ACB', name: 'Ngân hàng TMCP Á Châu (ACB)' },
  { bin: '970418', shortName: 'BIDV', name: 'Ngân hàng TMCP Đầu tư & Phát triển (BIDV)' },
  { bin: '970423', shortName: 'TPBank', name: 'Ngân hàng TMCP Tiên Phong (TPBank)' },
  { bin: '970432', shortName: 'VPBank', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng (VPBank)' },
  { bin: '970415', shortName: 'VietinBank', name: 'Ngân hàng TMCP Công Thương (VietinBank)' },
  { bin: '970403', shortName: 'Sacombank', name: 'Ngân hàng TMCP Sài Gòn Thương Tín (STB)' },
  { bin: '970405', shortName: 'Agribank', name: 'Ngân hàng Nông nghiệp & PTNT (Agribank)' },
] as const;

export interface BuildVietQrParams {
  bankBin: string;
  accountNo: string;
  accountName: string;
  amountVnd: number;
  memoCode: string;
  template?: 'compact' | 'compact2' | 'qr_only' | 'print';
}

/**
 * Builds an official VietQR QuickLink image URL for dynamic payment display.
 */
export function buildVietQrImageUrl(params: BuildVietQrParams): string {
  const bin = params.bankBin.trim() || '970422';
  const accountNo = params.accountNo.trim() || '0000123456789';
  const template = params.template ?? 'compact2';
  const query = new URLSearchParams({
    amount: String(Math.max(0, Math.trunc(params.amountVnd))),
    addInfo: params.memoCode.trim(),
    accountName: params.accountName.trim(),
  });
  return `https://img.vietqr.io/image/${encodeURIComponent(bin)}-${encodeURIComponent(accountNo)}-${template}.png?${query.toString()}`;
}

export interface ParsedBankTransfer {
  provider: string;
  providerTxnId: string;
  amountVnd: number;
  memoRaw: string;
  receivedAt: string;
  transferType: 'in' | 'out';
}

export interface BankWebhookProviderAdapter {
  readonly name: string;
  verify(
    headers: Record<string, string | string[] | undefined>,
    rawBody: string,
    secret: string,
  ): boolean;
  parse(payload: unknown): ParsedBankTransfer | null;
  buildQrUrl(params: BuildVietQrParams): string;
}

function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

/**
 * SePay webhook adapter (https://developer.sepay.vn).
 * Authenticates via `Authorization: Apikey <secret>` header and parses incoming credits.
 */
export const sepayAdapter: BankWebhookProviderAdapter = {
  name: 'sepay',

  verify(headers, _rawBody, secret) {
    if (!secret) return false;
    const auth = readHeader(headers, 'authorization')?.trim();
    if (!auth) return false;
    const match = /^Apikey\s+(.+)$/i.exec(auth);
    if (!match?.[1]) return false;
    return constantTimeCompare(match[1].trim(), secret.trim());
  },

  parse(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const body = payload as Record<string, unknown>;
    const rawId = body.id ?? body.referenceCode;
    const rawAmount = Number(body.transferAmount);
    const transferType = String(body.transferType ?? 'in').toLowerCase();

    if (rawId === undefined || rawId === null || String(rawId).trim() === '') {
      return null;
    }
    if (!Number.isFinite(rawAmount) || rawAmount < 0) {
      return null;
    }

    const memoRaw = String(body.content ?? body.description ?? '').trim();
    const txDate = typeof body.transactionDate === 'string' && body.transactionDate
      ? new Date(body.transactionDate.replace(' ', 'T') + '+07:00')
      : new Date();
    const receivedAt = Number.isNaN(txDate.getTime())
      ? new Date().toISOString()
      : txDate.toISOString();

    return {
      provider: 'sepay',
      providerTxnId: String(rawId),
      amountVnd: Math.trunc(rawAmount),
      memoRaw,
      receivedAt,
      transferType: transferType === 'out' ? 'out' : 'in',
    };
  },

  buildQrUrl: buildVietQrImageUrl,
};

/**
 * Demo/Simulator provider adapter used for local testing and demo mode without live bank credentials.
 */
export const demoBankAdapter: BankWebhookProviderAdapter = {
  name: 'demo',
  verify() {
    return true;
  },
  parse(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const body = payload as Record<string, unknown>;
    const txnId = String(body.providerTxnId ?? body.id ?? '').trim();
    const amount = Number(body.amountVnd ?? body.transferAmount);
    if (!txnId || !Number.isFinite(amount) || amount < 0) return null;
    return {
      provider: 'demo',
      providerTxnId: txnId,
      amountVnd: Math.trunc(amount),
      memoRaw: String(body.memoRaw ?? body.content ?? '').trim(),
      receivedAt: new Date().toISOString(),
      transferType: 'in',
    };
  },
  buildQrUrl: buildVietQrImageUrl,
};

export function getBankProviderAdapter(providerName: string): BankWebhookProviderAdapter {
  const normalized = providerName.toLowerCase();
  if (normalized === 'demo') return demoBankAdapter;
  return sepayAdapter;
}
