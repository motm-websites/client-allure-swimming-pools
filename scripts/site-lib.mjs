// Shared settings and helpers for guard-pseo.mjs, normalize-pseo.mjs and build-site.mjs.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const SITE_NAME = 'Allure Modular Pool Guides';
export const ORIGIN = 'https://allureswimmingpools.in';
export const MAIN_SITE = 'https://allureswimmingpools.com/';
export const ORG_ID = `${ORIGIN}/#organization`;
export const FORM_URL = '/#enquiry-form';
export const OG_IMAGE = `${ORIGIN}/assets/og-image.jpg`;
export const WHATSAPP = 'https://wa.me/919156258527?text=';
export const TOOL_AUTHOR = 'fropel';

export const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
export const PAGES_DIR = join(ROOT, 'pseo-pages');
export const INDEX_JSON = join(PAGES_DIR, 'index.json');

export const read = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
export const has = file => existsSync(file);
const changed = [];
export function writeIfChanged(file, content) {
  if (existsSync(file) && read(file) === content) return false;
  writeFileSync(file, content);
  changed.push(file);
  return true;
}
export const changedFiles = () => changed.map(f => f.slice(ROOT.length + 1).replace(/\\/g, '/'));

// index.html in pseo-pages/ is the list of guides, not a guide.
export const guideFiles = () => readdirSync(PAGES_DIR).filter(f => f.endsWith('.html') && f !== 'index.html').sort();
export const readIndex = () => (existsSync(INDEX_JSON) ? JSON.parse(read(INDEX_JSON)) : []);

export function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r\n/g, '\n');
}
export function tryGit(...args) {
  try { return git(...args); } catch { return null; }
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rarr: '→', copy: '©', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', times: '×', deg: '°', hellip: '…', rsaquo: '›', middot: '·' };
export const decode = s => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n] ?? m);
export const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const text = html => decode(html
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<(style|script|svg)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|li|h\d|td|th|tr|div|summary)>|<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

export const whatsappUrl = message => WHATSAPP + encodeURIComponent(message).replace(/'/g, '%27');
export const jsonLd = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
export const longDate = iso => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`;
};

export function ctaButtons(message) {
  return `<div class="cta-buttons">
        <a class="pseo-cta-button" href="${FORM_URL}">Request a Free Consultation</a>
        <a class="pseo-cta-button pseo-cta-button--wa" href="${whatsappUrl(message)}" target="_blank" rel="noopener noreferrer">WhatsApp us</a>
      </div>`;
}

// The deploy service stamps partials between the same markers, so this gives the page it would give.
const partial = name => read(join(ROOT, 'partials', `${name}.html`)).trim();
export function stampChrome(html) {
  for (const type of ['header', 'footer']) {
    const block = `<!-- lpb-${type}:start — edit partials/${type}.html, not this block -->\n${partial(type)}\n<!-- lpb-${type}:end -->`;
    const marked = new RegExp(`<!--\\s*lpb-${type}:start\\b[^>]*-->[\\s\\S]*?<!--\\s*lpb-${type}:end\\b[^>]*-->`, 'i');
    if (marked.test(html)) html = html.replace(marked, () => block);
    else if (type === 'header') html = html.replace(/(<body[^>]*>)\s*(?:<(nav|header)\b[\s\S]*?<\/\2>)?/i, (_, body) => `${body}\n${block}\n`);
    else html = html.replace(/(?:<footer\b(?:(?!<footer\b)[\s\S])*?<\/footer>)?\s*<\/body>/i, () => `\n${block}\n</body>`);
  }
  return html;
}

// Everything the other scripts need to know about one guide, read from the page itself.
export function parseGuide(file, html = read(join(PAGES_DIR, file))) {
  const head = html.slice(0, html.search(/<\/head>/i));
  const pick = re => decode(head.match(re)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const main = html.slice(Math.max(0, html.search(/<\/head>/i))).match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? '';
  const blocks = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map(m => { try { return JSON.parse(m[1]); } catch { return {}; } });
  const article = blocks.find(b => b['@type'] === 'Article') ?? {};
  const slug = file.replace(/\.html$/, '');
  return {
    file, slug, html, main, article,
    title: pick(/<title>([\s\S]*?)<\/title>/i),
    description: pick(/<meta\s+name="description"\s+content="([^"]*)"/i),
    canonical: pick(/<link\s+rel="canonical"\s+href="([^"]*)"/i),
    h1: text(main.match(/<h1[\s\S]*?<\/h1>/i)?.[0] ?? ''),
    published: article.datePublished ?? '',
    modified: article.dateModified ?? article.datePublished ?? '',
    faqs: [...main.matchAll(/<details class="faq-item"[^>]*>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="faq-answer">([\s\S]*?)<\/div>/gi)].map(m => ({ q: text(m[1]), a: text(m[2]) })),
    path: `/pseo-pages/${slug}.html`,
    url: `${ORIGIN}/pseo-pages/${slug}.html`,
  };
}
export const plainTitle = t => t.replace(/\s*\|\s*Allure.*$/i, '');

const STOP = new Set('a an and are as at be before best between by can choose choosing consider cover do does for from get guide how in india indian into is it know make many much need of on or our plan right should swimming pool the their to use vs what when which who why will with work you your'.split(' '));
const SAME = { contractor: 'company', manufacturer: 'company', supplier: 'company', builder: 'company', fiberglass: 'frp', fibreglass: 'frp', price: 'cost', pricing: 'cost' };
export function words(s, { keepCommon = false } = {}) {
  const out = s.toLowerCase().replace(/&/g, ' ').match(/[a-z0-9]+/g) ?? [];
  return [...new Set(out
    .map(w => (w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : /(ss|us|is)$/.test(w) || w.length < 4 ? w : w.replace(/s$/, '')))
    .map(w => SAME[w] ?? w)
    .filter(w => (keepCommon ? !['a', 'an', 'the', 'in', 'of', 'for', 'to', 'is', 'and'].includes(w) : !STOP.has(w))))];
}
export const keywordKey = k => words(k, { keepCommon: true }).sort().join(' ');
export const topicWords = g => words(`${plainTitle(g.title)} ${g.keyword ?? ''}`);
