/**
 * Cloudflare Pages Function – /api/place-gallery
 * Serves Google gallery photos stored in the MEDIA R2 bucket.
 */
import { allowedOrigin, json } from "../_shared.js";
import { googleMapsLinkForPlace } from "../_google-preview.js";
import { listStoredGallery, readStoredGalleryPhoto, storeGoogleGallery } from "../_google-gallery.js";

const PLACE_ID_RE = /^[a-z0-9]{5,6}$/i;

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
 * Serve one stored gallery photo, or the photo list when no file is requested.
 * @param {{request: Request, env: object}} context - Pages Function context.
 * @returns {Promise<Response>} Image bytes or a JSON photo list.
 */
export async function onRequestGet({ request, env }) {
  try {
    if (!env.MEDIA) return empty(request, 503);
    const url = new URL(request.url);
    const id = url.searchParams.get("id") || "";
    const file = (url.searchParams.get("file") || "").toLowerCase();
    if (!PLACE_ID_RE.test(id)) return empty(request);
    if (file) {
      const image = await readStoredGalleryPhoto(env.MEDIA, id, file);
      if (!image.ok) return empty(request);
      return new Response(image.bytes, {
        headers: {
          "Access-Control-Allow-Origin": allowedOrigin(request),
          "Cache-Control": "public, max-age=86400",
          "Content-Type": image.contentType,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    let photos = await listStoredGallery(env.MEDIA, id);
    if (!photos.length && env.DB) {
      const mapsUrl = await googleMapsLinkForPlace(env.DB, id);
      if (mapsUrl) await storeGoogleGallery(env.MEDIA, id, mapsUrl);
      photos = await listStoredGallery(env.MEDIA, id);
    }
    const mapsUrl = env.DB ? await googleMapsLinkForPlace(env.DB, id) : "";
    return json({
      photos: photos.map((photo) => ({
        src: `/api/place-gallery?id=${encodeURIComponent(id)}&file=${encodeURIComponent(photo.key.split("/").pop())}`,
        source: "google",
        sourceUrl: mapsUrl,
      })),
    }, 200, {
      "Access-Control-Allow-Origin": allowedOrigin(request),
      "Cache-Control": "public, max-age=300",
    });
  } catch {
    return empty(request, 502);
  }
}
