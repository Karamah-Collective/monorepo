// Karamah Collective website. One module for every page; each feature checks that its markup exists.
import '../motion/elements/motion-reveal.js';
import '../motion/elements/motion-pin.js';

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const scrollTimelines = CSS.supports('animation-timeline: view()');

/* ---------- nav: its ground follows whatever section sits under it ---------- */
const nav = document.querySelector('.nav');
let navQueued = false;
function updateNav() {
  navQueued = false;
  if (!nav) return;
  const y = nav.offsetHeight / 2;
  const stack = document.elementsFromPoint(Math.min(24, innerWidth - 1), y);
  for (const el of stack) {
    if (nav.contains(el)) continue;
    const host = el.closest('[data-nav]');
    if (host) { if (nav.dataset.theme !== host.dataset.nav) nav.dataset.theme = host.dataset.nav; return; }
  }
}
function queueNav() { if (!navQueued) { navQueued = true; requestAnimationFrame(updateNav); } }
addEventListener('scroll', queueNav, { passive: true });
addEventListener('resize', queueNav);
queueNav();

/* ---------- home: the threshold ---------- */
const threshold = document.querySelector('.threshold');
if (threshold) {
  const stage = threshold.querySelector('[data-pin-stage]');
  const door = threshold.querySelector('.door');
  const copy = threshold.querySelector('.door-copy');
  const field = threshold.querySelector('.field');

  // How far the door must grow (about its bottom centre) before its arch covers the whole stage.
  const measure = () => {
    const W = stage.clientWidth, H = stage.clientHeight;
    const w = door.offsetWidth, h = door.offsetHeight;
    let s = 1;
    for (; s < 40; s += 0.05) {
      const r = (s * w) / 2;
      const cy = s * (h - w / 2);                       // arch centre, measured up from the stage floor
      const corner = (W / 2) ** 2 + Math.max(0, H - cy) ** 2;
      if (r >= W / 2 && corner <= r * r) break;
    }
    stage.style.setProperty('--door-max', (s * 1.04).toFixed(2));
  };
  measure();
  new ResizeObserver(measure).observe(stage);

  // Hover: light the kaf symbol under the pointer. The field tile (kaf-field.svg, 244.6 x 176.6) repeats from the
  // top centre of the field's layer; kaf-symbol.svg is one symbol of it, 263.8 wide with a 2-unit margin.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let last = null, frame = 0;
    const light = () => {
      frame = 0;
      if (!last || last.target.closest('.door-wrap')) { field.classList.remove('is-lit'); return; }
      const layer = getComputedStyle(field, '::before');
      const tw = parseFloat(layer.maskSize || layer.webkitMaskSize), w = parseFloat(layer.width);
      if (!tw || !w) return;
      const th = tw * 176.6 / 244.6, unit = tw / 244.6;
      const [dx = 0, dy = 0] = layer.translate === 'none' ? [] : layer.translate.split(' ').map(parseFloat);
      const box = field.getBoundingClientRect(), k = box.width / field.offsetWidth || 1;
      const x = (last.clientX - box.left) / k - parseFloat(layer.left) - dx;
      const y = (last.clientY - box.top) / k - parseFloat(layer.top) - dy;
      const x0 = (w - tw) / 2;
      field.style.setProperty('--sym-w', `${263.8 * unit}px`);
      field.style.setProperty('--sym-x', `${x0 + Math.floor((x - x0) / tw) * tw - 2 * unit}px`);
      field.style.setProperty('--sym-y', `${Math.floor(y / th) * th - 2 * unit}px`);
      field.classList.add('is-lit');
    };
    const queue = (e) => { last = e; frame ||= requestAnimationFrame(light); };
    stage.addEventListener('pointermove', queue);
    stage.addEventListener('pointerleave', () => queue(null));
  }

  const ease = (t) => t * t * (3 - 2 * t);
  const clamp01 = (t) => Math.min(1, Math.max(0, t));
  customElements.whenDefined('motion-pin').then(() => {
    threshold.onProgress?.((p) => {
      // The nav reads what is under it: clear over the field, a solid teal bar while the arch passes beneath it,
      // clear on ivory once the doorway covers both of its ends.
      const s = parseFloat(getComputedStyle(door).scale) || 1;
      const W = stage.clientWidth, H = stage.clientHeight, w = door.offsetWidth, h = door.offsetHeight;
      const navY = H - (nav ? nav.offsetHeight / 2 : 36);       // nav centre, measured up from the stage floor
      const r = (s * w) / 2, cy = s * (h - w / 2);
      const top = cy + r;
      const covered = r >= W / 2 && (navY <= cy || (W / 2) ** 2 + (navY - cy) ** 2 <= r * r);
      const theme = covered ? 'clear-light' : top < navY - 40 ? 'clear' : 'dark';
      if (stage.dataset.nav !== theme) { stage.dataset.nav = theme; queueNav(); }
      if (scrollTimelines || reduced.matches) return;
      // Fallback where CSS scroll timelines are missing: the same curves, written on the pin's ticker.
      const max = parseFloat(getComputedStyle(stage).getPropertyValue('--door-max')) || 6;
      const d = clamp01((p - 0.1) / 0.87);
      door.style.scale = String(1 + (max - 1) * (d * d * d * 0.6 + ease(d) * 0.4));
      const c = clamp01(p / 0.26);
      copy.style.opacity = String(1 - c);
      copy.style.translate = `0 ${-3 * c}rem`;
      copy.style.visibility = c >= 1 ? 'hidden' : '';
      const f = clamp01(p / 0.9);
      field.style.scale = String(1 + 0.18 * f);
      field.style.opacity = String(1 - 0.65 * f);
    });
  });
}

