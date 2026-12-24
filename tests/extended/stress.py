"""Exercise published workers on real local autofs, CIFS and loopback ext4 fixtures."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess as sp
import sys
import tempfile
import time
import zipfile

HERE = Path(__file__).resolve().parent
DIGESTS = ("8f386d3b0388621630e0815046de2625bf7ac6136aef7cc98523c3a656511e20",
           "f1dbaedd17c861628660f7f0db061423979975089dbe8f17f979e623da684276")
MARKER = ".loxberry-hostbackup-target"
TOKEN = "autofs-issue-3-marker"
COMMON = """backup_root json_get_string json_get_bool require_root_for_write require_root_permission_ack
canonicalize_path path_has_symlink_component require_allowed_backup_root current_mount_value verify_backup_target
metadata_mode portable_snapshot strict_child_path valid_backup_id require_backup_id write_backup_marker
write_control_marker calculate_size calculate_files validate_completed_backup write_manifest manifest_field
manifest_started_at host_os_pretty host_arch loxberry_version log tar_metadata_options backup_cleanup_on_exit create_backup"""
BETA = "backup_target_device_id persist_target_registration"


def run(*args, **kwargs):
    return sp.check_output(args, text=True, timeout=60, **kwargs).strip()


def load(bindir, name):
    spec = importlib.util.spec_from_file_location(name, bindir / ("hostbackup-" + name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def copy(lab, bindir, ident):
    state = lab / "state" / f"backup-{ident}.log"
    archive = lab / "target" / ident / "rootfs.tar"
    options = ()
    if ident == "disconnect":
        # Briefly pause the real tar process after its first writes, so the
        # controller can stop only our isolated Samba process deterministically.
        options = ("--checkpoint=16", "--checkpoint-action=exec=if test $TAR_CHECKPOINT = 16; then "
                   f"touch {lab}/writing; while test ! -e {lab}/resume; do sleep .05; done; fi")
    result = load(bindir, "tar").create_archive(archive, lab / "files.nul", {}, state,
                                                 source_root=lab / "source", extra_options=options)
    (state / "tar-result.json").write_text(json.dumps(result))
    return result["effective_exit_status"]


def shell(bindir, beta, legacy_layer=False):
    source = (bindir / "hostbackup.sh").read_text()
    definitions = []
    for name in (COMMON + (" " + BETA if beta else "")).split():
        body = re.search(rf"^{name}\(\) \{{\n.*?^\}}\n(?=\n)", source, re.M | re.S)
        assert body, name
        definitions.append(body[0])
    if legacy_layer:
        # Some util-linux versions report CIFS first. Replay the reporter's
        # autofs-first ordering only, with live values from the real mount.
        definitions.append('current_mount_value() { findmnt -rn -t autofs -o "TARGET,$2" | '
                           """awk -v p="$1" '$1 == p {print $2}'; }""")
    return "\n".join(["set -euo pipefail", *definitions, (HERE / "worker.bash").read_text()])


def worker(lab, bindir, ident, *, beta=True, legacy_layer=False, verify=False):
    code = shell(bindir, beta, legacy_layer)
    action = 'verify_backup_target "$LAB/target" true' if verify else 'create_backup "$ID"'
    return sp.Popen(["bash", "-c", code + "\n" + action], cwd=lab, start_new_session=True,
                    env=dict(os.environ, LAB=str(lab), LBP_BINDIR=str(bindir), ID=ident,
                             DRIVER=str(HERE / "stress.py")),
                    stdout=sp.PIPE, stderr=sp.STDOUT, text=True)


def finish(process, success=True):
    try:
        text, _ = process.communicate(timeout=90)
    except sp.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        raise
    assert (process.returncode == 0) == success, (process.returncode, text)
    return text


def data(lab, label, large=False):
    root = lab / "source"
    for directory in ("etc", "opt/loxberry", "var/lib", "mnt/docker"):
        (root / directory).mkdir(parents=True, exist_ok=True)
    (root / "etc/version").write_text(label)
    (root / "opt/loxberry/Daten Büro").write_bytes(os.urandom(8192))
    (root / "var/lib/payload").write_bytes(b"Z" * (16 * 1024 * 1024 if large else 4096))
    files = sorted(root.rglob("*"))
    (lab / "files.nul").write_bytes(b"".join(b"./" + os.fsencode(p.relative_to(root)) + b"\0" for p in files))
    return fingerprint(root)


def fingerprint(root):
    return {str(p.relative_to(root)): (p.stat().st_mode, hashlib.sha256(p.read_bytes()).hexdigest())
            for p in root.rglob("*") if p.is_file()}


def restore(lab, bindir, ident, expected):
    backup = lab / "target" / ident
    assert json.loads((backup / "manifest.json").read_bytes())["status"] == "complete"
    assert json.loads((backup / "backup-validation.json").read_bytes())["status"] == "ok"
    with tempfile.TemporaryDirectory(dir=lab) as out:
        plan = dict(backup=str(backup), destination=out, volumes=[], excluded_mounts=[], exclude_rules=[], base_rules=[])
        load(bindir, "recovery").run_restore(plan, "portable-archive", "portable-tar", False)
        assert fingerprint(Path(out)) == expected, ident


def wait_for_write(lab, process):
    for _ in range(500):
        if (lab / "writing").exists():
            return
        if process.poll() is not None:
            raise RuntimeError(process.communicate()[0])
        time.sleep(.05)
    raise TimeoutError("No TAR write checkpoint")


if __name__ == "__main__" and len(sys.argv) == 5 and sys.argv[1] == "copy":
    sys.exit(copy(Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]))


class Fixture:
    def __init__(self, lab):
        self.lab = lab
        self.disk = lab / "disk"
        self.target = lab / "target"
        self.cifs = lab / "cifs"
        self.config = lab / "config.json"
        self.auto = False
        self.server = None
        self.old, self.new = (lab / v / "bin" for v in ("old", "new"))

    def setup(self):
        for path in [self.disk, self.target, self.cifs, *(self.lab / x for x in
                     ("pid", "lock", "db", "cache", "private", "logs", "state", "pad"))]:
            path.mkdir()
        image = self.lab / "volume.img"
        run("truncate", "-s", "192M", image)
        run("mkfs.ext4", "-q", "-m", "0", image)
        run("mount", "-o", "loop,nosuid,nodev,noexec", image, self.disk)
        self.lab.chmod(0o711)
        self.disk.chmod(0o755)
        for name in ("probe", "foreign"):
            share = self.disk / name
            share.mkdir()
            share.chmod(0o777)
            (share / MARKER).write_text(TOKEN)
            (share / MARKER).chmod(0o666)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.smb = self.lab / "smb.conf"
        self.smb.write_text(f"""[global]
