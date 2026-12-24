"""A settings save must not silently replace an already registered target.

Set HOSTBACKUP_TEST_BACKEND to a trusted unpacked bin/hostbackup.sh to audit
an earlier build. Only the registration functions and CLI dispatcher run.
Mount tuples, root permission and cron are isolated from the host.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
BACKEND = Path(os.environ.get("HOSTBACKUP_TEST_BACKEND", ROOT / "bin/hostbackup.sh")).resolve()
SHARE = "//nas/Backup"
MAP = "/opt/loxberry/system/autofs/auto.smb"
TOKEN = "registered-target-0001"


@unittest.skipUnless(os.name == "posix" and shutil.which("bash"), "Linux Bash backend required")
class TargetResaveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        code = BACKEND.read_text(encoding="utf-8")
        # Extract the production path including any new registration helpers.
        logic = code[code.index("\njson_get_string() {"):code.index("\nstrict_child_path() {")]
        dispatch = code[code.index('\naction="${1:-}"\n'):]
        cls.script = "set -euo pipefail\n" + logic + r'''
CONFIG_FILE="$PWD/config.json"
TARGET_MARKER_NAME=".loxberry-hostbackup-target"
require_root_for_write() { :; }
acquire_operation_lock() { :; }
install_schedule() { touch "$PWD/installed"; }
current_mount_value() {
  [ "$2" = IDENTITY ] || return 92
  printf '%s\n' "$FIXTURE_MOUNT"
}
''' + dispatch

    def setUp(self):
        parent = ROOT if ROOT.parts[1] not in ("tmp", "run") else Path("/var/tmp")
        fixture = tempfile.TemporaryDirectory(prefix=".target-resave-", dir=parent)
        self.addCleanup(fixture.cleanup)
        self.base = Path(fixture.name).resolve()
        self.config = self.base / "config.json"
        self.target = self.base / "Share"
        self.target.mkdir()
        self.marker = self.target / ".loxberry-hostbackup-target"
        self.marker.write_text(TOKEN + "\n")
        self.saved = {"backup_root": str(self.target), "target_marker": TOKEN,
                      "target_mountpoint": str(self.target), "target_source": SHARE,
                      "target_fstype": "cifs", "target_majmin": "", "keep_backups": 4,
                      "metadata_mode": "portable-archive", "backup_mode": "full"}

    def save(self, *, source=SHARE, fstype="cifs", device="0:99", parent="-",
             target=None, mountpoint=None, reject=False):
        self.config.write_text(json.dumps(self.saved))
        before = self.config.read_bytes()
        old_marker = self.marker.read_bytes() if self.marker.exists() else None
        target = target or self.target
        row = f"{mountpoint or target} {source} {fstype} {device} {parent}"
        args = ["save-config", str(target), "", "false", "false", "7", "false", "daily", "02:00",
                "0", "1", "*", "0", "1", "", "", "true", "full", "", "false", "",
                "true", "true", "true", "true", "portable-archive"]
        result = subprocess.run(
            ["bash", "--noprofile", "--norc", "-s", "--", *args],
            input=self.script, cwd=self.base, capture_output=True, text=True, timeout=15,
            env={"PATH": os.environ["PATH"], "FIXTURE_MOUNT": row,
                 "LBP_BINDIR": str(BACKEND.parent), "PYTHONDONTWRITEBYTECODE": "1"},
        )
        if reject:
            self.assertNotEqual(result.returncode, 0, "Save accepted an unverified replacement target")
            self.assertEqual(self.config.read_bytes(), before)
            self.assertFalse((self.base / "installed").exists())
        else:
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertTrue((self.base / "installed").exists())
            self.assertEqual(json.loads(self.config.read_bytes())["keep_backups"], 7)
        self.assertEqual(self.marker.read_bytes() if self.marker.exists() else None, old_marker)
        return json.loads(self.config.read_bytes())

    def test_same_share_with_new_device_accepts_retention_change(self):
        self.saved["target_majmin"] = "0:57"
        current = self.save()
        self.assertEqual((current["target_marker"], current["target_source"], current["target_majmin"]),
                         (TOKEN, SHARE, ""))

    def test_retention_save_preserves_custom_import_limit(self):
        self.saved.update(import_max_size_mb=1024, include_runtime_logs=True)
        current = self.save()
        self.assertEqual(current["import_max_size_mb"], 1024)
        self.assertIs(current["include_runtime_logs"], True)

    def test_missing_marker_cannot_be_recreated_by_unrelated_save(self):
        self.marker.unlink()
        self.save(reject=True)

    def test_other_marker_cannot_be_adopted_by_unrelated_save(self):
        self.marker.write_text("foreign-target\n")
        self.save(reject=True)

    def test_other_share_with_copied_marker_is_still_rejected(self):
        self.save(source="//nas/Archive", reject=True)

    def test_local_parent_cannot_replace_unmounted_share(self):
        self.marker.unlink()
        self.save(mountpoint=self.base, source="/dev/sdb1", fstype="ext4", device="8:17", reject=True)

    def test_replaced_local_device_is_rejected(self):
        self.saved.update(target_source="/dev/sdb1", target_fstype="ext4", target_majmin="8:17")
        self.save(source="/dev/sdb1", fstype="ext4", device="8:18", reject=True)

    def test_matching_old_autofs_configuration_can_be_saved(self):
        self.saved.update(target_source=MAP, target_fstype="autofs", target_majmin="0:57")
        current = self.save(parent=MAP)
        self.assertEqual((current["target_marker"], current["target_source"], current["target_fstype"]),
                         (TOKEN, SHARE, "cifs"))

    def test_nonmatching_automount_map_cannot_be_adopted(self):
        self.saved.update(target_source=MAP, target_fstype="autofs", target_majmin="0:57")
        self.save(parent="/etc/auto.other", reject=True)

    def test_explicit_change_to_another_directory_is_still_supported(self):
        new = self.base / "Different"
        new.mkdir()
        current = self.save(target=new, source="//nas/Different")
        self.assertEqual(current["backup_root"], str(new))
        self.assertEqual(current["target_source"], "//nas/Different")
        self.assertNotEqual(current["target_marker"], TOKEN)
        self.assertEqual((new / self.marker.name).read_text().strip(), current["target_marker"])


if __name__ == "__main__":
    unittest.main()
