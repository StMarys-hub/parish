import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ExternalLink,
  Eye,
  LayoutGrid,
  Music,
  Share2,
  Smartphone,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import { InAppWebViewerModal } from '../../components/InAppWebViewerModal';
import {
  filterParishAppsByCategory,
  getAvailableAppCategories,
  getOrderedParishApps,
  isAppInSeason,
  PARISH_APP_CATEGORY_LABELS,
  ParishAppCategory,
  ParishAppEntry,
  ST_MARYS_APPS,
} from '../../config/parishApps';
import { sanitizeActionUrl } from '../../lib/sanitize';

function AppEmblem({ app }: { app: ParishAppEntry }) {
  if (app.iconKey === 'ephphatha') {
    return (
      <div
        aria-hidden="true"
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-xs ring-1 ring-black/10"
        style={{ backgroundColor: app.emblemBg }}
      >
        <svg viewBox="0 0 100 100" className="h-10 w-10">
          <circle cx="50" cy="50" r="42" fill="none" stroke="#F59E0B" strokeWidth="5.5" />
          <text
            x="50"
            y="67"
            fontFamily="Georgia, serif"
            fontSize="54"
            fontWeight="800"
            fill="#F59E0B"
            textAnchor="middle"
          >
            Ω
          </text>
          <text
            x="50"
            y="62"
            fontFamily="Georgia, serif"
            fontSize="31"
            fontWeight="900"
            fill="#FFFFFF"
            textAnchor="middle"
          >
            Α
          </text>
        </svg>
      </div>
    );
  }

  if (app.iconKey === 'carol') {
    return (
      <div
        aria-hidden="true"
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-xs ring-1 ring-black/10"
        style={{ backgroundColor: app.emblemBg }}
      >
        <svg viewBox="0 0 100 100" className="h-11 w-11">
          <defs>
            <radialGradient id="carolStarGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.9" />
              <stop offset="45%" stopColor="#F5C542" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#F5C542" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r="42" fill="url(#carolStarGlow)" />
          <path
            d="M50,14 L54,46 L84,50 L54,54 L50,86 L46,54 L16,50 L46,46 Z"
            fill="#FDE68A"
          />
          <path
            d="M50,30 L52.5,47.5 L70,50 L52.5,52.5 L50,70 L47.5,52.5 L30,50 L47.5,47.5 Z"
            fill="#FFFBEB"
            transform="rotate(45 50 50)"
          />
        </svg>
      </div>
    );
  }

  const FallbackIcon =
    app.iconKey === 'book'
      ? BookOpen
      : app.iconKey === 'music'
        ? Music
        : app.iconKey === 'users'
          ? Users
          : Sparkles;

  return (
    <div
      aria-hidden="true"
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-xs ring-1 ring-black/10"
      style={{ backgroundColor: app.emblemBg, color: app.accentHex }}
    >
      <FallbackIcon className="h-7 w-7" />
    </div>
  );
}

