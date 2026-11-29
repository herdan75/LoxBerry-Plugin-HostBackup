"""Integrity telemetry reports real work without changing verification evidence."""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import unittest
from unittest import mock

import test_maintenance as fixture


MAINT = fixture.MAINT
PREFIX = "HOSTBACKUP_PROGRESS "
MIB = 1024 * 1024


class FakeClock:
    def __init__(self):
        self.value = 0

    def __call__(self):
        return self.value


def records(stream):
    lines = stream.getvalue().splitlines()
    if not all(line.startswith(PREFIX) for line in lines):
        raise AssertionError(lines)
    return [json.loads(line[len(PREFIX):]) for line in lines]


class ProgressReporterTests(unittest.TestCase):
    def test_throttle_and_forced_phase_changes_have_only_bounded_safe_fields(self):
        output, clock = io.StringIO(), FakeClock()
        progress = MAINT.IntegrityProgress(output, clock, lambda: 1234567890.75)
        progress.start("reading")
        for _ in range(100):
            progress.read(3)
        progress.complete_entry(True)
        self.assertEqual(len(records(output)), 1)
        clock.value = 4.99
        progress.read(1)
        self.assertEqual(len(records(output)), 1)
        clock.value = 5
        progress.read(2)
        progress.complete_entry(False)
        progress.start("comparing")
        emitted = records(output)
        self.assertEqual(len(emitted), 3)
        self.assertEqual(emitted[-1], {
            "schema_version": 1, "kind": "integrity", "phase": "comparing",
            "updated_at": 1234567890, "entries_checked": 2, "files_checked": 1,
            "bytes_read": 303, "bytes_total": None,
        })

    def test_broken_telemetry_stream_disables_output_without_raising(self):
        output = mock.Mock()
        output.write.side_effect = BrokenPipeError("closed UI pipe")
        progress = MAINT.IntegrityProgress(output)
        progress.start("reading")
        progress.read(123)
        progress.complete_entry(True)
        progress.emit(force=True)
        self.assertTrue(progress.output_failed)
        self.assertEqual(output.write.call_count, 1)
        self.assertEqual(progress.bytes_read, 123)

    def test_archive_growth_invalidates_only_the_display_total(self):
        output = io.StringIO()
        progress = MAINT.IntegrityProgress(output)
        progress.start("reading", 3)
        progress.read(4)
        progress.emit(force=True)
        self.assertIsNone(records(output)[-1]["bytes_total"])
        self.assertEqual(records(output)[-1]["bytes_read"], 4)


