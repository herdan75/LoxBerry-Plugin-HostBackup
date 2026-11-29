"""Exercise actual safety functions with disposable paths and mocked host services.

The backend entry point is never executed/sourced, no privileged service command
is run and no test copy can target the host root filesystem.
"""

import json
import calendar
import itertools
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
BASH = shutil.which("bash") or (r"C:\Program Files\Git\bin\bash.exe" if os.name == "nt" else None)
SOURCE = ROOT / "bin" / "hostbackup.sh"


def function(name):
    match = re.search(rf"^{re.escape(name)}\(\) \{{\n.*?^\}}\n(?=\n)", SOURCE.read_text(encoding="utf-8"), re.M | re.S)
    if not match:
        raise AssertionError(f"Missing function {name}")
    return match.group(0)


COMMON_FUNCTIONS = (
    "log", "manifest_field", "json_escape", "valid_task_name", "task_state_path",
    "task_state_write", "task_state_value", "task_container_issue_record", "task_container_issues", "prepare_log_file", "write_control_marker",
    "task_failure_on_exit", "install_task_failure_trap", "checked_source_info",
    "watchdog_guard_probe", "watchdog_guard_start", "watchdog_guard_check", "watchdog_guard_release",
)
JOURNAL_FUNCTIONS = (
    "restart_journal_path_is_safe", "restart_journal_update", "restart_journal_create",
    "restart_journal_archive", "restart_journal_finish", "docker_recovery_state", "verify_stopped_docker_targets",
    "restart_journal_retry_type", "recover_restart_journals",
    "systemd_stop_identity", "stop_selected_systemd_targets", "stop_selected_docker_targets", "stop_docker_if_requested",
    "stop_backup_targets", "start_docker_if_needed", "start_systemd_if_needed",
    "log_restart_targets", "start_backup_targets_if_needed", "backup_cleanup_on_exit",
)
SETUP = r'''
set -euo pipefail
cd -- "$RUNTIME_TEST_DIR"
TEST_ROOT="$(pwd)"
ROOT_STATE_DIR="$TEST_ROOT/state"
TASK_DIR="$ROOT_STATE_DIR/tasks"
TASK_LOG_DIR="$ROOT_STATE_DIR/logs"
RESTART_JOURNAL_DIR="$ROOT_STATE_DIR/restart-journals"
LOCK_DIR="$ROOT_STATE_DIR/locks"
LBHOMEDIR="$TEST_ROOT/loxberry"
LBP_BINDIR="$TEST_ROOT/bin"
CONFIG_FILE="$TEST_ROOT/config.json"
mkdir -p "$TASK_DIR" "$TASK_LOG_DIR" "$RESTART_JOURNAL_DIR" "$LOCK_DIR" "$TEST_ROOT/target"
require_root_for_write() { :; }
require_root_permission_ack() { :; }
portable_snapshot() { return 1; }
verify_stopped_docker_targets() { :; }
require_backup_id() { :; }
process_start_ticks() { if [ "${1:-0}" -gt 1 ]; then printf '123\n'; fi; }
task_process_is_current() { return 1; }
acquire_operation_lock() { [ "${BUSY:-false}" != true ]; }
acquire_backup_lock() { :; }
recover_restart_journals() { :; }
backup_root() { printf '%s\n' "$TEST_ROOT/target"; }
strict_child_path() { printf '%s\n' "$2"; }
verify_backup_target() { :; }
protected_systemd_service() { return 1; }
run_hook() { :; }
notify_hostbackup() { :; }
timeout() {
  case "${1:-}" in -k|--kill-after) shift 2 ;; --kill-after=*) shift ;; esac
  shift; "$@"
}
systemctl() {
  case "$1" in
    show) printf 'Id=%s\nNames=%s\nLoadState=loaded\n' "${!#}" "${!#}" ;;
    is-active) [ "$#:$2:$3" = '4:--quiet:--' ] && [ -f "$TEST_ROOT/active-$4" ] ;;
    stop)
      [ "$#:$2" = '3:--' ] || return 99
      grep -q '"phase":"intended"' "$RESTART_JOURNAL_DIR/backup-test.log/journal.json" || return 88
      printf 'stop %s\n' "$3" >> "$TEST_ROOT/service-calls"
      rm -f -- "$TEST_ROOT/active-$3"
      ;;
    start)
      [ "$#:$2" = '3:--' ] || return 99
      printf 'start %s\n' "$3" >> "$TEST_ROOT/service-calls"
      [ "${RESTART_FAIL:-false}" != true ] || return 1
      : > "$TEST_ROOT/active-$3"
      ;;
    *) return 99 ;;
  esac
}
docker() {
  [ "${1:-}" != container ] || shift
  case "$1" in
    ps) : ;;
    inspect)
      case "$3" in
        '{{.Id}}') printf '%064d\n' 123 ;;
        '{{.Id}} {{.State.Running}}')
          printf '%064d ' 123
          if [ -f "$TEST_ROOT/docker-active" ]; then echo true; else echo false; fi ;;
        '{{.State.Running}}') [ ! -f "$TEST_ROOT/docker-active" ] || { echo true; return 0; }; echo false ;;
      esac ;;
    stop)
      grep -q '"phase":"intended"' "$RESTART_JOURNAL_DIR/backup-test.log/journal.json" || return 88
      echo docker-stop >> "$TEST_ROOT/service-calls"
      rm -f -- "$TEST_ROOT/docker-active" ;;
    start)
      echo docker-start >> "$TEST_ROOT/service-calls"
      [ "${RESTART_FAIL:-false}" != true ] || return 1
      : > "$TEST_ROOT/docker-active" ;;
    *) return 99 ;;
  esac
}
'''

