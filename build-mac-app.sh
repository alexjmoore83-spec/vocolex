#!/bin/bash
# Build Vocolex as a standalone macOS app

set -e

echo "🎵 Vocolex - Building macOS App"
echo "================================="

cd "$(dirname "$0")"

# Check dependencies
if ! command -v npm &> /dev/null; then
    echo "❌ npm not found. Please install Node.js."
    exit 1
fi

if ! command -v python3 &> /dev/null; then
    echo "❌ python3 not found. Please install Python 3."
    exit 1
fi

echo "✓ Building web..."
npm run build:web

echo "✓ Compiling Electron..."
npx tsc -p tsconfig.electron.json

echo "✓ Building macOS app bundle..."
npm run dist:mac

echo ""
echo "================================="
echo "✓ Build complete!"
echo ""
echo "The macOS app bundle is ready at:"
echo "  dist/mac-arm64/Vocolex.app"
echo ""
echo "To create a distributable zip:"
echo "  ditto -c -k --sequesterRsrc --keepParent \\"
echo "    dist/mac-arm64/Vocolex.app dist/Vocolex-1.2.0-arm64-mac.zip"
echo ""
echo "To install locally:"
echo "  1. cp -R dist/mac-arm64/Vocolex.app /Applications/"
echo "  2. xattr -cr /Applications/Vocolex.app   (clears quarantine)"
echo "  3. codesign --force --deep --sign - /Applications/Vocolex.app"
echo "  4. Launch Vocolex from Applications"
