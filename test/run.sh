#!/usr/bin/env bash
# Runs one test file as CI does: its name first, then the test under a time
# limit. A test still running after LIMIT seconds (90 by default) has its
# stack and the machine printed, then is stopped (test/watchdog.js), so the
# log says which test hung and where. (In December 2026 CI twice sat silent
# for 10 minutes between finder and trackfinder, with nothing to say which,
# while every test passes here in under a second.)
#   bash test/run.sh test/lanes.test.js [args…]
LIMIT=${LIMIT:-90}
echo "── $*"
LIMIT=$LIMIT timeout -k 5 $((LIMIT + 20)) node --require "$(cd "$(dirname "$0")" && pwd)/watchdog.js" "$@"
code=$?
# 124: the backstop fired, so the watchdog never reported (it hung while starting or exiting, or inside Node).
[ $code -eq 124 ] && echo "::error::$1 didn't finish within $((LIMIT + 20)) s and wasn't running JavaScript: it hung while starting or exiting, or inside Node."
exit $code
