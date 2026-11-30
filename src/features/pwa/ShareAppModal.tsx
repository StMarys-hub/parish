import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileDown,
  MessageCircle,
  MessageSquare,
  QrCode,
  Share2,
  X,
} from 'lucide-react';
import qrcode from '../../lib/qrCode';
import {
  buildParishInviteMessage,
  copyTextWithFallback,
  getAppInstallUrl,
  getSmsShareHref,
  InviteLangMode,
} from '../../lib/pwaInstall';

interface ShareAppModalProps {
  open: boolean;
  onClose: () => void;
}

interface QrMatrix {
  count: number;
  cells: { r: number; c: number }[];
  centerStart: number;
  centerEnd: number;
}

function buildQrMatrix(url: string): QrMatrix {
  const qr = qrcode(0, 'Q');
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  const centerSize = Math.floor(count * 0.24);
  const centerStart = Math.floor((count - centerSize) / 2);
  const centerEnd = centerStart + centerSize;
  const cells: { r: number; c: number }[] = [];

  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        if (r >= centerStart && r < centerEnd && c >= centerStart && c < centerEnd) {
          continue;
        }
        cells.push({ r, c });
      }
    }
  }
  return { count, cells, centerStart, centerEnd };
}

function drawQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  matrix: QrMatrix,
  x: number,
  y: number,
  size: number,
  emblemImg: HTMLImageElement | null
) {
  const margin = 3;
  const totalModules = matrix.count + margin * 2;
  const cell = size / totalModules;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, size, size);

  ctx.fillStyle = '#162E4D';
  for (const { r, c } of matrix.cells) {
    ctx.fillRect(x + (c + margin) * cell, y + (r + margin) * cell, cell + 0.35, cell + 0.35);
  }

  const centerDim = (matrix.centerEnd - matrix.centerStart) * cell;
  const cx = x + (matrix.centerStart + margin) * cell + centerDim / 2;
  const cy = y + (matrix.centerStart + margin) * cell + centerDim / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, centerDim * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = Math.max(2, cell * 0.35);
  ctx.strokeStyle = '#C9A24D';
  ctx.stroke();

  if (emblemImg) {
    ctx.beginPath();
    ctx.arc(cx, cy, centerDim * 0.44, 0, Math.PI * 2);
    ctx.clip();
    const imgSize = centerDim * 0.88;
    ctx.drawImage(emblemImg, cx - imgSize / 2, cy - imgSize / 2, imgSize, imgSize);
  } else {
    ctx.fillStyle = '#162E4D';
    ctx.font = `bold ${Math.round(centerDim * 0.42)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SM', cx, cy);
  }
  ctx.restore();
}

function loadEmblemImage(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/pwa-192x192.png';
  });
}

function buildSinglePageA4PdfFromJpegBytes(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number
): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const pushBytes = (arr: Uint8Array) => {
    chunks.push(arr);
    byteOffset += arr.length;
  };
  const pushStr = (str: string) => pushBytes(enc.encode(str));

  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets = [0];

  offsets.push(byteOffset);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteOffset);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteOffset);
  pushStr(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n'
  );

  offsets.push(byteOffset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = 'q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n';
  const contentBytes = enc.encode(contentStream);
  offsets.push(byteOffset);
  pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('endstream\nendobj\n');

  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Ephphatha-style Share App & Offline QR Code / Printable A4 Poster Modal for St. Mary's Parish.
 * Renders QR purely as React SVG (zero innerHTML) and is lazy-loaded so initial load stays fast.
 */
export function ShareAppModal({ open, onClose }: ShareAppModalProps) {
  const [langMode, setLangMode] = useState<InviteLangMode>('bilingual');
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const shareUrl = useMemo(() => getAppInstallUrl(), []);
  const inviteMessage = useMemo(
    () => buildParishInviteMessage(shareUrl, langMode),
    [shareUrl, langMode]
  );
  const qrMatrix = useMemo(() => buildQrMatrix(shareUrl), [shareUrl]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyMessage = async () => {
    const ok = await copyTextWithFallback(inviteMessage);
    if (ok) {
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 2200);
    }
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextWithFallback(shareUrl);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    }
  };

  const handleNativeShare = () => {
    if (canNativeShare) {
      navigator
        .share({
          title: "St. Mary's Syro-Malabar Parish App",
          text: inviteMessage,
        })
        .catch(() => {
          // User cancelled
        });
    }
  };

  const handleDownloadQrPng = async () => {
    setDownloadingPng(true);
    try {
      const width = 640;
      const height = 760;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#162E4D');
      grad.addColorStop(1, '#0D1C30');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = '#C9A24D';
      ctx.lineWidth = 3;
      ctx.strokeRect(18, 18, width - 36, height - 36);

      ctx.fillStyle = '#FAF8F5';
      ctx.font = 'bold 28px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText("St. Mary's Syro-Malabar Parish", width / 2, 70);

      ctx.fillStyle = '#EBCC80';
      ctx.font = '600 17px -apple-system, system-ui, sans-serif';
      ctx.fillText('Charlotte, NC • Weekly Bulletin & Qurbana Schedules', width / 2, 102);

      const emblem = await loadEmblemImage();
      const qrBox = 410;
      const qrX = (width - qrBox) / 2;
      const qrY = 132;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(qrX, qrY, qrBox, qrBox, 20);
      ctx.fill();
      drawQrOnCanvas(ctx, qrMatrix, qrX + 14, qrY + 14, qrBox - 28, emblem);

      ctx.fillStyle = '#EBCC80';
      ctx.font = 'bold 21px -apple-system, system-ui, sans-serif';
      ctx.fillText('Scan with Phone Camera to Install App', width / 2, 590);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '15px -apple-system, system-ui, sans-serif';
      ctx.fillText('Schedules • Bulletins • Special Notices • Offline Ready', width / 2, 624);

      ctx.fillStyle = '#FAF8F5';
      ctx.font = '600 16px monospace';
      ctx.fillText(shareUrl.replace(/\/$/, ''), width / 2, 666);

      const link = document.createElement('a');
      link.download = 'St-Marys-Parish-App-QR.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleDownloadA4Pdf = async () => {
    setDownloadingPdf(true);
    try {
      const W = 1654;
      const H = 2339;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#FDFBF6');
      bg.addColorStop(1, '#F5EFE1');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#1E3A5F';
      ctx.fillRect(0, 0, W, 28);
      ctx.fillRect(0, H - 28, W, 28);

      ctx.strokeStyle = '#1E3A5F';
      ctx.lineWidth = 6;
      ctx.strokeRect(68, 76, W - 136, H - 152);
      ctx.strokeStyle = '#C9A24D';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(88, 96, W - 176, H - 192);

      const cx = W / 2;
      const emblem = await loadEmblemImage();
      if (emblem) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, 225, 76, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(emblem, cx - 76, 149, 152, 152);
        ctx.restore();
        ctx.strokeStyle = '#C9A24D';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, 225, 76, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#1E3A5F';
      ctx.font = '800 30px -apple-system, system-ui, sans-serif';
      ctx.fillText('CHARLOTTE, NORTH CAROLINA', cx, 358);

      ctx.fillStyle = '#1E293B';
      ctx.font = 'bold 68px Georgia, serif';
      ctx.fillText("St. Mary's Syro-Malabar", cx, 444);
      ctx.fillText('Catholic Church', cx, 520);

      ctx.fillStyle = '#92400E';
      ctx.font = '700 34px -apple-system, system-ui, sans-serif';
      ctx.fillText('Official Parish Mobile App', cx, 584);

      // Large framed QR code
      const qrOuter = 680;
      const qrX = cx - qrOuter / 2;
      const qrY = 640;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(qrX, qrY, qrOuter, qrOuter, 32);
      ctx.fill();
      ctx.strokeStyle = '#C9A24D';
      ctx.lineWidth = 4;
      ctx.stroke();
      drawQrOnCanvas(ctx, qrMatrix, qrX + 28, qrY + 28, qrOuter - 56, emblem);

      // Scan callout pill
      const pillW = 980;
      ctx.fillStyle = '#1E3A5F';
      ctx.beginPath();
      ctx.roundRect(cx - pillW / 2, 1368, pillW, 76, 38);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 31px -apple-system, system-ui, sans-serif';
      ctx.fillText('SCAN WITH YOUR PHONE CAMERA TO OPEN & INSTALL', cx, 1417);

      ctx.fillStyle = '#1E293B';
      ctx.font = '700 38px Georgia, serif';
      ctx.fillText('Weekly Bulletins, Holy Qurbana Schedules & Parish Alerts', cx, 1525);

      ctx.fillStyle = '#475569';
      ctx.font = '400 30px Georgia, serif';
      const desc =
        'Stay connected with our parish family! Get weekly bulletins, Vicar’s special notices, daily & regular Holy Qurbana times, 1-tap Add to Calendar, GPS directions, and offline access on iPhone, Android, or Desktop.';
      let y = 1588;
      for (const line of wrapCanvasLines(ctx, desc, W - 280)) {
        ctx.fillText(line, cx, y);
        y += 46;
      }

      ctx.fillStyle = '#1E3A5F';
      ctx.font = '700 30px monospace';
      ctx.fillText(shareUrl.replace(/\/$/, ''), cx, H - 165);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 24px -apple-system, system-ui, sans-serif';
      ctx.fillText(
        "Free for All Parish Families  •  St. Mary's Syro-Malabar Catholic Church, Charlotte NC",
        cx,
        H - 115
      );

      const jpegBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92)
      );
      if (!jpegBlob) return;
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
      const pdfBytes = buildSinglePageA4PdfFromJpegBytes(jpegBytes, W, H);
      const pdfBlob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const pdfUrl = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = pdfUrl;
      a.download = 'St-Marys-Parish-App-A4-Poster.pdf';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 3000);
    } finally {
      setDownloadingPdf(false);
    }
  };

  // Pure React SVG QR geometry
  const margin = 3;
  const totalModules = qrMatrix.count + margin * 2;
  const centerDim = qrMatrix.centerEnd - qrMatrix.centerStart;
  const emblemCenter = qrMatrix.centerStart + margin + centerDim / 2;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-parish-app-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-parish-border bg-white shadow-2xl"
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-parish-border bg-white px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-parish-navy/10 text-parish-navy">
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 id="share-parish-app-title" className="text-sm font-bold text-parish-ink">
                Share St. Mary&apos;s Parish App
              </h3>
              <p className="text-[11px] text-parish-muted">
                Invite family &amp; ward members via WhatsApp, SMS, or QR code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share app dialog"
            className="rounded-lg p-1.5 text-parish-muted hover:bg-slate-100 hover:text-parish-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {/* Invite Message Language Switcher */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-parish-ink">Invitation Message</span>
              <div
                role="group"
                aria-label="Share message language"
                className="inline-flex rounded-lg border border-parish-border bg-parish-canvas p-0.5 text-[11px] font-semibold"
              >
                {(
                  [
                    ['bilingual', 'EN + ML'],
                    ['en', 'English'],
                    ['ml', 'മലയാളം'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={langMode === key}
                    onClick={() => setLangMode(key)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      langMode === key
                        ? 'bg-parish-navy text-white shadow-2xs'
                        : 'text-parish-muted hover:text-parish-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2 max-h-44 overflow-y-auto whitespace-pre-line rounded-xl border border-parish-border bg-parish-canvas/70 p-3 text-xs leading-relaxed text-parish-ink">
              {inviteMessage}
            </div>
          </div>

          {/* 1-Tap Share Action Grid */}
          <div className="grid grid-cols-2 gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(inviteMessage)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              WhatsApp
            </a>
            <a
              href={getSmsShareHref(inviteMessage)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-parish-navy px-3 py-2.5 text-xs font-semibold text-white shadow-2xs hover:bg-parish-navy-dark"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              SMS / Messages
            </a>
            <button
              type="button"
              onClick={handleCopyMessage}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-parish-border bg-white px-3 py-2 text-xs font-semibold text-parish-navy hover:bg-parish-canvas"
            >
              {copiedMsg ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Message Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Message
                </>
              )}
            </button>
            {canNativeShare ? (
              <button
                type="button"
                onClick={handleNativeShare}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-parish-border bg-white px-3 py-2 text-xs font-semibold text-parish-navy hover:bg-parish-canvas"
              >
                <Share2 className="h-3.5 w-3.5" />
                More Apps…
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCopyUrl}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-parish-border bg-white px-3 py-2 text-xs font-semibold text-parish-navy hover:bg-parish-canvas"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Link Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </>
                )}
              </button>
            )}
          </div>

          {/* Direct URL Row */}
          <div className="flex items-center gap-2 rounded-xl border border-parish-border bg-parish-canvas px-3 py-2">
            <input
              type="text"
              readOnly
              aria-label="Direct app install URL"
              value={shareUrl}
              className="min-w-0 flex-1 bg-transparent font-mono text-xs text-parish-ink focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-parish-border bg-white px-2.5 py-1 text-[11px] font-semibold text-parish-navy hover:bg-slate-50"
            >
              {copiedUrl ? 'Copied!' : 'Copy Link'}
            </button>
          </div>

          {/* Offline QR Code & Printable Church Posters */}
          <details className="group rounded-2xl border border-parish-gold/40 bg-parish-gold-soft/35 p-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-parish-navy">
              <span className="inline-flex items-center gap-2">
                <QrCode className="h-4 w-4 text-parish-gold-ink" aria-hidden="true" />
                QR Code &amp; Printable Church Poster (Offline)
              </span>
              <span className="text-[11px] font-semibold text-parish-muted group-open:hidden">
                Tap to show
              </span>
              <span className="hidden text-[11px] font-semibold text-parish-muted group-open:inline">
                Hide
              </span>
            </summary>

            <div className="mt-3 flex flex-col items-center gap-3">
              {/* Pure React SVG QR Code (Zero innerHTML) */}
              <div className="w-52 rounded-2xl border border-parish-gold/40 bg-white p-3 shadow-xs">
                <svg
                  viewBox={`0 0 ${totalModules} ${totalModules}`}
                  role="img"
                  aria-label="QR Code to install St. Mary's Parish App"
                  className="h-full w-full"
                  shapeRendering="crispEdges"
                >
                  <rect width={totalModules} height={totalModules} fill="#FFFFFF" />
                  {qrMatrix.cells.map(({ r, c }) => (
                    <rect
                      key={`${r}-${c}`}
                      x={c + margin}
                      y={r + margin}
                      width={1}
                      height={1}
                      fill="#162E4D"
                    />
                  ))}
                  <circle
                    cx={emblemCenter}
                    cy={emblemCenter}
                    r={centerDim * 0.48}
                    fill="#162E4D"
                    stroke="#C9A24D"
                    strokeWidth={0.45}
                  />
                  <text
                    x={emblemCenter}
                    y={emblemCenter + centerDim * 0.16}
                    textAnchor="middle"
                    fontSize={centerDim * 0.42}
                    fontWeight="700"
                    fontFamily="Georgia, serif"
                    fill="#EBCC80"
                  >
                    SM
                  </text>
                </svg>
              </div>

              <p className="text-center text-[11px] text-parish-muted">
                Scan with any iPhone or Android camera to open &amp; install the Parish App.
              </p>

              <div className="flex w-full flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={downloadingPng}
                  onClick={handleDownloadQrPng}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-parish-border bg-white px-3 py-2 text-xs font-semibold text-parish-navy hover:bg-parish-canvas disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingPng ? 'Saving PNG...' : 'Save QR PNG'}
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadA4Pdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-parish-navy px-3 py-2 text-xs font-semibold text-white hover:bg-parish-navy-dark disabled:opacity-50"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  {downloadingPdf ? 'Building A4 PDF...' : 'Download A4 Poster PDF'}
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
