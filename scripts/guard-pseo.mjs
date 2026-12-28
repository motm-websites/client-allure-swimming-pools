// Runs first in the pipeline. Protects published guides from the page tool.
//  - The tool changed or deleted a guide that already existed: the guide and its index.json entry
//    are put back as they were before the tool touched them.
//  - A new guide stays live whatever is wrong with it. Repeats are marked with an HTML comment and a warning.
// It never redirects, hides, deletes or rewrites a guide.
//
// Usage: node scripts/guard-pseo.mjs [--base <commit>]     (BEFORE_SHA in the environment does the same)
// Everything after the base commit is checked. If earlier runs were skipped (for example while GitHub
// Actions was blocked), the check goes back to the last commit a pipeline run has covered.
import { join } from 'node:path';
import {
  TOOL_AUTHOR, ROOT, PAGES_DIR, INDEX_JSON,
  git, tryGit, read, has, writeIfChanged, changedFiles, guideFiles, readIndex, parseGuide, text, plainTitle, keywordKey, topicWords,
} from './site-lib.mjs';

const TOPIC_LIMIT = 0.6;
let warnings = 0;
const warn = msg => {
  warnings++;
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : `\n!!! WARNING: ${msg}`);
};
const isTool = c => [c.author, c.committer].some(n => n.toLowerCase() === TOOL_AUTHOR);
const isBot = c => c.author === 'github-actions[bot]';
const isAncestor = (a, b) => tryGit('merge-base', '--is-ancestor', a, b) !== null;

function findBase() {
  const flag = process.argv.indexOf('--base');
  if (flag !== -1) return git('rev-parse', process.argv[flag + 1]).trim();
  const trailer = tryGit('log', '-1', '--grep=^guarded-through: ', '--format=%B')?.match(/^guarded-through: ([0-9a-f]{7,40})/m)?.[1];
  const introduced = tryGit('log', '--diff-filter=A', '--format=%H', '--', 'scripts/guard-pseo.mjs')?.trim().split('\n').pop();
  const covered = [trailer, introduced].find(c => c && isAncestor(c, 'HEAD'));
  const before = process.env.BEFORE_SHA;
  const known = before && !/^0+$/.test(before) && isAncestor(before, 'HEAD') ? before : null;
  if (known && covered) return isAncestor(known, covered) ? known : covered;
  return known || covered || null;
}

const base = findBase();
if (!base) {
  console.log('guard-pseo: no base commit found, nothing to check');
  process.exit(0);
}

const commits = git('log', '--reverse', '--format=%H%x09%an%x09%cn', `${base}..HEAD`).trim().split('\n').filter(Boolean)
  .map(l => { const [sha, author, committer] = l.split('\t'); return { sha, author, committer }; });
const touched = new Map(); // path -> commits in range that touched it, oldest first
for (const c of commits) {
  for (const line of git('diff-tree', '-r', '--no-commit-id', '--no-renames', '--name-status', '-m', '--first-parent', c.sha, '--', 'pseo-pages').trim().split('\n').filter(Boolean)) {
    const [status, path] = line.split('\t');
    if (!touched.has(path)) touched.set(path, []);
    touched.get(path).push({ ...c, status });
  }
}
const at = (sha, path) => tryGit('show', `${sha}:${path}`);
// A file that already differs from HEAD was handled by an earlier run that has not been committed yet.
const handled = path => has(join(ROOT, path)) && read(join(ROOT, path)) !== at('HEAD', path);
const INDEX = 'pseo-pages/index.json';
const isGuide = p => /^pseo-pages\/[^/]+\.html$/.test(p) && p !== 'pseo-pages/index.html';

