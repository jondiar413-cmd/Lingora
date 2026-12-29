#!/usr/bin/env bash
# LINGORA API smoke test against a running deployment.
#
#   SMOKE_BASE_URL=https://api.lingora.example.com/api/v1 \
#   SMOKE_EMAIL=smoke@example.com SMOKE_PASSWORD='...' \
#   infra/scripts/smoke-test.sh
#
# SMOKE_BASE_URL must include the /api/v1 prefix. Credentials come from the
# environment only (use a dedicated smoke-test account; the script registers
# it if needed, then logs in). Nothing secret is printed.
# Checks: health/live, health/ready, auth register, auth login,
# GET learning/courses, GET ai/status (authenticated).
set -uo pipefail

BASE="${SMOKE_BASE_URL:-}"
EMAIL="${SMOKE_EMAIL:-}"
PASSWORD="${SMOKE_PASSWORD:-}"
DISPLAY_NAME="${SMOKE_DISPLAY_NAME:-Smoke Test}"

if [ -z "$BASE" ] || [ -z "$EMAIL" ] || [ -z "$PASSWORD" ]; then
  echo "ERROR: set SMOKE_BASE_URL (incl. /api/v1), SMOKE_EMAIL and SMOKE_PASSWORD" >&2
  exit 2
fi
BASE="${BASE%/}"
command -v curl >/dev/null || { echo "ERROR: curl not found on PATH" >&2; exit 2; }

PASS=0
FAIL=0
BODY_FILE="$(mktemp)"
trap 'rm -f "$BODY_FILE"' EXIT

# json_get <file> <dotted.path> — jq if available, else python3.
json_get() {
  if command -v jq >/dev/null; then
    jq -r ".data.$2 // .$2 // empty" "$1" 2>/dev/null
  elif command -v python3 >/dev/null; then
    python3 - "$1" "$2" <<'PY'
import json, sys
try:
    data = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
node = data.get("data", data) if isinstance(data, dict) else data
for part in sys.argv[2].split("."):
    if not isinstance(node, dict) or part not in node:
        sys.exit(0)
    node = node[part]
if isinstance(node, bool):
    print(str(node).lower())
elif node is not None:
    print(node)
PY
  fi
}

# request <method> <path> [json-body] [bearer-token] -> prints HTTP status
request() {
  local method="$1" path="$2" body="${3:-}" token="${4:-}"
  local args=(-sS -o "$BODY_FILE" -w '%{http_code}' -X "$method"
              -H 'Content-Type: application/json' --max-time 15)
  [ -n "$body" ] && args+=(--data "$body")
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  local status
  status="$(curl "${args[@]}" "$BASE$path" 2>/dev/null)" || true
  echo "${status:-000}"
}

check() { # check <name> <actual-status> <expected...>
  local name="$1" actual="$2"; shift 2
  local expected
  for expected in "$@"; do
    if [ "$actual" = "$expected" ]; then
      echo "PASS  $name (HTTP $actual)"; PASS=$((PASS + 1)); return 0
    fi
  done
  echo "FAIL  $name (HTTP $actual, expected $*)"
  head -c 300 "$BODY_FILE" | sed 's/^/      /'; echo
  FAIL=$((FAIL + 1)); return 1
}

# JSON-escape the credentials via python3/jq so special characters are safe.
json_escape() {
  if command -v python3 >/dev/null; then
    python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"
  elif command -v jq >/dev/null; then
    printf '%s' "$1" | jq -Rs .
  else
    echo "ERROR: need python3 or jq to build JSON safely" >&2; exit 2
  fi
}
EMAIL_JSON="$(json_escape "$EMAIL")"
PASSWORD_JSON="$(json_escape "$PASSWORD")"
NAME_JSON="$(json_escape "$DISPLAY_NAME")"

echo "Smoke-testing $BASE"

status="$(request GET /health/live)"
check "GET /health/live" "$status" 200

status="$(request GET /health/ready)"
check "GET /health/ready" "$status" 200

# Register: 201 = created now, 409 = smoke account already exists. Both OK.
status="$(request POST /auth/register \
  "{\"email\":$EMAIL_JSON,\"password\":$PASSWORD_JSON,\"displayName\":$NAME_JSON}")"
if [ "$status" = "409" ]; then
  echo "PASS  POST /auth/register (HTTP 409, smoke account already exists)"
  PASS=$((PASS + 1))
else
  check "POST /auth/register" "$status" 200 201
fi

status="$(request POST /auth/login \
  "{\"email\":$EMAIL_JSON,\"password\":$PASSWORD_JSON}")"
check "POST /auth/login" "$status" 200
TOKEN="$(json_get "$BODY_FILE" accessToken)"
if [ -n "$TOKEN" ]; then
  echo "PASS  login returned an access token"; PASS=$((PASS + 1))
else
  echo "FAIL  login returned no access token"; FAIL=$((FAIL + 1))
fi

if [ -n "$TOKEN" ]; then
  status="$(request GET /learning/courses "" "$TOKEN")"
  check "GET /learning/courses (authenticated)" "$status" 200

  status="$(request GET /ai/status "" "$TOKEN")"
  if check "GET /ai/status (authenticated)" "$status" 200; then
    configured="$(json_get "$BODY_FILE" configured)"
    echo "      ai configured: ${configured:-unknown} (false = AI_API_KEY/BASE_URL/MODEL not all set)"
  fi
else
  echo "FAIL  authenticated checks skipped (no token)"; FAIL=$((FAIL + 2))
fi

echo "----------------------------------------"
echo "Smoke test: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
