import { describe, expect, it } from 'vitest';
import {
  computeScaledDimensions,
  GALLERY_MAX_INPUT_BYTES,
  validateGalleryInputFile,
} from '../galleryImageProcessor';

describe('galleryImageProcessor', () => {
  it('blocks SVG, PDF, and HTML uploads to prevent XSS/polyglots', () => {
    const svg = new File(['<svg onload="alert(1)"/>'], 'icon.svg', { type: 'image/svg+xml' });
    const pdf = new File(['%PDF-1.7'], 'flyer.pdf', { type: 'application/pdf' });
    const html = new File(['<html></html>'], 'page.html', { type: 'text/html' });

    expect(validateGalleryInputFile(svg)).toContain('Only JPG, PNG, or WEBP');
    expect(validateGalleryInputFile(pdf)).toContain('Only JPG, PNG, or WEBP');
    expect(validateGalleryInputFile(html)).toContain('Only JPG, PNG, or WEBP');
  });

  it('accepts valid JPEG/PNG/WEBP raster images within size limit', () => {
    const jpg = new File([new Uint8Array(1024)], 'feast.jpg', { type: 'image/jpeg' });
    const webp = new File([new Uint8Array(2048)], 'altar.webp', { type: 'image/webp' });
    expect(validateGalleryInputFile(jpg)).toBeNull();
    expect(validateGalleryInputFile(webp)).toBeNull();
  });

  it('rejects oversized raw images over 20 MB', () => {
    const huge = new File([new Uint8Array(10)], 'huge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: GALLERY_MAX_INPUT_BYTES + 1 });
    expect(validateGalleryInputFile(huge)).toContain('20 MB');
  });

  it('scales large camera dimensions proportionally to max 1400px edge', () => {
    expect(computeScaledDimensions(4000, 3000, 1400)).toEqual({ width: 1400, height: 1050 });
    expect(computeScaledDimensions(1500, 3000, 1400)).toEqual({ width: 700, height: 1400 });
    expect(computeScaledDimensions(1000, 800, 1400)).toEqual({ width: 1000, height: 800 });
  });
});
