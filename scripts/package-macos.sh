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

REQ_TARGET="${1:-all}"
VERSION="$(node -p "require('./package.json').version")"
SIGN_ID="${APPLE_SIGNING_IDENTITY:--}"
OUT_DIR="$ROOT_DIR/dist-release"

if [ "$REQ_TARGET" = "all" ]; then
  TARGETS=("aarch64-apple-darwin" "x86_64-apple-darwin")
else
  TARGETS=("$REQ_TARGET")
fi

echo "Node: $(node -v) | npm: $(npm -v) | Rust: $(rustc --version) | Targets: ${TARGETS[*]} | Version: $VERSION"

npm run typecheck
npm run test:unit
cargo test --workspace

mkdir -p "$OUT_DIR"
rm -rf "$OUT_DIR/FrostNote.app" "$OUT_DIR"/*.dmg "$OUT_DIR/SHA256SUMS.txt"

build_one_target() {
  local TARGET="$1"
  local ARCH_LABEL="aarch64"
  if [ "$TARGET" = "universal-apple-darwin" ]; then
    ARCH_LABEL="universal"
  elif [ "$TARGET" = "x86_64-apple-darwin" ]; then
    ARCH_LABEL="x64"
  fi

  echo "==> [Target: $TARGET ($ARCH_LABEL)] 构建 FrostNote.app..."
  npm run tauri build -- --target "$TARGET" --bundles app

  local APP_SRC="$ROOT_DIR/target/$TARGET/release/bundle/macos/FrostNote.app"
  if [ ! -d "$APP_SRC" ]; then
    echo "未找到构建产物：$APP_SRC" >&2
    exit 1
  fi

  echo "==> [Target: $TARGET] 执行 macOS Bundle 级签名与严格校验..."
  xattr -cr "$APP_SRC"
  codesign --force --deep --sign "$SIGN_ID" "$APP_SRC"
  codesign --verify --deep --strict --verbose=2 "$APP_SRC"
  lipo -info "$APP_SRC/Contents/MacOS/frostnote"
  echo "CFBundleIdentifier: $(plutil -extract CFBundleIdentifier raw "$APP_SRC/Contents/Info.plist")"

  local STAGE_DIR="$ROOT_DIR/target/dmg-stage-$ARCH_LABEL"
  local MNT_DIR="$ROOT_DIR/target/dmg-mnt-$ARCH_LABEL"
  local DMG_NAME="FrostNote_${VERSION}_${ARCH_LABEL}.dmg"
  local DMG_OUT="$OUT_DIR/$DMG_NAME"

  rm -rf "$STAGE_DIR" "$MNT_DIR"
  mkdir -p "$STAGE_DIR" "$MNT_DIR"

  if [ "$TARGET" = "aarch64-apple-darwin" ] || [ "${#TARGETS[@]}" -eq 1 ]; then
    rm -rf "$OUT_DIR/FrostNote.app"
    ditto "$APP_SRC" "$OUT_DIR/FrostNote.app"
  fi
  ditto "$APP_SRC" "$STAGE_DIR/FrostNote.app"
  ln -s /Applications "$STAGE_DIR/Applications"

  echo "==> [Target: $TARGET] 生成并校验 DMG 安装镜像 ($DMG_NAME)..."
  hdiutil create \
    -volname "FrostNote ${VERSION} (${ARCH_LABEL})" \
    -srcfolder "$STAGE_DIR" \
    -ov \
    -format UDZO \
    "$DMG_OUT"
  hdiutil verify "$DMG_OUT"

  # 挂载只读复核镜像内部 .app 签名完好无损
  hdiutil attach "$DMG_OUT" -nobrowse -readonly -mountpoint "$MNT_DIR"
  codesign --verify --deep --strict --verbose=2 "$MNT_DIR/FrostNote.app"
  hdiutil detach "$MNT_DIR" -force
  rm -rf "$STAGE_DIR" "$MNT_DIR"
}

for t in "${TARGETS[@]}"; do
  build_one_target "$t"
done

(cd "$OUT_DIR" && shasum -a 256 *.dmg > SHA256SUMS.txt)

echo "全部目标打包、签名与挂载复核通过，产物位于：$OUT_DIR"
ls -lh "$OUT_DIR"
