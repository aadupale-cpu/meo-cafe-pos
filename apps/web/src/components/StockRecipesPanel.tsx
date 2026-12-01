import { useEffect, useState } from 'react';
import { Minus, Package, Plus } from 'lucide-react';
import { formatVnd, type MenuItem, type RecipeLine } from '@meo/shared';
import { db } from '../db/database.ts';
import {
  listIngredientStockSummaries,
  recordStockMovement,
  upsertRecipeLine,
  type IngredientStockSummary,
} from '../db/repositories/stockRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';

interface StockRecipesPanelProps {
  storeId: string;
  items: MenuItem[];
  onMutated: (message: string) => Promise<void> | void;
}

export function StockRecipesPanel({ storeId, items, onMutated }: StockRecipesPanelProps) {
  const { locale, t } = useI18n();
  const [summaries, setSummaries] = useState<IngredientStockSummary[]>([]);
  const [recipes, setRecipes] = useState<RecipeLine[]>([]);
  const [selectedIngId, setSelectedIngId] = useState<string>('');
  const [moveQty, setMoveQty] = useState<number>(500);
  const [recipeItemId, setRecipeItemId] = useState<string>(items[0]?.id ?? '');
  const [recipeIngId, setRecipeIngId] = useState<string>('');
  const [recipeQty, setRecipeQty] = useState<number>(20);

  const load = async () => {
    const [stock, rls] = await Promise.all([
      listIngredientStockSummaries(db, storeId),
      db.recipe_lines.toArray(),
    ]);
    setSummaries(stock);
    setRecipes(rls);
    if (!selectedIngId && stock[0]) setSelectedIngId(stock[0].ingredient.id);
    if (!recipeIngId && stock[0]) setRecipeIngId(stock[0].ingredient.id);
  };

  useEffect(() => {
    void load();
  }, [storeId]);

  const handleAdjust = async (kind: 'purchase' | 'waste', ingredientId: string, amount: number) => {
    const qtyDelta = kind === 'purchase' ? Math.abs(amount) : -Math.abs(amount);
    await recordStockMovement(db, {
      ingredientId,
      qtyDelta,
      reason: kind,
    });
    await load();
    await onMutated(t.dashboard.saveStock);
  };

  const handleAddRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeItemId || !recipeIngId || recipeQty <= 0) return;
    await upsertRecipeLine(db, {
      item_id: recipeItemId,
      ingredient_id: recipeIngId,
      qty: recipeQty,
    });
    await load();
    await onMutated(t.customize.savedToast);
  };

  const ingMap = new Map(summaries.map((s) => [s.ingredient.id, s.ingredient]));
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Package size={19} color="var(--wash-espresso-ink)" />
          <h3 style={{ fontSize: '1.1rem' }}>{t.dashboard.stockTitle}</h3>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {summaries.map((s) => (
            <div
              key={s.ingredient.id}
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: s.isLowStock ? 'var(--wash-rose-bg)' : 'var(--paper-canvas)',
                border: `1px solid ${s.isLowStock ? 'var(--wash-rose-border)' : 'var(--paper-border)'}`,
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '0.88rem' }}>{s.ingredient.name}</strong>
                  <span className={`wash-pill ${s.isLowStock ? 'wash-rose' : 'wash-matcha'}`} style={{ padding: '2px 8px', fontSize: '0.7rem' }}>
                    {s.isLowStock ? t.dashboard.lowBadge : t.dashboard.okBadge}
                  </span>
                </div>
                <div className="tabular-nums" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
                  {t.dashboard.unitCost}: {formatVnd(s.ingredient.cost_per_unit_vnd, locale)}/{s.ingredient.unit} ·{' '}
                  {t.dashboard.reorderAt}: {s.ingredient.reorder_level} {s.ingredient.unit}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <strong className="font-display tabular-nums" style={{ fontSize: '1rem' }}>
                  {s.balance} {s.ingredient.unit}
                </strong>
                <button
                  type="button"
                  className="qty-btn"
                  title={t.dashboard.restockBtn}
                  onClick={() => void handleAdjust('purchase', s.ingredient.id, Math.max(10, s.ingredient.reorder_level))}
                >
                  <Plus size={15} />
                </button>
                <button
                  type="button"
                  className="qty-btn"
                  title={t.dashboard.wasteBtn}
                  onClick={() => void handleAdjust('waste', s.ingredient.id, Math.max(1, Math.round(s.ingredient.reorder_level * 0.1)))}
                >
                  <Minus size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Custom movement bar */}
        {summaries.length > 0 && (
          <div className="form-row-3" style={{ paddingTop: '6px', borderTop: '1px solid var(--paper-border)' }}>
            <select
              className="field-select"
              value={selectedIngId}
              onChange={(e) => setSelectedIngId(e.target.value)}
            >
              {summaries.map((s) => (
                <option key={s.ingredient.id} value={s.ingredient.id}>
                  {s.ingredient.name} ({s.ingredient.unit})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              className="field-input tabular-nums"
              value={moveQty}
              onChange={(e) => setMoveQty(Math.max(1, Number(e.target.value) || 1))}
            />
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="tap-btn tap-btn-primary"
                style={{ flex: 1, fontSize: '0.78rem', padding: '6px 8px' }}
                onClick={() => void handleAdjust('purchase', selectedIngId, moveQty)}
              >
                {t.dashboard.restockBtn}
              </button>
              <button
                type="button"
                className="tap-btn"
                style={{ flex: 1, fontSize: '0.78rem', padding: '6px 8px', color: 'var(--wash-rose-ink)' }}
                onClick={() => void handleAdjust('waste', selectedIngId, moveQty)}
              >
                {t.dashboard.wasteBtn}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Recipes Linker */}
      <form
        className="paper-card"
        style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}
        onSubmit={handleAddRecipe}
      >
        <h3 style={{ fontSize: '1.05rem' }}>{t.dashboard.recipesHeading}</h3>

        <div className="form-row-3">
          <select
            className="field-select"
            value={recipeItemId}
            onChange={(e) => setRecipeItemId(e.target.value)}
          >
            {items.map((it) => (
              <option key={it.id} value={it.id}>
                {locale === 'vi' ? it.name_vi : it.name_en}
              </option>
            ))}
          </select>
          <select
            className="field-select"
            value={recipeIngId}
            onChange={(e) => setRecipeIngId(e.target.value)}
          >
            {summaries.map((s) => (
              <option key={s.ingredient.id} value={s.ingredient.id}>
                {s.ingredient.name} ({s.ingredient.unit})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0.5}
            step={0.5}
            className="field-input tabular-nums"
            value={recipeQty}
            onChange={(e) => setRecipeQty(Math.max(0.5, Number(e.target.value) || 1))}
          />
        </div>

        <button type="submit" className="tap-btn" style={{ alignSelf: 'flex-start' }}>
          {t.dashboard.addRecipeLine}
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {recipes.map((rl) => {
            const item = itemMap.get(rl.item_id);
            const ing = ingMap.get(rl.ingredient_id);
            if (!item || !ing) return null;
            return (
              <div
                key={rl.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--paper-canvas)',
                  border: '1px solid var(--paper-border)',
                  fontSize: '0.8rem',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span>{locale === 'vi' ? item.name_vi : item.name_en}</span>
                <span className="tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                  {rl.qty} {ing.unit} · {ing.name}
                </span>
              </div>
            );
          })}
        </div>
      </form>
    </div>
  );
}
