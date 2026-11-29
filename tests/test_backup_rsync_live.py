"""Feed real native full/snapshot copy output to the shipped browser parser."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
TALLY = """
const ui = require('./webfrontend/htmlauth/assets/hostbackup.js');
const text = require('node:fs').readFileSync(0,'utf8'), task = 'backup-real.log';
const result = [];
for (const line of text.split(/[\\r\\n]/)) {
  const sample = ui.backupProgressUpdate(null, task, {task, state:'running', phase:'copying', now:7, mtime:7}, line);
  if (sample && sample.measurement) result.push(sample.measurement);
}
process.stdout.write(JSON.stringify(result));
"""


@unittest.skipUnless(os.name == "posix" and shutil.which("rsync") and shutil.which("node"),
                     "Requires Linux rsync and Node; executed on the GitHub runner")
class RsyncLiveTests(unittest.TestCase):
    def test_native_full_and_incremental_expose_real_fixed_list_counts(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            source = base / "source"
            source.mkdir()
            (source / "unchanged").write_bytes(b'z' * 132000)
            (source / "changed").write_text("first")
            # Use the same NUL list and no-recursion settings as the backup.
            selection = base / "selection"
            selection.write_bytes(b'./changed\0./unchanged\0')
            for name in ("full", "increment"):
                destination = base / name
                destination.mkdir()
                args = ["rsync", "-a", "--info=progress2,stats2", "--human-readable", "--from0",
                        "--files-from=" + str(selection), "--no-recursive", "--dirs"]
                if name == "increment":
                    (source / "changed").write_text("second copy with new data")
                    args.append("--link-dest=" + str(base / "full"))
                copy = subprocess.run([*args, "--", str(source) + "/", str(destination) + "/"],
                                      env={**os.environ, "LC_ALL": "C"}, capture_output=True, check=True)
                observed = json.loads(subprocess.check_output(["node", "-e", TALLY], input=copy.stdout, cwd=ROOT))
                self.assertTrue(observed, copy.stdout)
                self.assertTrue(all(v["metric"] == "rsync_entries" and 0 <= v["done"] <= v["total"]
                                    for v in observed), observed)
                reported = [(int(n) - int(left), int(n)) for left, n in
                            re.findall(rb"\(xfr#\d+, to-chk=(\d+)/(\d+)\)", copy.stdout)]
                self.assertEqual([(v["done"], v["total"]) for v in observed], reported)
            self.assertTrue(os.path.samefile(base / "full/unchanged", base / "increment/unchanged"))
            self.assertEqual((base / "full/changed").read_text(), "first")
            self.assertEqual((base / "increment/changed").read_text(), "second copy with new data")


if __name__ == "__main__":
    unittest.main()
