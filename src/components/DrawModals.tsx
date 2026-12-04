import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { CalendarCheck2, Crop, ImagePlus, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { Draw, Prize } from '../types.ts';
import {
  ApiError,
  addMonthsFormatted,
  api,
  formatWeekdaysLabel,
  normalizeWeekdays,
  toInputDate,
} from '../lib/api.ts';

const WEEKDAY_OPTIONS: Array<{ day: number; letter: string; fullName: string }> = [
  { day: 1, letter: 'M', fullName: 'Monday' },
  { day: 2, letter: 'T', fullName: 'Tuesday' },
  { day: 3, letter: 'W', fullName: 'Wednesday' },
  { day: 4, letter: 'T', fullName: 'Thursday' },
  { day: 5, letter: 'F', fullName: 'Friday' },
  { day: 6, letter: 'S', fullName: 'Saturday' },
  { day: 7, letter: 'S', fullName: 'Sunday' },
];

interface BillboardPreset {
  id: 'wide-banner' | 'landscape-poster';
  label: string;
  description: string;
  width: number;
  height: number;
}

const BILLBOARD_PRESETS: BillboardPreset[] = [
  {
    id: 'wide-banner',
    label: 'Wide banner',
    description: '2048 × 711 px',
    width: 2048,
    height: 711,
  },
  {
    id: 'landscape-poster',
    label: 'Landscape poster',
    description: '1378 × 1142 px',
    width: 1378,
    height: 1142,
  },
];

function decodeImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Unable to decode the selected image file.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode cropped billboard image.'));
          return;
        }
        resolve(blob);
      },
      mime,
      quality
    );
  });
}

async function autoCropBillboardPoster(file: File, presetId: BillboardPreset['id']) {
  const preset = BILLBOARD_PRESETS.find((p) => p.id === presetId) ?? BILLBOARD_PRESETS[0];
  const img = await decodeImageFile(file);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) {
    throw new Error('Image dimensions could not be determined.');
  }

  const targetRatio = preset.width / preset.height;
  const srcRatio = origW / origH;
  let sx = 0;
  let sy = 0;
  let sw = origW;
  let sh = origH;

  if (srcRatio > targetRatio) {
    sw = Math.round(origH * targetRatio);
    sx = Math.round((origW - sw) / 2);
  } else if (srcRatio < targetRatio) {
    sh = Math.round(origW / targetRatio);
    sy = Math.round((origH - sh) / 2);
  }

  const canvas = document.createElement('canvas');
  canvas.width = preset.width;
  canvas.height = preset.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas context is unavailable.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, preset.width, preset.height);

  let mime =
    file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  let blob = await canvasToBlob(canvas, mime, 0.92);
  const maxBytes = 4823449.6;

  if (blob.size > maxBytes) {
    mime = 'image/webp';
    blob = await canvasToBlob(canvas, mime, 0.88);
    if (blob.size > maxBytes) {
      mime = 'image/jpeg';
      blob = await canvasToBlob(canvas, mime, 0.85);
    }
  }

  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'poster';
  return {
    file: new File([blob], `${baseName}_billboard.${ext}`, { type: mime }),
    width: preset.width,
    height: preset.height,
    originalWidth: origW,
    originalHeight: origH,
    preset,
  };
}

const EMPTY_PRIZE: Prize = {
  rankOrder: 1,
  title: '',
  valueDisplay: '',
  numericValue: 0,
  currency: 'ZAR',
  quantity: 1,
  description: '',
};

interface CreateEditDrawModalProps {
  existingDraw: Draw | null;
  onClose: () => void;
  onSaved: (draw: Draw) => Promise<void> | void;
}

