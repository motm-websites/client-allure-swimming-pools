// Builds pseo-sitemap.xml from whatever HTML pages exist in pseo-pages/.
// Usage: node scripts/generate-pseo-sitemap.mjs [siteRoot]   (siteRoot defaults to the repo root)
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://allureswimmingpools.in';
const root = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..');
const pagesDir = join(root, 'pseo-pages');

const escapeXml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];

function pageEntry(file, html) {
  const robots = html.match(/<meta\b[^>]*name\s*=\s*["']robots["'][^>]*>/i);
  if (robots && /noindex/i.test(attr(robots[0], 'content') || '')) return null;

  const canonicalTag = html.match(/<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/i);
  const loc = (canonicalTag && attr(canonicalTag[0], 'href')) || `${SITE_ORIGIN}/pseo-pages/${encodeURIComponent(file)}`;
  if (!loc.startsWith(SITE_ORIGIN + '/')) return null; // canonical points off-site: not ours to list

  // lastmod from the page's own JSON-LD: prefer dateModified, fall back to datePublished
  const date = html.match(/"dateModified"\s*:\s*"([^"]+)"/)?.[1] || html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
  // keep the calendar date as written (YYYY-MM-DD); no Date() round-trip, so no timezone shift
  const ymd = date?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const lastmod = ymd && !isNaN(Date.parse(ymd)) ? ymd : null;
  return { loc, lastmod };
}

const files = (await readdir(pagesDir)).filter(f => f.toLowerCase().endsWith('.html'));
const byLoc = new Map();
for (const file of files) {
  const entry = pageEntry(file, await readFile(join(pagesDir, file), 'utf8'));
  if (entry && !byLoc.has(entry.loc)) byLoc.set(entry.loc, entry);
}
const entries = [...byLoc.values()].sort((a, b) => a.loc.localeCompare(b.loc)); // stable order: no diff churn

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(e => `    <url>
        <loc>${escapeXml(e.loc)}</loc>${e.lastmod ? `
        <lastmod>${e.lastmod}</lastmod>` : ''}
    </url>`).join('\n')}
</urlset>
`;

await writeFile(join(root, 'pseo-sitemap.xml'), xml);
console.log(`pseo-sitemap.xml: ${entries.length} URL(s) from ${files.length} page(s) in pseo-pages/`);
