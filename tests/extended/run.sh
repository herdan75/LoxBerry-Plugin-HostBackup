#!/bin/bash
# Disposable Ubuntu runner only. No input mountpoint, credentials or production NAS.
set -euo pipefail
if [[ "${HOSTBACKUP_CIFS_STRESS:-}" != 1 || "$(id -u)" != 0 || ( "$#" != 2 && "$#" != 3 ) || ! -d /run/systemd/system ]]; then
  echo 'Requires opt-in, root, a disposable systemd runner and both published plugin ZIPs.' >&2
  exit 64
fi
umask 077
cd_path="$(dirname "$(realpath "${BASH_SOURCE[0]}")")"
exec env -i HOSTBACKUP_CIFS_STRESS=1 LC_ALL=C.UTF-8 PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root \
  python3 -I -u "$cd_path/stress.py" "$@"