export function AppsHubView() {
  const [selectedCategory, setSelectedCategory] = useState<'all' | ParishAppCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewApp, setPreviewApp] = useState<{ title: string; url: string } | null>(null);

  const orderedApps = useMemo(() => getOrderedParishApps(ST_MARYS_APPS), []);
  const categories = useMemo(() => getAvailableAppCategories(orderedApps), [orderedApps]);
  const visibleApps = useMemo(
    () => filterParishAppsByCategory(orderedApps, selectedCategory),
    [orderedApps, selectedCategory]
  );

  // Auto-enable category filter bar once the hub grows to 4+ apps across multiple categories
  const showCategoryFilter = orderedApps.length >= 4 && categories.length >= 2;

  const handleShareApp = async (app: ParishAppEntry) => {
    const safeUrl = sanitizeActionUrl(app.url);
    if (!safeUrl) return;

    const sharePayload = {
      title: app.name,
      text: `${app.name} — ${app.tagline}`,
      url: safeUrl,
    };

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share(sharePayload);
        return;
      }
    } catch (err) {
      // User cancelled native share sheet — do not fall back to clipboard toast
      if (err instanceof Error && err.name === 'AbortError') return;
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(safeUrl);
        setCopiedId(app.id);
        window.setTimeout(() => {
          setCopiedId((current) => (current === app.id ? null : current));
        }, 2200);
      }
    } catch {
      // Ignore clipboard permission errors in restricted contexts
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Compact Liturgical Hub Header */}
      <section className="overflow-hidden rounded-2xl border border-parish-border bg-white shadow-2xs">
        <div className="bg-parish-navy px-4 py-4 text-white sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12 text-amber-200">
                <LayoutGrid className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-serif text-lg font-bold leading-tight text-white">
                  St. Mary&apos;s Apps Hub
                </h2>
                <p className="text-xs text-white/80">
                  Official companion apps for our parish community
                </p>
              </div>
            </div>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--parish-hero-badge-bg)',
                border: '1px solid var(--parish-hero-badge-border)',
                color: 'var(--parish-hero-badge-text)',
              }}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {orderedApps.length} {orderedApps.length === 1 ? 'App' : 'Apps'}
            </span>
          </div>
        </div>

        {/* Auto-scaling Category Filter Strip (activates automatically at 4+ apps) */}
        {showCategoryFilter && (
          <div
            role="tablist"
            aria-label="Filter parish apps by category"
            className="flex gap-1.5 overflow-x-auto border-t border-parish-border bg-parish-canvas/70 px-3 py-2.5 no-scrollbar"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'all'}
              onClick={() => setSelectedCategory('all')}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-parish-navy text-white shadow-2xs'
                  : 'bg-white text-parish-muted ring-1 ring-parish-border hover:text-parish-ink'
              }`}
            >
              All Apps
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat}
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedCategory === cat
                    ? 'bg-parish-navy text-white shadow-2xs'
                    : 'bg-white text-parish-muted ring-1 ring-parish-border hover:text-parish-ink'
                }`}
              >
                {PARISH_APP_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Companion App Cards */}
      <div className="grid grid-cols-1 gap-3.5">
        {visibleApps.map((app) => {
          const safeUrl = sanitizeActionUrl(app.url);
          if (!safeUrl) return null;
          const inSeason = isAppInSeason(app);
          const isCopied = copiedId === app.id;

          return (
            <article
              key={app.id}
              className="group overflow-hidden rounded-2xl border border-parish-border bg-white p-4 shadow-2xs transition-shadow hover:shadow-sm sm:p-5"
            >
              <div className="flex items-start gap-3.5">
                <AppEmblem app={app} />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-parish-canvas px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-parish-navy ring-1 ring-parish-border">
                      {PARISH_APP_CATEGORY_LABELS[app.category]}
                    </span>
                    {inSeason && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-amber-200">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                        In Season
                      </span>
                    )}
                    {app.supportsOffline && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200/80">
                        <WifiOff className="h-2.5 w-2.5" aria-hidden="true" />
                        Offline Ready
                      </span>
                    )}
                  </div>

                  <h3 className="mt-1.5 font-serif text-base font-bold leading-snug text-parish-navy sm:text-lg">
                    {app.name}
                  </h3>

                  {app.bilingualSubtitle && (
                    <p className="mt-0.5 text-xs font-medium text-parish-gold-ink">
                      {app.bilingualSubtitle}
                    </p>
                  )}

                  <p className="parish-readable-body mt-2 text-xs leading-relaxed text-parish-muted sm:text-sm">
                    {app.description}
                  </p>
                </div>
              </div>

              {/* Scannable Highlights */}
              {app.highlights.length > 0 && (
                <ul
                  aria-label={`${app.shortName} features`}
                  className="mt-3.5 flex flex-wrap gap-1.5 border-t border-parish-border/70 pt-3"
                >
                  {app.highlights.map((item) => (
                    <li
                      key={item}
                      className="rounded-lg bg-parish-canvas px-2.5 py-1 text-[11px] font-medium text-parish-ink"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}

              {/* Action Row: Primary Full-App Launch + Quick Preview + Share */}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-parish-navy px-4 py-2.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-parish-navy-dark active:scale-[0.99] sm:flex-none"
                >
                  <span>Open {app.shortName}</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-90" aria-hidden="true" />
                </a>

                {app.allowInAppPreview && (
                  <button
                    type="button"
                    onClick={() => setPreviewApp({ title: app.name, url: safeUrl })}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-parish-border bg-parish-canvas px-3.5 py-2.5 text-xs font-semibold text-parish-navy transition-colors hover:bg-slate-100 active:scale-[0.99]"
                    aria-label={`Quick preview ${app.name} inside app`}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleShareApp(app)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-parish-border bg-white px-3 py-2.5 text-xs font-semibold text-parish-muted transition-colors hover:bg-parish-canvas hover:text-parish-navy"
                  aria-label={`Share ${app.name} link`}
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Share</span>
                    </>
                  )}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Future Extensibility & Install Tip Card */}
      <section className="rounded-2xl border border-dashed border-parish-border bg-white/80 p-4 text-center sm:p-5">
        <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-parish-gold-soft text-parish-gold-ink">
          <Smartphone className="h-4 w-4" aria-hidden="true" />
        </div>
        <h3 className="mt-2 text-xs font-bold uppercase tracking-wider text-parish-navy">
          More Parish Apps Coming Soon
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-parish-muted">
          Future St. Mary&apos;s ministry and community apps will appear right here automatically.
          Tip: Open any app above in your browser to add its own shortcut to your home screen for
          full offline access.
        </p>
      </section>

      <InAppWebViewerModal
        isOpen={Boolean(previewApp)}
        title={previewApp?.title ?? ''}
        url={previewApp?.url ?? ''}
        onClose={() => setPreviewApp(null)}
      />
    </div>
  );
}
