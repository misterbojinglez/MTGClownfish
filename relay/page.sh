#!/usr/bin/env bash
# The built client (client/dist) as the relay serves it, in relay/public. Cloudflare takes no file over 25 MiB, and the
# ONNX runtime behind Card Bling's depth is larger: it goes up zipped, and depthWorker.js unpacks it.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf public
cp -R ../client/dist public
rm -f public/clownfishlog.png  # the full-size source art, which no page shows
gzip -9 public/assets/ort-wasm-*.wasm
large=$(find public -type f -size +25600k)
[ -z "$large" ] || { echo "too large for Cloudflare: $large" >&2; exit 1; }
