#!/bin/bash
# Only inside the newly installed, disposable LoxBerry VM, never on the runner.
set +x
set -Eeuo pipefail
[[ $EUID == 0 && -f /lab/.practice && -s /boot/dietpi/.version &&
   -s /lab/smb.pass && $# == 1 ]] || exit 64
systemd-detect-virt --vm --quiet || exit 64
export LBHOMEDIR=/opt/loxberry PERL5LIB=/opt/loxberry/libs/perllib
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
cd "$LBHOMEDIR"
name=loxberryhostbackup
server=10.0.2.2
target=/media/smb/$server/LoxBerryBackup
map=$LBHOMEDIR/system/autofs/auto.smb
state=/run/hostbackup-practice
trap 'echo "LoxBerry setup failed at line $LINENO" >&2' ERR

# This is the normal LoxBerry installer with SecurePIN validation, the plugin
# database, all hooks, the unprivileged copy and sudoers configuration.
install_bundle() {
    local bundle=$1 version=$2 upload log
    [[ -s $bundle && ! -L $bundle ]]
    upload=$(mktemp --suffix=.zip /tmp/hbupload.XXXXXXXX)
    log="$state/installer-$version.log"
    install -o loxberry -g loxberry -m 0600 "$bundle" "$upload"
    echo "Installing Host Backup $version via LoxBerry plugininstall.pl"
    if ! (umask 022; timeout 300 sbin/plugininstall.pl action=install "file=$upload" "pin=$(<"$state/pin")") >"$log" 2>&1; then
        # Never export the full installer transcript or any guest credentials.
        grep -Ei 'error|failed|critical|fatal|denied|<crit>|<err>|cannot|wrong|not found' "$log" |
            grep -Evi 'pin|password|passwort|secret|credential|token' | tail -15 >&2 || true
        return 1
    fi
    rm -f -- "$upload"
    jq -e --arg name "$name" --arg version "$version" \
        '[.plugins[] | select(.folder==$name) | .version] == [$version]' \
        data/system/plugindatabase.json >/dev/null
    local runtime=/usr/libexec/$name/current
    [[ $(<"$runtime/runtime-version") == "$version" ]]
    unzip -p "$bundle" bin/hostbackup.sh | cmp - "$runtime/hostbackup.sh"
    [[ $(stat -c '%u:%a' "config/plugins/$name/config.json") == 0:600 ]]
    runuser -u loxberry -- sudo -n /usr/local/sbin/loxberryhostbackup-sudo config |
        jq -e 'type=="object"' >/dev/null
    echo "Verified installed version, backend, configuration permissions and LoxBerry sudo access."
}

case "$1" in
  initial)
    umask 077
    mkdir -m 0700 "$state"
    [[ -x $map && -x sbin/plugininstall.pl && -x sbin/credentialshandler.pl ]]
    [[ /etc/auto.master.d/loxberry_smb.autofs -ef system/autofs/loxberry_smb.autofs ]]
    [[ /etc/creds -ef system/samba/credentials ]]
    systemctl is-active --quiet autofs
    jq -er '.Base.Version | "Installed LoxBerry " + .' config/system/general.json
    # Provision a unique PIN only on a factory-fresh test image. read_file()
    # compares the entire record, so the stored hash has no trailing newline.
    [[ -f config/system/securepin.dat && ! -L config/system/securepin.dat ]]
    cmp -s config/system/securepin.dat.default config/system/securepin.dat
    openssl rand -hex 5 > "$state/pin"
    openssl passwd -6 -stdin < "$state/pin" | tr -d '\n' > "$state/hash"
    install -m 0600 "$state/hash" config/system/securepin.dat
    sbin/credentialshandler.pl checksecurepin "$(<"$state/pin")" >/dev/null
    install_bundle /lab/1.2.6.zip 1.2.6

    # Use the executable LoxBerry map unchanged. It discovers the share via
    # smbclient and uses the same credential file to mount it through CIFS.
    [[ ! -e /etc/creds/$server && ! -L /etc/creds/$server ]]
    [[ $(</lab/smb.pass) =~ ^[[:alnum:]]+$ ]]
    printf 'username=hbguest\npassword=%s\n' "$(</lab/smb.pass)" >"/etc/creds/$server"
    timeout 45 "$map" "$server" > "$state/discovered"
    grep -Fq "//$server/LoxBerryBackup" "$state/discovered"
    timeout 60 ls -A "$target/." > /dev/null
    awk -v p="$target" -v map="$map" -v source="//$server/LoxBerryBackup" '
        $5=="/media/smb" || $5==p {
            for(i=7; i<=NF; i++) if($i=="-") break
            print "mount:",$1,"parent:",$2,"dev:",$3,$5,$(i+1)
            if($(i+1)=="autofs" && $(i+2)==map) have_map=1
            if($5==p && $(i+1)=="cifs" && $(i+2)==source) have_share=1
        }
        END { exit !(have_map && have_share) }
    ' /proc/self/mountinfo
    runuser -u loxberry -- test -w "$target"
    ;;
  upgrade)
    [[ -s $state/pin ]]
    cp "config/plugins/$name/config.json" "$state/before-update"
    install_bundle /lab/candidate.zip 1.2.7
    cmp "$state/before-update" "config/plugins/$name/config.json"
    echo 'Plugin upgrade preserved the original configuration byte for byte.'
    ;;
  *) exit 64 ;;
esac
