import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PreparedGalleryPhoto,
  prepareGalleryPhotoForUpload,
} from '../../lib/galleryImageProcessor';
import {
  deleteGalleryPhoto,
  GALLERY_CATEGORIES,
  GalleryCategory,
  GalleryPhotoRecord,
  listAdminGalleryState,
  STARTER_WEBSITE_PHOTOS,
  toggleStarterGalleryPhotoVisibility,
  uploadGalleryPhoto,
} from '../../services/galleryService';

interface AdminGalleryManagerProps {
  isSandbox: boolean;
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AdminGalleryManager({ isSandbox }: AdminGalleryManagerProps) {
  const [r2Configured, setR2Configured] = useState(true);
  const [maxPhotos, setMaxPhotos] = useState(40);
  const [photos, setPhotos] = useState<GalleryPhotoRecord[]>([]);
  const [hiddenStaticIds, setHiddenStaticIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(!isSandbox);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Upload form state
  const [prepared, setPrepared] = useState<PreparedGalleryPhoto | null>(null);
  const [processingFile, setProcessingFile] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<GalleryCategory>('Feasts & Liturgies');
  const [caption, setCaption] = useState('');
  const [dateLabel, setDateLabel] = useState('');
  const [safeEnvConfirmed, setSafeEnvConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showStarterSection, setShowStarterSection] = useState(false);

  const loadState = async () => {
    if (isSandbox) return;
    setLoading(true);
    setStatusMsg(null);
    try {
      const state = await listAdminGalleryState();
      setR2Configured(state.r2Configured);
      setMaxPhotos(state.maxPhotos);
      setPhotos(state.photos);
      setHiddenStaticIds(state.hiddenStaticIds);
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not load Website Gallery state.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadState();
  }, [isSandbox]);

  useEffect(() => {
    return () => {
      if (prepared?.previewUrl) {
        URL.revokeObjectURL(prepared.previewUrl);
      }
    };
  }, [prepared]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessingFile(true);
    setStatusMsg(null);
    try {
      if (prepared?.previewUrl) URL.revokeObjectURL(prepared.previewUrl);
      const next = await prepareGalleryPhotoForUpload(file);
      setPrepared(next);
    } catch (err) {
      setPrepared(null);
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to process selected photo.',
      });
    } finally {
      setProcessingFile(false);
      e.target.value = '';
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prepared) {
      setStatusMsg({ tone: 'err', text: 'Select a JPG, PNG, or WEBP photo first.' });
      return;
    }
    if (!safeEnvConfirmed) {
      setStatusMsg({
        tone: 'err',
        text: 'Please confirm Safe Environment / parental photo-release consent before publishing.',
      });
      return;
    }
    if (isSandbox) {
      setStatusMsg({ tone: 'ok', text: 'Sandbox preview: photo ready for Cloudflare R2 upload.' });
      return;
    }

    setUploading(true);
    setStatusMsg(null);
    try {
      const added = await uploadGalleryPhoto({
        file: prepared.file,
        width: prepared.width,
        height: prepared.height,
        title,
        caption,
        category,
        dateLabel,
        safeEnvConfirmed: true,
      });
      setPhotos((prev) => [added, ...prev]);
      URL.revokeObjectURL(prepared.previewUrl);
      setPrepared(null);
      setTitle('');
      setCaption('');
      setDateLabel('');
      setSafeEnvConfirmed(false);
      setStatusMsg({
        tone: 'ok',
        text: `Published "${added.title}" to Cloudflare R2 and live Website Gallery (recorded in Audit Logs).`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (photo: GalleryPhotoRecord) => {
    if (!window.confirm(`Remove "${photo.title}" permanently from the Website Gallery and Cloudflare R2?`)) {
      return;
    }
    setBusyId(photo.id);
    setStatusMsg(null);
    try {
      await deleteGalleryPhoto(photo.id);
      setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      setStatusMsg({
        tone: 'ok',
        text: `Removed "${photo.title}" from Cloudflare R2 and the Website Gallery.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStarter = async (photoId: string, currentlyHidden: boolean) => {
    if (isSandbox) {
      setHiddenStaticIds((prev) =>
        currentlyHidden ? prev.filter((id) => id !== photoId) : [...prev, photoId]
      );
      return;
    }
    setBusyId(photoId);
    setStatusMsg(null);
    try {
      await toggleStarterGalleryPhotoVisibility(photoId, !currentlyHidden);
      setHiddenStaticIds((prev) =>
        currentlyHidden ? prev.filter((id) => id !== photoId) : [...prev, photoId]
      );
      setStatusMsg({
        tone: 'ok',
        text: currentlyHidden
          ? 'Restored starter photo to the public Website Gallery.'
          : 'Hidden starter photo from the public Website Gallery.',
      });
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not update photo visibility.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Intro & R2 Status Card */}
      <div className="rounded-2xl border border-parish-navy/20 bg-white p-4 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-parish-navy/10 p-2 text-parish-navy">
            <ImageIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-parish-ink">
                Website Photo Gallery (Cloudflare R2)
              </h3>
              <span className="rounded-full bg-parish-canvas px-2.5 py-0.5 text-[11px] font-bold text-parish-navy">
                {photos.length} / {maxPhotos} R2 Photos
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-parish-muted">
              Add or remove photos on the official website right from your phone. Every photo is automatically resized to crisp WebP (&le;200 KB), stripped of 100% of phone GPS/EXIF metadata, and hosted on Cloudflare R2 ($0 unlimited bandwidth).
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                100% EXIF / GPS Stripped
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-parish-canvas px-2.5 py-0.5 text-[11px] font-semibold text-parish-navy">
                Vicar &amp; Trustee Only
              </span>
            </div>
          </div>
        </div>
      </div>

      {!isSandbox && !loading && !r2Configured && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-bold">One-Time Cloudflare R2 Setup Needed Before Uploading</p>
              <p className="mt-1">
                Add these 5 free Cloudflare R2 secrets in Supabase Dashboard → Edge Functions → Secrets:
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-amber-900">
                R2_ACCOUNT_ID · R2_ACCESS_KEY_ID · R2_SECRET_ACCESS_KEY · R2_BUCKET_NAME · R2_PUBLIC_BASE_URL
              </p>
              <p className="mt-1 text-amber-800">
                You can still hide or restore any built-in starter website photo below immediately.
              </p>
            </div>
          </div>
        </div>
      )}

      {statusMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            statusMsg.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {statusMsg.tone === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Upload Form */}
      <form
        onSubmit={handleUpload}
        className="space-y-3 rounded-2xl border border-parish-border bg-white p-4 shadow-2xs"
      >
        <h4 className="text-sm font-bold text-parish-ink">Add New Photo to Website Gallery</h4>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-parish-navy/30 bg-parish-canvas px-3.5 py-2 text-xs font-semibold text-parish-navy hover:bg-slate-100">
            <Upload className="h-4 w-4" />
            <span>{processingFile ? 'Stripping EXIF & Compressing...' : 'Choose Photo (JPG/PNG/WEBP)'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              disabled={processingFile || uploading}
              className="hidden"
            />
          </label>
          {prepared && (
            <span className="text-xs font-semibold text-emerald-800">
              Ready: {formatKb(prepared.originalBytes)} → {formatKb(prepared.outputBytes)} ({prepared.width}×{prepared.height} · EXIF stripped)
            </span>
          )}
        </div>

        {prepared && (
          <div className="overflow-hidden rounded-xl border border-parish-border bg-parish-canvas/50 p-2">
            <img
              src={prepared.previewUrl}
              alt="Prepared gallery upload preview"
              className="mx-auto max-h-52 rounded-lg object-contain"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-parish-muted">
              Photo Title *
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Parish Feast Procession 2026"
              className="mt-1 w-full rounded-xl border border-parish-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-parish-muted">
              Category *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as GalleryCategory)}
              className="mt-1 w-full rounded-xl border border-parish-border bg-white px-3 py-2 text-sm"
            >
              {GALLERY_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-parish-muted">
              Short Caption *
            </label>
            <input
              type="text"
              required
              maxLength={400}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Brief description shown under the photo on the website"
              className="mt-1 w-full rounded-xl border border-parish-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-parish-muted">
              Event / Date Label
            </label>
            <input
              type="text"
              maxLength={60}
              value={dateLabel}
              onChange={(e) => setDateLabel(e.target.value)}
              placeholder="e.g. October 2026"
              className="mt-1 w-full rounded-xl border border-parish-border px-3 py-2 text-sm"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
          <input
            type="checkbox"
            checked={safeEnvConfirmed}
            onChange={(e) => setSafeEnvConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-amber-400"
          />
          <span>
            <strong>Safe Environment Confirmation (Required):</strong> I confirm this photo is appropriate for the public parish website and that any identifiable minors have diocesan / parental photo-release consent on file.
          </span>
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={uploading || processingFile || !prepared || !safeEnvConfirmed || (!isSandbox && !r2Configured)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-parish-navy px-4 py-2 text-xs font-semibold text-white hover:bg-parish-navy-dark disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Uploading to R2...' : 'Publish Photo to Website'}
          </button>
        </div>
      </form>

      {/* Uploaded Cloudflare R2 Photos Grid */}
      <div className="space-y-2.5 rounded-2xl border border-parish-border bg-white p-4 shadow-2xs">
        <h4 className="text-sm font-bold text-parish-ink">
          Uploaded Live Photos ({photos.length})
        </h4>
        {loading ? (
          <p className="text-xs text-parish-muted">Loading gallery photos...</p>
        ) : photos.length === 0 ? (
          <p className="text-xs text-parish-muted">
            No custom photos uploaded yet. Uploaded photos appear first on the Homepage carousel and /gallery page.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {photos.map((photo) => (
              <div
                key={photo.id}
                className="flex flex-col justify-between overflow-hidden rounded-xl border border-parish-border bg-parish-canvas/40"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-slate-900">
                  <img
                    src={photo.public_url}
                    alt={photo.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="space-y-1.5 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-parish-ink">{photo.title}</p>
                      <p className="text-[11px] text-parish-muted">
                        {photo.category} {photo.date_label ? `• ${photo.date_label}` : ''} • {formatKb(photo.size_bytes)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === photo.id}
                      onClick={() => handleDelete(photo)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                  <p className="line-clamp-2 text-[11px] text-parish-muted">{photo.caption}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Starter Website Photos (Hide / Restore without Code Changes) */}
      <div className="rounded-2xl border border-parish-border bg-white p-4 shadow-2xs">
        <button
          type="button"
          onClick={() => setShowStarterSection((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <div>
            <h4 className="text-sm font-bold text-parish-ink">
              Built-In Starter Website Photos ({STARTER_WEBSITE_PHOTOS.length - hiddenStaticIds.length} visible)
            </h4>
            <p className="text-[11px] text-parish-muted">
              Hide or restore any starter church photo on the website without editing code.
            </p>
          </div>
          <span className="text-xs font-semibold text-parish-navy">
            {showStarterSection ? 'Hide List' : 'Manage'}
          </span>
        </button>

        {showStarterSection && (
          <ul className="mt-3 divide-y divide-parish-border">
            {STARTER_WEBSITE_PHOTOS.map((item) => {
              const isHidden = hiddenStaticIds.includes(item.id);
              return (
                <li key={item.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className={`truncate text-xs font-semibold ${isHidden ? 'text-parish-muted line-through' : 'text-parish-ink'}`}>
                      {item.title}
                    </p>
                    <p className="text-[10px] text-parish-muted">{item.category}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleToggleStarter(item.id, isHidden)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      isHidden
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border border-parish-border bg-parish-canvas text-parish-muted hover:text-rose-700'
                    }`}
                  >
                    {isHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {isHidden ? 'Restore' : 'Hide'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
