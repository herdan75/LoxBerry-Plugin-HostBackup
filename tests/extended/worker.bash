# shellcheck shell=bash disable=SC2034,SC2154
# The injected backend functions consume these variables and define function locals.
# Sourced in a disposable child after extracting the genuine worker functions.
# Never scan /, send notifications, start services or apply retention in this test.
TASK_LOG_DIR="$LAB/logs"
RESTART_JOURNAL_DIR="$LAB/state"
LBHOMEDIR="$LAB"
CONFIG_FILE="$LAB/config.json"
TARGET_MARKER_NAME=.loxberry-hostbackup-target
BACKUP_MARKER_NAME=.loxberry-hostbackup-backup
HOSTBACKUP_MIN_FILES=4
HOSTBACKUP_MIN_SIZE_BYTES=100
acquire_operation_lock() { :; }
acquire_backup_lock() { :; }
prepare_log_file() { : >> "$1"; }
task_state_write() { printf '%s %s\n' "$2" "$3" >> "$LAB/tasks-$ID"; }
restart_journal_create() { mkdir "$RESTART_JOURNAL_DIR/$1"; echo "$RESTART_JOURNAL_DIR/$1"; }
restart_journal_finish() { :; }
backup_excludes() { printf '/proc\n'; }
docker_summary_json() { echo '[]'; }
dpkg-query() { :; }
systemctl() { :; }
mount() { :; }
run_hook() { test -z "$1"; }
notify_hostbackup() { :; }
prune_old_backups() { :; }
stop_backup_targets() { :; }
start_backup_targets_if_needed() { :; }
verify_stopped_docker_targets() { :; }
watchdog_guard_start() { :; }
watchdog_guard_check() { :; }
watchdog_guard_release() { :; }
preflight_backup() { printf '{"status":"ok"}\n'; }
checked_source_info() { printf '{"status":"ok"}\n'; }
rsync_live_options() { :; }
rsync_metadata_options() { :; }
rsync() { exit 98; }
tar() { [[ "$1" = -tf ]] || exit 98; command tar "$@"; }
python3() {
  case "$1" in
    "$LBP_BINDIR/hostbackup-sources.py")
      case "$2" in
        files) echo '{}' > "$source_report"; cat "$LAB/files.nul" ;;
        verify) echo '{"status":"ok"}' > "$state_dir/source-verification.json" ;;
        *) return 98 ;;
      esac ;;
    "$LBP_BINDIR/hostbackup-tar.py")
      # Inject the test source root through create_archive's existing parameter.
      command python3 -I "$DRIVER" copy "$LAB" "$LBP_BINDIR" "$ID" ;;
    -c|-I) command python3 "$@" ;;
    *) return 98 ;;
  esac
}
