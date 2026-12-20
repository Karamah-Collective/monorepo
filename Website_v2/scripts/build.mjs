// Builds the Karamah Collective website into dist/: one shared head, nav, menu and footer around each page's
// <main> from src/pages/, plus public/ (assets, headers, robots) copied as they are.
// Run: npm run build (from website_v2/) or node website_v2/scripts/build.mjs
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'dist');
const SITE = 'https://karamahcollective.com';
const CONTACT_EMAIL = 'contact@karamahcollective.com'; // the address functions/api/contact.js delivers to

// slug, title, description, arrival mode, nav theme over the first screen
const PAGES = [
  ['index', 'Karamah Collective: dignity at every step',
    'We build practical tools for Muslim communities, from janazah guidance for families in Finland to Manarah, a map for finding mosques and halal food in Helsinki.', 'threshold', 'clear'],
  ['about', 'About Karamah Collective',
    'Karamah Collective is a global Muslim venture collective working with founders who are building for Muslim communities whose needs are often too specific, too local or too overlooked for conventional support.', 'threshold', 'dark'],
  ['initiatives', 'Initiatives | Karamah Collective',
    'Each Karamah initiative starts with a gap we can name and a community we can listen to.', 'threshold', 'dark'],
  ['janazah', 'Janazah Initiative | Karamah Collective',
    'Clear guidance when a Muslim family in Finland loses someone. A Finland-specific resource for Muslims navigating death, burial and janazah.', 'leave-enter', 'dark'],
  ['manarah', 'Manarah | Karamah Collective',
    'Your guide to mosques, halal food and Muslim-run services in Finland.', 'threshold', 'dark'],
  ['people', 'Our People | Karamah Collective',
    'Karamah brings together people with community knowledge and professional experience.', 'threshold', 'dark'],
  ['404', 'Page not found | Karamah Collective', 'This page could not be found.', 'threshold', 'dark'],
];
const START = [['/about', 'About'], ['/initiatives', 'Initiatives'], ['/janazah', 'Janazah Initiative']];
const END = [['/manarah', 'Manarah'], ['/people', 'Our People']];
const ALL = [['/', 'Home'], ...START, ...END];
const BUILD_HREF = '/?topic=founder#build';

