// Builds everything that depends on the list of guides: "Related guides" on each guide, the guides page,
// "Latest guides" on the homepage, both sitemaps and llms.txt. Safe to run any number of times.
import { join } from 'node:path';
import {
  SITE_NAME, ORIGIN, MAIN_SITE, FORM_URL, OG_IMAGE, ROOT, PAGES_DIR,
  read, writeIfChanged, changedFiles, guideFiles, readIndex, parseGuide, plainTitle, topicWords, esc, jsonLd, longDate, whatsappUrl, ctaButtons, stampChrome,
} from './site-lib.mjs';

const RELATED = 4;
const MIN_INBOUND = 3;
const LATEST = 6;
const DEFAULT_MESSAGE = "Hello, I'm interested in a swimming pool.";

const keywords = new Map(readIndex().map(e => [e.slug, e.keyword]));
const guides = guideFiles().map(f => { const g = parseGuide(f); return { ...g, name: plainTitle(g.title), keyword: keywords.get(g.slug) ?? '' }; });
const newest = [...guides].sort((a, b) => Date.parse(b.published) - Date.parse(a.published) || a.slug.localeCompare(b.slug));

// ---- Related guides: closest topics first, then moved around until every guide is linked often enough ----
const tokens = guides.map(topicWords);
const seen = new Map();
for (const t of tokens) for (const w of t) seen.set(w, (seen.get(w) ?? 0) + 1);
const weight = w => Math.log(1 + guides.length / seen.get(w));
const total = tokens.map(t => t.reduce((s, w) => s + weight(w), 0) || 1);
const score = guides.map((_, i) => guides.map((_, j) => (i === j ? -1 : tokens[i].filter(w => tokens[j].includes(w)).reduce((s, w) => s + weight(w), 0) / Math.sqrt(total[i] * total[j]))));
const ranked = i => guides.map((_, j) => j).filter(j => j !== i).sort((a, b) => score[i][b] - score[i][a] || guides[a].slug.localeCompare(guides[b].slug));
const related = guides.map((_, i) => ranked(i).slice(0, RELATED));
const inbound = guides.map((_, j) => related.filter(r => r.includes(j)).length);
for (let round = 0; round < guides.length * MIN_INBOUND; round++) {
  const need = inbound.findIndex(n => n < MIN_INBOUND);
  if (need === -1) break;
  let best = null;
  guides.forEach((_, i) => {
    if (i === need || related[i].includes(need)) return;
    for (const out of related[i]) {
      if (inbound[out] <= MIN_INBOUND) continue;
      const loss = score[i][out] - score[i][need];
      if (!best || loss < best.loss) best = { i, out, loss };
    }
  });
  if (!best) { console.log(`WARNING ${guides[need].slug}: fewer than ${MIN_INBOUND} related links`); break; }
  related[best.i][related[best.i].indexOf(best.out)] = need;
  inbound[best.out]--; inbound[need]++;
}
guides.forEach((g, i) => {
  const list = related[i].sort((a, b) => score[i][b] - score[i][a] || guides[a].slug.localeCompare(guides[b].slug));
  const block = `<!-- related-guides:start -->
    <section class="related-guides">
      <h2>Related guides</h2>
      <ul>
${list.map(j => `        <li><a href="${guides[j].path}">${esc(guides[j].name)}</a></li>`).join('\n')}
      </ul>
    </section>
    <!-- related-guides:end -->`;
  const html = g.html.replace(/\s*<!-- related-guides:start -->[\s\S]*?<!-- related-guides:end -->/g, '')
    .replace(/\s*(<section class="pseo-cta")/, (_, cta) => `\n    ${block}\n    ${cta}`);
  writeIfChanged(join(PAGES_DIR, g.file), html);
});

