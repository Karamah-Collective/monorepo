import test from "node:test";
import assert from "node:assert/strict";
import { normaliseAddedAt, _googlePreviewImage, onRequestPost } from "../functions/api/places.js";
import { onRequestGet as onPlacePreviewGet } from "../functions/api/place-preview.js";
import { allowedOrigin } from "../functions/_shared.js";

test("normaliseAddedAt converts legacy Helsinki timestamps into sortable values", () => {
  assert.equal(normaliseAddedAt("16.8.2026 21.05.13"), "2026-08-16T21:05:13");
  assert.equal(normaliseAddedAt("18/10/2026, 15.34.56"), "2026-10-18T15:34:56");
  assert.equal(normaliseAddedAt("2026-10-18T07:04:05Z"), "2026-10-18T07:04:05");
  assert.equal(normaliseAddedAt("not a date"), "");
  assert.equal(normaliseAddedAt(""), "");
});

test("accepts Google photo previews and rejects static maps or unrelated images", () => {
  const image = "https://maps.google.com/maps/api/staticmap?center=60,24&key=public&signature=signed";
  assert.equal(_googlePreviewImage(image), "");
  assert.equal(_googlePreviewImage("https://lh3.googleusercontent.com/grass-cs/example=w900-h900-p-k-no"), "https://lh3.googleusercontent.com/grass-cs/example=w900-h900-p-k-no");
  assert.equal(_googlePreviewImage("https://example.com/image.png"), "");
});

test("allows the Pages and planned Manarah origins while rejecting unrelated sites", () => {
  for (const origin of [
    "https://manarah-v3.pages.dev",
    "https://manarah.karamahcollective.com",
    "https://maps.karamahcollective.com",
  ]) {
    assert.equal(allowedOrigin(new Request("https://maps.karamahcollective.com/api", { headers: { Origin: origin } })), origin);
  }
  assert.equal(allowedOrigin(new Request("https://maps.karamahcollective.com/api", { headers: { Origin: "https://evil.example" } })), "https://maps.karamahcollective.com");
});

