#!/bin/bash
# initramfs execs this as PID 1 on the throwaway guest disk.
set -Eeuo pipefail
[[ $$ == 1 && -s /lab/1.2.6.zip && -s /lab/1.2.7.zip ]] || exit 64
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export LANG=C.UTF-8 PYTHONDONTWRITEBYTECODE=1
umask 022
mountpoint -q /proc || mount -t proc proc /proc
mountpoint -q /sys || mount -t sysfs sysfs /sys
mountpoint -q /dev || mount -t devtmpfs devtmpfs /dev
grep -q 'hb_phase=' /proc/cmdline || exit 64
home=/opt/loxberry
name=loxberryhostbackup
cli=/usr/local/sbin/$name
helpers=/usr/libexec/$name/current
config=$home/config/plugins/$name/config.json
map=$home/system/autofs/auto.smb
target=/media/smb/10.0.2.2/LoxBerryBackup
share=//10.0.2.2/LoxBerryBackup
marker=$target/.loxberry-hostbackup-target
fixture=$home/fixture
first=20261224-010001
second=20261224-010002

failed() {
    trap - ERR
    set +e
    echo "FAILED in guest at line $1"
    cat /tmp/check.json
    tail -c 3000 /var/lib/loxberryhostbackup/logs/backup-*.log
    dmesg | tail -25
    echo b >/proc/sysrq-trigger
    exit 1
}
trap 'failed "$LINENO"' ERR

request() {
    python3 - "$1" <<'PY'
import socket, sys
with socket.create_connection(("10.0.2.2", 6969), timeout=25) as sock:
    sock.sendall((sys.argv[1] + "\n").encode())
    assert sock.makefile("rb").readline() == b"ok\n"
PY
}

install_package() {
    local src="/lab/$1" part dest
    local args=("vm-$1" '' "$name" '' "$home" "$src")
    unzip -q "/lab/$1.zip" -d "$src"
    bash "$src/preroot.sh" "${args[@]}"
    for part in bin config webfrontend/htmlauth; do
        dest="$home/$part/plugins/$name"
        runuser -u loxberry -- mkdir -p "$dest"
        runuser -u loxberry -- cp -r "$src/$part/." "$dest/"
    done
    runuser -u loxberry -- bash "$src/postinstall.sh" "${args[@]}"
    bash "$src/postroot.sh" "${args[@]}"
    cmp "$src/bin/hostbackup.sh" "$helpers/hostbackup.sh"
    [[ $(stat -c '%u:%a' "$config") == 0:600 ]]
}

device() {
    awk -v p="$target" -v t="$1" '$5==p && index($0," - "t" ") {print $3}' /proc/self/mountinfo
}

connect() {
    request up
    mkdir -p "$target"
    automount -f -v /etc/auto.master &
    daemon=$!
    for _ in {1..100}; do
        [[ -n $(device autofs) ]] && break
        sleep 0.1
    done
    [[ -n $(device autofs) ]]
    timeout 30 ls -A "$target/." >/dev/null
    awk -v p="$target" '$5==p' /proc/self/mountinfo
    [[ -n $(device cifs) ]]
    grep -Fq " - autofs $map " /proc/self/mountinfo
    grep -Fq " - cifs $share " /proc/self/mountinfo
}

expect() {
    "$cli" "$1" >/tmp/check.json
    jq -e --arg expected "$2" '.status == $expected' /tmp/check.json >/dev/null
}

disconnect() {
    local iteration=$1
    kill -TERM "$daemon"
    wait "$daemon" || true
    [[ -z $(device autofs) && -z $(device cifs) ]]
    request down
    expect target-info error
    [[ ! -e $marker && ! -e $target/$first ]]
    # Consume the released kernel device numbers before reconnecting.
    for pad in a b c; do
        mkdir "/run/pad-$iteration-$pad"
        mount -t tmpfs -o size=16k tmpfs "/run/pad-$iteration-$pad"
    done
}

registered() {
    expect target-info ok
    jq -e --arg share "$share" --arg target "$target" '
        .target_source==$share and .target_fstype=="cifs" and .target_mountpoint==$target
        and .target_majmin==""' "$config" >/dev/null
    cmp /lab/marker "$marker"
    jq -S 'del(.target_source,.target_majmin,.target_fstype)' "$config" >/tmp/settings.json
    cmp /lab/settings.json /tmp/settings.json
    expect preflight-backup ok
}

