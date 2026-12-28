// Brings every guide in pseo-pages/ up to the site standard. Safe to run any number of times.
// It changes the frame of a page (head tags, schema, header, footer, breadcrumb, date line, buttons).
// It never rewrites body text and never changes dateModified: when you edit a guide's words by hand,
// update "dateModified" in that guide's Article JSON-LD yourself.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  SITE_NAME, ORIGIN, MAIN_SITE, ORG_ID, OG_IMAGE, ROOT, PAGES_DIR, INDEX_JSON,
  read, has, writeIfChanged, changedFiles, guideFiles, readIndex, tryGit, esc, jsonLd, longDate, ctaButtons, stampChrome, parseGuide, plainTitle,
} from './site-lib.mjs';

const warn = msg => console.log(`WARNING ${msg}`);

// Inline <style> blocks the page tool writes into every guide; assets/pseo.css holds the same rules.
// A block that is not in this list is new to us and stays inline.
const KNOWN_CSS = new Set([
  'b7db69b57021776558631cc05b58d0a9', '41fd5e48726777bc33c2dddcfe5d3805', '5ca770050b47953619c5e2c716b4215e',
  '0b2070eb8c7394432f8652c078736ca9', 'f8e4b738aa7a391929508844c244aafc',
]);
const CSS_LINK = '<link rel="stylesheet" href="/assets/pseo.css" />';
const ICONS = '<link rel="icon" href="/favicon.ico" sizes="48x48" />\n<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96.png" />\n<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />';

const indiaTime = iso => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t + 330 * 60000).toISOString().slice(0, 19) + '+05:30';
};
function firstCommitDate(file) {
  const log = tryGit('log', '--diff-filter=A', '--format=%aI', '--', `pseo-pages/${file}`);
  return log?.trim() ? indiaTime(log.trim().split('\n').pop()) : '';
}

