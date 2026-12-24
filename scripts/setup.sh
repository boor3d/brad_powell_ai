#!/usr/bin/env bash
# Downloads the LaTeX engine (Tectonic) into .tools/. Nothing is installed system-wide.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=0.17.0
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)  T=aarch64-apple-darwin; SHA=a3f1cac7c5678f01661a92212f58480ae3b0634115d880dbc59e2953ded45667 ;;
  Darwin-x86_64) T=x86_64-apple-darwin;  SHA=7c90ef5b6ddb1eb1937e4337add5237b79338e4b9676459fa91187d24d6cdf80 ;;
  *) echo "No pinned Tectonic build for this machine. Install tectonic yourself and put it on PATH."; exit 1 ;;
esac
if [ -x .tools/tectonic ]; then echo "Tectonic is already set up."; exit 0; fi
mkdir -p .tools
F=.tools/tectonic.tar.gz
curl -fL --progress-bar -o "$F" "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/tectonic-${VERSION}-${T}.tar.gz"
echo "$SHA  $F" | shasum -a 256 -c - || { rm -f "$F"; echo "Checksum mismatch, download removed."; exit 1; }
tar -xzf "$F" -C .tools tectonic && rm "$F"
.tools/tectonic --version
