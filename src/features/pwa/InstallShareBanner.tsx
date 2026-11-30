import { lazy, Suspense, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Download,
  QrCode,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import {
  detectInstallPlatform,
  getDeferredInstallPrompt,
  isRunningStandalone,
  shouldAutoShowIosPointer,
  subscribeInstallPrompt,
  triggerNativeInstall,
} from '../../lib/pwaInstall';
import { IosInstallPointerCard } from './IosInstallPointerCard';

// Lazy-load ShareAppModal + offline QR/PDF generator so initial parishioner load adds 0 kB
const ShareAppModal = lazy(() =>
  import('./ShareAppModal').then((m) => ({ default: m.ShareAppModal }))
);

const DISMISS_STORAGE_KEY = 'parish_install_banner_dismissed_v1';

interface InstallShareBannerProps {
  variant?: 'banner' | 'card';
}

export function InstallShareBanner({ variant = 'banner' }: InstallShareBannerProps) {
  const [hasNativePrompt, setHasNativePrompt] = useState(() => Boolean(getDeferredInstallPrompt()));
  const [isStandalone, setIsStandalone] = useState(() => isRunningStandalone());
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showInstructions, setShowInstructions] = useState(false);
  const [iosPointerOpen, setIosPointerOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const platform = detectInstallPlatform();

  useEffect(() => {
    setIsStandalone(isRunningStandalone());
    return subscribeInstallPrompt(() => {
      setHasNativePrompt(Boolean(getDeferredInstallPrompt()));
      setIsStandalone(isRunningStandalone());
    });
  }, []);

  // Gentle auto-show of the Apple floating pointer card once per 7 days on iPhone/iPad Safari
  useEffect(() => {
    if (variant !== 'banner') return;
    if (!shouldAutoShowIosPointer()) return;
    const timer = window.setTimeout(() => {
      setIosPointerOpen(true);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [variant]);

  const handleInstallClick = async () => {
    setFeedback(null);
    if (platform.isIos) {
      setIosPointerOpen(true);
      return;
    }
    if (hasNativePrompt) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'accepted') {
        setFeedback('Parish app installed to your device!');
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }
    setShowInstructions((prev) => !prev);
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
  };

  const hideBannerCard = variant === 'banner' && (dismissed || isStandalone);

  return (
    <>
      {!hideBannerCard && (
        <section
          aria-label="Install and Share Parish App"
          className={
            variant === 'card'
              ? 'rounded-2xl border border-parish-border bg-white p-4 shadow-2xs sm:p-5'
              : 'mb-3.5 rounded-2xl border border-parish-gold/35 bg-white p-3.5 shadow-2xs'
          }
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="shrink-0 rounded-xl bg-parish-navy/10 p-2.5 text-parish-navy">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-parish-ink">
                    {isStandalone ? 'Parish App Installed' : "Install St. Mary's Parish App"}
                  </h3>
                  {isStandalone && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-parish-muted">
                  {isStandalone
                    ? 'Invite family & ward members via WhatsApp, SMS, or printable QR poster.'
                    : 'Add to your home screen for 1-tap Qurbana schedules, offline bulletins & alerts, or share with parishioners.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isStandalone && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-parish-navy px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-parish-navy-dark"
                >
                  <Download className="h-3.5 w-3.5" />
                  {platform.isIos ? `Install on ${platform.isIpad ? 'iPad' : 'iPhone'}` : 'Install App'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-parish-border bg-parish-canvas px-3.5 py-2 text-xs font-semibold text-parish-navy hover:bg-slate-100"
              >
                {variant === 'card' ? (
                  <>
                    <QrCode className="h-3.5 w-3.5 text-parish-gold-ink" />
                    Share App &amp; QR
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5" />
                    Share App
                  </>
                )}
              </button>

              {variant === 'banner' && (
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Dismiss install banner"
                  className="rounded-lg p-1.5 text-parish-muted hover:bg-slate-100 hover:text-parish-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {platform.isInAppBrowser && !isStandalone && (
            <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/75 px-3 py-2 text-[11px] font-medium text-amber-950">
              <Compass className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                Opened inside an in-app browser. Open in{' '}
                <strong>{platform.isIos ? 'Safari' : 'Chrome'}</strong> to add to your Home Screen.
              </span>
            </div>
          )}

          {showInstructions && !isStandalone && !platform.isIos && (
            <div className="mt-3 rounded-xl border border-parish-border bg-parish-canvas p-3 text-xs leading-relaxed text-parish-ink">
              <p>
                <strong>Android / Desktop Browser:</strong> Open your browser menu (⋮ or address-bar
                install icon) and choose <strong>Install app</strong> or{' '}
                <strong>Add to Home screen</strong>.
              </p>
            </div>
          )}

          {feedback && (
            <p className="mt-2 text-xs font-medium text-emerald-800">{feedback}</p>
          )}
        </section>
      )}

      {/* Floating Apple Safari Pointer Card (iPhone bottom / iPad top-right) */}
      <IosInstallPointerCard
        open={iosPointerOpen}
        onClose={() => setIosPointerOpen(false)}
      />

      {/* Lazy-Loaded Share App, Invite Message & Offline QR/PDF Modal */}
      {shareModalOpen && (
        <Suspense fallback={null}>
          <ShareAppModal open={shareModalOpen} onClose={() => setShareModalOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
