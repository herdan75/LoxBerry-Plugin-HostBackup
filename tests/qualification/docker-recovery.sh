#!/bin/bash
# Run on a disposable GitHub runner after building the local upgrade image.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
work="$(mktemp -d "${RUNNER_TEMP:?}/hostbackup-recovery.XXXXXXXX")"
cid=
cleanup() {
  local failed=0
  if [[ $cid =~ ^[0-9a-f]{64}$ ]]; then
    docker rm -f "$cid" >/dev/null || failed=1
  fi
  rm -rf -- "$work"
  if (( failed )); then exit 1; fi
}
trap cleanup EXIT

# Extract the real engine functions without executing the installed CLI or
# touching host configuration. The only bypass is the root check in recovery.
python3 -B - > "$work/functions.sh" <<'PY'
import sys
sys.path.insert(0, "tests")
from test_runtime_safety import function
for name in (
    "log", "prepare_log_file", "valid_task_name", "acquire_operation_lock",
    "manifest_field", "process_start_ticks", "task_process_is_current",
    "task_state_path", "task_state_write", "task_state_value",
    "restart_journal_path_is_safe", "restart_journal_update", "restart_journal_create",
    "restart_journal_finish", "restart_journal_archive", "restart_journal_retry_type",
    "docker_recovery_state", "stop_selected_docker_targets", "log_restart_targets",
    "start_docker_if_needed", "start_systemd_if_needed", "start_backup_targets_if_needed",
    "recover_restart_journals",
):
    print(function(name))
PY
cd -- "$work"
unset HOSTBACKUP_OPERATION_LOCK_HELD
export ROOT_STATE_DIR="$work" TASK_DIR="$work/tasks" TASK_LOG_DIR="$work/logs"
export RESTART_JOURNAL_DIR="$work/journals" OPERATION_LOCK_FILE="$work/operation.lock"
export task=backup-sigkill.log
mkdir "$TASK_DIR" "$TASK_LOG_DIR" "$RESTART_JOURNAL_DIR"

# The selected target is the immutable full ID, never a name or a host-wide list.
cid="$(docker run -d --pull=never --network=none --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --user=65534:65534 --init \
  --entrypoint=/usr/bin/sleep hostbackup-upgrades infinity)"
[[ $cid =~ ^[0-9a-f]{64}$ ]]
[[ $(docker inspect --format '{{.State.Running}}' "$cid") == true ]]
status=0
bash -euo pipefail -s -- "$cid" <<'WORKER' || status=$?
source ./functions.sh
acquire_operation_lock exclusive
task_state_write "$task" running stopping "$TASK_LOG_DIR/$task" "$$"
task_process_is_current "$task"
state_dir="$(restart_journal_create "$task")"
printf 'docker\t%s\n' "$1" > "$state_dir/selected-stop-targets.tsv"
stop_selected_docker_targets "$state_dir" "$state_dir/selected-stop-targets.tsv"
kill -KILL "$$"
WORKER
[[ $status == 137 ]]
[[ $(docker inspect --format '{{.State.Running}}' "$cid") == false ]]
jq -e --arg id "$cid" '(.entries | length) == 1 and
  (.entries[0] | .type == "docker" and .id == $id and .phase == "stopped")' \
  "$RESTART_JOURNAL_DIR/$task/journal.json" >/dev/null

recover() {
  bash -euo pipefail <<'SCHEDULER'
source ./functions.sh
require_root_for_write() { :; }
recover_restart_journals --scheduled
SCHEDULER
}
recover
[[ $(docker inspect --format '{{.State.Running}}' "$cid") == true ]]
[[ ! -e "$RESTART_JOURNAL_DIR/$task" ]]
jq -e '.state == "failed" and .phase == "recovered_after_interruption" and .exit_status == 20' \
  "$TASK_DIR/$task.json" >/dev/null
started="$(docker inspect --format '{{.State.StartedAt}}' "$cid")"
recover
[[ $(docker inspect --format '{{.State.StartedAt}}' "$cid") == "$started" ]]
echo 'SIGKILL after Docker stop: scheduler restarted the same container once, removed the journal and marked the interrupted backup as failed.'
