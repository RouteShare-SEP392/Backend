#!/usr/bin/env bash
set -euo pipefail
umask 077
state=/var/lib/routeshare
config=/etc/routeshare/host.env
stack=/etc/routeshare
restore=false
if [[ $# -eq 1 && "$1" == --restore ]]; then
  restore=true
elif [[ $# -ne 2 || ! "$1" =~ ^[0-9a-f]{40}$ || ! "$2" =~ ^[0-9a-f]{64}$ ]]; then
  echo 'Expected approved commit SHA and image digest' >&2
  exit 1
fi

install -d -m 0700 "$state"
exec 9>"$state/deploy.lock"
flock -w 30 9

if $restore; then
  key=$(cat "$state/applied")
  [[ "$key" =~ ^[0-9a-f]{40}-[0-9a-f]{64}$ ]]
  rev=${key%-*}
  digest=${key#*-}
else
  rev=$1
  digest=$2
  key=$rev-$digest
fi

for file in "$stack/compose.yml" "$stack/nginx/default.conf.template"; do
  if [[ ! -s "$file" ]]; then
    echo "Missing deployment configuration: $file" >&2
    exit 1
  fi
done
cd "$stack"
image=ghcr.io/routeshare-sep392/backend@sha256:$digest

setting() {
  local line
  line=$(grep -E "^$1=" "$config") || return 1
  [[ "$line" != *$'\n'* ]] || return 1
  printf '%s\n' "${line#*=}"
}

export API_DOMAIN AWS_REGION AWS_PAGER='' AWS_MAX_ATTEMPTS=3
API_DOMAIN=$(setting API_DOMAIN)
AWS_REGION=$(setting AWS_REGION)
[[ "$API_DOMAIN" =~ ^[a-zA-Z0-9.-]+$ && "$AWS_REGION" == ap-southeast-1 ]]
test -s "/etc/letsencrypt/live/$API_DOMAIN/fullchain.pem"
test -s "/etc/letsencrypt/live/$API_DOMAIN/privkey.pem"

read_parameter() {
  aws ssm get-parameter --name "/routeshare/production/$1" --with-decryption \
    --output json --cli-connect-timeout 10 --cli-read-timeout 15 |
    jq -er '.Parameter | select(.Type == "SecureString") | .Value | select(type == "string" and length > 0)'
}

install -d -m 0700 /run/routeshare
runtime=$(mktemp -d /run/routeshare/release.XXXXXXXX)
keep_runtime=false
cleanup() {
  rm -f "$runtime/ghcr.json"
  rm -rf "$runtime/docker-auth"
  if ! $keep_runtime; then rm -rf "$runtime"; fi
}
trap cleanup EXIT
stage='loading runtime secrets'
trap 'echo "RouteShare release failed while $stage (commit $rev)" >&2' ERR

read_parameter backend-runtime | jq -er '
  def required: ["DB_HOST","DB_USERNAME","DB_PASSWORD","DB_DATABASE","JWT_SECRET"];
  if type != "object" then error("Expected a runtime JSON object")
  else . end
  | . as $env
  | if any(required[]; . as $key | ($env[$key] | type != "string" or length == 0)) then
      error("Required runtime settings are missing")
    elif .DB_SSL != "true" or (.JWT_SECRET | length < 16) then
      error("Production requires database TLS and a valid JWT secret")
    elif any(to_entries[]; (.key | test("^[A-Z_][A-Z0-9_]*$") | not)
      or (.value | if type != "string" then true else any(explode[]; . == 0 or . == 10 or . == 13) end)) then
      error("Invalid runtime setting")
    else to_entries[] | "\(.key)=\(.value)" end
' > "$runtime/runtime.env"
read_parameter firebase | jq -e '
  select(.type == "service_account" and (.private_key | type == "string" and length > 0)
    and (.client_email | type == "string" and length > 0))
' > "$runtime/firebase.json"
chown 1000:1000 "$runtime/firebase.json"
chmod 0400 "$runtime/firebase.json"

export ROUTESHARE_RUNTIME_DIR=$runtime BACKEND_IMAGE=$image
compose=(docker compose --project-name routeshare -f "$PWD/compose.yml")
stage='validating Compose'
"${compose[@]}" config --quiet
if ! $restore; then
  stage='pulling approved images'
  read_parameter ghcr-pull > "$runtime/ghcr.json"
  username=$(jq -er '.username | select(type == "string" and test("^[A-Za-z0-9-]+$"))' "$runtime/ghcr.json")
  mkdir "$runtime/docker-auth"
  export DOCKER_CONFIG=$runtime/docker-auth
  jq -er '.token | select(type == "string" and length > 0)' "$runtime/ghcr.json" |
    docker login ghcr.io --username "$username" --password-stdin >/dev/null
  "${compose[@]}" pull --policy missing redis proxy
  "${compose[@]}" pull api
  image_revision=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$image")
  if [[ "$image_revision" != "$rev" ]]; then
    echo 'The published image revision does not match the requested commit' >&2
    exit 1
  fi
  unset DOCKER_CONFIG
  rm -rf "$runtime/docker-auth"
  rm -f "$runtime/ghcr.json"
  stage='checking Nginx configuration'
  "${compose[@]}" run --rm --no-deps --pull never proxy nginx -t
  stage='running database migrations'
  "${compose[@]}" up -d --pull never --wait --wait-timeout 90 redis
  "${compose[@]}" run --rm --no-deps --pull never api \
    node node_modules/typeorm/cli.js migration:run -d dist/core/database/data-source.js \
    > "$state/migration.log" 2>&1
fi

stage='starting services and checking HTTPS'
keep_runtime=true
"${compose[@]}" up -d --pull never --wait --wait-timeout 120
curl --fail --silent --show-error --retry 8 --retry-all-errors --max-time 10 \
  --resolve "$API_DOMAIN:443:127.0.0.1" "https://$API_DOMAIN/health/ready" >/dev/null
printf '%s\n' "$key" > "$state/applied.next"
mv "$state/applied.next" "$state/applied"

for previous in /run/routeshare/release.*; do
  [[ -d "$previous" && "$previous" != "$runtime" ]] || continue
  rm -rf "$previous"
done
echo "Applied $rev ($image)"
