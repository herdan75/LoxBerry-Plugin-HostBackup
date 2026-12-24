"""Target registration and 1.2.6 upgrades, without a live mount or root.

Only the kernel mount lookup is substituted. The backend functions read real
markers and perform their normal locked JSON updates in a disposable directory.
"""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from test_runtime_safety import BASH, ROOT, function


MAP = "/opt/loxberry/system/autofs/auto.smb"
SHARE = r"//192.168.1.3/LoxBerry\x20Backup"
TOKEN = "66592259-874f-4648-b1aa-89c6a07ca573"
FUNCTIONS = (
    "json_get_string", "canonicalize_path", "path_has_symlink_component",
    "nearest_existing_path", "new_marker_token", "require_allowed_backup_root",
    "backup_target_device_id", "prepare_target_registration", "persist_target_registration",
    "migrate_target_registration", "verify_backup_target", "acquire_operation_lock",
)
SETUP = r'''
set -euo pipefail
umask 077
CONFIG_FILE="$PWD/config.json"
OPERATION_LOCK_FILE="$PWD/operation.lock"
TARGET_MARKER_NAME=".loxberry-hostbackup-target"
REGISTERED_ROOT="" REGISTERED_MARKER="" REGISTERED_MOUNTPOINT=""
REGISTERED_SOURCE="" REGISTERED_FSTYPE="" REGISTERED_MAJMIN=""
current_mount_value() {
  [ "$1" = "$TEST_TARGET" ] && [ "$2" = IDENTITY ] || return 91
  # Simulate a concurrent save after reading the old identity but before
  # taking the configuration lock. Do not rely on timing or sleeps.
  if [ -f replacement.json ]; then mv replacement.json "$CONFIG_FILE"; fi
  if [ -f first-mount ]; then cat first-mount; rm first-mount; return 0; fi
  [ -n "$TEST_MOUNT" ] || return 1
  printf '%s\n' "$TEST_MOUNT"
}
'''
REGISTER = r'''
prepare_target_registration "$TEST_TARGET"
printf '%s\n' "$REGISTERED_ROOT" "$REGISTERED_MARKER" "$REGISTERED_MOUNTPOINT" \
  "$REGISTERED_SOURCE" "$REGISTERED_FSTYPE" "$REGISTERED_MAJMIN"
'''
VERIFY = 'verify_backup_target "$TEST_TARGET" true\n'
EXISTING_ONLY = 'verify_backup_target "$TEST_TARGET" false existing-only\n'


