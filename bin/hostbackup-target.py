#!/usr/bin/env python3
"""Resolve the mount visible at an opened backup directory, including autofs."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def select_mount(rows, mount_id):
    """Never guess visibility from findmnt row order or the device number."""
    by_id = {}
    for row in rows:
        key = str(row["id"])
        if key in by_id:
            raise ValueError("Doppelte Mount-ID.")
        by_id[key] = row
    current = by_id.get(str(mount_id))
    if not current or current.get("fstype") == "autofs":
        raise ValueError("Backup-Ziel ist nicht vollstaendig eingebunden.")
    if (not all(isinstance(current.get(k), str) and current[k] for k in ("target", "source", "fstype"))
            or not re.fullmatch(r"[0-9]+:[0-9]+", current.get("maj:min") or "")):
        raise ValueError("Unvollstaendige Mount-Identitaet.")
    parent = by_id.get(str(current["parent"]))
    # Only this direct relationship can authenticate the old automount map.
    auto_source = None
    if parent and parent["fstype"] == "autofs" and parent["target"] == current["target"]:
        auto_source = parent["source"]
        # The standard LoxBerry map constructs //<key>/<share> directly.
        # Refuse a different share even if its contents include a copied marker.
        match = re.fullmatch(r"/media/smb/([^/]+/[^/]+)", current["target"])
        if (match and auto_source == "/opt/loxberry/system/autofs/auto.smb"
                and current["fstype"] in ("cifs", "smb3") and current["source"] != "//" + match[1]):
            raise ValueError("SMB-Quelle stimmt nicht mit dem LoxBerry-Zielpfad ueberein.")
    return current, auto_source


def resolve_mount(path, raw=False):
    # O_DIRECTORY triggers automounts even when stat(path) sees only autofs.
    # Keep the fd open while matching its namespace-local ID. Never persist it.
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = Path(f"/proc/self/fdinfo/{fd}").read_text(encoding="ascii")
        match = re.search(r"^mnt_id:\s*([0-9]+)$", info, re.M)
        if not match:
            raise ValueError("Keine Mount-ID fuer das Zielverzeichnis.")
        # Preserve findmnt's original escaping for shell configs and its
        # decoded JSON representation for existing repository descriptors.
        columns = "ID,PARENT,TARGET,SOURCE,FSTYPE,MAJ:MIN"
        options = ["-rn"] if raw else ["--json", "--list"]
        findmnt = "/usr/bin/findmnt" if os.path.isfile("/usr/bin/findmnt") else "/bin/findmnt"
        data = subprocess.check_output(
            [findmnt, *options, "-o", columns],
            env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C.UTF-8"},
            stderr=subprocess.DEVNULL, timeout=30)
        if raw:
            names = columns.lower().split(",")
            rows = (dict(zip(names, os.fsdecode(line).split(" "))) for line in data.split(b"\n") if line)
        else:
            rows = json.loads(data)["filesystems"]
        return select_mount(rows, match[1])
    finally:
        os.close(fd)


if __name__ == "__main__":
    try:
        mount, automount = resolve_mount(sys.argv[1], raw=True)
        field = sys.argv[2]
        if field == "IDENTITY":
            print(mount["target"], mount["source"], mount["fstype"], mount["maj:min"], automount or "-")
        else:
            print(mount[field.lower()])
    except (KeyError, ValueError, TypeError, OSError, subprocess.SubprocessError):
        sys.exit("Mount-Identitaet des Backup-Ziels konnte nicht sicher bestimmt werden.")