workgroup = WORKGROUP
server role = standalone server
security = user
map to guest = Bad User
guest account = nobody
interfaces = 127.0.0.1
bind interfaces only = yes
smb ports = {self.port}
disable netbios = yes
server min protocol = SMB2
unix extensions = no
load printers = no
printcap name = /dev/null
logging = file
log level = 1
max log size = 128
log file = {self.lab}/logs/log.%m
pid directory = {self.lab}/pid
lock directory = {self.lab}/lock
state directory = {self.lab}/db
cache directory = {self.lab}/cache
private dir = {self.lab}/private
passdb backend = tdbsam:{self.lab}/private/passdb.tdb
""" + "".join(f"""[{name}]
path = {self.disk}/{name}
guest ok = yes
read only = no
create mask = 0666
directory mask = 0777
wide links = no
""" for name in ("probe", "foreign")))
        run("testparm", "-s", self.smb)
        self.start()

    def start(self):
        # Keep stdin open across CI steps that supply EOF. Isolate the process
        # group and capture startup errors before Samba opens its own logs.
        with (self.lab / "server.log").open("ab") as log:
            self.server = sp.Popen(["smbd", "--foreground", "--no-process-group", "--configfile=" + str(self.smb)],
                                   stdin=sp.PIPE, stdout=log, stderr=sp.STDOUT, start_new_session=True)
        for _ in range(100):
            if self.server.poll() is not None:
                raise RuntimeError(f"Loopback Samba exited during startup (status {self.server.returncode})")
            try:
                with socket.create_connection(("127.0.0.1", self.port), .2):
                    return
            except OSError:
                time.sleep(.1)
        raise RuntimeError("Loopback Samba did not start")

    def stop(self):
        if self.server:
            if self.server.poll() is None:
                os.killpg(self.server.pid, signal.SIGTERM)
                self.server.wait(timeout=20)
            self.server.stdin.close()
            self.server = None

    def diagnostics(self):
        for path in [self.lab / "server.log", *(self.lab / "logs").glob("log.*")]:
            if path.is_file() and path.stat().st_size:
                print(f"Samba diagnostic {path.name}", file=sys.stderr)
                print(path.read_bytes()[-16000:].decode(errors="replace"), file=sys.stderr)

    def attach(self, share="probe", direct=False, ro=False):
        mount = self.target if direct else self.cifs
        run("mount", "-t", "cifs", "//127.0.0.1/" + share, mount, "-o",
            f"guest,username=lb-stress-guest,vers=3.0,port={self.port},nounix,noacl,noperm,"
            "file_mode=0666,dir_mode=0777,cache=none,soft,echo_interval=2," + ("ro" if ro else "rw"))
        if not direct:
            run("systemd-mount", "--automount=yes", "--collect", "--type=none", "--options=bind",
                self.cifs, self.target)
            self.auto = True
        assert (self.target / MARKER).read_text() == TOKEN
        if not direct:
            return run("findmnt", "-rn", "-t", "autofs", "-o", "TARGET,MAJ:MIN").split(
                str(self.target) + " ")[1].splitlines()[0]

    def detach(self):
        if self.auto:
            run("systemd-mount", "--umount", self.target)
            self.auto = False
        for path in (self.target, self.cifs):
            if path.is_mount():
                run("umount", path)

    def check(self, expected=True):
        return finish(worker(self.lab, self.new, "check", verify=True), expected)

    def cycle(self, n):
        before, after = f"old-{n}", f"new-{n}"
        olddev = self.attach()
        cfg = dict(backup_root=str(self.target), target_marker=TOKEN, target_mountpoint=str(self.target),
                   target_source="systemd-1", target_fstype="autofs", target_majmin=olddev, keep_backups=31,
                   root_permission_ack=True, metadata_mode="portable-archive", backup_mode="full")
        self.config.write_text(json.dumps(cfg))
        order = run("findmnt", "-rn", "-T", self.target, "-o", "FSTYPE").splitlines()[0]
        old_data = data(self.lab, before)
        finish(worker(self.lab, self.old, before, beta=False, legacy_layer=order != "autofs"))
        self.detach()
        self.stop()
        self.start()
        # Occupy released anonymous IDs before recreating the actual automount.
        pads = []
        try:
            for idx in range(8):
                pad = self.lab / "pad" / str(idx)
                pad.mkdir(exist_ok=True)
                run("mount", "-t", "tmpfs", "-o", "size=1M", "tmpfs", pad)
                pads.append(pad)
                newdev = self.attach()
                if olddev != newdev:
                    break
                self.detach()
            else:
                raise RuntimeError(f"Kernel reused {olddev}, changed-ID test inconclusive")
        finally:
            for pad in reversed(pads):
                run("umount", pad)
        new_order = run("findmnt", "-rn", "-T", self.target, "-o", "FSTYPE").splitlines()[0]
        failure = finish(worker(self.lab, self.old, "check", beta=False,
                                legacy_layer=new_order != "autofs", verify=True), False)
        assert "Backup target device identity changed." in failure, failure
        self.check()
        expected = dict(cfg, target_fstype="cifs", target_source="//127.0.0.1/probe", target_majmin="")
        assert json.loads(self.config.read_bytes()) == expected
        new_data = data(self.lab, after)
        finish(worker(self.lab, self.new, after))
        self.detach()
        self.attach()
        self.check()
        restore(self.lab, self.new, before, old_data)
        restore(self.lab, self.new, after, new_data)
        self.detach()
        print(f"Cycle {n}/10: {olddev} -> {newdev}, native first layers {order}/{new_order}; "
              "1.2.6 rejection, target migration, two restores OK")

    def failed_copy(self, name):
        data(self.lab, name, large=True)
        path = self.disk / "probe" / name
        reserve = self.disk / "reserve"
        if name == "capacity":
            with reserve.open("xb") as stream:
                os.posix_fallocate(stream.fileno(), 0, shutil.disk_usage(self.disk).free - 3 * 1024 * 1024)
        process = worker(self.lab, self.new, name)
        try:
            if name == "disconnect":
                wait_for_write(self.lab, process)
                assert 0 < (path / "rootfs.tar").stat().st_size < 16 * 1024 * 1024
                self.stop()
                (self.lab / "resume").touch()
            receipt = self.lab / "state" / f"backup-{name}.log" / "tar-result.json"
            for _ in range(700):
                if receipt.exists() or process.poll() is not None:
                    break
                time.sleep(.1)
        finally:
            if name == "disconnect":
                (self.lab / "resume").touch()
                if self.server is None:
                    self.start()
            else:
                reserve.unlink()
        text = finish(process, False)
        assert receipt.exists(), text
        assert json.loads(receipt.read_bytes())["effective_exit_status"] != 0
        assert json.loads((path / "manifest.json").read_bytes())["status"] not in ("complete", "complete_with_warnings")
        assert "finished complete" not in (self.lab / ("tasks-" + name)).read_text()
        print(name, "real TAR write error, no published success")

    def stress(self):
        initial = self.config.read_bytes()
        self.attach("foreign")
        assert "source changed" in self.check(False)
        self.detach()
        self.attach(direct=True, ro=True)
        assert "not writable" in self.check(False)
        self.detach()
        self.attach()
        marker = self.target / MARKER
        marker.write_text("foreign")
        assert "marker does not match" in self.check(False)
        marker.write_text(TOKEN)
        assert self.config.read_bytes() == initial
        self.check()
        self.failed_copy("capacity")
        self.failed_copy("disconnect")
        self.detach()
        self.attach()
        self.check()
        expected = data(self.lab, "recovered")
        finish(worker(self.lab, self.new, "recovered"))
        restore(self.lab, self.new, "recovered", expected)
        self.detach()
        # Pin the first temporary filesystem by binding it at a second
        # location. Its number cannot be recycled when the target is swapped.
        run("mount", "-t", "tmpfs", "-o", "size=1M", "swap-fixture", self.target)
        (self.target / MARKER).write_text(TOKEN)
        old = run("findmnt", "-rn", "-T", self.target, "-o", "MAJ:MIN")
        cfg = dict(json.loads(initial), target_source="swap-fixture", target_fstype="tmpfs", target_majmin=old)
        self.config.write_text(json.dumps(cfg))
        self.check()
        run("mount", "--bind", self.target, self.lab / "pad")
        run("umount", self.target)
        run("mount", "-t", "tmpfs", "-o", "size=1M", "swap-fixture", self.target)
        (self.target / MARKER).write_text(TOKEN)
        assert run("findmnt", "-rn", "-T", self.target, "-o", "MAJ:MIN") != old
        assert "device identity changed" in self.check(False)
        print("Wrong share, read-only, wrong marker, recovery and local volume swap OK")

    def cleanup(self):
        try:
            self.detach()
        finally:
            self.stop()
        for path in (self.lab / "pad", self.disk):
            if path.is_mount():
                run("umount", path)
        if any(str(self.lab) + "/" in line for line in Path("/proc/self/mountinfo").read_text().splitlines()):
            raise RuntimeError("Mount still present, refusing recursive cleanup")
        shutil.rmtree(self.lab)


if __name__ == "__main__":
    if not __debug__ or os.geteuid() != 0 or len(sys.argv) not in (3, 4) or os.environ.get("HOSTBACKUP_CIFS_STRESS") != "1":
        sys.exit("Use tests/extended/run.sh in disposable Linux CI")
    directory = Path(tempfile.mkdtemp(prefix="lb-stress-", dir="/var/tmp"))
    assert directory.resolve() == directory
    fixture = Fixture(directory)
    try:
        for bundle, digest, name in zip(sys.argv[1:], DIGESTS, ("old", "new")):
            with open(bundle, "rb") as handle:
                assert hashlib.file_digest(handle, "sha256").hexdigest() == digest
                handle.seek(0)
                with zipfile.ZipFile(handle) as archive:
                    archive.extractall(directory / name)
        if len(sys.argv) == 4:
            candidate = Path(sys.argv[3])
            assert candidate.is_absolute() and candidate.resolve() == HERE.parents[1] / "bin"
            fixture.new = candidate
            print("Testing checkout candidate", candidate)
        else:
            print("Testing the published 1.2.7-beta package")
        fixture.setup()
        for cycle in range(1, 11):
            fixture.cycle(cycle)
        fixture.stress()
    except Exception:
        fixture.diagnostics()
        raise
    finally:
        fixture.cleanup()