// ---- 1. Existing guides ----
const oldIndex = JSON.parse(at(base, INDEX) ?? '[]');
const restored = new Set();
for (const [path, log] of touched) {
  const first = log.find(isTool);
  if (!isGuide(path) || !first || at(base, path) === null || handled(path)) continue;
  const last = log[log.length - 1];
  if (!isTool(last) && !isBot(last)) { warn(`${path}: changed by ${TOOL_AUTHOR}, then edited by ${last.author}. Left as it is; please check it.`); continue; }
  const good = at(`${first.sha}^`, path) ?? at(base, path);
  if (has(join(ROOT, path)) && read(join(ROOT, path)) === good) continue;
  const wasDeleted = !has(join(ROOT, path));
  writeIfChanged(join(ROOT, path), good);
  restored.add(path.slice(11, -5));
  warn(`${path}: ${TOOL_AUTHOR} ${wasDeleted ? 'DELETED' : 'CHANGED'} a published guide (commit ${first.sha.slice(0, 7)}). The earlier version was restored.`);
}
const indexLog = touched.get(INDEX) ?? [];
const firstIndex = indexLog.find(isTool);
if (firstIndex && !handled(INDEX)) {
  const good = JSON.parse(at(`${firstIndex.sha}^`, INDEX) ?? JSON.stringify(oldIndex));
  let now = [];
  try { now = readIndex(); } catch { warn(`${INDEX} was not valid JSON; the earlier list was restored.`); }
  const bySlug = new Map(now.map(e => [e.slug, e]));
  for (const old of good) {
    if (!has(join(PAGES_DIR, `${old.slug}.html`))) continue;
    const cur = bySlug.get(old.slug);
    if (!cur) { now.push(old); warn(`${INDEX}: the entry for ${old.slug} was missing and has been restored.`); continue; }
    const differs = ['path', 'title', 'keyword'].filter(k => cur[k] !== old[k]);
    if (differs.length) warn(`${INDEX}: ${differs.join(', ')} changed for ${old.slug}; the earlier entry was restored.`);
    now[now.indexOf(cur)] = old;
  }
  writeIfChanged(INDEX_JSON, JSON.stringify(now, null, 2));
}

// ---- 2. New guides ----
const keywords = new Map(readIndex().map(e => [e.slug, e.keyword]));
const load = f => { const g = parseGuide(f); return { ...g, keyword: keywords.get(g.slug) ?? '' }; };
const isNew = f => (touched.has(`pseo-pages/${f}`) && at(base, `pseo-pages/${f}`) === null);
const known = guideFiles().filter(f => !isNew(f)).map(load);
const order = f => commits.findIndex(c => c.sha === touched.get(`pseo-pages/${f}`)[0].sha);
for (const file of guideFiles().filter(isNew).sort((a, b) => order(a) - order(b) || a.localeCompare(b))) {
  const g = load(file);
  const last = touched.get(`pseo-pages/${file}`).at(-1);
  const mark = (kind, slug) => {
    const comment = `<!-- ${kind}: ${slug} -->`;
    if (g.html.includes(comment) || !(isTool(last) || isBot(last))) return;
    const start = g.html.search(/<\/head>/i);
    g.html = g.html.slice(0, start) + g.html.slice(start).replace(/<main\b[^>]*>/i, m => `${m}\n${comment}`);
    writeIfChanged(join(PAGES_DIR, file), g.html);
  };

  const same = g.keyword && known.find(k => keywordKey(k.keyword) === keywordKey(g.keyword));
  if (same) {
    mark('DUPLICATE-KEYWORD', same.slug);
    warn(`${file}: same keyword as ${same.slug} ("${g.keyword}"). The guide stays live; give it a different topic.`);
  } else {
    const mine = topicWords(g);
    const close = known.map(k => { const w = topicWords(k); return { slug: k.slug, share: mine.length ? mine.filter(x => w.includes(x)).length / mine.length : 0 }; }).sort((a, b) => b.share - a.share)[0];
    if (close && close.share >= TOPIC_LIMIT) {
      mark('DUPLICATE-TOPIC', close.slug);
      warn(`${file}: ${Math.round(close.share * 100)}% of its topic words are already covered by ${close.slug}. The guide stays live; give it a different topic.`);
    }
  }

  const visible = text(g.main);
  if (g.title.length > 60) warn(`${file}: the title is ${g.title.length} characters long (limit 60).`);
  if (/\?\s*$|^(how|what|which|why|when|who|can|do|does|is|are|should)\b.*\?/i.test(plainTitle(g.title))) warn(`${file}: the title is a question; use a statement.`);
  if (/\[(STAT|enter|insert)/i.test(g.html)) warn(`${file}: unfinished [STAT] or [enter] text.`);
  if (/<td[^>]*>(?:\s|&nbsp;)*<\/td>/i.test(g.main)) warn(`${file}: empty table cells.`);
  if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(visible) || /(?:\+91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/.test(visible) || /href="(?:mailto|tel):/i.test(g.main)) warn(`${file}: an email address or phone number in the text.`);
  known.push(g);
}

console.log(`${warnings ? '\n' : ''}guard-pseo: checked ${commits.length} commit(s) since ${base.slice(0, 7)}, ${warnings} warning(s), ${restored.size} guide(s) restored, ${changedFiles().length} file(s) changed`);
