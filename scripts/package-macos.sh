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

TARGET="universal-apple-darwin"
APP_NAME="QuickNote"
EXPECTED_BUNDLE_ID="com.altair.quicknote"
VERSION="$(node -p "require('./package.json').version")"
SIGN_ID="${APPLE_SIGNING_IDENTITY:--}"
OUT_DIR="$ROOT_DIR/dist-release"

echo "Node: $(node -v) | npm: $(npm -v) | Rust: $(rustc --version) | Target: $TARGET | App: ${APP_NAME}.app | Version: $VERSION"

# 确认 Rust 已安装 arm64 与 x86_64 双目标
INSTALLED_TARGETS="$(rustup target list --installed)"
for req_t in aarch64-apple-darwin x86_64-apple-darwin; do
  if ! grep -qx "$req_t" <<<"$INSTALLED_TARGETS"; then
    echo "缺少 Rust 交叉编译目标：$req_t（请先执行 rustup target add $req_t）" >&2
    exit 1
  fi
done

npm run typecheck
npm run test:unit
cargo test --workspace --locked

mkdir -p "$OUT_DIR"
rm -rf "$OUT_DIR/FrostNote.app" "$OUT_DIR/${APP_NAME}.app" "$OUT_DIR"/*.dmg "$OUT_DIR"/*.zip "$OUT_DIR/update-manifest.json" "$OUT_DIR/SHA256SUMS.txt"

echo "==> [Target: $TARGET] 构建 Universal 通用版 ${APP_NAME}.app..."
npm run tauri build -- --target "$TARGET" --bundles app

APP_SRC="$ROOT_DIR/target/$TARGET/release/bundle/macos/${APP_NAME}.app"
if [ ! -d "$APP_SRC" ]; then
  echo "未找到构建产物：$APP_SRC" >&2
  exit 1
fi

INFO_PLIST="$APP_SRC/Contents/Info.plist"
ACTUAL_BUNDLE_ID="$(plutil -extract CFBundleIdentifier raw "$INFO_PLIST")"
ACTUAL_BUNDLE_NAME="$(plutil -extract CFBundleName raw "$INFO_PLIST")"
ACTUAL_LOCALIZED="$(plutil -extract LSHasLocalizedDisplayName raw "$INFO_PLIST")"

echo "==> 校验 Info.plist 核心元数据与双语本地化资源..."
echo "CFBundleIdentifier: $ACTUAL_BUNDLE_ID"
echo "CFBundleName: $ACTUAL_BUNDLE_NAME"
echo "LSHasLocalizedDisplayName: $ACTUAL_LOCALIZED"

if [ "$ACTUAL_BUNDLE_ID" != "$EXPECTED_BUNDLE_ID" ]; then
  echo "CFBundleIdentifier 不匹配：期望 $EXPECTED_BUNDLE_ID，实际 $ACTUAL_BUNDLE_ID" >&2
  exit 1
fi
if [ "$ACTUAL_BUNDLE_NAME" != "$APP_NAME" ]; then
  echo "CFBundleName 不匹配：期望 $APP_NAME，实际 $ACTUAL_BUNDLE_NAME" >&2
  exit 1
fi
if [ "$ACTUAL_LOCALIZED" != "true" ] && [ "$ACTUAL_LOCALIZED" != "1" ]; then
  echo "LSHasLocalizedDisplayName 未启用：实际 $ACTUAL_LOCALIZED" >&2
  exit 1
fi

ZH_STRINGS="$APP_SRC/Contents/Resources/zh-Hans.lproj/InfoPlist.strings"
EN_STRINGS="$APP_SRC/Contents/Resources/en.lproj/InfoPlist.strings"
for sfile in "$ZH_STRINGS" "$EN_STRINGS"; do
  if [ ! -f "$sfile" ]; then
    echo "缺少本地化文件：$sfile" >&2
    exit 1
  fi
  plutil -lint "$sfile"
done

echo "==> 递归扫描 ${APP_NAME}.app 内全部 Mach-O 文件并校验 Universal 双架构 (x86_64 + arm64)..."
MACH_O_COUNT=0
while IFS= read -r -d '' f; do
  if file -b "$f" | grep -q "Mach-O"; then
    ARCHS="$(lipo -archs "$f")"
    echo "  [Mach-O] ${f#"$APP_SRC"/}: $ARCHS"
    if ! grep -qw "x86_64" <<<"$ARCHS" || ! grep -qw "arm64" <<<"$ARCHS"; then
      echo "发现非 Universal Mach-O 文件：$f ($ARCHS)" >&2
      exit 1
    fi
    MACH_O_COUNT=$((MACH_O_COUNT + 1))
  fi
done < <(find "$APP_SRC" -type f -print0)

if [ "$MACH_O_COUNT" -eq 0 ]; then
  echo "未在 $APP_SRC 中扫描到任何 Mach-O 文件" >&2
  exit 1
fi
echo "共校验 $MACH_O_COUNT 个 Mach-O 文件，全部包含 x86_64 与 arm64。"

echo "==> 执行 macOS Bundle 级签名与严格校验..."
xattr -cr "$APP_SRC"
codesign --force --deep --sign "$SIGN_ID" "$APP_SRC"
codesign --verify --deep --strict --verbose=2 "$APP_SRC"

STAGE_DIR="$ROOT_DIR/target/dmg-stage-universal"
MNT_DIR="$ROOT_DIR/target/dmg-mnt-universal"
ZIP_VERIFY_DIR="$ROOT_DIR/target/zip-verify-universal"
DMG_NAME="${APP_NAME}-${VERSION}-universal.dmg"
ZIP_NAME="${APP_NAME}-${VERSION}-universal.zip"
DMG_OUT="$OUT_DIR/$DMG_NAME"
ZIP_OUT="$OUT_DIR/$ZIP_NAME"
MANIFEST_OUT="$OUT_DIR/update-manifest.json"
REPO_SLUG="${QUICKNOTE_REPO:-Altair-Codes/Quick-Note}"

rm -rf "$STAGE_DIR" "$MNT_DIR" "$ZIP_VERIFY_DIR"
mkdir -p "$STAGE_DIR" "$MNT_DIR" "$ZIP_VERIFY_DIR"

ditto "$APP_SRC" "$OUT_DIR/${APP_NAME}.app"
ditto "$APP_SRC" "$STAGE_DIR/${APP_NAME}.app"
ln -s /Applications "$STAGE_DIR/Applications"

echo "==> 生成并校验应用内更新 ZIP ($ZIP_NAME)..."
ditto -c -k --sequesterRsrc --keepParent "$APP_SRC" "$ZIP_OUT"
ditto -xk "$ZIP_OUT" "$ZIP_VERIFY_DIR"
codesign --verify --deep --strict --verbose=2 "$ZIP_VERIFY_DIR/${APP_NAME}.app"
rm -rf "$ZIP_VERIFY_DIR"

echo "==> 生成并校验 Universal DMG 安装镜像 ($DMG_NAME)..."
hdiutil create \
  -volname "${APP_NAME} ${VERSION}" \
  -srcfolder "$STAGE_DIR" \
  -ov \
  -format UDZO \
  "$DMG_OUT"
hdiutil verify "$DMG_OUT"

# 挂载只读复核镜像内部 .app 签名完好无损
hdiutil attach "$DMG_OUT" -nobrowse -readonly -mountpoint "$MNT_DIR"
codesign --verify --deep --strict --verbose=2 "$MNT_DIR/${APP_NAME}.app"
hdiutil detach "$MNT_DIR" -force
rm -rf "$STAGE_DIR" "$MNT_DIR"

ZIP_SHA256="$(shasum -a 256 "$ZIP_OUT" | awk '{print $1}')"
ZIP_BYTES="$(stat -f%z "$ZIP_OUT")"
PUBLISHED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
TAG="v${VERSION}"

python3 - <<PY
import json

manifest = {
    "schemaVersion": 1,
    "appName": "${APP_NAME}",
    "bundleIdentifier": "${EXPECTED_BUNDLE_ID}",
    "version": "${VERSION}",
    "tag": "${TAG}",
    "publishedAt": "${PUBLISHED_AT}",
    "minimumMacOS": "13.0",
    "releaseNotes": "QuickNote ${TAG}（macOS Universal 通用版）",
    "releaseUrl": "https://github.com/${REPO_SLUG}/releases/tag/${TAG}",
    "assets": {
        "universal": {
            "zipUrl": "https://github.com/${REPO_SLUG}/releases/download/${TAG}/${ZIP_NAME}",
            "dmgUrl": "https://github.com/${REPO_SLUG}/releases/download/${TAG}/${DMG_NAME}",
            "sha256": "${ZIP_SHA256}",
            "sizeBytes": int("${ZIP_BYTES}"),
        }
    },
}

with open("${MANIFEST_OUT}", "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)
    f.write("\n")
PY

(cd "$OUT_DIR" && shasum -a 256 *.dmg *.zip update-manifest.json > SHA256SUMS.txt)

echo "Universal 通用版打包、全量双架构校验、签名、更新清单与挂载复核通过，产物位于：$OUT_DIR"
ls -lh "$OUT_DIR"
