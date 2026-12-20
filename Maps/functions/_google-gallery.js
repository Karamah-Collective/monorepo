import { fetchGooglePreview, fetchGooglePreviewBytes, googleMapsLink } from "./_google-preview.js";

const GALLERY_PREFIX = "place-gallery";
const MAX_GALLERY_PHOTOS = 10;
const MAX_GALLERY_BYTES = 2 * 1024 * 1024;

function galleryPrefix(id) {
  return `${GALLERY_PREFIX}/${String(id || "").toLowerCase()}/`;
}

function imageType(bytes, declared = "") {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return ["image/jpeg", "image/png", "image/webp"].includes(declared) ? declared : "";
}

function extensionFor(contentType) {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

async function downloadImage(url) {
  try {
    const response = await fetch(url, {
      headers: { Accept: "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const contentType = imageType(bytes, (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase());
    if (!contentType || !bytes.length || bytes.length > MAX_GALLERY_BYTES) return null;
    return { bytes, contentType };
  } catch {
    return null;
  }
}

function photoUrlsFromHtml(html) {
  const found = [];
  const patterns = [
    /https:\/\/lh\d\.googleusercontent\.com\/[^"'\\\s<]{30,700}/g,
    /https:\\\/\\\/lh\d\.googleusercontent\.com\\\/[^"'\\\s<]{30,700}/g,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      const url = match[0]
        .replace(/\\\//g, "/")
        .replace(/\\u003d/g, "=")
        .replace(/\\u0026/g, "&")
        .replace(/&amp;/g, "&")
        .split("\\")[0];
      if (!url.includes("/a-/") && !url.includes("=s100") && !found.includes(url)) found.push(url);
    }
  }
  return found.slice(0, 16);
}

/**
 * Read stored gallery photos for one place.
 * @param {object} bucket - R2 MEDIA binding.
 * @param {string} id - App place ID.
 * @returns {Promise<Array<{key: string, contentType: string, bytes: number}>>}
 */
export async function listStoredGallery(bucket, id) {
  if (!bucket?.list || !/^[a-z0-9]{5,6}$/i.test(String(id || ""))) return [];
  try {
    const listed = await bucket.list({ prefix: galleryPrefix(id) });
    return (listed.objects || [])
      .filter((object) => object.size > 0)
      .map((object) => ({
        key: object.key,
        contentType: object.httpMetadata?.contentType || "image/jpeg",
        bytes: object.size,
      }));
  } catch {
    return [];
  }
}

/**
 * Download Google gallery photos for one Maps listing and store them in R2.
 * @param {object} bucket - R2 MEDIA binding.
 * @param {string} id - App place ID.
 * @param {string} mapsUrl - Google Maps URL.
 * @returns {Promise<number>} Number of stored photos.
 */
export async function storeGoogleGallery(bucket, id, mapsUrl) {
  const cleanUrl = googleMapsLink(mapsUrl);
  if (!bucket?.put || !cleanUrl || !/^[a-z0-9]{5,6}$/i.test(String(id || ""))) return 0;
  const existing = await listStoredGallery(bucket, id);
  if (existing.length) return existing.length;
  const preview = await fetchGooglePreview(cleanUrl);
  const candidates = [];
  if (preview.imageUrl) candidates.push(preview.imageUrl);
  try {
    const page = await fetch(cleanUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });
    if (page.ok) candidates.push(...photoUrlsFromHtml(await page.text()));
  } catch { /* The preview image is still usable when the page is blocked. */ }

  let stored = 0;
  const seen = new Set();
  for (const url of candidates) {
    if (stored >= MAX_GALLERY_PHOTOS || seen.has(url)) continue;
    seen.add(url);
    const image = await fetchGooglePreviewBytes(url);
    const ready = image.ok ? image : await downloadImage(url);
    if (!ready?.bytes) continue;
    const key = `${galleryPrefix(id)}${stored + 1}.${extensionFor(ready.contentType)}`;
    await bucket.put(key, ready.bytes, {
      httpMetadata: { contentType: ready.contentType },
      customMetadata: { source: "google", mapsUrl: cleanUrl },
    });
    stored += 1;
  }
  return stored;
}

/**
 * Serve one stored gallery photo.
 * @param {object} bucket - R2 MEDIA binding.
 * @param {string} id - App place ID.
 * @param {string} name - Object file name.
 * @returns {Promise<{ok: boolean, bytes?: Uint8Array, contentType?: string}>}
 */
export async function readStoredGalleryPhoto(bucket, id, name) {
  if (!bucket?.get || !/^[a-z0-9]{5,6}$/i.test(String(id || "")) || !/^(?:[1-9]|10)\.(?:jpe?g|png|webp)$/i.test(String(name || ""))) {
    return { ok: false };
  }
  try {
    const object = await bucket.get(`${galleryPrefix(id)}${name.toLowerCase()}`);
    if (!object) return { ok: false };
    const bytes = new Uint8Array(await object.arrayBuffer());
    const contentType = imageType(bytes, object.httpMetadata?.contentType || "");
    if (!contentType) return { ok: false };
    return { ok: true, bytes, contentType };
  } catch {
    return { ok: false };
  }
}
