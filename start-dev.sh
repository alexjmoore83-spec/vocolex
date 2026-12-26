#!/bin/bash
# Development mode: run React dev server + Electron together

set -e

echo "🎵 Vocolex - Development Mode"
echo "================================"

# Make sure we're in the right directory
cd "$(dirname "$0")"

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
    cd web && npm install && cd ..
fi

# Build web assets first
echo "Building web assets..."
npm run build:web

# Compile Electron TypeScript
echo "Compiling Electron..."
npx tsc -p tsconfig.electron.json

# Start React dev server in background
echo "Starting React dev server on port 5173..."
cd web && npm run dev > /tmp/vocolex-react.log 2>&1 &
REACT_PID=$!
cd ..

# Wait for React to be ready
echo "Waiting for React dev server..."
for i in {1..30}; do
    if curl -s http://localhost:5173 > /dev/null 2>&1; then
        echo "✓ React dev server ready"
        break
    fi
    sleep 1
done

# Start Electron
echo "Starting Electron..."
npx electron .

# Cleanup
kill $REACT_PID 2>/dev/null || true
