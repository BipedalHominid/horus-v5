import fs from "fs";
import crypto from "crypto";

const privateKey = fs.readFileSync(
  process.env.PRIVATE_KEY_PATH,
  "utf8"
);

const license = {
  license_id: "HRS-TEST-001",
  licensee: "Test Customer",
  issued: new Date().toISOString(),
  expires: null,
  features: ["turnkey"]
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

fs.writeFileSync(
  "license.json",
  JSON.stringify(license, null, 2)
);

console.log("License generated.");
