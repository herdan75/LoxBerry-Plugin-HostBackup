#!/usr/bin/env python3
"""Dashboard, saved-settings preview and explicit notice acknowledgement."""
import argparse
import calendar
from datetime import datetime, timedelta
import importlib.util
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile

spec = importlib.util.spec_from_file_location("hostbackup_recovery", Path(__file__).with_name("hostbackup-recovery.py"))
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)
FAILURE_NOTICE_FILE = "last-failure-acknowledgement.json"


class FailureNoticeChanged(ValueError):
    pass


def read_json(path, fallback=None):
    try:
        return json.loads(recovery.read_control(Path(path)))
    except (OSError, ValueError, RecursionError):
        return fallback


def next_run(config, now=None):
    if not config.get("schedule_enabled"):
        return None
    now = now or datetime.now()
    value = config.get("schedule_time", "02:00")
    if not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", value):
        return None
    hour, minute = map(int, value.split(":"))
    mode = config.get("schedule_mode", "daily")
    for days in range(400):
        candidate = (now + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)
        if candidate <= now:
            continue
        if mode == "weekly" and str((candidate.weekday() + 1) % 7) not in config.get("schedule_weekdays", []):
            continue
        if mode == "monthly":
            months = config.get("schedule_months", [])
            if "*" not in months and str(candidate.month) not in months:
                continue
            last = calendar.monthrange(candidate.year, candidate.month)[1]
            selected = {min(int(x), last) for x in config.get("schedule_monthdays", []) if str(x).isdigit() and 1 <= int(x) <= 31}
            if candidate.day not in selected:
                continue
        if mode not in ("daily", "weekly", "monthly"):
            return None
        # Use the host's timezone rules for the candidate date, not today's fixed UTC offset.
        timestamp = candidate.timestamp()
        if datetime.fromtimestamp(timestamp) != candidate:
            continue
        return {"epoch": int(timestamp), "local": datetime.fromtimestamp(timestamp).astimezone().isoformat(),
                "note": "Geplanter Termin; Sommerzeit und Systemstillstand koennen die Ausfuehrung beeinflussen."}
    return None


def container_issues(value):
    """Expose only bounded display data; names never become Docker targets."""
    if not isinstance(value, list):
        return []
    result = []
    for item in value:
        if not isinstance(item, dict) or not all(isinstance(item.get(key), str) for key in ("id", "name", "state", "stage")):
            continue
        if (not re.fullmatch(r"[a-f0-9]{12,64}", item["id"])
                or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,254}", item["name"])
                or item["state"] not in ("running", "missing", "unavailable")
                or item["stage"] not in ("before_copy", "after_copy")):
            continue
        result.append({key: item[key] for key in ("id", "name", "state", "stage")})
        if len(result) >= 100:
            break
    return result


def tasks(state):
    result = []
    for file in (state / "tasks").glob("*.log.json"):
        if not re.fullmatch(r"(?:backup|restore|export|import|verify)-[A-Za-z0-9._-]+\.log\.json", file.name):
            continue
        data = read_json(file)
        if not isinstance(data, dict):
            continue
        name = file.name[:-5]
        item = {key: data.get(key) for key in ("state", "phase", "updated_at", "exit_status", "pid", "process_start_ticks")}
        if isinstance(data.get("process_missing_origin"), dict):
            item["process_missing_origin"] = data["process_missing_origin"]
        item["task"] = name
        issues = container_issues(data.get("container_issues")) if data.get("task") == name else []
        if issues:
            item["container_issues"] = issues
        item["mtime"] = data.get("updated_at", 0)
        if item["state"] in ("running", "starting", "queued"):
            try:
                pid = int(data.get("pid", 0))
                text = Path(f"/proc/{pid}/stat").read_text()
                ticks = text[text.rfind(")") + 2:].split()[19]
                live = pid > 1 and ticks == str(data.get("process_start_ticks"))
            except (OSError, ValueError, IndexError):
                live = False
            if item["state"] == "queued" and not data.get("pid"):
                updated = data.get("updated_at", 0)
                live = isinstance(updated, (int, float)) and datetime.now().timestamp() - updated < 300
            if not live:
                item["state"] = "interrupted"
                item["phase"] = "process_missing"
                item["process_missing_origin"] = {key: data.get(key) for key in ("updated_at", "pid", "process_start_ticks")}
        result.append(item)
    return sorted(result, key=lambda x: (x["mtime"] or 0, x["task"]), reverse=True)[:200]


def latest_failure(history):
    return next((item for item in history if item["state"] in ("failed", "interrupted", "stopped")), None)


