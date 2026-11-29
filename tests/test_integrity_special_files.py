"""Special-file integrity is metadata-only; import extraction stays strict."""
from contextlib import closing
import io
import json
import os
from pathlib import Path
import sqlite3
import stat
import subprocess
import sys
import tarfile
from types import SimpleNamespace
import unittest
from unittest import mock

import test_maintenance as fixture
from test_runtime_safety import BASH, ROOT, function


MAINT = fixture.MAINT


class IntegritySpecialFileTests(unittest.TestCase):
    setUp = fixture.MaintenanceTests.setUp
    backup = fixture.MaintenanceTests.backup

    def special_scan(self, kind, device=0):
        """Real ordinary-file scan plus one synthetic lstat-only special node.

        This exercises the real SQLite baseline on Windows without creating
        devices, connecting sockets or opening a FIFO on any platform.
        """
        original = MAINT.walk_data

        def walk(root):
            yield from original(root)
            yield root / "special", "special", SimpleNamespace(
                st_mode=kind | 0o640, st_uid=0, st_gid=0, st_rdev=device)

        return mock.patch.object(MAINT, "walk_data", side_effect=walk)

    def baseline_path(self, backup_id):
        return MAINT.integrity_paths(self.root, self.state, backup_id)[-2]

    def test_each_special_kind_is_recorded_and_verified_without_hashing_it(self):
        for kind, label in ((stat.S_IFIFO, "fifo"), (stat.S_IFSOCK, "socket"),
                            (stat.S_IFCHR, "character"), (stat.S_IFBLK, "block")):
            with self.subTest(kind=label):
                self.backup(label)
                with self.special_scan(kind), mock.patch.object(MAINT, "file_hash", wraps=MAINT.file_hash) as hashing:
                    first = MAINT.integrity(self.root, self.state, label)
                    second = MAINT.integrity(self.root, self.state, label)
                self.assertEqual(first["status"], "baseline_created")
                self.assertEqual(second["status"], "verified")
                self.assertTrue(second["content_verified"])
                self.assertEqual(second["checked_files"], 2)
                self.assertTrue(hashing.call_args_list)
                self.assertTrue(all(call.args[0].name != "special" for call in hashing.call_args_list))
                with closing(sqlite3.connect(self.baseline_path(label))) as database:
                    value = json.loads(database.execute("SELECT value FROM entries WHERE path='special'").fetchone()[0])
                self.assertEqual(value["type"], "special")
                self.assertEqual(value["special_type"], label)
                self.assertEqual(value["device"], 0)

    def test_special_kind_change_with_same_permissions_owner_and_device_is_detected(self):
        for index, (before, after) in enumerate(((stat.S_IFIFO, stat.S_IFSOCK), (stat.S_IFCHR, stat.S_IFBLK))):
            with self.subTest(before=before, after=after):
                backup_id = "kind-" + str(index)
                self.backup(backup_id)
                with self.special_scan(before):
                    MAINT.integrity(self.root, self.state, backup_id)
                with self.special_scan(after):
                    report = MAINT.integrity(self.root, self.state, backup_id)
                self.assertEqual(report["status"], "changed")
                self.assertFalse(report["content_verified"])
                self.assertEqual(report["changes"], [{"path": "special", "change": "changed"}])

    def test_device_number_change_is_detected(self):
        self.backup("device")
        with self.special_scan(stat.S_IFCHR, 1):
            MAINT.integrity(self.root, self.state, "device")
        with self.special_scan(stat.S_IFCHR, 2):
            report = MAINT.integrity(self.root, self.state, "device")
        self.assertEqual(report["status"], "changed")
        self.assertEqual(report["changes"], [{"path": "special", "change": "changed"}])

    def test_ordinary_content_change_is_still_detected_alongside_special_files(self):
        target = self.backup("ordinary")
        with self.special_scan(stat.S_IFIFO):
            MAINT.integrity(self.root, self.state, "ordinary")
            (target / "rootfs/etc/hosts").write_text("changed content\n")
            report = MAINT.integrity(self.root, self.state, "ordinary")
        self.assertEqual(report["status"], "changed")
        self.assertEqual(report["changes"], [{"path": "etc/hosts", "change": "changed"}])

    def test_old_special_baseline_is_not_rewritten_or_falsely_verified(self):
        self.backup("legacy-special")
        with self.special_scan(stat.S_IFIFO):
            MAINT.integrity(self.root, self.state, "legacy-special")
            baseline = self.baseline_path("legacy-special")
            with closing(sqlite3.connect(baseline)) as database:
                value = json.loads(database.execute("SELECT value FROM entries WHERE path='special'").fetchone()[0])
                del value["special_type"]
                database.execute("UPDATE entries SET value=? WHERE path='special'", (json.dumps(value, sort_keys=True),))
                database.commit()
            before = baseline.read_bytes()
            report = MAINT.integrity(self.root, self.state, "legacy-special")
            recorded = MAINT.integrity(self.root, self.state, "legacy-special", record_only=True)
        self.assertEqual(report["status"], "changed")
        self.assertFalse(report["content_verified"])
        self.assertEqual(report["legacy_special_entries"], 1)
        self.assertIn("ohne genauen Dateityp", report["message"])
        self.assertIn("allein beweist keine beschaedigten Dateiinhalte", report["message"])
        self.assertEqual(recorded["status"], "baseline_exists")
        self.assertEqual(baseline.read_bytes(), before)
        saved = MAINT.integrity(self.root, self.state, "legacy-special", report_only=True)
        self.assertEqual(saved["message"], report["message"])
        self.assertFalse(saved["content_verified"])

    def test_old_baseline_without_special_nodes_remains_compatible(self):
        self.backup("ordinary-old")
        MAINT.integrity(self.root, self.state, "ordinary-old")
        baseline = self.baseline_path("ordinary-old")
        before = baseline.read_bytes()
        # Ordinary entry serialization did not change, and no new metadata
        # version is required to trust the already-recorded ordinary fields.
        report = MAINT.integrity(self.root, self.state, "ordinary-old")
        self.assertEqual(report["status"], "verified")
        self.assertNotIn("legacy_special_entries", report)
        self.assertEqual(baseline.read_bytes(), before)

    def test_unknown_special_kind_fails_without_installing_a_baseline(self):
        self.backup("unknown")
        with self.special_scan(0), self.assertRaisesRegex(ValueError, "Unsupported special file type"):
            MAINT.integrity(self.root, self.state, "unknown")
        self.assertFalse(self.baseline_path("unknown").exists())
        self.assertFalse(list((self.state / "integrity").glob(".integrity-scan-*")))

    def test_file_changed_to_special_after_lstat_is_not_read(self):
        expected = SimpleNamespace(st_dev=1, st_ino=2, st_size=0)
        for kind in (stat.S_IFIFO, stat.S_IFSOCK, stat.S_IFCHR, stat.S_IFBLK):
            with self.subTest(kind=kind):
                opened = SimpleNamespace(st_mode=kind | 0o600, st_dev=1, st_ino=2, st_size=0)
                stream = mock.MagicMock()
                stream.__enter__.return_value = stream
                with mock.patch.object(MAINT.os, "open", return_value=42) as opening, \
                        mock.patch.object(MAINT.os, "fdopen", return_value=stream), \
                        mock.patch.object(MAINT.os, "fstat", return_value=opened), \
                        mock.patch.object(MAINT.os, "O_NONBLOCK", 0x800, create=True), \
                        mock.patch.object(MAINT.os, "O_NOCTTY", 0x100, create=True), \
                        self.assertRaisesRegex(ValueError, "File changed during integrity inspection"):
                    MAINT.file_hash(self.root / "replaced", expected)
                flags = opening.call_args.args[1]
                self.assertTrue(flags & 0x800)
                self.assertTrue(flags & 0x100)
                stream.read.assert_not_called()
                stream.__exit__.assert_called_once()

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "mkfifo"), "Real Linux FIFO and nonblocking open required")
    def test_real_regular_to_fifo_race_fails_without_waiting_for_a_writer(self):
        # A subprocess timeout bounds a regression that would otherwise block
        # the entire suite in open(); only a disposable fixture is replaced.
        program = r'''
import importlib.util, os, pathlib, sys
spec = importlib.util.spec_from_file_location("maintenance", sys.argv[1])
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)
path = pathlib.Path(sys.argv[2])
path.write_bytes(b"regular")
before = path.lstat()
path.unlink()
os.mkfifo(path, 0o600)
try:
    helper.file_hash(path, before)
except ValueError as error:
    assert str(error) == "File changed during integrity inspection.", str(error)
else:
    raise AssertionError("A replacement FIFO must not be read")
'''
        result = subprocess.run([sys.executable, "-B", "-c", program, str(ROOT / "bin/hostbackup-maintenance.py"),
                                 str(self.root / "replaced")], capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


@unittest.skipUnless(BASH and Path(BASH).exists(), "Bash is required for the real worker chain")
class IntegrityWorkerSpecialFileTests(unittest.TestCase):
    setUp = fixture.MaintenanceTests.setUp
    backup = fixture.MaintenanceTests.backup

    def prepared_backup(self, portable):
        target = self.backup("worker")
        if portable:
            # No extraction occurs. A valid TAR can contain a FIFO header on
            # Windows too, so the real shell inspection gate is exercised.
            import shutil
            shutil.rmtree(target / "rootfs")
            with tarfile.open(target / "rootfs.tar", "w") as archive:
                for name in ("etc/hosts", "opt/loxberry/data"):
                    member = tarfile.TarInfo(name)
                    member.size = 7
                    archive.addfile(member, io.BytesIO(b"fixture"))
                member = tarfile.TarInfo("etc/pipe")
                member.type = tarfile.FIFOTYPE
                archive.addfile(member)
            count = 3
        else:
            os.mkfifo(target / "rootfs/etc/pipe", 0o640)
            count = 2
        manifest = {"schema_version": 2, "backup_id": "worker", "status": "complete",
                    "size_bytes": 10240, "files_count": count,
                    "backup": {"mode": "full", "storage_format": "portable-tar" if portable else "directory"},
                    "metadata": {"mode": "portable-archive" if portable else "native-strict"}}
        (target / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        return target

    def worker(self, action="verify"):
        config = self.state / "config.json"
        config.write_text("{}", encoding="utf-8")
        program = r'''
set -euo pipefail
python3() { "$TEST_PYTHON" -B "$@"; }
backup_root() { printf '%s\n' "$TEST_ROOT"; }
verify_backup_target() { [ "$1" = "$TEST_ROOT" ]; }
require_root_for_write() { :; }
require_backup_id() { [ "$1" = worker ]; }
valid_task_name() { [ "$1" = verify-worker.log ]; }
acquire_operation_lock() { [ "$1" = shared ]; }
acquire_backup_lock() { [ "$1:$2" = worker:exclusive ]; }
safe_backup_target() { printf '%s/worker\n' "$TEST_ROOT"; }
task_state_write() { printf 'TASKSTATE %s %s\n' "$2" "$3" >&2; }
install_task_failure_trap() { :; }
LBP_BINDIR="$TEST_BINDIR"
ROOT_STATE_DIR="$TEST_STATE"
TASK_LOG_DIR="$TEST_STATE/logs"
CONFIG_FILE="$TEST_CONFIG"
'''
        for name in ("manifest_field", "maintenance_helper", "inspect_backup_directory", "inspect_backup_contents", "integrity_worker"):
            program += function(name)
        program += ("\nintegrity_worker worker verify-worker.log\n" if action == "verify"
                    else '\ninspect_backup_directory "$TEST_ROOT/worker"\n')
        env = {**os.environ, "TEST_PYTHON": Path(sys.executable).as_posix(),
               "TEST_ROOT": self.root.as_posix(), "TEST_STATE": self.state.as_posix(),
               "TEST_CONFIG": config.as_posix(), "TEST_BINDIR": (ROOT / "bin").as_posix()}
        return subprocess.run([BASH, "--noprofile", "--norc", "-s"], input=program,
                              capture_output=True, text=True, timeout=30, env=env, cwd=ROOT)

    def check_worker_chain(self, portable):
        target = self.prepared_backup(portable)
        strict = self.worker("strict-import")
        self.assertNotEqual(strict.returncode, 0)
        self.assertIn("unsupported special files", strict.stderr)
        first = self.worker()
        self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
        self.assertEqual(json.loads(first.stdout.splitlines()[-1])["status"], "baseline_created")
        self.assertIn("TASKSTATE finished baseline_created", first.stderr)
        progress = [json.loads(line.removeprefix("HOSTBACKUP_PROGRESS "))
                    for line in first.stderr.splitlines() if line.startswith("HOSTBACKUP_PROGRESS ")]
        self.assertIn("structure", [item["phase"] for item in progress])
        self.assertIn("reading", [item["phase"] for item in progress])
        self.assertTrue(all(item["files_checked"] <= item["entries_checked"] for item in progress))
        second = self.worker()
        self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
        report = json.loads(second.stdout.splitlines()[-1])
        self.assertEqual(report["status"], "verified")
        self.assertTrue(report["content_verified"])
        self.assertFalse(report["restore_tested"])
        return target

    def test_real_worker_inspects_portable_fifo_then_hashes_container(self):
        target = self.check_worker_chain(portable=True)
        # Change seven payload bytes without changing valid TAR structure,
        # entry count or size. The real worker must still detect the hash.
        with (target / "rootfs.tar").open("r+b") as archive:
            archive.seek(512)
            archive.write(b"changed")
        changed = self.worker()
        self.assertEqual(changed.returncode, 19, changed.stdout + changed.stderr)
        self.assertIn("TASKSTATE failed changed", changed.stderr)
        report = json.loads(changed.stdout.splitlines()[-1])
        self.assertEqual(report["status"], "changed")
        self.assertFalse(report["content_verified"])
        self.assertEqual(report["changes"], [{"path": "rootfs.tar", "change": "changed"}])

    @unittest.skipUnless(os.name == "posix" and hasattr(os, "mkfifo"), "Real Linux FIFO required")
    def test_real_worker_inspects_native_fifo_without_opening_it(self):
        self.check_worker_chain(portable=False)


if __name__ == "__main__":
    unittest.main()
