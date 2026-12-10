#!/usr/bin/env bash
set -euo pipefail

# Compiles the Linux Rust binary of pes-viewer and packages it into an AppImage
# with an embroidery-style icon.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

APP_NAME="pes-viewer"
DISPLAY_NAME="Pes viewer 1.3"
VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -n1)"
VERSION="${VERSION:-1.3.0}"

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64)
    APPIMAGE_ARCH="x86_64"
    ;;
  aarch64|arm64)
    APPIMAGE_ARCH="aarch64"
    ;;
  *)
    echo "Unsupported architecture: $ARCH" >&2
    exit 1
    ;;
esac

if ! command -v cargo >/dev/null 2>&1; then
  echo "Error: 'cargo' (Rust toolchain) is not installed." >&2
  exit 1
fi

echo "==> Building release binary with Cargo..."
cargo build --release

BIN_PATH="$ROOT_DIR/target/release/$APP_NAME"
if [[ ! -f "$BIN_PATH" ]]; then
  echo "Error: compiled binary not found at $BIN_PATH" >&2
  exit 1
fi

BUILD_DIR="$ROOT_DIR/target/appimage"
APPDIR="$BUILD_DIR/${APP_NAME}.AppDir"
rm -rf "$APPDIR"
mkdir -p \
  "$APPDIR/usr/bin" \
  "$APPDIR/usr/share/applications" \
  "$APPDIR/usr/share/icons/hicolor/scalable/apps" \
  "$APPDIR/usr/share/icons/hicolor/256x256/apps"

cp "$BIN_PATH" "$APPDIR/usr/bin/$APP_NAME"
chmod +x "$APPDIR/usr/bin/$APP_NAME"

# Create or copy the embroidery-style SVG icon
ICON_SVG="$APPDIR/usr/share/icons/hicolor/scalable/apps/${APP_NAME}.svg"
if [[ -f "$ROOT_DIR/assets/${APP_NAME}.svg" ]]; then
  cp "$ROOT_DIR/assets/${APP_NAME}.svg" "$ICON_SVG"
else
  cat > "$ICON_SVG" <<'EOF'
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="fabric" cx="50%" cy="45%" r="55%">
      <stop offset="0%" stop-color="#2a3242"/>
      <stop offset="100%" stop-color="#191f2a"/>
    </radialGradient>
    <linearGradient id="hoopWood" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#e2b478"/>
      <stop offset="50%" stop-color="#c68d4b"/>
      <stop offset="100%" stop-color="#96622c"/>
    </linearGradient>
    <linearGradient id="brass" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#b58d3d"/>
      <stop offset="50%" stop-color="#f5d982"/>
      <stop offset="100%" stop-color="#9c752b"/>
    </linearGradient>
    <linearGradient id="steel" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="50%" stop-color="#c6d0dc"/>
      <stop offset="100%" stop-color="#7d8a99"/>
    </linearGradient>
  </defs>
  <rect x="114" y="14" width="28" height="20" rx="4" fill="url(#brass)" stroke="#5c4314" stroke-width="2"/>
  <rect x="92" y="20" width="72" height="8" rx="3" fill="url(#brass)" stroke="#5c4314" stroke-width="2"/>
  <rect x="86" y="18" width="10" height="12" rx="2" fill="url(#brass)" stroke="#5c4314" stroke-width="2"/>
  <rect x="160" y="18" width="10" height="12" rx="2" fill="url(#brass)" stroke="#5c4314" stroke-width="2"/>
  <circle cx="128" cy="136" r="102" fill="url(#hoopWood)" stroke="#6d431b" stroke-width="3"/>
  <circle cx="128" cy="136" r="88" fill="url(#fabric)" stroke="#7a4c20" stroke-width="4"/>
  <path d="M128 192 Q128 158 128 134" fill="none" stroke="#37a923" stroke-width="6" stroke-linecap="round" stroke-dasharray="10 5"/>
  <path d="M128 176 Q100 168 88 148 Q112 152 128 176 Z" fill="#00934c" stroke="#6bd38a" stroke-width="3" stroke-dasharray="7 4"/>
  <path d="M128 176 Q156 168 168 148 Q144 152 128 176 Z" fill="#00934c" stroke="#6bd38a" stroke-width="3" stroke-dasharray="7 4"/>
  <path d="M128 124 C106 94 114 68 128 68 C142 68 150 94 128 124 Z" fill="#ec0000" stroke="#ff7a7a" stroke-width="3" stroke-dasharray="8 4"/>
  <path d="M128 124 C158 102 184 110 184 124 C184 138 158 146 128 124 Z" fill="#ff6805" stroke="#ffbd42" stroke-width="3" stroke-dasharray="8 4"/>
  <path d="M128 124 C150 154 142 180 128 180 C114 180 106 154 128 124 Z" fill="#ec0000" stroke="#ff7a7a" stroke-width="3" stroke-dasharray="8 4"/>
  <path d="M128 124 C98 146 72 138 72 124 C72 110 98 102 128 124 Z" fill="#ff6805" stroke="#ffbd42" stroke-width="3" stroke-dasharray="8 4"/>
  <circle cx="128" cy="124" r="15" fill="#ffe600" stroke="#fff06c" stroke-width="3" stroke-dasharray="5 3"/>
  <path d="M196 58 C222 44 238 82 214 106 C194 126 226 154 202 178" fill="none" stroke="#3ca0ff" stroke-width="4.5" stroke-linecap="round"/>
  <g transform="translate(168, 86) rotate(-42)">
    <path d="M-36 -3.5 L34 -2.2 L46 0 L34 2.2 L-36 3.5 Z" fill="url(#steel)" stroke="#4c5663" stroke-width="1.4"/>
    <ellipse cx="-24" cy="0" rx="6.5" ry="1.4" fill="#191f2a"/>
  </g>