/* ---------- about: the colonnade lights one bay at a time ---------- */
const colonnade = document.querySelector('.colonnade');
if (colonnade) {
  const bays = [...colonnade.querySelectorAll('li')];
  const wide = matchMedia('(min-width: 64.01rem)');
  customElements.whenDefined('motion-pin').then(() => {
    colonnade.onProgress?.((p) => {
      if (!wide.matches || reduced.matches) { bays.forEach((b) => b.classList.remove('is-lit', 'is-past')); return; }
      const active = Math.min(bays.length - 1, Math.floor(p * (bays.length + 0.35)));
      bays.forEach((b, i) => {
        b.classList.toggle('is-lit', i === active);
        b.classList.toggle('is-past', i < active);
      });
    });
  });
}

/* ---------- mobile menu ---------- */
const toggle = document.querySelector('.nav__toggle');
const menu = document.getElementById('menu');
if (toggle && menu) {
  const close = menu.querySelector('.menu__close');
  const focusables = () => [...menu.querySelectorAll('a, button')];
  const open = () => {
    menu.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => close.focus());
  };
  const shut = (returnFocus = true) => {
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    if (returnFocus) toggle.focus();
  };
  toggle.addEventListener('click', open);
  close.addEventListener('click', () => shut());
  // The panel stays display:grid while hidden so its clip can animate. Escape would otherwise miss it.
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); shut(); }
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); shut(); }
    if (e.key === 'Tab') {
      const f = focusables(); const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => shut(false)));
  // Widening past the breakpoint brings the desktop nav back; an open menu would otherwise stay over the page.
  matchMedia('(min-width: 75.01rem)').addEventListener('change', (e) => { if (e.matches && !menu.hidden) shut(false); });
}

/* ---------- janazah: contents follow the reading position ---------- */
const toc = document.querySelector('.toc');
if (toc) {
  const links = new Map([...toc.querySelectorAll('a')].map((a) => [a.hash.slice(1), a]));
  const seen = new Set();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => (e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id)));
    const first = [...links.keys()].find((id) => seen.has(id));
    if (!first) return;
    links.forEach((a, id) => (id === first ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  }, { rootMargin: '-30% 0px -55% 0px' });
  links.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

