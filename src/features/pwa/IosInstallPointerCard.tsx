import { useEffect } from 'react';
import { Compass, PlusSquare, Smartphone, X } from 'lucide-react';
import { detectInstallPlatform, markIosPointerDismissed } from '../../lib/pwaInstall';

interface IosInstallPointerCardProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Floating visual Safari pointer card for Apple iPhone & iPad devices (Carol-style).
 * - iPhone: anchors at bottom with a bouncing downward arrow pointing directly at Safari's Share bar.
 * - iPad: anchors at top-right with an upward arrow pointing at iPad Safari's top-right Share icon.
 * - In-App Browser (WhatsApp/Facebook/Instagram): guides user to open in Safari first.
 */
export function IosInstallPointerCard({ open, onClose }: IosInstallPointerCardProps) {
  const { isIpad, isInAppBrowser } = detectInstallPlatform();
  const deviceName = isIpad ? 'iPad' : 'iPhone';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        markIosPointerDismissed();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleClose = () => {
    markIosPointerDismissed();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`Install St. Mary's Parish App on ${deviceName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className={`fixed inset-0 z-40 flex bg-slate-900/35 px-3 backdrop-blur-[1px] ${
        isIpad
          ? 'items-start justify-end pt-4 sm:pr-5'
          : 'items-end justify-center pb-[calc(env(safe-area-inset-bottom)+14px)]'
      }`}
    >
      <div className="relative w-full max-w-sm rounded-2xl border border-parish-gold/60 bg-white p-4 shadow-2xl ring-1 ring-parish-navy/10">
        {/* Upward pointer arrow for iPad Safari top-right Share icon */}
        {isIpad && (
          <div
            aria-hidden="true"
            className="absolute -top-2.5 right-8 h-4 w-4 rotate-45 border-l border-t border-parish-gold/60 bg-white"
          />
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-parish-navy text-white shadow-2xs">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-parish-navy">
                Install St. Mary&apos;s on {deviceName}
              </h3>
              <p className="text-[11px] text-parish-muted">
                {isInAppBrowser
                  ? 'Open in Safari first to add to Home Screen'
                  : '1-tap Home Screen access, offline schedules & alerts'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Apple install guide"
            className="rounded-lg p-1 text-parish-muted hover:bg-slate-100 hover:text-parish-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isInAppBrowser ? (
          <ol className="mt-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50/75 p-3 text-xs text-parish-ink">
            <li className="flex items-center gap-2">
              <Compass className="h-4 w-4 shrink-0 text-parish-navy" aria-hidden="true" />
              <span>
                <strong>1.</strong> Tap the <strong>Safari / Compass</strong> icon at the corner to
                open this page in <strong>Safari</strong>.
              </span>
            </li>
            <li className="flex items-center gap-2">
              <PlusSquare className="h-4 w-4 shrink-0 text-parish-navy" aria-hidden="true" />
              <span>
                <strong>2.</strong> In Safari, tap <strong>Share</strong> →{' '}
                <strong>Add to Home Screen</strong>.
              </span>
            </li>
          </ol>
        ) : (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-parish-border bg-parish-canvas/80 px-3 py-2.5 text-xs text-parish-ink">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-parish-navy shadow-2xs ring-1 ring-parish-border"
              >
                {/* Authentic Apple Share glyph */}
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3v12" />
                  <path d="M8 7l4-4 4 4" />
                  <path d="M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" />
                </svg>
              </span>
              <span>
                <strong>1.</strong> Tap <strong>Share</strong>{' '}
                <span className="font-semibold text-parish-navy">
                  {isIpad ? 'top-right' : 'below'}
                </span>
              </span>
            </div>

            <span aria-hidden="true" className="font-bold text-parish-gold">
              →
            </span>

            <div className="flex items-center gap-1.5">
              <PlusSquare className="h-4 w-4 shrink-0 text-parish-navy" aria-hidden="true" />
              <span>
                <strong>2. Add to Home Screen</strong>
              </span>
            </div>
          </div>
        )}

        {/* Downward bouncing pointer arrow for iPhone Safari bottom Share button */}
        {!isIpad && !isInAppBrowser && (
          <div
            aria-hidden="true"
            className="mt-2 flex flex-col items-center text-parish-navy"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-parish-gold-ink">
              Tap Safari Share Below
            </span>
            <span className="mt-0.5 animate-bounce text-sm leading-none">▼</span>
            <div className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-b border-r border-parish-gold/60 bg-white" />
          </div>
        )}
      </div>
    </div>
  );
}
