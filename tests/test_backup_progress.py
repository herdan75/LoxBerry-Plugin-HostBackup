"""Measured backup activity must never change file lists, copy data or errors."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


def load(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).resolve().parents[1] / "bin" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


activity, sources, tar = map(load, ("hostbackup-progress", "hostbackup-sources", "hostbackup-tar"))
PREFIX = "HOSTBACKUP_PROGRESS "


def records(output):
    return [json.loads(line[len(PREFIX):]) for line in output.getvalue().splitlines() if line.startswith(PREFIX)]


class BackupProgressTests(unittest.TestCase):
    def test_only_advances_or_changed_totals_get_throttled_and_final_is_exact(self):
        progress = activity.BackupProgress("copying", "repository_entries")
        with patch.object(activity.time, "monotonic", return_value=2) as now, \
                contextlib.redirect_stderr(io.StringIO()) as log:
            progress.update(1, 9)
            for n in range(2, 8):
                progress.update(n, 9)
            now.return_value = 9
            progress.update(8, 9)
            now.return_value = 100
            progress.update(8, 9)  # do not refresh old measurements
            progress.update(9, 9, force=True)
            progress.update(9, 9, force=True)
        self.assertEqual([(r["done"], r["total"]) for r in records(log)], [(1, 9), (8, 9), (9, 9)])
        for row in records(log):
            self.assertEqual(set(row), {"kind", "phase", "metric", "schema_version", "updated_at", "done", "total"})
            self.assertEqual((row["schema_version"], row["kind"], row["phase"], row["metric"]),
                             (1, "backup", "copying", "repository_entries"))
            self.assertIs(type(row["updated_at"]), int)

    def test_invalid_metrics_and_non_browser_safe_numbers_cannot_be_logged(self):
        with self.assertRaises(ValueError):
            activity.BackupProgress("copying", "source_entries")
        progress = activity.BackupProgress("selecting_sources", "source_entries")
        with contextlib.redirect_stderr(io.StringIO()) as log:
            for done, total in [("secret filename", None), (1, "secret"), (-1, None), (4, 3), (True, 2),
                                (0, False), (0, 1 << 53), (1 << 53, None)]:
                progress.update(done, total, force=True)
        self.assertEqual(log.getvalue(), "")

    def test_unavailable_progress_stream_does_not_block_copy(self):
        progress = activity.BackupProgress("selecting_sources", "source_entries")
        unavailable = io.StringIO()
        unavailable.close()
        with contextlib.redirect_stderr(unavailable):
            progress.update(3)
            progress.update(4, force=True)
        self.assertTrue(progress.disabled)

    def test_all_transports_count_the_exact_single_binary_traversal_without_disclosing_names(self):
        paths = [".", "./#private", "./normal", "./line\nHOSTBACKUP_PROGRESS untrusted"]
        for options, expected in [([], paths), (["--for-rsync"], paths[1:]), (["--omit-sockets"], paths)]:
            with self.subTest(options=options), tempfile.TemporaryDirectory() as tmp:
                output = io.BytesIO()
                report = Path(tmp) / "selection.json"
                with patch.object(sources, "read_config", return_value={}), \
                        patch.object(sources, "read_mounts", return_value=[]), \
                        patch.object(sources, "SourcePlan"), \
                        patch.object(sources, "enumerate_files", return_value=iter(paths)) as walk, \
                        patch.object(sources, "verify_mounts"), \
                        patch.object(sources, "verification_report", return_value={"fixture": True}), \
                        patch.object(sources.sys, "stdout", SimpleNamespace(buffer=output)), \
                        contextlib.redirect_stderr(io.StringIO()) as log:
                    code = sources.main(["files", "--config", str(Path(tmp) / "config"), "--report", str(report),
                                         "--progress", *options])
                self.assertEqual(code, 0)
                walk.assert_called_once()
                self.assertEqual(output.getvalue(), b"".join(os.fsencode(path) + b"\0" for path in expected))
                self.assertEqual(json.loads(report.read_bytes()), {"fixture": True})
                row = records(log)[-1]
                self.assertEqual((row["phase"], row["metric"], row["done"], row["total"]),
                                 ("selecting_sources", "source_entries", len(expected), None))
                self.assertNotIn("private", log.getvalue())
                self.assertNotIn("untrusted", log.getvalue())

    @unittest.skipUnless(sys.platform.startswith("linux") and Path("/proc/self/fdinfo").is_dir(), "Linux fdinfo")
    def test_fdinfo_reads_only_the_offset_of_one_matching_writable_descriptor(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "archive"
            with path.open("wb", buffering=0) as writer, path.open("rb"):
                writer.write(b"1234")
                self.assertEqual(tar.archive_position(os.getpid(), str(path)), 4)
                self.assertIsNone(tar.archive_position(os.getpid(), str(path) + "-other"))
                with path.open("ab"):
                    self.assertIsNone(tar.archive_position(os.getpid(), str(path)))

    @unittest.skipUnless(sys.platform.startswith("linux") and shutil.which("tar"), "Linux and GNU tar")
    def test_real_tar_copy_reports_measured_bytes_and_does_not_mask_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source"
            source.mkdir()
            payload = b"measured data" * 3000
            (source / "private").write_bytes(payload)
            selection = root / "files"
            selection.write_bytes(b".\0./private\0")
            archive = root / "archive.tar"
            reporter = activity.BackupProgress("copying", "archive_bytes")
            # A tiny, deliberately slowed fixture: checkpoint sleep writes no
            # diagnostics. No production archive or real backup is touched.
            reporter.INTERVAL = 0.05
            with contextlib.redirect_stderr(io.StringIO()) as log:
                result = tar.create_archive(archive, selection, {}, root, source,
                                            ("--checkpoint=2", "--checkpoint-action=sleep=1"), reporter)
            self.assertEqual(result["effective_exit_status"], 0)
            self.assertEqual(Path(result["stderr_path"]).read_bytes(), b"")
            self.assertNotIn("private", log.getvalue())
            self.assertTrue(any(r["metric"] == "archive_bytes" and 0 < r["done"] <= archive.stat().st_size
                                and r["total"] is None for r in records(log)))
            with tarfile.open(archive) as check:
                self.assertEqual(check.extractfile("./private").read(), payload)
            failed = root / "failed"
            failed.mkdir()
            selection.write_bytes(b"./missing\0")
            with contextlib.redirect_stdout(io.StringIO()) as diagnostic:
                result = tar.create_archive(failed / "archive.tar", selection, {}, failed, source, progress=reporter)
            self.assertNotEqual(result["raw_exit_status"], 0)
            self.assertEqual(result["raw_exit_status"], result["effective_exit_status"])
            self.assertIn("missing", diagnostic.getvalue())
            self.assertNotIn(PREFIX, Path(result["stderr_path"]).read_text())


if __name__ == "__main__":
    unittest.main()
