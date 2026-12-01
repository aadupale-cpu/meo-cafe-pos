import { useState } from 'react';
import { CheckCircle2, Copy, ImagePlus, Plus, QrCode, RotateCcw, Save, Wifi } from 'lucide-react';
import {
  VIETNAM_BANKS,
  formatVnd,
  generateUlid,
  nowUtcIso,
  type MenuCategory,
  type MenuItem,
  type MenuItemKind,
  type SecuritySettings,
  type Store,
  type User,
  type WebhookProvider,
} from '@meo/shared';
import { db } from '../db/database.ts';
import { upsertMenuItem, upsertSetting, upsertStore } from '../db/repositories/catalogRepo.ts';
import { resetToDemoTemplate } from '../db/seed.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { checkServerHealth, getApiBaseUrl, setApiBaseUrl } from '../utils/apiClient.ts';
import { assetUrl } from '../utils/assetUrl.ts';
import { compressImageFile } from '../utils/imageCompress.ts';

interface CustomizeScreenProps {
  store: Store;
  user: User;
  categories: MenuCategory[];
  items: MenuItem[];
  securitySettings: SecuritySettings;
  onSaved: (message: string) => void;
}

export function CustomizeScreen({
  store,
  user,
  categories,
  items,
  securitySettings,
  onSaved,
}: CustomizeScreenProps) {
  const { locale, t } = useI18n();
  const isOwner = user.role === 'owner';

  // Store profile state
  const [storeName, setStoreName] = useState(store.name);
  const [taglineVi, setTaglineVi] = useState(store.tagline_vi);
  const [taglineEn, setTaglineEn] = useState(store.tagline_en);
  const [logoUri, setLogoUri] = useState<string | null>(store.logo_uri);

  // Security idle timeout
  const [idleMin, setIdleMin] = useState<number>(securitySettings.idle_signout_min);

  // VietQR & Webhook Setup Wizard state
  const [bankBin, setBankBin] = useState(store.bank_bin || '970422');
  const [bankAccountNo, setBankAccountNo] = useState(store.bank_account_no || '');
  const [bankAccountName, setBankAccountName] = useState(store.bank_account_name || '');
  const [webhookProvider, setWebhookProvider] = useState<WebhookProvider>(
    store.webhook_provider || 'demo',
  );
  const [apiUrl, setApiUrl] = useState(getApiBaseUrl());
  const [pingStatus, setPingStatus] = useState<'idle' | 'ok' | 'fail'>('idle');

  // Item editor state
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);

  const webhookEndpointUrl = `${apiUrl.replace(/\/+$/, '')}/webhooks/bank`;

  const handleSaveBankWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setApiBaseUrl(apiUrl);
    await upsertStore(db, {
      ...store,
      bank_bin: bankBin.trim(),
      bank_account_no: bankAccountNo.trim(),
      bank_account_name: bankAccountName.trim().toUpperCase(),
      webhook_provider: webhookProvider,
      webhook_setup_complete: webhookProvider !== 'demo' && Boolean(bankAccountNo.trim()),
      is_demo: webhookProvider === 'demo' ? store.is_demo : false,
    });
    onSaved(t.customize.savedToast);
  };

  const handleTestServer = async () => {
    setApiBaseUrl(apiUrl);
    const res = await checkServerHealth(apiUrl.replace(/\/+$/, ''));
    setPingStatus(res?.ok ? 'ok' : 'fail');
  };

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookEndpointUrl);
      onSaved(t.webhookWizard.copiedToast);
    } catch {
      onSaved(webhookEndpointUrl);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file, 800, 0.82);
    setLogoUri(compressed);
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    await upsertStore(db, {
      ...store,
      name: storeName.trim() || store.name,
      tagline_vi: taglineVi.trim(),
      tagline_en: taglineEn.trim(),
      logo_uri: logoUri,
      is_demo: false,
    });
    onSaved(t.customize.savedToast);
  };

  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const existing = await db.settings
      .where('[store_id+key]')
      .equals([store.id, 'security'])
      .first();
    await upsertSetting(db, {
      id: existing?.id ?? generateUlid(),
      store_id: store.id,
      key: 'security',
      value_json: JSON.stringify({
        ...securitySettings,
        idle_signout_min: Math.max(1, Math.trunc(idleMin)),
      }),
      updated_at: nowUtcIso(),
    });
    onSaved(t.customize.savedToast);
  };

  const startNewItem = () => {
    const firstCat = categories[0]?.id ?? '';
    setEditingItem({
      id: generateUlid(),
      store_id: store.id,
      category_id: firstCat,
      name_vi: '',
      name_en: '',
      description_vi: '',
      description_en: '',
      photo_uri: null,
      price_vnd: 45_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: items.length + 1,
      active: true,
      updated_at: nowUtcIso(),
    });
  };

  const handleItemPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingItem) return;
    const compressed = await compressImageFile(file, 800, 0.82);
    setEditingItem({ ...editingItem, photo_uri: compressed });
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !editingItem) return;
    await upsertMenuItem(db, {
      ...editingItem,
      name_vi: editingItem.name_vi.trim() || editingItem.name_en.trim() || 'Món mới',
      name_en: editingItem.name_en.trim() || editingItem.name_vi.trim() || 'New Item',
      price_vnd: Math.max(0, Math.trunc(editingItem.price_vnd)),
      duration_min: editingItem.kind === 'session' ? (editingItem.duration_min ?? 60) : null,
    });
    setEditingItem(null);
    onSaved(t.customize.savedToast);
  };

  const handleResetDemo = async () => {
    if (!isOwner) return;
    if (!window.confirm(t.customize.resetConfirm)) return;
    await resetToDemoTemplate(db);
    onSaved(t.customize.savedToast);
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <h2 style={{ fontSize: '1.35rem' }}>{t.customize.title}</h2>
        <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
          {t.customize.subtitle}
        </p>
      </div>

      {!isOwner && (
        <div className="wash-pill wash-peach">{t.customize.ownerOnlyNote}</div>
      )}

      {/* Store Branding & Security Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '14px' }}>
        <form className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }} onSubmit={handleSaveStore}>
          <h3 style={{ fontSize: '1.08rem' }}>{t.customize.storeSection}</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className="pin-mascot" style={{ width: '76px', height: '76px', flexShrink: 0 }}>
              <img
                src={assetUrl(logoUri)}
                alt={storeName}
                className="watercolor-art"
              />
            </div>
            <label className="tap-btn" style={{ fontSize: '0.82rem', cursor: isOwner ? 'pointer' : 'not-allowed', opacity: isOwner ? 1 : 0.6 }}>
              <ImagePlus size={16} />
              <span>{t.customize.uploadLogo}</span>
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={!isOwner}
                onChange={handleLogoUpload}
              />
            </label>
          </div>

          <label className="field-label">
            <span>{t.customize.storeName}</span>
            <input
              type="text"
              className="field-input"
              disabled={!isOwner}
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
            />
          </label>
          <label className="field-label">
            <span>{t.customize.taglineVi}</span>
            <input
              type="text"
              className="field-input"
              disabled={!isOwner}
              value={taglineVi}
              onChange={(e) => setTaglineVi(e.target.value)}
            />
          </label>
          <label className="field-label">
            <span>{t.customize.taglineEn}</span>
            <input
              type="text"
              className="field-input"
              disabled={!isOwner}
              value={taglineEn}
              onChange={(e) => setTaglineEn(e.target.value)}
            />
          </label>
          <button type="submit" className="tap-btn tap-btn-primary" disabled={!isOwner}>
            <Save size={16} />
            <span>{t.customize.saveStore}</span>
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <form className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }} onSubmit={handleSaveSecurity}>
            <h3 style={{ fontSize: '1.08rem' }}>{t.customize.securitySection}</h3>
            <label className="field-label">
              <span>{t.customize.idleTimeoutLabel}</span>
              <input
                type="number"
                min={1}
                max={240}
                className="field-input tabular-nums"
                disabled={!isOwner}
                value={idleMin}
                onChange={(e) => setIdleMin(Math.max(1, Number(e.target.value) || 15))}
              />
            </label>
            <button type="submit" className="tap-btn" disabled={!isOwner}>
              <Save size={16} />
              <span>{t.customize.saveSecurity}</span>
            </button>
          </form>

          <div className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h3 style={{ fontSize: '1.05rem' }}>{t.customize.resetDemoTitle}</h3>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
              {t.customize.resetDemoDesc}
            </p>
            <button
              type="button"
              className="tap-btn"
              style={{ color: 'var(--wash-rose-ink)', borderColor: 'var(--wash-rose-border)' }}
              disabled={!isOwner}
              onClick={handleResetDemo}
            >
              <RotateCcw size={16} />
              <span>{t.customize.resetDemoBtn}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Guided Client VietQR & Bank Webhook Setup Wizard */}
      <form
        className="paper-card"
        style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
        onSubmit={handleSaveBankWebhook}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <QrCode size={20} color="var(--wash-lavender-ink)" />
          <h3 style={{ fontSize: '1.1rem' }}>{t.webhookWizard.title}</h3>
        </div>
        <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--ink-secondary)' }}>
          {t.webhookWizard.subtitle}
        </p>

        <div className="form-row-2">
          <label className="field-label">
            <span>{t.webhookWizard.bankLabel}</span>
            <select
              className="field-select"
              disabled={!isOwner}
              value={bankBin}
              onChange={(e) => setBankBin(e.target.value)}
            >
              {VIETNAM_BANKS.map((bank) => (
                <option key={bank.bin} value={bank.bin}>
                  {bank.shortName} ({bank.bin})
                </option>
              ))}
            </select>
          </label>

          <label className="field-label">
            <span>{t.webhookWizard.accountNoLabel}</span>
            <input
              type="text"
              className="field-input tabular-nums"
              disabled={!isOwner}
              value={bankAccountNo}
              onChange={(e) => setBankAccountNo(e.target.value)}
            />
          </label>
        </div>

        <div className="form-row-2">
          <label className="field-label">
            <span>{t.webhookWizard.accountNameLabel}</span>
            <input
              type="text"
              className="field-input"
              disabled={!isOwner}
              value={bankAccountName}
              onChange={(e) => setBankAccountName(e.target.value.toUpperCase())}
            />
          </label>

          <label className="field-label">
            <span>{t.webhookWizard.providerLabel}</span>
            <select
              className="field-select"
              disabled={!isOwner}
              value={webhookProvider}
              onChange={(e) => setWebhookProvider(e.target.value as WebhookProvider)}
            >
              <option value="demo">{t.webhookWizard.providerDemo}</option>
              <option value="sepay">{t.webhookWizard.providerSepay}</option>
              <option value="custom">{t.webhookWizard.providerCustom}</option>
            </select>
          </label>
        </div>

        <div className="form-row-2">
          <label className="field-label">
            <span>{t.webhookWizard.apiUrlLabel}</span>
            <input
              type="url"
              className="field-input"
              disabled={!isOwner}
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder="https://pos-api.yourcafe.vn"
            />
          </label>

          <div className="field-label">
            <span>{t.webhookWizard.webhookEndpointLabel}</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                readOnly
                className="field-input"
                value={webhookEndpointUrl}
                style={{ fontSize: '0.8rem' }}
              />
              <button
                type="button"
                className="tap-btn"
                style={{ padding: '8px 12px', fontSize: '0.78rem', flexShrink: 0 }}
                onClick={() => void handleCopyWebhookUrl()}
              >
                <Copy size={15} />
                <span>{t.webhookWizard.copyBtn}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Guided 4-Step Setup Instructions */}
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--paper-canvas)',
            border: '1px solid var(--paper-border)',
            fontSize: '0.8rem',
            color: 'var(--ink-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <strong style={{ color: 'var(--ink-primary)' }}>{t.webhookWizard.stepsTitle}</strong>
          <span>{t.webhookWizard.step1}</span>
          <span>{t.webhookWizard.step2}</span>
          <span>{t.webhookWizard.step3}</span>
          <span>{t.webhookWizard.step4}</span>
        </div>

        {pingStatus !== 'idle' && (
          <div className={`wash-pill ${pingStatus === 'ok' ? 'wash-matcha' : 'wash-peach'}`}>
            {pingStatus === 'ok' ? <CheckCircle2 size={15} /> : <Wifi size={15} />}
            <span>{pingStatus === 'ok' ? t.webhookWizard.testOk : t.webhookWizard.testFail}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button type="submit" className="tap-btn tap-btn-primary" disabled={!isOwner}>
            <Save size={16} />
            <span>{t.webhookWizard.saveBankBtn}</span>
          </button>
          <button type="button" className="tap-btn" onClick={() => void handleTestServer()}>
            <Wifi size={16} />
            <span>{t.webhookWizard.testBtn}</span>
          </button>
        </div>
      </form>

      {/* Menu & Pricing Catalog Editor */}
      <div className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <h3 style={{ fontSize: '1.12rem' }}>{t.customize.menuSection}</h3>
          {isOwner && (
            <button type="button" className="tap-btn tap-btn-primary" onClick={startNewItem}>
              <Plus size={17} />
              <span>{t.customize.addNewItem}</span>
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))', gap: '10px' }}>
          {items.map((item) => (
            <div
              key={item.id}
              style={{
                padding: '12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--paper-canvas)',
                border: '1px solid var(--paper-border)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '8px',
                opacity: item.active ? 1 : 0.55,
              }}
            >
              <div>
                <strong className="font-display" style={{ fontSize: '0.96rem' }}>
                  {locale === 'vi' ? item.name_vi : item.name_en}
                </strong>
                <div className="tabular-nums" style={{ fontSize: '0.86rem', color: 'var(--wash-espresso-ink)', fontWeight: 700 }}>
                  {formatVnd(item.price_vnd, locale)}
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  {locale === 'vi' ? item.description_vi : item.description_en}
                </p>
              </div>
              {isOwner && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ flex: 1, minHeight: '40px', fontSize: '0.78rem', padding: '6px 10px' }}
                    onClick={() => setEditingItem(item)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ flex: 1, minHeight: '40px', fontSize: '0.78rem', padding: '6px 10px' }}
                    onClick={async () => {
                      await upsertMenuItem(db, { ...item, active: !item.active });
                      onSaved(t.customize.savedToast);
                    }}
                  >
                    {item.active ? t.customize.deactivate : t.customize.activate}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Item Edit Modal */}
      {editingItem && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-sheet" onSubmit={handleSaveItem}>
            <h3 style={{ fontSize: '1.15rem' }}>{t.customize.menuSection}</h3>
            {editingItem.photo_uri && (
              <img
                src={editingItem.photo_uri}
                alt={editingItem.name_vi}
                className="menu-card-thumb"
                style={{ height: '120px' }}
              />
            )}
            <label className="tap-btn" style={{ fontSize: '0.82rem', cursor: 'pointer' }}>
              <ImagePlus size={16} />
              <span>{t.customize.uploadPhoto}</span>
              <input type="file" accept="image/*" hidden onChange={handleItemPhotoUpload} />
            </label>

            <label className="field-label">
              <span>{t.customize.itemNameVi}</span>
              <input
                type="text"
                required
                className="field-input"
                value={editingItem.name_vi}
                onChange={(e) => setEditingItem({ ...editingItem, name_vi: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t.customize.itemNameEn}</span>
              <input
                type="text"
                className="field-input"
                value={editingItem.name_en}
                onChange={(e) => setEditingItem({ ...editingItem, name_en: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t.customize.itemDescVi}</span>
              <textarea
                className="field-textarea"
                value={editingItem.description_vi}
                onChange={(e) => setEditingItem({ ...editingItem, description_vi: e.target.value })}
              />
            </label>
            <label className="field-label">
              <span>{t.customize.itemDescEn}</span>
              <textarea
                className="field-textarea"
                value={editingItem.description_en}
                onChange={(e) => setEditingItem({ ...editingItem, description_en: e.target.value })}
              />
            </label>
            <div className="form-row-2">
              <label className="field-label">
                <span>{t.customize.itemPrice}</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  className="field-input tabular-nums"
                  value={editingItem.price_vnd}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      price_vnd: Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                    })
                  }
                />
              </label>
              <label className="field-label">
                <span>{t.customize.itemCategory}</span>
                <select
                  className="field-select"
                  value={editingItem.category_id}
                  onChange={(e) => setEditingItem({ ...editingItem, category_id: e.target.value })}
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {locale === 'vi' ? cat.name_vi : cat.name_en}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-row-2">
              <label className="field-label">
                <span>{t.customize.itemKind}</span>
                <select
                  className="field-select"
                  value={editingItem.kind}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, kind: e.target.value as MenuItemKind })
                  }
                >
                  <option value="drink">drink</option>
                  <option value="pastry">pastry</option>
                  <option value="food">food</option>
                  <option value="treat">treat</option>
                  <option value="session">session</option>
                </select>
              </label>
              {editingItem.kind === 'session' && (
                <label className="field-label">
                  <span>{t.customize.itemDuration}</span>
                  <input
                    type="number"
                    min={15}
                    step={15}
                    className="field-input tabular-nums"
                    value={editingItem.duration_min ?? 60}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        duration_min: Math.max(15, Math.trunc(Number(e.target.value) || 60)),
                      })
                    }
                  />
                </label>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                className="tap-btn"
                style={{ flex: 1 }}
                onClick={() => setEditingItem(null)}
              >
                {t.sell.cancel}
              </button>
              <button type="submit" className="tap-btn tap-btn-primary" style={{ flex: 2 }}>
                {t.customize.saveItem}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
