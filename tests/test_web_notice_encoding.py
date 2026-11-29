"""Exercise real CGI response serialization, not JavaScript response mocks.

Only request parsing, LoxBerry layout and external backend calls are fixtures.
The CGI's handlers, JSON response functions and UTF-8 serialization run unchanged.
All persistent writes and binary-download executables stay in a temporary folder.
"""
import hashlib
import hmac
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import unittest


ROOT = Path(__file__).resolve().parents[1]
CGI_PATH = ROOT / "webfrontend/htmlauth/index.cgi"
ACKNOWLEDGED = (
    "Hinweis zurückgesetzt. Die Fehlerursache wird dadurch nicht behoben. "
    "Protokolle, Prüfergebnisse und ausstehende Neustarts von Diensten bleiben erhalten."
)
BACKEND_TEXT = "Prüfung für Zürich: Gerät geändert; Grösse 12 MB. 東京 🧪\n"

REQUEST_FIXTURE = r'''
BEGIN {
    require HostBackupFixture;
    require CGI;
    require JSON::PP;
    my $params = JSON::PP::decode_json($ENV{NOTICE_REQUEST_PARAMS});
    no warnings 'redefine';
    *CGI::new = sub { bless {}, 'CGI' };
    *CGI::param = sub { return $params->{$_[1]}; };
    *CGI::request_method = sub { return $ENV{REQUEST_METHOD}; };
    *CGI::cgi_error = sub { return ''; };
    # The Windows CGI stub has no headers. Keep a deterministic transport
    # header, without replacing any application response or serializer.
    *CGI::header = sub {
        my %args = @_;
        my $type = $args{'-type'} || 'text/html';
        $type .= '; charset=' . $args{'-charset'} if $args{'-charset'};
        return 'Status: ' . ($args{'-status'} || '200 OK') . "\r\n"
             . 'Content-Type: ' . $type . "\r\n\r\n";
    };
    my $original = \&CORE::GLOBAL::readpipe;
    *CORE::GLOBAL::readpipe = sub {
        my ($command) = @_;
        my $action = $params->{action} || '';
        if ($ENV{NOTICE_RESTORE_ROOT} && $command =~ /'config'/) { $? = 0; return JSON::PP::encode_json({backup_root=>$ENV{NOTICE_RESTORE_ROOT}}); }
        if ($action eq 'restore-backup') {
            if ($command =~ /'restore-plan'/) { $? = 0; return "Preview for fixture destination"; }
            if ($command =~ /'preflight-restore'/) { $? = 0; return '{"status":"ok"}'; }
            if ($command =~ /'start-restore'/) { $? = 0; return "started fixture"; }
        }
        $action = 'delete' if $action eq 'delete-backup';
        $action = 'target-info' if $action eq 'target-notice';
        $action = 'list' if $action eq 'backup-list';
        if (length($action) && $command =~ /\Asudo -n '[^']+' '\Q$action\E'(?: |$)/) {
            if ($action eq 'delete-verification-report') {
                die 'Delete-report backend called by a rejected request' if $ENV{NOTICE_NO_REPORT_DELETE};
                die 'Unexpected delete-report backend arguments'
                    unless $command =~ /'delete-verification-report' 'fixture' '[a-f0-9]{64}' 2>&1\z/;
            }
            $? = int($ENV{NOTICE_BACKEND_STATUS} || 0) << 8;
            return pack('H*', $ENV{NOTICE_BACKEND_HEX});
        }
        return $original->(@_);
    };
}
do $ENV{NOTICE_CGI_PATH};
die $@ if $@;
'''


class WebNoticeEncodingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.perl = shutil.which("perl")
        if not cls.perl and os.name == "nt":
            candidate = Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Git/usr/bin/perl.exe"
            cls.perl = str(candidate) if candidate.exists() else None
        if not cls.perl:
            raise unittest.SkipTest("Perl required for real CGI encoding regression")

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="hostbackup-notice-encoding-")
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        secret = "a" * 64
        (self.directory / "csrf-secret").write_text(secret + "\n", encoding="ascii", newline="\n")
        identity = f"fixture|127.0.0.1|fixture|{int(time.time() / 3600)}"
        self.csrf = hmac.new(secret.encode(), identity.encode(), hashlib.sha256).hexdigest()

    def request(self, params, *, reply=b"{}", status=0, method="GET", ajax=True,
                csrf=None, environment=None):
        if isinstance(reply, str):
            reply = reply.encode("utf-8")
        env = {
            **os.environ,
            "PERL5LIB": "tests/browser/perl:tests/perl-stub:tests/perl",
            "NOTICE_CGI_PATH": CGI_PATH.as_posix(),
            "NOTICE_REQUEST_PARAMS": json.dumps(params, ensure_ascii=True),
            "NOTICE_BACKEND_HEX": reply.hex(),
            "NOTICE_BACKEND_STATUS": str(status),
            "LBPDATADIR": self.directory.as_posix(),
            "REQUEST_METHOD": method,
            "CONTENT_TYPE": "application/x-www-form-urlencoded",
            "CONTENT_LENGTH": "0",
            "QUERY_STRING": "",
            "REMOTE_USER": "fixture", "REMOTE_ADDR": "127.0.0.1",
            "HTTP_USER_AGENT": "fixture", "HTTP_HOST": "localhost",
            "HTTP_ORIGIN": "http://localhost",
            "HTTP_X_CSRF_TOKEN": self.csrf if csrf is None else csrf,
            "HTTP_X_HOSTBACKUP_REQUEST": "1" if ajax else "",
        }
        env.update(environment or {})
        result = subprocess.run([self.perl, "-e", REQUEST_FIXTURE], cwd=ROOT, env=env,
                                capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
        self.assertNotIn(b"Wide character", result.stderr)
        if b"\r\n\r\n" in result.stdout:
            headers, body = result.stdout.split(b"\r\n\r\n", 1)
        else:
            headers, body = b"", result.stdout
        return headers, body

    def json_request(self, *args, **kwargs):
        headers, body = self.request(*args, **kwargs)
        self.assertIn(b"application/json; charset=utf-8", headers)
        return headers, json.loads(body.decode("utf-8", errors="strict"))

    def test_acknowledgement_success_uses_real_cgi_json_serialization(self):
        token = "b" * 64
        headers, result = self.json_request(
            {"action": "acknowledge-failure", "failure_token": token}, method="POST",
            reply=json.dumps({"ok": True, "failure_token": token}))
        self.assertIn(b"200 OK", headers)
        self.assertIs(result["ok"], True)
        self.assertEqual(result["failure_token"], token)
        self.assertEqual(result["message"], ACKNOWLEDGED)

    def test_stale_acknowledgement_error_has_readable_umlauts(self):
        headers, result = self.json_request(
            {"action": "acknowledge-failure", "failure_token": "b" * 64},
            method="POST", status=19)
        self.assertIn(b"409 Conflict", headers)
        self.assertIs(result["ok"], False)
        self.assertEqual(result["error"], "Der Fehlerhinweis hat sich geändert. Bitte die aktuelle Meldung prüfen.")

    def test_report_deletion_requires_authenticated_confirmed_csrf_post_and_valid_identity(self):
        base = {"action": "delete-verification-report", "backup_id": "fixture",
                "report_token": "a"*64, "confirm_delete_report": "1"}
        for method, fields, env, expected in (
            ("GET", {}, {}, 405), ("POST", {}, {"REMOTE_USER": ""}, 403),
            ("POST", {}, {"HTTP_X_CSRF_TOKEN": "bad"}, 403),
            ("POST", {}, {"HTTP_ORIGIN": "https://other.invalid"}, 403),
            ("POST", {"confirm_delete_report": ""}, {}, 400),
            ("POST", {"report_token": "a"*64+"\n"}, {}, 400),
            ("POST", {"report_token": "A"*64}, {}, 400),
            ("POST", {"backup_id": "../fixture"}, {}, 400),
            ("POST", {"backup_id": "a"*256}, {}, 400),
            ("POST", {"backup_id": "b..c"}, {}, 400),
        ):
            with self.subTest(method=method, fields=fields, env=env):
                headers, reply = self.json_request(dict(base, **fields), method=method,
                    environment={"NOTICE_NO_REPORT_DELETE": "1", **env})
                self.assertIn(str(expected).encode(), headers)
                self.assertIs(reply["ok"], False)

    def test_report_deletion_conflict_and_malformed_receipts_never_confirm_success(self):
        request = {"action": "delete-verification-report", "backup_id": "fixture",
                   "report_token": "a"*64, "confirm_delete_report": "1"}
        success = {"ok": True, "backup_id": "fixture", "report_deleted": True}
        for status, receipt, expected in (
            (5, {}, 409), (14, {}, 409), (19, {}, 409), (1, success, 500),
            (0, {"ok": True}, 500), (0, dict(success, backup_id="other"), 500),
            (0, dict(success, report_deleted="true"), 500), (0, dict(success, ok=1), 500),
        ):
            with self.subTest(status=status, receipt=receipt):
                headers, reply = self.json_request(request, method="POST",
                    status=status, reply=json.dumps(receipt))
                self.assertIn(str(expected).encode(), headers)
                self.assertIs(reply["ok"], False)
        headers, reply = self.json_request(request, method="POST", reply=json.dumps(success))
        self.assertIn(b"200 OK", headers)
        self.assertIs(reply["deleted"], True)
        self.assertEqual(reply["backup_id"], request["backup_id"])
        self.assertEqual(reply["report_token"], request["report_token"])
        self.assertIn("Prüfbericht gelöscht", reply["message"])
        self.assertIn("Vergleichsbasis", reply["message"])

    def test_interrupted_export_can_retry_and_finished_trio_can_be_downloaded(self):
        row = {"backup_id":"fixture", "status":"complete", "validation":{"status":"ok"}, "export_status":"interrupted"}
        for previous in (True, False):
            _, body = self.request({"action":"backup-list"}, reply=json.dumps([{**row, "previous_export_present":previous}]))
            text = body.decode("utf-8", errors="strict")
            self.assertIn("Export unterbrochen", text)
            self.assertIn('value="start-export"', text)
            self.assertEqual('value="download-export"' in text, previous)

    def test_target_notice_unknown_free_space_is_not_zero(self):
        _, body = self.request({"action":"target-notice"}, reply=json.dumps({
            "configured":True, "status":"error", "available_mb":None, "fs_type":"cifs"}))
        text = body.decode("utf-8", errors="strict")
        self.assertIn("freier Speicher nicht ermittelbar", text)
        self.assertNotIn("0 MB", text)

    def test_repository_unavailable_notice_has_readable_umlauts(self):
        headers, result = self.json_request({"action": "repository-status"}, status=1)
        self.assertIn(b"503 Service Unavailable", headers)
        self.assertEqual(result["error"], "Repository-Status momentan nicht verfügbar. Bestehende Sicherungen und Einstellungen bleiben unverändert.")

    def test_backend_utf8_restore_plan_is_serialized_once(self):
        _, result = self.json_request({"action": "restore-plan", "backup_id": "fixture"}, reply=BACKEND_TEXT)
        self.assertEqual(result["text"], BACKEND_TEXT)
        self.assertIs(result["ok"], True)

    def test_only_reviewed_restore_fields_can_start(self):
        base = {"action": "restore-plan", "backup_id": "fixture", "destination": "/mnt/A",
                "volume_map": "[\n]"}
        _, result = self.json_request(base, reply="Fixture plan")
        binding = result["preview_binding"]
        self.assertRegex(binding, r"^[a-f0-9]{64}$")
        submit = {"action": "restore-backup", "backup_id": "fixture", "restore_challenge": "fixture",
                  "confirm_restore": "1", "restore_destination": "/mnt/A", "restore_volume_map": "[\r\n]",
                  "preview_binding": binding}
        for edit in ({"restore_destination": "/mnt/B"}, {"restore_destination": ""}, {"restore_volume_map": "[{}]"},
                     {"backup_id": "other", "restore_challenge": "other"}, {"preview_binding": ""}):
            with self.subTest(edit=edit):
                headers, result = self.json_request({**submit, **edit}, method="POST")
                self.assertIn(b"400", headers)
                self.assertIn("Vorschau", result["error"])
                self.assertNotIn("redirect", result)
        headers, result = self.json_request(submit, method="POST")
        self.assertIn(b"200", headers)
        self.assertIn("active_task=restore-fixture.log", result["redirect"])
        headers, result = self.json_request(submit, method="POST", environment={"NOTICE_RESTORE_ROOT":"/other-disk"})
        self.assertIn(b"400", headers)
        self.assertIn("Vorschau", result["error"])

    def test_failed_preview_returns_no_binding_and_html_preview_never_starts_restore(self):
        _, failure = self.json_request({"action":"restore-plan", "backup_id":"fixture",
                                        "destination":"/mnt/B"}, reply="offline", status=1)
        self.assertNotIn("preview_binding", failure)
        headers, body = self.request({"action":"restore-backup","backup_id":"fixture",
                                      "restore_preview_only":"1","restore_destination":"/mnt/B",
                                      "confirm_restore":"1","restore_challenge":"fixture"},
                                     method="POST", ajax=False)
        self.assertNotIn(b"Location:", headers)
        self.assertIn(b'Preview for fixture destination', body)
        self.assertIn(b'name="restore_destination" value="/mnt/B"', body)
        self.assertRegex(body, rb'name="preview_binding" value="[a-f0-9]{64}"')

    def test_background_start_returns_readable_notice_not_internal_key(self):
        for action, task, label in (
            ("verify-backup", "verify-fixture.log", "Integritätsprüfung gestartet."),
            ("restore-files", "restore-fixture.log", "Wiederherstellung der ausgewählten Dateien gestartet."),
        ):
            with self.subTest(action=action):
                _, result = self.json_request({"action": action, "backup_id": "fixture"},
                                               method="POST", reply=task + "\n")
                self.assertTrue(result["message"].startswith(label), result)
                self.assertIn("active_task=" + task, result["redirect"])
                self.assertNotEqual(result["message"], "task_started")

    def test_delete_returns_readable_notice_with_correct_umlaut(self):
        _, result = self.json_request({"action": "delete-backup", "backup_id": "fixture"},
                                       method="POST", reply="deleted\n")
        self.assertEqual(result["message"], "Backup gelöscht.")

    def test_backend_utf8_rejection_is_serialized_once(self):
        headers, result = self.json_request({"action": "restore-plan", "backup_id": "fixture"},
                                           reply=BACKEND_TEXT, status=1)
        self.assertIn(b"400 Bad Request", headers)
        self.assertEqual(result["error"], BACKEND_TEXT)

    def test_task_status_error_does_not_bypass_response_encoding(self):
        headers, result = self.json_request({"action": "task-status", "task": "verify-fixture.log"},
                                           reply=BACKEND_TEXT, status=1)
        self.assertIn(b"500 Internal Server Error", headers)
        self.assertEqual(result["error"], BACKEND_TEXT)
        self.assertEqual(result["task"], "verify-fixture.log")

    def test_already_decoded_nested_unicode_and_json_types_are_preserved(self):
        expected = {"message": BACKEND_TEXT, "nested": [{"Prüfung": "Grösse 東京 🧪"}],
                    "count": 12, "ratio": 1.25, "enabled": True, "disabled": False,
                    "missing": None, "empty": "", "string_number": "12"}
        _, actual = self.json_request({"action": "task-overview"},
                                      reply=json.dumps(expected, ensure_ascii=False))
        self.assertEqual(actual, expected)
        for key in expected:
            self.assertIs(type(actual[key]), type(expected[key]), key)

    def test_successful_raw_backend_json_is_not_reencoded(self):
        payload = json.dumps({"task": "verify-fixture.log", "message": BACKEND_TEXT},
                             ensure_ascii=False, indent=2).encode("utf-8")
        _, actual = self.request({"action": "task-status", "task": "verify-fixture.log"}, reply=payload)
        self.assertEqual(actual, payload)

    def test_non_ajax_notice_retains_correct_html_text(self):
        _, body = self.request({"msg": "failure_acknowledged"}, ajax=False)
        rendered = html.unescape(body.decode("utf-8", errors="strict"))
        self.assertIn(ACKNOWLEDGED, rendered)
        self.assertNotIn("zurÃ¼ck", rendered)
        self.assertIn("Kurzanleitung", rendered)

    def test_dynamic_target_notice_preserves_unicode_and_escapes_markup(self):
        message = 'Grösse für Zürich geprüft. 東京 🧪 <img src=x onerror="alert(1)">'
        filesystem = 'Dateisystem mit Umlaut ä <script>unsafe()</script>'
        for configured in (True, False):
            with self.subTest(configured=configured):
                headers, body = self.request({"action": "target-notice"}, reply=json.dumps({
                    "status": "info", "configured": configured, "message": message,
                    "fs_type": filesystem, "available_mb": 123,
                }, ensure_ascii=False))
                self.assertIn(b"text/html; charset=utf-8", headers)
                rendered = body.decode("utf-8", errors="strict")
                self.assertIn(message, html.unescape(rendered))
                self.assertIn("&lt;img", rendered)
                self.assertNotIn("<img", rendered)
                self.assertNotIn("<script", rendered)
                if configured:
                    self.assertIn(filesystem, html.unescape(rendered))
                    self.assertIn("frei ca. 123 MB", rendered)

    def test_dynamic_target_notice_fallbacks_do_not_double_encode_source_literals(self):
        cases = (
            ({"configured": False}, "Noch kein Backup-Verzeichnis festgelegt."),
            ({"configured": True, "status": "info"}, "Dateisystem- und Mount-Prüfung lieferte keine Detailmeldung."),
            ({"configured": True, "status": "warning", "message": [], "fs_type": {}},
             "Dateisystem- und Mount-Prüfung lieferte keine Detailmeldung."),
        )
        for payload, expected in cases:
            with self.subTest(payload=payload):
                _, body = self.request({"action": "target-notice"}, reply=json.dumps(payload))
                rendered = body.decode("utf-8", errors="strict")
                self.assertIn(expected, html.unescape(rendered))
                for broken in ("Ã¼", "Ã¶", "Ã¤", "\ufffd"):
                    self.assertNotIn(broken, rendered)

    def test_all_fixed_notices_render_correctly_without_javascript(self):
        source = CGI_PATH.read_text(encoding="utf-8")
        notices = re.findall(r"\$notice eq '([^']+)'\) \{\s*\$message = '([^']+)';", source)
        self.assertGreaterEqual(len(notices), 16)
        for name, expected in notices:
            with self.subTest(notice=name):
                _, body = self.request({"msg": name}, ajax=False)
                rendered = html.unescape(body.decode("utf-8", errors="strict"))
                self.assertIn(expected, rendered)
                for broken in ("Ã¼", "Ã¶", "Ã¤", "â€", "\ufffd"):
                    self.assertNotIn(broken, rendered)

    def test_interface_sources_use_swiss_spelling_without_stored_mojibake(self):
        for path in (CGI_PATH, ROOT / "webfrontend/htmlauth/assets/hostbackup.js"):
            with self.subTest(source=path.name):
                source = path.read_text(encoding="utf-8", errors="strict")
                for broken in ("ß", "Ã¼", "Ã¶", "Ã¤", "â€", "\ufffd"):
                    self.assertNotIn(broken, source)

    def test_non_ajax_backend_error_keeps_original_utf8_bytes(self):
        headers, body = self.request({"action": "restore-plan", "backup_id": "fixture"},
                                     ajax=False, reply=BACKEND_TEXT, status=1)
        self.assertIn(b"text/plain; charset=utf-8", headers)
        self.assertEqual(body, (BACKEND_TEXT + "\n").encode("utf-8"))

    def test_binary_download_stays_byte_exact(self):
        if os.name == "nt" and not (Path(self.perl).parent / "bash.exe").exists():
            self.skipTest("MSYS shell required for fixture download executables")
        sudo = self.directory / "sudo"
        sudo.write_text('#!/bin/bash\n[ "$1" = -n ] && shift\nexec "$@"\n', encoding="ascii", newline="\n")
        sudo.chmod(0o755)
        backend = self.directory / "backend"
        backend.write_text("#!/bin/bash\nprintf 'Content-Type: application/octet-stream\\r\\nContent-Length: 7\\r\\n\\r\\na\\000\\377\\303\\274\\r\\n'\n",
                           encoding="ascii", newline="\n")
        backend.chmod(0o755)
        headers, body = self.request({"action": "download-export", "backup_id": "fixture"}, environment={
            "HOSTBACKUP_SUDO_DISPATCHER": backend.as_posix(),
            "PATH": str(self.directory) + os.pathsep + os.environ.get("PATH", ""),
        })
        self.assertIn(b"Content-Length: 7", headers)
        self.assertEqual(body, b"a\x00\xff\xc3\xbc\r\n")


if __name__ == "__main__":
    unittest.main()
