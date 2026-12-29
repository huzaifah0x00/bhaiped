#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -x ../servo-control/node_modules/.bin/vite ]]; then npm --prefix ../servo-control ci; fi
if [[ ! -d node_modules/lit ]]; then npm ci; fi
if [[ ! -s ../servo-control/public/model/floor.xml ]]; then npm --prefix ../servo-control run model; fi
if [[ ! -f dist/index.html ]] || [[ -n $(find src ../servo-control/web ../servo-control/public/model index.html vite.config.js package-lock.json -newer dist/index.html -print -quit) ]]; then npm run build; fi
exec env -u NODE_OPTIONS "${ELECTRON_BIN:-electron37}" . "$@"
