import * as pdfjs from 'pdfjs-dist';

// ---------------------------------------------------------------------------
// Turning a PDF page into images the language model can look at. Shared by the
// drawing title-block reader and the report cover reader — both learned the
// same lesson the hard way, so it lives in one place now.
//
// THE LESSON: never ask pdf.js to repaint a scanned page. A 150dpi A1 scan took
// over 100 seconds to render to a canvas, while lifting the image the PDF
// already contains takes about 0.6s and comes at native resolution. Repainting
// survives only as the fallback for a page that is neither text nor one big
// image.
// ---------------------------------------------------------------------------

/**
 * Get the page as ONE bitmap that every candidate region and every re-sample
 * can then be cropped out of cheaply.
 *
 * A scanned page IS a single image, so the fast path lifts that image straight
 * out of the PDF instead of asking pdf.js to paint the page again. Measured on
 * a 150dpi A1 scan: pulling the embedded bitmap took 0.6s at its native
 * 4967x3509, while rendering the same page to a 4200px canvas had not finished
 * after 100 seconds. The first implementation did the latter — once per crop —
 * and was unusable.
 *
 * The slow path stays for a page that has neither text nor a single dominant
 * image (rare: a vector drawing with the title block converted to outlines).
 */
export async function pageRaster(page, { render = false } = {}) {
  // `render`: draw the page itself. Needed for a VECTOR sheet whose text layer
  // lacks a value: its title block is line-work, and the largest embedded
  // picture on such a page is a photo or logo, not the sheet.
  if (!render) try {
    const ops = await page.getOperatorList();
    let best = null;
    for (let i = 0; i < ops.fnArray.length; i += 1) {
      if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
      const name = ops.argsArray[i][0];
      // eslint-disable-next-line no-await-in-loop
      const img = await new Promise((res) => {
        try {
          page.objs.get(name, res);
        } catch {
          res(null);
        }
      });
      const source = img?.bitmap;
      if (!source) continue;
      // A scan is occasionally split into strips; the title block lives on the
      // biggest piece, and picking the largest is the safest single guess.
      if (!best || img.width * img.height > best.width * best.height) {
        best = { source, width: img.width, height: img.height };
      }
    }
    if (best) return { ...best, release: () => {} };
  } catch {
    // Fall through to rasterising.
  }

  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2600, base.width * 2) / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  // Keep transparent areas white rather than black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return {
    source: canvas,
    width: canvas.width,
    height: canvas.height,
    release: () => {
      canvas.width = canvas.height = 0;
    },
  };
}

/**
 * Where a region of the UPRIGHT sheet sits in a raster that still needs turning
 * `deg` clockwise to become upright. Lets us crop the small area and rotate
 * only that, instead of rotating a 17-megapixel page bitmap four times.
 */
export function sourceBox(box, deg) {
  const [u0, v0, u1, v1] = box;
  switch (((deg % 360) + 360) % 360) {
    case 90:
      return [v0, 1 - u1, v1, 1 - u0];
    case 180:
      return [1 - u1, 1 - v1, 1 - u0, 1 - v0];
    case 270:
      return [1 - v1, u0, 1 - v0, u1];
    default:
      return box;
  }
}

/**
 * Cut one region out of the page bitmap and hand it over upright.
 *
 * Sheets are scanned at any angle, and consecutive pages of one set can differ
 * (SCL, 2026-08-01). Measured: with the sheet turned 90 or 180 the model simply
 * refuses, and at 270 it invented "BD 34080822" — so orientation is not
 * cosmetic, it decides whether the answer is right, absent, or fiction.
 */
export function cropToBase64(raster, box, targetWidth, deg = 0) {
  const src = sourceBox(box, deg);
  const sx = Math.round(src[0] * raster.width);
  const sy = Math.round(src[1] * raster.height);
  const sw = Math.round((src[2] - src[0]) * raster.width);
  const sh = Math.round((src[3] - src[1]) * raster.height);

  const turned = deg === 90 || deg === 270;
  // After turning, the crop's width comes from sh.
  const outW = turned ? sh : sw;
  const outH = turned ? sw : sh;
  // Cap BOTH sides. A vision model bills by area, so a tall strip left
  // unconstrained on its long edge costs several times what the same title
  // block costs when it is the right way up — the difference between a few
  // seconds a page and a minute.
  const scale = Math.min(1, targetWidth / outW, (targetWidth * 1.4) / outH);

  const out = document.createElement('canvas');
  out.width = Math.round((turned ? sh : sw) * scale);
  out.height = Math.round((turned ? sw : sh) * scale);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(raster.source, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);

  // JPEG keeps the payload small; the title block is line art on white and
  // survives it, and a multi-megabyte base64 PNG per call is not worth it.
  const b64 = out.toDataURL('image/jpeg', 0.92).split(',')[1];
  out.width = out.height = 0;
  return b64;
}