@unittest.skipUnless(BASH and os.name == "posix", "Linux Bash backend required")
class TargetRegistrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shell = SETUP + "".join(function(name) for name in FUNCTIONS)

    def setUp(self):
        # The production root guard intentionally disallows /tmp and /run.
        parent = ROOT if ROOT.parts[1] not in ("tmp", "run") else Path("/var/tmp")
        fixture = tempfile.TemporaryDirectory(prefix=".hostbackup-target-", dir=parent)
        self.addCleanup(fixture.cleanup)
        self.base = Path(fixture.name).resolve()
        self.target = self.base / "LoxBerry Backup"
        self.target.mkdir()
        self.mountpoint = str(self.target).replace(" ", r"\x20")
        self.marker = self.target / ".loxberry-hostbackup-target"
        self.marker.write_text(TOKEN + "\n", encoding="ascii")
        self.config = self.base / "config.json"
        self.legacy = {
            "backup_root": str(self.target), "target_marker": TOKEN,
            "target_mountpoint": self.mountpoint, "target_source": MAP,
            "target_fstype": "autofs", "target_majmin": "0:57",
            "backup_mode": "full", "metadata_mode": "portable-archive",
            "retention_mode": "gfs", "integrity_enabled": True, "import_max_size_mb": 8192,
            "source_selection": {"policy": "local", "overrides": {"/mnt/source": False}},
        }
        self.config.write_text(json.dumps(self.legacy), encoding="utf-8")

    def check(self, action=VERIFY, *, status=0, fstype="cifs", source=SHARE, device="0:60",
              parent=MAP, mountpoint=None, unavailable=False):
        row = " ".join([mountpoint or self.mountpoint, source, fstype, device, parent])
        result = subprocess.run(
            [BASH, "--noprofile", "--norc", "-s"], cwd=self.base,
            input=self.shell + action, capture_output=True, text=True, timeout=15,
            env={"PATH": os.environ["PATH"], "TEST_TARGET": str(self.target),
                 "TEST_MOUNT": "" if unavailable else row},
        )
        self.assertEqual(result.returncode, status, result.stdout + result.stderr)
        return result.stdout.splitlines()

    def test_registration_uses_effective_share_and_preserves_raw_escaping(self):
        self.marker.unlink()
        registered = self.check(REGISTER)
        token = self.marker.read_text(encoding="ascii").strip()
        self.assertTrue(token)
        self.assertEqual(registered, [str(self.target), token, self.mountpoint, SHARE, "cifs", ""])
        self.assertEqual(self.check(REGISTER, device="0:81"), registered)

    def test_no_marker_created_if_mount_cannot_be_resolved_or_is_root(self):
        self.marker.unlink()
        for kwargs in ({"unavailable": True}, {"fstype": "autofs", "source": MAP, "parent": "-"},
                       {"mountpoint": "/", "source": "/dev/sda", "fstype": "ext4", "parent": "-"}):
            with self.subTest(**kwargs):
                self.check(REGISTER, status=1, **kwargs)
                self.assertEqual(list(self.target.iterdir()), [])

    def test_mount_changed_during_registration_does_not_get_a_marker(self):
        self.marker.unlink()
        (self.base / "first-mount").write_text(f"{self.mountpoint} //nas/old cifs 0:42 {MAP}\n")
        self.check(REGISTER, status=1)
        self.assertFalse((self.base / "first-mount").exists())
        self.assertFalse(self.marker.exists())

    def test_symlinked_marker_is_never_adopted(self):
        saved = self.base / "saved"
        self.marker.rename(saved)
        self.marker.symlink_to(saved)
        self.check(REGISTER, status=1)
        self.check(status=14)
        self.assertTrue(self.marker.is_symlink())
        self.assertEqual(saved.read_text(), TOKEN + "\n")
        self.assertEqual(json.loads(self.config.read_bytes()), self.legacy)

    def test_local_device_number_remains_mandatory_when_recorded(self):
        local = {"source": "/dev/sdb1", "fstype": "ext4", "parent": "-"}
        self.assertEqual(self.check(REGISTER, device="8:17", **local),
                         [str(self.target), TOKEN, self.mountpoint, "/dev/sdb1", "ext4", "8:17"])
        self.config.write_text(json.dumps(dict(self.legacy, target_source="/dev/sdb1",
                                               target_fstype="ext4", target_majmin="8:17")))
        self.check(device="8:17", **local)
        self.check(device="8:18", status=14, **local)

    def test_network_registrations_ignore_old_device_numbers_only(self):
        self.assertEqual(self.check('printf "<%s>" "$(backup_target_device_id autofs 0:57)"\n'), ["<>"])
        for fstype, source in (("cifs", SHARE), ("smb3", SHARE), ("nfs4", "nas:/backup")):
            with self.subTest(fstype=fstype):
                self.config.write_text(json.dumps(dict(self.legacy, target_fstype=fstype, target_source=source)))
                self.check(fstype=fstype, source=source, parent="-")
                self.check(fstype=fstype, source=source + "-other", parent="-", status=14)

    def test_matching_automount_migrates_once_and_pins_the_actual_source(self):
        for fstype in ("cifs", "smb3"):
            with self.subTest(fstype=fstype):
                self.config.write_text(json.dumps(self.legacy))
                self.check(fstype=fstype)
                expected = dict(self.legacy, target_source=SHARE, target_fstype=fstype, target_majmin="")
                self.assertEqual(json.loads(self.config.read_bytes()), expected)
                self.assertEqual(self.config.stat().st_mode & 0o777, 0o600)
                pinned = self.config.stat().st_ino
                self.check(fstype=fstype, device="0:97")
                self.check(fstype=fstype, source="//192.168.1.4/other", status=14)
                self.check(fstype="smb3" if fstype == "cifs" else "cifs", status=14)
                self.assertEqual(self.config.stat().st_ino, pinned)
                self.assertEqual(json.loads(self.config.read_bytes()), expected)
                self.assertEqual(self.marker.read_text(), TOKEN + "\n")

    def test_legacy_mismatch_never_rebinds_or_creates_marker(self):
        before = self.config.read_bytes()
        for kwargs in ({"parent": "-"}, {"parent": "/opt/other/auto.smb"}, {"mountpoint": "/mnt/other"},
                       {"fstype": "ext4", "source": "/dev/sdb1"}, {"unavailable": True}):
            with self.subTest(**kwargs):
                self.check(status=14, **kwargs)
                self.assertEqual(self.config.read_bytes(), before)
                self.assertEqual(self.marker.read_text(), TOKEN + "\n")
        self.marker.write_text("foreign\n")
        self.check(status=14)
        self.assertEqual(self.marker.read_text(), "foreign\n")
        self.marker.unlink()
        self.check(status=14)
        self.assertFalse(self.marker.exists())
        self.assertEqual(self.config.read_bytes(), before)

    def test_existing_only_never_writes_or_repairs_registration(self):
        before = self.config.read_bytes()
        self.check(EXISTING_ONLY)
        self.assertEqual(self.config.read_bytes(), before)
        self.config.write_text(json.dumps(dict(self.legacy, target_marker="")))
        self.marker.unlink()
        self.check(EXISTING_ONLY, status=14)
        self.assertFalse(self.marker.exists())
        self.assertEqual(json.loads(self.config.read_bytes())["target_marker"], "")

    def test_concurrent_new_target_is_not_overwritten_by_stale_migration(self):
        replacement = dict(self.legacy, target_source="/opt/other/auto.smb")
        (self.base / "replacement.json").write_text(json.dumps(replacement))
        self.check(status=14)
        self.assertEqual(json.loads(self.config.read_bytes()), replacement)
        self.assertEqual(self.marker.read_text(), TOKEN + "\n")

    def test_concurrent_identical_migration_preserves_newer_settings(self):
        replacement = dict(self.legacy, target_source=SHARE, target_fstype="cifs",
                           target_majmin="", retention_mode="count")
        (self.base / "replacement.json").write_text(json.dumps(replacement))
        self.check()
        self.assertEqual(json.loads(self.config.read_bytes()), replacement)
