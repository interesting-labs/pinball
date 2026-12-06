#!/bin/bash
# One command that says whether the game is healthy and refreshes everything
# the reviewers read: review/check.log, review/metrics.json, review/shots/*.png
cd "$(dirname "$0")/.." || exit 1
export TMPDIR="$PWD/.tmp" TMP="$PWD/.tmp" TEMP="$PWD/.tmp" npm_config_cache="$PWD/.npm-cache" PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers"
mkdir -p review .tmp
fail=0
{
  echo "== physics (tunnelling, bot, stuck balls) =="
  node tools/sim_check.mjs || fail=1
  echo "== starter table (src/starter): physics and whole games played by a bot =="
  node tools/starter_check.mjs 8 || fail=1
  echo "== rules, driven through every mode and feature =="
  node tools/rules_check.mjs | grep -v "^ok" || fail=1
  echo "== rules played by a bot (review/metrics.json) =="
  node tools/metrics.mjs 12 > review/metrics.json || fail=1
  grep -E '"(games|crashes|avgBallSeconds|scoreMedian|appsMedian|usersMedian)"' review/metrics.json
  grep -q '"crashes": 0' review/metrics.json || fail=1
  echo "== production build =="
  npm run build 2>&1 | grep -E "error|built in|Error" || true
  [ -f dist/index.html ] || fail=1
  echo "== screenshots (review/shots) =="
  node tools/shots.mjs || fail=1
  echo "== audio manifest =="
  node tools/build_audio_manifest.mjs
} > review/check.log 2>&1
if grep -q "ESCAPE at\|RULES FAILED\|PHYSICS FAILED\|STARTER FAILED" review/check.log; then fail=1; fi
grep -q "RULES OK" review/check.log || fail=1
tail -25 review/check.log
[ $fail -eq 0 ] && echo "CHECK PASSED" || echo "CHECK FAILED"
exit $fail