test("retries Google previews with browser headers when the social-preview agent has no image", async () => {
  const originalFetch = globalThis.fetch;
  const image = "https://lh3.googleusercontent.com/grass-cs/example=w900-h900-p-k-no";
  let browserRetry = false;
  let browserHeadersSent = false;
  globalThis.fetch = async (url, init) => {
    if (String(url) === image) return new Response(Uint8Array.from([0xff, 0xd8, 0xff]), { headers: { "Content-Type": "image/jpeg" } });
    if (init.headers["User-Agent"].startsWith("facebookexternalhit/")) {
      return new Response("No preview", { status: 200, headers: { "Content-Type": "text/html" } });
    }
    browserRetry = true;
    browserHeadersSent = init.headers.Accept?.startsWith("text/html") && init.headers["Accept-Language"] === "fi-FI,fi;q=0.9,en;q=0.8";
    return new Response(`<meta property="og:image" content="${image}">`, {
      headers: { "Content-Type": "text/html" },
    });
  };
  try {
    const request = new Request("https://maps.karamahcollective.com/api/places?action=previews", {
      method: "POST",
      headers: { Origin: "https://manarah-v3.pages.dev", "Content-Type": "application/json" },
      body: JSON.stringify({ links: [{ id: "8k2rzi", url: "https://maps.google.com/?cid=1" }] }),
    });
    const response = await onRequestPost({ request });
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://manarah-v3.pages.dev");
    assert.equal((await response.json()).previews["8k2rzi"], "/api/place-preview?id=8k2rzi");
    assert.equal(browserRetry, true);
    assert.equal(browserHeadersSent, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("backs off a rate-limited Google preview instead of retrying on every request", async () => {
  const originalFetch = globalThis.fetch;
  const mapsUrl = "https://maps.google.com/?cid=backoff";
  let fetchCount = 0;
  let googleInfo = "";
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          if (sql.startsWith("SELECT")) return { first: async () => ({ google_info: googleInfo }) };
          return { run: async () => { googleInfo = args[0]; } };
        },
      };
    },
  };
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response("Rate limited", { status: 429, headers: { "Content-Type": "text/html" } });
  };
  const makeRequest = () => new Request("https://maps.karamahcollective.com/api/places?action=previews", {
    method: "POST",
    headers: { Origin: "https://manarah-v3.pages.dev", "Content-Type": "application/json" },
    body: JSON.stringify({ links: [{ id: "8k2rzi", url: mapsUrl }] }),
  });
  try {
    assert.equal((await (await onRequestPost({ request: makeRequest(), env: { DB: db } })).json()).previews["8k2rzi"], "");
    assert.equal((await (await onRequestPost({ request: makeRequest(), env: { DB: db } })).json()).previews["8k2rzi"], "");
    assert.equal(fetchCount, 1, "one rate-limited attempt, then no request during backoff");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uses the first stored gallery photo when the link preview is missing", async () => {
  const originalFetch = globalThis.fetch;
  const mapsUrl = "https://maps.google.com/?cid=gallery-fallback";
  let fetchCount = 0;
  const bucket = {
    async list() {
      return { objects: [{ key: "place-gallery/8k2rzi/2.jpg" }, { key: "place-gallery/8k2rzi/1.png" }] };
    },
  };
  const db = { prepare() { return { bind() { return { first: async () => ({ google_info: "{}" }), run: async () => {} }; } }; } };
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response("No preview", { status: 200, headers: { "Content-Type": "text/html" } });
  };
  try {
    const request = new Request("https://maps.karamahcollective.com/api/places?action=previews", {
      method: "POST",
      headers: { Origin: "https://manarah-v3.pages.dev", "Content-Type": "application/json" },
      body: JSON.stringify({ links: [{ id: "8k2rzi", url: mapsUrl }] }),
    });
    const body = await (await onRequestPost({ request, env: { DB: db, MEDIA: bucket } })).json();
    assert.equal(body.previews["8k2rzi"], "/api/place-gallery?id=8k2rzi&file=1.png");
    assert.equal(fetchCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("serves a stored preview without calling Google while the object is fresh", async () => {
  const originalFetch = globalThis.fetch;
  const mapsUrl = "https://maps.google.com/?cid=stored";
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0x11]);
  let fetchCount = 0;
  const bucket = {
    async get() {
      return {
        httpMetadata: { contentType: "image/jpeg" },
        customMetadata: { storedAt: new Date().toISOString(), mapsUrl, contentType: "image/jpeg" },
        arrayBuffer: async () => jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.byteLength),
      };
    },
    async put() { throw new Error("fresh object should not be rewritten"); },
  };
  const db = { prepare() { return { bind() { return { first: async () => ({ google_info: JSON.stringify({ mapsUrl }) }), run: async () => {} }; } }; } };
  globalThis.fetch = async () => { fetchCount += 1; return new Response("should not fetch", { status: 500 }); };
  try {
    const image = await onPlacePreviewGet({
      request: new Request("https://maps.karamahcollective.com/api/place-preview?id=8k2rzi"),
      env: { DB: db, MEDIA: bucket },
    });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("Content-Type"), "image/jpeg");
    assert.deepEqual(new Uint8Array(await image.arrayBuffer()), jpeg);
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("keeps the stored preview when Google rate-limits a refresh", async () => {
  const originalFetch = globalThis.fetch;
  const mapsUrl = "https://maps.google.com/?cid=stale-stored";
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0x22]);
  let fetchCount = 0;
  const bucket = {
    async get() {
      return {
        httpMetadata: { contentType: "image/jpeg" },
        customMetadata: { storedAt: "2020-01-01T00:00:00.000Z", mapsUrl, contentType: "image/jpeg" },
        arrayBuffer: async () => jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.byteLength),
      };
    },
    async put() {},
  };
  const db = { prepare() { return { bind() { return { first: async () => ({ google_info: JSON.stringify({ previewMapsUrl: mapsUrl, mapsUrl }) }), run: async () => {} }; } }; } };
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response("Rate limited", { status: 429, headers: { "Content-Type": "text/html" } });
  };
  try {
    const image = await onPlacePreviewGet({
      request: new Request("https://maps.karamahcollective.com/api/place-preview?id=8k2rzi"),
      env: { DB: db, MEDIA: bucket },
    });
    assert.equal(image.status, 200);
    assert.deepEqual(new Uint8Array(await image.arrayBuffer()), jpeg);
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uses a fresh image cache and replaces a revoked Google preview URL", async () => {
  const originalFetch = globalThis.fetch;
  const mapsUrl = "https://maps.google.com/?cid=1";
  const stale = "https://lh3.googleusercontent.com/grass-cs/stale=w900-h900-p-k-no";
  const fresh = "https://lh3.googleusercontent.com/grass-cs/fresh=w900-h900-p-k-no";
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0x00]);
  const fetched = [];
  let googleInfo = JSON.stringify({
    previewMapsUrl: mapsUrl,
    previewImageUrl: stale,
    previewImageFetchedAt: new Date().toISOString(),
  });
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    if (String(url) === stale) return new Response("<html>forbidden</html>", { status: 403, headers: { "Content-Type": "text/html" } });
    if (String(url) === fresh) return new Response(jpeg, { headers: { "Content-Type": "image/jpeg" } });
    return new Response(`<meta property="og:image" content="${fresh}">`, { headers: { "Content-Type": "text/html" } });
  };
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          if (sql.startsWith("SELECT google_info")) return { first: async () => ({ google_info: googleInfo }) };
          if (sql.startsWith("SELECT maps_link")) return { first: async () => null };
          return { run: async () => { googleInfo = args[0]; } };
        },
      };
    },
  };
  try {
    const request = new Request("https://maps.karamahcollective.com/api/places?action=previews", {
      method: "POST",
      headers: { Origin: "https://manarah-v3.pages.dev", "Content-Type": "application/json" },
      body: JSON.stringify({ links: [{ id: "8k2rzi", url: mapsUrl }] }),
    });
    const response = await onRequestPost({ request, env: { DB: db } });
    assert.equal((await response.json()).previews["8k2rzi"], "/api/place-preview?id=8k2rzi");
    assert.equal(JSON.parse(googleInfo).previewImageUrl, fresh);
    const image = await onPlacePreviewGet({
      request: new Request("https://maps.karamahcollective.com/api/place-preview?id=8k2rzi"),
      env: { DB: db },
    });
    assert.equal(image.headers.get("Content-Type"), "image/jpeg");
    assert.equal(image.headers.get("X-Content-Type-Options"), "nosniff");
    assert.deepEqual(new Uint8Array(await image.arrayBuffer()), jpeg);
    assert.ok(fetched.includes(fresh));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
