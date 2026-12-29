/**
 * St. Mary's Syro-Malabar Catholic Church (stmarysyroclt.org)
 * Live Time-Bounded Special Notice & Poster Spotlight Connector
 *
 * Security & Reliability (Red/Blue/Purple Team Hardened):
 * - Reads ONLY from the least-privilege public view `public_website_notices`
 *   which enforces server-side expiry (`now() < website_expires_at`).
 * - Never injects untrusted HTML (`textContent` everywhere).
 * - Strictly validates HTTPS URLs & image-only poster sources.
 * - Enforces expiration on every page load/reload (both server-side and client-side).
 * - Injects Sanctuary-matched layout styles (`#FAF8F5`, `#13294B`, `#C49A45`) with a
 *   subtle enlarged poster presentation and fails silently (CLS = 0) if no notices are active.
 */
(function () {
  'use strict';

  const CONFIG = window.ST_MARYS_SPOTLIGHT_CONFIG || {
    supabaseUrl: '', // e.g., 'https://<project-ref>.supabase.co'
    supabaseAnonKey: '', // public read-only anon key
    parishAppUrl: 'https://app.stmarysyroclt.org/',
    allowedPosterHosts: [], // optional extra allowlist; defaults to supabaseUrl host
  };

  function isSafeHttpsUrl(raw, allowedHosts) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol !== 'https:') return null;
      if (Array.isArray(allowedHosts) && allowedHosts.length > 0) {
        if (!allowedHosts.includes(parsed.hostname.toLowerCase())) return null;
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }

  function isActiveNow(item, nowMs) {
    const startMs = item.website_starts_at ? Date.parse(item.website_starts_at) : -Infinity;
    const endMs = item.website_expires_at ? Date.parse(item.website_expires_at) : NaN;
    if (!Number.isFinite(endMs)) return false;
    if (nowMs >= endMs) return false;
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
    return true;
  }

  function formatUntilLabel(iso) {
    try {
      return new Date(iso).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  async function fetchActiveNotices() {
    if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) return [];
    const base = CONFIG.supabaseUrl.replace(/\/+$/, '');
    const endpoint = `${base}/rest/v1/public_website_notices?select=*`;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(endpoint, {
        headers: {
          apikey: CONFIG.supabaseAnonKey,
          Authorization: `Bearer ${CONFIG.supabaseAnonKey}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    } finally {
      window.clearTimeout(timer);
    }
  }

  function ensureStyles() {
    if (document.getElementById('parish-spotlight-styles')) return;
    const style = document.createElement('style');
    style.id = 'parish-spotlight-styles';
    style.textContent = `
      .spotlight-band {
        max-width: 72rem;
        margin: 1.5rem auto;
        padding: 0 1rem;
      }
      @media (min-width: 640px) {
        .spotlight-band { padding: 0 1.5rem; }
      }
      @media (min-width: 1024px) {
        .spotlight-band { padding: 0 2rem; }
      }
      .parish-spotlight-card {
        display: grid;
        grid-template-columns: 1fr;
        gap: 1.5rem;
        align-items: center;
        background: var(--color-surface, #ffffff);
        border: 1px solid var(--color-border, #e3dcd2);
        border-top: 3px solid var(--color-gold-decor, #c49a45);
        border-radius: 1rem;
        padding: 1.25rem;
        box-shadow: 0 12px 32px -12px rgba(19, 41, 75, 0.11);
        font-family: var(--font-sans, "Plus Jakarta Sans", system-ui, -apple-system, sans-serif);
        color: var(--color-ink, #1e293b);
      }
      @media (min-width: 768px) {
        .parish-spotlight-card {
          grid-template-columns: minmax(280px, 380px) 1fr;
          gap: 2rem;
          padding: 1.75rem;
        }
      }
      .parish-spotlight-poster {
        width: 100%;
        max-width: 380px;
        margin: 0 auto;
        border-radius: 0.75rem;
        overflow: hidden;
        background: var(--color-linen, #f2ece3);
        border: 1px solid var(--color-border, #e3dcd2);
        box-shadow: 0 10px 24px -10px rgba(19, 41, 75, 0.18);
      }
      .parish-spotlight-poster img {
        display: block;
        width: 100%;
        height: auto;
        max-height: 480px;
        object-fit: contain;
        background: var(--color-linen, #f2ece3);
      }
      .parish-spotlight-body {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
      }
      .parish-spotlight-badges {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
      }
      .parish-spotlight-badge {
        display: inline-flex;
        align-items: center;
        border-radius: 9999px;
        padding: 0.25rem 0.75rem;
        font-size: 0.75rem;
        font-weight: 700;
        letter-spacing: 0.04em;
      }
      .parish-spotlight-badge.primary {
        background: var(--color-gold-soft, #fef9e7);
        color: var(--color-gold-ink, #7a5616);
        border: 1px solid rgba(196, 154, 69, 0.4);
        text-transform: uppercase;
      }
      .parish-spotlight-badge.subtle {
        background: var(--color-navy-soft, #eef3f8);
        color: var(--color-navy, #1e3a5f);
        border: 1px solid var(--color-border, #e3dcd2);
      }
      .parish-spotlight-body h2 {
        margin: 0;
        font-family: var(--font-serif, "Cormorant Garamond", Georgia, serif);
        font-size: clamp(1.5rem, 2.4vw, 2rem);
        font-weight: 700;
        line-height: 1.2;
        color: var(--color-navy-deep, #13294b);
      }
      .parish-spotlight-body p {
        margin: 0;
        font-size: 0.95rem;
        line-height: 1.65;
        color: var(--color-muted, #475569);
      }
      .parish-spotlight-actions {
        margin-top: 0.35rem;
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
      }
      .parish-spotlight-cta {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 2.5rem;
        padding: 0.5rem 1.25rem;
        border-radius: 9999px;
        background: var(--color-navy-deep, #13294b);
        color: #ffffff;
        font-size: 0.875rem;
        font-weight: 700;
        text-decoration: none;
        transition: background-color 150ms ease;
      }
      .parish-spotlight-cta:hover {
        background: var(--color-navy, #1e3a5f);
      }
    `;
    document.head.appendChild(style);
  }

  function renderSpotlight(notices, defaultTickerText) {
    const nowMs = Date.now();
    const active = notices.filter((n) => isActiveNow(n, nowMs));

    // 1. Update Announcement Ticker Bar (#announcement-text)
    const tickerEl = document.getElementById('announcement-text');
    const tickerNotice = active.find(
      (n) =>
        n.website_display_mode === 'ticker_only' ||
        n.website_display_mode === 'banner_and_poster'
    );
    if (tickerEl) {
      if (tickerNotice && (tickerNotice.ticker_text || tickerNotice.title)) {
        tickerEl.textContent = tickerNotice.ticker_text || tickerNotice.title;
      } else if (defaultTickerText) {
        tickerEl.textContent = defaultTickerText;
      }
    }

    // 2. Render Poster Spotlight Section (#parish-website-spotlight)
    const mount = document.getElementById('parish-website-spotlight');
    if (!mount) return;

    const allowedHosts = [];
    try {
      if (CONFIG.supabaseUrl) {
        allowedHosts.push(new URL(CONFIG.supabaseUrl).hostname.toLowerCase());
      }
    } catch {}
    if (Array.isArray(CONFIG.allowedPosterHosts)) {
      CONFIG.allowedPosterHosts.forEach((h) => allowedHosts.push(String(h).toLowerCase()));
    }

    const posterNotices = active.filter((n) => {
      const wantsPoster =
        n.website_display_mode === 'poster_spotlight' ||
        n.website_display_mode === 'banner_and_poster';
      if (!wantsPoster) return false;
      const isImage = !n.flyer_mime_type || String(n.flyer_mime_type).startsWith('image/');
      return isImage && Boolean(isSafeHttpsUrl(n.flyer_url, allowedHosts));
    });

    if (posterNotices.length === 0) {
      mount.setAttribute('hidden', '');
      mount.innerHTML = '';
      return;
    }

    const featured = posterNotices[0];
    const safePosterUrl = isSafeHttpsUrl(featured.flyer_url, allowedHosts);
    const safeAppUrl = isSafeHttpsUrl(CONFIG.parishAppUrl) || 'https://app.stmarysyroclt.org/';

    ensureStyles();
    mount.removeAttribute('hidden');
    mount.textContent = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'parish-spotlight-card';

    // Poster image column (subtle enlarged default presentation, no click-to-enlarge needed)
    const posterFrame = document.createElement('div');
    posterFrame.className = 'parish-spotlight-poster';

    const img = document.createElement('img');
    img.src = safePosterUrl;
    img.alt = featured.title || 'Parish Special Event Poster';
    img.loading = 'eager';
    posterFrame.appendChild(img);

    // Content column
    const body = document.createElement('div');
    body.className = 'parish-spotlight-body';

    const badgeRow = document.createElement('div');
    badgeRow.className = 'parish-spotlight-badges';

    const catBadge = document.createElement('span');
    catBadge.className = 'parish-spotlight-badge primary';
    catBadge.textContent = featured.category_badge || 'Special Notice';
    badgeRow.appendChild(catBadge);

    if (featured.website_expires_at) {
      const expBadge = document.createElement('span');
      expBadge.className = 'parish-spotlight-badge subtle';
      expBadge.textContent = `Active until ${formatUntilLabel(featured.website_expires_at)}`;
      badgeRow.appendChild(expBadge);
    }

    const h2 = document.createElement('h2');
    h2.textContent = featured.title || 'Special Parish Notice';

    const desc = document.createElement('p');
    desc.textContent = featured.summary_preview || featured.description || '';

    const actions = document.createElement('div');
    actions.className = 'parish-spotlight-actions';

    const openAppLink = document.createElement('a');
    openAppLink.href = safeAppUrl;
    openAppLink.target = '_blank';
    openAppLink.rel = 'noopener noreferrer';
    openAppLink.className = 'parish-spotlight-cta';
    openAppLink.textContent = 'View Full Details in Parish App ↗';
    actions.appendChild(openAppLink);

    body.appendChild(badgeRow);
    body.appendChild(h2);
    body.appendChild(desc);
    body.appendChild(actions);

    wrapper.appendChild(posterFrame);
    wrapper.appendChild(body);
    mount.appendChild(wrapper);
  }

  async function init() {
    const tickerEl = document.getElementById('announcement-text');
    const defaultTicker = tickerEl ? tickerEl.textContent : '';
    const notices = await fetchActiveNotices();
    if (notices.length > 0) {
      renderSpotlight(notices, defaultTicker);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    void init();
  }
})();
