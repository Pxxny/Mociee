#!/usr/bin/env bash
# Builds the Rust engine to WebAssembly and installs it where the worker looks for it.
# One-time setup:  rustup target add wasm32-unknown-unknown
set -euo pipefail
cd "$(dirname "$0")/../engine-rs"
rustup target add wasm32-unknown-unknown >/dev/null 2>&1 || true
cargo build --release --target wasm32-unknown-unknown
mkdir -p ../src/wasm
cp target/wasm32-unknown-unknown/release/scrabble_engine.wasm ../src/wasm/scrabble_engine.wasm
if command -v wasm-opt >/dev/null 2>&1; then wasm-opt -O3 ../src/wasm/scrabble_engine.wasm -o ../src/wasm/scrabble_engine.wasm; fi
ls -l ../src/wasm/scrabble_engine.wasm
echo "OK. Commit src/wasm/scrabble_engine.wasm so Vercel serves it (Vercel does not run cargo)."
