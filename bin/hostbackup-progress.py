"""Small, path-free activity records; never part of a copy stream or receipt."""
import json
import sys
import time


class BackupProgress:
    INTERVAL = 5
    METRICS = {"selecting_sources": {"source_entries"},
               "copying": {"archive_bytes", "repository_entries", "repository_bytes"}}

    def __init__(self, phase, metric):
        if metric not in self.METRICS.get(phase, ()):
            raise ValueError("Unknown backup activity metric")
        self.phase, self.metric = phase, metric
        self.previous = None
        self.next_update = 0.0
        self.disabled = False

    def update(self, done, total=None, *, force=False):
        # No duplicate "heartbeat": the timestamp means actual measured progress.
        if self.disabled or (not force and time.monotonic() < self.next_update):
            return
        limit = (1 << 53) - 1  # exact JSON integers in the browser
        if (type(done) is not int or not 0 <= done <= limit or
                total is not None and (type(total) is not int or not done <= total <= limit)):
            return
        if self.previous == (done, total):
            return
        self.previous = (done, total)
        self.next_update = time.monotonic() + self.INTERVAL
        record = dict(schema_version=1, kind="backup", phase=self.phase, metric=self.metric,
                      done=done, total=total, updated_at=int(time.time()))
        try:
            sys.stderr.write("HOSTBACKUP_PROGRESS " + json.dumps(record, separators=(",", ":")) + "\n")
            sys.stderr.flush()
        except (OSError, ValueError):
            # Optional telemetry cannot decide the copy result.
            self.disabled = True
