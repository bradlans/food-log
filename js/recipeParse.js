// Copy of food-log-data/tools/recipe-parse.mjs (keep the two in sync).
// Pull a recipe out of a web page: schema.org Recipe JSON-LD first,
// then microdata-free fallbacks (Open Graph title/image/description).

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', eacute: 'é', egrave: 'è', ntilde: 'ñ', reg: '®', trade: '™', copy: '©' };

export function decode(s) {
  if (s == null) return '';
  return String(s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, ' ')
    .trim();
}

const isType = (o, t) => o && (Array.isArray(o['@type']) ? o['@type'].includes(t) : o['@type'] === t);

function findRecipe(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipe(n, depth + 1); if (r) return r; }
    return null;
  }
  if (isType(node, 'Recipe')) return node;
  for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
    if (node[k]) { const r = findRecipe(node[k], depth + 1); if (r) return r; }
  }
  return null;
}

export function isoMinutes(v) {
  if (!v) return null;
  const m = /P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?/i.exec(String(v));
  if (!m || (!m[1] && !m[2] && !m[3])) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
  }
  const mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return mins ? Math.round(mins) : null;
}

function firstImage(img) {
  if (!img) return '';
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) {
    // prefer the largest-looking one
    const size = (o) => Number(o?.width) || Number((typeof o === 'string' ? o : firstImage(o)).match(/(\d{3,4})[x,×](\d{3,4})/)?.[1]) || 0;
    const best = [...img].sort((a, b) => size(b) - size(a))[0];
    return firstImage(best) || '';
  }
  return img.url || img.contentUrl || img['@id'] || '';
}

function flattenSteps(ins, out = []) {
  if (!ins) return out;
  if (typeof ins === 'string') {
    for (const line of decode(ins).split(/\n+/)) if (line.trim()) out.push(line.trim());
    return out;
  }
  if (Array.isArray(ins)) { ins.forEach((i) => flattenSteps(i, out)); return out; }
  if (isType(ins, 'HowToSection')) {
    if (ins.name) out.push('# ' + decode(ins.name));
    flattenSteps(ins.itemListElement || ins.steps, out);
    return out;
  }
  if (ins.itemListElement) return flattenSteps(ins.itemListElement, out);
  const t = decode(ins.text || ins.name || '');
  if (t) out.push(t);
  return out;
}

function yieldOf(y) {
  const list = Array.isArray(y) ? y : [y];
  const text = list.map((x) => decode(x)).find((x) => /\d/.test(x)) || decode(list[0] || '');
  const n = parseFloat((text.match(/\d+(?:\.\d+)?/) || [])[0]);
  return { servings: Number.isFinite(n) ? n : null, yield: text };
}

function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  return tag ? decode((/content=["']([^"']*)["']/i.exec(tag) || [])[1] || '') : '';
}

const asList = (v) => (Array.isArray(v) ? v : v ? String(v).split(',') : []).map((x) => decode(x).toLowerCase()).filter((x) => x && x.length < 30);

/** Returns {recipe, partial} or null. recipe has app fields (no id). */
export function extractRecipe(html, url) {
  const blocks = [...html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  let r = null;
  for (const b of blocks) {
    try {
      const json = JSON.parse(b.trim().replace(/^<!\[CDATA\[|\]\]>$/g, ''));
      r = findRecipe(json);
      if (r) break;
    } catch { /* bad JSON-LD; skip */ }
  }
  const siteName = meta(html, 'og:site_name') || (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  if (!r) {
    const title = meta(html, 'og:title') || decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');
    if (!title) return null;
    return {
      partial: true,
      recipe: { title, description: meta(html, 'og:description') || meta(html, 'description'), imageUrl: meta(html, 'og:image'), sourceName: siteName, ingredients: [], steps: [] },
    };
  }
  const { servings, yield: yieldText } = yieldOf(r.recipeYield);
  const n = r.nutrition || {};
  const siteNutrition = Object.fromEntries(
    ['calories', 'fatContent', 'saturatedFatContent', 'fiberContent', 'proteinContent', 'carbohydrateContent', 'sodiumContent', 'servingSize']
      .filter((k) => n[k]).map((k) => [k, decode(n[k])]),
  );
  const prepMin = isoMinutes(r.prepTime), cookMin = isoMinutes(r.cookTime);
  return {
    partial: false,
    recipe: {
      title: decode(r.name) || meta(html, 'og:title'),
      description: decode(r.description),
      imageUrl: firstImage(r.image) || meta(html, 'og:image'),
      servings,
      yield: yieldText,
      prepMin,
      cookMin,
      totalMin: isoMinutes(r.totalTime) || (prepMin || cookMin ? (prepMin || 0) + (cookMin || 0) : null),
      ingredients: (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : r.ingredients || []).map(decode).filter(Boolean),
      steps: flattenSteps(r.recipeInstructions),
      tags: [...new Set([...asList(r.recipeCategory), ...asList(r.recipeCuisine)])].slice(0, 6),
      sourceName: siteName,
      author: decode([r.author].flat().map((a) => (typeof a === 'string' ? a : a?.name)).find(Boolean) || ''),
      ...(Object.keys(siteNutrition).length ? { siteNutrition } : {}),
    },
  };
}
