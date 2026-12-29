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

TARGET="${1:-aarch64-apple-darwin}"
VERSION="$(node -p "require('./package.json').version")"
ARCH_LABEL="aarch64"
if [ "$TARGET" = "universal-apple-darwin" ]; then
  ARCH_LABEL="universal"
elif [ "$TARGET" = "x86_64-apple-darwin" ]; then
  ARCH_LABEL="x64"
fi

echo "Node: $(node -v) | npm: $(npm -v) | Rust: $(rustc --version) | Target: $TARGET | Version: $VERSION"

npm run typecheck
npm run test:unit
cargo test --workspace
npm run tauri build -- --target "$TARGET" --bundles app

APP_SRC="$ROOT_DIR/target/$TARGET/release/bundle/macos/FrostNote.app"
if [ ! -d "$APP_SRC" ]; then
  echo "未找到构建产物：$APP_SRC" >&2
  exit 1
fi

echo "==> 执行 macOS Bundle 级签名与严格校验..."
xattr -cr "$APP_SRC"
SIGN_ID="${APPLE_SIGNING_IDENTITY:--}"
codesign --force --deep --sign "$SIGN_ID" "$APP_SRC"
codesign --verify --deep --strict --verbose=2 "$APP_SRC"
lipo -info "$APP_SRC/Contents/MacOS/frostnote"

OUT_DIR="$ROOT_DIR/dist-release"
STAGE_DIR="$ROOT_DIR/target/dmg-stage-$ARCH_LABEL"
DMG_NAME="FrostNote_${VERSION}_${ARCH_LABEL}.dmg"
DMG_OUT="$OUT_DIR/$DMG_NAME"

mkdir -p "$OUT_DIR"
rm -rf "$STAGE_DIR" "$OUT_DIR/FrostNote.app" "$OUT_DIR"/*.dmg "$OUT_DIR/SHA256SUMS.txt"
mkdir -p "$STAGE_DIR"

ditto "$APP_SRC" "$OUT_DIR/FrostNote.app"
ditto "$APP_SRC" "$STAGE_DIR/FrostNote.app"
ln -s /Applications "$STAGE_DIR/Applications"

echo "==> 生成并校验 DMG 安装镜像 ($DMG_NAME)..."
hdiutil create \
  -volname "FrostNote ${VERSION}" \
  -srcfolder "$STAGE_DIR" \
  -ov \
  -format UDZO \
  "$DMG_OUT"
hdiutil verify "$DMG_OUT"
rm -rf "$STAGE_DIR"

(cd "$OUT_DIR" && shasum -a 256 *.dmg > SHA256SUMS.txt)

echo "打包与签名校验全部通过，产物位于：$OUT_DIR"
ls -lh "$OUT_DIR"