/* ---------- contact forms: POST /api/contact (functions/api/contact.js) behind Cloudflare Turnstile ---------- */
const forms = [...document.querySelectorAll('form[data-contact]')];
let turnstileReady = null;
function loadTurnstile() {
  turnstileReady ??= Promise.all([
    fetch('/api/config').then((r) => (r.ok ? r.json() : Promise.reject(new Error('config')))),
    new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true; s.onload = resolve; s.onerror = () => reject(new Error('turnstile'));
      document.head.append(s);
    }),
  ]).then(([config]) => config.turnstileSiteKey);
  return turnstileReady;
}
for (const form of forms) {
  const select = form.querySelector('select[name="topic"]');
  const wanted = new URLSearchParams(location.search).get('topic');
  if (wanted && select && [...select.options].some((o) => o.value === wanted)) select.value = wanted;
  const status = form.querySelector('.form-status');
  const button = form.querySelector('button[type="submit"]');
  const slot = form.querySelector('[data-turnstile]');
  const started = Date.now();
  let widget = null;
  const say = (text, tone = '') => { status.textContent = text; status.dataset.tone = tone; };
  const clearErrors = () => form.querySelectorAll('[aria-invalid]').forEach((f) => {
    f.removeAttribute('aria-invalid'); f.removeAttribute('aria-describedby');
    const hint = f.closest('.field-row')?.querySelector('.hint'); if (hint) hint.textContent = '';
  });
  // A corrected field drops its error as soon as it is valid.
  form.addEventListener('input', (e) => {
    const f = e.target;
    if (f.matches('[aria-invalid]') && f.checkValidity()) {
      f.removeAttribute('aria-invalid'); f.removeAttribute('aria-describedby');
      const hint = f.closest('.field-row')?.querySelector('.hint'); if (hint) hint.textContent = '';
      if (status.dataset.tone === 'error') say('');
    }
  });

  // The check loads when someone starts on the form, so visitors who only read never contact Cloudflare.
  const prepare = () => loadTurnstile().then((sitekey) => {
    if (widget !== null || !window.turnstile) return;
    widget = window.turnstile.render(slot, { sitekey, theme: 'dark', size: 'flexible', action: 'contact' });
  }).catch(() => say('The spam check could not load. Please email us at contact@karamahcollective.com instead.', 'error'));
  form.addEventListener('focusin', prepare, { once: true });
  new IntersectionObserver((entries, io) => { if (entries.some((e) => e.isIntersecting)) { prepare(); io.disconnect(); } }, { rootMargin: '200px' }).observe(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();
    const invalid = form.querySelector(':invalid');
    if (invalid) {
      const label = form.querySelector(`label[for="${invalid.id}"]`)?.textContent.trim() || 'this field';
      const text = invalid.validity.typeMismatch ? `“${label}” needs a full email address, like name@example.com.` : `Please fill in “${label}” before sending.`;
      // The message sits under the field itself, and the field names it, so a screen reader hears it on focus.
      const hint = invalid.closest('.field-row')?.querySelector('.hint');
      if (hint) { hint.id ||= `${invalid.id}-hint`; hint.textContent = text; invalid.setAttribute('aria-describedby', hint.id); }
      invalid.setAttribute('aria-invalid', 'true');
      invalid.focus();
      say(text, 'error');
      return;
    }
    const token = widget !== null && window.turnstile ? window.turnstile.getResponse(widget) : '';
    if (!token) { await prepare(); say('Please complete the check above the button, then send again.', 'error'); return; }
    const data = Object.fromEntries(new FormData(form));
    button.disabled = true; form.setAttribute('aria-busy', 'true'); say('Sending…');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.name, email: data.email, message: data.message,
          topic: select.options[select.selectedIndex].text, // the inbox subject line
          _hp: data._hp || '', _started: started, turnstileToken: token,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.success !== true) throw new Error(body.message || 'Something went wrong. Please try again.');
      form.reset();
      if (wanted && select) select.value = wanted;
      say('Thank you. Your message has reached the Karamah team.', 'ok');
    } catch (err) {
      say(`${err.message} Your message is still in the form.`, 'error');
    } finally {
      button.disabled = false; form.removeAttribute('aria-busy');
      if (widget !== null && window.turnstile) window.turnstile.reset(widget);
    }
  });
}

