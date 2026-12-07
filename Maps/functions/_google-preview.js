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
const PREVIEW_OBJECT_PREFIX = "place-previews";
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
  if (!db?.prepare || !/^[a-z0-9]{5,6}$/i.test(String(id || ""))) return "";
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

function previewObjectKey(id) {
  return `${PREVIEW_OBJECT_PREFIX}/${String(id || "").toLowerCase()}`;
}

function extensionForType(contentType) {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

/**
 * Read a previously stored preview image from R2.
 * The object is the durable copy. Google's URL is only used to refresh it.
 * @param {object} bucket - R2 MEDIA binding.
 * @param {string} id - App place ID.
 * @returns {Promise<{ok: boolean, bytes?: Uint8Array, contentType?: string, storedAt?: string, mapsUrl?: string}|null>}
 */
export async function readStoredPreview(bucket, id) {
  if (!bucket?.get || !/^[a-z0-9]{5,6}$/i.test(String(id || ""))) return null;
  try {
    const object = await bucket.get(previewObjectKey(id));
    if (!object) return null;
    const bytes = new Uint8Array(await object.arrayBuffer());
    const contentType = object.httpMetadata?.contentType || object.customMetadata?.contentType || "";
    const isImage = IMAGE_TYPES.get(contentType);
    if (!bytes.length || bytes.length > MAX_PREVIEW_BYTES || !isImage?.(bytes)) return null;
    return {
      ok: true,
      bytes,
      contentType,
      storedAt: object.customMetadata?.storedAt || "",
      mapsUrl: object.customMetadata?.mapsUrl || "",
    };
  } catch {
    return null;
  }
}

/**
 * Store one validated preview image in R2.
 * @param {object} bucket - R2 MEDIA binding.
 * @param {string} id - App place ID.
 * @param {string} mapsUrl - Google Maps URL the image belongs to.
 * @param {{contentType: string, bytes: Uint8Array}} image - Validated image bytes.
 * @returns {Promise<boolean>} Whether the object was stored.
 */
export async function writeStoredPreview(bucket, id, mapsUrl, image) {
  if (!bucket?.put || !image?.bytes || !IMAGE_TYPES.has(image.contentType)) return false;
  if (!/^[a-z0-9]{5,6}$/i.test(String(id || ""))) return false;
  try {
    await bucket.put(previewObjectKey(id), image.bytes, {
      httpMetadata: { contentType: image.contentType },
      customMetadata: {
        contentType: image.contentType,
        mapsUrl,
        storedAt: new Date().toISOString(),
        extension: extensionForType(image.contentType),
      },
    });
    return true;
  } catch {
    return false;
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
 * Resolve one place's preview image.
 * A stored R2 object is served immediately. Google is contacted only when that
 * object is missing or older than the refresh window, and a rate limit keeps
 * the stored image in place.
 * @param {object} db - D1 database binding.
 * @param {string} id - App place ID.
 * @param {string} mapsUrl - Google Maps URL for that place.
 * @param {object} [bucket] - R2 MEDIA binding.
 * @returns {Promise<{ok: boolean, bytes?: Uint8Array, contentType?: string}>}
 */
export async function resolveGooglePreviewImage(db, id, mapsUrl, bucket) {
  const cleanMapsUrl = googleMapsLink(mapsUrl);
  if (!cleanMapsUrl) return { ok: false };
  const cacheKey = `${id}\u0000${cleanMapsUrl}`;
  if (PREVIEW_IN_FLIGHT.has(cacheKey)) return PREVIEW_IN_FLIGHT.get(cacheKey);
  const promise = (async () => {
    const stored = await readStoredPreview(bucket, id);
    const storedAt = Date.parse(stored?.storedAt || "");
    const storedMatches = stored?.ok && (!stored.mapsUrl || stored.mapsUrl === cleanMapsUrl);
    // A worker upload records its age. A bulk upload may not, so an undated
    // object is still the copy we serve instead of asking Google again.
    const storedFresh = storedMatches && (!Number.isFinite(storedAt) || Date.now() - storedAt < PREVIEW_CACHE_MAX_AGE_MS);
    if (storedFresh) return stored;

    const cached = await readPreviewCache(db, id, cleanMapsUrl);
    if (cached?.retryAt > Date.now()) return storedMatches ? stored : { ok: false };
    if (cached?.url && cached.fresh) {
      const cachedImage = await fetchGooglePreviewBytes(cached.url);
      if (cachedImage.ok) {
        await writeStoredPreview(bucket, id, cleanMapsUrl, cachedImage);
        return cachedImage;
      }
    }

    try {
      const preview = await fetchGooglePreview(cleanMapsUrl);
      if (preview.imageUrl) {
        const freshImage = await fetchGooglePreviewBytes(preview.imageUrl);
        if (freshImage.ok) {
          await writePreviewCache(db, cached, id, cleanMapsUrl, preview.imageUrl);
          await writeStoredPreview(bucket, id, cleanMapsUrl, freshImage);
          return freshImage;
        }
      }
      await writePreviewFailure(db, cached, id, cleanMapsUrl, preview.status);
      if (preview.error) console.warn("[place previews] Google metadata unavailable:", preview.error);
      return storedMatches ? stored : { ok: false };
    } catch (error) {
      await writePreviewFailure(db, cached, id, cleanMapsUrl, 0);
      console.warn("[place previews] Google metadata request failed:", error?.name || "Error", error?.message || "unknown error");
      return storedMatches ? stored : { ok: false };
    }
  })();
  PREVIEW_IN_FLIGHT.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    PREVIEW_IN_FLIGHT.delete(cacheKey);
  }
}

/**
 * Resolve one place's current Google preview URL.
 * Kept for callers that only need to know whether a photo exists.
 * @param {object} db - D1 database binding.
 * @param {string} id - App place ID.
 * @param {string} mapsUrl - Google Maps URL for that place.
 * @param {object} [bucket] - R2 MEDIA binding.
 * @returns {Promise<string>} Working image URL, a stored-object marker, or an empty string.
 */
export async function resolveGooglePreview(db, id, mapsUrl, bucket) {
  const image = await resolveGooglePreviewImage(db, id, mapsUrl, bucket);
  return image?.ok ? "stored" : "";
}
