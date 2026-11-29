"""Real preflight and export-status functions on disposable targets only."""

import base64
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tarfile
import unittest

import test_runtime_safety as runtime


@unittest.skipUnless(runtime.BASH and Path(runtime.BASH).exists(), "Bash is required")
class SpaceExportStatusTests(unittest.TestCase):
    setUp = runtime.RuntimeSafetyTests.setUp
    run_shell = runtime.RuntimeSafetyTests.run_shell

    def preflight(self, env, extra="", call="preflight_backup"):
        result = self.run_shell(runtime.PREFLIGHT_MOCKS + "\n" + extra + "\n" + call,
                                runtime.PREFLIGHT_FUNCTIONS, env)
        self.assertEqual(result.stderr, "")
        self.assertFalse((self.root / "copy-called").exists())
        return json.loads(result.stdout)

    def test_failed_or_malformed_space_is_never_zero_or_acceptable(self):
        for env, call in (({"SPACE_DF_STATUS": "1"}, "preflight_backup"),
                          ({"FREE_MB": "invalid"}, 'result="$(preflight_backup)"; echo "$result"'),
                          ({"FREE_MB": "9"*30}, 'if ! result="$(preflight_backup)"; then exit 99; fi; echo "$result"')):
            with self.subTest(env=env, call=call):
                data = self.preflight(env, call=call)
                self.assertEqual(data["status"], "error")
                self.assertIsNone(data["available_mb"])
                check = next(c for c in data["checks"] if c["name"] == "Freier Speicher MB")
                self.assertFalse(check["ok"])
                self.assertEqual(check["value"], "unbekannt")
                self.assertIn("nicht ermittelbar", check["details"])
                self.assertIn("nicht ermittelbar", data["warnings"][0])

    def test_unmounted_target_stays_the_primary_error(self):
        data = self.preflight({}, '''
verify_backup_target() { echo "Ziel nicht eingebunden" >&2; return 14; }
current_mount_value() { return 1; }
''')
        self.assertEqual(data["status"], "error")
        self.assertIsNone(data["available_mb"])
        self.assertIn("Ziel nicht eingebunden", data["warnings"])

    def test_zero_space_known_and_nas_zero_inode_total_unknown(self):
        full = self.preflight({"FREE_MB": "0"})
        self.assertEqual(full["available_mb"], 0)
        self.assertEqual(full["status"], "error")  # Known baseline requires space.
        nas = self.preflight({"FREE_MB": "20000", "TOTAL_INODES": "0", "FREE_INODES": "0"})
        self.assertEqual(nas["status"], "ok")
        self.assertEqual(nas["available_mb"], 20000)
        check = next(c for c in nas["checks"] if c["name"] == "Freie Inodes")
        self.assertTrue(check["informational"])

    def test_full_target_blocks_without_estimate_but_positive_low_space_warns(self):
        for mode in ("full", "snapshot"):
            for free, status in (("0", "error"), ("900", "warning")):
                with self.subTest(mode=mode, free=free):
                    data = self.preflight({"NO_ESTIMATE": "true", "TEST_BACKUP_MODE": mode, "FREE_MB": free})
                    self.assertEqual(data["status"], status)
                    self.assertIn("0 MB frei" if free == "0" else "weniger als 1 GB", data["warnings"][0])

    export_setup = '''
safe_backup_target() { printf '%s/%s' "$1" "$2"; }
log_dirs() { printf '%s' "$TASK_LOG_DIR"; }
mkdir -p "$TEST_ROOT/target/stand/rootfs" "$TEST_ROOT/target/other"
printf '{"status":"complete"}' > "$TEST_ROOT/target/stand/manifest.json"
printf '{"status":"ok"}' > "$TEST_ROOT/target/stand/backup-validation.json"
archive="$TEST_ROOT/target/stand.tar.gz"
'''
    functions = ("is_export_work_file", "export_lock_held", "list_backups_raw", "export_info")

    def test_real_status_and_list_agree_and_support_previous_download(self):
        for part in ("tmp", "sha256.tmp", "json.tmp"):
            with self.subTest(part=part):
                data = self.run_shell(self.export_setup + '''
printf incomplete > "$archive.$PART.123"
touch "$archive" "$archive.sha256" "$archive.json"
export_info stand
list_backups_raw
''', self.functions, {"PART": part})
                decoder = json.JSONDecoder()
                status, pos = decoder.raw_decode(data.stdout.strip())
                items = json.loads(data.stdout.strip()[pos:])
                item = next(i for i in items if i["backup_id"] == "stand")
                self.assertEqual((status["status"], item["export_status"]), ("interrupted", "interrupted"))
                self.assertTrue(item["previous_export_present"])
                (self.root/"target"/f"stand.tar.gz.{part}.123").unlink()

    def test_held_lock_still_means_running_and_foreign_names_are_ignored(self):
        data = self.run_shell(self.export_setup + '''
printf foreign > "$archive.tmp.notes.123"
export_info stand
touch "$archive.tmp.123"
export_lock_held() { return 0; }
export_info stand
''', self.functions)
        decoder = json.JSONDecoder()
        before, pos = decoder.raw_decode(data.stdout.strip())
        after = json.loads(data.stdout.strip()[pos:])
        self.assertEqual((before["status"], after["status"]), ("missing", "running"))

    def test_no_log_fallback_does_not_claim_running(self):
        data = self.run_shell(self.export_setup + '''
touch "$archive.tmp.123"
task_status export-stand.log
''', (*self.functions, "log_dirs", "task_log_path", "task_status",
      "valid_backup_id", "verification_backup_id_for_task"))
        response = json.loads(data.stdout)
        self.assertEqual(response["state"], "failed")
        self.assertIn("unterbrochen", base64.b64decode(response["content_b64"]).decode())

    def test_failed_retry_removes_only_its_workfiles_after_lock_acquisition(self):
        script = self.export_setup + '''
printf archive > "$archive"
printf sha > "$archive.sha256"
printf descriptor > "$archive.json"
touch "$archive.tmp.123" "$archive.json.tmp.123" "$archive.sha256.tmp.123"
touch "$archive.tmp.notes.123" "$TEST_ROOT/target/other.tar.gz.tmp.123"
flock() { [ "$EXPORT_BUSY" != true ]; }
tar_metadata_options() { :; }
run_with_heartbeat() { return 12; }
export_backup stand
'''
        functions = ("is_export_work_file", "export_backup", "export_cleanup_on_exit")
        self.run_shell(script, functions, {"EXPORT_BUSY": "true"}, expected=5)
        root = self.root / "target"
        self.assertTrue((root/"stand.tar.gz.tmp.123").exists())
        self.run_shell(script, functions, {"EXPORT_BUSY": "false"}, expected=15)
        for part, original in (("", "archive"), (".sha256", "sha"), (".json", "descriptor")):
            self.assertEqual((root/("stand.tar.gz"+part)).read_text(), original)
            self.assertFalse((root/("stand.tar.gz"+part+".tmp.123")).exists())
        for name in ("stand.tar.gz.tmp.notes.123", "other.tar.gz.tmp.123"):
            self.assertTrue((root/name).exists())

    def test_real_retry_publishes_verifiable_archive_and_clears_interrupted_status(self):
        script = self.export_setup + '''
printf old > "$archive"
touch "$archive.tmp.123" "$archive.json.tmp.123"
printf tiny-fixture > "$TEST_ROOT/target/stand/rootfs/fixture"
flock() { :; }
tar_metadata_options() { :; }
run_with_heartbeat() { shift; "$@"; }
export_backup stand
'''
        self.run_shell(script, ("is_export_work_file", "export_backup", "export_cleanup_on_exit"))
        root = self.root / "target"
        archive = root / "stand.tar.gz"
        with tarfile.open(archive) as tar:
            with tar.extractfile("stand/rootfs/fixture") as data:
                self.assertEqual(data.read(), b"tiny-fixture")
        self.assertEqual(json.loads((root/"stand.tar.gz.json").read_text())["sha256"],
                         hashlib.sha256(archive.read_bytes()).hexdigest())
        self.assertFalse(list(root.glob("stand.tar.gz*.tmp.*")))
        result = self.run_shell('''
flock() { :; }
safe_backup_target() { printf '%s/%s' "$1" "$2"; }
export_info stand
''', self.functions)
        self.assertEqual(json.loads(result.stdout)["status"], "available")

    @unittest.skipUnless(sys.platform.startswith("linux") and shutil.which("flock"),
                         "requires actual Linux flock")
    def test_live_writer_is_running_but_a_download_is_not_an_export(self):
        import fcntl
        self.run_shell(self.export_setup)
        lock = self.root / "state/locks/export-stand.lock"
        with lock.open("wb") as handle:
            for mode, expected in ((fcntl.LOCK_EX, "running"), (fcntl.LOCK_SH, "interrupted")):
                fcntl.flock(handle, mode)
                result = self.run_shell(self.export_setup + '''
touch "$archive.tmp.123"
export_info stand
list_backups_raw
''', self.functions)
                status, pos = json.JSONDecoder().raw_decode(result.stdout.strip())
                rows = json.loads(result.stdout.strip()[pos:])
                self.assertEqual(status["status"], expected)
                self.assertEqual(next(r["export_status"] for r in rows if r["backup_id"] == "stand"), expected)
