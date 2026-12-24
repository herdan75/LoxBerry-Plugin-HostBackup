"""Exercise the CGI target picker on a synthetic kernel mount table."""
from html import unescape
import json
from pathlib import Path
import re
import shutil
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
CGI = (ROOT / "webfrontend/htmlauth/index.cgi").read_text(encoding="utf-8")
PICKER = CGI[CGI.index("sub picker_mount_types {"):CGI.index("sub validation_display_text {")]
PERL = shutil.which("perl")
SETUP = r'''
use strict; use warnings; use Encode qw(encode); use JSON::PP;
my $inventory = $ENV{MOUNTINFO};
$INC{'LoxBerry/Storage.pm'} = 1;
sub LoxBerry::Storage::get_usbstorage { return (); }
sub LoxBerry::Storage::get_netshares { return @{decode_json($ENV{SHARES})}; }
sub info_button { return ''; }
sub escapeHTML {
    my $value = shift;
    $value =~ s/&/&amp;/g;
    $value =~ s/</&lt;/g;
    $value =~ s/>/&gt;/g;
    $value =~ s/"/&quot;/g;
    return $value;
}
'''


def row(mount_id, path, kind, parent=1):
    path = path.replace("\\", r"\134").replace(" ", r"\040").replace("\n", r"\012")
    return f"{mount_id} {parent} 0:{mount_id} / {path} rw shared:2 - {kind} //SECRET/share rw,username=PRIVATE\n"


@unittest.skipUnless(PERL, "Perl CGI helpers required")
class TargetPickerTests(unittest.TestCase):
    def render(self, mounts, shares=(), current="", local_disk=False):
        # Keep every legacy local search directory behind an idle automount.
        # No external probe should run during passive network discovery.
        fixture = row(1, "/", "ext4", 0) + "".join(
            row(idx, path, "autofs") for idx, path in enumerate(
                ("/media/usb", "/opt/loxberry/system/storage/usb", "/mnt"), 2))
        code = PICKER.replace("'/proc/self/mountinfo'", r"\$inventory")
        if local_disk:
            code = code.replace("'-|', 'df', '-Pm', $probe", r"'<', \$ENV{LOCAL_DF}")
        result = subprocess.run(
            [PERL, "-e", SETUP + code + "print render_backup_target_picker($ENV{CURRENT});"],
            env={"PATH": "/no/commands", "MOUNTINFO": fixture + "".join(mounts),
                 "SHARES": json.dumps(shares), "CURRENT": current,
                 "LOCAL_DF": "header\n/dev/sdb1 2048 512 1536 25% /media/usb/SSD\n"},
            text=True, capture_output=True, timeout=10,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertNotIn("SECRET", result.stdout)
        self.assertNotIn("PRIVATE", result.stdout)
        self.assertNotIn("frei ca. 0 MB", result.stdout)
        return result.stdout

    def test_all_active_shares_including_the_seventh_are_offered_once(self):
        paths = [f"/media/smb/qnap/Backup-{n}" for n in range(10)]
        output = self.render([row(i, path, "cifs") for i, path in enumerate(paths, 20)],
                             [{"NETSHARE_SHAREPATH": paths[0], "NETSHARE_SHARENAME": "Büro <NAS>"}])
        choices = re.findall(r'data-backup-root="([^"]+)"', output)
        self.assertCountEqual(choices, [path + "/loxberry-hostbackup" for path in paths])
        self.assertIn("Büro &lt;NAS&gt;", output)
        self.assertIn("10 verf&uuml;gbar", output)

    def test_direct_automount_order_and_html_escaping(self):
        path = '/media/smb/qnap/Büro <Archive> & "Kopie"'
        for kind in ("cifs", "smb3"):
            stack = [row(30, path, "autofs"), row(12, path, kind, 30)]
            for order in (stack, stack[::-1]):
                with self.subTest(kind=kind, order=order):
                    output = self.render(order)
                    self.assertNotIn("<Archive>", output)
                    self.assertIn(kind + " &middot;", output)
                    self.assertEqual([unescape(p) for p in re.findall(r'data-backup-root="([^"]+)"', output)],
                                     [path + "/loxberry-hostbackup"])

    def test_unmounted_local_hidden_or_ambiguous_targets_never_appear(self):
        path = "/media/smb/qnap/Backup"
        dest = path + "/loxberry-hostbackup"
        auto = row(40, path, "autofs")
        cifs = row(41, path, "cifs", 40)
        for mounts in ([], [auto], [row(41, path, "ext4")], [auto, row(41, path, "cifs")],
                       [auto, cifs, row(42, path, "tmpfs", 41)],
                       [auto, cifs, row(42, dest, "ext4", 41)]):
            with self.subTest(mounts=mounts):
                self.assertEqual(self.render(mounts, [{"path": path}], current=dest), "")

    def test_only_exact_share_roots_extend_the_storage_list(self):
        mounts = [row(10, "/media/smb/qnap", "autofs"), row(11, "/media/smb/qnap/live", "cifs", 10),
                  row(12, "/media/smb/qnap/live/nested", "cifs", 11), row(13, "/other/private", "cifs"),
                  row(14, "/media/smb/qnap/new\nline", "cifs"), row(15, "/mnt/nfs_client/registered", "nfs4", 4)]
        output = self.render(mounts, [{"path": "/mnt/nfs_client/registered"}])
        self.assertCountEqual(re.findall(r'data-backup-root="([^"]+)"', output), [
            "/media/smb/qnap/live/loxberry-hostbackup", "/mnt/nfs_client/registered/loxberry-hostbackup"])

    def test_overmounted_parent_hides_only_its_old_children(self):
        base = "/media/smb"
        hidden, active = base + "/nas/old", base + "/nas/new"
        mounts = [row(10, base, "autofs"), row(11, hidden, "cifs", 10),
                  row(12, base, "ext4", 10), row(13, active, "cifs", 12)]
        for order in (mounts, mounts[::-1]):
            with self.subTest(order=order):
                output = self.render(order, [{"path": hidden}], current=hidden + "/loxberry-hostbackup")
                self.assertEqual(re.findall(r'data-backup-root="([^"]+)"', output),
                                 [active + "/loxberry-hostbackup"])

    def test_active_children_of_automount_namespaces_remain_visible(self):
        mounts = [row(10, "/media/usb/SSD", "ext4", 2), row(11, "/media/usb/dormant", "autofs", 2),
                  row(12, "/mnt/nfs_client/Backup", "nfs4", 4), row(13, "/mnt/samba/Share", "cifs", 4),
                  row(14, "/mnt/samba/idle", "autofs", 4), row(15, "/mnt/samba/local", "ext4", 4)]
        output = self.render(mounts, local_disk=True)
        self.assertCountEqual(re.findall(r'data-backup-root="([^"]+)"', output), [
            "/media/usb/SSD/loxberry-hostbackup", "/mnt/nfs_client/Backup/loxberry-hostbackup",
            "/mnt/samba/Share/loxberry-hostbackup"])
        self.assertIn("ext4 &middot; frei ca. 1536 MB", output)
