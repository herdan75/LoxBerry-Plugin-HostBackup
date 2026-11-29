"""Deletion routes only to the matching local report; never use backup deletion."""
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import unittest

from test_runtime_safety import BASH, function


ROOT = Path(__file__).resolve().parents[1]
TOKEN = "b" * 64


@unittest.skipUnless(BASH, "Bash required")
class ReportDeleteRoutingTests(unittest.TestCase):
    def script(self, code, args):
        # Avoid Windows/MSYS command-line conversions (notably a trailing LF)
        # so the actual argv bytes reach Bash on both platforms.
        return subprocess.run([BASH, "--noprofile", "--norc", "-s"],
                              input="set -eu\nset -- " + shlex.join(args) + "\n" + code,
                              capture_output=True, text=True, timeout=15)

    def test_dispatcher_only_allows_an_id_and_one_report_revision(self):
        # Run the actual dispatch argument gate, without invoking sudo or an
        # installed backend in the test environment.
        dispatcher = (ROOT / "bin/hostbackup-sudo.sh").read_text(encoding="utf-8")
        gate = dispatcher[dispatcher.index('action="${1:-}"'):dispatcher.index("\nexec env")]
        code = 'fail(){ exit 64; }\n' + gate + '\nprintf "accepted"\n'
        for args in ((), ("sample",), ("../other", TOKEN), (".", TOKEN),
                     ("sample", "bad"), ("sample", TOKEN.upper()), ("sample", TOKEN+"\n"),
                     ("sample", TOKEN, "extra"), ("x"*256, TOKEN)):
            with self.subTest(args=args):
                result = self.script(code, ("delete-verification-report", *args))
                self.assertEqual(result.returncode, 64, result.stderr)
                self.assertEqual(result.stdout, "")
        self.assertEqual(self.script(code, ("delete-verification-report", "legacy-1.0", TOKEN)).stdout,
                         "accepted")

    def test_takes_locks_before_reading_current_target_and_only_dispatches_report_command(self):
        harness = (function("delete_verification_report") + function("require_backup_id")
                   + function("valid_backup_id") + '''
require_root_for_write(){ echo root >&2; }
acquire_operation_lock(){ echo "operation:$1" >&2; }
acquire_backup_lock(){ echo "backup:$1:$2" >&2; }
backup_root(){ echo config >&2; echo /fixture/saved; }
verify_backup_target(){ echo "target:$*" >&2; }
maintenance_helper(){ printf '%s\n' "$@"; }
delete_verification_report "$@"
''')
        result = self.script(harness, ("fixture", TOKEN))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr.splitlines(),
                         ["root", "operation:shared", "backup:fixture:exclusive", "config",
                          "target:/fixture/saved false existing-only"])
        self.assertEqual(result.stdout.splitlines(),
                         ["delete-verification-report", "/fixture/saved", "fixture", "--report-token", TOKEN])
        self.assertEqual(self.script(harness, ("fixture", TOKEN, "extra")).returncode, 11)

    @unittest.skipUnless(os.name == "posix" and shutil.which("flock"), "Linux file locking required")
    def test_real_verify_and_backup_locks_refuse_deletion_without_calling_helper(self):
        import fcntl
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            operation, backup = root / "operation.lock", root / "fixture.lock"
            harness = ("\n".join(function(name) for name in
                       ("valid_backup_id", "require_backup_id", "acquire_operation_lock",
                        "acquire_backup_lock", "delete_verification_report"))
                       + f"\nLOCK_DIR={shlex.quote(directory)}\nOPERATION_LOCK_FILE={shlex.quote(str(operation))}\n"
                       + '''
unset HOSTBACKUP_OPERATION_LOCK_HELD HOSTBACKUP_BACKUP_LOCK_HELD
require_root_for_write(){ :; }
backup_root(){ echo /fixture/saved; }
verify_backup_target(){ :; }
maintenance_helper(){ echo "only-report"; }
delete_verification_report "$@"
''')
            for lock in (operation, backup):
                with self.subTest(lock=lock.name), lock.open("a") as held:
                    fcntl.flock(held, fcntl.LOCK_EX)
                    blocked = self.script(harness, ("fixture", TOKEN))
                    self.assertEqual(blocked.returncode, 5, blocked.stderr)
                    self.assertEqual(blocked.stdout, "")
            self.assertEqual(self.script(harness, ("fixture", TOKEN)).stdout.strip(), "only-report")


if __name__ == "__main__":
    unittest.main()
