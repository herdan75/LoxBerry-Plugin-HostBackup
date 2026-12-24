FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
RUN apt-get -o Acquire::Retries=3 update && DEBIAN_FRONTEND=noninteractive \
    apt-get install -y --no-install-recommends perl python3 util-linux findutils coreutils unzip jq rsync procps acl attr libcap2-bin \
    && useradd -m -U -d /opt/loxberry loxberry && mkdir -p /etc/cron.d /run/lock /usr/local/sbin \
    && rm -rf /var/lib/apt/lists/*
COPY upgrade.sh /lab/upgrade.sh
ENTRYPOINT ["bash","/lab/upgrade.sh"]
