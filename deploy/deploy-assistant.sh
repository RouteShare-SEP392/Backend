#!/usr/bin/env bash
set -euo pipefail
umask 077
state=/var/lib/routeshare
repository=ghcr.io/routeshare-sep392/ai-assistant
applied=$state/assistant-applied
last_runtime=/run/routeshare/assistant-applied.env
release_pattern='^[0-9a-f]{40}-[0-9a-f]{64}$'
restore=false

if [[ $# -eq 1 && "$1" == --restore ]]; then
  restore=true
elif [[ $# -ne 2 || ! "$1-$2" =~ $release_pattern ]]; then
  echo 'Expected approved assistant commit SHA and image digest' >&2
  exit 1
fi

install -d -m 0700 "$state" /run/routeshare
exec 9>"$state/deploy.lock"
flock -w 30 9

previous=
if [[ -f "$applied" ]]; then
  previous=$(cat "$applied")
  if [[ ! "$previous" =~ $release_pattern ]]; then
    echo 'Invalid saved assistant release' >&2
    exit 1
  fi
fi
if $restore; then
  release=${previous:?No healthy assistant release to restore}
else
  release=$1-$2
fi

runtime=$(mktemp -d /run/routeshare/assistant.XXXXXXXX)
trap 'rm -rf -- "$runtime"' EXIT
export AWS_REGION=ap-southeast-1 AWS_PAGER='' AWS_MAX_ATTEMPTS=3
export ASSISTANT_ENV_FILE=$runtime/runtime.env
compose=(docker compose --project-name routeshare-assistant -f /etc/routeshare/assistant.compose.yml)

read_parameter() {
  aws ssm get-parameter --name "/routeshare/production/$1" --with-decryption \
    --output json --cli-connect-timeout 10 --cli-read-timeout 15 |
    jq -er '.Parameter | select(.Type == "SecureString") | .Value | select(type == "string" and length > 0)'
}

read_parameter assistant-runtime | jq -er '
  def env_string: type == "string" and all(explode[]; . != 0 and . != 10 and . != 13);
  def present: type == "string" and test("\\S");
  if type != "object" then error("Expected an assistant runtime JSON object")
  elif any(to_entries[]; (.key | IN("ASSISTANT_INTERNAL_SECRET", "ASSISTANT_MODEL", "ASSISTANT_BASE_URL", "API_KEY", "OPENAI_API_KEY") | not)
      or (.value | env_string | not)) then error("Invalid assistant runtime setting")
  elif ((.ASSISTANT_INTERNAL_SECRET // "" | gsub("^\\s+|\\s+$"; "") | length) < 32)
    or (.ASSISTANT_MODEL | present | not)
    or (if (.ASSISTANT_BASE_URL | present) then (.API_KEY | present | not) else (.OPENAI_API_KEY | present | not) end)
  then error("Missing assistant service secret, model or provider key")
  else to_entries[] | "\(.key)=\(.value)" end
' > "$ASSISTANT_ENV_FILE"

export ASSISTANT_IMAGE=$repository@sha256:${release#*-}
"${compose[@]}" config --quiet
if ! $restore; then
  read_parameter ghcr-pull > "$runtime/ghcr.json"
  username=$(jq -er '.username | select(type == "string" and test("^[A-Za-z0-9-]+$"))' "$runtime/ghcr.json")
  mkdir "$runtime/docker-auth"
  export DOCKER_CONFIG=$runtime/docker-auth
  jq -er '.token | select(type == "string" and length > 0)' "$runtime/ghcr.json" |
    docker login ghcr.io --username "$username" --password-stdin >/dev/null
  "${compose[@]}" pull ai-assistant
  unset DOCKER_CONFIG
  rm -rf -- "$runtime/docker-auth" "$runtime/ghcr.json"
fi

revision=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$ASSISTANT_IMAGE")
if [[ "$revision" != "${release%-*}" ]]; then
  echo 'The published assistant revision does not match the requested commit' >&2
  exit 1
fi

start_assistant() {
  "${compose[@]}" up -d --no-deps --pull never --wait --wait-timeout 90 ai-assistant
}

if ! start_assistant; then
  echo "Assistant did not become healthy: $ASSISTANT_IMAGE" >&2
  if ! $restore && [[ -n "$previous" ]]; then
    export ASSISTANT_IMAGE=$repository@sha256:${previous#*-}
    if [[ -s "$last_runtime" ]]; then
      export ASSISTANT_ENV_FILE=$last_runtime
    fi
    if start_assistant; then
      echo "Restored previous assistant image: $ASSISTANT_IMAGE"
    else
      echo 'Previous assistant image could not be restored' >&2
    fi
  elif ! $restore && [[ -z "$previous" ]]; then
    "${compose[@]}" rm --stop --force ai-assistant
  fi
  exit 1
fi

mv -f -- "$ASSISTANT_ENV_FILE" "$last_runtime"
printf '%s\n' "$release" > "$applied.next"
mv "$applied.next" "$applied"
echo "Applied assistant ${release%-*} ($ASSISTANT_IMAGE)"
