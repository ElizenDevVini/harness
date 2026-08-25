#!/usr/bin/env bash
# Generates the harness art with Higgsfield. style.txt is inserted byte-identical into every prompt.
# Usage: ./gen.sh [room|desk|character|all]. Re-runs skip ids whose job already has a result_url.
set -euo pipefail
cd "$(dirname "$0")"
F=$(<style.txt)
mkdir -p jobs raw

gen() {
  local id=$1 model=$2 aspect=$3 res=$4; shift 4
  if grep -q '"result_url"' "jobs/$id.json" 2>/dev/null; then echo "skip $id (done)"; return; fi
  local refs=()
  for r in "$@"; do refs+=(--image "$r"); done
  local prompt; prompt=$(<"prompts/$id.txt"); prompt=${prompt//\{FORMULA\}/$F}
  higgsfield generate create "$model" --prompt "$prompt" "${refs[@]}" \
    --aspect_ratio "$aspect" --resolution "$res" --wait --wait-timeout 20m --json > "jobs/$id.json"
  local url
  url=$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));d=d[0] if isinstance(d,list) else d;print(d.get("result_url") or "")' "jobs/$id.json")
  [ -n "$url" ] || { echo "no result_url for $id, inspect jobs/$id.json"; return 1; }
  curl -sL "$url" -o "raw/$id.png" && echo "saved raw/$id.png"
}

case "${1:-all}" in
  room) gen room nano_banana_2 1:1 2k reference.png ;;
  desk) gen desk nano_banana_2 1:1 2k reference.png raw/room.png ;;
  character) gen character gpt_image_2 1:1 4k reference.png raw/room.png ;;
  all)
    gen room nano_banana_2 1:1 2k reference.png
    gen desk nano_banana_2 1:1 2k reference.png raw/room.png &
    gen character gpt_image_2 1:1 4k reference.png raw/room.png &
    wait ;;
  *) echo "unknown asset $1"; exit 1 ;;
esac