PREFLIGHT_MOCKS = r'''
json_get_string() {
  case "$1" in
    backup_root) echo "$TEST_ROOT/target" ;;
    backup_mode) echo "${TEST_BACKUP_MODE:-snapshot}" ;;
    schedule_mode) echo "${TEST_SCHEDULE_MODE:-daily}" ;;
    schedule_time) echo 02:00 ;;
    schedule_weekday) echo 0 ;;
    schedule_monthday) date '+%-d' ;;
  esac
}
json_get_bool() { [ "$1" != create_export_after_backup ] && echo true || echo false; }
json_get_array_lines() {
  case "$1" in
    schedule_weekdays) echo 0 ;;
    schedule_monthdays) date '+%-d' ;;
    schedule_months) echo '*' ;;
  esac
}
df() {
  if [ "$1" = --output=itotal,iavail ]; then
    [ "$LC_ALL" = C ] || return 99
    echo 'Inodes IFree'
    printf '%s %s\n' "${TOTAL_INODES:-999999}" "${FREE_INODES:-999998}"
    return "${INODE_DF_STATUS:-0}"
  elif [ "$1" = --output=avail ]; then
    [ "$LC_ALL" = C ] && [ "$2" = -BM ] && [ "$3" = -- ] || return 99
    printf 'Avail\n%sM\n' "${FREE_MB:-4000}"
    return "${SPACE_DF_STATUS:-0}"
  else
    echo 'Filesystem Total Used Available Percent Mount'
    printf 'mock 999999 1 %s 1 /fixture\n' "${FREE_MB:-4000}"
  fi
}
metadata_mode() { echo "${TEST_METADATA_MODE:-native-strict}"; }
portable_snapshot() { [ "$(metadata_mode)" = portable-archive ] && [ "$(json_get_string backup_mode)" = snapshot ]; }
portable_helper() {
  case "$1" in
    status) printf '{"initialized":%s,"key_confirmed":true,"available":true}\n' "${REPOSITORY_READY:-true}" ;;
    parent) printf '%s\n' '{"backup_id":""}' ;;
    *) return 99 ;;
  esac
}
metadata_capability_probe() { :; }
source_info() { printf '%s\n' '{"status":"ok","selection":{"policy":"legacy","overrides":{}},"volumes":[],"notices":[],"errors":[]}'; }
# Worker tests exercise the production frozen-list orchestration without ever
# loading its real host-root enumerator. Only this exact helper is intercepted;
# ordinary -c receipts still use the test runner's Python interpreter.
python3() {
  if [ "${1:-}" = "$LBP_BINDIR/hostbackup-sources.py" ]; then
    shift
    local action="$1" report="" verification="" excludes="" home="" config="" for_rsync=false
    shift
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --report) report="$2"; shift 2 ;;
        --verification-report) verification="$2"; shift 2 ;;
        --excludes) excludes="$2"; shift 2 ;;
        --loxberry-home) home="$2"; shift 2 ;;
        --config) config="$2"; shift 2 ;;
        --omit-sockets) shift ;;
        --progress) [ "$action" = files ] || return 99; shift ;;
        --for-rsync) for_rsync=true; shift ;;
        *) return 99 ;;
      esac
    done
    local private_dir="${report%/source-selection.json}"
    [[ "$private_dir" == "$RESTART_JOURNAL_DIR/backup-"*.log ]] || return 99
    [ "$report" = "$private_dir/source-selection.json" ] || return 99
    [ -d "$private_dir" ] && [ ! -L "$private_dir" ] || return 99
    case "$action" in
      files)
        [ "$config" = "$CONFIG_FILE" ] && [ "$home" = "$LBHOMEDIR" ] || return 99
        [ "$excludes" = "$private_dir/source-excludes.txt" ] || return 99
        grep -Fxq /proc "$excludes" || return 99
        printf '%s\n' '{"mount_verification_version":2,"status":"ok","fixture":true}' > "$report"
        if [ "$for_rsync" = true ]; then printf './fixture.txt\0'; else printf '.\0./fixture.txt\0'; fi
        ;;
      verify)
        [ "$verification" = "$private_dir/source-verification.json" ] || return 99
        grep -q '"fixture":true' "$report" || return 99
        printf '%s\n' '{"version":2,"status":"ok","relevant_changes_count":0}' > "$verification"
        ;;
      *) return 99 ;;
    esac
  elif [ "${1:-}" = -c ]; then
    "$RUNTIME_PYTHON" "$@"
  else
    echo 'Unexpected Python script; host enumeration forbidden' >&2
    return 99
  fi
}
assert_mock_copy_scope() {
  local arg files="" excludes="" from0=false recursive=false dirs=false
  for arg in "$@"; do
    case "$arg" in
      --from0) from0=true ;;
      --no-recursive) recursive=true ;;
      --dirs) dirs=true ;;
      --files-from=*) files="${arg#--files-from=}" ;;
      --exclude-from=*) excludes="${arg#--exclude-from=}" ;;
    esac
  done
  [ "$from0:$recursive:$dirs" = true:true:true ] || return 99
  [[ "$files" == "$RESTART_JOURNAL_DIR/backup-"*.log/source-files.nul ]] || return 99
  # Selection already applied the private newline-delimited exclusions.
  # --from0 must not reinterpret that file as a single NUL-delimited rule.
  [ -z "$excludes" ] || return 99
  cmp -- "$files" <(printf './fixture.txt\0') || return 99
}
current_mount_value() { echo ext4; }
latest_complete_backup() { echo "${REFERENCE:-}"; }
latest_sized_complete_backup() { [ "${NO_ESTIMATE:-false}" = true ] || echo "$TEST_ROOT/historical"; }
backup_excludes() { echo /proc; }
rsync() { echo forbidden-copy >> "$TEST_ROOT/copy-called"; return 99; }
# Some worker tests extract the real selection reader before installing these
# unrelated preflight doubles. Preserve it: otherwise the fixture silently
# changes an explicit stop selection into the legacy empty-selection path.
if ! declare -F selected_stop_targets >/dev/null; then
  selected_stop_targets() { :; }
fi
mkdir -p "$TEST_ROOT/historical"
printf '{"size_bytes":10737418240}\n' > "$TEST_ROOT/historical/manifest.json"
mkdir -p "$LBP_BINDIR"
printf '#!/bin/sh\nexit 99\n' > "$LBP_BINDIR/restic"
chmod +x "$LBP_BINDIR/restic"
'''

PREFLIGHT_FUNCTIONS = ("backup_available_mb", "backup_inode_status", "baseline_space_requirement_mb", "docker_preflight_status", "preflight_backup")
METADATA_PROFILES = ("native-strict", "network-compatible", "fake-super", "portable-archive")

LOCK_MOCKS = r'''
OPERATION_LOCK_FILE="$LOCK_DIR/operation.lock"
flock() {
  printf '%s\n' "$*" >> "$TEST_ROOT/flock-calls"
  [ "$1:$2:$3:$5" = '-n:-E:5:9' ] || return 64
  case "${LOCK_RESULT:-0}" in
    0|5) ;;
    *) echo "Simulated flock technical error" >&2 ;;
  esac
  return "${LOCK_RESULT:-0}"
}
'''


