#!/usr/bin/env bash
# Smoke test against a running worker: BASE=http://127.0.0.1:8799 bash test/smoke.sh
BASE="${BASE:-http://127.0.0.1:8799}"
post() { curl -s -o /tmp/vr_body -w "%{http_code}" -X POST "$BASE/api/apply" -H 'content-type: application/json' -d "$1"; echo " $(cat /tmp/vr_body)"; }
GOOD='"full_name":"Test Person","location":"NY","affiliation":"Test Pub","role":"Writer","beats":"Tech","portfolio_links":"https://example.com/a","statement":"A statement that is long enough to pass.","identity_consent":"on"'
echo "--- empty (expect 400)";            post '{}'
echo "--- bad json (expect 400)";         post 'nope'
echo "--- no consent (expect 400)";       post "{$GOOD,\"email\":\"a$RANDOM@example.com\",\"identity_consent\":\"\"}"
echo "--- honeypot (expect 200, not stored)"; post "{$GOOD,\"email\":\"bot$RANDOM@example.com\",\"company\":\"x\"}"
echo "--- oversize (expect 413/400)";     post "{$GOOD,\"email\":\"big$RANDOM@example.com\",\"statement\":\"$(head -c 20000 /dev/zero | tr '\0' x)\"}"
echo "--- valid + source + XSS name (expect 200)"
post "{\"full_name\":\"<img src=x onerror=alert(1)>\",\"email\":\"ok$RANDOM@example.com\",\"location\":\"NY\",\"affiliation\":\"Test Pub\",\"role\":\"Writer\",\"beats\":\"Tech\",\"portfolio_links\":\"https://example.com/a\",\"statement\":\"A statement that is long enough to pass.\",\"identity_consent\":\"on\",\"source\":\"staten-news\",\"publication_url\":\"https://example.com\"}"
echo "--- rate limit: further valid posts from same IP (expect 200 until 3/hour then 429)"
for i in 1 2 3; do post "{$GOOD,\"email\":\"rl$i$RANDOM@example.com\"}"; done