function headBlock(g) {
  const org = { '@type': 'Organization', '@id': ORG_ID, name: SITE_NAME, url: `${ORIGIN}/`, logo: { '@type': 'ImageObject', url: `${ORIGIN}/assets/allure-logo.png`, width: 443, height: 308 } };
  const article = {
    '@context': 'https://schema.org', '@type': 'Article', headline: g.h1, description: g.description, image: OG_IMAGE,
    mainEntityOfPage: g.url, datePublished: g.published, dateModified: g.modified, author: org, publisher: org,
  };
  const crumbs = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: 'Guides', item: `${ORIGIN}/pseo-pages/` },
      { '@type': 'ListItem', position: 3, name: plainTitle(g.title), item: g.url },
    ],
  };
  const faq = g.faqs.length && {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: g.faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
  return [
    '<!-- guide-meta:start -->',
    `<meta property="og:title" content="${esc(g.title)}" />`,
    `<meta property="og:description" content="${esc(g.description)}" />`,
    `<meta property="og:url" content="${g.url}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:type" content="article" />',
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    jsonLd(article), ...(faq ? [jsonLd(faq)] : []), jsonLd(crumbs),
    '<!-- guide-meta:end -->',
  ].join('\n');
}

// Links the first plain mention of a modular or FRP pool to the manufacturer's site.
const MENTION = /\b(?:modular (?:FRP )?(?:swimming )?pools?|FRP (?:modular )?(?:swimming )?pools?|fib(?:er|re)glass (?:swimming )?pools?|prefabricated (?:swimming )?pools?)\b/i;
function linkFirstMention(main, file) {
  if (main.includes(`href="${MAIN_SITE}"`)) return main;
  const start = Math.max(0, main.indexOf('<div class="pseo-main">'));
  const skip = /^(a|h[1-6]|nav|aside|summary|script|style|button|th)$/;
  let depth = 0, done = false;
  const out = main.slice(start).split(/(<!--[\s\S]*?-->|<[^>]+>)/).map(part => {
    if (done) return part;
    const tag = part.match(/^<(\/?)([a-z0-9]+)/i);
    if (tag) { if (skip.test(tag[2].toLowerCase()) && !part.endsWith('/>')) depth += tag[1] ? -1 : 1; return part; }
    if (depth > 0 || part.startsWith('<!--') || !MENTION.test(part)) return part;
    done = true;
    return part.replace(MENTION, m => `<a href="${MAIN_SITE}">${m}</a>`);
  }).join('');
  if (!done) warn(`${file}: no plain mention of a modular or FRP pool to link`);
  return main.slice(0, start) + out;
}

function normalize(file, entry) {
  let html = read(join(PAGES_DIR, file));
  const first = !html.includes('<!-- guide-meta:start -->');
  const g = parseGuide(file, html);
  if (!g.main || !g.h1 || !g.title) { warn(`${file}: no <main>, <h1> or <title>; page left as it is`); return null; }
  if (first) {
    const old = g.published;
    g.published = firstCommitDate(file) || indiaTime(old) || indiaTime(entry?.publishedAt ?? '') || indiaTime(new Date().toISOString());
    g.modified = g.article.dateModified && Date.parse(g.article.dateModified) > Date.parse(g.published) ? g.article.dateModified : g.published;
  }

  // --- body ---
  let main = g.main;
  main = main.replace(/\s*<section class="pseo-related-pages"[\s\S]*?<\/section>/gi, '');
  main = main.replace(/\s*<nav class="guide-breadcrumb"[\s\S]*?<\/nav>/gi, '').replace(/\s*<p class="guide-updated">[\s\S]*?<\/p>/gi, '');
  main = main.replace(/(<div class="pseo-hero">)/, `<nav class="guide-breadcrumb" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/pseo-pages/">Guides</a></li><li aria-current="page">${esc(plainTitle(g.title))}</li></ol></nav>\n  $1`);
  main = main.replace(/(<h1[\s\S]*?<\/h1>)/i, `$1\n    <p class="guide-updated">Updated: <time datetime="${g.modified.slice(0, 10)}">${longDate(g.modified)}</time></p>`);
  const buttons = ctaButtons(`Hello, I'm enquiring about: ${g.h1}`);
  const ctas = [...main.matchAll(/<section class="pseo-cta"[\s\S]*?<\/section>/gi)];
  if (ctas.length !== 1) warn(`${file}: ${ctas.length} closing call-to-action blocks, expected 1`);
  if (ctas.length) {
    main = main.replace(/<section class="pseo-cta"[\s\S]*?<\/section>/gi, cta => cta
      .replace(/\s*<div class="cta-buttons">[\s\S]*?<\/div>/gi, '')
      .replace(/\s*<a\b[^>]*class="pseo-cta-button"[\s\S]*?<\/a>/gi, '')
      .replace(/\s*<\/section>$/i, `\n      ${buttons}\n    </section>`));
  } else {
    main = main.replace(/((?:\s*<\/div>)*\s*<\/main>)$/i, `\n    <section class="pseo-cta">\n      <h2>Talk to Allure about your pool</h2>\n      <p>Send your project details and we will discuss the next step with you.</p>\n      ${buttons}\n    </section>$1`);
  }
  if (/modular|\bfrp\b|fib(?:er|re)glass|prefab/i.test(`${g.title} ${g.h1} ${entry?.keyword ?? ''}`)) main = linkFirstMention(main, file);
  html = html.replace(g.main, () => main);
  html = stampChrome(html);
  // Last resort for a frame we do not know: no email or phone link outside the body text.
  const at = html.indexOf('<main', html.indexOf('</head>')), end = html.indexOf('</main>');
  const strip = s => s.replace(/<a\b[^>]*href="(?:mailto|tel):[^"]*"[^>]*>[\s\S]*?<\/a>/gi, '<a href="/#enquiry-form">Send an enquiry</a>');
  html = strip(html.slice(0, at)) + html.slice(at, end) + strip(html.slice(end));

  // --- head ---
  g.faqs = parseGuide(file, html).faqs;
  html = html.replace(/<head>[\s\S]*?<\/head>/i, head => {
    head = head.replace(/\s*<!-- guide-meta:start -->[\s\S]*?<!-- guide-meta:end -->/g, '')
      .replace(/\s*<meta\s+(?:property="(?:og|article):|name="twitter:)[^>]*>/gi, '')
      .replace(/\s*<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi, (m, json) => (/"@type"\s*:\s*"(?:Article|FAQPage|BreadcrumbList)"/.test(json) ? '' : m))
      .replace(/\s*<link rel="(?:icon|apple-touch-icon|shortcut icon)"[^>]*>/gi, '');
    let linked = head.includes(CSS_LINK);
    head = head.replace(/\n?<style>([\s\S]*?)<\/style>/gi, (m, css) => {
      if (!KNOWN_CSS.has(createHash('md5').update(css).digest('hex'))) return m;
      if (linked) return '';
      linked = true;
      return `\n${CSS_LINK}`;
    });
    const canonical = `<link rel="canonical" href="${g.url}" />`;
    head = /<link\s+rel="canonical"[^>]*>/i.test(head) ? head.replace(/<link\s+rel="canonical"[^>]*>/i, canonical) : head.replace(/<\/title>/i, `</title>\n${canonical}`);
    return head.replace(canonical, () => `${canonical}\n${headBlock(g)}\n${ICONS}`);
  });
  writeIfChanged(join(PAGES_DIR, file), html);
  return g;
}

const index = readIndex();
const bySlug = new Map(index.map(e => [e.slug, e]));
for (const file of guideFiles()) {
  const slug = file.replace(/\.html$/, '');
  let entry = bySlug.get(slug);
  const g = normalize(file, entry);
  if (!g) continue;
  if (!entry) { entry = { slug, keyword: plainTitle(g.title).toLowerCase() }; index.push(entry); bySlug.set(slug, entry); warn(`${file}: was missing from index.json; added`); }
  const { keyword } = entry;
  for (const k of Object.keys(entry)) delete entry[k];
  Object.assign(entry, { slug, path: g.path, title: g.title, keyword, publishedAt: g.published, description: g.description, dateModified: g.modified });
}
for (const e of index) if (!has(join(PAGES_DIR, `${e.slug}.html`))) warn(`index.json lists ${e.slug}, but the page does not exist`);
writeIfChanged(INDEX_JSON, JSON.stringify(index, null, 2));

for (const file of ['index.html', '404.html']) writeIfChanged(join(ROOT, file), stampChrome(read(join(ROOT, file))));

console.log(`normalize-pseo: ${changedFiles().length} file(s) changed`);
