#!/bin/bash
# Copy Quiz Board to an always-on Linux machine and restart it there. Run on the Mac: QUIZ_HOST=user@host pi/deploy.sh
# Needs Node 22 unpacked in ~/quiz/node on that machine. Its games and settings (~/quiz/data) are never touched.
set -euo pipefail
cd "$(dirname "$0")/.."
host="${QUIZ_HOST:?Set QUIZ_HOST, for example QUIZ_HOST=pi@raspberrypi.local}"
npm run build
rsync -az --delete --relative --exclude '*.test.ts' package.json package-lock.json tsconfig.base.json \
  server/package.json server/tsconfig.json server/src shared/package.json shared/tsconfig.json shared/src web/package.json web/dist pi/quiz.service "$host:quiz/"
ssh "$host" 'cd quiz && PATH="$PWD/node/bin:$PATH" npm ci --omit=dev --no-audit --no-fund && if systemctl is-enabled -q quiz 2>/dev/null; then sudo systemctl restart quiz; fi'