// ---- Guides page ----
const title = 'Swimming Pool Guides for India | Allure';
const description = 'Swimming pool guides for India: compare concrete and modular FRP pools, understand costs, permits and upkeep, and plan a new pool or a renovation.';
const pageUrl = `${ORIGIN}/pseo-pages/`;
const itemList = { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Swimming pool guides', numberOfItems: guides.length, itemListElement: newest.map((g, i) => ({ '@type': 'ListItem', position: i + 1, url: g.url, name: g.name })) };
const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` }, { '@type': 'ListItem', position: 2, name: 'Guides', item: pageUrl }] };
writeIfChanged(join(PAGES_DIR, 'index.html'), stampChrome(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<!-- Built by scripts/build-site.mjs from the guides in this folder. Do not edit by hand. -->
<title>${title}</title>
<meta name="description" content="${description}" />
<link rel="canonical" href="${pageUrl}" />
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${description}" />
<meta property="og:url" content="${pageUrl}" />
<meta property="og:image" content="${OG_IMAGE}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta name="twitter:card" content="summary_large_image" />
${jsonLd(itemList)}
${jsonLd(crumbs)}
<link rel="icon" href="/favicon.ico" sizes="48x48" />
<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96.png" />
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&amp;family=Inter:wght@400;500;600;700&amp;display=swap" />
<link rel="stylesheet" href="/assets/pseo.css" />
</head>
<body>
<main id="main" class="guides-page">
  <nav class="guide-breadcrumb" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li aria-current="page">Guides</li></ol></nav>
  <h1>Swimming Pool Guides for India</h1>
  <p class="guides-intro">Plain guides to planning, building, buying, renovating and looking after a swimming pool in India. Allure builds concrete pools, supplies modular FRP pools and renovates existing pools for projects across India.</p>
  <div class="guides-search">
    <div>
      <label for="guide-search">Search the guides</label>
      <input type="search" id="guide-search" placeholder="Try: rooftop, cost, villa" autocomplete="off">
    </div>
    <p id="guide-count" aria-live="polite">${guides.length} guides</p>
  </div>
  <ul class="guides-list">
${newest.map(g => `    <li>
      <h2><a href="${g.path}">${esc(g.name)}</a></h2>
      <p>${esc(g.description)}</p>
      <time datetime="${g.modified.slice(0, 10)}">Updated: ${longDate(g.modified)}</time>
    </li>`).join('\n')}
  </ul>
  <section class="guides-cta" aria-labelledby="guides-cta-heading">
    <h2 id="guides-cta-heading">Planning a pool of your own?</h2>
    <p>Send us a few details about your project, or message us on WhatsApp.</p>
    ${ctaButtons(DEFAULT_MESSAGE)}
  </section>
</main>
</body>
</html>
`));

// ---- Homepage: Latest guides ----
const home = join(ROOT, 'index.html');
const latest = `<!-- latest-guides:start -->
          <ul class="latest-list">
${newest.slice(0, LATEST).map(g => `            <li><a href="${g.path}">${esc(g.name)}</a><p>${esc(g.description)}</p></li>`).join('\n')}
          </ul>
          <!-- latest-guides:end -->`;
const homeHtml = read(home);
if (!homeHtml.includes('<!-- latest-guides:start -->')) console.log('WARNING index.html has no latest-guides markers');
writeIfChanged(home, homeHtml.replace(/<!-- latest-guides:start -->[\s\S]*?<!-- latest-guides:end -->/, () => latest));

// ---- Sitemaps: lastmod is the date written in the page, never a git date ----
const newestDate = guides.map(g => g.modified.slice(0, 10)).sort().pop();
const sitemap = urls => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([loc, lastmod]) => `    <url>
        <loc>${esc(loc)}</loc>
        <lastmod>${lastmod}</lastmod>
    </url>`).join('\n')}
</urlset>
`;
writeIfChanged(join(ROOT, 'pseo-sitemap.xml'), sitemap([[pageUrl, newestDate], ...guides.map(g => [g.url, g.modified.slice(0, 10)])]));
writeIfChanged(join(ROOT, 'sitemap.xml'), sitemap([[`${ORIGIN}/`, newestDate]]));

// ---- llms.txt ----
writeIfChanged(join(ROOT, 'llms.txt'), `# ${SITE_NAME}

> Guides to planning, building, buying and renovating swimming pools in India, by Allure Modular Swimming Pools.

Allure builds concrete (RCC) pools, supplies modular FRP pools and renovates existing pools for projects across India. The modular pools are made as pre-engineered FRP composite modules by Vikas Composites and assembled on site.

- [Main company site](${MAIN_SITE})
- [Enquiry form](${ORIGIN}${FORM_URL})
- [WhatsApp us](${whatsappUrl(DEFAULT_MESSAGE)})
- [All guides](${pageUrl})

## Guides

${newest.map(g => `- [${g.name.replace(/[[\]]/g, '')}](${g.url}): ${g.description}`).join('\n')}
`);

console.log(`build-site: ${guides.length} guides, lowest inbound from Related guides ${Math.min(...inbound)}, ${changedFiles().length} file(s) changed`);
