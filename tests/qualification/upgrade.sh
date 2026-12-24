#!/bin/bash
# Disposable container only: root hooks and all cron paths belong to this image.
set -euo pipefail
[[ -f /.dockerenv && $EUID == 0 && -d /bundles && ( $# == 2 || ( $# == 3 && $1 == 1.2.6 && $3 == opted-in ) ) ]] || exit 64
home=/opt/loxberry
name=loxberryhostbackup
cli=/usr/local/sbin/loxberryhostbackup
config=$home/config/plugins/$name/config.json
target='/media/usb/Backup Test'
marker=$target/.loxberry-hostbackup-target
mkdir -p "$target"
for part in bin config data log webfrontend/htmlauth; do
  install -d -o loxberry -g loxberry -m 755 "$home/$part/plugins"
done
install_package() {
  local src="/lab/$1" dest
  unzip -q "/bundles/$1.zip" -d "$src"
  local args=("test-$1" '' "$name" '' "$home" "$src")
  bash "$src/preroot.sh" "${args[@]}"
  for part in bin config webfrontend/htmlauth; do
    dest="$home/$part/plugins/$name"
    runuser -u loxberry -- mkdir -p "$dest"
    runuser -u loxberry -- cp -r "$src/$part/." "$dest/"
  done
  runuser -u loxberry -- bash "$src/postinstall.sh" "${args[@]}"
  bash "$src/postroot.sh" "${args[@]}"
  cmp "$src/bin/hostbackup.sh" /usr/libexec/loxberryhostbackup/current/hostbackup.sh
  [[ $(stat -c '%u:%a' "$config") == 0:600 ]]
}
install_package "$1"
"$cli" save-config "$target" '/media/usb/Backup Test' false false 7 true daily 03:17 0 1 '*' 0 1 '' '' true full '' false '' true true true true native-strict
# The archived CLI drops the flag. Model installations with an explicitly
# enabled setting and a locally configured import limit before the real update.
if [[ ${3:-} == opted-in ]]; then
  jq '.include_runtime_logs = true | .import_max_size_mb = 1024' "$config" >/lab/opted-in.json
  cat /lab/opted-in.json >"$config"
fi
cp "$config" /lab/original.json
cp "$marker" /lab/marker
printf 'earlier backup\n' > "$target/existing"
install_package "$2"
cmp "$config" /lab/original.json
cmp "$marker" /lab/marker
if [[ ${3:-} == opted-in ]]; then
  "$cli" config | jq -e '.include_runtime_logs == true' >/dev/null
else
  "$cli" config | jq -e '.include_runtime_logs == false' >/dev/null
fi
grep -q '17 3 .*root' /etc/cron.d/loxberryhostbackup
"$cli" config | jq -e '.keep_backups==7 and .schedule_enabled and .schedule_time=="03:17" and .root_permission_ack' >/dev/null
"$cli" target-info | jq -e '.configured and .status=="ok"' >/dev/null
test "$(cat "$target/existing")" = 'earlier backup'
test -x /usr/libexec/loxberryhostbackup/current/restic
echo "Upgrade $1 -> $2 preserved config, marker, previous data, schedule and target."
# The original beta (8204786) is a pinned negative control. Never install this test build
# automatically; require the candidate to reject the same failure conditions.
if [[ $1 == 1.2.6 ]]; then
  save() {
    /usr/local/sbin/loxberryhostbackup-sudo save-config "$target" '' false false 8 true daily 03:17 0 1 '*' 0 1 '' '' true full '' false '' true true true true native-strict '' "$1"
  }
  if [[ ${3:-} == opted-in ]]; then
    save false
    if [[ $2 == 1.2.7 ]]; then
      jq -e '.include_runtime_logs == true' "$config" >/dev/null
      jq -e '.import_max_size_mb == 65536' "$config" >/dev/null
      echo 'Confirmed archived beta ignores opt-out and resets custom import limit.'
    else
      jq -e '.include_runtime_logs == false' "$config" >/dev/null
      jq -e '.import_max_size_mb == 1024' "$config" >/dev/null
      echo 'Candidate retained the import limit and preserved prior opt-in until explicit opt-out.'
    fi
    exit 0
  fi
  save true
  if [[ $2 == 1.2.7 ]]; then
    jq -e '.include_runtime_logs == false' "$config" >/dev/null
    echo 'Confirmed archived beta defect: runtime log switch dropped.'
  else
    jq -e '.include_runtime_logs == true' "$config" >/dev/null
    save false
    jq -e '.include_runtime_logs == false' "$config" >/dev/null
  fi
  cp "$config" /lab/before.json
  echo replacement > "$marker"
  "$cli" target-info | jq -e '.status=="error"' >/dev/null
  if [[ $2 == 1.2.7 ]]; then
    save false
    jq -e '.target_marker=="replacement"' "$config" >/dev/null
    echo 'Confirmed archived beta defect: unrelated save adopted foreign marker.'
  else
    if save false; then echo 'Replaced target accepted' >&2; exit 1; fi
    cmp "$config" /lab/before.json
    grep -Fxq replacement "$marker"
    cp /lab/marker "$marker"
    save true
    jq -e '.include_runtime_logs == true' "$config" >/dev/null
    echo 'Candidate passed both regression checks on installed CLI.'
  fi
fi
