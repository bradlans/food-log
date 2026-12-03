// Read a Paprika export (.paprikarecipes = zip of gzipped JSON files).

async function inflate(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function zipEntries(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    const lName = v.getUint16(local + 26, true), lExtra = v.getUint16(local + 28, true);
    const start = local + 30 + lName + lExtra;
    out.push({ name, method, data: buf.subarray(start, start + csize) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function gunzipJson(bytes) {
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? await inflate(bytes, 'gzip') : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}

/** Returns raw Paprika recipe objects. */
export async function readPaprikaFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) return [await gunzipJson(buf)];
  const list = [];
  for (const e of zipEntries(buf)) {
    if (e.name.endsWith('/')) continue;
    const bytes = e.method === 8 ? await inflate(e.data, 'deflate-raw') : e.data;
    try { list.push(await gunzipJson(bytes)); } catch (err) { console.warn('Skipped', e.name, err); }
  }
  return list;
}

export function parseMinutes(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  let m = 0, hit = false;
  const h = /(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/.exec(t);
  const mi = /(\d+)\s*(?:m|min|mins|minute|minutes)\b/.exec(t);
  if (h) { m += parseFloat(h[1]) * 60; hit = true; }
  if (mi) { m += parseInt(mi[1], 10); hit = true; }
  if (!hit && /^\d+$/.test(t.trim())) { m = parseInt(t, 10); hit = true; }
  return hit ? Math.round(m) : null;
}

const lines = (s) => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export function base64ToBlob(b64, type = 'image/jpeg') {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
}

/** Map a Paprika recipe to this app's recipe shape (without id/image). */
export function fromPaprika(p) {
  const servingsNum = parseFloat(String(p.servings || '').match(/\d+(?:\.\d+)?/)?.[0]);
  const notes = [p.notes, p.nutritional_info ? `Paprika nutrition: ${p.nutritional_info}` : ''].filter(Boolean).join('\n\n');
  return {
    title: p.name || 'Untitled recipe',
    description: p.description || '',
    servings: Number.isFinite(servingsNum) ? servingsNum : null,
    yield: p.servings || '',
    prepMin: parseMinutes(p.prep_time),
    cookMin: parseMinutes(p.cook_time),
    totalMin: parseMinutes(p.total_time) || (parseMinutes(p.prep_time) || 0) + (parseMinutes(p.cook_time) || 0) || null,
    ingredients: lines(p.ingredients),
    steps: lines(p.directions),
    tags: (p.categories || []).map((c) => String(c).toLowerCase()),
    favorite: (p.rating || 0) >= 5,
    rating: p.rating || 0,
    notes,
    sourceUrl: p.source_url || '',
    sourceName: p.source || '',
    imageUrl: p.image_url || '',
  };
}
