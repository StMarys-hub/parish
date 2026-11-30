export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface InstallPlatformInfo {
  isStandalone: boolean;
  isIos: boolean;
  isIpad: boolean;
  isAndroid: boolean;
  isInAppBrowser: boolean;
}

export type InviteLangMode = 'bilingual' | 'en' | 'ml';

const IOS_POINTER_DISMISS_KEY = 'parish_ios_pointer_dismissed_at_v1';
const IOS_POINTER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    notifyListeners();
  });
}

export function subscribeInstallPrompt(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredInstallPrompt;
}

export async function triggerNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredInstallPrompt) return 'unavailable';
  const promptEvent = deferredInstallPrompt;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    deferredInstallPrompt = null;
    notifyListeners();
  }
  return choice.outcome;
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function detectInstallPlatform(
  override?: Partial<{
    userAgent: string;
    platform: string;
    maxTouchPoints: number;
    standalone: boolean;
  }>
): InstallPlatformInfo {
  if (typeof navigator === 'undefined' && !override) {
    return {
      isStandalone: false,
      isIos: false,
      isIpad: false,
      isAndroid: false,
      isInAppBrowser: false,
    };
  }
  const ua = override?.userAgent ?? navigator.userAgent ?? '';
  const platform = override?.platform ?? navigator.platform ?? '';
  const maxTouchPoints = override?.maxTouchPoints ?? navigator.maxTouchPoints ?? 0;
  const isStandalone = override?.standalone ?? isRunningStandalone();

  const isIpad = /ipad/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
  const isIos = /iphone|ipod/i.test(ua) || isIpad;
  const isAndroid = /android/i.test(ua);
  const isInAppBrowser = /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|wv\)/i.test(ua);

  return { isStandalone, isIos, isIpad, isAndroid, isInAppBrowser };
}

export function isIosSafariDevice(): boolean {
  return detectInstallPlatform().isIos;
}

export function getAppInstallUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    const origin = window.location.origin || '';
    if (origin.startsWith('https://')) {
      return `${origin}/`;
    }
  }
  return 'https://app.stmarysyroclt.org/';
}

export function shouldAutoShowIosPointer(): boolean {
  const { isIos, isStandalone } = detectInstallPlatform();
  if (!isIos || isStandalone) return false;
  try {
    const raw = localStorage.getItem(IOS_POINTER_DISMISS_KEY);
    if (!raw) return true;
    const dismissedAt = Number(raw);
    if (!Number.isFinite(dismissedAt)) return true;
    return Date.now() - dismissedAt > IOS_POINTER_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function markIosPointerDismissed(): void {
  try {
    localStorage.setItem(IOS_POINTER_DISMISS_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

/**
 * Builds a warm, concise parish invitation message with a clear description of the app
 * in Bilingual (EN + ML), English, or Malayalam.
 */
export function buildParishInviteMessage(
  url = '',
  langMode: InviteLangMode = 'bilingual'
): string {
  const shareUrl = url || getAppInstallUrl();

  if (langMode === 'ml') {
    return [
      "⛪ സെന്റ് മേരീസ് സീറോ-മലബാർ കത്തോലിക്കാ ഇടവക, ഷാർലറ്റ് (St. Mary's Parish App)",
      '',
      'ഇടവകയിലെ പ്രതിവാര വിശുദ്ധ കുർബാന സമയങ്ങളും അറിയിപ്പുകളും വികാരിയച്ചന്റെ പ്രത്യേക സന്ദേശങ്ങളും ഫോണിൽ എളുപ്പത്തിൽ ലഭിക്കുന്ന സൗജന്യ ഇടവക ആപ്പ് ആണിത്.',
      '',
      '✨ പ്രധാന സവിശേഷതകൾ:',
      '• പ്രതിവാര ബുള്ളറ്റിനും പ്രധാന അറിയിപ്പുകളും',
      '• വിശുദ്ധ കുർബാന, കുമ്പസാരം & സി.സി.ഡി സമയക്രമം',
      '• ഒറ്റ ടാപ്പിൽ കലണ്ടർ, ദിശാനിർദ്ദേശം (GPS) & ഓഫ്‌ലൈൻ വായന',
      '• ഇടവക അറിയിപ്പുകൾക്കുള്ള പുഷ് അലേർട്ടുകൾ',
      '',
      '📲 ആപ്പ് തുറക്കാനും ഹോം സ്ക്രീനിൽ ഇൻസ്റ്റാൾ ചെയ്യാനും:',
      shareUrl,
    ].join('\n');
  }

  if (langMode === 'en') {
    return [
      "⛪ St. Mary's Syro-Malabar Catholic Church — Charlotte, NC (Parish App)",
      '',
      "Stay connected with our parish family! This free official parish app puts weekly Holy Qurbana schedules, parish bulletins, Vicar's special notices, and ministry updates right on your phone.",
      '',
      '✨ What you get:',
      '• Weekly Bulletins & Urgent / Important Parish Notices',
      '• Daily & Regular Holy Qurbana, Confession & CCD Schedules',
      '• 1-Tap Add to Calendar, GPS Directions, Parish On Net & Offline Access',
      '• Optional instant push alerts for important parish updates',
      '',
      '📲 Open & Install on your phone:',
      shareUrl,
    ].join('\n');
  }

  return [
    "⛪ St. Mary's Syro-Malabar Catholic Church — Charlotte, NC",
    '',
    'Our free official Parish App keeps every family connected with weekly Holy Qurbana timings, bulletins, Vicar’s special notices, and ministry updates — right on your home screen!',
    '',
    '✨ Highlights:',
    '• Weekly Bulletins, Priority Notices & 4-Week Search',
    '• Daily & Regular Holy Qurbana, Confession & CCD Schedules',
    '• 1-Tap Calendar, GPS Directions, Parish On Net & Offline Ready',
    '',
    'ഇടവകയിലെ വിശുദ്ധ കുർബാന സമയങ്ങളും പ്രതിവാര അറിയിപ്പുകളും എളുപ്പത്തിൽ അറിയാൻ ഈ ആപ്പ് ഫോണിൽ ഇൻസ്റ്റാൾ ചെയ്യൂ! 🙏',
    '',
    '📲 Open & Install Parish App:',
    shareUrl,
  ].join('\n');
}

export function getSmsShareHref(messageText: string, isIosOverride?: boolean): string {
  const isIos = isIosOverride ?? detectInstallPlatform().isIos;
  const sep = isIos ? '&' : '?';
  return `sms:${sep}body=${encodeURIComponent(messageText)}`;
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

export async function shareParishAppLink(
  langMode: InviteLangMode = 'bilingual'
): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof window === 'undefined') return 'failed';
  const shareUrl = getAppInstallUrl();
  const message = buildParishInviteMessage(shareUrl, langMode);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: "St. Mary's Syro-Malabar Parish App",
        text: message,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'failed';
      }
      // Fall through to clipboard copy if navigator.share rejected outside AbortError
    }
  }

  const copied = await copyTextWithFallback(message);
  return copied ? 'copied' : 'failed';
}
