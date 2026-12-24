"""Keep documented regressions attached to concrete tests and the release gate."""
import ast
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]


class QualificationTests(unittest.TestCase):
    def test_regression_catalog_references_real_test_methods(self):
        catalog = (ROOT / "docs/DEVELOP-1.2.7-VALIDATION.md").read_text(encoding="utf-8")
        rows = re.findall(r"^\| [^|]+ \| `(test_\w+)\.(test_\w+)` \|$", catalog, re.M)
        self.assertTrue(rows)
        self.assertEqual(len(rows), len(set(rows)))
        methods = {}
        for module, name in rows:
            with self.subTest(module=module, name=name):
                if module not in methods:
                    source = (ROOT / "tests" / (module + ".py")).read_text(encoding="utf-8")
                    methods[module] = {fn.name for cls in ast.parse(source).body if isinstance(cls, ast.ClassDef)
                                       for fn in cls.body if isinstance(fn, ast.FunctionDef)}
                self.assertIn(name, methods[module])

    def test_release_requires_build_and_isolated_qualification(self):
        workflows = ROOT / ".github/workflows"
        build = (workflows / "build-plugin.yml").read_text(encoding="utf-8").split("jobs:\n", 1)[1]
        self.assertIn("uses: ./.github/workflows/qualify-hostbackup.yml", build)
        release = build.split("\n  release:\n", 1)[1]
        self.assertIn("needs: [build, qualification]", release)
        self.assertNotIn("refs/heads/develop", release)
        tests = (workflows / "qualify-hostbackup.yml").read_text(encoding="utf-8")
        for script in ("qualification/releases.sh", "qualification/docker-recovery.sh",
                       "vm/run.sh", "extended/run.sh"):
            self.assertIn("tests/" + script, tests)
        self.assertNotIn("continue-on-error", tests)
        self.assertNotIn("contents: write", tests)
        self.assertNotIn("action-gh-release", tests)


if __name__ == "__main__":
    unittest.main()