/* ---------- Our People: the team (built in from /api/team, refreshed live) and each person's profile ---------- */
const team = document.querySelector('[data-team]');
if (team) {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const initials = (name) => { const w = String(name).split(/\s+/).filter(Boolean); return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
  const httpsUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
  const mailto = (e) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || '') ? `mailto:${e}` : '');
  const portrait = (p, cls) => {
    const box = el('div', cls); box.setAttribute('aria-hidden', 'true');
    if (p.image) { const img = el('img'); img.src = p.image; img.alt = ''; img.decoding = 'async'; box.append(img); }
    else box.append(el('span', 'member__initials', initials(p.fullName)));
    return box;
  };

  // One profile dialog, filled per person: what the old site's profile showed, in this site's arch.
  const dialog = el('dialog', 'profile');
  dialog.setAttribute('aria-labelledby', 'profile-name');
  document.body.append(dialog);
  let opener = null;
  dialog.addEventListener('close', () => { opener?.focus(); opener = null; });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // the backdrop closes it
  function openProfile(p, button) {
    opener = button;
    dialog.replaceChildren();
    const close = el('button', 'profile__close'); close.type = 'button'; close.setAttribute('aria-label', 'Close profile');
    close.innerHTML = '<svg class="i" aria-hidden="true"><use href="/assets/icons.svg#close"/></svg>';
    close.addEventListener('click', () => dialog.close());
    const head = el('header', 'profile__head');
    const who = el('div');
    const name = el('h2', '', p.fullName); name.id = 'profile-name';
    who.append(name);
    if (p.role) who.append(el('p', 'profile__role', p.role));
    if (p.pronouns) who.append(el('p', 'profile__pronouns', p.pronouns));
    head.append(portrait(p, 'profile__portrait'), who, close);
    const body = el('div', 'profile__body');
    if (p.bio || p.shortBio) body.append(el('p', 'profile__bio', p.bio || p.shortBio));
    const dl = el('dl', 'profile__details');
    const row = (label, value, href, external) => {
      if (!value) return;
      const dd = el('dd');
      if (href) { const a = el('a', '', value); a.href = href; if (external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } dd.append(a); } else dd.textContent = value;
      dl.append(el('dt', '', label), dd);
    };
    row('Location', p.location); row('Languages', p.languages); row('Expertise', p.expertise); row('Affiliations', p.affiliations);
    row('Email', p.email, mailto(p.email)); row('Phone', p.phone, p.phone ? `tel:${p.phone.replace(/[^+\d]/g, '')}` : '');
    row('Website', p.website, httpsUrl(p.website), true);
    if (dl.children.length) body.append(dl);
    for (const [key, label, primary, secondary] of [['education', 'Education', 'qualification', 'school'], ['experience', 'Experience', 'title', 'organization']]) {
      if (!Array.isArray(p[key]) || !p[key].length) continue;
      const sec = el('section', 'profile__list'); sec.append(el('h3', '', label));
      for (const item of p[key]) {
        const entry = el('div', 'profile__entry');
        entry.append(el('strong', '', item[primary] || item[secondary] || ''));
        if (item[primary] && item[secondary]) entry.append(el('span', '', item[secondary]));
        if (item.period) entry.append(el('small', '', item.period));
        sec.append(entry);
      }
      body.append(sec);
    }
    const links = (Array.isArray(p.links) ? p.links : []).map((l) => ({ ...l, url: httpsUrl(l.url) })).filter((l) => l.url);
    if (links.length) {
      const wrap = el('div', 'profile__links');
      links.forEach((l) => { const a = el('a', 'btn btn-ghost', l.label || new URL(l.url).hostname); a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; wrap.append(a); });
      body.append(wrap);
    }
    dialog.append(head, body);
    dialog.showModal();
    close.focus();
  }

  function render(people) {
    team.replaceChildren(...people.map((p) => {
      const li = el('li', 'member');
      const h = el('h2', 'member__name');
      const b = el('button', 'member__open', p.fullName); b.type = 'button'; b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', () => openProfile(p, b));
      h.append(b);
      li.append(portrait(p, 'member__portrait'), h);
      if (p.role) li.append(el('p', 'member__role', p.role));
      if (p.location) li.append(el('p', 'member__place', p.location));
      return li;
    }));
  }
  const byOrder = (list) => [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const snapshot = JSON.parse(document.getElementById('team-data')?.textContent || '[]');
  render(byOrder(snapshot));
  // Live list from Admin; if it is unreachable, the built-in list stays.
  fetch('/api/team').then((r) => r.json()).then(({ success, people }) => {
    if (success && Array.isArray(people) && people.length) render(byOrder(people));
  }).catch(() => {});
}