</svg>
EOF
fi

cp "$ICON_SVG" "$APPDIR/${APP_NAME}.svg"

# Rasterize 256x256 PNG icon for maximum AppImage / desktop environment compatibility
ICON_PNG="$APPDIR/usr/share/icons/hicolor/256x256/apps/${APP_NAME}.png"
if command -v rsvg-convert >/dev/null 2>&1; then
  rsvg-convert -w 256 -h 256 "$ICON_SVG" -o "$ICON_PNG"
elif command -v inkscape >/dev/null 2>&1; then
  inkscape "$ICON_SVG" --export-type=png --export-filename="$ICON_PNG" -w 256 -h 256 >/dev/null 2>&1
elif command -v magick >/dev/null 2>&1; then
  magick -background none "$ICON_SVG" -resize 256x256 "$ICON_PNG"
elif command -v convert >/dev/null 2>&1; then
  convert -background none "$ICON_SVG" -resize 256x256 "$ICON_PNG"
elif command -v python3 >/dev/null 2>&1 && python3 -c "import cairosvg" >/dev/null 2>&1; then
  python3 -c "import cairosvg; cairosvg.svg2png(url='$ICON_SVG', write_to='$ICON_PNG', output_width=256, output_height=256)"
fi

if [[ -f "$ICON_PNG" ]]; then
  cp "$ICON_PNG" "$APPDIR/${APP_NAME}.png"
  cp "$ICON_PNG" "$APPDIR/.DirIcon"
else
  echo "Warning: no SVG->PNG converter found (rsvg-convert, inkscape, magick, convert, cairosvg); using SVG icon only."
  cp "$ICON_SVG" "$APPDIR/.DirIcon"
fi

# Desktop entry
DESKTOP_FILE="$APPDIR/${APP_NAME}.desktop"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=${DISPLAY_NAME}
Comment=Brother PES embroidery viewer, layer composer, vectorizer and PR680W optimizer
Exec=${APP_NAME} %F
Icon=${APP_NAME}
Categories=Graphics;Viewer;
MimeType=image/svg+xml;image/png;application/x-pes;
Terminal=false
EOF
cp "$DESKTOP_FILE" "$APPDIR/usr/share/applications/${APP_NAME}.desktop"

# AppRun entrypoint
cat > "$APPDIR/AppRun" <<'EOF'
#!/usr/bin/env bash
HERE="$(dirname "$(readlink -f "${0}")")"
export PATH="${HERE}/usr/bin:${PATH}"
exec "${HERE}/usr/bin/pes-viewer" "$@"
EOF
chmod +x "$APPDIR/AppRun"

# Locate or download appimagetool
APPIMAGETOOL="${APPIMAGETOOL:-}"
if [[ -z "$APPIMAGETOOL" ]]; then
  if command -v appimagetool >/dev/null 2>&1; then
    APPIMAGETOOL="$(command -v appimagetool)"
  else
    APPIMAGETOOL="$BUILD_DIR/appimagetool-${APPIMAGE_ARCH}.AppImage"
    if [[ ! -x "$APPIMAGETOOL" ]]; then
      echo "==> Downloading appimagetool (${APPIMAGE_ARCH})..."
      URL="https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-${APPIMAGE_ARCH}.AppImage"
      if command -v curl >/dev/null 2>&1; then
        curl -fL "$URL" -o "$APPIMAGETOOL"
      elif command -v wget >/dev/null 2>&1; then
        wget -O "$APPIMAGETOOL" "$URL"
      else
        echo "Error: curl or wget is required to download appimagetool." >&2
        exit 1
      fi
      chmod +x "$APPIMAGETOOL"
    fi
  fi
fi

OUT_APPIMAGE="$ROOT_DIR/Pes_viewer-${VERSION}-${APPIMAGE_ARCH}.AppImage"
echo "==> Packaging AppImage -> $OUT_APPIMAGE"

# Extract appimagetool if FUSE is unavailable (e.g. inside containers/CI)
if ARCH="$APPIMAGE_ARCH" "$APPIMAGETOOL" "$APPDIR" "$OUT_APPIMAGE" 2>/dev/null; then
  :
else
  echo "==> Retrying appimagetool with --appimage-extract-and-run..."
  ARCH="$APPIMAGE_ARCH" APPIMAGE_EXTRACT_AND_RUN=1 "$APPIMAGETOOL" "$APPDIR" "$OUT_APPIMAGE"
fi

chmod +x "$OUT_APPIMAGE"
echo "==> Done: $OUT_APPIMAGE"
