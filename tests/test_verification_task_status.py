"""Expose only validated existing verification-task associations, without writes.

Extracted production functions run against disposable log/state fixtures. The
backend dispatcher is never sourced and no backup, host service or report is
opened. An association identifies a backup ID, not a historical report/root.
"""

import base64
import json
import os
from pathlib import Path
import shlex
import tempfile
import time
import unittest

import test_runtime_safety as runtime


FUNCTIONS = (
    "valid_backup_id", "require_backup_id", "verification_backup_id_for_task",
    "log_dirs", "task_log_path", "task_status",
)


@unittest.skipUnless(runtime.BASH and Path(runtime.BASH).exists(), "Bash is required")
class VerificationTaskStatusTests(unittest.TestCase):
    run_shell = runtime.RuntimeSafetyTests.run_shell

    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="hostbackup-verify-status-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.logs = self.root / "state/logs"
        self.tasks = self.root / "state/tasks"
        self.logs.mkdir(parents=True)
        self.tasks.mkdir()

    def execute(self, script, expected=0, env=None):
        return self.run_shell(script, FUNCTIONS, expected=expected, env=env)

    def evidence(self):
        return {str(path.relative_to(self.root)): path.read_bytes()
                for path in self.root.rglob("*") if path.is_file()}

    def task(self, name, state=None, phase="", content="Original verification log\n"):
        (self.logs / name).write_text(content, encoding="utf-8", newline="")
        if state is not None:
            (self.tasks / (name + ".json")).write_text(json.dumps({
                "task": name, "state": state, "phase": phase,
                # An unrelated/forged persisted field must never supply the ID.
                "verification_backup_id": "not-the-associated-backup",
            }), encoding="utf-8")

    def test_numeric_dashed_underscore_and_dot_ids_use_only_last_two_suffixes(self):
        ids = (
            "20261129-192301-12345", "1234567890", "my-backup-2024-12-31",
            "private_backup", "portable.v2", "vm-prod_1.2-20261129-01-07",
            "a-12", "a.-b", "-leading-dash", "UPPER_case.ID",
        )
        script = []
        for backup_id in ids:
            script.append(f"require_backup_id {shlex.quote(backup_id)}")
            name = f"verify-{backup_id}-1795981000-12345.log"
            script.append(f'json_escape "$(verification_backup_id_for_task {shlex.quote(name)})"; printf "\\n"')
        result = self.execute("\n".join(script))
        self.assertEqual([json.loads(line) for line in result.stdout.splitlines()], list(ids))
        self.assertEqual(result.stderr, "")

    def test_malformed_traversal_controls_and_other_tasks_have_no_association(self):
        names = (
            "", "verify--123-456.log", "verify-a.log", "verify-a-123.log",
            "verify-a-epoch-456.log", "verify-a-123-pid.log", "verify-a-123-4.5.log",
            "verify-a-123-456.log.extra", "verify-a-123-456.LOG",
            "verify-.hidden-123-456.log", "verify-a..b-123-456.log",
            "verify-../outside-123-456.log", "verify-a/b-123-456.log",
            "verify-a\\b-123-456.log", "verify-a-123-456.log\n",
            "verify-a\nbackup-123-456.log", "verify-a\r-123-456.log",
            "verify-a\t-123-456.log", "verify-a b-123-456.log",
            'verify-a"b-123-456.log', "verify-$(touch marker)-123-456.log",
            "backup-a-123-456.log", "restore-a-123-456.log",
            "export-a-123-456.log", "import-a-123-456.log",
            "Verify-a-123-456.log", "verify-ü-123-456.log",
        )
        # Environment values preserve literal CR/LF even on Git Bash/Windows.
        result = self.execute("\n".join(
            f'json_escape "$(verification_backup_id_for_task "$TASK_CASE_{index}")"; printf "\\n"'
            for index in range(len(names))
        ), env={f"TASK_CASE_{index}": name for index, name in enumerate(names)})
        self.assertEqual([json.loads(line) for line in result.stdout.splitlines()], [""] * len(names))
        self.assertEqual(result.stderr, "")
        self.assertFalse((self.root / "marker").exists())

    def test_actual_task_status_preserves_state_content_and_evidence(self):
        for state, phase in (("finished", "baseline_created"), ("finished", "verified"),
                             ("failed", "changed"), ("running", "reading"), ("stopped", "stopped"),
                             (None, "")):
            with self.subTest(state=state, phase=phase):
                name = f"verify-portable_backup.v2-{state or 'legacy'}-1795981000-12345.log"
                content = "Original verification log\n"
                self.task(name, state, phase, content)
                before = self.evidence()
                result = self.execute('''
task_process_is_current() { return 0; }
task_state_write() { echo forbidden-status-write >&2; return 99; }
''' + f"task_status {shlex.quote(name)} 10")
                data = json.loads(result.stdout)
                self.assertEqual(data["verification_backup_id"], f"portable_backup.v2-{state or 'legacy'}")
                self.assertEqual(data["state"], state or "running")
                self.assertIs(data["log_available"], True)
                self.assertEqual(data["phase"], phase)
                self.assertEqual(base64.b64decode(data["content_b64"]).decode(), content)
                self.assertEqual(self.evidence(), before)
                self.assertEqual(result.stderr, "")

    def test_existing_non_verification_or_malformed_task_cannot_infer_id_from_text(self):
        for name in ("backup-test.log", "restore-test.log", "export-test.log", "import-test.log",
                     "verify-malformed.log", "verify-backup-epoch-pid.log", "verify--123-456.log",
                     "verify-.hidden-123-456.log"):
            with self.subTest(name=name):
                self.task(name, "finished", "verified",
                          'verify-other-1795981000-12345.log\n{"verification_backup_id":"forged"}\n')
                before = self.evidence()
                result = self.execute(f"task_status {shlex.quote(name)} 10")
                self.assertEqual(json.loads(result.stdout)["verification_backup_id"], "")
                self.assertEqual(self.evidence(), before)

    def test_missing_verification_log_does_not_expose_an_association(self):
        result = self.execute("task_status verify-missing-1795981000-12345.log 10", expected=14)
        self.assertEqual(result.stdout, "")
        self.assertIn("Task log not found:", result.stderr)

    def test_missing_import_and_export_fallbacks_have_no_verification_id(self):
        result = self.execute("task_status import-unknown.log 10", expected=14)
        self.assertEqual(result.stdout, "")
        for state, phase in (("finished", "complete"), ("failed", "failed"), ("stopped", "stopped")):
            name = f"import-old-{state}.log"
            (self.tasks / (name + ".json")).write_text(json.dumps({
                "task": name, "state": state, "phase": phase, "updated_at": 1600000000,
            }), encoding="utf-8")
            data = json.loads(self.execute(f"task_status {name} 10").stdout)
            self.assertEqual((data["state"], data["phase"], data["mtime"]), (state, phase, 1600000000))
            self.assertEqual(data["verification_backup_id"], "")
            self.assertIn("Importprotokoll", base64.b64decode(data["content_b64"]).decode())
            self.assertIs(data["log_available"], False)
        (self.tasks / "import-wrong.log.json").write_text(json.dumps({
            "task": "import-other.log", "state": "finished", "phase": "complete",
        }), encoding="utf-8")
        self.assertEqual(self.execute("task_status import-wrong.log", expected=14).stdout, "")
        for export_status, task_state in (("available", "finished"), ("running", "running"), ("failed", "failed")):
            with self.subTest(status=export_status):
                result = self.execute('''
export_info() { printf '{"status":"%s"}' "$EXPORT_STATUS"; }
task_status export-backup.v1.log 10
''', env={"EXPORT_STATUS": export_status})
                data = json.loads(result.stdout)
                self.assertEqual(data["verification_backup_id"], "")
                self.assertEqual(data["state"], task_state)

    def test_queued_without_pid_gets_start_grace_then_interrupted_is_persisted(self):
        name = "verify-queued-1-2.log"
        self.task(name)
        record = self.tasks / (name + ".json")
        for age, expected in ((1, "queued"), (305, "failed")):
            record.write_text(json.dumps({
                "task": name, "state": "queued", "phase": "queued", "pid": 0,
                "process_start_ticks": "", "updated_at": int(time.time()) - age,
            }), encoding="utf-8")
            response = json.loads(self.execute(f"task_status {name} 5").stdout)
            self.assertEqual(response["state"], expected)
            self.assertEqual(json.loads(record.read_text())["state"], expected)
            self.assertEqual(response["phase"], "queued" if age == 1 else "process_missing")

    def test_concurrent_worker_completion_cannot_be_replaced_by_process_missing(self):
        name = "backup-completing.log"
        self.task(name, "running", "copying")
        result = self.execute("""
task_process_is_current() {
  task_state_write "$1" finished complete "$TASK_LOG_DIR/$1" 0 0
  return 1
}
task_status backup-completing.log 5
""")
        self.assertEqual(json.loads(result.stdout)["state"], "finished")
        saved = json.loads((self.tasks / (name + ".json")).read_text())
        self.assertEqual((saved["state"], saved["phase"], saved["exit_status"]), ("finished", "complete", 0))

    @unittest.skipUnless(os.name == "posix" and Path("/proc/self/stat").exists(),
                         "live worker identity needs Linux /proc")
    def test_worker_registering_live_pid_during_status_read_is_preserved(self):
        name = "import-registering.log"
        self.task(name, "queued", "queued")
        result = self.run_shell("""
task_process_is_current() {
  task_state_write "$1" running inspecting "$TASK_LOG_DIR/$1" "$$" ""
  return 1
}
task_status import-registering.log 5
""", (*FUNCTIONS, "process_start_ticks"))
        data = json.loads(result.stdout)
        self.assertEqual((data["state"], data["phase"]), ("running", "inspecting"))

    def test_valid_leading_dash_id_is_a_json_value_not_a_perl_option(self):
        name = "verify--leading-dash-1795981000-12345.log"
        self.task(name, "finished", "verified")
        result = self.execute(f"task_status {name} 10")
        self.assertEqual(json.loads(result.stdout)["verification_backup_id"], "-leading-dash")
        self.assertEqual(result.stderr, "")

    def test_json_argument_separator_preserves_scalars_and_existing_encoding(self):
        options = ("-n", "-I/tmp/library", "-MJSON::PP", "--", "-e'print 1'", "-leading-dash")
        ordinary = ("", "normal", "1234", "true", "null", 'quoted "value"',
                    "back\\slash", "line\nfeed\rcarriage\ttab", "Grüsse und Prüfung")
        legacy = runtime.function("json_escape").replace("json_escape()", "legacy_json_escape()", 1)
        legacy = legacy.replace(' -- "$1"', ' "$1"')
        script = [legacy]
        env = {}
        for index, value in enumerate(options):
            env[f"JSON_OPTION_{index}"] = value
            script.append(f'json_escape "$JSON_OPTION_{index}"; printf "\\n"')
        for index, value in enumerate(ordinary):
            env[f"JSON_SCALAR_{index}"] = value
            script.append(f'json_escape "$JSON_SCALAR_{index}"; printf "\\n"')
            script.append(f'legacy_json_escape "$JSON_SCALAR_{index}"; printf "\\n"')
        result = self.execute("\n".join(script), env=env)
        lines = result.stdout.splitlines()
        self.assertEqual([json.loads(line) for line in lines[:len(options)]], list(options))
        values = lines[len(options):]
        for index, value in enumerate(ordinary):
            with self.subTest(value=value):
                self.assertEqual(values[2 * index], values[2 * index + 1])
                # This argument-boundary fix intentionally leaves the legacy
                # byte/Unicode policy unchanged; ASCII must remain exact.
                if value.isascii():
                    self.assertEqual(json.loads(values[2 * index]), value)
        self.assertEqual(result.stderr, "")

    def test_invalid_task_request_is_rejected_before_reading(self):
        for name in ("verify-a..b-123-456.log", "../verify-a-123-456.log",
                     "verify-a-123-456.log\n", "verify-.hidden-123-456.log/../x"):
            with self.subTest(name=name):
                result = self.execute(f"task_status {shlex.quote(name)} 10", expected=11)
                self.assertEqual(result.stdout, "")
                self.assertIn("Unsafe task id.", result.stderr)

    def test_symlink_verification_log_is_rejected(self):
        original = self.logs / "original.log"
        original.write_text("Must not be exposed", encoding="utf-8")
        name = "verify-linked-1795981000-12345.log"
        try:
            os.symlink(original, self.logs / name)
        except (OSError, NotImplementedError) as error:
            self.skipTest(f"Actual symlinks unavailable: {error}")
        result = self.execute(f"task_status {name} 10", expected=14)
        self.assertEqual(result.stdout, "")
        self.assertIn("Task log not found:", result.stderr)


if __name__ == "__main__":
    unittest.main()
