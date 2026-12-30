#!/usr/bin/env bash
# The three commit gates, side by side. Run it from the root of the checkout you work in. Exit 0 only if all pass.
[ -f package.json ] || { echo "run this from the root of your checkout"; exit 2; }
L=$(mktemp -d)
npx tsc --noEmit >"$L/tsc.log" 2>&1 & a=$!
npm run build >"$L/build.log" 2>&1 & b=$!
npm test -- --maxWorkers=${GATE_WORKERS:-6} >"$L/test.log" 2>&1 & c=$!
wait $a; rb=$?; wait $b; rc=$?; wait $c; ra=$?
echo "checkout: $(pwd) at $(git rev-parse --short HEAD)"
echo "== npm test (exit $ra)"; if [ $ra -eq 0 ]; then tail -12 "$L/test.log"; else tail -150 "$L/test.log"; fi
echo "== tsc --noEmit (exit $rb)"; tail -60 "$L/tsc.log"
echo "== npm run build (exit $rc)"; if [ $rc -eq 0 ]; then tail -3 "$L/build.log"; else tail -60 "$L/build.log"; fi
echo "full logs: $L"
[ $ra -eq 0 ] && [ $rb -eq 0 ] && [ $rc -eq 0 ] && echo "GATES PASS" || { echo "GATES FAIL"; exit 1; }
