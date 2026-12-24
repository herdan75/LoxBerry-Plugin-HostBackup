"""Run a guest and one Samba instance in an isolated, network-less container."""
import os
from pathlib import Path
import signal
import socket
import subprocess
import time


def reachable():
    try:
        with socket.create_connection(("127.0.0.1", 445), timeout=1):
            return True
    except OSError:
        return False


def start():
    assert not reachable()
    proc = subprocess.Popen(["smbd", "--foreground", "--no-process-group", "--configfile=/lab/smb.conf"],
                            start_new_session=True)
    for _ in range(100):
        if proc.poll() is not None:
            raise RuntimeError("Samba stopped during startup")
        if reachable():
            return proc
        time.sleep(.1)
    raise RuntimeError("Samba did not accept connections")


def stop(proc):
    assert proc.poll() is None
    os.killpg(proc.pid, signal.SIGTERM)
    proc.wait(timeout=15)
    assert not reachable(), "SMB listener still active"


def power_cut(guest):
    """Kill only this guest after observing a partial write on the server."""
    archive = Path("/share/20261224-010003/rootfs.tar")
    deadline = time.monotonic() + 300
    while guest.poll() is None and time.monotonic() < deadline:
        size = archive.stat().st_size if archive.exists() else 0
        if size >= 1048576:
            guest.kill()
            assert guest.wait(timeout=15) == -signal.SIGKILL
            assert size < 108 * 1048576, "Missed the partial write window"
            print("Power cut after observing", size, "archive bytes on Samba.")
            return
        time.sleep(.005)
    raise RuntimeError("No partial backup observed before shutdown or deadline")


def machine(phase, sock):
    # 10.0.2.2 forwards to this container's loopback only. No host port is published.
    accel = "kvm:tcg" if Path("/dev/kvm").exists() else "tcg"
    command = ["qemu-system-x86_64", "-machine", "pc,accel=" + accel, "-m", "1536",
               "-smp", "2", "-no-reboot", "-display", "none", "-serial", "stdio",
               "-monitor", "none", "-kernel", "/disk/kernel", "-initrd", "/disk/initrd",
               "-append", "root=/dev/vda rootfstype=ext4 rw console=ttyS0 quiet panic=3 "
                          "net.ifnames=0 init=/lab/guest.sh hb_phase=" + phase,
               "-drive", "file=/disk/root.ext4,if=virtio,format=raw",
               "-drive", "file=/disk/restore.ext4,if=virtio,format=raw",
               "-netdev", "user,id=nas", "-device", "virtio-net-pci,netdev=nas,romfile="]
    print("Booting Debian guest:", phase, accel, flush=True)
    with subprocess.Popen(command, stdin=subprocess.DEVNULL) as guest:
        nas = None
        expected = ["up"]
        if phase == "upgrade":
            expected += ["down", "up"] * 10 + ["arm"]
        else:
            expected.append("done")
        try:
            while guest.poll() is None:
                try:
                    conn, _ = sock.accept()
                except socket.timeout:
                    continue
                with conn:
                    conn.settimeout(15)
                    request = conn.makefile("rb").readline(32).strip().decode("ascii")
                    assert expected and request == expected.pop(0), request
                    print("Guest requested", request, flush=True)
                    if request == "up":
                        nas = start()
                    if request == "down":
                        stop(nas)
                        nas = None
                    conn.sendall(b"ok\n")
                if request == "arm":
                    power_cut(guest)
            code = -signal.SIGKILL if phase == "upgrade" else 0
            assert guest.returncode == code and not expected, (guest.returncode, expected)
        finally:
            if guest.poll() is None:
                guest.kill()
            if nas:
                stop(nas)


if __name__ == "__main__":
    try:
        with socket.socket() as control:
            control.bind(("127.0.0.1", 6969))
            control.listen(1)
            control.settimeout(.5)
            for stage in ("upgrade", "after-reset"):
                machine(stage, control)
        print("PASS: two releases, 10 Samba outages, mid-write power loss and both offline restores.")
    except Exception:
        if Path("/tmp/smbd.log").exists():
            print(Path("/tmp/smbd.log").read_text(errors="replace")[-3000:])
        raise
