"""Visible target mount and the separate shell / portable descriptor formats."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def helper(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "bin" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


target = helper("hostbackup-target")
repository = helper("hostbackup-repository")
MAP = "/opt/loxberry/system/autofs/auto.smb"
PATH = "/media/smb/192.168.1.3/LoxBerryBackup"
AUTO = {"id": 131, "parent": 29, "target": PATH, "source": MAP, "fstype": "autofs", "maj:min": "0:40"}
DATA = {"id": 84, "parent": 131, "target": PATH, "source": "//192.168.1.3/LoxBerryBackup",
        "fstype": "cifs", "maj:min": "0:60"}


class MountTests(unittest.TestCase):
    def test_visible_layer_is_selected_by_id_in_either_order(self):
        for rows in ([AUTO, DATA], [DATA, AUTO]):
            self.assertEqual(target.select_mount(rows, "84"), (DATA, MAP))

    def test_no_fallback_to_another_layer_or_an_unresolved_map(self):
        for rows, visible in (([AUTO], 131), ([AUTO, DATA], 131), ([DATA], 99), ([DATA, DATA], 84),
                              ([dict(DATA, source="")], 84), ([dict(DATA, **{"maj:min": ""})], 84)):
            with self.subTest(rows=rows, visible=visible), self.assertRaises(ValueError):
                target.select_mount(rows, visible)

    def test_loxberry_map_rejects_a_different_server_or_share(self):
        for other in ("//192.168.1.4/LoxBerryBackup", "//192.168.1.3/Other"):
            with self.assertRaises(ValueError):
                target.select_mount([AUTO, dict(DATA, source=other)], 84)

    def test_unrelated_map_cannot_authenticate_share(self):
        for other in (dict(AUTO, target="/media"), dict(AUTO, id=139), dict(AUTO, fstype="ext4")):
            self.assertEqual(target.select_mount([other, DATA], 84), (DATA, None))

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux procfs")
    def test_raw_escaped_names_and_unrelated_container_mounts(self):
        # Kernel-internal //deleted labels occur on systemd-nspawn hosts.
        rows = (b"5 1 /proc/kmsg tmpfs[/.#proc-kmsg//deleted] tmpfs 0:20\n"
                b"84 131 /media/NAS\\x20A //nas/Share\\x20A cifs 0:60\n"
                b"131 29 /media/NAS\\x20A /opt/auto.smb autofs 0:40\n")
        with patch.object(Path, "read_text", return_value="mnt_id:\t84\n"), \
                patch.object(subprocess, "check_output", return_value=rows):
            mount, parent = target.resolve_mount(ROOT, raw=True)
        self.assertEqual(mount["source"], r"//nas/Share\x20A")
        self.assertEqual(parent, "/opt/auto.smb")

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux procfs")
    def test_portable_descriptor_never_persists_volatile_ids(self):
        share = dict(DATA, target="/media/smb/nas/Share A", source="//nas/Share A")
        rows = json.dumps({"filesystems": [dict(AUTO, target=share["target"]), share]}).encode()
        with patch.object(Path, "read_text", return_value="mnt_id:\t84\n"), \
                patch.object(subprocess, "check_output", return_value=rows):
            self.assertEqual(repository.mount_identity(ROOT),
                             {"target": share["target"], "source": "//nas/Share A", "fstype": "cifs"})

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux procfs")
    def test_live_directory_and_symlink_rejection(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "Sicherung Büro"
            path.mkdir()
            device = path.stat().st_dev
            mount, _ = target.resolve_mount(path, raw=True)
            self.assertEqual(mount["maj:min"], f"{os.major(device)}:{os.minor(device)}")
            self.assertEqual(repository.mount_identity(path)["fstype"], mount["fstype"])
            link = path.with_name("link")
            link.symlink_to(path)
            with self.assertRaises(repository.RepositoryError):
                repository.mount_identity(link)