def failure_notice_token(failure):
    if failure is None:
        return None
    identity = {key: failure.get(key) for key in ("task", "state", "phase", "updated_at", "exit_status", "pid", "process_start_ticks")}
    identity["container_issues"] = failure.get("container_issues", [])
    if identity["phase"] == "process_missing" and identity["state"] in ("interrupted", "failed"):
        # task-status persists the same observation as failed/process_missing.
        # Its bookkeeping timestamp must not turn an acknowledged notice new.
        identity["state"] = "failed"
        identity["exit_status"] = 21
        origin = failure.get("process_missing_origin", failure)
        for key in ("updated_at", "pid", "process_start_ticks"):
            identity[key] = origin.get(key)
    return hashlib.sha256(json.dumps(identity, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def acknowledge_failure(state, token):
    """Only remember the displayed notice; never edit its evidence or recovery."""
    if not isinstance(token, str) or not re.fullmatch(r"[a-f0-9]{64}", token):
        raise ValueError("Ungueltige Fehlerbestaetigung.")
    state = Path(state).absolute()
    if not state.is_dir() or any(path.is_symlink() for path in (state, *state.parents)):
        raise ValueError("Unsicheres Statusverzeichnis.")
    destination = state / FAILURE_NOTICE_FILE
    if destination.exists() or destination.is_symlink():
        info = destination.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError("Unsichere Fehlerbestaetigung.")
    if failure_notice_token(latest_failure(tasks(state))) != token:
        raise FailureNoticeChanged("Der Fehlerhinweis hat sich geaendert. Bitte die aktuelle Meldung pruefen.")
    fd, temporary = tempfile.mkstemp(prefix=".failure-notice-", dir=state)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump({"schema": 1, "failure_token": token}, handle, sort_keys=True)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, 0o600)
        os.replace(temporary, destination)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    # A newer failure can arrive during the atomic write. This marker still
    # matches only the requested fingerprint, never the newly arrived failure.
    return {"ok": True, "failure_token": token}


def saved_retention(config):
    """Use the maintenance policy and its defaults only when rendering the dashboard."""
    spec = importlib.util.spec_from_file_location("hostbackup_maintenance", Path(__file__).with_name("hostbackup-maintenance.py"))
    maintenance = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(maintenance)
        return maintenance.policy(config)
    except (ImportError, OSError, ValueError):
        return None


def backup_time(value):
    """Return a timezone-aware date for ISO timestamps and Perl scalar localtime()."""
    if not isinstance(value, str) or len(value) > 64:
        return None
    try:
        if re.match(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}", value):
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        else:
            parsed = datetime.strptime(value, "%a %b %d %H:%M:%S %Y")
        return parsed if parsed.tzinfo else parsed.astimezone()
    except (ValueError, OSError, OverflowError):
        return None


def backup_records(root):
    """Read only the two existing control files per folder. No payload or integrity scan."""
    for folder in root.iterdir():
        if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", folder.name) or ".." in folder.name
                or folder.is_symlink() or not folder.is_dir()):
            continue
        manifest = read_json(folder / "manifest.json")
        validation = read_json(folder / "backup-validation.json")
        if any(not isinstance(doc, dict) or doc.get("backup_id", folder.name) != folder.name
               for doc in (manifest, validation)):
            continue
        status, result = manifest.get("status"), validation.get("status")
        if (status, result) not in (("complete", "ok"), ("complete_with_warnings", "warning"), ("failed", "error")):
            continue
        finished = backup_time(manifest.get("finished_at"))
        checked = backup_time(validation.get("checked_at"))
        backup = manifest.get("backup")
        mode = backup.get("mode") if isinstance(backup, dict) else None
        size = manifest.get("size_bytes")
        yield {"backup_id": folder.name, "status": status, "validation": result,
               "finished_at": finished.isoformat() if finished else None,
               "checked_at": checked.isoformat() if checked else None,
               "size_bytes": size if type(size) is int and size >= 0 else None,
               "mode": mode if mode in ("full", "snapshot") else None,
               "finish_order": finished, "check_order": checked or finished}


