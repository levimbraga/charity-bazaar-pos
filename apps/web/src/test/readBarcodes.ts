// Proves that a printed barcode can be read: draws a page of a PDF as a picture,
// as a printer would, and reads it with a barcode library, as a scanner would.
import { createRequire } from 'node:module';
import * as mupdf from 'mupdf';

// Its CommonJS build hides the names from `import` when Node loads it (Playwright).
const { BarcodeFormat, BinaryBitmap, Code128Reader, GlobalHistogramBinarizer, RGBLuminanceSource } =
  createRequire(import.meta.url)('@zxing/library') as typeof import('@zxing/library');

export interface PageBox {
  /** Millimetres from the top left corner of the page. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GreyPicture {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  dpi: number;
}

export function pageSizesMm(pdf: Uint8Array): { width: number; height: number }[] {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  return Array.from({ length: doc.countPages() }, (_, index) => {
    const [x0, y0, x1, y1] = doc.loadPage(index).getBounds();
    return { width: ((x1 - x0) * 25.4) / 72, height: ((y1 - y0) * 25.4) / 72 };
  });
}

export function drawPage(pdf: Uint8Array, pageIndex: number, dpi: number): GreyPicture {
  const page = mupdf.Document.openDocument(pdf, 'application/pdf').loadPage(pageIndex);
  const pixmap = page.toPixmap(
    mupdf.Matrix.scale(dpi / 72, dpi / 72),
    mupdf.ColorSpace.DeviceGray,
    false,
    true,
  );
  const width = pixmap.getWidth();
  const height = pixmap.getHeight();
  const stride = pixmap.getStride();
  const raw = pixmap.getPixels();
  const pixels = new Uint8ClampedArray(width * height);
  for (let row = 0; row < height; row += 1) {
    pixels.set(raw.subarray(row * stride, row * stride + width), row * width);
  }
  return { width, height, pixels, dpi };
}

/** Reads the Code 128 inside the box (the whole page when there is none). Null when unreadable. */
export function readCode128(picture: GreyPicture, box?: PageBox): string | null {
  const perMm = picture.dpi / 25.4;
  const left = box ? Math.round(box.x * perMm) : 0;
  const top = box ? Math.round(box.y * perMm) : 0;
  const width = Math.min(picture.width - left, box ? Math.round(box.width * perMm) : Infinity);
  const height = Math.min(picture.height - top, box ? Math.round(box.height * perMm) : Infinity);
  const crop = new Uint8ClampedArray(width * height);
  for (let row = 0; row < height; row += 1) {
    const from = (top + row) * picture.width + left;
    crop.set(picture.pixels.subarray(from, from + width), row * width);
  }
  const bitmap = new BinaryBitmap(
    new GlobalHistogramBinarizer(new RGBLuminanceSource(crop, width, height)),
  );
  try {
    const result = new Code128Reader().decode(bitmap);
    return result.getBarcodeFormat() === BarcodeFormat.CODE_128 ? result.getText() : null;
  } catch {
    return null;
  }
}
