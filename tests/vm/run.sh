#!/bin/bash
# Run only on the disposable GitHub runner. Inputs must be the verified
# release ZIPs and optionally a candidate ZIP produced in the same job.
set -euo pipefail
[[ $EUID == 0 && ${HOSTBACKUP_VM_TEST:-} == 1 && ( $# == 2 || $# == 3 ) ]] || exit 64
[[ $(uname -m) == x86_64 && -s $1 && -s $2 ]] || exit 64
if (( $# == 3 )); then
    [[ -f $3 && ! -L $3 && -s $3 ]] || exit 64
    sha256sum -- "$3"
fi
printf '%s  %s\n' \
  8f386d3b0388621630e0815046de2625bf7ac6136aef7cc98523c3a656511e20 "$1" \
  f1dbaedd17c861628660f7f0db061423979975089dbe8f17f979e623da684276 "$2" | sha256sum -c -
lab=$(mktemp -d /tmp/hbvm.XXXXXXXX)
images="hostbackup-vm-${lab##*.}"
images="${images,,}"
cleanup() {
    # Do not recursively remove anything while a filesystem is mounted.
    docker rm -f "$images-server" "$images-guest" >/dev/null 2>&1 || true
    docker image rm "$images:guest" "$images:server" >/dev/null 2>&1 || true
    if mountpoint -q "$lab/share"; then umount "$lab/share" || return 1; fi
    [[ $lab == /tmp/hbvm.???????? && ! -L $lab ]] && rm -rf --one-file-system -- "$lab"
}
trap cleanup EXIT
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
docker build --target guest -t "$images:guest" "$here"
docker build --target server -t "$images:server" "$here"
docker create --name "$images-guest" "$images:guest" /bin/true
mkdir "$lab"/{root,disk,share}
docker export "$images-guest" | tar -C "$lab/root" -xpf - --numeric-owner
cp "$1" "$lab/root/lab/1.2.6.zip"
cp "$2" "$lab/root/lab/1.2.7.zip"
if (( $# == 3 )); then cp -- "$3" "$lab/root/lab/candidate.zip"; fi
cp "$lab/root"/boot/vmlinuz-* "$lab/disk/kernel"
cp "$lab/root"/boot/initrd.img-* "$lab/disk/initrd"
truncate -s 4G "$lab/disk/root.ext4"
mkfs.ext4 -q -F -d "$lab/root" "$lab/disk/root.ext4"
truncate -s 1G "$lab/disk/restore.ext4"
mkfs.ext4 -q -F "$lab/disk/restore.ext4"
truncate -s 2G "$lab/samba.ext4"
mkfs.ext4 -q -F "$lab/samba.ext4"
mount -o loop,nosuid,nodev,noexec "$lab/samba.ext4" "$lab/share"
mkdir -m 777 "$lab/share/backup"
accel=()
if [[ -c /dev/kvm ]]; then accel=(--device /dev/kvm); fi
# Only the throwaway virtual disk and SMB test directory enter this container.
timeout -k 20 1500 docker run --name "$images-server" --network none \
    "${accel[@]}" -v "$lab/disk:/disk" -v "$lab/share/backup:/share" "$images:server"
