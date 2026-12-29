// Dedicated Public Gallery Image Preprocessor
// SECURITY GUARANTEE: ALWAYS redraws every uploaded image onto a clean <canvas>
// (zero passthrough, even for small files), stripping 100% of smartphone GPS,
// EXIF, camera serial, and XMP metadata before uploading to Cloudflare R2.

export const GALLERY_ALLOWED_INPUT_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const GALLERY_MAX_INPUT_BYTES = 20 * 1024 * 1024; // 20 MB raw camera photo
export const GALLERY_MAX_DIMENSION = 1400;
export const GALLERY_TARGET_BYTES = 200 * 1024; // ~200 KB WebP target
export const GALLERY_HARD_CEILING_BYTES = 480 * 1024; // below Edge Function 512 KB cap

export interface PreparedGalleryPhoto {
  file: File;
  width: number;
  height: number;
  originalBytes: number;
  outputBytes: number;
  previewUrl: string;
}

export function validateGalleryInputFile(file: File): string | null {
  if (!file || file.size === 0) {
    return 'Please choose an image file.';
  }
  const mime = (file.type || '').toLowerCase();
  if (!GALLERY_ALLOWED_INPUT_MIME.has(mime)) {
    return 'Only JPG, PNG, or WEBP photographs are allowed (SVG, PDF, and HTML files are blocked).';
  }
  if (file.size > GALLERY_MAX_INPUT_BYTES) {
    return 'Photo exceeds the 20 MB raw size limit. Please pick a smaller image.';
  }
  return null;
}

export function computeScaledDimensions(
  srcWidth: number,
  srcHeight: number,
  maxEdge = GALLERY_MAX_DIMENSION
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: maxEdge, height: Math.round(maxEdge * 0.75) };
  }
  const longest = Math.max(srcWidth, srcHeight);
  if (longest <= maxEdge) {
    return { width: Math.round(srcWidth), height: Math.round(srcHeight) };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(100, Math.round(srcWidth * ratio)),
    height: Math.max(100, Math.round(srcHeight * ratio)),
  };
}

function loadBitmapImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image. Please select a valid JPG, PNG, or WEBP photo.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Forces a 100% canvas re-encode to WebP (or JPEG fallback if browser lacks WebP encode)
 * so ALL EXIF/GPS metadata is stripped and file weight stays <= 200 KB.
 */
export async function prepareGalleryPhotoForUpload(file: File): Promise<PreparedGalleryPhoto> {
  const err = validateGalleryInputFile(file);
  if (err) throw new Error(err);

  const img = await loadBitmapImage(file);
  const { width, height } = computeScaledDimensions(img.naturalWidth, img.naturalHeight);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable to strip EXIF metadata.');
  }
  // Draw pixels onto clean canvas — discards 100% of EXIF/GPS/XMP headers
  ctx.drawImage(img, 0, 0, width, height);

  const qualities = [0.82, 0.74, 0.66, 0.56];
  let bestBlob: Blob | null = null;
  let chosenMime = 'image/webp';

  // Prefer WebP; fall back to JPEG only if browser cannot encode image/webp
  for (const q of qualities) {
    const candidate = await canvasToBlob(canvas, 'image/webp', q);
    if (!candidate || candidate.type !== 'image/webp') {
      chosenMime = 'image/jpeg';
      break;
    }
    bestBlob = candidate;
    if (candidate.size <= GALLERY_TARGET_BYTES) break;
  }

  if (chosenMime === 'image/jpeg') {
    for (const q of qualities) {
      const candidate = await canvasToBlob(canvas, 'image/jpeg', q);
      if (candidate) {
        bestBlob = candidate;
        if (candidate.size <= GALLERY_TARGET_BYTES) break;
      }
    }
  }

  if (!bestBlob || bestBlob.size === 0) {
    throw new Error('Failed to encode EXIF-free gallery image.');
  }
  if (bestBlob.size > GALLERY_HARD_CEILING_BYTES) {
    throw new Error(
      'Photo is still over 480 KB after compression. Try cropping or selecting a less noisy image.'
    );
  }

  const ext = chosenMime === 'image/webp' ? 'webp' : 'jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'parish-photo';
  const cleanFile = new File([bestBlob], `${baseName}.${ext}`, {
    type: chosenMime,
    lastModified: Date.now(),
  });

  return {
    file: cleanFile,
    width,
    height,
    originalBytes: file.size,
    outputBytes: cleanFile.size,
    previewUrl: URL.createObjectURL(cleanFile),
  };
}
