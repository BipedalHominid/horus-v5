import fs from "fs";
import crypto from "crypto";

const privateKeyPath = process.env.PRIVATE_KEY_PATH;
if (!privateKeyPath) {
  console.error("ERROR: PRIVATE_KEY_PATH is not set.");
  process.exit(1);
}

const privateKey = fs.readFileSync(privateKeyPath, "utf8");

// Inputs (via env)
const LICENSE_ID = process.env.LICENSE_ID || "HRS-UNSET";
const LICENSEE = process.env.LICENSEE || "Unknown";
const EXPIRES = process.env.EXPIRES || null;
const FEATURES = (process.env.FEATURES || "turnkey")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean);

// Output path (relative to cwd by default)
const OUT_PATH = process.env.OUT_PATH || "license.json";

const license = {
  license_id: LICENSE_ID,
  licensee: LICENSEE,
  issued: new Date().toISOString(),
  expires: EXPIRES,
  features: FEATURES
};

function stableStringify(obj) {
  const keys = Object.keys(obj).sort();
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return JSON.stringify(out);
}

const payload = stableStringify(license);

const signature = crypto.sign(
  null,
  Buffer.from(payload, "utf8"),
  privateKey
);

license.signature = signature.toString("base64");

fs.writeFileSync(OUT_PATH, JSON.stringify(license, null, 2));
console.log(`License generated: ${OUT_PATH}`);
