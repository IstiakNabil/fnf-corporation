#!/usr/bin/env bash
# Assemble the deployable app in dist/, including its one npm package (nodemailer),
# so the server needs Node 22.13+ and nothing else.
set -euo pipefail
npm ci --omit=dev --no-audit --no-fund
rm -rf dist
mkdir -p dist/scripts
cp -r package.json package-lock.json node_modules server shared public admin seed dist/
cp scripts/create-admin.js dist/scripts/
