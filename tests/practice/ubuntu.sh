#!/bin/bash
# Ubuntu Server in its own QEMU process. Only this VM receives the reboot.
# LAB is a fresh private runner directory. No runner disk enters the VM.
set -euo pipefail
umask 077
[[ $# == 1 && ${LAB:-} == /* && -d $LAB && $LAB != / ]] || exit 64
vm="$LAB/ubuntu"
pidfile="$vm/qemu.pid"
image=ubuntu-24.04-server-cloudimg-amd64.img
url="https://cloud-images.ubuntu.com/releases/noble/release-20261213/$image"
sha=ce8aacfc51dca2628edf87901336f21d0443bb9961d8523e727f33d76c2c77e2

running() {
    [[ -f $pidfile ]] || return 1
    pid=$(<"$pidfile")
    [[ $pid =~ ^[1-9][0-9]+$ && -r /proc/$pid/cmdline ]] &&
        grep -Fzxq -- "$pidfile" "/proc/$pid/cmdline" &&
        [[ $(readlink "/proc/$pid/exe") == */qemu-system-x86_64 ]]
}

remote() {
    ssh -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=5 \
        -o ServerAliveInterval=10 -o ServerAliveCountMax=3 -o LogLevel=ERROR \
        -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$vm/known_hosts" \
        -i "$vm/id" -p 22221 ubuntu@127.0.0.1 "$@"
}

share() {
    timeout 20s smbclient //127.0.0.1/LoxBerryBackup -p 445 -A "$vm/auth" -c "$1"
}

wait_for_boot() {
    local previous=${1:-} now
    for _ in {1..120}; do
        running || { echo "Ubuntu QEMU process exited." >&2; return 1; }
        if now=$(remote 'cat /proc/sys/kernel/random/boot_id' </dev/null 2>/dev/null) &&
           [[ $now =~ ^[a-f0-9-]{36}$ && $now != "$previous" ]]; then
            remote 'timeout 300 cloud-init status --wait' </dev/null
            return 0
        fi
        sleep 2
    done
    echo "Timed out waiting for a new Ubuntu boot ID." >&2
    return 1
}

launch() {
    mkdir "$vm"
    local password
    password=$(<"$LAB/smb.pass")
    [[ $password =~ ^[a-zA-Z0-9]+$ ]] || exit 64
    printf 'username = hbguest\npassword = %s\n' "$password" > "$vm/auth"

    curl -fsSL --retry 4 --max-time 360 --proto '=https' --proto-redir '=https' \
        "$url" -o "$vm/$image"
    printf '%s  %s\n' "$sha" "$vm/$image" | sha256sum -c -
    qemu-img resize -f qcow2 "$vm/$image" 8G
    truncate -s 24G "$vm/volume.ext4"
    mkfs.ext4 -q -F -L HOSTBACKUP "$vm/volume.ext4"
    blkid -s UUID -o value "$vm/volume.ext4" > "$vm/volume.uuid"
    ssh-keygen -q -t ed25519 -N '' -f "$vm/id"
    printf 'instance-id: hb-ubuntu\nlocal-hostname: hb-ubuntu\n' > "$vm/meta-data"
    printf '#cloud-config\nssh_pwauth: false\nssh_authorized_keys:\n  - %s\n' \
        "$(<"$vm/id.pub")" > "$vm/user-data"
    cloud-localds "$vm/seed.iso" "$vm/user-data" "$vm/meta-data"
    local accel=(-accel tcg -cpu max)
    if [[ -r /dev/kvm && -w /dev/kvm ]]; then accel=(-accel kvm -cpu host); fi
    qemu-system-x86_64 -name hb-ubuntu "${accel[@]}" -m 1536 -smp 2 \
        -display none -monitor none -serial "file:$vm/serial.log" \
        -drive "file=$vm/$image,if=virtio,format=qcow2" \
        -drive "file=$vm/volume.ext4,if=virtio,format=raw" \
        -drive "file=$vm/seed.iso,media=cdrom,readonly=on,format=raw" \
        -netdev user,id=nas,hostfwd=tcp:127.0.0.1:22221-:22,hostfwd=tcp:127.0.0.1:445-:445 \
        -device virtio-net-pci,netdev=nas,romfile= -device virtio-rng-pci \
        -daemonize -pidfile "$pidfile"
    wait_for_boot
    remote 'sudo -n bash -se' <<'UBUNTU'
set -eu
. /etc/os-release
test "$ID" = ubuntu && test "$VERSION_ID" = 24.04 || exit 1
test "$(hostname)" = hb-ubuntu
test "$(cat /proc/1/comm)" = systemd
export DEBIAN_FRONTEND=noninteractive
apt_opts=(-o Acquire::Retries=4 -o Acquire::ForceIPv4=true -o DPkg::Lock::Timeout=180)
apt-get "${apt_opts[@]}" -qq update
apt-get "${apt_opts[@]}" -qq install -y --no-install-recommends samba
useradd --system --no-create-home --shell /usr/sbin/nologin hbguest
mkdir -p /srv/hb /etc/systemd/system/smbd.service.d
printf 'UUID=%s /srv/hb ext4 defaults,nosuid,nodev,noexec 0 2\n' "$(blkid -s UUID -o value /dev/vdb)" >> /etc/fstab
printf '[Unit]\nRequiresMountsFor=/srv/hb\nConditionPathIsMountPoint=/srv/hb\n' > /etc/systemd/system/smbd.service.d/volume.conf
systemctl daemon-reload
mount /srv/hb
install -d -m 0700 -o hbguest /srv/hb/LoxBerryBackup
cat >/etc/samba/smb.conf <<'SMB'
[global]
server role = standalone server
security = user
map to guest = Never
server min protocol = SMB2
disable netbios = yes
smb ports = 445
load printers = no
printcap name = /dev/null
[LoxBerryBackup]
path = /srv/hb/LoxBerryBackup
valid users = hbguest
guest ok = no
read only = no
wide links = no
SMB
testparm -s >/dev/null
systemctl enable smbd
UBUNTU
    printf '%s\n' "$password" "$password" | remote 'sudo -n smbpasswd -s -a hbguest'
    remote 'sudo -n systemctl restart smbd' </dev/null
}

record_boot() {
    local phase=$1
    remote 'sudo -n bash -se' <<'UBUNTU' | tee "$vm/$phase.txt"
set -eu
. /etc/os-release
test "$ID" = ubuntu && test "$VERSION_ID" = 24.04 || exit 1
test "$(hostname)" = hb-ubuntu
test "$(cat /proc/1/comm)" = systemd
systemctl is-active --quiet smbd
test "$(findmnt -nr -M /srv/hb -o SOURCE,FSTYPE)" = "/dev/vdb ext4"
echo "$PRETTY_NAME $(uname -r) $(smbd --version)"
echo "boot_id=$(cat /proc/sys/kernel/random/boot_id)"
echo "ext4_uuid=$(blkid -s UUID -o value /dev/vdb)"
UBUNTU
    grep -Fxq "ext4_uuid=$(<"$vm/volume.uuid")" "$vm/$phase.txt"
    grep -Eq '^boot_id=[0-9a-f-]{36}$' "$vm/$phase.txt"
    if [[ $phase == before ]]; then
        cat /proc/sys/kernel/random/uuid > "$vm/token"
        (cd "$vm" && share 'put token host-check')
    fi
    (cd "$vm" && share "get host-check $phase.token")
    cmp "$vm/token" "$vm/$phase.token"
}

case "$1" in
    start)
        launch
        record_boot before
        ;;
    reboot)
        running || exit 1
        previous=$(remote 'cat /proc/sys/kernel/random/boot_id' </dev/null)
        phase=after
        if [[ -e $vm/after.txt ]]; then
            grep -Fxq "boot_id=$previous" "$vm/after.txt"
            phase=final
        else
            grep -Fxq "boot_id=$previous" "$vm/before.txt"
        fi
        [[ $previous =~ ^[0-9a-f-]{36}$ ]]
        remote 'sudo -n systemd-run --on-active=2s /usr/bin/systemctl reboot' </dev/null
        wait_for_boot "$previous"
        record_boot "$phase"
        [[ $(sed -n 's/^boot_id=//p' "$vm/$phase.txt") != "$previous" ]]
        echo 'Ubuntu reboot confirmed. Same ext4 volume and SMB test file.'
        ;;
    stop)
        if running; then kill -TERM "$pid"; fi
        ;;
    *) exit 64 ;;
esac