// Our People: the team list from the old site's source (/api/team), snapshotted at build so the page is complete
// without JavaScript or a database; site.js refreshes it from /api/team on load.
const initials = (name) => { const w = name.split(/\s+/).filter(Boolean); return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
function teamCards(people) {
  return people.map((p) => `        <li class="member">
          <div class="member__portrait" aria-hidden="true">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" decoding="async">` : `<span class="member__initials">${esc(initials(p.fullName))}</span>`}</div>
          <h2 class="member__name">${esc(p.fullName)}</h2>${p.role ? `
          <p class="member__role">${esc(p.role)}</p>` : ''}${p.location ? `
          <p class="member__place">${esc(p.location)}</p>` : ''}
        </li>`).join('\n');
}

const href = (slug) => (slug === 'index' ? '/' : `/${slug}`);
const cur = (slug, h) => (href(slug) === h ? ' aria-current="page"' : '');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Cache-busting: every local stylesheet and script is referenced with a hash of its bytes.
const hashes = new Map();
async function v(file) {
  if (!hashes.has(file)) hashes.set(file, createHash('sha256').update(await readFile(path.join(root, 'public', file))).digest('hex').slice(0, 10));
  return `/${file}?v=${hashes.get(file)}`;
}

async function page([slug, title, desc, mode, theme], partials) {
  const li = (pairs, indent) => pairs.map(([h, t]) => `${indent}<li><a href="${h}"${cur(slug, h)}>${t}</a></li>`).join('\n');
  let main = await readFile(path.join(root, 'src/pages', `${slug}.html`), 'utf8');
  if (main.includes('<!-- @team -->')) {
    const people = [...partials.team.people].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    // JSON in a non-executing script block; "<" is escaped so no value can close the element.
    const json = JSON.stringify(people).replace(/</g, '\\u003c');
    main = main.replace('<!-- @team -->', teamCards(people))
      .replace('<!-- @team-data -->', `<script type="application/json" id="team-data">${json}</script>`);
  }
  // <!-- @contact-form topic="..." submit="..." --> inserts the shared form
  main = main.replace(/<!-- @contact-form topic="([a-z]+)" submit="([^"]+)" id="([a-z-]+)" -->/g, (_, topic, submit, id) =>
    partials.form.replaceAll('{{id}}', id).replace('{{submit}}', submit)
      .replace(`<option value="${topic}">`, `<option value="${topic}" selected>`));
  const url = `${SITE}${href(slug)}`;
  return `<!doctype html>
<html lang="en" data-arrival-mode="${mode}">
<head>
<meta charset="utf-8">
<script src="${await v('assets/motion/core/gate.js')}"></script>
<style>@view-transition{navigation:auto}@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}}</style>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${slug === '404' ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Karamah Collective">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#072D31">
<link rel="icon" href="/assets/brand/kaf-mark.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/PlusJakartaSans-Bold.ttf" as="font" type="font/ttf" crossorigin>
<link rel="stylesheet" href="${await v('assets/css/fonts.css')}">
<link rel="stylesheet" href="${await v('assets/motion/core/motion.css')}">
<link rel="stylesheet" href="${await v('assets/motion/elements/motion-reveal.css')}">
<link rel="stylesheet" href="${await v('assets/motion/elements/motion-pin.css')}">
<link rel="stylesheet" href="${await v('assets/css/site.css')}">
<script type="module" src="${await v('assets/js/site.js')}"></script>
</head>
<body${slug === 'janazah' ? ' class="calm"' : ''}>
<a class="skip" href="#main">Skip to content</a>

<header class="nav" data-theme="${theme}">
  <div class="wrap nav__inner">
    <a class="nav__brand" href="/" aria-label="Karamah Collective, home"><span class="logo logo-arabic" lang="ar"></span></a>
    <nav class="nav__primary" aria-label="Main">
      <ul class="nav__links nav__links--start">
${li(START, '        ')}
      </ul>
      <ul class="nav__links nav__links--end">
${li(END, '        ')}
        <li><a class="btn btn-ghost nav__cta" href="${slug === 'index' ? '#build' : BUILD_HREF}">Build with Karamah</a></li>
      </ul>
    </nav>
    <button class="nav__toggle" type="button" aria-expanded="false" aria-controls="menu">Menu <svg class="i" aria-hidden="true"><use href="/assets/icons.svg#menu"/></svg></button>
  </div>
</header>

<div class="menu on-dark" id="menu" hidden role="dialog" aria-modal="true" aria-label="Menu">
  <div class="menu__head">
    <a class="nav__brand" href="/" aria-label="Karamah Collective, home"><span class="logo logo-arabic" lang="ar"></span></a>
    <button class="menu__close" type="button" aria-label="Close menu"><svg class="i" aria-hidden="true"><use href="/assets/icons.svg#close"/></svg></button>
  </div>
  <ul>
${li(ALL, '    ')}
  </ul>
  <div class="menu__foot">
    <a class="btn btn-ghost" href="${slug === 'index' ? '#build' : BUILD_HREF}">Build with Karamah</a>
  </div>
</div>

<main id="main">
${main}</main>

<footer class="footer" data-nav="indigo">
  <div class="pat pat--arch footer__band" aria-hidden="true"></div>
  <div class="wrap">
    <div class="footer__grid">
      <div>
        <span class="logo logo-wordmark" role="img" aria-label="Karamah Collective"></span>
        <p class="tagline">Dignity at every step.</p>
      </div>
      <nav aria-label="Footer">
        <h2>Pages</h2>
        <ul>
${li(ALL, '          ')}
        </ul>
      </nav>
      <div>
        <h2>Contact</h2>
        <ul>
          <li><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></li>
          <li><a href="${slug === 'index' ? '#build' : BUILD_HREF}">Build with Karamah</a></li>
        </ul>
      </div>
    </div>
    <div class="legal">
      <span>© ${new Date().getFullYear()} Karamah Collective, registered as an association in Finland</span>
    </div>
  </div>
</footer>
</body>
</html>
`;
}

if (path.dirname(out) !== path.resolve(root).replace(/[\\/]$/, '')) throw new Error('Refusing to build outside website_v2/dist');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'public'), out, { recursive: true });
const partials = {
  form: await readFile(path.join(root, 'src/partials/contact-form.html'), 'utf8'),
  team: JSON.parse(await readFile(path.join(root, 'src/data/team.json'), 'utf8')),
};
for (const p of PAGES) await writeFile(path.join(out, `${p[0]}.html`), await page(p, partials));
await writeFile(path.join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.filter(([slug]) => slug !== '404').map(([slug]) => `  <url><loc>${SITE}${href(slug)}</loc></url>`).join('\n')}
</urlset>
`);
const files = (await readdir(out)).filter((f) => f.endsWith('.html'));
console.log(`website_v2 built: ${files.length} pages in dist/`);
