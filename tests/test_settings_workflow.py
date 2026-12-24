"""Exercise the actual save function against temporary configuration, never live mounts."""
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

from test_runtime_safety import BASH, ROOT, function


@unittest.skipUnless(BASH, "Bash is required")
class SettingsWorkflowTests(unittest.TestCase):
    def run_save(self, metadata="native-strict", mode="full", schedule="false", weekdays="0", monthdays="1", months="*", selection=None, previous_selection=None, stop_targets="", include_runtime_logs=None, previous_runtime_logs=None):
        with tempfile.TemporaryDirectory(prefix="hostbackup-settings-") as tmp:
            base = Path(tmp)
            original = {"backup_root": "", "keep_backups": 3, "metadata_mode": "native-strict",
                        "retention_mode": "gfs", "keep_daily": 0, "keep_weekly": 8, "keep_monthly": 12,
                        "integrity_enabled": True, "integrity_interval_days": 14,
                        "log_retention_days": 60, "quarantine_retention_days": 21}
            if previous_selection is not None:
                original["source_selection"] = previous_selection
            if previous_runtime_logs is not None:
                original["include_runtime_logs"] = previous_runtime_logs
            (base / "config.json").write_text(json.dumps(original), encoding="utf-8")
            args = ["", "/media/usb/PI_Backup", "false", "false", "5", schedule, "weekly" if schedule == "true" else "daily", "02:00", "0", "1", months, weekdays, monthdays, "", "", "true", mode, "", "false", "", "true", "true", "true", "true", metadata]
            args[17] = stop_targets
            if selection is not None or include_runtime_logs is not None:
                args.append(json.dumps(selection) if selection is not None else "")
            if include_runtime_logs is not None:
                args.append(str(include_runtime_logs).lower() if isinstance(include_runtime_logs, bool) else str(include_runtime_logs))
            source = r'''
set -euo pipefail
cd "$SETTINGS_TEST_DIR"
CONFIG_FILE="$(pwd)/config.json"
LBP_BINDIR="$SETTINGS_HELPERS"
require_root_for_write() { :; }
acquire_operation_lock() { :; }
prepare_target_registration() {
  printf registered > registration-called
  REGISTERED_ROOT=''; REGISTERED_MARKER=fixture; REGISTERED_MOUNTPOINT=/fixture
  REGISTERED_SOURCE=fixture; REGISTERED_FSTYPE=ext4; REGISTERED_MAJMIN=''
}
install_schedule() { printf installed > schedule-called; }
'''
            source += function("show_config") + function("save_config")
            # Route through the real CLI: the web request and function may agree
            # on the final switch even when the dispatcher silently drops it.
            dispatch = (ROOT / "bin/hostbackup.sh").read_text().split('\naction="${1:-}"\n', 1)[1]
            source += "set -- save-config " + " ".join(map(shlex.quote, args)) + "\n"
            source += 'action="${1:-}"\n' + dispatch
            env = os.environ.copy()
            env.update(SETTINGS_TEST_DIR=str(base), SETTINGS_HELPERS=(ROOT / "bin").as_posix(), PYTHONDONTWRITEBYTECODE="1")
            result = subprocess.run([BASH, "--noprofile", "--norc", "-s"], input=source, env=env, capture_output=True, text=True)
            return result, json.loads((base / "config.json").read_text()), (base / "registration-called").exists(), (base / "schedule-called").exists(), original

    def test_main_save_retains_separate_maintenance_settings(self):
        result, saved, registered, scheduled, original = self.run_save()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(saved["keep_backups"], 5)
        self.assertEqual(saved["rsync_extra_excludes"], ["/media/usb/PI_Backup"])
        for key in ("retention_mode", "keep_daily", "keep_weekly", "keep_monthly", "integrity_enabled", "integrity_interval_days", "log_retention_days", "quarantine_retention_days"):
            self.assertEqual(saved[key], original[key], key)
        self.assertTrue(registered)
        self.assertTrue(scheduled)

    def test_systemd_names_are_saved_exactly_without_decoding_or_dropping_selection(self):
        names = ("squeezelite-lbp@inst_bad.service", "_worker.service", ":worker.service", "-worker.service",
                 "worker.zone:one.service", r"worker\x2dzone@room\x20one.service", r"worker\q.service",
                 r"\x2eprivate.service", "worker@zone@one.service", "worker@@.service", "a" * 247 + ".service")
        targets = [*(f"systemd:{name}" for name in names), "docker:sonn-core"]
        result, saved, _, scheduled, _ = self.run_save(stop_targets=",".join(targets))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(saved["stop_targets"], [
            *({"type": "systemd", "name": name} for name in names), {"type": "docker", "name": "sonn-core"}])
        self.assertTrue(scheduled)

    def test_invalid_service_name_does_not_partially_save_valid_targets(self):
        for name in ("worker@.service", "@instance.service", "worker*.service", "a" * 248 + ".service",
                     "worker/one.service", "worker;command.service"):
            with self.subTest(name=name):
                result, saved, _, scheduled, original = self.run_save(
                    stop_targets=f"systemd:mosquitto.service,systemd:{name}")
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(saved, original)
                self.assertFalse(scheduled)

    def test_unknown_or_incomplete_stop_target_cannot_silently_empty_selection(self):
        for target in ("unknown:demo", "systemd:", "docker", "docker:-option"):
            with self.subTest(target=target):
                result, saved, _, scheduled, original = self.run_save(stop_targets=target)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(saved, original)
                self.assertFalse(scheduled)

    def test_portable_snapshot_setting_is_preserved_for_root_runtime_preflight(self):
        result, saved, registered, scheduled, original = self.run_save(metadata="portable-archive", mode="snapshot")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(saved['metadata_mode'], 'portable-archive')
        self.assertEqual(saved['backup_mode'], 'snapshot')
        self.assertTrue(registered)
        self.assertTrue(scheduled)

    def test_empty_weekday_rejected_before_registration_or_write(self):
        result, saved, registered, scheduled, original = self.run_save(schedule="true", weekdays="")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(saved, original)
        self.assertFalse(registered)
        self.assertFalse(scheduled)

    def test_old_save_preserves_source_scope(self):
        result, saved, _, _, _ = self.run_save()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(saved["source_selection"], {"policy": "legacy", "overrides": {}})
        selection = {"policy": "local", "overrides": {"/mnt/nas": True}}
        result, saved, _, _, _ = self.run_save(previous_selection=selection)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(saved["source_selection"], selection)

    def test_explicit_source_save_is_persisted(self):
        selection = {"policy": "local", "overrides": {"/mnt/nas": True, "/media/usb/PI_Backup": False}}
        result, saved, _, _, _ = self.run_save(selection=selection)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(saved["source_selection"], selection)

    def test_invalid_source_selection_is_rejected_before_registration(self):
        result, saved, registered, scheduled, original = self.run_save(selection={"policy": "local", "overrides": {"/mnt/nas": "true"}})
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(saved, original)
        self.assertFalse(registered)
        self.assertFalse(scheduled)

    def test_old_save_keeps_runtime_log_choice_and_defaults_old_installations(self):
        for previous in (None, False, True):
            with self.subTest(previous=previous):
                result, saved, registered, scheduled, _ = self.run_save(previous_runtime_logs=previous)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIs(saved["include_runtime_logs"], previous if previous is not None else False)
                self.assertTrue(registered)
                self.assertTrue(scheduled)

    def test_explicit_runtime_log_selection_persists_boolean_and_source_scope(self):
        selection = {"policy": "local", "overrides": {"/mnt/nas": True}}
        for selected in (True, False):
            with self.subTest(selected=selected):
                result, saved, registered, scheduled, _ = self.run_save(
                    include_runtime_logs=selected, previous_runtime_logs=not selected,
                    previous_selection=selection)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIs(saved["include_runtime_logs"], selected)
                self.assertEqual(saved["source_selection"], selection)
                self.assertTrue(registered)
                self.assertTrue(scheduled)

    def test_runtime_log_and_explicit_source_settings_can_be_saved_together(self):
        selection = {"policy": "local", "overrides": {"/mnt/nas": False}}
        result, saved, _, _, _ = self.run_save(selection=selection, include_runtime_logs=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIs(saved["include_runtime_logs"], True)
        self.assertEqual(saved["source_selection"], selection)

    def test_invalid_runtime_log_switch_is_rejected_before_registration_or_write(self):
        for invalid in ("yes", "on", "FALSE", "0", "null", "true\n", "true; echo injected"):
            with self.subTest(invalid=invalid):
                result, saved, registered, scheduled, original = self.run_save(include_runtime_logs=invalid)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(saved, original)
                self.assertFalse(registered)
                self.assertFalse(scheduled)


if __name__ == "__main__":
    unittest.main()
