import { readPublicContent } from './_website-data.js';
import { publicWebsiteContent } from '../assets/js/content-schema.mjs';

const CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; connect-src 'self' https://challenges.cloudflare.com; img-src 'self' data: blob: https:; font-src 'self' data:; frame-src https://challenges.cloudflare.com; base-uri 'self'; form-action 'self'; object-src 'none'";
const DEFAULT_ADMIN_ORIGINS = new Set([
  'https://admin.karamahcollective.com',
  'https://admin.maps.karamahcollective.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function previewParentOrigin(url, env) {
  if (url.searchParams.get('preview') !== 'admin') return null;
  try {
    const origin = new URL(url.searchParams.get('previewOrigin') || '').origin;
    const configured = String(env.ADMIN_ALLOWED_ORIGINS || '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean);
    return [...DEFAULT_ADMIN_ORIGINS, ...configured].includes(origin) ? origin : null;
  } catch {
    return null;
  }
}

function applyFramePolicy(headers, parentOrigin) {
  if (parentOrigin) {
    headers.delete('X-Frame-Options');
    headers.set('Content-Security-Policy', `${CONTENT_SECURITY_POLICY}; frame-ancestors ${parentOrigin}`);
    return;
  }
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', `${CONTENT_SECURITY_POLICY}; frame-ancestors 'none'`);
}

// Render metadata into the HTML response so link previews and search crawlers
// see published page details even when they do not execute JavaScript.
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname;
  if (context.request.method !== 'GET' || !['/', '/index.html'].includes(path)) return context.next();
  const parentOrigin = previewParentOrigin(url, context.env);
  const response = await context.next();
  if (!response.headers.get('Content-Type')?.includes('text/html')) return response;
  try {
    const { content: raw } = await readPublicContent(context.env);
    const content = publicWebsiteContent(raw);
    let rewriter = new HTMLRewriter();
    if (content.pageTitle) {
      rewriter = rewriter.on('title', { element: el => el.setInnerContent(content.pageTitle) })
        .on('meta[property="og:title"], meta[name="twitter:title"]', { element: el => el.setAttribute('content', content.pageTitle) });
    }
    if (content.pageDescription) rewriter = rewriter.on('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', { element: el => el.setAttribute('content', content.pageDescription) });
    const result = rewriter.transform(response);
    result.headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, must-revalidate');
    result.headers.set('X-Content-Type-Options', 'nosniff');
    result.headers.set('X-Frame-Options', 'DENY');
    result.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    applyFramePolicy(result.headers, parentOrigin);
    return result;
  } catch {
    // Original metadata remains usable before setup and during Sheets outages.
    applyFramePolicy(response.headers, parentOrigin);
    return response;
  }
}
