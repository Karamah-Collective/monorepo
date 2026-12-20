# Karamah Collective website, v2

The production rebuild of karamahcollective.com. The frontend is the **Arcade** design (`website-mockups/final-arcade/`). The copy follows `Karamah C. Website Updates.md` exactly. The backend is the existing Website project's Cloudflare Pages Functions, carried over unchanged. Nothing from the old `Website/` frontend (HTML, CSS, JS, Tailwind, images) is used.

## Run it

```sh
cd website_v2
npm run build        # writes dist/
npm run dev          # build + wrangler pages dev on http://127.0.0.1:8788 (pages and /api/*)
npm test             # backend contract tests (contact form, team)
```

For local development, copy `.dev.vars.example` to `.dev.vars`. To exercise the form without real keys, use Cloudflare's Turnstile test keys:
- site key: `1x00000000000000000000AA`
- secret: `1x0000000000000000000000000000000AA`

Without `BREVO_API_KEY`, a submission passes every check and then stops at the email step with "Something went wrong". That is expected.

## Layout

| Path | What it is |
|---|---|
| `src/pages/*.html` | Each page's `<main>`, in content-document order: `index`, `about`, `initiatives`, `janazah`, `manarah`, `people`, `404` |
| `src/partials/contact-form.html` | The one contact form. Pages place it with `<!-- @contact-form topic="…" submit="…" id="…" -->` |
| `scripts/build.mjs` | Wraps every page in the shared head, nav, menu and footer. Adds hashed asset URLs, canonical and Open Graph tags, and `sitemap.xml` |
| `scripts/patterns.cjs` | Regenerates the guideline pattern tiles in `public/assets/img/patterns/` |
| `public/` | Copied to `dist/` as is: assets (CSS, JS, motion pack, fonts, brand vectors, icons, Manarah artwork, pattern tiles), `_headers`, `_routes.json`, `robots.txt` |
| `functions/` | Pages Functions copied from `Website/functions/` |

Clean URLs: Cloudflare Pages serves `about.html` at `/about`, and the site links that way.

## Backend (from `Website/functions/`)

| Endpoint | Used by | Notes |
|---|---|---|
| `POST /api/contact` | The forms on Home (`#build`), Janazah (`#support`), Manarah (`#suggest`) and Our People (`#join`) | Unchanged. Checks the honeypot, timing and Turnstile, sends to contact@karamahcollective.com through Brevo with the chosen topic as the subject, and mirrors the message into the Admin inbox (D1). The form sends the topic's label, for example "Janazah Initiative", as the subject |
| `GET /api/config` | Forms | Unchanged. Serves the Turnstile site key. The Turnstile script loads only when a form comes into view or is focused |
| `GET /api/team` | Our People | Unchanged. This is the same source the old site's team section used. It lists people marked **active** in Admin, with only the profile fields they chose to publish. The page is built with a snapshot of this list (`src/data/team.json`, taken from https://karamahcollective.com/api/team), so all 16 people show even without JavaScript or the database. `site.js` then replaces it with the live list. As on the old site, clicking a name opens that person's profile: photo or initials, role, pronouns, bio, location, languages, expertise, affiliations, email, phone, website, education, experience and links, wherever published. To refresh the snapshot, save a new copy of that endpoint's JSON to `src/data/team.json` and rebuild |
| `/api/admin` | Admin app | Copied so Admin's team, subscriber and profile tools keep working against this project. Its only change is the import path of `content-schema.mjs`, which now points at `../../../Website/assets/js/` |

Not carried over: `api/content.js` and `_middleware.js`. They served and rewrote the old page from Admin's website-content editor. v2's copy comes from the content document, so that editor no longer changes the public site.

`wrangler.toml` binds the same D1 database (`karamah-admin-db`). The Pages project is named `karamah-website-v2`, so a deploy cannot overwrite the live site by accident. To go live, either point the domain at this project or rename it to `karamah-website`. Copy the secrets listed in `.dev.vars.example` into its Pages settings.

## Content decisions

- **Contact address:** contact@karamahcollective.com, because that is where `api/contact.js` delivers.
- **"Open Manarah":** links to https://maps.karamahcollective.com/, the Manarah origin already used across the repo.
- **"Suggest a place":** opens the site's own form with "Manarah" selected. Manarah has no deep link into its in-app suggestion screen.
- **Form placement:** the Janazah page's "Use the contact form" and Our People's "Reach out" place the form right there, with the right topic selected. About and Initiatives link to the Home form with `?topic=founder`.
- **Interface text:** form labels, the topic list, the sending and thank-you messages, the team loading and error messages, and the 404 text. These are interface text, not organisational claims.

## Still needed

- A **privacy notice**. The forms collect personal data, and the content document has no privacy text yet.
- **Production secrets** in the new Pages project.
- **Team photos and bios:** none of the 16 people has published a photo or bio yet, so the cards show initials. Each person can add these in Admin.
- A **Manarah deep link** for "Suggest a place", if the Maps app adds one.
- An **Open Graph share image**.

## Verified (Chromium, local `wrangler pages dev`)

- **Pages:**
  - All six pages and the 404 load at 1440 and 390 wide.
  - There are no console errors, failed requests or sideways scrolling.
  - Each page has exactly one `h1`.
  - The nav fits at 1210.
- **Contact form:**
  - It names the first missing field.
  - The Turnstile widget renders and solves with the test key.
  - The POST passes the backend's checks and fails only at Brevo, because there is no local key. The visitor's text stays in the form.
  - `?topic=` preselects the topic.
- **Team list:** renders from the local D1 and hides people marked inactive.
- **Tests:** `npm test` passes 6 of 6.
- **Linter:** Hallmark reports 0 FAIL on the stylesheet.
