#!/bin/bash
# Controller for an isolated client. Only loopback has access to SSH.
set -euo pipefail
umask 077
[[ $EUID == 0 && ${LAB:-} == /* && -d $LAB && $LAB != / && $# == 1 ]] || exit 64
here=$(cd "$(dirname "$0")" && pwd)
vm=$LAB/dietpi
pidfile=$vm/qemu.pid
loopdev=
running() {
    [[ -f $pidfile ]] || return 1
    pid=$(<"$pidfile")
    [[ $pid =~ ^[1-9][0-9]+$ && -r /proc/$pid/cmdline ]] &&
        grep -Fzxq -- "$pidfile" "/proc/$pid/cmdline" &&
        [[ $(readlink "/proc/$pid/exe") == */qemu-system-x86_64 ]]
}
client() {
    timeout 900 ssh -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=6 \
        -o ServerAliveInterval=12 -o ServerAliveCountMax=4 -o LogLevel=ERROR \
        -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$vm/known_hosts" \
        -i "$vm/key" -p 22222 root@127.0.0.1 "$@" </dev/null
}
detach() {
    if mountpoint -q "$vm/root"; then umount "$vm/root" || return 1; fi
    if [[ -n $loopdev ]]; then losetup -d "$loopdev"; loopdev=; fi
}
prepare() {
    mkdir "$vm" "$vm/root"
    cd "$vm"
    curl -fsSL --retry 4 --max-time 400 --proto '=https' --proto-redir '=https' \
        https://dietpi.com/downloads/images/DietPi_VM-x86_64-Trixie.qcow2 -o dietpi.qcow2
    echo '02d179fcf22c7cc1493886c488b484acc3cf8f3364c622fb5d53b1edd474ab43  dietpi.qcow2' | sha256sum -c -
    curl -fsSL --retry 4 --proto '=https' --proto-redir '=https' \
        https://raw.githubusercontent.com/LoxBerry-Project/Loxberry_Installer/29666d946a95f4f43a7f729e3f3e724197986ad4/install.sh -o install.sh
    echo '4ef86ab90a47f8f97a5ac733bdd75ea12b733ea0027b27a0138f146d851c5f36  install.sh' | sha256sum -c -
    ssh-keygen -q -t ed25519 -N '' -f key
    qemu-img convert -f qcow2 -O raw dietpi.qcow2 root.img
    truncate -s 12G root.img
    truncate -s 16G restore.ext4
    mkfs.ext4 -q -F -L HB_RESTORE restore.ext4
    trap detach EXIT
    loopdev=$(losetup --find --show --partscan root.img)
    udevadm settle
    mount -t ext4 -o nosuid,nodev,noexec "${loopdev}p1" root
    test -f root/boot/dietpi.txt
    sed -i -E "\|^[[:space:]]*linux[[:space:]]+/boot/vmlinuz|s/$/ console=tty0 console=ttyS0,115200/" root/boot/grub/grub.cfg
    test ! -e root/lab
    mkdir -m 755 root/lab
    touch root/lab/.practice
    cp install.sh "$LAB/smb.pass" "$here"/{lox-setup,exercise}.sh root/lab/
    # The first-run upgrade also contacts distribution mirrors before
    # OpenSSH becomes available. Keep connection retries bounded there too.
    printf 'Acquire::Retries "3";\nAcquire::ForceIPv4 "true";\nAcquire::https::Timeout "30";\n' >root/etc/apt/apt.conf.d/90-lab
    install -d -m 700 root/root/.ssh
    install -m 600 key.pub root/root/.ssh/authorized_keys
    # DietPi replaces Dropbear with OpenSSH on first run. Trust only the
    # fresh test OpenSSH host key, even if the first poll hits Dropbear.
    install -d -m 755 root/etc/ssh
    ssh-keygen -q -t ed25519 -N '' -f root/etc/ssh/ssh_host_ed25519_key
    printf '[127.0.0.1]:22222 %s\n' "$(<root/etc/ssh/ssh_host_ed25519_key.pub)" >known_hosts
    sed -i -e 's/^AUTO_SETUP_AUTOMATED=.*/AUTO_SETUP_AUTOMATED=1/' \
        -e "s/^AUTO_SETUP_GLOBAL_PASSWORD=.*/AUTO_SETUP_GLOBAL_PASSWORD=$(openssl rand -hex 18)/" \
        -e 's/^AUTO_SETUP_SSH_SERVER_INDEX=.*/AUTO_SETUP_SSH_SERVER_INDEX=-2/' \
        -e 's/^CONFIG_CHECK_CONNECTION_IP=.*/CONFIG_CHECK_CONNECTION_IP=10.0.2.2/' \
        -e 's/^CONFIG_G_CHECK_URL_ATTEMPTS=.*/CONFIG_G_CHECK_URL_ATTEMPTS=4/' \
        -e 's/^CONFIG_NTP_MODE=.*/CONFIG_NTP_MODE=0/' \
        -e 's/^CONFIG_ENABLE_IPV6=.*/CONFIG_ENABLE_IPV6=0/' \
        -e 's/^AUTO_SETUP_SWAPFILE_SIZE=.*/AUTO_SETUP_SWAPFILE_SIZE=0/' \
        -e 's/^SURVEY_OPTED_IN=.*/SURVEY_OPTED_IN=0/' root/boot/dietpi.txt
    printf '\nAUTO_SETUP_SSH_PUBKEY=%s\n' "$(<key.pub)" >>root/boot/dietpi.txt
    # First-run package cleanup must not remove the kernel that is still
    # running before the scheduled reboot into the updated system.
    cat >root/boot/Automation_Custom_PreScript.sh <<'PREPARE'
#!/bin/bash
set -eu
apt-mark manual "linux-image-$(uname -r)"
PREPARE
    chmod 755 root/boot/Automation_Custom_PreScript.sh
    cat >root/boot/Automation_Custom_Script.sh <<'FINISH'
#!/bin/bash
set -eu
test "$(cat /boot/dietpi/.install_stage)" = 2
cat /proc/sys/kernel/random/boot_id >/lab/first-run
# Also cover images configured to finish setup without a reboot.
systemd-run --on-active=45s /usr/bin/systemctl reboot
FINISH
    chmod 755 root/boot/Automation_Custom_Script.sh
    cat >root/lab/provision.sh <<'PROVISION'
#!/bin/bash
set -eu
cd /lab
test -f .practice && test "$(cat /boot/dietpi/.install_stage)" = 2
trap 'touch /lab/install.failed' ERR
export TERM=xterm G_INTERACTIVE=0 DEBIAN_FRONTEND=noninteractive
# Keep the running VM kernel while the installer changes the APT sources.
apt-mark manual "linux-image-$(uname -r)"
printf 'timeout = 25\ntries = 3\ninet4_only = on\n' >/lab/wgetrc
export WGETRC=/lab/wgetrc
printf 'connect-timeout = 20\nmax-time = 150\nretry = 2\nipv4\n' >/lab/.curlrc
export CURL_HOME=/lab
# Use the official installer's Git mode with the exact release tag.
# This avoids reliance on the shared runner's anonymous release API quota.
bash /lab/install.sh -b 4.0.1.7.1 > /lab/install.log 2>&1
grep -Fxq af5adf3d75f5c7707e5f703a8ace0ff223e2653c /opt/loxberry/.git/HEAD
mv /opt/loxberry/.git /lab/revision
grep -Fq 'WE ARE DONE' /lab/install.log
test -s /opt/loxberry/config/system/general.json
# Keep this installation at the selected version during the reboot.
rm -f /opt/loxberry/config/system/do_lbupdate
cfg=/opt/loxberry/config/system/general.json
jq '.Base.Sendstatistic=0' "$cfg" > /lab/general.tmp
cat /lab/general.tmp > "$cfg"
rm /lab/general.tmp
DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=3 -y install --no-install-recommends \
    acl attr libcap2-bin curl rsync jq cifs-utils smbclient unzip >> /lab/install.log 2>&1
cat /proc/sys/kernel/random/boot_id >/lab/installed
sync
systemctl reboot
PROVISION
    detach
    trap - EXIT
    test -c /dev/kvm
    qemu-system-x86_64 -name hb-dietpi -accel kvm -cpu host -m 3072 -smp 2 \
        -display none -monitor none -serial "file:$vm/serial.log" -rtc base=utc \
        -drive "file=$vm/root.img,format=raw,if=virtio" \
        -drive "file=$vm/restore.ext4,format=raw,if=virtio" -device virtio-rng-pci \
        -netdev user,id=lan,ipv6=off,hostfwd=tcp:127.0.0.1:22222-:22 \
        -device virtio-net-pci,netdev=lan,romfile= -daemonize -pidfile "$pidfile"
}
wait_ready() {
    local stage=$1 max=$2 msg result previous="" stalled=0
    for (( n=1; n<=max; n++ )); do
        running || { echo 'DietPi QEMU stopped'; return 1; }
        # Compare contents directly. Quiet cmp may short-circuit on the
        # zero stat size of a procfs file even for identical boot IDs.
        if result=$(client "test ! -f /lab/install.failed && test ! -f /tmp/.dietpi-login_firstrun_setup_err || { echo failed; exit 0; }
                test -s /lab/$stage && boot=\$(cat /proc/sys/kernel/random/boot_id) &&
                test -n \"\$boot\" && previous=\$(cat /lab/$stage) && test -n \"\$previous\" && test \"\$boot\" != \"\$previous\" && echo ready" 2>/dev/null); then
            [[ $result != *failed* ]] || return 1
            if [[ $result == *ready* ]]; then return 0; fi
        fi
        if (( n % 12 == 0 )); then
            msg=$(client 'wc -c /lab/install.log /var/lib/dietpi/logs/dietpi-firstrun-setup.log /var/log/dpkg.log 2>/dev/null' 2>/dev/null || :)
            if [[ $stage == installed && -n $msg && $msg == "$previous" ]]; then
                (( ++stalled < 3 )) || return 1
            else
                stalled=0
            fi
            previous=$msg
            printf 'Waiting for %s %s\n' "$stage" "$msg"
        fi
        sleep 5
    done
    return 1
}
diagnose() {
    # Omit anything that might contain generated credentials or config.
    set +e
    tail -c 26000 "$vm/serial.log" | tr '\r' '\n' | grep -Eai 'failed|error|kernel panic|unable|timeout|not found|dietpi-.*service' | grep -Eiv 'password|secret|token|key|pin=' | tail -25
    client 'cat /boot/dietpi/.install_stage; systemctl --failed --no-pager
        ls /lab/{first-run,installed,install.failed} 2>/dev/null || :
        systemctl show hb-install -p ActiveState -p Result -p ExecMainStatus
        ps -eo pid,ppid,etime,stat,wchan:20,comm --forest | grep -Ei "install|apt|dpkg|curl|wget|debian|gpg|whiptail|dietpi|bash|sleep|debconf|perl|python|node|yarn|systemctl" | tail -42
        grep -E "WE ARE DONE|Installing [0-9]+ packages|Successfully installed all queued packages" /lab/install.log | tail -4
        tail -c 4000 /lab/install.log | tr "\r" "\n" | grep -Eiv "passw|secret|token|key|pin=|://.*@|credential" | cut -c1-180 | tail -24
        grep -aihE "failed|error|^E:|^W:|unable|not found|fatal" /lab/install.log /var/lib/dietpi/logs/dietpi-firstrun-setup.log 2>/dev/null | grep -Eiv "password|secret|token|key|pin=|://.*@" | cut -c1-180 | tail -30'
    # If setup failed before OpenSSH started, read only the failed VM's
    # setup diagnostics, with no access to any host block device.
    if running; then
        kill -TERM "$pid"
        for _ in {1..20}; do running || break; sleep .5; done
    fi
    if ! running && [[ -f $vm/root.img ]]; then
        loopdev=$(losetup --read-only --offset 1048576 --find --show "$vm/root.img") || exit 1
        trap detach EXIT
        for file in /boot/dietpi/.install_stage /var/lib/dietpi/logs/dietpi-firstboot.log /var/lib/dietpi/logs/dietpi-firstrun-setup.log /lab/install.log; do
            echo "Checking $file"
            if [[ $file == */dietpi-firstrun-setup.log ]]; then
                debugfs -R "cat $file" "$loopdev" 2>/dev/null | tr '\r' '\n' | grep -Eiv 'passw|secret|token|key|pin=|://.*@|credential' | cut -c1-155 | tail -16
            fi
            debugfs -R "cat $file" "$loopdev" 2>/dev/null | tr '\r' '\n' | grep -Eai '^[0-2]$|failed|error|^E:|warning|fatal|unable|timeout|not found|could not|G_CHECK_NET|NO_PUBKEY' | grep -Eiv 'password|secret|token|key|pin=|://.*@' | cut -c1-160 | tail -16
        done
    fi
    exit 1
}
case $1 in
    start)
        prepare
        wait_ready first-run 145 || diagnose
        scp -O -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=10 \
            -o UserKnownHostsFile="$vm/known_hosts" -P 22222 -i "$vm/key" \
            "$LAB"/{1.2.6,candidate}.zip root@127.0.0.1:/lab/
        client 'test "$(cat /boot/dietpi/.install_stage)" = 2 && cat /boot/dietpi/.version && systemd-run --unit=hb-install /bin/bash /lab/provision.sh'
        ;;
    installed)
        wait_ready installed 290 || diagnose
        client 'timeout 150 systemctl is-system-running --wait || :; test -s /opt/loxberry/config/system/general.json && cat /proc/sys/kernel/random/boot_id' || diagnose
        ;;
    before|after|verify) client "bash /lab/exercise.sh $1" ;;
    stop) if running; then kill -TERM "$pid"; fi ;;
    *) exit 64 ;;
esac
