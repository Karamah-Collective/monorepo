#!/usr/bin/env node

/**
 * Copy Google link-preview images into the MEDIA R2 bucket.
 *
 * Production Pages is rate-limited by Google. This runner fetches from a
 * normal network, validates the image bytes, and stores them at
 * place-previews/{placeId}. /api/place-preview serves that object and only
 * asks Google again after the stored copy is 30 days old.
 */
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  fetchGooglePreview,
  fetchGooglePreviewBytes,
  isValidGooglePreviewUrl,
} from "../functions/_google-preview.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WRANGLER = path.join(REPO_ROOT, "node_modules/wrangler/bin/wrangler.js");
const DATABASE = "halal-finder-db";
const BUCKET = "manarah-media";
const ACCOUNT_ID = "4679b2bc7d254ccaf8243a3c727148f9";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const DELAY_MS = 2500;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    args[key] = next && !next.startsWith("--") ? next : true;
    if (args[key] !== true) i += 1;
  }
  return args;
}

function readToken() {
  if (process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_DB_BACKUP_API_TOKEN) {
    return process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_DB_BACKUP_API_TOKEN;
  }
  for (const file of [path.join(REPO_ROOT, "Maps", ".dev.vars"), path.join(REPO_ROOT, "Maps_archived", ".dev.vars")]) {
    try {
      for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
        const match = line.match(/^\s*(CLOUDFLARE_API_TOKEN|CLOUDFLARE_DB_BACKUP_API_TOKEN)\s*=\s*(.*)\s*$/);
        if (match) return match[2].trim().replace(/^(["'])(.*)\1$/, "$2");
      }
    } catch { /* optional */ }
  }
  return "";
}

function parseJson(value, label) {
  try { return JSON.parse(value); }
  catch (error) { throw new Error(`${label} is not valid JSON: ${error.message}`); }
}

function extractRows(value) {
  if (Array.isArray(value)) {
    const result = value.find((item) => Array.isArray(item?.results));
    if (result) return result.results;
    if (value.every((item) => item && typeof item === "object" && "id" in item)) return value;
  }
  if (Array.isArray(value?.results)) return value.results;
  if (Array.isArray(value?.result)) return extractRows(value.result);
  throw new Error("D1 did not return rows.");
}

function readInfo(value) {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function runWrangler(args, { token, json = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WRANGLER, ...args], {
      cwd: path.join(REPO_ROOT, "Maps"),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || ACCOUNT_ID,
        ...(token ? { CLOUDFLARE_API_TOKEN: token } : {}),
      },
    });
    let output = "";
    let error = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { error += chunk; });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code) return reject(new Error(error || output || `Wrangler failed: ${args.join(" ")}`));
      if (!json) return resolve(output);
      try { resolve(parseJson(output, "Wrangler output")); }
      catch (parseError) { reject(new Error(`${parseError.message}\n${output}`)); }
    });
  });
}

function extensionFor(contentType) {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

async function upload(token, id, mapsUrl, image, filePath) {
  await fs.writeFile(filePath, image.bytes);
  await runWrangler([
    "r2", "object", "put", `${BUCKET}/place-previews/${id.toLowerCase()}`,
    "--file", filePath,
    "--content-type", image.contentType,
    "--remote",
    "--force",
  ], { token });
  return { id, bytes: image.bytes.length, contentType: image.contentType, extension: extensionFor(image.contentType), mapsUrl };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const limit = Math.max(1, Number(args.limit) || 40);
  const onlyMissing = args["only-missing"] !== "false";
  const progressPath = String(args.progress || path.join(os.tmpdir(), "manarah-preview-r2-progress.txt"));
  const token = readToken();
  if (!token) throw new Error("Set CLOUDFLARE_API_TOKEN or CLOUDFLARE_DB_BACKUP_API_TOKEN.");

  const places = extractRows(await runWrangler([
    "d1", "execute", DATABASE, "--remote", "--json", "--yes",
    "--command", "SELECT id, name, disabled, google_info FROM places",
  ], { token, json: true }));
  const links = extractRows(await runWrangler([
    "d1", "execute", DATABASE, "--remote", "--json", "--yes",
    "--command", "SELECT app_place_id, maps_link FROM new_places WHERE app_place_id != '' AND maps_link != '' ORDER BY id",
  ], { token, json: true }));
  const linkById = new Map(links.map((row) => [String(row.app_place_id || ""), String(row.maps_link || "")]));
  const done = new Set();
  try {
    for (const line of (await fs.readFile(progressPath, "utf8")).split(/\r?\n/)) {
      if (/^[a-z0-9]{6}$/i.test(line.trim())) done.add(line.trim().toLowerCase());
    }
  } catch { /* first run */ }
  const now = Date.now();
  const candidates = places
    .map((row) => {
      const info = readInfo(row.google_info);
      const mapsUrl = info.previewMapsUrl || info.mapsUrl || linkById.get(String(row.id || "")) || "";
      const storedAt = Date.parse(info.previewR2StoredAt || "");
      const fresh = done.has(String(row.id || "").toLowerCase()) || (Number.isFinite(storedAt) && now - storedAt < MAX_AGE_MS);
      if (Number(row.disabled) === 1 || !mapsUrl || (onlyMissing && fresh)) return null;
      return { id: String(row.id), name: String(row.name || ""), mapsUrl, imageUrl: info.previewImageUrl || "", fresh };
    })
    .filter(Boolean)
    .slice(0, limit);

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "manarah-preview-r2-"));
  const summary = { candidates: candidates.length, stored: [], failed: [], stoppedOnRateLimit: false };
  try {
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      let image = isValidGooglePreviewUrl(candidate.imageUrl) ? await fetchGooglePreviewBytes(candidate.imageUrl) : null;
      if (!image?.ok) {
        const preview = await fetchGooglePreview(candidate.mapsUrl);
        image = preview.imageUrl ? await fetchGooglePreviewBytes(preview.imageUrl) : null;
        if (!image?.ok && preview.status === 429) {
          summary.stoppedOnRateLimit = true;
          summary.failed.push({ id: candidate.id, name: candidate.name, status: 429 });
          break;
        }
      }
      if (!image?.ok) {
        summary.failed.push({ id: candidate.id, name: candidate.name, status: image?.status || 0 });
      } else {
        const stored = await upload(token, candidate.id, candidate.mapsUrl, image, path.join(tempDir, `${candidate.id}.img`));
        summary.stored.push({ id: stored.id, name: candidate.name, bytes: stored.bytes });
        await fs.appendFile(progressPath, `${candidate.id.toLowerCase()}\n`);
        console.info(`[preview r2] stored ${candidate.id} ${candidate.name} (${stored.bytes} bytes)`);
      }
      if (index < candidates.length - 1) await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    }
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
  console.info(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(`[preview r2] ${error.message}`);
  process.exitCode = 1;
});
