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
echo "The macOS app is ready at:"
echo "  dist/Vocolex-*.dmg"
echo ""
echo "To install:"
echo "  1. Open the .dmg file"
echo "  2. Drag Vocolex.app to Applications"
echo "  3. Launch from Applications folder"
