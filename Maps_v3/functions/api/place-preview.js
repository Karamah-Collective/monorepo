/**
 * Cloudflare Pages Function – /api/place-preview
 * Serves the Google link-preview image for one place through our own origin.
 * A revoked Google URL returns HTML, which the browser treats as a broken
 * banner. This endpoint drops that URL, fetches a fresh preview, and returns
 * only image bytes.
 */
import { allowedOrigin } from "../_shared.js";
import { googleMapsLinkForPlace, resolveGooglePreviewImage } from "../_google-preview.js";

const PLACE_ID_RE = /^[a-z0-9]{6}$/i;

function imageResponse(bytes, contentType, request) {
  return new Response(bytes, {
    headers: {
      "Access-Control-Allow-Origin": allowedOrigin(request),
      "Cache-Control": "public, max-age=86400",
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function empty(request, status = 404) {
  return new Response(null, {
    status,
    headers: {
      "Access-Control-Allow-Origin": allowedOrigin(request),
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Serve one place's Google preview image.
 * @param {{request: Request, env: object}} context - Pages Function context.
 * @returns {Promise<Response>} Image bytes, or an empty response when no photo is available.
 */
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const debug = url.searchParams.get("debug") === "1";
  try {
    if (!env.DB) return empty(request, 503);
    const id = url.searchParams.get("id") || "";
    if (!PLACE_ID_RE.test(id)) return empty(request);
    const mapsUrl = await googleMapsLinkForPlace(env.DB, id);
    let stored = null;
    let storedError = "";
    if (debug && env.MEDIA?.get) {
      try {
        stored = await env.MEDIA.get(`place-previews/${id.toLowerCase()}`);
      } catch (error) {
        storedError = error?.message || "r2 get failed";
      }
    }
    const image = mapsUrl ? await resolveGooglePreviewImage(env.DB, id, mapsUrl, env.MEDIA) : null;
    if (debug) {
      return new Response(JSON.stringify({
        hasDb: Boolean(env.DB),
        hasMedia: Boolean(env.MEDIA),
        mapsUrl: Boolean(mapsUrl),
        stored: Boolean(stored),
        storedType: stored?.httpMetadata?.contentType || "",
        storedError,
        image: Boolean(image?.ok),
      }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (!image?.ok) return empty(request);
    return imageResponse(image.bytes, image.contentType, request);
  } catch {
    return empty(request, 502);
  }
}

/**
 * Answer CORS preflight requests.
 * @param {{request: Request}} context - Pages Function context.
 * @returns {Response} Empty preflight response.
 */
export function onRequestOptions({ request }) {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": allowedOrigin(request),
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
}
