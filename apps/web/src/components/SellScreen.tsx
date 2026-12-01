import { useRef, useState } from 'react';
import {
  Banknote,
  BookmarkCheck,
  Minus,
  Percent,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatVnd,
  type Cat,
  type DiningTable,
  type MenuCategory,
  type MenuItem,
  type Modifier,
  type ModifierGroup,
  type Shift,
  type Store,
  type User,
} from '@meo/shared';
import { db } from '../db/database.ts';
import {
  createOrderWithLines,
  recordCashPayment,
  type NewOrderLineInput,
} from '../db/repositories/orderRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';
import type { CustomerSummary } from '../db/repositories/loyaltyRepo.ts';
import { CashPaymentModal } from './CashPaymentModal.tsx';
import { CustomerLookupBar } from './CustomerLookupBar.tsx';
import { ManagerPinModal } from './ManagerPinModal.tsx';
import { ModifierModal, type ModifierGroupWithOptions } from './ModifierModal.tsx';

export interface CartLine {
  key: string;
  item: MenuItem;
  qty: number;
  modifiers: Modifier[];
  note: string;
}

interface SellScreenProps {
  store: Store;
  user: User;
  activeShift: Shift | null;
  categories: MenuCategory[];
  items: MenuItem[];
  modifierGroups: ModifierGroup[];
  modifiers: Modifier[];
  itemModifierLinks: Array<{ item_id: string; group_id: string }>;
  tables: DiningTable[];
  cats?: Cat[];
  selectedTableId: string | null;
  selectedCompanionCat?: Cat | null;
  onClearCompanionCat?: () => void;
  onSelectTable: (tableId: string | null) => void;
  onOrderCompleted: (message: string) => void;
}