class IntegrityProgressTests(unittest.TestCase):
    setUp = fixture.MaintenanceTests.setUp
    backup = fixture.MaintenanceTests.backup
    repository_fixture = fixture.MaintenanceTests.repository_fixture
    repository_backup = fixture.MaintenanceTests.repository_backup

    def reporter(self):
        output = io.StringIO()
        return MAINT.IntegrityProgress(output), output

    def cli(self, backup_id, *options, action="integrity"):
        return subprocess.run(
            [sys.executable, "-B", str(fixture.ROOT / "bin/hostbackup-maintenance.py"),
             action, str(self.root), backup_id, "--state", str(self.state), *options],
            capture_output=True, text=True, timeout=30,
        )

    def test_real_large_file_callback_counts_each_read_block_and_preserves_sha256(self):
        target = self.backup("large") / "rootfs/etc/large-file"
        payload = b"x" * (2 * MIB + 123)
        target.write_bytes(payload)
        blocks = []
        hashed = MAINT.file_hash(target, target.lstat(), on_bytes=blocks.append)
        self.assertEqual(blocks, [MIB, MIB, 123])
        self.assertEqual(hashed, hashlib.sha256(payload).hexdigest())
        self.assertEqual(hashed, MAINT.file_hash(target, target.lstat()))

    def test_large_single_file_emits_before_it_is_finished(self):
        target = self.backup("large-progress") / "rootfs/etc/large-file"
        target.write_bytes(b"x" * (2 * MIB + 123))
        output, clock = io.StringIO(), FakeClock()
        progress = MAINT.IntegrityProgress(output, clock, lambda: 100 + clock.value)
        progress.start("reading")

        def received(size):
            clock.value += 5
            progress.read(size)

        MAINT.file_hash(target, target.lstat(), on_bytes=received)
        emitted = records(output)
        self.assertEqual([item["bytes_read"] for item in emitted], [0, MIB, 2 * MIB, 2 * MIB + 123])
        self.assertTrue(all(item["entries_checked"] == item["files_checked"] == 0 for item in emitted))

    def test_mutation_during_chunk_callback_is_still_rejected(self):
        target = self.backup("mutation") / "rootfs/etc/growing-file"
        target.write_bytes(b"x" * (MIB + 10))
        blocks = []

        def received(size):
            blocks.append(size)
            if len(blocks) == 1:
                with target.open("ab") as output:
                    output.write(b"!")

        with self.assertRaisesRegex(ValueError, "File changed during integrity inspection"):
            MAINT.file_hash(target, target.lstat(), on_bytes=received)
        self.assertEqual(sum(blocks), MIB + 11)

    def test_broken_progress_output_does_not_change_a_successful_result(self):
        self.backup("closed-pipe")
        output = io.StringIO()
        output.close()
        progress = MAINT.IntegrityProgress(output)
        report = MAINT.integrity(self.root, self.state, "closed-pipe", progress=progress)
        self.assertEqual(report["status"], "baseline_created")
        self.assertTrue(progress.output_failed)
        self.assertEqual(MAINT.integrity(self.root, self.state, "closed-pipe")["status"], "verified")

    def test_native_scan_keeps_unknown_total_and_baseline_byte_identical(self):
        target = self.backup("native")
        first = MAINT.integrity(self.root, self.state, "native")
        self.assertEqual(first["status"], "baseline_created")
        baseline_path = MAINT.integrity_paths(self.root, self.state, "native")[-2]
        baseline = baseline_path.read_bytes()
        progress, output = self.reporter()
        report = MAINT.integrity(self.root, self.state, "native", progress=progress)
        self.assertEqual(report["status"], "verified")
        self.assertEqual(baseline_path.read_bytes(), baseline)
        emitted = records(output)
        self.assertEqual(emitted[0]["phase"], "reading")
        self.assertEqual(emitted[-1]["phase"], "comparing")
        self.assertTrue(all(item["bytes_total"] is None for item in emitted))
        self.assertEqual(emitted[-1]["bytes_read"], sum(path.stat().st_size for path in (target / "rootfs").rglob("*") if path.is_file()))
        self.assertEqual(emitted[-1]["entries_checked"], 5)
        self.assertEqual(emitted[-1]["files_checked"], 2)
        self.assertNotIn(str(self.root), output.getvalue())
        self.assertNotIn("hosts", output.getvalue())

    def test_hardlink_alias_adds_an_entry_but_never_duplicate_hash_bytes_or_files(self):
        target = self.backup("hardlinks")
        source = target / "rootfs/opt/loxberry/data"
        try:
            os.link(source, source.with_name("alias"))
        except OSError as error:
            self.skipTest("Hardlink creation unavailable: " + str(error))
        expected = source.stat().st_size + (target / "rootfs/etc/hosts").stat().st_size
        progress, output = self.reporter()
        report = MAINT.integrity(self.root, self.state, "hardlinks", progress=progress)
        self.assertEqual(report["checked_files"], 3)  # Existing report remains path-based.
        last = records(output)[-1]
        self.assertEqual(last["entries_checked"], 6)
        self.assertEqual(last["files_checked"], 2)
        self.assertEqual(last["bytes_read"], expected)

    def test_archive_reports_exact_container_size_without_a_second_scan(self):
        target = self.backup("archive")
        archive = target / "rootfs.tar"
        with tarfile.open(archive, "w") as container:
            container.add(target / "rootfs", arcname="rootfs")
        shutil.rmtree(target / "rootfs")
        progress, output = self.reporter()
        report = MAINT.integrity(self.root, self.state, "archive", progress=progress)
        self.assertEqual(report["status"], "baseline_created")
        emitted = records(output)
        self.assertTrue(all(item["bytes_total"] == archive.stat().st_size for item in emitted))
        self.assertEqual(emitted[-1]["bytes_read"], archive.stat().st_size)
        self.assertEqual(emitted[-1]["files_checked"], 1)
        self.assertEqual(emitted[-1]["entries_checked"], 1)

    def test_deleting_archive_report_keeps_reference_and_progress_for_next_check(self):
        target = self.backup("portable-full")
        archive = target / "rootfs.tar"
        with tarfile.open(archive, "w") as container:
            container.add(target / "rootfs", arcname="rootfs")
        shutil.rmtree(target / "rootfs")  # Only the archive is the fixture's payload.

        def checked(*options, action="integrity"):
            proc = self.cli("portable-full", *options, action=action)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            return json.loads(proc.stdout)

        self.assertEqual(checked()["status"], "baseline_created")
        saved = checked("--report")
        _, _, _, baseline, report = MAINT.integrity_paths(self.root, self.state, "portable-full")
        before = {path: path.read_bytes() for path in
                  (archive, target / "manifest.json", target / "backup-validation.json", baseline)}
        self.assertTrue(checked("--report-token", saved["report_token"],
                                action="delete-verification-report")["report_deleted"])
        self.assertFalse(report.exists())
        self.assertFalse(checked("--report")["report_available"])
        self.assertEqual(before, {path: path.read_bytes() for path in before})

        comparison = self.cli("portable-full", "--progress")
        self.assertEqual(comparison.returncode, 0, comparison.stderr)
        compared = json.loads(comparison.stdout)
        self.assertEqual(compared["status"], "verified")
        self.assertEqual(compared["baseline_at"], saved["baseline_at"])
        self.assertTrue(any(r["bytes_read"] == r["bytes_total"] == archive.stat().st_size
                            for r in records(io.StringIO(comparison.stderr))))
        # After a second deletion, an altered payload still fails comparison.
        checked("--report-token", checked("--report")["report_token"], action="delete-verification-report")
        with archive.open("ab") as stream:
            stream.write(b"changed after reference was created")
        self.assertEqual(checked()["status"], "changed")
        self.assertEqual(baseline.read_bytes(), before[baseline])

    def test_read_failure_remains_failure_and_does_not_replace_existing_evidence(self):
        target = self.backup("unreadable")
        MAINT.integrity(self.root, self.state, "unreadable")
        _, _, _, baseline_path, report_path = MAINT.integrity_paths(self.root, self.state, "unreadable")
        previous = (baseline_path.read_bytes(), report_path.read_bytes())
        progress, output = self.reporter()
        with mock.patch.object(MAINT, "file_hash", side_effect=PermissionError("denied")):
            with self.assertRaisesRegex(PermissionError, "denied"):
                MAINT.integrity(self.root, self.state, "unreadable", progress=progress)
        self.assertEqual((baseline_path.read_bytes(), report_path.read_bytes()), previous)
        self.assertEqual(progress.bytes_read, 0)
        self.assertEqual(progress.files_checked, 0)
        self.assertTrue(records(output))
        self.assertTrue((target / "rootfs").is_dir())

    def test_changed_contents_are_not_hidden_by_progress(self):
        target = self.backup("changed")
        MAINT.integrity(self.root, self.state, "changed")
        (target / "rootfs/etc/hosts").write_text("changed\n")
        progress, output = self.reporter()
        report = MAINT.integrity(self.root, self.state, "changed", progress=progress)
        self.assertEqual(report["status"], "changed")
        self.assertFalse(report["content_verified"])
        self.assertEqual(report["change_count"], 1)
        self.assertEqual(records(output)[-1]["phase"], "comparing")

    def test_repository_reports_only_start_and_end_without_invented_counters(self):
        fake = self.repository_fixture()
        self.repository_backup(fake, "repository")
        progress, output = self.reporter()
        report = MAINT.integrity(self.root, self.state, "repository", progress=progress)
        self.assertEqual(report["status"], "verified")
        self.assertEqual(fake.checks, [True])
        emitted = records(output)
        self.assertEqual(len(emitted), 2)
        for item in emitted:
            self.assertEqual(item["phase"], "repository")
            self.assertIsNone(item["bytes_total"])
            self.assertEqual((item["bytes_read"], item["files_checked"], item["entries_checked"]), (0, 0, 0))

    def test_repository_failure_remains_failure_without_a_finished_record(self):
        fake = self.repository_fixture()
        self.repository_backup(fake, "repository-failure")
        progress, output = self.reporter()
        with mock.patch.object(fake, "check", side_effect=ValueError("repository damaged")):
            with self.assertRaisesRegex(ValueError, "repository damaged"):
                MAINT.integrity(self.root, self.state, "repository-failure", progress=progress)
        self.assertEqual(len(records(output)), 1)

    def test_report_and_existing_record_do_not_emit_work_that_never_happened(self):
        self.backup("read-only")
        MAINT.integrity(self.root, self.state, "read-only")
        for options in ({"report_only": True}, {"record_only": True}):
            with self.subTest(options=options):
                progress, output = self.reporter()
                MAINT.integrity(self.root, self.state, "read-only", progress=progress, **options)
                self.assertEqual(output.getvalue(), "")

    def test_cli_progress_is_opt_in_and_keeps_stdout_as_one_result_object(self):
        self.backup("cli")
        first = self.cli("cli")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(first.stderr, "")
        self.assertEqual(json.loads(first.stdout)["status"], "baseline_created")
        second = self.cli("cli", "--progress")
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(json.loads(second.stdout)["status"], "verified")
        self.assertEqual(len(second.stdout.splitlines()), 1)
        self.assertTrue(records(io.StringIO(second.stderr)))
        self.assertNotIn(PREFIX, second.stdout)

    def test_cli_rejects_progress_for_other_actions_and_keeps_failure_exit_status(self):
        target = self.backup("cli-error")
        denied = self.cli("cli-error", "--progress", action="storage")
        self.assertEqual(denied.returncode, 2)
        self.assertIn("only available for integrity", denied.stderr)
        self.assertEqual(denied.stdout, "")
        (target / "manifest.json").write_text('{"backup_id":"wrong"}')
        failed = self.cli("cli-error", "--progress")
        self.assertEqual(failed.returncode, 1)
        self.assertEqual(failed.stdout, "")
        self.assertIn("identity mismatch", failed.stderr)


if __name__ == "__main__":
    unittest.main()
