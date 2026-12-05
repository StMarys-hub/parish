import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  Paperclip,
  X,
} from 'lucide-react';
import {
  buildWhatsAppDeepLinkUrl,
  DEFAULT_MAX_WA_URL_LENGTH,
} from '../lib/whatsappFormat';
import {
  copyWhatsAppMessage,
  downloadFlyerForWhatsApp,
  launchWhatsAppShare,
  markWhatsAppShared,
  sanitizeHttpsFlyerUrl,
  shareWhatsAppFlyer,
  WhatsAppFlyerAttachment,
  WhatsAppShareTargetType,
} from '../services/whatsappShareService';

export interface WhatsAppShareModalProps {
  open: boolean;
  onClose: () => void;
  targetType: WhatsAppShareTargetType;
  recordId: string;
  itemTitle: string;
  initialMessage: string;
  flyerUrl?: string | null;
  flyers?: WhatsAppFlyerAttachment[];
  sharedAt?: string | null;
  onMarkedShared?: (sharedAt: string) => void;
}

export function WhatsAppShareModal({
  open,
  onClose,
  targetType,
  recordId,
  itemTitle,
  initialMessage,
  flyerUrl,
  flyers,
  sharedAt,
  onMarkedShared,
}: WhatsAppShareModalProps) {
  const [message, setMessage] = useState(initialMessage);
  const [copied, setCopied] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [marking, setMarking] = useState(false);
  const [markedAt, setMarkedAt] = useState<string | null>(sharedAt ?? null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [sharingFlyer, setSharingFlyer] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initialMessageRef = useRef(initialMessage);
  initialMessageRef.current = initialMessage;

  // Only reset draft message & status when modal opens or switches to a different record
  useEffect(() => {
    if (!open) return;
    setMessage(initialMessageRef.current);
    setCopied(false);
    setHasInteracted(false);
    setStatusNote(null);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, recordId]);

  // Sync sharedAt badge independently without wiping user edits or statusNote
  useEffect(() => {
    if (open) {
      setMarkedAt(sharedAt ?? null);
    }
  }, [open, sharedAt]);

  if (!open) return null;

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const rawFlyers: WhatsAppFlyerAttachment[] =
    flyers && flyers.length > 0
      ? flyers
      : flyerUrl
        ? [{ label: `${itemTitle} Flyer`, url: flyerUrl }]
        : [];
  const attachedFlyers: WhatsAppFlyerAttachment[] = rawFlyers
    .map((f) => ({ label: f.label, url: sanitizeHttpsFlyerUrl(f.url) }))
    .filter((f): f is WhatsAppFlyerAttachment => Boolean(f.url));
  const hasFlyers = attachedFlyers.length > 0;
  const charCount = Array.from(message).length;
  const exceedsWaUrlLimit =
    buildWhatsAppDeepLinkUrl(message, DEFAULT_MAX_WA_URL_LENGTH).truncated;

  const handleOpenWhatsApp = () => {
    const res = launchWhatsAppShare(message);
    setHasInteracted(true);
    if (res.truncated) {
      setStatusNote(
        'Message exceeded the WhatsApp URL limit and was shortened cleanly while keeping the Parish App link. Use Copy for WhatsApp if you want the full text.'
      );
    } else {
      setStatusNote(
        'WhatsApp opened! Select your Parish Community / Group and tap Send, then click "Mark as Shared" below.'
      );
    }
  };

  const handleCopy = async () => {
    const ok = await copyWhatsAppMessage(message);
    if (ok) {
      setCopied(true);
      setHasInteracted(true);
      setStatusNote('Copied! Paste directly into your Parish WhatsApp Community or Group.');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setStatusNote('Clipboard access unavailable. Select and copy the text box above manually.');
    }
  };

  const handleShareFlyer = async () => {
    setSharingFlyer(true);
    setStatusNote(null);
    try {
      const outcome = await shareWhatsAppFlyer(itemTitle, message, attachedFlyers);
      if (outcome === 'shared_with_files') {
        setHasInteracted(true);
        setStatusNote(
          'Shared message + flyer attachment(s) via device share sheet! Click "Mark as Shared" below to log it.'
        );
      } else if (outcome === 'shared') {
        setHasInteracted(true);
        setStatusNote('Shared via device share sheet! Click "Mark as Shared" below to log it.');
      } else if (outcome === 'unsupported') {
        setStatusNote(
          'Direct flyer attach is only supported on mobile share sheets. Download the flyer below to attach in WhatsApp Web/Desktop.'
        );
      }
    } finally {
      setSharingFlyer(false);
    }
  };

  const handleDownloadFlyer = async (flyer: WhatsAppFlyerAttachment) => {
    const ok = await downloadFlyerForWhatsApp(flyer.url, flyer.label);
    setStatusNote(
      ok
        ? `Downloaded "${flyer.label}". Attach it directly in WhatsApp along with the copied message.`
        : `Could not download "${flyer.label}".`
    );
  };

  const handleMarkShared = async () => {
    setMarking(true);
    setStatusNote(null);
    try {
      const res = await markWhatsAppShared(targetType, recordId);
      setMarkedAt(res.sharedAt);
      onMarkedShared?.(res.sharedAt);
      setStatusNote(
        res.persisted
          ? 'Recorded as shared to WhatsApp Community in Parish Audit Log.'
          : 'Marked as shared on this device (apply SQL migration 010 to sync across all admins).'
      );
    } catch (err) {
      setStatusNote(
        err instanceof Error ? err.message : 'Could not update shared status.'
      );
    } finally {
      setMarking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whatsapp-share-modal-title"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <MessageCircle className="h-5 w-5" />
            </span>
            <div>
              <h3
                id="whatsapp-share-modal-title"
                className="text-base font-bold text-[#1E293B]"
              >
                Share to Parish WhatsApp
              </h3>
              <p className="text-xs text-[#526071]">
                Review or tweak the formatted message, then open WhatsApp and pick your Parish Community / Group.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp share dialog"
            className="rounded-lg p-1 text-[#526071] hover:bg-slate-100 hover:text-[#1E293B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Editable WhatsApp Message Preview */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label
              htmlFor="whatsapp-message-preview"
              className="font-semibold text-[#1E293B]"
            >
              WhatsApp Message Preview
            </label>
            <span
              className={`font-medium ${
                exceedsWaUrlLimit ? 'text-amber-700' : 'text-[#526071]'
              }`}
            >
              {charCount} chars{exceedsWaUrlLimit ? ' • Use Copy or Share Sheet for full text' : ''}
            </span>
          </div>
          <textarea
            id="whatsapp-message-preview"
            rows={11}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF8F5] p-3 font-sans text-xs leading-relaxed text-[#1E293B] focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        {/* Attached Flyers Strip (for mobile direct attach or desktop download + attach) */}
        {hasFlyers && (
          <div className="mt-3 rounded-xl border border-[#E7E2DA] bg-[#FAF8F5] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#1E3A5F]">
                <Paperclip className="h-3.5 w-3.5" />
                Flyer{attachedFlyers.length > 1 ? `s (${attachedFlyers.length})` : ''} to Attach
              </span>
              <span className="text-[11px] text-[#526071]">
                {canNativeShare
                  ? 'Tap Share Flyer + Text on mobile, or download for desktop'
                  : 'Download & attach in WhatsApp Web / Desktop'}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {attachedFlyers.map((flyer, idx) => (
                <button
                  key={`${flyer.url}-${idx}`}
                  type="button"
                  onClick={() => void handleDownloadFlyer(flyer)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E2DA] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1E3A5F] hover:bg-slate-50"
                >
                  <Download className="h-3 w-3 text-emerald-700" />
                  <span className="max-w-[200px] truncate">{flyer.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Primary & Secondary Share Actions */}
        <div className="mt-3.5 space-y-2">
          {exceedsWaUrlLimit ? (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1EBE5D]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />
                  Copied Full Message! Paste in WhatsApp
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Copy Full Message for WhatsApp
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1EBE5D]"
            >
              <MessageCircle className="h-4 w-4" />
              Open in WhatsApp
              <ExternalLink className="h-3.5 w-3.5 opacity-85" />
            </button>
          )}

          <div className="flex flex-wrap gap-2">
            {exceedsWaUrlLimit ? (
              <button
                type="button"
                onClick={handleOpenWhatsApp}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2DA] bg-white px-3 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-50"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Open Shortened in WhatsApp
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E7E2DA] bg-white px-3 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied for WhatsApp
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy for WhatsApp
                  </>
                )}
              </button>
            )}

            {canNativeShare && (hasFlyers || exceedsWaUrlLimit) && (
              <button
                type="button"
                onClick={handleShareFlyer}
                disabled={sharingFlyer}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {sharingFlyer
                  ? 'Preparing…'
                  : hasFlyers
                    ? `Share ${attachedFlyers.length > 1 ? `${attachedFlyers.length} Flyers` : 'Flyer'} + Text`
                    : 'Share Full via WhatsApp'}
              </button>
            )}
          </div>
        </div>

        {statusNote && (
          <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
            {statusNote}
          </p>
        )}

        {/* Footer: Mark as Shared + Close */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E7E2DA] pt-3.5">
          {markedAt ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Shared to WhatsApp
            </span>
          ) : (
            <button
              type="button"
              onClick={handleMarkShared}
              disabled={marking}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                hasInteracted
                  ? 'bg-[#1E3A5F] text-white hover:bg-[#152943]'
                  : 'border border-[#E7E2DA] bg-slate-50 text-[#1E293B] hover:bg-slate-100'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {marking ? 'Saving…' : 'Mark as Shared to WhatsApp'}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E7E2DA] bg-white px-4 py-2 text-xs font-semibold text-[#526071] hover:bg-slate-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
