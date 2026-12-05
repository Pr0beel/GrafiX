#!/bin/sh

set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
MACOS_DIR="$PROJECT_DIR/macos"
OUTPUT_DIR="$MACOS_DIR/build"
DERIVED_DIR="$MACOS_DIR/.derivedData"

XCODEBUILD=$(command -v xcodebuild || true)
if [ -z "$XCODEBUILD" ] || ! "$XCODEBUILD" -version >/dev/null 2>&1; then
  XCODEBUILD=""
  for candidate in \
    "/Applications/Xcode.app" \
    "/Applications/Xcode-beta.app" \
    "$HOME/Applications/Xcode.app" \
    "$HOME/Applications/Xcode-beta.app" \
    "$HOME"/Downloads/Xcode*.app
  do
    tool="$candidate/Contents/Developer/usr/bin/xcodebuild"
    if [ -x "$tool" ]; then
      XCODEBUILD="$tool"
      break
    fi
  done
fi

if [ -z "$XCODEBUILD" ]; then
  echo "Полный Xcode не найден. Установите Xcode или укажите его через xcode-select." >&2
  exit 1
fi

cd "$PROJECT_DIR"
# One version for every build: package.json. The release tag must be v<version>.
VERSION=$(sed -n 's/^  "version": "\([0-9][0-9.]*\)",*$/\1/p' package.json | head -n 1)
if [ -z "$VERSION" ]; then
  echo "Не удалось прочитать версию из package.json." >&2
  exit 1
fi
if [ "${OPENHAND_SKIP_WEB_BUILD:-0}" != "1" ]; then
  npm run macos:sync
fi
mkdir -p "$OUTPUT_DIR"

"$XCODEBUILD" \
  -project "$MACOS_DIR/openhand.xcodeproj" \
  -scheme openhand \
  -configuration Release \
  -derivedDataPath "$DERIVED_DIR" \
  CONFIGURATION_BUILD_DIR="$OUTPUT_DIR" \
  ARCHS="arm64 x86_64" \
  ONLY_ACTIVE_ARCH=NO \
  CODE_SIGNING_ALLOWED=NO \
  MARKETING_VERSION="$VERSION" \
  build

/usr/bin/codesign --force --deep --sign - "$OUTPUT_DIR/OpenHand.app"
/usr/bin/codesign --verify --deep --strict "$OUTPUT_DIR/OpenHand.app"

# The in-app updater downloads this archive from the GitHub release.
ARCHIVE="$OUTPUT_DIR/OpenHand-macos.zip"
rm -f "$ARCHIVE"
/usr/bin/ditto -c -k --keepParent "$OUTPUT_DIR/OpenHand.app" "$ARCHIVE"

echo "Готово: $OUTPUT_DIR/OpenHand.app (версия $VERSION, тег релиза v$VERSION)"
echo "Загрузите $ARCHIVE в релиз GitHub, чтобы приложение нашло обновление."
