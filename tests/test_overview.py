import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("hostbackup_overview", ROOT / "bin/hostbackup-overview.py")
overview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(overview)


class BackupDashboardTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.state = Path(directory.name).resolve()
        self.root = self.state / "backups"
        self.root.mkdir()
        self.config = {"backup_root": str(self.root)}

    def backup(self, name, finished, status="complete", validation="ok", checked=None, **fields):
        folder = self.root / name
        folder.mkdir()
        manifest = {"backup_id": name, "status": status, "finished_at": finished,
                    "size_bytes": 4096, "backup": {"mode": "full"}, **fields}
        report = {"status": validation}
        if checked is not None:
            report["checked_at"] = checked
        (folder / "manifest.json").write_text(json.dumps(manifest))
        (folder / "backup-validation.json").write_text(json.dumps(report))
        return folder

    def dashboard(self):
        result = overview.overview(self.config, self.root, self.state)
        json.dumps(result, allow_nan=False)
        return result

    def test_recent_three_use_absolute_time_and_count_includes_older_backups(self):
        self.backup("z-old", "2026-11-30T20:00:00Z")
        self.backup("middle", "2026-12-01T14:00:00+02:00")
        self.backup("later", "2026-12-01T13:30:00+01:00")
        self.backup("a-latest", "2026-12-01T13:00:00Z", "complete_with_warnings", "warning",
                    backup={"mode": "snapshot", "storage_format": "portable-repository"}, size_bytes=0)
        result = self.dashboard()
        self.assertEqual(result["backup_count"], 4)
        self.assertEqual([b["backup_id"] for b in result["recent_backups"]], ["a-latest", "later", "middle"])
        self.assertEqual(result["recent_backups"][0], {
            "backup_id": "a-latest", "validation": "warning", "finished_at": "2026-12-01T13:00:00+00:00",
            "mode": "snapshot", "size_bytes": 0})
        self.assertEqual(result["last_success"], {
            "backup_id": "a-latest", "status": "complete_with_warnings",
            "validation": "warning", "finished_at": "2026-12-01T13:00:00+00:00"})
        self.assertEqual(result["last_validation"], {
            "backup_id": "a-latest", "status": "warning", "checked_at": None,
            "finished_at": "2026-12-01T13:00:00+00:00"})

    def test_failed_validation_and_perl_localtime_are_distinct_from_last_success(self):
        checked = datetime(2026, 12, 4, 10, 15, 12).astimezone().isoformat()
        self.backup("completed", "2026-12-03T18:00:00Z", checked="2026-12-03T19:00:00Z")
        self.backup("failed", "2026-12-03T15:00:00Z", "failed", "error", "Fri Dec  4 10:15:12 2026")
        for n, pair in enumerate([("validating", "ok"), ("running", "warning"), ("stopped", "ok"),
                                  ("failed", "ok"), ("complete", "warning"), ("complete_with_warnings", "ok")]):
            self.backup(f"ignored{n}", "2026-12-31T22:30:00Z", *pair)
        result = self.dashboard()
        self.assertEqual(result["backup_count"], 1)
        self.assertEqual(result["last_success"]["backup_id"], "completed")
        self.assertEqual(result["last_validation"], {
            "backup_id": "failed", "status": "error", "finished_at": "2026-12-03T15:00:00+00:00",
            "checked_at": checked})

    def test_corrupt_and_missing_metadata_do_not_hide_other_backups(self):
        self.backup("known", "2026-12-01T10:00:00Z")
        self.backup("legacy", ["bad"], backup="unknown", size_bytes=True, checked="invalid")
        self.backup("nested", None, backup={"mode": ["full"]}, size_bytes=-1)
        self.backup("invalid-status", None, status={}, validation=[])
        folder = self.backup("incomplete", None)
        (folder / "backup-validation.json").unlink()
        broken = self.backup("broken", None)
        (broken / "manifest.json").write_text("[")
        result = self.dashboard()
        self.assertEqual(result["backup_count"], 3)
        self.assertEqual(result["last_validation"]["backup_id"], "known")
        self.assertEqual(result["recent_backups"][0]["mode"], "full")
        for b in result["recent_backups"][1:]:
            for key in ("finished_at", "mode", "size_bytes"):
                self.assertIsNone(b[key])

    def test_mismatched_ids_and_symlinked_directories_or_controls_are_ignored(self):
        self.backup("mismatch", None, backup_id="other")
        mismatch = self.backup("bad-report", None)
        (mismatch / "backup-validation.json").write_text('{"backup_id":"other","status":"ok"}')
        folder = self.backup("linked", None)
        (folder / "backup-validation.json").unlink()
        (self.state / "report").write_text('{"status":"ok"}')
        (folder / "backup-validation.json").symlink_to(self.state / "report")
        outside = self.backup("outside", None)
        outside.rename(self.state / "outside")
        outside.symlink_to(self.state / "outside", target_is_directory=True)
        result = self.dashboard()
        self.assertEqual(result["backup_count"], 0)
        self.assertIsNone(result["last_validation"])
        self.assertIsNone(result["last_success"])

    def test_empty_root_reports_zero_and_disk_usage_uses_one_sample(self):
        with patch.object(overview.shutil, "disk_usage") as usage:
            usage.return_value.total = 8000000
            usage.return_value.used = 5000000
            usage.return_value.free = 2500000
            result = self.dashboard()
            usage.assert_called_once_with(self.root)
        self.assertEqual(result["backup_count"], 0)
        self.assertEqual(result["recent_backups"], [])
        self.assertEqual(result["target"], {"configured": True, "path": str(self.root), "readable": True,
                                            "total_bytes": 8000000, "used_bytes": 5000000, "free_bytes": 2500000,
                                            "available_mb": 2})

    def test_unavailable_capacity_does_not_suppress_backups(self):
        self.backup("ok", None)
        with patch.object(overview.shutil, "disk_usage", side_effect=OSError):
            result = self.dashboard()
        self.assertEqual(result["backup_count"], 1)
        self.assertTrue(result["target"]["readable"])
        for key in ("total_bytes", "used_bytes", "free_bytes", "available_mb"):
            self.assertIsNone(result["target"][key])

    def test_absent_or_unreadable_target_never_reports_zero(self):
        with patch.object(Path, "iterdir", side_effect=PermissionError):
            self.assertIsNone(self.dashboard()["backup_count"])
        link = self.state / "alias"
        link.symlink_to(self.root, target_is_directory=True)
        for root in (None, self.state / "missing", link):
            result = overview.overview(self.config, root, self.state)
            self.assertFalse(result["target"]["readable"])
            self.assertIsNone(result["backup_count"])
            self.assertEqual(result["recent_backups"], [])

    def test_retention_uses_saved_policy_defaults_and_validates_zero_buckets(self):
        self.assertEqual(self.dashboard()["retention"],
                         {"mode": "count", "count": 10, "daily": 7, "weekly": 4, "monthly": 6})
        self.config.update(retention_mode="gfs", keep_backups=2, keep_daily=0, keep_monthly=0)
        self.assertEqual(self.dashboard()["retention"],
                         {"mode": "gfs", "count": 2, "daily": 0, "weekly": 4, "monthly": 0})
        self.config.update(keep_weekly=0)
        self.assertIsNone(self.dashboard()["retention"])
        self.config.update(retention_mode="count", keep_backups="99")
        self.assertIsNone(self.dashboard()["retention"])


