#!/bin/zsh
set -e
cd "${0:A:h}"
if [[ ! -d node_modules/@zkp2p/sdk ]]; then npm ci --ignore-scripts --no-audit --no-fund; fi
node scripts/init-payouts.mjs
exec node server.mjs
