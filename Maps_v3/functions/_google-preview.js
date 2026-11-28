import { cleanPublicUrl, fetchMetadata } from "./_link-hub.js";

const GOOGLE_IMAGE_HOSTS = new Set(["dimg-pa.googleapis.com", "lh3.googleusercontent.com"]);
const IMAGE_TYPES = new Map([
  ["image/jpeg", (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff],
  ["image/png", (bytes) => bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47],
  ["image/webp", (bytes) => bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"],
]);
const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
const SOCIAL_USER_AGENT = "facebookexternalhit/1.1";
const BROWSER_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const BROWSER_HEADERS = {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "fi-FI,fi;q=0.9,en;q=0.8",
};

const PREVIEW_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const PREVIEW_FAILURE_BACKOFF_BASE_MS = 60 * 1000;
const PREVIEW_FAILURE_BACKOFF_MAX_MS = 15 * 60 * 1000;
const PREVIEW_IN_FLIGHT = new Map();

export function googleMapsLink(value) {
  const cleaned = cleanPublicUrl(value);
  if (!cleaned) return "";
  const url = new URL(cleaned);
  const host = url.hostname.toLowerCase();
  if (host === "maps.app.goo.gl" || host === "maps.google.com") return cleaned;
  if (["google.com", "www.google.com", "goo.gl", "g.co"].includes(host) && url.pathname.startsWith("/maps")) return cleaned;
  return "";
}

export function isValidGooglePreviewUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && GOOGLE_IMAGE_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isGoogleMapsPage(value) {
  try {
    const url = new URL(String(value || ""));
    const host = url.hostname.toLowerCase();
    const googleHost = host === "maps.app.goo.gl" || host === "maps.google.com"
      || host === "google.com" || host === "www.google.com";
    return googleHost && (host === "maps.app.goo.gl" || url.pathname.startsWith("/maps") || host === "maps.google.com");
  } catch {
    return false;
  }
}

/** Fetch one Google gallery preview without using the Places API. */
export async function fetchGooglePreview(mapsUrl) {
  let metadata;
  try {
    metadata = await fetchMetadata(mapsUrl, { userAgent: SOCIAL_USER_AGENT });
  } catch (error) {
    return { imageUrl: "", status: 0, error: error.message };
  }

  let imageUrl = metadata.success && isGoogleMapsPage(metadata.url) && isValidGooglePreviewUrl(metadata.imageUrl)
    ? metadata.imageUrl
    : "";
  if (imageUrl || metadata.status === 429) return { imageUrl, status: metadata.status || 0, error: metadata.error || "" };

  try {
    metadata = await fetchMetadata(mapsUrl, { userAgent: BROWSER_USER_AGENT, headers: BROWSER_HEADERS });
  } catch (error) {
    return { imageUrl: "", status: 0, error: error.message };
  }
  imageUrl = metadata.success && isGoogleMapsPage(metadata.url) && isValidGooglePreviewUrl(metadata.imageUrl)
    ? metadata.imageUrl
    : "";
  return { imageUrl, status: metadata.status || 0, error: metadata.error || "" };
}

/**
 * Download one accepted Google preview and keep only a real image body.
 * Google now answers revoked preview URLs with an HTML 403, which browsers
 * block as a broken image. Callers use this to drop that URL before caching it.
 * @param {string} imageUrl - HTTPS Google image URL.
 * @returns {Promise<{ok: boolean, status: number, contentType?: string, bytes?: Uint8Array}>}
 */
export async function fetchGooglePreviewBytes(imageUrl) {
  if (!isValidGooglePreviewUrl(imageUrl)) return { ok: false, status: 0 };
  let response;
  try {
    response = await fetch(imageUrl, {
      headers: { Accept: "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8" },
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, status: 0 };
  }
  if (!response.ok || response.status >= 300) return { ok: false, status: response.status || 0 };
  const contentType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const isImage = IMAGE_TYPES.get(contentType);
  const length = Number(response.headers.get("content-length") || 0);
  if (!isImage || (length && length > MAX_PREVIEW_BYTES)) return { ok: false, status: response.status };
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_PREVIEW_BYTES || !isImage(bytes)) return { ok: false, status: response.status };
  return { ok: true, status: response.status, contentType, bytes };
}

/**
 * Read the Google Maps link stored for one app place.
 * @param {object} db - D1 database binding.
 * @param {string} id - Six-character app place ID.
 * @returns {Promise<string>} Accepted Maps URL, or an empty string.
 */
export async function googleMapsLinkForPlace(db, id) {
  if (!db?.prepare || !/^[a-z0-9]{6}$/i.test(String(id || ""))) return "";
  try {
    const place = await db.prepare("SELECT google_info FROM places WHERE id = ? AND disabled = 0").bind(id).first();
    const info = JSON.parse(place?.google_info || "{}");
    const cachedLink = googleMapsLink(info.previewMapsUrl || info.mapsUrl);
    if (cachedLink) return cachedLink;
  } catch {
    // Fall through to the submission table.
  }
  try {
    const row = await db.prepare(
      "SELECT maps_link FROM new_places WHERE app_place_id = ? AND maps_link != '' ORDER BY id DESC LIMIT 1"
    ).bind(id).first();
    return googleMapsLink(row?.maps_link);
  } catch {
    return "";
  }
}

async function readPreviewCache(db, id, mapsUrl) {
  if (!db?.prepare) return null;
  try {
    const row = await db.prepare("SELECT google_info FROM places WHERE id = ? AND disabled = 0").bind(id).first();
    if (!row) return null;
    const info = JSON.parse(row.google_info || "{}");
    const sameUrl = info.previewMapsUrl === mapsUrl;
    const fetchedAt = Date.parse(info.previewImageFetchedAt || "");
    const retryAt = sameUrl ? Date.parse(info.previewImageRetryAt || "") : NaN;
    return {
      url: sameUrl && isValidGooglePreviewUrl(info.previewImageUrl) ? info.previewImageUrl : "",
      fresh: sameUrl && Number.isFinite(fetchedAt) && Date.now() - fetchedAt < PREVIEW_CACHE_MAX_AGE_MS,
      retryAt: Number.isFinite(retryAt) ? retryAt : 0,
      failureCount: sameUrl ? Math.max(0, Number(info.previewImageFailureCount) || 0) : 0,
      raw: row.google_info || "",
    };
  } catch {
    return null;
  }
}

async function writePreviewCache(db, cached, id, mapsUrl, imageUrl) {
  if (!db?.prepare) return;
  try {
    const info = JSON.parse(cached?.raw || "{}");
    info.previewMapsUrl = mapsUrl;
    info.previewImageUrl = imageUrl;
    info.previewImageFetchedAt = new Date().toISOString();
    delete info.previewImageRetryAt;
    delete info.previewImageFailureCount;
    delete info.previewImageLastStatus;
    await db.prepare("UPDATE places SET google_info = ? WHERE id = ? AND google_info = ?")
      .bind(JSON.stringify(info), id, cached?.raw || "").run();
  } catch {
    // Preview caching is optional; the current image response remains usable.
  }
}

async function writePreviewFailure(db, cached, id, mapsUrl, status) {
  if (!db?.prepare || !cached) return;
  try {
    const info = JSON.parse(cached.raw || "{}");
    const failureCount = Math.min(8, cached.failureCount + 1);
    info.previewMapsUrl = mapsUrl;
    info.previewImageRetryAt = new Date(Date.now() + Math.min(
      PREVIEW_FAILURE_BACKOFF_MAX_MS,
      PREVIEW_FAILURE_BACKOFF_BASE_MS * (2 ** (failureCount - 1)),
    )).toISOString();
    info.previewImageFailureCount = failureCount;
    info.previewImageLastStatus = Number(status) || 0;
    await db.prepare("UPDATE places SET google_info = ? WHERE id = ? AND google_info = ?")
      .bind(JSON.stringify(info), id, cached.raw).run();
  } catch {
    // Backoff is optional; the response can still use a working cached image.
  }
}

/**
 * Resolve one place's current Google preview URL.
 * A cached URL is returned only after its bytes still decode as an image.
 * Google rotates these URLs, and a stale one answers with an HTML 403.
 * @param {object} db - D1 database binding.
 * @param {string} id - App place ID.
 * @param {string} mapsUrl - Google Maps URL for that place.
 * @returns {Promise<string>} Working image URL, or an empty string.
 */
export async function resolveGooglePreview(db, id, mapsUrl) {
  const cleanMapsUrl = googleMapsLink(mapsUrl);
  if (!cleanMapsUrl) return "";
  const cacheKey = `${id}\u0000${cleanMapsUrl}`;
  if (PREVIEW_IN_FLIGHT.has(cacheKey)) return PREVIEW_IN_FLIGHT.get(cacheKey);
  const promise = (async () => {
    const cached = await readPreviewCache(db, id, cleanMapsUrl);
    if (cached?.url) {
      const cachedImage = await fetchGooglePreviewBytes(cached.url);
      if (cachedImage.ok && (cached.fresh || cached.retryAt > Date.now())) return cached.url;
    }
    if (!cached?.url && cached?.retryAt > Date.now()) return "";
    try {
      const preview = await fetchGooglePreview(cleanMapsUrl);
      if (preview.imageUrl) {
        const freshImage = await fetchGooglePreviewBytes(preview.imageUrl);
        if (freshImage.ok) {
          await writePreviewCache(db, cached, id, cleanMapsUrl, preview.imageUrl);
          return preview.imageUrl;
        }
      }
      await writePreviewFailure(db, cached, id, cleanMapsUrl, preview.status);
      if (preview.error) console.warn("[place previews] Google metadata unavailable:", preview.error);
      return "";
    } catch (error) {
      await writePreviewFailure(db, cached, id, cleanMapsUrl, 0);
      console.warn("[place previews] Google metadata request failed:", error?.name || "Error", error?.message || "unknown error");
      return "";
    }
  })();
  PREVIEW_IN_FLIGHT.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    PREVIEW_IN_FLIGHT.delete(cacheKey);
  }
}