export function CreateEditDrawModal({
  existingDraw,
  onClose,
  onSaved,
}: CreateEditDrawModalProps) {
  const isEdit = !!existingDraw;
  const todayStr = new Date().toISOString().slice(0, 10);

  const [title, setTitle] = useState(existingDraw?.title || '');
  const [campaignCode, setCampaignCode] = useState(existingDraw?.campaignCode || '');
  const [drawType, setDrawType] = useState(existingDraw?.drawType || 'Sports Promotion');
  const [status, setStatus] = useState<'draft' | 'upcoming' | 'active'>(
    existingDraw && (existingDraw.status === 'upcoming' || existingDraw.status === 'active')
      ? existingDraw.status
      : 'upcoming'
  );
  const [description, setDescription] = useState(existingDraw?.description || '');
  const [rules, setRules] = useState(existingDraw?.rules || '');
  const [posterUrl, setPosterUrl] = useState(existingDraw?.posterUrl || '');
  const [startDate, setStartDate] = useState(
    existingDraw ? toInputDate(existingDraw.startDate) : todayStr
  );
  const [closeDate, setCloseDate] = useState(
    existingDraw ? toInputDate(existingDraw.closeDate) : todayStr
  );
  const [drawDate, setDrawDate] = useState(
    existingDraw ? toInputDate(existingDraw.drawDate) : todayStr
  );
  const [drawScheduleMode, setDrawScheduleMode] = useState<'selected_day' | 'every_day'>(
    existingDraw?.drawScheduleMode || 'selected_day'
  );
  const [drawWeekdays, setDrawWeekdays] = useState<number[]>(() =>
    normalizeWeekdays(existingDraw?.drawWeekdays)
  );
  const [cycleMonths, setCycleMonths] = useState(existingDraw?.cycleMonths || 4);
  const [autoScheduleNext, setAutoScheduleNext] = useState(
    !existingDraw || existingDraw.autoScheduleNext
  );
  const [prizes, setPrizes] = useState<Prize[]>(
    existingDraw && existingDraw.prizes.length > 0
      ? existingDraw.prizes.map((p, idx) => ({ ...p, rankOrder: p.rankOrder || idx + 1 }))
      : [{ ...EMPTY_PRIZE }]
  );
  const [billboardPreset, setBillboardPreset] = useState<BillboardPreset['id']>('wide-banner');
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [uploadingPoster, setUploadingPoster] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePosterUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setUploadNote(null);
    setUploadingPoster(true);
    try {
      const processed = await autoCropBillboardPoster(file, billboardPreset);
      const fd = new FormData();
      fd.append('poster', processed.file);
      const res = await api.upload<{ posterUrl: string }>('/api/uploads/poster', fd);
      setPosterUrl(res.posterUrl);
      setUploadNote(
        `Auto-cropped & resized from ${processed.originalWidth}×${processed.originalHeight} to ${processed.width}×${processed.height} (${processed.preset.label}).`
      );
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Poster upload failed'
      );
    } finally {
      setUploadingPoster(false);
    }
  }

  function updatePrize(index: number, patch: Partial<Prize>) {
    setPrizes((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }

  function addPrizeTier() {
    setPrizes((prev) => [
      ...prev,
      {
        rankOrder: prev.length + 1,
        title: '',
        valueDisplay: '',
        numericValue: 0,
        currency: 'ZAR',
        quantity: 1,
        description: '',
      },
    ]);
  }

  function removePrizeTier(index: number) {
    if (prizes.length <= 1) return;
    setPrizes((prev) =>
      prev.filter((_, i) => i !== index).map((p, i) => ({ ...p, rankOrder: i + 1 }))
    );
  }

  function toggleWeekday(day: number) {
    setDrawWeekdays((prev) => {
      if (prev.includes(day)) {
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== day);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const startIso = `${startDate}T00:00:00.000Z`;
      const closeIso = `${closeDate}T23:59:59.000Z`;
      const drawIso = drawScheduleMode === 'every_day' ? closeIso : `${drawDate}T18:00:00.000Z`;

      const payload = {
        campaignCode: campaignCode.trim() || undefined,
        title: title.trim(),
        drawType,
        status,
        description: description.trim(),
        rules: rules.trim(),
        posterUrl: posterUrl || null,
        startDate: startIso,
        closeDate: closeIso,
        drawDate: drawIso,
        drawScheduleMode,
        drawWeekdays,
        cycleMonths: Number(cycleMonths),
        autoScheduleNext,
        prizes: prizes.map((p, idx) => ({
          rankOrder: idx + 1,
          title: p.title.trim(),
          valueDisplay: p.valueDisplay.trim(),
          numericValue: Number(p.numericValue) || 0,
          currency: p.currency.trim() || 'ZAR',
          quantity: Math.max(1, Number(p.quantity) || 1),
          description: p.description?.trim() || '',
        })),
      };

      const res = isEdit
        ? await api.patch<{ draw: Draw }>(`/api/draws/${existingDraw.id}`, payload)
        : await api.post<{ draw: Draw }>('/api/draws', payload);

      await onSaved(res.draw);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save draw');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto betlink-card rounded-2xl p-4 sm:p-6 my-auto">
        <div className="flex items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-white break-words">
              {isEdit ? `Edit Draw · ${existingDraw.campaignCode}` : 'Create Promotional Draw'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Configure campaign details, poster creative, prizes, and four-month schedule.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg bg-red-950/80 border border-red-500/40 px-4 py-2.5 text-sm text-red-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Draw Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Mega Sports Draw · Season Finale"
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Campaign Code {isEdit ? '(Locked)' : '(Optional)'}
              </label>
              <input
                type="text"
                disabled={isEdit}
                value={campaignCode}
                onChange={(e) => setCampaignCode(e.target.value)}
                placeholder="Auto-generated if blank (e.g. BL-2026-01)"
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white disabled:opacity-50 focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Draw Type</label>
              <select
                value={drawType}
                onChange={(e) => setDrawType(e.target.value)}
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              >
                <option value="Sports Promotion">Sports Promotion</option>
                <option value="Prize Draw">Prize Draw</option>
                <option value="VIP Cash Draw">VIP Cash Draw</option>
                <option value="Seasonal Mega Draw">Seasonal Mega Draw</option>
              </select>
            </div>

            {!isEdit && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Initial Publication State
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'draft' | 'upcoming' | 'active')}
                  className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                >
                  <option value="draft">Draft (Internal Review)</option>
                  <option value="upcoming">Upcoming (Approved & Scheduled)</option>
                  <option value="active">Active (Published Now)</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Cycle Interval (Months)
              </label>
              <input
                type="number"
                min={1}
                max={24}
                value={cycleMonths}
                onChange={(e) => setCycleMonths(Math.max(1, Number(e.target.value) || 4))}
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            <div className="min-w-0">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Closing Date
              </label>
              <input
                type="date"
                required
                value={closeDate}
                onChange={(e) => setCloseDate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                <label className="block text-xs font-medium text-slate-300 whitespace-nowrap">
                  Draw Date
                </label>
                <div
                  role="group"
                  aria-label="Draw date frequency"
                  className="inline-flex shrink-0 rounded-md bg-slate-950/90 border border-slate-700/80 p-0.5 text-[11px] whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => setDrawScheduleMode('selected_day')}
                    aria-pressed={drawScheduleMode === 'selected_day'}
                    className={`min-h-[30px] px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                      drawScheduleMode === 'selected_day'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Selected Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawScheduleMode('every_day')}
                    aria-pressed={drawScheduleMode === 'every_day'}
                    className={`min-h-[30px] px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                      drawScheduleMode === 'every_day'
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Every Day
                  </button>
                </div>
              </div>

              {drawScheduleMode === 'selected_day' ? (
                <input
                  type="date"
                  required
                  value={drawDate}
                  onChange={(e) => setDrawDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
                />
              ) : (
                <div className="space-y-1.5">
                  <div
                    role="group"
                    aria-label="Select one or more draw days of the week"
                    className="grid grid-cols-7 gap-1 py-0.5"
                  >
                    {WEEKDAY_OPTIONS.map((item) => {
                      const isSelected = drawWeekdays.includes(item.day);
                      return (
                        <button
                          key={item.day}
                          type="button"
                          onClick={() => toggleWeekday(item.day)}
                          aria-pressed={isSelected}
                          aria-label={`${item.fullName} (${isSelected ? 'selected' : 'unselected'})`}
                          title={item.fullName}
                          className={`aspect-square w-full max-w-9 min-h-[36px] mx-auto rounded-full flex items-center justify-center text-[11px] font-bold transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-2 border-sky-400 bg-sky-500/20 text-white'
                              : 'border border-slate-700 bg-slate-950/70 text-slate-500 hover:border-slate-500 hover:text-slate-300'
                          }`}
                        >
                          {item.letter}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Runs: <span className="text-sky-300 font-medium">{formatWeekdaysLabel(drawWeekdays)}</span>
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-sky-950/35 border border-sky-500/25 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-sky-300">
                Projected Next {cycleMonths}-Month Cycle
              </p>
              <p className="text-xs text-slate-300 font-mono-tabular mt-0.5">
                Start: {addMonthsFormatted(startDate, cycleMonths)} · Close:{' '}
                {addMonthsFormatted(closeDate, cycleMonths)} · Draw:{' '}
                {drawScheduleMode === 'every_day'
                  ? formatWeekdaysLabel(drawWeekdays)
                  : addMonthsFormatted(drawDate, cycleMonths)}
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={autoScheduleNext}
                onChange={(e) => setAutoScheduleNext(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-sky-500"
              />
              <span>Notify when next cycle is due</span>
            </label>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-300">
                Promotional Poster (Auto-cropped &amp; resized to 2048 × 711 px or 1378 × 1142 px · max 5MB)
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] text-sky-300">
                <Crop className="w-3.5 h-3.5" />
                <span>Auto Banner / Poster Fit</span>
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <select
                aria-label="Poster size preset"
                value={billboardPreset}
                onChange={(e) => setBillboardPreset(e.target.value as BillboardPreset['id'])}
                disabled={uploadingPoster}
                className="w-full sm:w-auto max-w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-400"
              >
                {BILLBOARD_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} · {preset.description}
                  </option>
                ))}
              </select>

              <label className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-white cursor-pointer shrink-0">
                <ImagePlus className="w-4 h-4 text-sky-400" />
                <span>{uploadingPoster ? 'Cropping & Uploading...' : 'Upload Poster Image'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handlePosterUpload}
                  disabled={uploadingPoster}
                  className="hidden"
                />
              </label>
            </div>

            {uploadNote && (
              <p className="text-[11px] text-emerald-300 font-mono-tabular">{uploadNote}</p>
            )}

            {posterUrl && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <img
                  src={posterUrl}
                  alt="Promotional poster preview"
                  referrerPolicy="no-referrer"
                  className="h-24 w-auto max-w-full sm:max-w-[320px] object-contain bg-slate-950 rounded-lg border border-sky-500/30"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPosterUrl('');
                    setUploadNote(null);
                  }}
                  className="text-xs text-red-300 hover:text-red-200 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Campaign Description
              </label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe promotional eligibility, campaign highlights, and prize pool."
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Official Draw Rules
              </label>
              <textarea
                required
                rows={3}
                value={rules}
                onChange={(e) => setRules(e.target.value)}
                placeholder="Enter official promotion rules, 18+ eligibility criteria, and winner verification terms."
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-amber-300">
                Prize Pool ({prizes.length})
              </label>
              <button
                type="button"
                onClick={addPrizeTier}
                className="min-h-[36px] inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Prize Tier
              </button>
            </div>

            <div className="space-y-2.5">
              {prizes.map((prize, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-end rounded-xl bg-slate-950/70 border border-slate-800 p-3"
                >
                  <div className="col-span-12 sm:col-span-4 min-w-0">
                    <label className="block text-[10px] text-slate-400 mb-1">Prize Title</label>
                    <input
                      type="text"
                      required
                      value={prize.title}
                      onChange={(e) => updatePrize(idx, { title: e.target.value })}
                      placeholder="Prize title"
                      className="w-full min-h-[38px] rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-3 min-w-0">
                    <label className="block text-[10px] text-slate-400 mb-1">Display Value</label>
                    <input
                      type="text"
                      required
                      value={prize.valueDisplay}
                      onChange={(e) => {
                        const val = e.target.value;
                        const num = Number(val.replace(/[^0-9.]/g, ''));
                        updatePrize(idx, {
                          valueDisplay: val,
                          numericValue: Number.isFinite(num) && num > 0 ? num : prize.numericValue,
                        });
                      }}
                      placeholder="R50,000"
                      className="w-full min-h-[38px] rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-amber-300 font-semibold font-mono-tabular"
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-2 min-w-0">
                    <label className="block text-[10px] text-slate-400 mb-1">Amount (ZAR)</label>
                    <input
                      type="number"
                      min={0}
                      value={prize.numericValue}
                      onChange={(e) =>
                        updatePrize(idx, { numericValue: Number(e.target.value) || 0 })
                      }
                      placeholder="50000"
                      title="Numeric value for Prize Pool total"
                      className="w-full min-h-[38px] rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 font-mono-tabular"
                    />
                  </div>
                  <div className="col-span-9 sm:col-span-2 min-w-0">
                    <label className="block text-[10px] text-slate-400 mb-1">Qty</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={prize.quantity}
                      onChange={(e) =>
                        updatePrize(idx, {
                          quantity: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      title="Quantity of winners for this prize"
                      className="w-full min-h-[38px] rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 font-mono-tabular"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={prizes.length <= 1}
                      onClick={() => removePrizeTier(idx)}
                      aria-label="Remove prize"
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center p-2 sm:p-1.5 rounded text-slate-400 hover:text-red-300 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingPoster}
              className="min-h-[40px] betlink-gold-btn px-5 py-2 rounded-lg text-sm font-bold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving Draw...' : isEdit ? 'Save Changes' : 'Create Draw'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface NextCyclePreviewModalProps {
  sourceDraw: Draw;
  onClose: () => void;
  onScheduled: (draw: Draw) => Promise<void> | void;
}

export function NextCyclePreviewModal({
  sourceDraw,
  onClose,
  onScheduled,
}: NextCyclePreviewModalProps) {
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [closeDate, setCloseDate] = useState('');
  const [drawDate, setDrawDate] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState('');
  const [publishImmediately, setPublishImmediately] = useState(true);
  const [cycleLabel, setCycleLabel] = useState('');
  const [nextCycleIndex, setNextCycleIndex] = useState(sourceDraw.cycleIndex + 1);
  const [alreadyScheduledChild, setAlreadyScheduledChild] = useState<{ title: string } | null>(
    null
  );
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await api.get<{
          preview: {
            suggestedTitle: string;
            startDate: string;
            closeDate: string;
            drawDate: string;
            description: string;
            rules: string;
            cycleLabel: string;
            nextCycleIndex: number;
            prizes: Prize[];
          };
          alreadyScheduledChild: { title: string } | null;
        }>(`/api/draws/${sourceDraw.id}/next-cycle-preview`);
        if (!active) return;
        setTitle(res.preview.suggestedTitle);
        setStartDate(toInputDate(res.preview.startDate));
        setCloseDate(toInputDate(res.preview.closeDate));
        setDrawDate(toInputDate(res.preview.drawDate));
        setDescription(res.preview.description);
        setRules(res.preview.rules);
        setCycleLabel(res.preview.cycleLabel);
        setNextCycleIndex(res.preview.nextCycleIndex);
        setPrizes(res.preview.prizes);
        setAlreadyScheduledChild(res.alreadyScheduledChild);
      } catch (err) {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Failed to load cycle preview');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [sourceDraw.id]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.post<{ draw: Draw }>(`/api/draws/${sourceDraw.id}/schedule-next`, {
        title: title.trim(),
        startDate: `${startDate}T00:00:00.000Z`,
        closeDate: `${closeDate}T23:59:59.000Z`,
        drawDate: `${drawDate}T18:00:00.000Z`,
        description: description.trim(),
        rules: rules.trim(),
        publishImmediately,
      });
      await onScheduled(res.draw);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to schedule next cycle');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto betlink-card rounded-2xl p-4 sm:p-6 my-auto">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-amber-300">
              {sourceDraw.cycleMonths}-Month Cycle Preview & Approval
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5 break-words">
              Schedule Cycle {nextCycleIndex} · {cycleLabel}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 break-words">
              Source Campaign: {sourceDraw.title} ({sourceDraw.campaignCode}). Previous records remain
              untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="shrink-0 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Calculating next cycle schedule...
          </div>
        ) : alreadyScheduledChild ? (
          <div className="mt-5 rounded-xl bg-emerald-950/50 border border-emerald-500/35 p-4 text-sm text-emerald-200">
            Cycle {nextCycleIndex} has already been scheduled as{' '}
            <strong>{alreadyScheduledChild.title}</strong>.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg bg-red-950/80 border border-red-500/40 px-4 py-2.5 text-sm text-red-200"
              >
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Next Cycle Draw Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-sm text-white font-mono-tabular"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Close Date
                </label>
                <input
                  type="date"
                  required
                  value={closeDate}
                  onChange={(e) => setCloseDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-sm text-white font-mono-tabular"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Draw Date</label>
                <input
                  type="date"
                  required
                  value={drawDate}
                  onChange={(e) => setDrawDate(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-sm text-white font-mono-tabular"
                />
              </div>
            </div>

            <div className="betlink-card-subtle rounded-xl p-3.5">
              <p className="text-xs font-semibold text-amber-300 mb-1.5">
                Inherited Prizes ({prizes.length})
              </p>
              <div className="flex flex-wrap gap-3 text-xs text-slate-200">
                {prizes.map((p, idx) => (
                  <span key={idx} className="font-mono-tabular">
                    {p.title}: <strong className="text-amber-300">{p.valueDisplay}</strong> (×
                    {p.quantity})
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Description</label>
              <textarea
                rows={2}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={publishImmediately}
                onChange={(e) => setPublishImmediately(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-sky-500"
              />
              <span>
                Approve & publish immediately as Upcoming/Active (uncheck to save as Draft)
              </span>
            </label>

            <div className="pt-4 border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Previous cycle records are preserved intact.</span>
              </span>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] betlink-gold-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <CalendarCheck2 className="w-4 h-4" />
                  {submitting ? 'Scheduling...' : 'Approve & Create Next Cycle'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
