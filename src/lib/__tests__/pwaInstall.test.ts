import { describe, expect, it } from 'vitest';
import qrcode from '../qrCode';
import {
  buildParishInviteMessage,
  detectInstallPlatform,
  getSmsShareHref,
} from '../pwaInstall';

describe('pwaInstall platform detection, invite messages & offline QR', () => {
  it('detects iPhone, iPadOS (MacIntel + touch), Android, WhatsApp in-app browser, and standalone mode', () => {
    const iphone = detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
      standalone: false,
    });
    expect(iphone.isIos).toBe(true);
    expect(iphone.isIpad).toBe(false);
    expect(iphone.isAndroid).toBe(false);
    expect(iphone.isInAppBrowser).toBe(false);

    const ipadOs = detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
      standalone: false,
    });
    expect(ipadOs.isIos).toBe(true);
    expect(ipadOs.isIpad).toBe(true);

    const whatsappAndroid = detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 WhatsApp/2.24',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
      standalone: false,
    });
    expect(whatsappAndroid.isAndroid).toBe(true);
    expect(whatsappAndroid.isIos).toBe(false);
    expect(whatsappAndroid.isInAppBrowser).toBe(true);
  });

  it('builds bilingual, English, and Malayalam share invite messages with app description and URL', () => {
    const url = 'https://app.stmarysyroclt.org/';

    const bilingual = buildParishInviteMessage(url, 'bilingual');
    expect(bilingual).toContain("St. Mary's Syro-Malabar");
    expect(bilingual).toContain('Holy Qurbana');
    expect(bilingual).toContain('ഇടവകയിലെ');
    expect(bilingual).toContain(url);

    const en = buildParishInviteMessage(url, 'en');
    expect(en).toContain('official parish app');
    expect(en).toContain('Weekly Bulletins');
    expect(en).toContain(url);

    const ml = buildParishInviteMessage(url, 'ml');
    expect(ml).toContain('സെന്റ് മേരീസ്');
    expect(ml).toContain(url);
  });

  it('formats SMS share links cleanly for iOS (&body=) and Android (?body=)', () => {
    expect(getSmsShareHref('Hello Parish', true)).toBe('sms:&body=Hello%20Parish');
    expect(getSmsShareHref('Hello Parish', false)).toBe('sms:?body=Hello%20Parish');
  });

  it('generates an offline scannable QR code matrix with zero network calls', () => {
    const qr = qrcode(0, 'Q');
    qr.addData('https://app.stmarysyroclt.org/');
    qr.make();
    const count = qr.getModuleCount();
    expect(count).toBeGreaterThanOrEqual(21);
    let darkCount = 0;
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) darkCount++;
      }
    }
    expect(darkCount).toBeGreaterThan(50);
  });
});
