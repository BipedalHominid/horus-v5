#!/usr/bin/env bash
set -euo pipefail

# Build + publish a per-customer turnkey zip, and also publish a "stable" zip name
# that your website can always link to (e.g. /downloads/horus-turnkey-v1.0.0.zip).
#
# Usage:
#   ./tools/build-customer-package.sh "Customer Name" [customer_id] [expires_yyyy-mm-dd]
#
# Example:
#   ./tools/build-customer-package.sh "Acme Corp" acme-001 2027-01-01
#
# Environment overrides (optional):
#   REPO_DIR, DIST_DIR, PRIVATE_KEY, PUBLIC_KEY_SRC, SIGNER, OUT_DIR, VERSION
#   PUBLISH_HOST, PUBLISH_DIR

REPO_DIR="${REPO_DIR:-$HOME/horus-v5}"
DIST_DIR="${DIST_DIR:-$REPO_DIR/dist}"

# Your private key stays OUTSIDE the repo
PRIVATE_KEY="${PRIVATE_KEY:-/home/ubu/horus-licensing/private_key.pem}"

# Ship only the public key
PUBLIC_KEY_SRC="${PUBLIC_KEY_SRC:-$REPO_DIR/public_key.pem}"

# Your existing license signer (expects env vars; writes license.json in CWD)
SIGNER="${SIGNER:-$REPO_DIR/tools/sign-license.mjs}"

# Local output dir on the build machine (CLX)
OUT_DIR="${OUT_DIR:-/var/www/html/downloads}"

# Version used for naming stable artifact
VERSION="${VERSION:-1.0.0}"

# Website server publish target (the system that serves https://www.surfacevector.com/)
PUBLISH_HOST="${PUBLISH_HOST:-tim@172.26.0.6}"

# IMPORTANT: Avoid "~" here; remote shells may not expand it reliably during ssh commands.
PUBLISH_DIR="${PUBLISH_DIR:-/home/tim/webservers/surfacevector/public/downloads}"

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 \"Customer Name\" [customer_id] [expires_yyyy-mm-dd]"
  exit 1
fi

CUSTOMER_NAME="$1"
CUSTOMER_ID="${2:-}"
EXPIRES="${3:-}"

slugify() {
  echo "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+|-+$//g'
}

CUSTOMER_SLUG="$(slugify "$CUSTOMER_NAME")"
STAMP="$(date +%Y%m%d_%H%M%S)"
PKG_DIRNAME="horus-turnkey-v${VERSION}-${CUSTOMER_SLUG}-${STAMP}"
WORKDIR="$(mktemp -d -t horus_pkg_XXXXXX)"

cleanup(){ rm -rf "$WORKDIR"; }
trap cleanup EXIT

cd "$REPO_DIR"

# Prechecks
[[ -d "$DIST_DIR" ]] || { echo "❌ Missing dist: $DIST_DIR"; exit 1; }
[[ -f "$SIGNER" ]] || { echo "❌ Missing signer: $SIGNER"; exit 1; }
[[ -f "$PRIVATE_KEY" ]] || { echo "❌ Missing private key: $PRIVATE_KEY"; exit 1; }
[[ -f "$PUBLIC_KEY_SRC" ]] || { echo "❌ Missing public key: $PUBLIC_KEY_SRC"; exit 1; }

for f in install.sh start.sh server.js package.json package-lock.json bootstrap.mjs; do
  [[ -f "$DIST_DIR/$f" ]] || { echo "❌ Missing dist/$f"; exit 1; }
done
[[ -d "$DIST_DIR/public" ]] || { echo "❌ Missing dist/public/"; exit 1; }
[[ -d "$DIST_DIR/config" ]]  || { echo "❌ Missing dist/config/"; exit 1; }
[[ -d "$DIST_DIR/horus" ]]   || { echo "❌ Missing dist/horus/"; exit 1; }

mkdir -p "$OUT_DIR"

echo "==> Staging dist into temp package..."
rsync -a --delete \
  --exclude '*.pem' \
  --exclude 'license.json' \
  --exclude 'license.template.json' \
  "$DIST_DIR"/ "$WORKDIR/$PKG_DIRNAME/"

# Add LICENSE if present
if [[ -f "$REPO_DIR/LICENSE" ]]; then
  cp -f "$REPO_DIR/LICENSE" "$WORKDIR/$PKG_DIRNAME/LICENSE"
elif [[ -f "$DIST_DIR/LICENSE" ]]; then
  cp -f "$DIST_DIR/LICENSE" "$WORKDIR/$PKG_DIRNAME/LICENSE"
fi

# Add public key (needed for runtime verify)
cp -f "$PUBLIC_KEY_SRC" "$WORKDIR/$PKG_DIRNAME/public_key.pem"

echo "==> Generating fresh license.json for: $CUSTOMER_NAME"
LICENSE_OUT="$WORKDIR/$PKG_DIRNAME/license.json"

(
  cd "$WORKDIR/$PKG_DIRNAME"

  PRIVATE_KEY_PATH="$PRIVATE_KEY" \
  LICENSEE="$CUSTOMER_NAME" \
  LICENSE_ID="${CUSTOMER_ID:-HRS-${CUSTOMER_SLUG}-${STAMP}}" \
  EXPIRES="${EXPIRES:-}" \
  FEATURES="turnkey" \
  OUT_PATH="license.json" \
  node "$SIGNER"
)

[[ -s "$LICENSE_OUT" ]] || { echo "❌ license.json not created or empty."; exit 1; }

echo "==> Zipping..."
ARCHIVE_ZIP="$OUT_DIR/${PKG_DIRNAME}.zip"
STABLE_ZIP="$OUT_DIR/horus-turnkey-v${VERSION}.zip"   # matches your website button

(
  cd "$WORKDIR/$PKG_DIRNAME"
  zip -qr "$ARCHIVE_ZIP" .
)

# Publish/overwrite the stable name your website serves
cp -f "$ARCHIVE_ZIP" "$STABLE_ZIP"

echo "==> Verifying (stable local)..."
unzip -l "$STABLE_ZIP" | head -n 35

echo "==> Publishing stable zip to website server..."
# Ensure the remote directory exists before uploading (prevents cd failures in verification).
ssh "$PUBLISH_HOST" "mkdir -p \"$PUBLISH_DIR\""
scp "$STABLE_ZIP" "$PUBLISH_HOST:$PUBLISH_DIR/"

echo "==> Verifying (remote)..."
ssh "$PUBLISH_HOST" "set -e; cd \"$PUBLISH_DIR\"; ls -lh \"horus-turnkey-v${VERSION}.zip\"; unzip -l \"horus-turnkey-v${VERSION}.zip\" | head -n 20"

echo ""
echo "✅ Built customer package (archive):"
echo "   $ARCHIVE_ZIP"
echo "✅ Published stable package (local):"
echo "   $STABLE_ZIP"
echo "✅ Published stable package (remote):"
echo "   $PUBLISH_HOST:$PUBLISH_DIR/horus-turnkey-v${VERSION}.zip"
echo "✅ Download URL (stable):"
echo "   /downloads/horus-turnkey-v${VERSION}.zip"
echo "✅ Download URL (archive):"
echo "   /downloads/${PKG_DIRNAME}.zip"
