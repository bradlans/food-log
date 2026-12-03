// "Save to Food Log" bookmark: it runs on a recipe page you have open in
// Chrome, takes the page's recipe data (schema.org JSON-LD + Open Graph tags),
// gzips it and opens Food Log at #/clip/<data>. Nothing is fetched from the
// recipe site by anyone but your own browser.

/** The bookmark's code, pointing at this copy of the app. No '%' or '#'
 *  characters, so it survives being pasted into a bookmark's URL box. */
export function bookmarkletCode(appUrl) {
  const src = `(async()=>{try{
const d={v:1,u:location.href,t:document.title,
l:[...document.querySelectorAll('script[type*="ld+json"]')].map(s=>s.textContent).filter(x=>/recipe/i.test(x)),
m:[...document.querySelectorAll('meta[property^="og:"],meta[name="description"]')].map(e=>[e.getAttribute('property')||e.name,e.content])};
const b=new Uint8Array(await new Response(new Blob([JSON.stringify(d)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));
location.href=${JSON.stringify(appUrl)}+'\\u0023/clip/'+btoa(s).replace(/[+]/g,'-').replace(/[/]/g,'_').replace(/=+$/,'');
}catch(e){alert('Save to Food Log: '+e.message)}})();`;
  return 'javascript:' + src.replace(/\n/g, '');
}

export async function decodeClip(data) {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(text);
}

const attr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Rebuild a minimal HTML page so the shared recipe parser can read it. */
export function clipToHtml(d) {
  return [
    `<title>${attr(d.t)}</title>`,
    ...(d.m || []).map(([k, v]) => `<meta property="${attr(k)}" content="${attr(v)}">`),
    ...(d.l || []).map((x) => `<script type="application/ld+json">${String(x).replace(/<\/script/gi, '<\\/script')}</script>`),
  ].join('\n');
}

/** Same recipe page? Ignores www., query strings, and trailing slashes. */
export function sameUrl(a, b) {
  const k = (u) => { try { const x = new URL(u); return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase(); } catch { return String(u); } };
  return k(a) === k(b);
}
