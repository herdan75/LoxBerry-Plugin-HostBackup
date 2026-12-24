# Signed Debian packages supply the kernel, modules and initramfs.
FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS guest
RUN apt-get -o Acquire::Retries=4 update && DEBIAN_FRONTEND=noninteractive \
    apt-get -o Acquire::Retries=4 install --no-install-recommends -y \
      linux-image-amd64 initramfs-tools busybox kmod iproute2 cifs-utils autofs \
      python3 perl unzip jq rsync attr acl libcap2-bin procps e2fsprogs \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --user-group --home-dir /opt/loxberry loxberry \
    && test -s /boot/vmlinuz-* && test -s /boot/initrd.img-*
COPY guest.sh /lab/guest.sh
RUN chmod 755 /lab/guest.sh

FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09 AS server
RUN apt-get -o Acquire::Retries=4 update && DEBIAN_FRONTEND=noninteractive \
    apt-get -o Acquire::Retries=4 install --no-install-recommends -y \
      qemu-system-x86 seabios samba python3 && rm -rf /var/lib/apt/lists/*
COPY server.py /lab/server.py
COPY smb.conf /lab/smb.conf
ENTRYPOINT ["python3", "-u", "/lab/server.py"]
