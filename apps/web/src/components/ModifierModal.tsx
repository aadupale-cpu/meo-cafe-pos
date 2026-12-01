import { useState } from 'react';
import { X } from 'lucide-react';
import { formatVnd, type MenuItem, type Modifier, type ModifierGroup } from '@meo/shared';
import { useI18n } from '../i18n/I18nContext.tsx';

export interface ModifierGroupWithOptions {
  group: ModifierGroup;
  options: Modifier[];
}

interface ModifierModalProps {
  item: MenuItem;
  groups: ModifierGroupWithOptions[];
  onClose: () => void;
  onConfirm: (selected: Modifier[], note: string) => void;
}

export function ModifierModal({ item, groups, onClose, onConfirm }: ModifierModalProps) {
  const { locale, t } = useI18n();
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [note, setNote] = useState('');

  const toggleOption = (group: ModifierGroup, modId: string) => {
    setSelectedByGroup((prev) => {
      const current = prev[group.id] ?? [];
      if (current.includes(modId)) {
        return { ...prev, [group.id]: current.filter((id) => id !== modId) };
      }
      if (group.max_select === 1) {
        return { ...prev, [group.id]: [modId] };
      }
      if (current.length >= group.max_select) {
        return prev;
      }
      return { ...prev, [group.id]: [...current, modId] };
    });
  };

  const selectedMods: Modifier[] = [];
  for (const { group, options } of groups) {
    const ids = selectedByGroup[group.id] ?? [];
    for (const opt of options) {
      if (ids.includes(opt.id)) selectedMods.push(opt);
    }
  }

  const unitPrice = Math.max(
    0,
    item.price_vnd + selectedMods.reduce((sum, m) => sum + m.price_delta_vnd, 0),
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '1.2rem' }}>
              {locale === 'vi' ? item.name_vi : item.name_en}
            </h2>
            <span className="tabular-nums" style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
              {formatVnd(unitPrice, locale)}
            </span>
          </div>
          <button type="button" className="qty-btn" aria-label={t.sell.cancel} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {(locale === 'vi' ? item.description_vi : item.description_en) && (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
            {locale === 'vi' ? item.description_vi : item.description_en}
          </p>
        )}

        {groups.map(({ group, options }) => {
          const picked = selectedByGroup[group.id] ?? [];
          return (
            <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <strong style={{ fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
                {locale === 'vi' ? group.name_vi : group.name_en}
              </strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {options.map((opt) => {
                  const active = picked.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="tap-btn"
                      style={{
                        minHeight: '44px',
                        padding: '8px 14px',
                        fontSize: '0.82rem',
                        background: active ? 'var(--wash-matcha-bg)' : 'var(--paper-canvas)',
                        borderColor: active ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
                        color: active ? 'var(--wash-matcha-ink)' : 'var(--ink-primary)',
                      }}
                      onClick={() => toggleOption(group, opt.id)}
                    >
                      <span>{locale === 'vi' ? opt.name_vi : opt.name_en}</span>
                      {opt.price_delta_vnd !== 0 && (
                        <span className="tabular-nums" style={{ opacity: 0.85 }}>
                          {opt.price_delta_vnd > 0 ? '+' : ''}
                          {formatVnd(opt.price_delta_vnd, locale)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        <label className="field-label">
          <input
            type="text"
            className="field-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.sell.notePlaceholder}
          />
        </label>

        <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
          <button type="button" className="tap-btn" style={{ flex: 1 }} onClick={onClose}>
            {t.sell.cancel}
          </button>
          <button
            type="button"
            className="tap-btn tap-btn-primary"
            style={{ flex: 2 }}
            onClick={() => onConfirm(selectedMods, note.trim())}
          >
            {t.sell.addToTicket} · {formatVnd(unitPrice, locale)}
          </button>
        </div>
      </div>
    </div>
  );
}