def target_summary(config, root):
    target = {"configured": bool(config.get("backup_root")), "path": config.get("backup_root", ""),
              "available_mb": None, "readable": False, "total_bytes": None, "used_bytes": None, "free_bytes": None}
    summary = {"target": target, "backup_count": None, "recent_backups": [], "last_success": None, "last_validation": None}
    if root is None:
        return summary
    try:
        root = recovery.checked_directory(str(root.absolute()))
        records = list(backup_records(root))
    except (OSError, ValueError):
        return summary
    target["readable"] = True
    try:
        usage = shutil.disk_usage(root)
        target.update(total_bytes=usage.total, used_bytes=usage.used, free_bytes=usage.free, available_mb=usage.free // 1048576)
    except OSError:
        pass  # A target can be readable without supplying capacity figures.

    if records:
        # Portable repository validations may have no timestamp. Keep that visible
        # even when the backup date supplies their approximate chronological order.
        last = max(records, key=lambda b: (b["check_order"] is not None, b["check_order"], b["backup_id"]))
        summary["last_validation"] = {"status": last["validation"], "checked_at": last["checked_at"],
                                      "finished_at": last["finished_at"], "backup_id": last["backup_id"]}
    good = [b for b in records if b["validation"] != "error"]
    good.sort(key=lambda b: (b["finish_order"] is not None, b["finish_order"], b["backup_id"]), reverse=True)
    summary["backup_count"] = len(good)
    if good:
        summary["last_success"] = {key: good[0][key] for key in ("backup_id", "status", "finished_at", "validation")}
        summary["recent_backups"] = [{key: b[key] for key in ("backup_id", "finished_at", "size_bytes", "mode", "validation")}
                                     for b in good[:3]]
    return summary


def overview(config, root, state):
    history = tasks(state)
    inventory = target_summary(config, root)
    active = next((t["task"] for t in history if t["state"] in ("running", "starting", "queued")), None)
    failed = latest_failure(history)
    failure_token = failure_notice_token(failed)
    acknowledgement = read_json(state / FAILURE_NOTICE_FILE, {})
    acknowledged = (bool(failure_token) and isinstance(acknowledgement, dict)
                    and acknowledgement.get("schema") == 1
                    and acknowledgement.get("failure_token") == failure_token)
    pending = [d.name for d in (state / "restart-journals").iterdir()
               if d.is_dir() and not d.is_symlink() and (d / "journal.json").is_file()] if (state / "restart-journals").is_dir() else []
    return {"tasks": history, "active_task": active, **inventory,
            "last_failure": failed, "next_run": next_run(config), "retention": saved_retention(config),
            "last_failure_token": failure_token, "last_failure_acknowledged": acknowledged,
            "pending_service_recovery": len(pending), "saved_config": True}


def preview(config, root, excludes, reference, preflight):
    mounts = subprocess.run(["findmnt", "-J", "-l", "-o", "TARGET,SOURCE,FSTYPE"], capture_output=True, text=True, check=True)
    rows = json.loads(mounts.stdout).get("filesystems", [])
    volumes = []
    for item in rows:
        target = item.get("target", "")
        if not target.startswith("/"):
            continue
        rule = next((r for r in excludes if recovery.glob_matches(target.lstrip("/"), r, True)), None)
        volumes.append({"path": target, "source": item.get("source"), "fstype": item.get("fstype"),
                        "included": rule is None, "reason": f"Ausschluss: {rule}" if rule else "Eingeschlossen; Unterverzeichnisse koennen eigene Ausschluesse haben."})
    selection = preflight.get("source_selection", {})
    if isinstance(selection, dict) and isinstance(selection.get("volumes"), list):
        volumes = selection["volumes"]
    return {"saved_config": True, "backup_root": str(root), "backup_mode": config.get("backup_mode", "full"),
            "metadata_mode": config.get("metadata_mode", "native-strict"), "reference_id": reference or None,
            "full_baseline_required": preflight.get("full_baseline_required", config.get("backup_mode") != "snapshot" or not reference),
            "excludes": excludes, "source_volumes": volumes, "preflight": preflight,
            "source_selection": selection,
            "available_mb": preflight.get("available_mb"), "baseline_estimate_mb": preflight.get("baseline_estimate_mb") or None,
            "note": "Vorschau der gespeicherten Einstellungen. Keine Dateien werden kopiert oder Dienste gestoppt."}


def check_settings(mode, metadata, enabled, schedule_mode, clock, weekdays, monthdays, months):
    if mode not in ("full", "snapshot") or metadata not in ("native-strict", "network-compatible", "fake-super", "portable-archive"):
        raise ValueError("Ungueltiger Backup-Modus oder Metadaten-Profil.")
    # Portable snapshots are a supported combination; runtime readiness and
    # external recovery-key confirmation are enforced by the root preflight.
    if enabled != "true":
        return
    if schedule_mode not in ("daily", "weekly", "monthly") or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", clock):
        raise ValueError("Gueltigen Zeitplan und Uhrzeit angeben.")
    def selected(value, low, high):
        return bool(value) and all(x.isdigit() and low <= int(x) <= high for x in value.split(","))
    if schedule_mode == "weekly" and not selected(weekdays, 0, 6):
        raise ValueError("Mindestens einen gueltigen Wochentag auswaehlen.")
    if schedule_mode == "monthly" and (not selected(monthdays, 1, 31) or months != "*" and not selected(months, 1, 12)):
        raise ValueError("Mindestens einen Monatstag und einen Monat (oder alle Monate) auswaehlen.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("overview", "preview", "check-settings", "acknowledge-failure"))
    parser.add_argument("--config")
    parser.add_argument("--root")
    parser.add_argument("--state")
    parser.add_argument("--reference", default="")
    parser.add_argument("--failure-token")
    parser.add_argument("settings", nargs="*")
    args = parser.parse_args()
    if args.action == "check-settings":
        check_settings(*args.settings)
        return
    if args.action == "acknowledge-failure":
        print(json.dumps(acknowledge_failure(Path(args.state), args.failure_token)))
        return
    config = read_json(args.config)
    if not isinstance(config, dict):
        raise ValueError("Gespeicherte Einstellungen sind nicht lesbar.")
    if args.action == "overview":
        result = overview(config, Path(args.root) if args.root else None, Path(args.state))
    else:
        data = json.load(sys.stdin)
        result = preview(config, Path(args.root), data["excludes"], args.reference, data["preflight"])
    print(json.dumps(result, ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except FailureNoticeChanged as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(19)
    except (OSError, ValueError, TypeError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(18)
