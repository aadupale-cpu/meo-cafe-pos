import { useEffect, useState } from 'react';
import { CalendarClock, Check, HeartPulse, ImagePlus, Plus, Save, X } from 'lucide-react';
import {
  generateUlid,
  nowUtcIso,
  type Cat,
  type CatHealthRecord,
  type CatShift,
  type CatTier,
  type CatTierMeta,
  type User,
} from '@meo/shared';
import { db } from '../db/database.ts';
import { upsertCat } from '../db/repositories/catRepo.ts';
import {
  addCatHealthRecord,
  getStoreDateKey,
  upsertCatShift,
  type CatWelfareSnapshot,
} from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { compressImageFile } from '../utils/imageCompress.ts';

const PRESET_WATERCOLOR_PORTRAITS = [
  '/art/cat-mochi.jpg',
  '/art/cat-matcha.jpg',
  '/art/cat-yuzu.jpg',
  '/art/cat-boba.jpg',
  '/art/cat-kuro.jpg',
  '/art/cat-banhmi.jpg',
];

interface CatProfileModalProps {
  storeId: string;
  user: User;
  snapshot: CatWelfareSnapshot | null; // null => creating a new cat
  todayShift: CatShift | null;
  tierConfigs: CatTierMeta[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onPickCatForSell?: (cat: Cat) => void;
}

export function CatProfileModal({
  storeId,
  user,
  snapshot,
  todayShift,
  tierConfigs,
  onClose,
  onSaved,
  onPickCatForSell,
}: CatProfileModalProps) {
  const { locale, t } = useI18n();
  const canEditProfile = user.role === 'owner' || user.role === 'manager';
  const isNew = snapshot === null;
  const [editing, setEditing] = useState<boolean>(isNew);

  // Editable cat form
  const [name, setName] = useState(snapshot?.cat.name ?? '');
  const [breed, setBreed] = useState(snapshot?.cat.breed ?? '');
  const [tier, setTier] = useState<CatTier>(snapshot?.cat.tier ?? 'standard');
  const [tagsText, setTagsText] = useState(snapshot?.cat.tags.join(', ') ?? 'calm, friendly');
  const [bioVi, setBioVi] = useState(snapshot?.cat.bio_vi ?? '');
  const [bioEn, setBioEn] = useState(snapshot?.cat.bio_en ?? '');
  const [favoriteTreat, setFavoriteTreat] = useState(snapshot?.cat.favorite_treat ?? '');
  const [dailyTreatLimit, setDailyTreatLimit] = useState(snapshot?.cat.daily_treat_limit ?? 4);
  const [notes, setNotes] = useState(snapshot?.cat.notes ?? '');
  const [photoUri, setPhotoUri] = useState<string>(
    snapshot?.cat.photo_uri ?? PRESET_WATERCOLOR_PORTRAITS[0]!,
  );

  // Shift form
  const [shiftStart, setShiftStart] = useState(todayShift?.start_time ?? '09:00');
  const [shiftEnd, setShiftEnd] = useState(todayShift?.end_time ?? '17:00');

  // Health records
  const [healthRecords, setHealthRecords] = useState<CatHealthRecord[]>([]);
  const [showAddHealth, setShowAddHealth] = useState(false);
  const [healthType, setHealthType] = useState<CatHealthRecord['type']>('vaccine');
  const [recordedOn, setRecordedOn] = useState(getStoreDateKey());
  const [dueOn, setDueOn] = useState('');
  const [healthNote, setHealthNote] = useState('');

  useEffect(() => {
    if (!snapshot) return;
    db.cat_health_records
      .where('cat_id')
      .equals(snapshot.cat.id)
      .toArray()
      .then((rows) => {
        setHealthRecords(rows.sort((a, b) => b.recorded_on.localeCompare(a.recorded_on)));
      });
  }, [snapshot]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file, 800, 0.82);
    setPhotoUri(compressed);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const now = nowUtcIso();
    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const catToSave: Cat = snapshot
      ? {
          ...snapshot.cat,
          name: name.trim(),
          breed: breed.trim(),
          tier,
          tags,
          bio_vi: bioVi.trim(),
          bio_en: bioEn.trim(),
          favorite_treat: favoriteTreat.trim(),
          daily_treat_limit: Math.max(0, Math.trunc(dailyTreatLimit)),
          notes: notes.trim(),
          photo_uri: photoUri,
          updated_at: now,
        }
      : {
          id: generateUlid(),
          store_id: storeId,
          name: name.trim(),
          breed: breed.trim(),
          tier,
          status: 'on_floor',
          status_changed_at: now,
          rest_until: null,
          photo_uri: photoUri,
          tags,
          bio_vi: bioVi.trim(),
          bio_en: bioEn.trim(),
          favorite_treat: favoriteTreat.trim(),
          daily_treat_limit: Math.max(0, Math.trunc(dailyTreatLimit)),
          notes: notes.trim(),
          active: true,
          created_at: now,
          updated_at: now,
        };

    await upsertCat(db, catToSave);
    onSaved(`${t.cats.saveCat}: ${catToSave.name}`);
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot) return;
    await upsertCatShift(db, {
      id: todayShift?.id,
      cat_id: snapshot.cat.id,
      date: getStoreDateKey(),
      start_time: shiftStart,
      end_time: shiftEnd,
    });
    onSaved(`${t.cats.saveShift}: ${snapshot.cat.name} (${shiftStart}–${shiftEnd})`);
  };

  const handleSaveHealth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot) return;
    await addCatHealthRecord(db, {
      cat_id: snapshot.cat.id,
      type: healthType,
      recorded_on: recordedOn,
      due_on: dueOn || null,
      note: healthNote,
    });
    setShowAddHealth(false);
    setHealthNote('');
    setDueOn('');
    onSaved(`${t.cats.saveHealth}: ${snapshot.cat.name}`);
  };

  const tierMeta = tierConfigs.find((tc) => tc.tier === (snapshot?.cat.tier ?? tier));

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: '1.2rem' }}>
            {isNew ? t.cats.addCat : editing ? t.cats.editProfile : snapshot.cat.name}
          </h2>
          <button type="button" className="qty-btn" aria-label={t.sell.cancel} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {editing ? (
          <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className="roster-avatar">
                <img src={photoUri} alt={name || 'Cat'} className="watercolor-art" />
              </div>
              <label className="tap-btn" style={{ fontSize: '0.8rem', cursor: 'pointer' }}>
                <ImagePlus size={16} />
                <span>{t.cats.uploadPhoto}</span>
                <input type="file" accept="image/*" hidden onChange={handlePhotoUpload} />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', fontWeight: 600 }}>
                {t.cats.pickPresetArt}
              </span>
              <div className="preset-art-grid">
                {PRESET_WATERCOLOR_PORTRAITS.map((art) => (
                  <button
                    key={art}
                    type="button"
                    className="preset-art-btn"
                    aria-pressed={photoUri === art}
                    onClick={() => setPhotoUri(art)}
                  >
                    <img src={art} alt="Preset cat" className="watercolor-art" style={{ width: '100%', height: '100%' }} />
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label className="field-label">
                <span>{t.cats.catName}</span>
                <input
                  type="text"
                  required
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="field-label">
                <span>{t.cats.breed}</span>
                <input
                  type="text"
                  className="field-input"
                  value={breed}
                  onChange={(e) => setBreed(e.target.value)}
                />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label className="field-label">
                <span>{t.cats.tier}</span>
                <select
                  className="field-select"
                  value={tier}
                  onChange={(e) => setTier(e.target.value as CatTier)}
                >
                  {tierConfigs.map((tc) => (
                    <option key={tc.tier} value={tc.tier}>
                      {locale === 'vi' ? tc.label_vi : tc.label_en}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                <span>{t.cats.dailyTreatLimit}</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  className="field-input tabular-nums"
                  value={dailyTreatLimit}
                  onChange={(e) => setDailyTreatLimit(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
            </div>

            <label className="field-label">
              <span>{t.cats.tags}</span>
              <input
                type="text"
                className="field-input"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </label>

            <label className="field-label">
              <span>{t.cats.bioVi}</span>
              <textarea
                className="field-textarea"
                value={bioVi}
                onChange={(e) => setBioVi(e.target.value)}
              />
            </label>

            <label className="field-label">
              <span>{t.cats.bioEn}</span>
              <textarea
                className="field-textarea"
                value={bioEn}
                onChange={(e) => setBioEn(e.target.value)}
              />
            </label>

            <label className="field-label">
              <span>{t.cats.favoriteTreat}</span>
              <input
                type="text"
                className="field-input"
                value={favoriteTreat}
                onChange={(e) => setFavoriteTreat(e.target.value)}
              />
            </label>

            <label className="field-label">
              <span>{t.cats.careNotes}</span>
              <input
                type="text"
                className="field-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                className="tap-btn"
                style={{ flex: 1 }}
                onClick={() => (isNew ? onClose() : setEditing(false))}
              >
                {t.sell.cancel}
              </button>
              <button type="submit" className="tap-btn tap-btn-primary" style={{ flex: 2 }}>
                <Save size={17} />
                <span>{t.cats.saveCat}</span>
              </button>
            </div>
          </form>
        ) : (
          snapshot && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div className="roster-avatar" style={{ width: '96px', height: '96px' }}>
                  <img
                    src={snapshot.cat.photo_uri ?? '/art/mascot-coffee-cat.jpg'}
                    alt={snapshot.cat.name}
                    className="watercolor-art"
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {tierMeta && (
                      <span className="wash-pill wash-peach">
                        {locale === 'vi' ? tierMeta.label_vi : tierMeta.label_en}
                      </span>
                    )}
                    <span
                      className={`wash-pill ${
                        snapshot.isEligibleForAssignment ? 'wash-matcha' : 'wash-rose'
                      }`}
                    >
                      {snapshot.isEligibleForAssignment
                        ? t.cats.eligibleBadge
                        : t.cats.blockedBadge}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                    {snapshot.cat.breed}
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {snapshot.cat.tags.map((tag) => (
                      <span key={tag} className="wash-pill wash-espresso" style={{ padding: '3px 9px', fontSize: '0.74rem' }}>
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                {locale === 'vi' ? snapshot.cat.bio_vi : snapshot.cat.bio_en}
              </p>

              <div
                style={{
                  background: 'var(--paper-canvas)',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--paper-border)',
                  fontSize: '0.82rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div>
                  <strong>{t.cats.favoriteTreat}:</strong> {snapshot.cat.favorite_treat || '—'}
                </div>
                <div>
                  <strong>{t.cats.dailyTreatLimit}:</strong>{' '}
                  <span className="tabular-nums">{snapshot.cat.daily_treat_limit}</span>
                </div>
                {snapshot.cat.notes && (
                  <div>
                    <strong>{t.cats.careNotes}:</strong> {snapshot.cat.notes}
                  </div>
                )}
              </div>

              {/* Pick cat for Sell (only if welfare-eligible!) */}
              {snapshot.isEligibleForAssignment && onPickCatForSell && (
                <button
                  type="button"
                  className="tap-btn tap-btn-primary"
                  onClick={() => onPickCatForSell(snapshot.cat)}
                >
                  <Check size={18} />
                  <span>{t.cats.pickForOrder}</span>
                </button>
              )}

              {/* Today's Shift Planner */}
              <form
                onSubmit={handleSaveShift}
                style={{
                  padding: '12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--paper-canvas)',
                  border: '1px solid var(--paper-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.86rem' }}>
                  <CalendarClock size={16} color="var(--wash-matcha-ink)" />
                  <span>{t.cats.todayShift}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '8px', alignItems: 'end' }}>
                  <label className="field-label">
                    <span>{t.cats.startTime}</span>
                    <input
                      type="time"
                      className="field-input"
                      value={shiftStart}
                      onChange={(e) => setShiftStart(e.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    <span>{t.cats.endTime}</span>
                    <input
                      type="time"
                      className="field-input"
                      value={shiftEnd}
                      onChange={(e) => setShiftEnd(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="tap-btn" style={{ padding: '8px 14px', fontSize: '0.8rem' }}>
                    {t.cats.saveShift}
                  </button>
                </div>
              </form>

              {/* Health & Vaccine Log */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.88rem' }}>
                    <HeartPulse size={16} color="var(--wash-rose-ink)" />
                    <span>{t.cats.healthHistory}</span>
                  </div>
                  <button
                    type="button"
                    className="wash-pill wash-matcha"
                    style={{ cursor: 'pointer', minHeight: '36px' }}
                    onClick={() => setShowAddHealth((v) => !v)}
                  >
                    <Plus size={14} />
                    <span>{t.cats.addHealth}</span>
                  </button>
                </div>

                {showAddHealth && (
                  <form
                    onSubmit={handleSaveHealth}
                    style={{
                      padding: '12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--paper-canvas)',
                      border: '1px solid var(--paper-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                      <label className="field-label">
                        <span>Type</span>
                        <select
                          className="field-select"
                          value={healthType}
                          onChange={(e) =>
                            setHealthType(e.target.value as CatHealthRecord['type'])
                          }
                        >
                          <option value="vaccine">{t.cats.healthTypeVaccine}</option>
                          <option value="vet">{t.cats.healthTypeVet}</option>
                          <option value="note">{t.cats.healthTypeNote}</option>
                        </select>
                      </label>
                      <label className="field-label">
                        <span>{t.cats.recordedOn}</span>
                        <input
                          type="date"
                          className="field-input"
                          value={recordedOn}
                          onChange={(e) => setRecordedOn(e.target.value)}
                        />
                      </label>
                      <label className="field-label">
                        <span>{t.cats.dueOn}</span>
                        <input
                          type="date"
                          className="field-input"
                          value={dueOn}
                          onChange={(e) => setDueOn(e.target.value)}
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      className="field-input"
                      value={healthNote}
                      onChange={(e) => setHealthNote(e.target.value)}
                      placeholder={t.cats.healthNote}
                    />
                    <button type="submit" className="tap-btn tap-btn-primary">
                      {t.cats.saveHealth}
                    </button>
                  </form>
                )}

                {healthRecords.map((hr) => (
                  <div
                    key={hr.id}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--paper-canvas)',
                      border: '1px solid var(--paper-border)',
                      fontSize: '0.8rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>
                      <strong>{hr.type.toUpperCase()}</strong> · {hr.recorded_on}
                      {hr.note ? ` — ${hr.note}` : ''}
                    </span>
                    {hr.due_on && (
                      <span className="wash-pill wash-peach" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                        {t.cats.dueOn}: {hr.due_on}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {canEditProfile && (
                <button type="button" className="tap-btn" onClick={() => setEditing(true)}>
                  {t.cats.editProfile}
                </button>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}
