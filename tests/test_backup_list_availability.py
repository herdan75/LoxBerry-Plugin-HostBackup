"""A failed root directory read is not a successful, empty backup catalogue."""
import json
from pathlib import Path
import tempfile
import unittest

import test_runtime_safety as runtime


@unittest.skipUnless(runtime.BASH and Path(runtime.BASH).exists(), "Bash required")
class BackupListAvailabilityTests(unittest.TestCase):
    run_shell = runtime.RuntimeSafetyTests.run_shell

    def test_open_error_is_distinct_from_valid_empty(self):
        with tempfile.TemporaryDirectory(prefix="hostbackup-list-") as directory:
            self.root = Path(directory)
            run = self.run_shell("list_backups_raw", ("list_backups_raw", "log_dirs"))
            self.assertEqual(json.loads(run.stdout), [])
            # The target can disappear between its mount check and directory read.
            run = self.run_shell('''
backup_root() { printf '%s\\n' "$TEST_ROOT/gone"; }
if list_backups_raw; then exit 42; fi
''', ("list_backups_raw", "log_dirs"))
            self.assertEqual(run.stdout, "")
            self.assertIn("Backup-Verzeichnis kann nicht gelesen werden", run.stderr)