export function SellScreen({
  store,
  user,
  activeShift,
  categories,
  items,
  modifierGroups,
  modifiers,
  itemModifierLinks,
  tables,
  cats = [],
  selectedTableId,
  selectedCompanionCat,
  onClearCompanionCat,
  onSelectTable,
  onOrderCompleted,
}: SellScreenProps) {
  const { locale, t } = useI18n();
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState<{
    vnd: number;
    type: 'none' | 'fixed' | 'percent';
    reason: string;
    approvedBy: string;
  } | null>(null);

  const [modifierTarget, setModifierTarget] = useState<MenuItem | null>(null);
  const [showCashModal, setShowCashModal] = useState(false);
  const [pendingCheckoutOrderId, setPendingCheckoutOrderId] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showMobileTicket, setShowMobileTicket] = useState(false);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const activeTable = tables.find((tbl) => tbl.id === selectedTableId) ?? null;
  const tableLabel = activeTable ? activeTable.label : t.sell.takeaway;

  const visibleItems =
    selectedCategoryId === 'all'
      ? items
      : items.filter((item) => item.category_id === selectedCategoryId);

  const getGroupsForItem = (itemId: string): ModifierGroupWithOptions[] => {
    const groupIds = itemModifierLinks
      .filter((link) => link.item_id === itemId)
      .map((link) => link.group_id);
    return groupIds
      .map((gid) => {
        const group = modifierGroups.find((g) => g.id === gid);
        if (!group) return null;
        const options = modifiers
          .filter((m) => m.group_id === gid)
          .sort((a, b) => a.sort_order - b.sort_order);
        return { group, options };
      })
      .filter((x): x is ModifierGroupWithOptions => x !== null);
  };

  const addItemToCart = (item: MenuItem, selectedMods: Modifier[] = [], note = '') => {
    const modIds = selectedMods
      .map((m) => m.id)
      .sort()
      .join(',');
    const lineKey = `${item.id}::${modIds}::${note}`;
    setCart((prev) => {
      const idx = prev.findIndex((line) => line.key === lineKey);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx]!, qty: copy[idx]!.qty + 1 };
        return copy;
      }
      return [...prev, { key: lineKey, item, qty: 1, modifiers: selectedMods, note }];
    });
  };

  const adjustQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => (line.key === key ? { ...line, qty: line.qty + delta } : line))
        .filter((line) => line.qty > 0),
    );
  };

  const clearCart = () => {
    setCart([]);
    setDiscount(null);
    setSelectedCustomer(null);
    setShowMobileTicket(false);
  };

  const lineUnitTotal = (line: CartLine) =>
    Math.max(
      0,
      line.item.price_vnd + line.modifiers.reduce((s, m) => s + m.price_delta_vnd, 0),
    );

  const itemCount = cart.reduce((s, l) => s + l.qty, 0);
  const subtotalVnd = cart.reduce((s, l) => s + lineUnitTotal(l) * l.qty, 0);
  const discountVnd = Math.min(subtotalVnd, discount?.vnd ?? 0);
  const totalVnd = Math.max(0, subtotalVnd - discountVnd);

  const buildOrderLineInputs = (): NewOrderLineInput[] =>
    cart.map((line) => ({
      item_id: line.item.id,
      name_snapshot: locale === 'vi' ? line.item.name_vi : line.item.name_en,
      unit_price_snapshot_vnd: line.item.price_vnd,
      qty: line.qty,
      note: line.note,
      modifiers: line.modifiers.map((m) => ({
        name_snapshot: locale === 'vi' ? m.name_vi : m.name_en,
        price_delta_snapshot_vnd: m.price_delta_vnd,
      })),
    }));

  const handleHoldTableOrder = async () => {
    if (cart.length === 0) return;
    await createOrderWithLines(db, {
      store_id: store.id,
      table_id: selectedTableId,
      shift_id: activeShift?.id ?? null,
      customer_id: selectedCustomer?.customer.id ?? null,
      opened_by: user.id,
      lines: buildOrderLineInputs(),
      discount_vnd: discountVnd,
      discount_type: discount?.type ?? 'none',
      discount_reason: discount?.reason ?? null,
      discount_approved_by: discount?.approvedBy ?? null,
    });
    clearCart();
    onOrderCompleted(`${t.sell.savedOrderToast} (${tableLabel})`);
  };

  const ensureOpenOrderForCheckout = async (): Promise<string> => {
    if (pendingCheckoutOrderId) return pendingCheckoutOrderId;
    const { order } = await createOrderWithLines(db, {
      store_id: store.id,
      table_id: selectedTableId,
      shift_id: activeShift?.id ?? null,
      customer_id: selectedCustomer?.customer.id ?? null,
      opened_by: user.id,
      lines: buildOrderLineInputs(),
      discount_vnd: discountVnd,
      discount_type: discount?.type ?? 'none',
      discount_reason: discount?.reason ?? null,
      discount_approved_by: discount?.approvedBy ?? null,
    });
    setPendingCheckoutOrderId(order.id);
    return order.id;
  };

  const handleConfirmCash = async (tenderedVnd: number) => {
    if (cart.length === 0 && !pendingCheckoutOrderId) return;
    const orderId = await ensureOpenOrderForCheckout();

    const { payment } = await recordCashPayment(db, {
      orderId,
      shiftId: activeShift?.id ?? null,
      userId: user.id,
      tenderedVnd,
    });

    setShowCashModal(false);
    setPendingCheckoutOrderId(null);
    clearCart();
    const changeNote =
      (payment.change_vnd ?? 0) > 0
        ? ` · ${t.sell.changeDueLabel}: ${formatVnd(payment.change_vnd ?? 0, locale)}`
        : '';
    onOrderCompleted(`${t.sell.paidSuccess}${changeNote}`);
  };

  const startLongPress = (item: MenuItem) => {
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setModifierTarget(item);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleCardClick = (item: MenuItem) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    addItemToCart(item);
  };

  const renderTicketBody = () => (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div>
          <h2 style={{ fontSize: '1.1rem' }}>{t.sell.ticketTitle}</h2>
          <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{tableLabel}</span>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            className="wash-pill wash-rose"
            style={{ cursor: 'pointer', minHeight: '36px' }}
            onClick={clearCart}
          >
            <Trash2 size={14} />
            <span>{t.sell.clearTicket}</span>
          </button>
        )}
      </div>

      {cart.length === 0 ? (
        <div
          style={{
            padding: '28px 14px',
            textAlign: 'center',
            color: 'var(--ink-muted)',
            fontSize: '0.86rem',
            background: 'var(--paper-canvas)',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed var(--paper-border-strong)',
          }}
        >
          {t.sell.emptyTicket}
        </div>
      ) : (
        <>
          <div className="ticket-lines-scroll">
            {cart.map((line) => {
              const unit = lineUnitTotal(line);
              return (
                <div key={line.key} className="ticket-line-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                      {locale === 'vi' ? line.item.name_vi : line.item.name_en}
                    </div>
                    {line.modifiers.length > 0 && (
                      <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                        {line.modifiers
                          .map((m) => (locale === 'vi' ? m.name_vi : m.name_en))
                          .join(', ')}
                      </div>
                    )}
                    {line.note && (
                      <div style={{ fontSize: '0.74rem', color: 'var(--wash-peach-ink)' }}>
                        “{line.note}”
                      </div>
                    )}
                    <div className="tabular-nums" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                      {formatVnd(unit * line.qty, locale)}
                    </div>
                  </div>
                  <div className="qty-stepper">
                    <button
                      type="button"
                      className="qty-btn"
                      aria-label="Decrease"
                      onClick={() => adjustQty(line.key, -1)}
                    >
                      <Minus size={15} />
                    </button>
                    <span className="tabular-nums" style={{ minWidth: '20px', textAlign: 'center', fontWeight: 700 }}>
                      {line.qty}
                    </span>
                    <button
                      type="button"
                      className="qty-btn"
                      aria-label="Increase"
                      onClick={() => adjustQty(line.key, 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Totals */}
          <div
            style={{
              borderTop: '1px solid var(--paper-border)',
              paddingTop: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              fontSize: '0.88rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ink-secondary)' }}>
              <span>{t.sell.subtotal}</span>
              <span className="tabular-nums">{formatVnd(subtotalVnd, locale)}</span>
            </div>
            {discountVnd > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--wash-peach-ink)' }}>
                <span>
                  {t.sell.discount} ({discount?.reason})
                </span>
                <span className="tabular-nums">-{formatVnd(discountVnd, locale)}</span>
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 700,
                fontSize: '1.1rem',
                marginTop: '2px',
              }}
            >
              <span>{t.sell.total}</span>
              <span className="font-display tabular-nums">{formatVnd(totalVnd, locale)}</span>
            </div>
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="tap-btn"
              style={{ flex: 1, fontSize: '0.8rem', padding: '8px 10px' }}
              onClick={() => setShowDiscountModal(true)}
            >
              <Percent size={15} />
              <span>{t.sell.addDiscount}</span>
            </button>
            <button
              type="button"
              className="tap-btn"
              style={{ flex: 1, fontSize: '0.8rem', padding: '8px 10px' }}
              onClick={handleHoldTableOrder}
            >
              <BookmarkCheck size={15} />
              <span>{t.sell.saveOpenOrder}</span>
            </button>
          </div>

          <button
            type="button"
            className="tap-btn tap-btn-primary"
            style={{ width: '100%' }}
            onClick={() => {
              setShowMobileTicket(false);
              setShowCashModal(true);
            }}
          >
            <Banknote size={20} />
            <span>
              {t.sell.payNow} · {formatVnd(totalVnd, locale)}
            </span>
          </button>
        </>
      )}
    </>
  );

  return (
    <div className="sell-split">
      {/* Left: Table selector + Category Tabs + 2-col Menu Grid */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingBottom: '76px' }}>
        {selectedCompanionCat && (
          <div
            className="paper-card"
            style={{
              padding: '10px 14px',
              background: 'var(--wash-lavender-bg)',
              borderColor: 'var(--wash-lavender-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <img
                src={assetUrl(selectedCompanionCat.photo_uri)}
                alt={selectedCompanionCat.name}
                className="watercolor-art"
                style={{ width: '40px', height: '40px', borderRadius: '50%' }}
              />
              <span style={{ fontSize: '0.86rem', color: 'var(--wash-lavender-ink)' }}>
                {t.cats.matchedBanner} <strong>{selectedCompanionCat.name}</strong>
              </span>
            </div>
            {onClearCompanionCat && (
              <button
                type="button"
                className="wash-pill wash-rose"
                style={{ cursor: 'pointer', minHeight: '36px' }}
                onClick={onClearCompanionCat}
              >
                {t.cats.clearMatched}
              </button>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
          <select
            aria-label={t.tables.title}
            className="field-select"
            style={{ width: 'auto', flex: '1 1 180px', maxWidth: '100%', fontWeight: 600 }}
            value={selectedTableId ?? ''}
            onChange={(e) => onSelectTable(e.target.value || null)}
          >
            <option value="">{t.sell.takeaway}</option>
            {tables.map((tbl) => (
              <option key={tbl.id} value={tbl.id}>
                {tbl.label}
              </option>
            ))}
          </select>

          <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>{t.sell.tapHint}</span>
        </div>

        {/* Optional Opt-In Customer Loyalty Lookup */}
        <CustomerLookupBar
          storeId={store.id}
          cats={cats}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={setSelectedCustomer}
        />

        {/* Category Pills */}
        <div className="category-strip" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategoryId === 'all'}
            className="cat-tab"
            onClick={() => setSelectedCategoryId('all')}
          >
            {t.sell.allCategories}
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={selectedCategoryId === cat.id}
              className="cat-tab"
              onClick={() => setSelectedCategoryId(cat.id)}
            >
              {locale === 'vi' ? cat.name_vi : cat.name_en}
            </button>
          ))}
        </div>

        {/* 2-Column (3-col wide) Menu Grid */}
        <div className="menu-grid">
          {visibleItems.map((item) => {
            const hasModifiers = itemModifierLinks.some((l) => l.item_id === item.id);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                className="paper-card menu-card"
                onClick={() => handleCardClick(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    addItemToCart(item);
                  }
                }}
                onPointerDown={() => startLongPress(item)}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onPointerCancel={cancelLongPress}
              >
                {item.photo_uri && (
                  <img
                    src={item.photo_uri}
                    alt={locale === 'vi' ? item.name_vi : item.name_en}
                    className="menu-card-thumb"
                  />
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="menu-card-title">
                    {locale === 'vi' ? item.name_vi : item.name_en}
                  </span>
                  {(locale === 'vi' ? item.description_vi : item.description_en) && (
                    <span className="menu-card-desc">
                      {locale === 'vi' ? item.description_vi : item.description_en}
                    </span>
                  )}
                </div>

                <div className="menu-card-foot">
                  <span className="menu-price tabular-nums">
                    {formatVnd(item.price_vnd, locale)}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {hasModifiers && (
                      <button
                        type="button"
                        aria-label={t.sell.modifiersBtn}
                        className="wash-pill wash-espresso"
                        style={{
                          padding: '4px 8px',
                          fontSize: '0.72rem',
                          minHeight: '32px',
                          cursor: 'pointer',
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setModifierTarget(item);
                        }}
                      >
                        <SlidersHorizontal size={12} />
                      </button>
                    )}
                    <span className="menu-plus-badge" aria-hidden="true">
                      +
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Desktop / Tablet Sticky Ticket Panel */}
      <aside className="paper-card ticket-panel-desktop">{renderTicketBody()}</aside>

      {/* Phone Floating Ticket Bar */}
      {cart.length > 0 && (
        <div className="mobile-ticket-bar">
          <button
            type="button"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              cursor: 'pointer',
              padding: '4px 0',
              fontFamily: 'var(--font-sans)',
              fontWeight: 700,
              flex: 1,
              textAlign: 'left',
            }}
            onClick={() => setShowMobileTicket(true)}
          >
            <ShoppingBag size={20} />
            <span className="tabular-nums">
              {itemCount} {t.sell.itemsCount} · {formatVnd(totalVnd, locale)}
            </span>
          </button>
          <button
            type="button"
            className="tap-btn"
            style={{
              minHeight: '42px',
              padding: '6px 14px',
              background: '#fffdf9',
              color: 'var(--wash-matcha-ink)',
              borderColor: '#fffdf9',
              fontSize: '0.86rem',
            }}
            onClick={() => setShowCashModal(true)}
          >
            {t.sell.payNow}
          </button>
        </div>
      )}

      {/* Mobile Expanded Ticket Sheet */}
      {showMobileTicket && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-sheet">
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="qty-btn"
                aria-label={t.sell.cancel}
                onClick={() => setShowMobileTicket(false)}
              >
                <X size={18} />
              </button>
            </div>
            {renderTicketBody()}
          </div>
        </div>
      )}

      {/* Modifiers & Note Modal */}
      {modifierTarget && (
        <ModifierModal
          item={modifierTarget}
          groups={getGroupsForItem(modifierTarget.id)}
          onClose={() => setModifierTarget(null)}
          onConfirm={(selectedMods, note) => {
            addItemToCart(modifierTarget, selectedMods, note);
            setModifierTarget(null);
          }}
        />
      )}

      {/* Manager PIN Discount Gate */}
      {showDiscountModal && (
        <ManagerPinModal
          mode="discount"
          storeId={store.id}
          subtotalVnd={subtotalVnd}
          onClose={() => setShowDiscountModal(false)}
          onAuthorized={({ manager, reason, discountVnd: discVnd, discountType }) => {
            setDiscount({
              vnd: discVnd ?? 0,
              type: discountType ?? 'fixed',
              reason,
              approvedBy: manager.id,
            });
            setShowDiscountModal(false);
          }}
        />
      )}

      {/* Unified Cash & VietQR Payment Modal */}
      {showCashModal && (
        <CashPaymentModal
          store={store}
          totalVnd={totalVnd}
          tableLabel={tableLabel}
          shiftId={activeShift?.id ?? null}
          onEnsureOpenOrder={ensureOpenOrderForCheckout}
          onClose={() => {
            setShowCashModal(false);
            if (pendingCheckoutOrderId) {
              setPendingCheckoutOrderId(null);
              clearCart();
              onOrderCompleted(`${t.sell.savedOrderToast} (${tableLabel})`);
            }
          }}
          onConfirmCash={handleConfirmCash}
          onQrPaymentConfirmed={(msg) => {
            setShowCashModal(false);
            setPendingCheckoutOrderId(null);
            clearCart();
            onOrderCompleted(msg);
          }}
        />
      )}
    </div>
  );
}
