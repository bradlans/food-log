// Resize a photo to about 1600 px on the long side and re-encode as JPEG.

// Ask the browser to shrink while decoding. A 50-megapixel phone photo decoded
// at full size needs ~200 MB, which can crash Chrome on a phone.
async function decode(file, max) {
  if ('createImageBitmap' in window) {
    try {
      const probe = await jpegSize(file);
      const opts = { imageOrientation: 'from-image', resizeQuality: 'high' };
      // EXIF rotation may swap the sides, so only shrink when even the short side is big;
      // then the width ends up 1.5× max either way, and the canvas step finishes the job.
      if (probe && Math.min(probe.w, probe.h) > max * 1.5) opts.resizeWidth = Math.round(max * 1.5);
      return await createImageBitmap(file, opts);
    } catch { /* fall back */ }
  }
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = URL.createObjectURL(file);
  });
}

/** Pixel size from a JPEG's frame header (reads only the first 256 KB). */
async function jpegSize(file) {
  const b = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    }
    i += 2 + len;
  }
  return null;
}

export async function resizeImage(file, max = 1600, quality = 0.82) {
  const img = await decode(file, max);
  const w = img.width, h = img.height;
  const k = Math.min(1, max / Math.max(w, h));
  const cw = Math.round(w * k), ch = Math.round(h * k);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cw, ch);
  if (img.close) img.close();
  if (img.src?.startsWith('blob:')) URL.revokeObjectURL(img.src);
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality));
  canvas.width = canvas.height = 0; // free the pixels now, not at the next GC
  return blob;
}
