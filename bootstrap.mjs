// bootstrap.mjs
import fs from "fs";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1) Embed your PUBLIC key here (safe to ship)
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAIOjl5HV040pq3b5dTcB/Y5izfiV40KJpniulK6j6zn4=                                        -----END PUBLIC KEY-----

function die(msg) {
  console.error(`[license] ${msg}`);
  process.exit(1);
}

function loadLicenseFile() {
  // Allow override via env var
  const p = process.env.HORUS_LICENSE_PATH
    ? path.resolve(process.env.HORUS_LICENSE_PATH)
    : path.join(__dirname, "license.json");

  if (!fs.existsSync(p)) die(`Missing license file at: ${p}`);
  const raw = fs.readFileSync(p, "utf8");
  let lic;
  try { lic = JSON.parse(raw); } catch { die("License file is not valid JSON."); }
  return lic;
}

function stableStringify(obj) {
  // Sort keys so signing/verification is deterministic
  const keys = Object.keys(obj).sort();
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return JSON.stringify(out);
}

function verifyLicense(lic) {
  const { signature, ...data } = lic;
  if (!signature) die("License missing 'signature'.");

  // Optional: enforce fields exist
  if (!data.licensee || !data.license_id) die("License missing licensee/license_id.");

  // Optional: enforce expiry (if you ever add it)
  if (data.expires) {
    const exp = new Date(data.expires).getTime();
    if (!Number.isFinite(exp)) die("Invalid expires date.");
    if (Date.now() > exp) die("License expired.");
  }

  const payload = stableStringify(data);

  const ok = crypto.verify(
    null,
    Buffer.from(payload, "utf8"),
    PUBLIC_KEY_PEM,
    Buffer.from(signature, "base64")
  );

  if (!ok) die("Invalid license signature.");
  console.log(`[license] OK: ${data.licensee} (${data.license_id})`);
}

// 2) Verify, then start the existing server unchanged
const lic = loadLicenseFile();
verifyLicense(lic);

// If server.js is ESM (it is), importing it will run it.
await import("./server.js");
