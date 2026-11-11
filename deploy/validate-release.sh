#!/usr/bin/env bash
set -euo pipefail
manifest=${1:?Pass release manifest}
[[ $(wc -l < "$manifest") -eq 1 ]]
grep -Ex 'BACKEND_IMAGE=ghcr\.io/routeshare-sep392/backend@sha256:[0-9a-f]{64}' "$manifest"