@unittest.skipUnless(BASH and Path(BASH).exists(), "Bash is required for shell behavior tests")
class RuntimeSafetyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="hostbackup-runtime-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def run_shell(self, script, names=(), env=None, expected=0):
        windows_setup = 'mkdir() { if [ "${1:-}" = -m ]; then shift 2; fi; command mkdir "$@"; }\n' if os.name == "nt" else ""
        source = SETUP + "\n" + windows_setup + "\n".join(function(n) for n in (*COMMON_FUNCTIONS, *names)) + "\n" + script
        result = subprocess.run(
            [BASH, "-s"], input=source, text=True, encoding="utf-8", capture_output=True,
            env={**os.environ, "RUNTIME_TEST_DIR": self.root.as_posix(),
                 "RUNTIME_PYTHON": Path(sys.executable).as_posix(), **(env or {})},
            # Journal fixtures spawn many real Bash/Perl processes; Windows
            # process startup under concurrent validation can exceed 30 seconds.
            # Keep a finite bound without altering any production timeout.
            timeout=90 if os.name == "nt" else 60, check=False,
        )
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result

    def test_preflight_fixtures_preserve_the_real_stop_selection_reader(self):
        selection = {"stop_targets": [{"type": "systemd", "name": "squeezelite-lbp@inst_bad.service"},
                                      {"type": "docker", "name": "sonn-core"}]}
        (self.root / "config.json").write_text(json.dumps(selection), encoding="utf-8")
        result = self.run_shell(PREFLIGHT_MOCKS + '\nselected_stop_targets\n', ("selected_stop_targets",))
        self.assertEqual(result.stdout, "systemd\tsqueezelite-lbp@inst_bad.service\ndocker\tsonn-core\n")

    def test_baseline_comparison_rejects_insufficient_space(self):
        for mode in ("snapshot", "full"):
            with self.subTest(mode=mode):
                result = self.run_shell(PREFLIGHT_MOCKS + '\npreflight_backup\n', PREFLIGHT_FUNCTIONS, {"TEST_BACKUP_MODE": mode})
                data = json.loads(result.stdout)
                self.assertEqual(data["status"], "error")
                self.assertEqual(data["baseline_estimate_mb"], 10240)
                self.assertEqual(data["baseline_required_mb"], 12288)

    def test_preflight_without_history_explains_estimate_limit(self):
        result = self.run_shell(PREFLIGHT_MOCKS + '\npreflight_backup\n', PREFLIGHT_FUNCTIONS, {"NO_ESTIMATE": "true"})
        data = json.loads(result.stdout)
        self.assertEqual(data["status"], "ok")
        self.assertTrue(any("keine verlaessliche Groessenschaetzung" in item for item in data["notices"]))
        self.assertTrue(any("Quoten" in item for item in data["notices"]))

    def test_zero_inodes_is_a_real_error(self):
        result = self.run_shell(PREFLIGHT_MOCKS + '\npreflight_backup\n', PREFLIGHT_FUNCTIONS, {"FREE_MB": "20000", "FREE_INODES": "0"})
        self.assertEqual(json.loads(result.stdout)["status"], "error")

    def test_inode_status_normalizes_unknown_and_untrusted_counters(self):
        cases = (
            ("100 40", 0, "100 40 known"),
            ("100 0", 0, "100 0 known"),
            ("000100 000040", 0, "100 40 known"),
            ("000100 000000", 0, "100 0 known"),
            ("0 0", 0, "-1 -1 unreported"),
            ("0 17", 0, "-1 -1 unreported"),
            ("- -", 0, "-1 -1 unreported"),
            ("100 -", 0, "-1 -1 invalid"),
            ("- 0", 0, "-1 -1 invalid"),
            ("100 -1", 0, "-1 -1 invalid"),
            ("invalid 0", 0, "-1 -1 invalid"),
            ("100 1.0", 0, "-1 -1 invalid"),
            ("100 101", 0, "-1 -1 invalid"),
            ("18446744073709551615 0", 0, "-1 -1 invalid"),
            ("100 18446744073709551615", 0, "-1 -1 invalid"),
            ("9223372036854775808 0", 0, "-1 -1 invalid"),
            ("9223372036854775807 0", 0, "9223372036854775807 0 known"),
            ("9" * 5000 + " 0", 0, "-1 -1 invalid"),
            ("100 0 extra", 0, "-1 -1 invalid"),
            ("", 0, "-1 -1 invalid"),
            (None, 0, "-1 -1 invalid"),
            (None, 1, "-1 -1 df-error"),
            ("100 0", 1, "-1 -1 df-error"),
        )
        for row, code, expected in cases:
            with self.subTest(row=(row[:50] if row else row), code=code):
                result = self.run_shell(r'''
df() {
  [ "$LC_ALL" = C ] || return 98
  [ "$#" -eq 3 ] && [ "$1" = --output=itotal,iavail ] && [ "$2" = -- ] && [ "$3" = '/fixture path/with spaces' ] || return 99
  printf '%s' "$TEST_DF_OUTPUT"
  return "$TEST_DF_EXIT"
}
backup_inode_status '/fixture path/with spaces'
''', ("backup_inode_status",), {
                    "TEST_DF_OUTPUT": "" if row is None else "Inodes IFree\n" + row + "\n",
                    "TEST_DF_EXIT": str(code), "LC_ALL": "C.UTF-8",
                })
                self.assertEqual(result.stdout.strip(), expected)
                self.assertEqual(result.stderr, "")

    def test_inode_preflight_matrix_all_profiles_and_backup_modes(self):
        cases = (
            ("0", "0", "0", "ok", True),
            ("999999", "0", "0", "error", False),
            ("999999", "999998", "0", "ok", False),
            ("999999", "0", "1", "ok", True),
        )
        for profile in METADATA_PROFILES:
            for mode in ("full", "snapshot"):
                for total, available, df_status, status, unknown in cases:
                    with self.subTest(profile=profile, mode=mode, total=total, available=available, df_status=df_status):
                        result = self.run_shell(PREFLIGHT_MOCKS + '\npreflight_backup\n', PREFLIGHT_FUNCTIONS, {
                            "TEST_METADATA_MODE": profile, "TEST_BACKUP_MODE": mode,
                            "TOTAL_INODES": total, "FREE_INODES": available,
                            "INODE_DF_STATUS": df_status, "FREE_MB": "20000",
                        })
                        data = json.loads(result.stdout)
                        inode_check = next(check for check in data["checks"] if check["name"] == "Freie Inodes")
                        self.assertEqual(data["status"], status)
                        self.assertEqual(inode_check["ok"], status == "ok")
                        self.assertEqual(inode_check["informational"], unknown)
                        self.assertEqual("unbekannt" in inode_check["value"], unknown)
                        self.assertEqual(any("Freie Inodes sind unbekannt" in notice for notice in data["notices"]), unknown)
                        if status == "error":
                            self.assertIn("keine freien Inodes", data["warnings"][0])
                        else:
                            self.assertEqual(data["warnings"], [])
                        if df_status != "0":
                            self.assertIn("df-Inode-Abfrage fehlgeschlagen", inode_check["value"])
                        self.assertFalse((self.root / "copy-called").exists())
                        self.assertFalse((self.root / "service-calls").exists())

    def test_unknown_inodes_do_not_override_other_preflight_errors(self):
        cases = (
            ("target", 'verify_backup_target() { echo "Target identity mismatch"; return 14; }', {}, "Target identity mismatch"),
            ("metadata", 'metadata_capability_probe() { METADATA_PROBE_MESSAGE="Metadata mismatch"; return 1; }', {}, "Metadata mismatch"),
            ("source", '''source_info() { printf '%s\\n' '{"status":"error","errors":["Source unavailable"]}'; }''', {}, "Source unavailable"),
            ("capacity", "", {"FREE_MB": "4000"}, "Vollstaendige Basiskopie"),
            ("repository", "", {"TEST_BACKUP_MODE": "snapshot", "REPOSITORY_READY": "false"}, "Repository einrichten"),
            ("copy-tool", '''command() { if [ "$1" = -v ] && [ "$2" = tar ]; then return 1; fi; builtin command "$@"; }''', {}, "Pflichtcheck fehlgeschlagen"),
        )
        for label, override, environment, message in cases:
            with self.subTest(check=label):
                result = self.run_shell(PREFLIGHT_MOCKS + '\n' + override + '\npreflight_backup\n', PREFLIGHT_FUNCTIONS, {
                    "TEST_METADATA_MODE": "portable-archive", "TEST_BACKUP_MODE": "full",
                    "TOTAL_INODES": "0", "FREE_INODES": "0", "FREE_MB": "20000", **environment,
                })
                data = json.loads(result.stdout)
                self.assertEqual(data["status"], "error")
                self.assertIn(message, data["warnings"][0])
                inode_check = next(check for check in data["checks"] if check["name"] == "Freie Inodes")
                self.assertTrue(inode_check["ok"])
                self.assertTrue(inode_check["informational"])

    def test_known_inode_exhaustion_blocks_start_and_worker(self):
        for entrypoint in ("start_backup", "create_backup"):
            for mode in ("full", "snapshot"):
                with self.subTest(entrypoint=entrypoint, mode=mode):
                    backup_id = f"inode-{entrypoint}-{mode}"
                    self.run_shell(PREFLIGHT_MOCKS + r'''
launch_background() { echo forbidden-launch > "$TEST_ROOT/launch-called"; return 99; }
stop_backup_targets() { echo forbidden-stop > "$TEST_ROOT/stop-called"; return 99; }
''' + f'\n{entrypoint} {backup_id}\n', (*PREFLIGHT_FUNCTIONS, entrypoint), {
                        "TEST_METADATA_MODE": "portable-archive", "TEST_BACKUP_MODE": mode,
                        "TOTAL_INODES": "100", "FREE_INODES": "0", "FREE_MB": "20000",
                    }, expected=17)
                    task = json.loads((self.root / f"state/tasks/backup-{backup_id}.log.json").read_text())
                    self.assertEqual(task["phase"], "preflight_error")
                    self.assertFalse((self.root / "launch-called").exists())
                    self.assertFalse((self.root / "stop-called").exists())
                    self.assertFalse((self.root / "copy-called").exists())
                    self.assertFalse((self.root / f"target/{backup_id}").exists())

    def test_unknown_inodes_allow_start_without_warning_override(self):
        for mode in ("full", "snapshot"):
            with self.subTest(mode=mode):
                backup_id = f"unknown-inodes-{mode}"
                self.run_shell(PREFLIGHT_MOCKS + r'''
launch_background() { echo mocked-launch > "$TEST_ROOT/launch-called"; echo 4242; }
''' + f'\nstart_backup {backup_id}\n', (*PREFLIGHT_FUNCTIONS, "start_backup"), {
                    "TEST_METADATA_MODE": "portable-archive", "TEST_BACKUP_MODE": mode,
                    "TOTAL_INODES": "0", "FREE_INODES": "0", "FREE_MB": "20000",
                })
                self.assertEqual((self.root / "launch-called").read_text().strip(), "mocked-launch")
                self.assertFalse((self.root / "copy-called").exists())
                self.assertFalse((self.root / "service-calls").exists())
                self.assertFalse((self.root / f"target/{backup_id}").exists())

    def test_missing_saved_target_never_uses_local_default(self):
        result = self.run_shell(PREFLIGHT_MOCKS + r'''
json_get_string() { [ "$1" != backup_mode ] || echo snapshot; }
metadata_capability_probe() { echo forbidden > "$TEST_ROOT/probe-called"; }
preflight_backup
''', PREFLIGHT_FUNCTIONS)
        data = json.loads(result.stdout)
        self.assertEqual(data["status"], "error")
        self.assertIn("Kein Backup-Ziel gespeichert", data["warnings"][0])
        self.assertFalse((self.root / "probe-called").exists())

    def test_unmounted_selected_source_blocks_start(self):
        result = self.run_shell(PREFLIGHT_MOCKS + r'''
source_info() { printf '%s\n' '{"status":"error","errors":["Ausgewaehlte Quelle ist nicht eingebunden: /mnt/nas"]}'; }
preflight_backup
''', PREFLIGHT_FUNCTIONS)
        data = json.loads(result.stdout)
        self.assertEqual(data["status"], "error")
        self.assertIn("nicht eingebunden", data["warnings"][0])

    def test_preflight_retains_detailed_metadata_failure(self):
        result = self.run_shell(PREFLIGHT_MOCKS + r'''
metadata_capability_probe() {
  METADATA_PROBE_MESSAGE='Dateirechte stimmen nicht ueberein.'
  METADATA_PROBE_JSON='{"status":"error","checks":[{"name":"Dateirechte","status":"error","expected":"6750","actual":"0666"}],"advice":["Portable Archive pruefen"]}'
  return 1
}
preflight_backup
''', PREFLIGHT_FUNCTIONS)
        data = json.loads(result.stdout)
        self.assertEqual(data["status"], "error")
        self.assertEqual(data["metadata_probe"]["checks"][0]["actual"], "0666")

    def test_portable_validation_accepts_plain_and_dot_prefixed_members(self):
        for prefix in ("", "./"):
            with self.subTest(prefix=prefix):
                result = self.run_shell(r'''
metadata_mode() { echo portable-archive; }
mkdir -p "$TEST_ROOT/source/etc" "$TEST_ROOT/source/opt/loxberry" "$TEST_ROOT/source/var/lib" "$TEST_ROOT/source/mnt/docker"
printf '{}' > "$TEST_ROOT/target/manifest.json"
tar -C "$TEST_ROOT/source" -cf "$TEST_ROOT/target/rootfs.tar" "${MEMBER_PREFIX}etc" "${MEMBER_PREFIX}opt/loxberry" "${MEMBER_PREFIX}var/lib" "${MEMBER_PREFIX}mnt/docker"
validate_completed_backup "$TEST_ROOT/target" full '' 200000000 200 0
''', ("validate_completed_backup",), {"MEMBER_PREFIX": prefix})
                self.assertIn("Backup validation status: ok", result.stdout)

    def test_full_preflight_stops_worker_before_target_and_services(self):
        result = self.run_shell(PREFLIGHT_MOCKS + r'''
stop_backup_targets() { echo forbidden-stop > "$TEST_ROOT/stop-called"; return 99; }
create_backup test
''', (*PREFLIGHT_FUNCTIONS, "create_backup"), expected=17)
        self.assertFalse((self.root / "stop-called").exists())
        self.assertFalse((self.root / "copy-called").exists())
        self.assertFalse((self.root / "target/test").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["phase"], "preflight_error")

    def test_backup_errexit_recovers_after_function_locals_unwind(self):
        self.run_shell(PREFLIGHT_MOCKS + r'''
FREE_MB=20000
write_backup_marker() { :; }
write_manifest() { printf '{"status":"%s","size_bytes":0,"files_count":0,"started_at":"fixture"}\n' "$3" > "$1/manifest.json"; }
stop_backup_targets() { restart_journal_update "$1" intended systemd demo.service; return 33; }
create_backup test
''', (*JOURNAL_FUNCTIONS, *PREFLIGHT_FUNCTIONS, "manifest_started_at", "create_backup"), expected=33)
        self.assertTrue((self.root / "active-demo.service").exists())
        self.assertFalse((self.root / "state/restart-journals/backup-test.log").exists())
        state = json.loads((self.root / "state/tasks/backup-test.log.json").read_text())
        self.assertEqual(state["state"], "failed")
        self.assertEqual(state["exit_status"], 33)

    def test_export_errexit_cleans_only_temporary_files_and_preserves_status(self):
        self.run_shell(r'''
mkdir -p "$TEST_ROOT/target/test/rootfs"
printf '{"status":"complete"}' > "$TEST_ROOT/target/test/manifest.json"
printf '{"status":"ok"}' > "$TEST_ROOT/target/test/backup-validation.json"
printf old-export > "$TEST_ROOT/target/test.tar.gz"
safe_backup_target() { printf '%s\n' "$TEST_ROOT/target/test"; }
flock() { :; }
tar_metadata_options() { :; }
run_with_heartbeat() { printf partial > "$TEST_ROOT/target/test.tar.gz.tmp.$$"; }
tar() { :; }
sha256sum() { return 32; }
export_backup test
''', ("export_cleanup_on_exit", "is_export_work_file", "export_backup"), expected=32)
        self.assertEqual((self.root / "target/test.tar.gz").read_text(), "old-export")
        self.assertEqual(list((self.root / "target").glob("*.tmp.*")), [])
        state = json.loads((self.root / "state/tasks/export-test.log.json").read_text())
        self.assertEqual(state["state"], "failed")
        self.assertEqual(state["exit_status"], 32)

    def test_import_validation_failure_retains_archive_in_quarantine(self):
        self.run_shell(r'''
archive="$TEST_ROOT/incoming.tar.gz"
printf invalid > "$archive"
HOSTBACKUP_IMPORT_CLEANUP=1
HOSTBACKUP_TASK_ID=import-test.log
json_get_number() { echo 1024; }
validate_import_archive() { return 31; }
quarantine_import_archive() { mv -- "$1" "$TEST_ROOT/quarantine.tar.gz"; }
import_backup "$archive"
''', ("import_cleanup_on_exit", "install_import_cleanup_trap", "import_backup"), expected=31)
        self.assertFalse((self.root / "incoming.tar.gz").exists())
        self.assertEqual((self.root / "quarantine.tar.gz").read_text(), "invalid")
        state = json.loads((self.root / "state/tasks/import-test.log.json").read_text())
        self.assertEqual(state["exit_status"], 31)

    def test_fast_worker_result_cannot_be_overwritten_by_late_pid_registration(self):
        self.run_shell(r'''
definition="$(declare -f task_state_write)"
eval "${definition/task_state_write/actual_task_state_write}"
task_state_write() {
  if [ "$2:$3" = running:launched ]; then
    local attempt
    for attempt in {1..100}; do
      [ -e "$TEST_ROOT/worker-finished" ] && break
      sleep .02
    done
    [ -e "$TEST_ROOT/worker-finished" ] || return 91
  fi
  actual_task_state_write "$@"
}
nohup() { "$@"; }
setsid() { "$@"; }
fast_worker() {
  actual_task_state_write backup-fast.log finished complete "$TASK_LOG_DIR/backup-fast.log" "$BASHPID" 0
  : > "$TEST_ROOT/worker-finished"
}
launch_background backup-fast.log "$TASK_LOG_DIR/backup-fast.log" fast_worker
''', ("launch_background",))
        state = json.loads((self.root / "state/tasks/backup-fast.log.json").read_text())
        self.assertEqual(state["state"], "finished")
        self.assertEqual(state["phase"], "complete")
        self.assertEqual(state["exit_status"], 0)

    def test_all_schedules_share_warning_error_and_busy_behavior(self):
        for mode in ("daily", "weekly", "monthly"):
            for status, busy, code, phase in (("ok", False, 0, "launched"), ("warning", False, 0, "launched"), ("error", False, 17, "preflight_error"), ("ok", True, 5, "busy")):
                with self.subTest(mode=mode, status=status, busy=busy):
                    result = self.run_shell(PREFLIGHT_MOCKS + r'''
preflight_backup() { printf '{"status":"%s","warnings":[]}\n' "$TEST_STATUS"; }
launch_background() { task_state_write "$1" running launched "$2" 4242 ''; echo 4242; }
schedule_run
''', ("start_backup", "schedule_run"), {"TEST_SCHEDULE_MODE": mode, "TEST_STATUS": status, "BUSY": str(busy).lower()}, expected=code)
                    tasks = list((self.root / "state/tasks").glob("*.json"))
                    latest = max(tasks, key=lambda p: p.stat().st_mtime_ns)
                    self.assertEqual(json.loads(latest.read_text())["phase"], phase)

    def test_cron_routes_every_schedule_through_scheduler(self):
        install = function("install_schedule").replace('local cron_file="/etc/cron.d/loxberryhostbackup"', 'local cron_file="$TEST_ROOT/cron.txt"')
        for mode in ("daily", "weekly", "monthly"):
            with self.subTest(mode=mode):
                self.run_shell(PREFLIGHT_MOCKS + '\n' + install + '\ninstall_schedule\n', env={"TEST_SCHEDULE_MODE": mode})
                self.assertIn("hostbackup.sh schedule-run", (self.root / "cron.txt").read_text())

    def test_month_end_cron_wakes_for_every_combination_and_guard_filters_extra_days(self):
        # Use real calendar month lengths, actual generated cron fields and the
        # unchanged schedule_run guard; never execute cron or start a backup.
        install = function("install_schedule").replace('local cron_file="/etc/cron.d/loxberryhostbackup"', 'local cron_file="$TEST_ROOT/cron.txt"')
        cases = [combo for n in range(1, 5) for combo in itertools.combinations(range(28, 32), n)]
        script = [install, r'''
json_get_bool() { echo true; }
json_get_string() { case "$1" in schedule_mode) echo monthly;; schedule_time) echo 02:00;; schedule_monthday) echo 29;; *) echo 0;; esac; }
json_get_array_lines() { case "$1" in schedule_monthdays) printf '%s\n' "${days_selected[@]}";; schedule_months) echo '*';; *) echo 0;; esac; }
''']
        for combo in cases:
            script += ["days_selected=(" + " ".join(map(str, combo)) + ")", "install_schedule", "tail -n 1 \"$TEST_ROOT/cron.txt\""]
        fields = self.run_shell("\n".join(script)).stdout.splitlines()
        self.assertEqual(len(fields), len(cases))
        for combo, line in zip(cases, fields):
            wakes = set(map(int, line.split()[2].split(",")))
            for year, month in ((2027, 2), (2028, 2), (2027, 4), (2027, 5)):
                last = calendar.monthrange(year, month)[1]
                self.assertLessEqual({min(day, last) for day in combo}, wakes, (combo, year, month))
        # The generated extra cron wake on 28 April must NOT produce a backup;
        # on 29 and 30 April exactly one backup each must actually start.
        guard = self.run_shell(script[1] + r'''
days_selected=(29 31)
start_backup() { echo "backup $fixture_day"; }
date() { case "$1" in '+%-d') echo "$fixture_day";; '+%-m') echo 4;; '+%Y-%m-01') echo 2027-04-01;; -d) echo 30;; *) return 77;; esac; }
for fixture_day in 28 29 30; do (schedule_run); done
''', ("schedule_run",))
        self.assertEqual(guard.stdout.splitlines(), ["backup 29", "backup 30"])

    def test_service_stop_is_preceded_by_durable_intent(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
: > "$TEST_ROOT/active-demo.service"
printf 'systemd\tdemo.service\n' > "$TEST_ROOT/selected.tsv"
stop_selected_systemd_targets "$state_dir" "$TEST_ROOT/selected.tsv"
''', JOURNAL_FUNCTIONS)
        journal = json.loads((self.root / "state/restart-journals/backup-test.log/journal.json").read_text())
        self.assertEqual(journal["entries"][0]["phase"], "stopped")
        self.assertEqual((self.root / "service-calls").read_text().strip(), "stop demo.service")

    def test_journal_write_failure_prevents_service_stop(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
: > "$TEST_ROOT/active-demo.service"
printf 'systemd\tdemo.service\n' > "$TEST_ROOT/selected.tsv"
restart_journal_update() { return 20; }
stop_selected_systemd_targets "$state_dir" "$TEST_ROOT/selected.tsv"
''', JOURNAL_FUNCTIONS, expected=20)
        self.assertFalse((self.root / "service-calls").exists())
        self.assertTrue((self.root / "active-demo.service").exists())

    def test_docker_stop_is_preceded_by_durable_intent(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
: > "$TEST_ROOT/docker-active"
printf 'docker\tdemo\n' > "$TEST_ROOT/selected.tsv"
stop_selected_docker_targets "$state_dir" "$TEST_ROOT/selected.tsv"
start_backup_targets_if_needed "$state_dir"
restart_journal_finish "$state_dir"
''', JOURNAL_FUNCTIONS)
        self.assertTrue((self.root / "docker-active").exists())
        self.assertEqual((self.root / "service-calls").read_text().splitlines(), ["docker-stop", "docker-start"])

    def test_cleanup_recovers_with_backup_medium_missing(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
restart_journal_update "$state_dir" intended systemd demo.service
restart_journal_update "$state_dir" stopped systemd demo.service
log_file="$TASK_LOG_DIR/backup-test.log"
prepare_log_file "$log_file" truncate
backup_cleanup_on_exit 11 "$TEST_ROOT/vanished-medium/backup" "$log_file" false '' backup-test.log "$state_dir"
''', JOURNAL_FUNCTIONS)
        self.assertTrue((self.root / "active-demo.service").exists())
        self.assertFalse((self.root / "state/restart-journals/backup-test.log").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["state"], "failed")

    def test_failed_restart_is_retained_and_retried_after_new_process(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
restart_journal_update "$state_dir" intended systemd demo.service
log_file="$TASK_LOG_DIR/backup-test.log"
prepare_log_file "$log_file" truncate
backup_cleanup_on_exit 143 "$TEST_ROOT/missing" "$log_file" false '' backup-test.log "$state_dir"
''', JOURNAL_FUNCTIONS, {"RESTART_FAIL": "true"}, expected=1)
        self.assertTrue((self.root / "state/restart-journals/backup-test.log/journal.json").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["phase"], "cleanup_failed")
        self.run_shell('recover_restart_journals\n', JOURNAL_FUNCTIONS)
        self.assertTrue((self.root / "active-demo.service").exists())
        self.assertFalse((self.root / "state/restart-journals/backup-test.log").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["phase"], "recovered_after_interruption")

    def test_scheduled_busy_recovery_is_silent_and_retries_untouched_journal(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
restart_journal_update "$state_dir" intended systemd demo.service
task_state_write backup-test.log running retention "$TASK_LOG_DIR/backup-test.log" 4242 ''
''', JOURNAL_FUNCTIONS)
        journal_path = self.root / "state/restart-journals/backup-test.log/journal.json"
        task_path = self.root / "state/tasks/backup-test.log.json"
        journal_before, task_before = journal_path.read_bytes(), task_path.read_bytes()
        result = self.run_shell(LOCK_MOCKS + '\nrecover_restart_journals --scheduled\n',
                                (*JOURNAL_FUNCTIONS, "acquire_operation_lock"), {"LOCK_RESULT": "5"})
        self.assertEqual(result.stdout + result.stderr, "")
        self.assertEqual(journal_path.read_bytes(), journal_before)
        self.assertEqual(task_path.read_bytes(), task_before)
        self.assertFalse((self.root / "service-calls").exists())
        self.assertEqual(list((self.root / "state/logs").iterdir()), [])
        result = self.run_shell(LOCK_MOCKS + '\nrecover_restart_journals --scheduled\n',
                                (*JOURNAL_FUNCTIONS, "acquire_operation_lock"))
        self.assertIn("Recovering interrupted task", result.stdout)
        self.assertTrue((self.root / "active-demo.service").exists())
        self.assertFalse(journal_path.exists())
        self.assertEqual(json.loads(task_path.read_text())["phase"], "recovered_after_interruption")

    def test_manual_busy_recovery_remains_an_error(self):
        result = self.run_shell(LOCK_MOCKS + '\nrecover_restart_journals\n',
                                ("acquire_operation_lock", "recover_restart_journals"), {"LOCK_RESULT": "5"}, expected=5)
        self.assertEqual(result.stdout, "")
        self.assertEqual(result.stderr.strip(), "Another HostBackup operation is active.")

    def test_scheduled_recovery_does_not_hide_technical_lock_errors(self):
        for code in (1, 64, 69, 73):
            with self.subTest(code=code):
                result = self.run_shell(LOCK_MOCKS + '\nrecover_restart_journals --scheduled\n',
                                        ("acquire_operation_lock", "recover_restart_journals"), {"LOCK_RESULT": str(code)}, expected=code)
                self.assertIn("Simulated flock technical error", result.stderr)
                self.assertNotIn("Another HostBackup", result.stderr)

    def test_scheduled_recovery_does_not_hide_lock_open_error(self):
        result = self.run_shell(LOCK_MOCKS + r'''
OPERATION_LOCK_FILE="$TEST_ROOT/missing-parent/operation.lock"
recover_restart_journals --scheduled
''', ("acquire_operation_lock", "recover_restart_journals"), expected=1)
        self.assertIn("operation.lock", result.stderr)
        self.assertFalse((self.root / "flock-calls").exists())

    def test_scheduled_recovery_rejects_symlink_lock(self):
        # Bash predicate mock is portable to Windows; Linux covers real symlinks below.
        result = self.run_shell(LOCK_MOCKS + r'''
[() { if [[ "$1:${2:-}:${3:-}" == "!:-L:$OPERATION_LOCK_FILE" ]]; then return 1; fi; builtin [ "$@"; }
recover_restart_journals --scheduled
''', ("acquire_operation_lock", "recover_restart_journals"), expected=13)
        self.assertIn("Unsafe operation lock symlink", result.stderr)
        self.assertFalse((self.root / "flock-calls").exists())

    def test_recovery_rejects_unknown_flags_and_nonroot_before_lock(self):
        for args in ("--silent", "--scheduled extra", "--scheduled --scheduled"):
            with self.subTest(args=args):
                result = self.run_shell(LOCK_MOCKS + '\nrecover_restart_journals ' + args + '\n',
                                        ("acquire_operation_lock", "recover_restart_journals"), expected=64)
                self.assertIn("Usage: recover-services", result.stderr)
        result = self.run_shell(LOCK_MOCKS + '\nrequire_root_for_write() { echo denied >&2; return 13; }\nrecover_restart_journals --scheduled\n',
                                ("acquire_operation_lock", "recover_restart_journals"), expected=13)
        self.assertIn("denied", result.stderr)
        self.assertFalse((self.root / "flock-calls").exists())

    def test_scheduled_empty_recovery_is_silent(self):
        result = self.run_shell(LOCK_MOCKS + '\nrecover_restart_journals --scheduled\n',
                                ("acquire_operation_lock", "recover_restart_journals"))
        self.assertEqual(result.stdout + result.stderr, "")

    def test_scheduled_recovery_keeps_failed_restart_visible_and_retryable(self):
        result = self.run_shell(LOCK_MOCKS + r'''
state_dir="$(restart_journal_create backup-test.log)"
restart_journal_update "$state_dir" intended systemd demo.service
recover_restart_journals --scheduled
''', (*JOURNAL_FUNCTIONS, "acquire_operation_lock"), {"RESTART_FAIL": "true"}, expected=1)
        self.assertIn("Recovering systemd demo.service", result.stdout)
        self.assertTrue((self.root / "state/restart-journals/backup-test.log/journal.json").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["phase"], "cleanup_failed")

    def test_operation_lock_modes_and_inherited_lock(self):
        for mode, flag in (("exclusive", "-x"), ("shared", "-s")):
            with self.subTest(mode=mode):
                self.run_shell(LOCK_MOCKS + '\nacquire_operation_lock ' + mode + '\n[ "$HOSTBACKUP_OPERATION_LOCK_HELD" = 1 ]\nacquire_operation_lock exclusive\n',
                               ("acquire_operation_lock",))
                self.assertEqual((self.root / "flock-calls").read_text().splitlines()[-1], '-n -E 5 ' + flag + ' 9')
        self.assertEqual(len((self.root / "flock-calls").read_text().splitlines()), 2)

    @unittest.skipUnless(sys.platform == "linux", "Real flock contention requires Linux")
    def test_scheduled_recovery_with_real_lock_and_symlink(self):
        if not shutil.which("flock"):
            if os.environ.get("HOSTBACKUP_REQUIRE_LINUX_INTEGRATION") == "1":
                self.fail("Real lock test dependency missing: flock")
            self.skipTest("Real lock test dependency missing: flock")
        import fcntl
        lock_path = self.root / "operation.lock"
        script = 'OPERATION_LOCK_FILE="$TEST_ROOT/operation.lock"\nrecover_restart_journals'
        names = ("acquire_operation_lock", "recover_restart_journals")
        with lock_path.open("w") as holder:
            fcntl.flock(holder, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = self.run_shell(script + ' --scheduled\n', names)
            self.assertEqual(result.stdout + result.stderr, "")
            result = self.run_shell(script + '\n', names, expected=5)
            self.assertIn("Another HostBackup operation is active", result.stderr)
            result = self.run_shell('OPERATION_LOCK_FILE="$TEST_ROOT/operation.lock"\nacquire_operation_lock shared\n', names, expected=5)
            self.assertIn("Another HostBackup operation is active", result.stderr)
        result = self.run_shell(script + ' --scheduled\n', names)
        self.assertEqual(result.stdout + result.stderr, "")
        (self.root / "symlink.lock").symlink_to(lock_path)
        result = self.run_shell(script.replace('/operation.lock', '/symlink.lock') + ' --scheduled\n', names, expected=13)
        self.assertIn("Unsafe operation lock symlink", result.stderr)

    def test_retention_phase_runs_after_validation_and_before_completion(self):
        for prune_status in (0, 1):
            with self.subTest(prune_status=prune_status):
                result = self.run_shell(PREFLIGHT_MOCKS + r'''
preflight_backup() { printf '{"status":"ok"}\n'; }
json_get_bool() { if [ "$1" = create_export_after_backup ]; then echo true; else echo false; fi; }
write_backup_marker() { :; }
write_manifest() { printf '{"status":"%s"}\n' "$3" > "$1/manifest.json"; }
stop_backup_targets() { :; }
rsync_live_options() { :; }
rsync_metadata_options() { :; }
rsync_destination() { printf '%s\n' "$2"; }
# No actual filesystem copy or deletion is performed by this fixture.
rsync() {
  assert_mock_copy_scope "$@" || return 99
  [[ "${!#}" == "$TEST_ROOT/target/test-$PRUNE_STATUS/rootfs/" ]]
}
calculate_size() { echo 12; }
calculate_files() { echo 1; }
validate_completed_backup() { cp "$TASK_DIR/backup-test-$PRUNE_STATUS.log.json" "$TEST_ROOT/validation-state.json"; }
export_backup() { cp "$TASK_DIR/backup-test-$PRUNE_STATUS.log.json" "$TEST_ROOT/export-state.json"; }
prune_old_backups() {
  cp "$TASK_DIR/backup-test-$PRUNE_STATUS.log.json" "$TEST_ROOT/retention-state.json"
  return "$PRUNE_STATUS"
}
create_backup "test-$PRUNE_STATUS"
''', (*JOURNAL_FUNCTIONS, "create_backup"), {"PRUNE_STATUS": str(prune_status)})
                validation = json.loads((self.root / "validation-state.json").read_text())
                exporting = json.loads((self.root / "export-state.json").read_text())
                retention = json.loads((self.root / "retention-state.json").read_text())
                final = json.loads((self.root / f"state/tasks/backup-test-{prune_status}.log.json").read_text())
                self.assertEqual((validation["state"], validation["phase"]), ("running", "validating"))
                self.assertEqual((exporting["state"], exporting["phase"]), ("running", "archiving"))
                self.assertEqual((retention["state"], retention["phase"]), ("running", "retention"))
                self.assertEqual((final["state"], final["phase"]), ("finished", "complete"))
                if prune_status:
                    self.assertIn("Aufbewahrung konnte nicht vollstaendig", result.stdout)

    def test_term_runs_local_recovery_trap(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
restart_journal_update "$state_dir" intended systemd demo.service
log_file="$TASK_LOG_DIR/backup-test.log"
prepare_log_file "$log_file" truncate
trap 'backup_cleanup_on_exit "$?" "$TEST_ROOT/missing" "$log_file" false "" backup-test.log "$state_dir"' EXIT
trap 'exit 143' TERM
kill -TERM "$BASHPID"
''', JOURNAL_FUNCTIONS, expected=143)
        self.assertTrue((self.root / "active-demo.service").exists())
        self.assertFalse((self.root / "state/restart-journals/backup-test.log").exists())

    def test_late_stop_preserves_completed_backup(self):
        self.run_shell(r'''
mkdir -p "$TEST_ROOT/target/test"
printf '{"status":"complete"}\n' > "$TEST_ROOT/target/test/manifest.json"
task_state_write backup-test.log finished complete "$TASK_LOG_DIR/backup-test.log" 0 0
write_manifest() { echo forbidden-manifest-write > "$TEST_ROOT/changed"; }
stop_backup test
''', (*JOURNAL_FUNCTIONS, "stop_backup"))
        self.assertFalse((self.root / "changed").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["state"], "finished")

    def test_signal_after_manifest_finalization_preserves_success(self):
        self.run_shell(r'''
state_dir="$(restart_journal_create backup-test.log)"
mkdir -p "$TEST_ROOT/target/test"
printf '{"status":"complete"}\n' > "$TEST_ROOT/target/test/manifest.json"
log_file="$TASK_LOG_DIR/backup-test.log"
prepare_log_file "$log_file" truncate
backup_cleanup_on_exit 143 "$TEST_ROOT/target/test" "$log_file" true '' backup-test.log "$state_dir"
''', JOURNAL_FUNCTIONS)
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["state"], "finished")
        self.assertEqual(json.loads((self.root / "target/test/manifest.json").read_text())["status"], "complete")

    def test_stop_rereads_completion_after_acquiring_lock(self):
        self.run_shell(r'''
mkdir -p "$TEST_ROOT/target/test"
printf '{"status":"running"}\n' > "$TEST_ROOT/target/test/manifest.json"
task_state_write backup-test.log running copying "$TASK_LOG_DIR/backup-test.log" 0 ''
acquire_operation_lock() {
  printf '{"status":"complete"}\n' > "$TEST_ROOT/target/test/manifest.json"
  task_state_write backup-test.log finished complete "$TASK_LOG_DIR/backup-test.log" 0 0
}
write_manifest() { echo forbidden-manifest-write > "$TEST_ROOT/changed"; }
stop_backup test
''', (*JOURNAL_FUNCTIONS, "stop_backup"))
        self.assertFalse((self.root / "changed").exists())
        self.assertEqual(json.loads((self.root / "state/tasks/backup-test.log.json").read_text())["state"], "finished")

    def test_reference_hardlinks_distinguish_source_aliases(self):
        self.run_shell(r'''
mkdir -p "$TEST_ROOT/snapshot" "$TEST_ROOT/reference"
printf payload > "$TEST_ROOT/snapshot/source"
ln "$TEST_ROOT/snapshot/source" "$TEST_ROOT/snapshot/alias"
printf unrelated > "$TEST_ROOT/reference/source"
printf unrelated > "$TEST_ROOT/reference/alias"
snapshot_reference_stats "$TEST_ROOT/snapshot" "$TEST_ROOT/reference" > "$TEST_ROOT/stats.json"
''', ("snapshot_reference_stats",))
        data = json.loads((self.root / "stats.json").read_text())
        self.assertEqual(data["reference_reused_files"], 0)
        self.assertEqual(data["files_with_multiple_links"], 2)
        self.assertEqual(data["intra_snapshot_aliases"], 1)

    def test_reference_hardlinks_require_same_path_device_and_inode(self):
        self.run_shell(r'''
mkdir -p "$TEST_ROOT/snapshot" "$TEST_ROOT/reference"
printf payload > "$TEST_ROOT/reference/same"
ln "$TEST_ROOT/reference/same" "$TEST_ROOT/snapshot/same"
printf replacement > "$TEST_ROOT/snapshot/changed"
printf previous > "$TEST_ROOT/reference/changed"
snapshot_reference_stats "$TEST_ROOT/snapshot" "$TEST_ROOT/reference" > "$TEST_ROOT/stats.json"
''', ("snapshot_reference_stats",))
        data = json.loads((self.root / "stats.json").read_text())
        self.assertEqual(data["reference_reused_files"], 1)
        self.assertEqual(data["files_checked"], 2)

    @unittest.skipUnless(sys.platform == "linux", "Real metadata probe requires a Linux filesystem")
    def test_real_probe_roundtrip_for_every_profile(self):
        missing = [name for name in ("rsync", "tar", "setfacl", "getfacl", "setfattr", "getfattr", "setcap", "getcap") if not shutil.which(name)]
        if missing:
            if os.environ.get("HOSTBACKUP_REQUIRE_LINUX_INTEGRATION") == "1":
                self.fail("Linux metadata test dependencies missing: " + ", ".join(missing))
            self.skipTest("Linux metadata test dependencies missing: " + ", ".join(missing))
        for mode in ("native-strict", "network-compatible", "fake-super", "portable-archive"):
            with self.subTest(mode=mode):
                result = self.run_shell(r'''
LBP_BINDIR="$METADATA_HELPERS"
metadata_capability_probe "$TEST_ROOT/target" "$TEST_METADATA_MODE"
printf '%s\n' "$METADATA_PROBE_MESSAGE"
''', ("rsync_metadata_options", "rsync_destination", "tar_metadata_options", "metadata_capability_probe"), {"TEST_METADATA_MODE": mode, "METADATA_HELPERS": (ROOT / "bin").as_posix()})
                self.assertIn("UID/GID", result.stdout)
                self.assertIn("ACL-Werte bestaetigt", result.stdout)
                if mode != "network-compatible":
                    self.assertIn("xattr-Werte bestaetigt", result.stdout)
                if os.geteuid() == 0 and mode != "network-compatible":
                    self.assertIn("File Capabilities bestaetigt", result.stdout)


if __name__ == "__main__":
    unittest.main()
