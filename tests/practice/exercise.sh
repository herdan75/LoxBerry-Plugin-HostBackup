#!/bin/bash
# Executed through SSH only inside the disposable LoxBerry guest.
set -Eeuo pipefail
[[ $EUID == 0 && -f /lab/.practice && -s /boot/dietpi/.version && $# == 1 ]] || exit 64
systemd-detect-virt --vm --quiet || exit 64
cd /lab
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export LBHOMEDIR=/opt/loxberry PERL5LIB=/opt/loxberry/libs/perllib
cli=/usr/local/sbin/loxberryhostbackup
config=$LBHOMEDIR/config/plugins/loxberryhostbackup/config.json
fixture=$LBHOMEDIR/data/practice
volatile=$LBHOMEDIR/log/plugins/practice/volatile.log
target=/media/smb/10.0.2.2/LoxBerryBackup
marker=$target/.loxberry-hostbackup-target
first=20261224-110001
second=20261224-110002
phase=$1
trap 'echo "Failed in LoxBerry lab phase $phase at line $LINENO" >&2; exit 1' ERR
systemctl is-active loxberry apache2 autofs
for service in loxberry apache2 autofs; do systemctl is-active --quiet "$service"; done
boot_id=$(cat /proc/sys/kernel/random/boot_id)
echo "LoxBerry $1 boot_id=$boot_id"
if [[ $1 != before ]]; then
    cmp /lab/boot-id /proc/sys/kernel/random/boot_id
fi

mounts() {
    awk -v p="$target" '$5==p { for(i=7; i<=NF; i++) if($i=="-") break
        print $(i+1),$1,$3,$(i+2) }' /proc/self/mountinfo
}

check_share() {
    # smbd can be healthy before the Linux CIFS client has reconnected.
    # Retry only access errors. Never retry mismatching file contents.
    local started=$SECONDS status
    while true; do
        if timeout 25 cmp /lab/share-token "$target/host-check"; then break; else status=$?; fi
        [[ $status == 2 || $status == 124 ]] || return "$status"
        (( SECONDS - started < 180 )) || return 1
        echo "Waiting for the guest CIFS connection. No manual mount or plugin changes."
        sleep 5
    done
    echo "Guest can read the same SMB test file after $(( SECONDS - started )) s"
    timeout 30 cmp /lab/marker "$marker"
    mounts
    mounts | grep -Eq '^cifs [0-9]+ [0-9]+:[0-9]+ //10\.0\.2\.2/LoxBerryBackup$'
}
check_cli() {
    local cmd=$1
    timeout 150 "$cli" "$cmd" > /lab/check.json
    echo "$cmd $(jq -r .status /lab/check.json)"
    if ! jq -e '.status=="ok"' /lab/check.json >/dev/null; then
        jq -c '{status,warnings,errors}' /lab/check.json | head -c 1500
        return 1
    fi
}
backup() {
    local id=$1
    echo "$id" > "$fixture/version"
    echo "diagnostic $id" > "$volatile"
    cp "$config" "/lab/$id.json"
    (cd "$fixture" && find . -type f -print0 | sort -z | xargs -0 sha256sum) >"/lab/$id.sums"
    echo "Portable full backup $id via installed CLI"
    if ! timeout 600 "$cli" backup "$id"; then
        grep -iEh 'fail|error|changed|missing|refus|abbruch|abgebrochen|fehler' \
            "/var/lib/loxberryhostbackup/logs/backup-$id.log" | grep -Eiv 'secret|pin=|password|token' | tail -15 | cut -c1-180 || :
        return 1
    fi
    jq -e '.status=="complete" and .backup.storage_format=="portable-tar"' "$target/$id/manifest.json" >/dev/null
    jq -e '.status=="ok"' "$target/$id/backup-validation.json" >/dev/null
    sha256sum "$target/$id/rootfs.tar" | tee "/lab/$id.sha256"
}
restore() {
    local id=$1 dest=/restore/$1
    [[ $(findmnt -n -M /restore -o SOURCE) == /dev/vdb ]]
    mkdir -m 700 "$dest"
    sha256sum --check "/lab/$id.sha256"
    ALLOW_RESTORE=1 HOSTBACKUP_OFFLINE_RESTORE=1 timeout 600 "$cli" restore "$id" false "$dest"
    cmp "/lab/$id.json" "$dest$config"
    cmp "/lab/$second.json" "$config"
    (cd "$dest$fixture" && sha256sum --quiet --check "/lab/$id.sums")
    [[ $(readlink "$dest$fixture/link") == version && "$dest$fixture/version" -ef "$dest$fixture/hard" ]]
    [[ $(getfattr --only-values -n user.hostbackup "$dest$fixture/version") == test ]]
    getfacl -cp "$dest$fixture/version" | grep -Fxq user:loxberry:r--
    [[ ! -e $dest$volatile && ! -L $dest$volatile ]]
    echo "Verified $id restore, SHA-256, links, ACL, xattr, original configuration and default diagnostic log exclusion"
}
registered() {
    check_cli target-info
    check_cli preflight-backup
    jq '{target_mountpoint,target_source,target_fstype,target_majmin,include_runtime_logs}' "$config"
    jq -e --arg mount "$target" '.target_source=="//10.0.2.2/LoxBerryBackup"
        and .target_mountpoint==$mount and .target_fstype=="cifs"
        and .target_majmin=="" and .include_runtime_logs==false' "$config" >/dev/null
    jq -S 'del(.target_source,.target_fstype,.target_majmin)' "$config" > /lab/now.json
    cmp /lab/unchanged.json /lab/now.json
}

case $1 in
    before)
        echo "$boot_id" >/lab/boot-id
        bash /lab/lox-setup.sh initial
        cp "$target/host-check" /lab/share-token
        mkdir -p "$fixture" "$(dirname "$volatile")" /restore
        dd if=/dev/urandom of="$fixture/bulk" bs=1M count=108 status=none
        for n in {1..150}; do echo "$n" > "$fixture/Daten Büro $n"; done
        touch "$fixture/version"
        ln "$fixture/version" "$fixture/hard"
        ln -s version "$fixture/link"
        setfattr -n user.hostbackup -v test "$fixture/version"
        setfacl -m u:loxberry:r "$fixture/version"
        # Keep OS and LoxBerry files, exclude the lab and changing distro state.
        exclusions=$'/lab\n/restore\n/var/log\n/var/lib/apt\n/var/lib/dpkg\n/var/tmp\n/var/spool\n/var/backups'
        "$cli" save-config "$target" "$exclusions" false false 10 false daily 02:00 0 1 '*' 0 1 '' '' \
            true full '' false '' true true true true portable-archive '{"policy":"local","overrides":{}}'
        cp "$marker" /lab/marker
        check_share
        jq '{target_mountpoint,target_source,target_fstype,target_majmin,include_runtime_logs}' "$config"
        jq -S 'del(.target_source,.target_fstype,.target_majmin)' "$config" > /lab/unchanged.json
        check_cli preflight-backup
        backup "$first"
        sync
        ;;
    after)
        check_share
        sha256sum -c "/lab/$first.sha256"
        "$cli" preflight-backup > /lab/native.json
        echo "Unmodified 1.2.6 after native CIFS reconnect: $(jq -r '.status' /lab/native.json)"
        # Server reboots may reconnect in place. Test a true automount expiry
        # separately, without editing any part of the old registration.
        if [[ $(jq -r .status /lab/native.json) == ok ]]; then
            echo "Kernel retained mounts. Now separately remounting via LoxBerry autofs."
            systemctl stop autofs
            for pad in {1..5}; do
                mkdir "/run/pad-$pad"
                mount -t tmpfs -o size=32k tmpfs "/run/pad-$pad"
            done
            systemctl start autofs
            check_share
        fi
        "$cli" preflight-backup >/lab/remount.json
        echo "Preflight after remount: $(jq -r .status /lab/remount.json)"
        if [[ $(jq -r .target_fstype "$config") == autofs ]]; then
            jq -e '.status=="error"' /lab/remount.json >/dev/null
            grep -Fq 'Backup target device identity changed.' /lab/remount.json
            echo 'Reproduced issue 3 on actual autofs registration under 1.2.6'
        else
            jq -e '.target_fstype=="cifs"' "$config" >/dev/null
            jq -e '.status=="ok"' /lab/remount.json >/dev/null
            echo 'This installation recorded CIFS directly. No old autofs failure.'
        fi
        cmp "/lab/$first.json" "$config"
        bash /lab/lox-setup.sh upgrade
        registered
        check_share
        backup "$second"
        sync
        ;;
    verify)
        check_share
        registered
        [[ $(blkid -s LABEL -o value /dev/vdb) == HB_RESTORE ]]
        mount -t ext4 -o nosuid,nodev,noexec /dev/vdb /restore
        restore "$first"
        restore "$second"
        umount /restore
        cmp /lab/boot-id /proc/sys/kernel/random/boot_id
        echo 'PASS: continuous LoxBerry boot, two Ubuntu reboots and both offline restores'
        ;;
    *) exit 64 ;;
esac
