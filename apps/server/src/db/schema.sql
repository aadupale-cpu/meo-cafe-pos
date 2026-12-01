-- Mèo Mây Café POS — Core Server Schema (Phase 1A baseline, PostgreSQL & SQLite compatible)
-- All money fields are integer VND; all timestamps are ISO 8601 UTC text.

CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline_vi TEXT NOT NULL DEFAULT '',
  tagline_en TEXT NOT NULL DEFAULT '',
  logo_uri TEXT,
  tax_code TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  bank_bin TEXT NOT NULL DEFAULT '',
  bank_account_no TEXT NOT NULL DEFAULT '',
  bank_account_name TEXT NOT NULL DEFAULT '',
  webhook_provider TEXT NOT NULL DEFAULT 'demo',
  webhook_setup_complete INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  shift_id TEXT,
  method TEXT NOT NULL CHECK (method IN ('cash', 'qr_transfer')),
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd >= 0),
  tendered_vnd INTEGER CHECK (tendered_vnd IS NULL OR tendered_vnd >= 0),
  change_vnd INTEGER CHECK (change_vnd IS NULL OR change_vnd >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'needs_review', 'failed', 'void')),
  memo_code TEXT,
  confirm_source TEXT CHECK (confirm_source IS NULL OR confirm_source IN ('auto', 'manual')),
  confirmed_by TEXT,
  confirmed_at TEXT,
  manual_reason TEXT,
  proof_photo_uri TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_pending_memo
  ON payments(memo_code) WHERE status = 'pending' AND memo_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);

CREATE TABLE IF NOT EXISTS bank_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_txn_id TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL CHECK (amount_vnd >= 0),
  memo_raw TEXT NOT NULL,
  received_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  matched_payment_id TEXT,
  match_status TEXT NOT NULL CHECK (match_status IN ('matched', 'unmatched', 'amount_mismatch')),
  UNIQUE (provider, provider_txn_id)
);

CREATE TABLE IF NOT EXISTS sync_events (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('insert', 'update', 'void')),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  received_at TEXT NOT NULL
);