class OverviewTests(unittest.TestCase):
    def test_disabled_schedule_has_no_next_run(self):
        self.assertIsNone(overview.next_run({"schedule_enabled": False}))

    def test_daily_next_day(self):
        result = overview.next_run({"schedule_enabled": True, "schedule_time": "02:00"}, datetime(2026, 9, 13, 3, 0))
        self.assertTrue(result["local"].startswith("2026-09-14T02:00"))

    def test_weekly_uses_cron_sunday_number(self):
        result = overview.next_run({"schedule_enabled": True, "schedule_time": "02:00", "schedule_mode": "weekly", "schedule_weekdays": ["0"]}, datetime(2026, 9, 12, 3, 0))
        self.assertTrue(result["local"].startswith("2026-09-13T02:00"))

    def test_monthly_short_month_falls_back_to_last_day(self):
        result = overview.next_run({"schedule_enabled": True, "schedule_time": "02:00", "schedule_mode": "monthly", "schedule_monthdays": ["31"], "schedule_months": ["2"]}, datetime(2027, 2, 1, 3, 0))
        self.assertTrue(result["local"].startswith("2027-02-28T02:00"))

    def test_monthly_respects_selected_months(self):
        result = overview.next_run({"schedule_enabled": True, "schedule_time": "02:00", "schedule_mode": "monthly", "schedule_monthdays": ["1"], "schedule_months": ["12"]}, datetime(2026, 2, 1, 3, 0))
        self.assertTrue(result["local"].startswith("2026-12-01T02:00"))

    def test_no_silent_empty_schedule_defaults(self):
        for mode, weekdays, monthdays, months in [("weekly", "", "1", "*"), ("monthly", "0", "", "*"), ("monthly", "0", "1", "")]:
            with self.subTest(mode=mode, monthdays=monthdays, months=months):
                with self.assertRaises(ValueError):
                    overview.check_settings("full", "native-strict", "true", mode, "02:00", weekdays, monthdays, months)

    def test_portable_snapshot_configuration_is_valid_runtime_is_checked_separately(self):
        overview.check_settings("snapshot", "portable-archive", "false", "daily", "02:00", "0", "1", "*")

    def test_network_snapshot_is_valid(self):
        overview.check_settings("snapshot", "network-compatible", "true", "weekly", "02:00", "0,2,4", "1", "*")

    def test_failed_or_interrupted_tasks_visible_without_selected_url(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / "tasks").mkdir()
            task = {"task": "backup-example.log", "state": "running", "pid": 999999999, "process_start_ticks": "1", "updated_at": 10}
            (state / "tasks/backup-example.log.json").write_text(json.dumps(task))
            result = overview.overview({}, None, state)
            self.assertEqual(result["last_failure"]["state"], "interrupted")
            self.assertIsNone(result["active_task"])
            self.assertFalse(result["target"]["readable"])

    def test_current_process_is_detected_by_pid_and_start_ticks(self):
        if not Path("/proc/self/stat").is_file():
            self.skipTest("Linux /proc required")
        text = Path("/proc/self/stat").read_text()
        ticks = text[text.rfind(")") + 2:].split()[19]
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / "tasks").mkdir()
            task = {"state": "running", "pid": os.getpid(), "process_start_ticks": ticks, "updated_at": 10}
            (state / "tasks/backup-current.log.json").write_text(json.dumps(task))
            self.assertEqual(overview.overview({}, None, state)["active_task"], "backup-current.log")

    def test_archived_missing_container_is_visible_but_not_pending_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / "tasks").mkdir()
            (state / "restart-journals").mkdir()
            archive = state / "recovery-history/backup-missing.log-unique/journal"
            archive.mkdir(parents=True)
            (archive / "journal.json").write_text(json.dumps({"entries": [{"type": "docker", "id": "a" * 64, "phase": "missing"}]}))
            (state / "tasks/backup-missing.log.json").write_text(json.dumps({
                "state": "failed", "phase": "recovery_missing_containers", "pid": 0,
                "updated_at": 10, "exit_status": 20,
            }))
            result = overview.overview({}, None, state)
            self.assertEqual(result["pending_service_recovery"], 0)
            self.assertEqual(result["last_failure"]["phase"], "recovery_missing_containers")
            self.assertEqual(result["last_failure"]["state"], "failed")
            self.assertIsNone(result["last_success"])

    def test_container_issue_is_preserved_in_last_failure_and_tasks(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / "tasks").mkdir()
            issue = {"id": "ab" * 32, "name": "loxpanel", "state": "running", "stage": "after_copy"}
            (state / "tasks/backup-container.log.json").write_text(json.dumps({
                "task": "backup-container.log", "state": "failed", "phase": "failed",
                "updated_at": 20, "container_issues": [issue],
            }))
            result = overview.overview({}, None, state)
            self.assertEqual(result["last_failure"]["container_issues"], [issue])
            self.assertEqual(result["tasks"][0]["container_issues"], [issue])

    def test_container_issue_display_schema_is_bounded_and_untrusted_text_is_rejected(self):
        valid = {"id": "ab" * 32, "name": "loxpanel", "state": "missing", "stage": "before_copy"}
        invalid = [None, [], "bad", {**valid, "name": "x\ny"}, {**valid, "name": "ä"},
                   {**valid, "id": "loxpanel"}, {**valid, "state": "stopped"},
                   {**valid, "stage": "other"}, {**valid, "name": {"html": "<b>"}}]
        self.assertEqual(overview.container_issues(invalid), [])
        self.assertEqual(overview.container_issues({"bad": valid}), [])
        result = overview.container_issues(invalid + [{**valid, "private": "not exposed"}] * 105)
        self.assertEqual(result, [valid] * 100)

    def test_preview_excludes_backup_stick_not_other_usb_data(self):
        mounted = {"filesystems": [{"target": "/", "fstype": "ext4"}, {"target": "/media/usb/PI_Backup", "fstype": "ext4"}, {"target": "/media/usb/USB_Loxberry", "fstype": "ext4"}]}
        with patch.object(overview.subprocess, "run", return_value=type("Result", (), {"stdout": json.dumps(mounted)})()):
            result = overview.preview({"backup_mode": "snapshot", "metadata_mode": "native-strict"}, "/media/usb/PI_Backup/hostbackup", ["/media/usb/PI_Backup"], "older", {"available_mb": 100})
        sources = {x["path"]: x for x in result["source_volumes"]}
        self.assertFalse(sources["/media/usb/PI_Backup"]["included"])
        self.assertTrue(sources["/media/usb/USB_Loxberry"]["included"])
        self.assertEqual(result["reference_id"], "older")
        self.assertFalse(result["full_baseline_required"])
        self.assertTrue(result["saved_config"])


if __name__ == "__main__":
    unittest.main()
