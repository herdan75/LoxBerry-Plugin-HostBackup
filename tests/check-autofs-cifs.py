"""Exercise the 1.2.6 upgrade on a transient systemd automount of run-cifs.sh's share."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def run(*args, **kwargs):
    return subprocess.check_output(args, text=True, timeout=45, **kwargs).strip()


def check(source):
    if (os.geteuid() != 0 or os.environ.get("HOSTBACKUP_RUN_CIFS_INTEGRATION") != "1"
            or not re.fullmatch(r"/tmp/hostbackup-cifs\.[A-Za-z0-9]+/source/network", str(source))
            or source.resolve() != source or not source.is_mount()
            or run("findmnt", "-rn", "-T", source, "-o", "FSTYPE,SOURCE") != "cifs //127.0.0.1/probe"):
        raise RuntimeError("Only the disposable loopback CIFS fixture is supported")
    # Keep the mount outside any recursively cleaned directory. Bind the real
    # CIFS filesystem on demand rather than opening another SMB connection.
    destination = Path(tempfile.mkdtemp(prefix="hostbackup-auto-", dir="/var/tmp"))
    unit = run("systemd-escape", "--path", destination)
    marker = source / ".loxberry-hostbackup-target"
    try:
        run("systemd-mount", "--automount=yes", "--collect", "--type=none", "--options=bind",
            source, destination)
        with marker.open("x") as stream:
            stream.write("fixture-marker\n")
        try:
            with tempfile.TemporaryDirectory() as directory:
                home = Path(directory)
                config = home / "config.json"
                config.write_text(json.dumps({"backup_root": str(destination), "metadata_mode": "portable-archive",
                                              "target_marker": "fixture-marker", "target_source": "systemd-1",
                                              "target_mountpoint": str(destination), "target_fstype": "autofs",
                                              "target_majmin": "0:57"}))
                env = dict(os.environ, LBHOMEDIR=directory, LBPCONFIGDIR=directory,
                           LBPDATADIR=str(home / "data"), LBPLOGDIR=str(home / "log"))
                for attempt in range(2):
                    if attempt:
                        run("systemctl", "stop", unit + ".mount")
                    # Opening the directory must activate CIFS, even without a marker lookup.
                    row = run("python3", "-I", ROOT / "bin/hostbackup-target.py", destination, "IDENTITY")
                    point, share, fs, _, auto = row.split()
                    assert (point, share, fs, auto) == (str(destination), "//127.0.0.1/probe", "cifs", "systemd-1"), row
                    info = json.loads(run("bash", ROOT / "bin/hostbackup.sh", "target-info", env=env))
                    assert info["status"] == "ok" and info["fs_type"] == "cifs", info
                    cfg = json.loads(config.read_bytes())
                    assert cfg["target_source"] == share and cfg["target_fstype"] == fs and not cfg["target_majmin"]
                    assert marker.read_text() == "fixture-marker\n"
        finally:
            marker.unlink()
    finally:
        run("systemd-mount", "--umount", destination)
        destination.rmdir()
    print("autofs/CIFS: real activation, legacy migration and remount passed.")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
