#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

# 优先选用本地 Node 22（若默认 PATH 指向旧版 nvm）
if [ -d "$HOME/.nvm/versions/node" ]; then
  NODE22_DIR="$(ls -d "$HOME/.nvm/versions/node"/v22.* 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$NODE22_DIR" ]; then
    export PATH="$NODE22_DIR/bin:$PATH"
  fi
fi

echo "Node: $(node -v) | npm: $(npm -v) | Rust: $(rustc --version)"

npm run typecheck
npm run test:unit
cargo test --workspace
npm run tauri build -- --bundles app,dmg

OUT_DIR="$ROOT_DIR/dist-release"
mkdir -p "$OUT_DIR"
rm -rf "$OUT_DIR/FrostNote.app" "$OUT_DIR"/*.dmg "$OUT_DIR/SHA256SUMS.txt"

APP_SRC="$ROOT_DIR/target/release/bundle/macos/FrostNote.app"
DMG_SRC="$(ls "$ROOT_DIR"/target/release/bundle/dmg/*.dmg 2>/dev/null | head -n 1 || true)"

if [ -d "$APP_SRC" ]; then
  cp -R "$APP_SRC" "$OUT_DIR/FrostNote.app"
fi
if [ -n "$DMG_SRC" ] && [ -f "$DMG_SRC" ]; then
  cp "$DMG_SRC" "$OUT_DIR/"
  (cd "$OUT_DIR" && shasum -a 256 *.dmg > SHA256SUMS.txt)
fi

echo "打包完成，产物位于：$OUT_DIR"
ls -la "$OUT_DIR"
