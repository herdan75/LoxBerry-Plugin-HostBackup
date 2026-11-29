"""Notice acknowledgement uses disposable state, never a live backend entrypoint."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import test_runtime_safety as runtime

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("failure_overview", ROOT / "bin/hostbackup-overview.py")
overview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(overview)


class FailureAcknowledgementTests(unittest.TestCase):
    run_shell = runtime.RuntimeSafetyTests.run_shell

    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="hostbackup-failure-notice-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.state = self.root / "state"
        (self.state / "tasks").mkdir(parents=True)
        (self.state / "logs").mkdir()
        self.task("backup-old.log", 10)
        self.task("backup-latest.log", 20)

    def task(self, name, updated, **values):
        data = {"task": name, "state": "failed", "phase": "failed", "updated_at": updated, "exit_status": 18, **values}
        (self.state / "tasks" / (name + ".json")).write_text(json.dumps(data), encoding="utf-8")
        (self.state / "logs" / name).write_text("Original failure evidence\n", encoding="utf-8")
        return data

    def report(self):
        return overview.overview({}, None, self.state)

    def evidence(self):
        return {str(path.relative_to(self.state)): path.read_bytes() for path in self.state.rglob("*")
                if path.is_file() and path.name != overview.FAILURE_NOTICE_FILE}

    def test_acknowledgement_survives_reads_without_changing_evidence_history_or_recovery(self):
        pending = self.state / "restart-journals/backup-latest.log"
        pending.mkdir(parents=True)
        (pending / "journal.json").write_text('{"pending":true}')
        (self.state / "backup-validation.json").write_text('{"status":"failed"}')
        before, evidence = self.report(), self.evidence()
        result = overview.acknowledge_failure(self.state, before["last_failure_token"])
        self.assertEqual(result, {"ok": True, "failure_token": before["last_failure_token"]})
        for _ in range(3):
            after = self.report()
            self.assertTrue(after["last_failure_acknowledged"])
            self.assertEqual(after["last_failure"], before["last_failure"])
            self.assertEqual(after["tasks"], before["tasks"])
            self.assertEqual(after["pending_service_recovery"], 1)
        self.assertEqual(self.evidence(), evidence)
        marker = self.state / overview.FAILURE_NOTICE_FILE
        self.assertEqual(json.loads(marker.read_text())["failure_token"], before["last_failure_token"])
        if os.name == "posix":
            self.assertEqual(marker.stat().st_mode & 0o777, 0o600)

    def test_new_success_does_not_hide_history_and_older_failure_does_not_move_up(self):
        self.task("backup-success.log", 30, state="finished", phase="complete", exit_status=0)
        before = self.report()
        self.assertEqual(before["last_failure"]["task"], "backup-latest.log")
        overview.acknowledge_failure(self.state, before["last_failure_token"])
        self.assertEqual(self.report()["last_failure"]["task"], "backup-latest.log")
        self.assertTrue(self.report()["last_failure_acknowledged"])

    def test_new_failure_reappears_and_old_token_cannot_acknowledge_it(self):
        token = self.report()["last_failure_token"]
        overview.acknowledge_failure(self.state, token)
        marker = (self.state / overview.FAILURE_NOTICE_FILE).read_bytes()
        self.task("backup-new.log", 30)
        self.assertFalse(self.report()["last_failure_acknowledged"])
        with self.assertRaises(overview.FailureNoticeChanged):
            overview.acknowledge_failure(self.state, token)
        self.assertEqual((self.state / overview.FAILURE_NOTICE_FILE).read_bytes(), marker)
        overview.acknowledge_failure(self.state, self.report()["last_failure_token"])
        self.assertTrue(self.report()["last_failure_acknowledged"])

    def test_new_run_of_same_task_and_changed_failure_details_reappear(self):
        for values in ({"updated_at": 30}, {"pid": 123}, {"process_start_ticks": "42"},
                       {"exit_status": 23}, {"phase": "cleanup_failed"},
                       {"container_issues": [{"id": "a" * 64, "name": "database", "state": "running", "stage": "after_copy"}]}):
            with self.subTest(values=values):
                self.task("backup-latest.log", 20)
                token = self.report()["last_failure_token"]
                overview.acknowledge_failure(self.state, token)
                updated = {"updated_at": 20, **values}
                self.task("backup-latest.log", updated.pop("updated_at"), **updated)
                self.assertFalse(self.report()["last_failure_acknowledged"])

    @unittest.skipUnless(runtime.BASH and Path(runtime.BASH).exists(), "Bash is required")
    def test_real_task_status_persistence_does_not_resurrect_process_missing_notice(self):
        data = self.task("backup-latest.log", 20, state="running", phase="copying", pid=999999999,
                         process_start_ticks="1", exit_status=None)
        before = self.report()
        self.assertEqual(before["last_failure"]["state"], "interrupted")
        overview.acknowledge_failure(self.state, before["last_failure_token"])
        self.run_shell('task_status backup-latest.log 1', ("log_dirs", "task_log_path", "task_status",
                                                       "valid_backup_id", "verification_backup_id_for_task"))
        stored = json.loads((self.state / "tasks/backup-latest.log.json").read_text())
        self.assertEqual(stored["state"], "failed")
        self.assertEqual(stored["process_missing_origin"], {key: data[key] for key in ("updated_at", "pid", "process_start_ticks")})
        self.assertEqual(self.report()["last_failure_token"], before["last_failure_token"])
        self.assertTrue(self.report()["last_failure_acknowledged"])
        # A later run of the same name has a different observation origin.
        self.task("backup-latest.log", 30, state="running", phase="copying", pid=999999999,
                  process_start_ticks="2", exit_status=None)
        self.assertFalse(self.report()["last_failure_acknowledged"])

    @unittest.skipUnless(runtime.BASH and Path(runtime.BASH).exists(), "Bash is required")
    def test_actual_backend_action_accepts_only_a_fingerprint(self):
        token = self.report()["last_failure_token"]
        setup = 'python3() { "$RUNTIME_PYTHON" -B "$@"; }\nLBP_BINDIR="$FAILURE_HELPER_DIR"\n'
        result = self.run_shell(setup + 'acknowledge_failure "$FAILURE_TOKEN"', ("acknowledge_failure",),
                                env={"FAILURE_TOKEN": token, "FAILURE_HELPER_DIR": (ROOT / "bin").as_posix()})
        self.assertEqual(json.loads(result.stdout)["failure_token"], token)
        self.run_shell('acknowledge_failure "../../some-file"', ("acknowledge_failure",), expected=64)

    def test_new_failure_arriving_during_atomic_write_remains_visible(self):
        token = self.report()["last_failure_token"]
        replace = os.replace
        def arrive(source, target):
            self.task("backup-new.log", 30)
            replace(source, target)
        with patch.object(overview.os, "replace", side_effect=arrive):
            overview.acknowledge_failure(self.state, token)
        self.assertFalse(self.report()["last_failure_acknowledged"])
        self.assertEqual(self.report()["last_failure"]["task"], "backup-new.log")

    def test_invalid_or_missing_token_is_rejected_without_writes(self):
        before = self.evidence()
        for token in (None, "", "a" * 63, "a" * 64 + "\n", "A" * 64, "../tasks/backup-latest.log"):
            with self.subTest(token=token), self.assertRaises(ValueError):
                overview.acknowledge_failure(self.state, token)
        with self.assertRaises(overview.FailureNoticeChanged):
            overview.acknowledge_failure(self.state, "0" * 64)
        self.assertEqual(self.evidence(), before)
        self.assertFalse((self.state / overview.FAILURE_NOTICE_FILE).exists())

    def test_bad_saved_marker_never_hides_a_failure(self):
        marker = self.state / overview.FAILURE_NOTICE_FILE
        for data in ("not-json", "[]", "null", '{"schema":1}', '{"schema":2,"failure_token":"wrong"}'):
            marker.write_text(data)
            self.assertFalse(self.report()["last_failure_acknowledged"])

    def test_failed_atomic_write_keeps_previous_marker_and_cleans_temporary(self):
        token = self.report()["last_failure_token"]
        marker = self.state / overview.FAILURE_NOTICE_FILE
        marker.write_text('{"schema":1,"failure_token":"old"}')
        before = marker.read_bytes()
        with patch.object(overview.os, "replace", side_effect=OSError("write failed")), self.assertRaises(OSError):
            overview.acknowledge_failure(self.state, token)
        self.assertEqual(marker.read_bytes(), before)
        self.assertFalse(list(self.state.glob(".failure-notice-*")))
        self.assertFalse(self.report()["last_failure_acknowledged"])

    def test_nonfile_marker_is_rejected(self):
        (self.state / overview.FAILURE_NOTICE_FILE).mkdir()
        with self.assertRaises(ValueError):
            overview.acknowledge_failure(self.state, self.report()["last_failure_token"])

    @unittest.skipUnless(os.name == "posix", "Symlink safety runs on Linux")
    def test_symlink_marker_or_state_cannot_redirect_writes(self):
        token = self.report()["last_failure_token"]
        outside = self.root / "outside.json"
        outside.write_text("original")
        marker = self.state / overview.FAILURE_NOTICE_FILE
        marker.symlink_to(outside)
        with self.assertRaises(ValueError):
            overview.acknowledge_failure(self.state, token)
        self.assertEqual(outside.read_text(), "original")
        linked = self.root / "linked"
        linked.symlink_to(self.state, target_is_directory=True)
        with self.assertRaises(ValueError):
            overview.acknowledge_failure(linked, token)


if __name__ == "__main__":
    unittest.main()