backup() {
    local id=$1
    echo "$id" > "$fixture/revision"
    (cd "$fixture" && find . -type f -print0 | sort -z | xargs -0 sha256sum) >"/lab/$id.sha256"
    "$cli" backup "$id"
    jq -e '.status=="complete" and .backup.storage_format=="portable-tar"' "$target/$id/manifest.json"
    jq -e '.status=="ok"' "$target/$id/backup-validation.json"
}

recover() {
    local id=$1 restored=/restore/$1$fixture
    mkdir -m 700 "/restore/$id"
    python3 "$helpers/hostbackup-recovery.py" execute --backup "$target/$id" \
        --backup-root "$target" --destination "/restore/$id" \
        --mode portable-archive --storage-format portable-tar
    (cd "$restored" && sha256sum --quiet -c "/lab/$id.sha256")
    [[ $(readlink "$restored/link") == revision && "$restored/revision" -ef "$restored/hard" ]]
    [[ $(getfattr --only-values -n user.hb "$restored/revision") == proof ]]
    getfacl -cp "$restored/revision" | grep -Fxq user:loxberry:r--
    echo "Verified $id bytes, links, xattr and ACL after restart."
}

mkdir -p /run/lock /etc/cron.d /tmp /usr/local/sbin /mnt/docker /restore
[[ -e /etc/mtab ]] || ln -sf /proc/self/mounts /etc/mtab
modprobe virtio_net
modprobe autofs4 || modprobe autofs
modprobe cifs
ip link set lo up
ip link set eth0 up
ip addr add 10.0.2.15/24 dev eth0
if grep -qw hb_phase=upgrade /proc/cmdline; then
    for part in bin config data log webfrontend/htmlauth; do
        install -d -o loxberry -g loxberry -m 755 "$home/$part/plugins"
    done
    mkdir -p "$(dirname "$map")" "$fixture"
    echo "/- $map --timeout=0" >/etc/auto.master
    echo "$target -fstype=cifs,guest,username=hbguest,vers=3.0,soft,noperm,file_mode=0666,dir_mode=0777 :$share" >"$map"
    install_package 1.2.6
    connect
    # Reach the normal validation thresholds without including the test OS.
    dd if=/dev/zero of="$fixture/bulk" bs=1M count=108 status=none
    for i in {1..150}; do echo "$i" > "$fixture/Daten Büro $i"; done
    touch "$fixture/revision"
    ln "$fixture/revision" "$fixture/hard"
    ln -s revision "$fixture/link"
    setfattr -n user.hb -v proof "$fixture/revision"
    setfacl -m u:loxberry:r "$fixture/revision"
    exclusions=$'/usr\n/boot\n/lab\n/restore\n/var/log\n/var/lib/apt\n/var/lib/dpkg\n/var/tmp\n/var/spool\n/var/backups'
    "$cli" save-config "$target" "$exclusions" false false 10 false daily 02:00 0 1 '*' 0 1 '' '' \
        true full '' false '' true true true true portable-archive '{"policy":"local","overrides":{}}'
    cp "$marker" /lab/marker
    backup "$first"
    for i in {1..10}; do
        old_auto=$(device autofs)
        old_cifs=$(device cifs)
        disconnect "$i"
        connect
        [[ $(device autofs) != "$old_auto" && $(device cifs) != "$old_cifs" ]]
        cmp "$marker" /lab/marker
        if (( i == 1 )); then
            expect preflight-backup error
            grep -Fq 'Backup target device identity changed.' /tmp/check.json
            echo "Reproduced 1.2.6 device identity failure on $(jq -r .target_fstype "$config")."
            if [[ $(jq -r .target_fstype "$config") == cifs ]]; then
                # Some util-linux releases see CIFS first. Replay the reported
                # autofs settings using this guest's original map and real ID.
                jq --arg src "$map" --arg dev "$old_auto" \
                    '.target_fstype="autofs" | .target_source=$src | .target_majmin=$dev' \
                    "$config" >/tmp/old.json
                cat /tmp/old.json >"$config"
                echo "Replaying historical autofs registration for migration."
            fi
            cp "$config" /lab/original.json
            jq -S 'del(.target_source,.target_majmin,.target_fstype)' "$config" >/lab/settings.json
            install_package 1.2.7
            cmp "$config" /lab/original.json
        fi
        registered
        echo "Reconnect $i/10 passed."
    done
    backup "$second"
else
    grep -qw hb_phase=after-reset /proc/cmdline
    connect
    registered
    recover "$first"
    recover "$second"
fi
sync
request 'done'
# Abrupt guest reset after committed writes. QEMU exits via -no-reboot.
echo b >/proc/sysrq-trigger
