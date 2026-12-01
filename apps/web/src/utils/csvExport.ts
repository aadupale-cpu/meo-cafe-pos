import { formatStoreDateTime } from '@meo/shared';
import type { MeoCafeDatabase } from '../db/database.ts';

export interface OrderCsvRow {
  order_id: string;
  closed_at: string;
  table: string;
  staff: string;
  line_items: string;
  subtotal_vnd: number;
  discount_vnd: number;
  total_vnd: number;
  payment_method: string;
}

const CSV_HEADERS: ReadonlyArray<keyof OrderCsvRow> = [
  'order_id',
  'closed_at',
  'table',
  'staff',
  'line_items',
  'subtotal_vnd',
  'discount_vnd',
  'total_vnd',
  'payment_method',
];

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an RFC-4180 CSV string prefixed with UTF-8 BOM (\uFEFF) so
 * Vietnamese characters open cleanly in Microsoft Excel and Google Sheets.
 */
export function buildOrdersCsv(rows: OrderCsvRow[]): string {
  const headerLine = CSV_HEADERS.join(',');
  const dataLines = rows.map((row) =>
    CSV_HEADERS.map((col) => escapeCsvCell(row[col])).join(','),
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}\r\n`;
}

export async function exportStoreOrdersCsv(
  db: MeoCafeDatabase,
  storeId: string,
  locale: 'vi' | 'en' = 'vi',
): Promise<{ csv: string; count: number }> {
  const [orders, lines, modifiers, payments, tables, users] = await Promise.all([
    db.orders.where('store_id').equals(storeId).toArray(),
    db.order_lines.toArray(),
    db.order_line_modifiers.toArray(),
    db.payments.toArray(),
    db.dining_tables.where('store_id').equals(storeId).toArray(),
    db.users.where('store_id').equals(storeId).toArray(),
  ]);

  const tableMap = new Map(tables.map((t) => [t.id, t.label]));
  const userMap = new Map(users.map((u) => [u.id, u.display_name]));
  const modsByLine = new Map<string, string[]>();
  for (const mod of modifiers) {
    const arr = modsByLine.get(mod.order_line_id) ?? [];
    arr.push(mod.name_snapshot);
    modsByLine.set(mod.order_line_id, arr);
  }

  const linesByOrder = new Map<string, string[]>();
  for (const line of lines) {
    if (line.status === 'void') continue;
    const mods = modsByLine.get(line.id);
    const label = mods?.length
      ? `${line.qty}x ${line.name_snapshot} (${mods.join(', ')})`
      : `${line.qty}x ${line.name_snapshot}`;
    const arr = linesByOrder.get(line.order_id) ?? [];
    arr.push(label);
    linesByOrder.set(line.order_id, arr);
  }

  const paymentByOrder = new Map<string, string>();
  for (const p of payments) {
    if (p.status === 'confirmed') {
      paymentByOrder.set(p.order_id, p.method);
    }
  }

  const closedOrders = orders
    .filter((o) => o.status === 'paid' || o.status === 'void')
    .sort((a, b) => (b.closed_at ?? b.opened_at).localeCompare(a.closed_at ?? a.opened_at));

  const rows: OrderCsvRow[] = closedOrders.map((o) => ({
    order_id: o.id,
    closed_at: o.closed_at ? formatStoreDateTime(o.closed_at, locale) : '',
    table: o.table_id ? (tableMap.get(o.table_id) ?? o.table_id) : locale === 'vi' ? 'Mang đi' : 'Takeaway',
    staff: userMap.get(o.opened_by) ?? o.opened_by,
    line_items: (linesByOrder.get(o.id) ?? []).join(' ; '),
    subtotal_vnd: o.subtotal_vnd,
    discount_vnd: o.discount_vnd,
    total_vnd: o.total_vnd,
    payment_method: o.status === 'void' ? 'void' : (paymentByOrder.get(o.id) ?? ''),
  }));

  return { csv: buildOrdersCsv(rows), count: rows.length };
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
