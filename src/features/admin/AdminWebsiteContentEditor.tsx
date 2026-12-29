import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, Globe, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import {
  fetchSiteContentOverrides,
  revertSiteContentOverride,
  sanitizeWebsiteOverrideText,
  saveSiteContentOverride,
  SiteContentOverrideRow,
  WEBSITE_CONTENT_SLOTS,
  WebsiteSlotDefinition,
  WebsiteSlotKey,
} from '../../services/websiteContentService';

interface AdminWebsiteContentEditorProps {
  isSandbox: boolean;
  onUpdated?: () => void;
}

export function AdminWebsiteContentEditor({
  isSandbox,
  onUpdated,
}: AdminWebsiteContentEditorProps) {
  const [rows, setRows] = useState<Partial<Record<WebsiteSlotKey, SiteContentOverrideRow>>>({});
  const [drafts, setDrafts] = useState<Partial<Record<WebsiteSlotKey, string>>>({});
  const [loading, setLoading] = useState(!isSandbox);
  const [busyKey, setBusyKey] = useState<WebsiteSlotKey | null>(null);
  const [previewKey, setPreviewKey] = useState<WebsiteSlotKey | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadOverrides = async () => {
    if (isSandbox) return;
    setLoading(true);
    setStatusMsg(null);
    try {
      const map = await fetchSiteContentOverrides();
      setRows(map);
      const nextDrafts: Partial<Record<WebsiteSlotKey, string>> = {};
      for (const slot of WEBSITE_CONTENT_SLOTS) {
        nextDrafts[slot.key] = map[slot.key]?.value_text ?? slot.defaultPreview;
      }
      setDrafts(nextDrafts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load website overrides.';
      setStatusMsg({
        tone: 'err',
        text: msg.toLowerCase().includes('site_content_overrides')
          ? 'Apply migration 20261230_security_hardening.sql in Supabase first to enable live Website Corrections.'
          : msg,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSandbox) {
      const initial: Partial<Record<WebsiteSlotKey, string>> = {};
      for (const slot of WEBSITE_CONTENT_SLOTS) {
        initial[slot.key] = slot.defaultPreview;
      }
      setDrafts(initial);
      return;
    }
    loadOverrides();
  }, [isSandbox]);

  const handleSave = async (slot: WebsiteSlotDefinition) => {
    const raw = drafts[slot.key] ?? '';
    const cleaned = sanitizeWebsiteOverrideText(raw, slot.maxLength);
    if (!cleaned) {
      setStatusMsg({ tone: 'err', text: `${slot.label} cannot be blank.` });
      return;
    }
    if (isSandbox) {
      setRows((prev) => ({
        ...prev,
        [slot.key]: {
          slot_key: slot.key,
          value_text: cleaned,
          previous_value: prev[slot.key]?.value_text ?? null,
          version: (prev[slot.key]?.version ?? 0) + 1,
          updated_at: new Date().toISOString(),
        },
      }));
      setStatusMsg({ tone: 'ok', text: `Sandbox preview saved for "${slot.label}".` });
      return;
    }
    setBusyKey(slot.key);
    setStatusMsg(null);
    try {
      const saved = await saveSiteContentOverride(slot.key, cleaned, slot.maxLength);
      setRows((prev) => ({ ...prev, [slot.key]: saved }));
      setDrafts((prev) => ({ ...prev, [slot.key]: saved.value_text }));
      setStatusMsg({
        tone: 'ok',
        text: `Updated "${slot.label}" on the official website (v${saved.version}, recorded in Audit Logs).`,
      });
      onUpdated?.();
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevert = async (slot: WebsiteSlotDefinition) => {
    const existing = rows[slot.key];
    if (!existing) return;
    const label = existing.previous_value ? 'previous saved version' : 'built-in website default';
    if (!window.confirm(`Revert "${slot.label}" back to its ${label}?`)) return;

    if (isSandbox) {
      const fallback = existing.previous_value ?? slot.defaultPreview;
      setDrafts((prev) => ({ ...prev, [slot.key]: fallback }));
      setRows((prev) => {
        const next = { ...prev };
        delete next[slot.key];
        return next;
      });
      setStatusMsg({ tone: 'ok', text: `Sandbox reverted "${slot.label}".` });
      return;
    }

    setBusyKey(slot.key);
    setStatusMsg(null);
    try {
      const restored = await revertSiteContentOverride(slot.key);
      await loadOverrides();
      setStatusMsg({
        tone: 'ok',
        text: restored
          ? `Reverted "${slot.label}" to the previous version (recorded in Audit Logs).`
          : `Reset "${slot.label}" to the built-in website default (recorded in Audit Logs).`,
      });
      onUpdated?.();
    } catch (err) {
      setStatusMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Revert failed.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-parish-navy/20 bg-white p-4 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-parish-navy/10 p-2 text-parish-navy">
            <Globe className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-parish-ink">
              Website Corrections (No Coding Needed)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-parish-muted">
              Fix any wording, schedule note, office hours, or pastoral message on the official website directly from your phone. Plain text only (HTML tags are automatically stripped), every change is recorded in Audit Logs, and you can undo in one tap.
            </p>
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              Protected by your Vicar / Trustee login (no shared static key)
            </p>
          </div>
        </div>
      </div>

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

      {loading ? (
        <div className="rounded-2xl border border-parish-border bg-white p-6 text-center text-xs text-parish-muted">
          Loading website text slots...
        </div>
      ) : (
        <div className="space-y-3">
          {WEBSITE_CONTENT_SLOTS.map((slot) => {
            const liveRow = rows[slot.key];
            const value = drafts[slot.key] ?? slot.defaultPreview;
            const cleaned = sanitizeWebsiteOverrideText(value, slot.maxLength);
            const isBusy = busyKey === slot.key;
            const isPreviewOpen = previewKey === slot.key;

            return (
              <div
                key={slot.key}
                className="space-y-2.5 rounded-2xl border border-parish-border bg-white p-4 shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-parish-ink">{slot.label}</h4>
                    <p className="text-[11px] text-parish-muted">
                      Shown on: <span className="font-semibold">{slot.locationHint}</span>
                      {liveRow ? (
                        <>
                          {' '}
                          • <span className="text-emerald-700 font-semibold">Custom live (v{liveRow.version})</span>
                        </>
                      ) : (
                        <> • Using built-in website text</>
                      )}
                    </p>
                  </div>
                  <span className="text-[11px] font-medium text-parish-muted">
                    {cleaned.length}/{slot.maxLength}
                  </span>
                </div>

                <textarea
                  rows={2}
                  maxLength={slot.maxLength}
                  value={value}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [slot.key]: e.target.value }))
                  }
                  className="w-full rounded-xl border border-parish-border bg-parish-canvas/50 px-3 py-2 text-sm text-parish-ink focus:border-parish-navy focus:bg-white focus:outline-none"
                />

                {isPreviewOpen && (
                  <div className="rounded-xl border border-parish-gold/40 bg-parish-gold-soft/45 px-3 py-2 text-xs text-parish-ink">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-parish-gold-ink">
                      Live Plain-Text Preview
                    </p>
                    <p className="mt-1 leading-relaxed">{cleaned || '(empty)'}</p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewKey(isPreviewOpen ? null : slot.key)}
                    className="inline-flex items-center gap-1 rounded-lg border border-parish-border px-2.5 py-1.5 text-xs font-semibold text-parish-muted hover:bg-parish-canvas hover:text-parish-ink"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {isPreviewOpen ? 'Hide Preview' : 'Preview'}
                  </button>

                  <div className="flex items-center gap-2">
                    {liveRow && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRevert(slot)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {liveRow.previous_value ? 'Undo to Previous' : 'Reset Default'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSave(slot)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-parish-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-parish-navy-dark disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {isBusy ? 'Saving...' : 'Save to Website'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
