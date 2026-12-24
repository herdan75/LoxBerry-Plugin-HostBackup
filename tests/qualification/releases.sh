#!/bin/bash
# Fetch only immutable historical test inputs. Never follow the update feed.
set -euo pipefail
dir="${RUNNER_TEMP:?}/hb"
mkdir -p "$dir"
fetch() {
  local version="$1" sha="$2" suffix="${3:-}" file="$dir/$1.zip"
  curl -fsSL --retry 3 --max-time 150 --proto '=https' --proto-redir '=https' \
    "https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v$version$suffix/LoxBerryHostBackup_$version.zip" -o "$file"
  printf '%s  %s\n' "$sha" "$file" | sha256sum -c -
  unzip -tq "$file"
}
fetch 1.2.6 8f386d3b0388621630e0815046de2625bf7ac6136aef7cc98523c3a656511e20
fetch 1.2.7 f1dbaedd17c861628660f7f0db061423979975089dbe8f17f979e623da684276 -beta
if [[ ${1:-} == all ]]; then
  fetch 1.0.0 09a2b86ca483d17e10d2178e8f7467a5bc49f5a649b4fc86f6f65df8b9f85ea4
  fetch 1.2.0 f03df1c3e6c6482dbfc020f7ddd15c5eac6d80985fe2f2225c8a6ff2e2a66f25
  fetch 1.2.4 5fc9729a79ddf3e6a3cf12c3af6aecd58c271d11823170460ba27aedc693f8f6
  fetch 1.2.5 68e39aa8d1fda8c39c44c29bda977cc1e896efd13931043ab2fd4ada580e6311
fi
