#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
if [ ! -d node_modules/hardhat ]; then
  echo "ERROR: hardhat not installed. Run: npm install" >&2
  exit 1
fi
echo "== unit tests (Solidity) =="
npx hardhat test | tail -12
echo
echo "== deterministic agent metrics =="
python3 scripts/evaluate.py
echo "== artifacts: out/metrics.json =="
