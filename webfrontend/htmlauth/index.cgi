#!/usr/bin/perl
use strict;
use warnings;
use CGI qw(:standard escapeHTML);
use File::Temp qw(tempfile);
use File::Basename qw(basename);
use File::Path qw(make_path);
use File::Spec ();
use FindBin qw($RealBin);
use JSON::PP;
use Encode qw(encode decode);
use Digest::SHA qw(hmac_sha256_hex);
use Fcntl qw(:DEFAULT :flock);
use POSIX qw(strftime);
use Time::Local qw(timelocal);
use LoxBerry::Web;

my $plugin = 'loxberryhostbackup';
my $lbhome = $ENV{LBHOMEDIR} || '/opt/loxberry';
my $bindir = $ENV{LBPBINDIR} || "$lbhome/bin/plugins/$plugin";
my $datadir = $ENV{LBPDATADIR} || $ENV{LBPDATA} || "$lbhome/data/plugins/$plugin";
my $backend = $ENV{HOSTBACKUP_SUDO_DISPATCHER} || '/usr/local/sbin/loxberryhostbackup-sudo';
my $q;
my $csrf_token = '';
my $MAX_CONFIG_UPLOAD = 1024 * 1024;
my $MAX_BACKUP_UPLOAD = 64 * 1024 * 1024 * 1024;
my $ajax_request = ($ENV{HTTP_X_HOSTBACKUP_REQUEST} || '') eq '1';
my $pending_settings = 0;

# CGI parses multipart data eagerly. Bound it before creating the CGI object.
if (($ENV{REQUEST_METHOD} || 'GET') eq 'POST') {
  my $length = $ENV{CONTENT_LENGTH} // '';
  my $multipart = ($ENV{CONTENT_TYPE} || '') =~ m{^multipart/form-data(?:;|$)}i;
  my $config_upload = ($ENV{QUERY_STRING} || '') =~ /(?:^|&)action=import-config(?:&|$)/;
  my $limit = $multipart && !$config_upload ? $MAX_BACKUP_UPLOAD + 1048576 : $MAX_CONFIG_UPLOAD + 1048576;
  $CGI::POST_MAX = $limit;
  reject_request('400 Bad Request', 'Ungültige Upload-Länge.') unless $length =~ /^\d+$/;
  reject_request('413 Payload Too Large', 'Die Anfrage ist grösser als das erlaubte Limit.') if $length > $limit;
  reject_request('403 Forbidden', 'Die Anfrage stammt nicht von dieser LoxBerry-Seite.') unless same_origin_request();
  if (length($ENV{HTTP_X_CSRF_TOKEN} || '')) {
    my $provided = $ENV{HTTP_X_CSRF_TOKEN};
    my $bucket = int(time() / 3600);
    reject_request('403 Forbidden', 'Sitzungsbestätigung abgelaufen. Bitte erneut versuchen.')
      unless constant_time_equal($provided, csrf_for_bucket($bucket)) || constant_time_equal($provided, csrf_for_bucket($bucket - 1));
  }
  if ($multipart) {
    my $free = available_bytes(File::Spec->tmpdir());
    reject_request('507 Insufficient Storage', 'Für den Upload ist im temporären Verzeichnis nicht genug Speicher frei.')
      unless $free && $length + 536870912 < $free;
  }
}
$q = CGI->new;
if ($q->can('cgi_error') && $q->cgi_error) {
  reject_request('400 Bad Request', 'Die Anfrage konnte nicht vollständig eingelesen werden.');
}

my $action = $q->param('action') || '';
my $backup_id = $q->param('backup_id') || '';
my $browse_path = $q->param('path') || '';
my $task = $q->param('task') || '';
my $restore_id = $q->param('restore_id') || '';
my ($restore_destination, $restore_map, $shown_plan, $shown_binding) = ('/', '[]', '', '');
my $browse_id = $q->param('browse_id') || '';

my $message = '';
my $error = '';
my $preflight_warning = '';
my $preflight_result;
my $active_task = '';

sub asset_url {
  my ($filename) = @_;
  my $path = File::Spec->catfile($RealBin, 'assets', $filename);
  if (open my $fh, '<:raw', $path) {
    my $revision = substr(Digest::SHA->new(256)->addfile($fh)->hexdigest, 0, 16);
    close $fh;
    return "assets/$filename?v=$revision";
  }
  warn "Cannot fingerprint HostBackup asset $filename: $!\n";
  return "assets/$filename";
}

sub url_escape {
  my ($value) = @_;
  $value //= '';
  my $bytes = encode('UTF-8', $value);
  $bytes =~ s/([^A-Za-z0-9_.~-])/sprintf("%%%02X", ord($1))/ge;
  return $bytes;
}

# This CGI keeps legacy HTML and downloads byte-oriented. Decode UTF-8 text
# only at the JSON boundary: literals/backend output are bytes, decoded JSON
# is already Unicode. Never add a global output encoding (binary downloads).
sub json_text_value {
  my ($value) = @_;
  if (!ref($value)) {
    return $_[0] unless defined($value) && !utf8::is_utf8($value) && $value =~ /[\x80-\xff]/;
    return decode('UTF-8', $value);
  }
  return [map { json_text_value($_) } @$value] if ref($value) eq 'ARRAY';
  return {map { json_text_value($_) => json_text_value($value->{$_}) } keys %$value} if ref($value) eq 'HASH';
  return $value; # Preserve JSON booleans and other already typed objects.
}

sub json_bytes {
  return encode_json(json_text_value($_[0]));
}

sub reject_request {
  my ($status, $message) = @_;
  print header(-type => ($ajax_request ? 'application/json' : 'text/plain'), -charset => 'utf-8', -status => $status, -Cache_Control => 'no-store');
  print $ajax_request ? json_bytes({ ok => JSON::PP::false, error => $message }) : "$message\n";
  exit;
}

sub json_response {
  my ($value, $status) = @_;
  print header(-type => 'application/json', -charset => 'utf-8', -status => ($status || '200 OK'), -Cache_Control => 'no-store');
  print json_bytes($value);
  exit;
}

sub repository_public_status {
  my ($data) = @_;
  die "Invalid repository status" unless ref($data) eq 'HASH';
  # Secrets belong only in the explicit attachment, never in normal JSON/UI.
  my %public;
  for my $key (qw(initialized key_confirmed key_exported available)) {
    $public{$key} = JSON::PP::is_bool($data->{$key}) && $data->{$key} ? JSON::PP::true : JSON::PP::false;
  }
  for my $key (qw(repository_id engine_version)) {
    $public{$key} = "$data->{$key}" if defined $data->{$key} && !ref($data->{$key}) && length($data->{$key}) <= 160;
  }
  return \%public;
}

sub portable_settings_error {
  my ($metadata, $kind, $export, $target) = @_;
  return '' unless $metadata eq 'portable-archive' && $kind eq 'snapshot';
  return 'Für portable Sicherungsstände den automatischen tar.gz-Export ausdrücklich deaktivieren. Repository-Stände sind keine einzelnen Exportarchive.' if $export eq 'true';
  my $not_ready = 'Portable Sicherungsstände benötigen ein verfügbares Repository am gespeicherten Ziel und die bestätigte Aufbewahrung der Wiederherstellungsdatei. Ziel und Root-Freigabe zuerst mit Vollbackup speichern, unter Sicherungsverfahren die Einrichtung für platzsparende Sicherungsstände abschliessen und danach diese Sicherungsart erneut wählen.';
  my ($config_status, $config_out) = run_shell(backend_cmd('config'));
  my $saved = eval { decode_json($config_out) };
  return $not_ready unless $config_status == 0 && ref($saved) eq 'HASH' && defined($saved->{backup_root}) && !ref($saved->{backup_root}) && $saved->{backup_root} eq $target;
  my ($status, $out) = run_shell(backend_cmd('repository-status'));
  my $public = eval { repository_public_status(decode_json($out)) };
  return $not_ready unless $status == 0 && $public && $public->{available} && $public->{initialized} && $public->{key_confirmed};
  return '';
}

sub repository_key_download {
  # Do not use run_shell: it merges diagnostics into stdout, and failures must
  # never echo a partial secret-bearing response into an HTML/JSON error panel.
  open my $stream, '-|', 'sudo', '-n', $backend, 'repository-key-export'
    or reject_request('500 Internal Server Error', 'Wiederherstellungsdatei konnte nicht erstellt werden.');
  binmode $stream;
  my $content = '';
  my $oversize = 0;
  my $read_failed = 0;
  while (1) {
    my $count = read($stream, my $chunk, 65536);
    if (!defined $count) { $read_failed = 1; last; }
    last if !$count;
    if (length($content) + length($chunk) > 1048576) { $oversize = 1; last; }
    $content .= $chunk;
  }
  my $closed = close $stream;
  my $decoded = eval { decode_json($content) };
  reject_request('409 Conflict', 'Wiederherstellungsdatei nicht verfügbar. Repository-Status prüfen; keine Sicherung wurde gestartet.')
    unless $closed && !$oversize && !$read_failed && ref($decoded) eq 'HASH'
      && ($decoded->{format} || '') eq 'hostbackup-restic-v1'
      && ($decoded->{repository_id} || '') =~ /\A[0-9a-f]{64}\z/
      && ($decoded->{password} || '') =~ /\A[A-Za-z0-9_-]{64}\z/;
  print header(-type => 'application/json', -attachment => 'loxberryhostbackup-recovery-key.json',
    -Cache_Control => 'no-store', -Pragma => 'no-cache', -X_Content_Type_Options => 'nosniff');
  binmode STDOUT;
  print $content;
  exit;
}

sub source_selection_json {
  my ($value) = @_;
  die "Die Datenquellenauswahl ist zu gross.\n" if length($value || '') > 65536;
  my $selection = eval { decode_json($value || '') };
  die "Ungueltige Datenquellenauswahl.\n" unless ref($selection) eq 'HASH'
    && scalar(keys %$selection) == 2 && ($selection->{policy} || '') =~ /^(?:local|legacy)$/
    && ref($selection->{overrides}) eq 'HASH' && scalar(keys %{$selection->{overrides}}) <= 256;
  for my $path (keys %{$selection->{overrides}}) {
    die "Ungueltiger Datenquellenpfad.\n" unless $path =~ m{^/[^/]}
      && $path !~ m{[\x00-\x1f\x7f]|//|/$|(?:^|/)\.\.?(?:/|$)};
    die "Datenquellen muessen ausdruecklich ein- oder ausgeschlossen sein.\n"
      unless JSON::PP::is_bool($selection->{overrides}{$path});
  }
  return JSON::PP->new->canonical->encode($selection);
}

sub secure_random_hex {
  open my $fh, '<:raw', '/dev/urandom' or die "Zufallsquelle nicht verfuegbar: $!";
  my $bytes = '';
  my $read = read($fh, $bytes, 32);
  close $fh;
  die "Zufallsquelle konnte nicht gelesen werden" unless defined $read && $read == 32;
  return unpack('H*', $bytes);
}

sub csrf_secret {
  my $path = "$datadir/csrf-secret";
  die "Unsicheres Plugin-Datenverzeichnis" if -l $datadir;
  make_path($datadir, { mode => 0700 }) unless -d $datadir;
  die "Plugin-Datenverzeichnis fehlt" unless -d $datadir && !-l $datadir;
  die "Unsicherer CSRF-Secret-Pfad" if -l $path;
  if (-e $path && (!-f $path || -l $path)) {
    die "Unsicherer CSRF-Secret-Dateityp";
  }
  if (-f $path && -r $path) {
    open my $fh, '<', $path or die "CSRF-Secret nicht lesbar: $!";
    my $secret = <$fh> // '';
    close $fh;
    chomp $secret;
    return $secret if $secret =~ /^[a-f0-9]{64}$/;
    die "CSRF-Secret ist beschaedigt";
  }
  my $secret = secure_random_hex();
  my $tmp = "$path.$$";
  sysopen(my $fh, $tmp, O_WRONLY | O_CREAT | O_EXCL, 0600) or die "CSRF-Secret kann nicht angelegt werden: $!";
  print {$fh} "$secret\n" or die "CSRF-Secret kann nicht geschrieben werden: $!";
  close $fh or die "CSRF-Secret kann nicht geschlossen werden: $!";
  chmod 0600, $tmp;
  rename $tmp, $path or do { unlink $tmp; die "CSRF-Secret kann nicht aktiviert werden: $!"; };
  return $secret;
}

sub csrf_identity {
  return join('|', $ENV{REMOTE_USER} || '', $ENV{REMOTE_ADDR} || '', $ENV{HTTP_USER_AGENT} || '');
}

sub csrf_for_bucket {
  my ($bucket) = @_;
  return hmac_sha256_hex(csrf_identity() . '|' . $bucket, csrf_secret());
}

sub constant_time_equal {
  my ($left, $right) = @_;
  return 0 unless defined $left && defined $right && length($left) == length($right);
  my $diff = 0;
  for my $index (0 .. length($left) - 1) {
    $diff |= ord(substr($left, $index, 1)) ^ ord(substr($right, $index, 1));
  }
  return $diff == 0;
}

sub same_origin_request {
  return 0 if ($ENV{HTTP_SEC_FETCH_SITE} || '') eq 'cross-site';
  my $origin = $ENV{HTTP_ORIGIN} || '';
  return 1 unless length $origin;
  my $scheme = (($ENV{HTTPS} || '') =~ /^(?:on|1)$/i) ? 'https' : 'http';
  my $host = $ENV{HTTP_HOST} || '';
  return constant_time_equal(lc($origin), lc("$scheme://$host"));
}

sub valid_csrf_request {
  my $provided = $ENV{HTTP_X_CSRF_TOKEN} || $q->param('csrf_token') || '';
  return 0 unless same_origin_request();
  my $bucket = int(time() / 3600);
  return constant_time_equal($provided, csrf_for_bucket($bucket))
    || constant_time_equal($provided, csrf_for_bucket($bucket - 1));
}

# Binds only the reviewed form choices, not mutable filesystem contents.
# The worker still checks the target, mount mappings and manifest under lock.
sub restore_source_root {
  my ($status, $raw) = run_shell(backend_cmd('config'));
  my $config = !$status && eval { decode_json($raw) };
  return ref($config) eq 'HASH' && ($config->{backup_root} // '') =~ m{\A/} ? $config->{backup_root} : '';
}

sub restore_binding {
  my ($source_root, $id, $destination, $map) = @_;
  return '' unless length($source_root);
  $map =~ s/\r\n/\n/g; # textarea form submission vs JavaScript serialization
  return hmac_sha256_hex(json_bytes(['restore-form-v1', csrf_identity(), $source_root, $id, $destination, $map]), csrf_secret());
}

sub reviewed_restore_plan {
  my ($id, $destination, $map) = @_;
  return (1, 'Bitte ein absolutes Restore-Ziel angeben.', '') unless $destination =~ m{\A/};
  my $root = restore_source_root();
  return (1, 'Gespeichertes Backup-Verzeichnis nicht verfügbar.', '') unless length $root;
  my ($status, $out) = run_shell(backend_cmd('restore-plan', $id, $destination, $map));
  return ($status || 1, $out || 'Restore-Vorschau fehlgeschlagen.', '') if $status || !length($out);
  return (1, 'Das Backup-Verzeichnis hat sich geändert. Bitte die Vorschau erneut erstellen.', '') unless $root eq restore_source_root();
  return (0, $out, restore_binding($root, $id, $destination, $map));
}

sub csrf_field {
  my $safe = escapeHTML($csrf_token);
  return qq{<input data-role="none" type="hidden" name="csrf_token" value="$safe">};
}

sub available_bytes {
  my ($path) = @_;
  my $available = 0;
  if (open(my $fh, '-|', 'df', '-PB1', $path)) {
    my @lines = <$fh>;
    close $fh;
    $available = $1 if defined $lines[1] && $lines[1] =~ /^\S+\s+\d+\s+\d+\s+(\d+)/;
  }
  return $available || 0;
}

sub read_upload_limited {
  my ($upload, $limit) = @_;
  my $content = '';
  my $buffer;
  while (1) {
    my $count = read($upload, $buffer, 65536);
    die "Upload konnte nicht gelesen werden" unless defined $count;
    last if $count == 0;
    die "Upload ist groesser als erlaubt" if length($content) + $count > $limit;
    $content .= substr($buffer, 0, $count);
  }
  return $content;
}

$csrf_token = csrf_for_bucket(int(time() / 3600));

sub redirect_with {
  my (%params) = @_;
  my @parts;
  for my $key (sort keys %params) {
    next unless defined $params{$key} && length $params{$key};
    push @parts, url_escape($key) . '=' . url_escape($params{$key});
  }
  my $uri = page_url_without_query();
  $uri .= '?' . join('&', @parts) if @parts;
  # Native form navigation needs an actual URL fragment, not a JS-only hint.
  # Only point at the monitor if the server returned a task to display.
  $uri .= length($params{active_task} // '') ? '#task-monitor' : '#server-action-notice';
  json_response({ ok => JSON::PP::true, redirect => $uri, message => (notice_text($params{msg} || '') || 'Aktion abgeschlossen.') }) if $ajax_request;
  print redirect(-uri => $uri);
  exit;
}

sub hidden_active_task {
  return '' unless $active_task;
  my $safe = escapeHTML($active_task);
  return qq{<input data-role="none" type="hidden" name="active_task" value="$safe">};
}

sub url_with_active_task {
  my (%params) = @_;
  $params{active_task} = $active_task if $active_task;
  my @parts;
  for my $key (sort keys %params) {
    next unless defined $params{$key} && length $params{$key};
    push @parts, url_escape($key) . '=' . url_escape($params{$key});
  }
  return '?' . join('&', @parts);
}

sub page_url_without_query {
  my $uri = $ENV{REQUEST_URI} || '';
  $uri =~ s/[?#].*\z//;

  if (!length $uri) {
    $uri = $ENV{SCRIPT_NAME} || $q->url(-relative => 1) || './';
    $uri =~ s/[?#].*\z//;
  }

  return length $uri ? $uri : './';
}

sub base_url_with_active_task {
  my @parts;
  if ($active_task) {
    push @parts, 'active_task=' . url_escape($active_task);
  }
  my $uri = page_url_without_query();
  $uri .= '?' . join('&', @parts) if @parts;
  return $uri;
}

sub shell_quote {
  my ($value) = @_;
  $value =~ s/'/'"'"'/g;
  return "'$value'";
}

sub backend_cmd {
  return 'sudo -n ' . shell_quote($backend) . ' ' . join(' ', map { shell_quote($_) } @_);
}

sub run_shell {
  my ($cmd) = @_;
  my $output = `$cmd 2>&1`;
  my $status = $? >> 8;
  if ($status == 5 && $output =~ /\A(?:Another HostBackup operation is active\.|Backup is busy: [A-Za-z0-9._-]+)\s*\z/) {
    $output = 'Diese Aktion ist waehrend eines laufenden Backup-, Restore- oder Wartungsvorgangs gesperrt. Bitte dessen Abschluss abwarten. Live-Status und gespeicherte Hinweise bleiben erreichbar; der laufende Vorgang wird nicht unterbrochen.';
  }
  return ($status, $output);
}

sub relay_backend_download {
  my (@args) = @_;
  open my $stream, '-|', 'sudo', '-n', $backend, @args
    or reject_request('500 Internal Server Error', 'Download konnte nicht gestartet werden.');
  binmode $stream;
  my @headers;
  my $bytes = 0;
  my $ready = 0;
  my $line = '';
  # Bound the read itself: an unterminated backend diagnostic must not allocate
  # an unlimited header line before its length can be checked.
  while ($bytes < 16384 && read($stream, my $byte, 1)) {
    $bytes++;
    $line .= $byte;
    next unless $byte eq "\n";
    if ($line =~ /^\r?\n$/) { $ready = 1; last; }
    last unless $line =~ /^(?:Status|Content-Type|Content-Disposition|Content-Length|Cache-Control|X-Content-Type-Options):[^\r\n]*\r?\n$/i;
    push @headers, $line;
    $line = '';
  }
  if (!$ready || !grep(/^Content-Type:/i, @headers)) {
    close $stream;
    reject_request('409 Conflict', 'Der Download ist nicht verfügbar oder konnte nicht sicher gelesen werden. Bitte den Vorgang im Live-Status prüfen.');
  }
  binmode STDOUT;
  print @headers, "\r\n";
  my $buffer;
  while (read($stream, $buffer, 65536)) { print $buffer; }
  close $stream;
  exit;
}

sub checked_attr {
  my ($value) = @_;
  return $value ? ' checked' : '';
}

sub bool_arg {
  my ($value) = @_;
  return $value ? 'true' : 'false';
}

sub runtime_logs_import_arg {
  my ($config) = @_;
  return 'false' unless exists $config->{include_runtime_logs};
  die "include_runtime_logs muss ein JSON-Wahrheitswert sein.\n"
    unless JSON::PP::is_bool($config->{include_runtime_logs});
  return $config->{include_runtime_logs} ? 'true' : 'false';
}

sub array_csv {
  my ($value, $default) = @_;
  return $default unless ref($value) eq 'ARRAY' && @$value;
  my @clean = grep { defined $_ && !ref($_) && length $_ } @$value;
  return @clean ? join(',', @clean) : $default;
}

sub valid_stop_target_name {
  my ($type, $name) = @_;
  return 0 unless defined($type) && !ref($type) && defined($name) && !ref($name);
  return $name =~ /\A[A-Za-z0-9][A-Za-z0-9_.-]*\z/ if $type eq 'docker';
  # Keep literal systemd names, including backslashes, unchanged. The first @
  # separates a nonempty prefix/instance; more @ are valid inside the instance.
  return $type eq 'systemd' && length($name) <= 255
    && $name =~ /\A[A-Za-z0-9_:.\\-]+(?:\@[A-Za-z0-9_:.\@\\-]+)?\.service\z/;
}

sub valid_stop_target_value {
  my ($value) = @_;
  return 0 unless defined($value) && !ref($value);
  my ($type, $name) = split /:/, $value, 2;
  return valid_stop_target_name($type, $name);
}

sub stop_targets_csv {
  my ($value) = @_;
  return '' unless defined $value;
  die "Ungueltige Auswahl der zu stoppenden Dienste/Container.\n" unless ref($value) eq 'ARRAY';
  my @clean;
  my %seen;
  for my $target (@$value) {
    my ($type, $name);
    if (ref($target) eq 'HASH') {
      ($type, $name) = @{$target}{qw(type name)};
    } elsif (defined($target) && !ref($target)) {
      ($type, $name) = split /:/, $target, 2;
    }
    die "Ungueltiger Name in der Auswahl der zu stoppenden Dienste/Container.\n"
      unless valid_stop_target_name($type, $name);
    next if $seen{"$type:$name"}++;
    push @clean, "$type:$name";
  }
  return join(',', @clean);
}

sub info_button {
  my ($text, $tooltip_id, $label) = @_;
  my $safe = escapeHTML($text || '');
  my $id = escapeHTML($tooltip_id || '');
  my $safe_label = escapeHTML($label || 'Hinweis anzeigen');
  my $button_attrs = length($id) ? qq{ aria-describedby="$id"} : '';
  my $bubble_attrs = length($id) ? qq{ id="$id"} : '';
  return qq{<span class="info-help"><button data-role="none" type="button" class="info-button" aria-label="$safe_label"$button_attrs>i</button><span class="info-bubble" role="tooltip" tabindex="0"$bubble_attrs>$safe</span></span>};
}

sub action_info {
  my ($key, $instance) = @_;
  my %help = (
    'inspect-backup' => ['Backup-Struktur prüfen', 'Prüft den Aufbau des gespeicherten Backups, Manifest, Sicherungsverfahren und Datenformat sowie die Plausibilität der enthaltenen Dateien. Auch diese Prüfung kann bei grossen Backups dauern. Sie verändert keine Backup-Dateien, vergleicht aber keine Prüfsummen aller Dateiinhalte und führt keinen Restore aus.'],
    'repository-restore' => ['Portable Sicherungsstände wiederherstellen', 'Dieses Backup verwendet gemeinsam gespeicherte Datenblöcke in einem Repository. Der einzelne Backup-Ordner ist keine eigenständige Sicherung: nicht verschieben oder als gewöhnliches Archiv exportieren. Für den vollständigen Restore zunächst in einer Offline-/Rescue-Umgebung mit dem CLI-Befehl repository-stage bereitstellen. Erforderlich sind der passende Schlüssel und ein leerer geeigneter Linux-Zwischenspeicher mit Platz für den vollständigen Stand sowie Reserve. Danach den geprüften Recovery-Plan mit Volume-Zuordnungen verwenden. Kein direkter Online-Restore und keine automatische Migration zwischen x86 und ARM. Details stehen in der verlinkten Portable-Repository-Anleitung.'],
    'verify-backup' => ['Dateiinhalte prüfen', 'Liest die gesicherten Dateiinhalte vollständig und berechnet SHA-256-Prüfsummen. Ohne vorhandene Vergleichsbasis wird diese zuerst angelegt: Das ist noch kein Nachweis unveränderter Inhalte. Spätere Prüfungen vergleichen Inhalte und erfasste Metadaten mit dieser Basis. Bei einem portablen Vollbackup wird die Archivdatei geprüft; bei portablen Repository-Ständen umfasst die Inhaltsprüfung das gemeinsame Repository. Je nach Datenmenge, Dateianzahl und Datenträger kann das lange dauern. Der Live-Status zeigt die aktuelle Prüfphase und verfügbare Messwerte. Nur bei bekannter Gesamtgrösse der Archivdatei wird ein Prozentwert für das Lesen angezeigt; das ist noch kein erfolgreiches Prüfergebnis. Ohne bekannte Gesamtgrösse oder laufende Messwerte wird kein Prozentwert geschätzt. Das Ergebnis erscheint nach Abschluss im Live-Status und im Prüfbericht. Ein erfolgreicher Vergleich ersetzt keinen Restore-Test.'],
    'verification-report' => ['Prüfbericht', 'Zeigt das zuletzt gespeicherte Ergebnis der Dateiinhaltsprüfung und vorhandene persönliche Restore-Testeinträge. Startet keine neue Prüfung. Achte auf Prüfdatum und Status: Eine erstmals erstellte Vergleichsbasis ist noch kein erfolgreicher Inhaltsvergleich; ein persönlich dokumentierter Restore-Test wurde nicht vom Plugin überprüft. Du kannst den Bericht als JSON herunterladen. Mit «Prüfbericht löschen» entfernst du nach Bestätigung nur diesen gespeicherten Bericht; Backup, Vergleichsbasis und persönliche Restore-Testeinträge bleiben erhalten.'],
    'recovery-sheet' => ['Wiederherstellungsblatt', 'Lädt ein Textblatt mit Angaben zu diesem Backup und Hinweisen für eine spätere Wiederherstellung herunter. Bewahre es getrennt vom LoxBerry zusammen mit dem Backup auf. Es enthält nicht die gesicherten Dateien, startet keinen Restore und richtet weder Partitionen noch Bootloader ein. Ein erfolgreicher Systemstart ist damit nicht bewiesen.'],
    'protect-backup' => ['Löschschutz', 'Schützt dieses Backup vor der manuellen Backup-Löschung und der automatischen Aufbewahrungsbereinigung im Plugin. Schutz aufheben entfernt nur diese Markierung; es löscht das Backup nicht. Die jüngste brauchbare Sicherung bleibt zusätzlich geschützt. Der Schutz verhindert keine Änderungen oder Löschungen ausserhalb des Plugins und schützt nicht vor einem defekten Datenträger.'],
    'record-restore-test' => ['Externen Restoretest dokumentieren', 'Trägt Ergebnis, Zeitpunkt und Notiz eines von dir bereits durchgeführten Restore-Tests ein, etwa auf einem Testdatenträger oder in einer Rescue-Umgebung. Hier wird kein Restore gestartet. Der Eintrag gehört zum aktuellen Manifest dieses Backups und ist nur deine persönliche Dokumentation, kein automatischer Nachweis. Er verändert weder Prüfergebnis noch Restore-Freigaben.'],
    'backup-preview' => ['Nächstes Backup prüfen', 'Zeigt anhand der gespeicherten Einstellungen Datenquellen, Ausschlüsse, Sicherungsverfahren und die mögliche Referenz für einen platzsparenden Sicherungsstand. Führt auch die Ziel-Vorprüfung aus; dabei werden kurzzeitig Testdateien am Ziel angelegt und wieder entfernt. Es wird kein Backup kopiert und kein Dienst gestoppt. Änderungen zuerst speichern. Das Ergebnis ist eine Momentaufnahme, keine Garantie für den späteren Lauf.'],
    'storage-info' => ['Speicherbelegung berechnen', 'Durchsucht erkannte Backups und Exportarchive und unterscheidet logische Dateigrösse von tatsächlich belegten Blöcken. Gemeinsam genutzte Hardlinks werden in der Gesamtsumme nur einmal gezählt. Zusätzlich wird der lokale Plugin-Laufzeitspeicher erfasst; andere Daten auf dem Backup-Datenträger gehören nicht zur Summe. Das kann bei vielen Dateien lange dauern. Es wird nichts gelöscht; Einzelgrössen sind nicht gleich dem beim Löschen frei werdenden Platz.'],
    'runtime-cleanup-preview' => ['Laufzeitdateien prüfen', 'Zeigt alte lokale Task-Logs und Import-Quarantänedateien, die nach den gespeicherten Aufbewahrungsfristen entfernt werden könnten. Es wird noch nichts gelöscht. Erst die separate Bestätigung führt die unveränderte Vorschau aus. Offene Dienst-Wiederanlauf-Journale und aktive Task-Logs bleiben erhalten; Backups auf dem Ziel sind nicht Gegenstand dieser Bereinigung. Bei einem belegten Vorgang später erneut versuchen.'],
    'diagnostics' => ['Diagnosepaket herunterladen', 'Lädt ein ZIP zur Fehlersuche mit Plugin-Version, gekürzten Einstellungen und Dateisysteminformationen herunter, nicht deine Backup-Dateien. Konfigurationspfade und Mountnamen werden ausgeblendet. Falls ein Original-Log beigefügt ist, kann es private Pfade, Rechnernamen oder Adressen enthalten. Den Inhalt vor dem Teilen im Forum prüfen. Der Download ändert keine Einstellungen.'],
    'recover-services' => ['Offene Dienste wieder starten', 'Versucht die laut lokalem Wiederanlauf-Journal noch offenen Dienste und Docker-Container wieder zu starten, die das Plugin zuvor für einen Vorgang angehalten hat. Das ist weder ein Systemneustart noch ein Start aller Dienste. Bei Fehlern bleiben offene Einträge für einen erneuten Versuch erhalten. Vorher Journal und Log prüfen; ein anderer aktiver Vorgang kann den Versuch blockieren.'],
    'stop-backup' => ['Backup stoppen', 'Fordert den Abbruch des ausgewählten laufenden Backups an. Bereits kopierte Daten können als unvollständiges Backup zurückbleiben; ältere Backups werden dadurch nicht gelöscht. Zuvor angehaltene Dienste und Container werden anhand des Wiederanlauf-Journals wieder gestartet, soweit möglich. Warte auf das Ergebnis und prüfe das Log; das Schliessen der Browserseite allein stoppt kein Backup.'],
    'maintenance-settings' => ['Erweiterte Aufbewahrung und Integritätsprüfung', "Optionaler Bereich für Aufbewahrung und Datenprüfung. Standard bleibt die eingestellte Anzahl Backups. Alternativ kannst du Tages-, Wochen- und Monatsstände behalten sowie Fristen für Task-Logs und Import-Quarantäne festlegen. Geschützte Backups und die jüngste brauchbare Sicherung bleiben erhalten.\n\nDie regelmässige Integritätsprüfung ist standardmässig aus. Sie prüft gesicherte Daten, benötigt Zeit und zusätzliche Lesezugriffe. Fehlt eine benötigte Prüfsummen-Vergleichsbasis, wird diese zuerst angelegt; das ist noch kein erfolgreicher Vergleich. Eine erfolgreiche Prüfung ersetzt keinen Restore-Test.\n\nÄnderungen zuerst speichern. Die Löschvorschau zeigt den gespeicherten Stand und löscht selbst nichts. Eine manuelle Bereinigung muss separat bestätigt werden; nach erfolgreichen Backups gilt die gespeicherte Aufbewahrungsregel automatisch. Das Öffnen dieser Hilfe ändert keine Einstellungen und startet keine Aktion."],
    'retention-mode' => ['Aufbewahrungsart', 'Standard ist Anzahl Backups: Es gilt der Wert Anzahl Backups behalten. Alternativ werden Tages-, Wochen- und Monatsstände kombiniert aufbewahrt. Diese Regel startet keine Backups; dafür ist der separate Zeitplan zuständig. Geschützte Backups und die jüngste brauchbare Sicherung bleiben zusätzlich erhalten. Unvollständige Backups müssen gesondert geprüft werden. Vor einer Bereinigung speichern und Löschvorschau ansehen.'],
    'retention-buckets' => ['Tages-, Wochen- und Monatsstände', 'Nur bei dieser Aufbewahrungsart wirksam: Behalten wird jeweils die neueste brauchbare Sicherung pro belegtem Kalendertag, ISO-Kalenderwoche oder Monat, bis die eingestellte Anzahl erreicht ist. Standardwerte sind 7 Tages-, 4 Wochen- und 6 Monatsstände. 0 deaktiviert die jeweilige Gruppe; mindestens eine muss grösser als 0 sein. Ein Backup kann mehrere Gruppen erfüllen, deshalb werden die Zahlen nicht einfach addiert.'],
    'log-retention' => ['Task-Logs aufbewahren', 'Standard: 30 Tage. Ältere lokale Vorgangsprotokolle können über Laufzeitdateien prüfen zur Löschung vorgeschlagen werden. Diese Frist löscht keine Backups und aktive Task-Logs bleiben erhalten. Erst speichern, Vorschau prüfen und die Bereinigung separat bestätigen; wichtige Logs vorher herunterladen.'],
    'quarantine-retention' => ['Quarantäne aufbewahren', 'Standard: 7 Tage. Betrifft zurückgehaltene Dateien im lokalen Import-Quarantänebereich, nicht fertige Backups. Ältere Dateien können über Laufzeitdateien prüfen zur Bereinigung vorgeschlagen werden. Bei einem Importproblem zuerst zur Diagnose aufbewahren. Eine Änderung der Frist allein löscht nichts; die Bereinigung benötigt eine separate Bestätigung.'],
    'integrity-enabled' => ['Regelmässige Prüfsummenprüfung', 'Standard: aus. Aktiviert regelmässige Hintergrundprüfungen fälliger, abgeschlossener Backups. Die Prüfung liest die Backup-Daten und benötigt Zeit, Laufzeitspeicher und Datenträgerzugriffe; bei aktiven Vorgängen kann sie später stattfinden. Fehlt eine Vergleichsbasis, wird sie zuerst angelegt; bei aktivierter Prüfung kann dies bereits beim Backup-Abschluss geschehen. Erst ein späterer Vergleich erkennt Änderungen, beweist aber keinen erfolgreichen Restore. Einstellung zuerst speichern.'],
    'integrity-interval' => ['Prüfintervall', 'Standard: 7 Tage, erlaubt 1 bis 365. Nur wirksam, wenn regelmässige Prüfsummenprüfungen aktiviert sind. Beschreibt, wann ein Backup nach seiner letzten Prüfung wieder fällig wird, nicht eine garantierte Startzeit. Fällige Backups werden nacheinander geprüft; laufende Vorgänge und Systemstillstand können den Termin verschieben.'],
    'maintenance-preview' => ['Löschvorschau', 'Berechnet anhand der gespeicherten Aufbewahrungsregel, welche Backups bleiben und welche samt zugehörigen Exportarchiven gelöscht würden. Diese Vorschau löscht nichts. Erst die separate Bestätigung führt genau diese Auswahl aus; hat sich der Bestand geändert, ist eine neue Vorschau nötig. Geschützte Backups und die jüngste brauchbare Sicherung bleiben erhalten.'],
    'restore-files' => ['Datei oder Ordner getrennt wiederherstellen', 'Kopiert einen gewählten Pfad aus einem abgeschlossenen Verzeichnis-Backup in einen neuen, eindeutig benannten Unterordner des angegebenen bestehenden Zielverzeichnisses. Vorhandene Dateien werden nicht überschrieben. Das ist keine Systemwiederherstellung; prüfe die Dateien vor einer Übernahme. Diese Dateiansicht steht nicht für Portable Sicherung zur Verfügung. Bei grossen Ordnern kann das Kopieren dauern.'],
    'restore-destination' => ['Restore-Ziel', 'Achtung: / bezeichnet das aktuell laufende System, nicht einen neuen Ordner. Ein Verzeichnis-Restore kann bestehende Dateien im freigegebenen Zielbereich überschreiben und löschen. Für einen Offline-Datenträger dessen bereits vorbereiteten Einhängepfad verwenden. Nur in einer Test- oder Rescue-Umgebung fortfahren; Daten sichern und zuerst die Restore-Vorschau samt ausgeschlossenen Pfaden und Volume-Zuordnungen prüfen.'],
    'restore-volumes' => ['Volume-Zuordnung', 'Ordnet zusätzliche Datenträger aus dem Backup ausdrücklich einem Wiederherstellungsziel zu. source ist der damalige Einhängepfad, destination das vorbereitete Zielverzeichnis. Die JSON-Liste [] enthält keine Zuordnungen; separate Daten-Volumes werden dann nicht wiederhergestellt. Diese Eingabe formatiert, partitioniert oder mountet keine Datenträger. Alle Zuordnungen in der Restore-Vorschau kontrollieren.'],
    'restore-preview' => ['Restore-Vorschau', 'Erstellt den Wiederherstellungsplan für dieses Backup, das eingegebene Ziel und die Volume-Zuordnungen. Zeigt Prüfungen, Einschränkungen und die vorgesehenen Kopieraktionen; bei einem Verzeichnis-Restore auch die vorgesehenen Löschungen im Ziel. Führt den Restore noch nicht aus. Nach jeder Änderung von Ziel oder Zuordnungen erneut erstellen. Ein fehlerfreier Plan ersetzt keinen Restore-Test und beweist keine Bootfähigkeit.'],
    'restore-start' => ['Restore starten', 'Startet nach erfolgreicher Prüfung und den geforderten Bestätigungen die tatsächliche Wiederherstellung. Dateien am Restore-Ziel können überschrieben und bei einem Verzeichnis-Restore im freigegebenen Bereich gelöscht werden. Backup-ID, Ziel und Volume-Zuordnungen sorgfältig prüfen und nur in einer Test- oder Rescue-Umgebung starten. Bei Portable Sicherung ist stattdessen der Offline-Helper erforderlich. Dieser Infobutton allein startet keine Aktion.'],
  );
  die "Unbekannte Aktionshilfe: $key" unless exists $help{$key};
  my ($title, $text) = @{$help{$key}};
  my $id = 'help-' . $key . (defined $instance ? '-' . $instance : '');
  return info_button($text, $id, "Hilfe: $title");
}

sub notice_text {
my ($notice) = @_;
my $message = '';
if ($notice eq 'saved') {
  $message = 'Einstellungen gespeichert.';
} elsif ($notice eq 'backup_started') {
  $message = 'Backup gestartet. Der Live-Status wird unten automatisch aktualisiert.';
} elsif ($notice eq 'backup_stop_requested') {
  $message = 'Backup-Stopp angefordert. HostBackup versucht, die zuvor gestoppten Dienste und Docker-Container wieder zu starten. Bitte den Abschluss im Live-Status kontrollieren.';
} elsif ($notice eq 'backup_deleted') {
  $message = 'Backup gelöscht.';
} elsif ($notice eq 'export_deleted') {
  $message = 'Export-Archiv gelöscht. Das Backup selbst bleibt erhalten.';
} elsif ($notice eq 'backup_imported') {
  $message = 'Backup importiert.';
} elsif ($notice eq 'import_started') {
  $message = 'Import gestartet. Der Live-Status wird unten automatisch aktualisiert.';
} elsif ($notice eq 'import_finished') {
  $message = 'Import abgeschlossen. Die Backup-Liste wurde aktualisiert.';
} elsif ($notice eq 'export_started') {
  $message = 'Export gestartet. Der Live-Status wird unten automatisch aktualisiert.';
} elsif ($notice eq 'export_finished') {
  $message = 'Export abgeschlossen. Das Archiv steht in der Backup-Liste zum Download bereit.';
} elsif ($notice eq 'config_imported') {
  $message = 'Einstellungen importiert. Die Root-Freigabe wurde aus Sicherheitsgründen zurückgesetzt und muss erneut bestätigt werden.';
} elsif ($notice eq 'restore_started') {
  $message = 'Restore gestartet. Der Live-Status wird unten automatisch aktualisiert.';
} elsif ($notice eq 'backup_finished') {
  $message = 'Backup abgeschlossen. Die Backup-Liste wurde aktualisiert.';
} elsif ($notice eq 'restore_finished') {
  $message = 'Restore abgeschlossen.';
} elsif ($notice eq 'repository_initialized') {
  $message = 'Repository eingerichtet. Jetzt die Wiederherstellungsdatei herunterladen und ausserhalb dieses LoxBerry sicher aufbewahren.';
} elsif ($notice eq 'repository_key_confirmed') {
  $message = 'Sichere Aufbewahrung der Wiederherstellungsdatei bestätigt. Vor einem Backup Einstellungen speichern und die Zielprüfung ausführen.';
} elsif ($notice eq 'failure_acknowledged') {
  $message = 'Hinweis zurückgesetzt. Die Fehlerursache wird dadurch nicht behoben. Protokolle, Prüfergebnisse und ausstehende Neustarts von Diensten bleiben erhalten.';
} elsif ($notice eq 'verification_report_deleted') {
  $message = 'Prüfbericht gelöscht. Das Backup, die Vergleichsbasis und persönliche Restore-Testeinträge bleiben erhalten.';
} elsif ($notice eq 'verification_started') {
  $message = 'Integritätsprüfung gestartet. Die gesicherten Daten werden im Hintergrund gelesen. Fortschritt und Ergebnis findest du im Live-Status.';
} elsif ($notice eq 'file_restore_started') {
  $message = 'Wiederherstellung der ausgewählten Dateien gestartet. Bitte den Abschluss im Live-Status kontrollieren.';
} elsif ($notice eq 'task_started') {
  $message = 'Vorgang im Hintergrund gestartet. Fortschritt und Ergebnis findest du im Live-Status.';
}
return $message;
}
my $notice = $q->param('msg') || '';
$message = notice_text($notice);

my $requested_active_task = $q->param('active_task') || '';
if ($requested_active_task =~ /\A(?:backup|restore|export|import|verify)-[A-Za-z0-9._-]+\.log\z/) {
  $active_task = $requested_active_task;
}

if ($action eq 'task-status') {
  my ($status, $out) = run_shell(backend_cmd('task-status', $task, '90'));
  if ($status != 0 && $task =~ /^backup-([A-Za-z0-9._-]+)\.log$/) {
    ($status, $out) = run_shell(backend_cmd('task-status', "backup-$1.launch.log", '80'));
  } elsif ($status != 0 && $task =~ /^restore-([A-Za-z0-9._-]+)\.log$/) {
    ($status, $out) = run_shell(backend_cmd('task-status', "restore-$1.launch.log", '80'));
  }
  print header(-type => 'application/json', -charset => 'utf-8', -status => ($status == 0 ? '200 OK' : '500 Internal Server Error'));
  if ($status == 0) {
    print $out;
  } else {
    my $safe_error = json_bytes({ task => $task, state => 'error', error => $out });
    print $safe_error;
  }
  exit;
}

if ($action eq 'download-config') {
  my ($status, $out) = run_shell(backend_cmd('config'));

  if ($status != 0) {
    print header(-type => 'text/plain', -charset => 'utf-8', -status => '500 Internal Server Error');
    print $out;
    exit;
  }

  print header(
    -type => 'application/json',
    -attachment => 'loxberryhostbackup-settings.json',
  );
  print $out;
  exit;
}

if ($action eq 'download-export' || $action eq 'download-log' || $action eq 'recovery-sheet' || $action eq 'diagnostics') {
  my $identifier = $action eq 'download-log' || $action eq 'diagnostics' ? $task : $backup_id;
  reject_request('400 Bad Request', 'Ungültiger Download-Bezeichner.')
    if length($identifier) && $identifier !~ /^[A-Za-z0-9._-]+$/;
  relay_backend_download($action, (length($identifier) ? ($identifier) : ()));
}

if ($action eq 'csrf-token') {
  json_response({ csrf_token => $csrf_token, expires_at => (int(time() / 3600) + 2) * 3600 });
}

if ($action =~ /\Arepository-(?:status|init|key-export|confirm-key)\z/) {
  if ($action eq 'repository-status') {
    reject_request('405 Method Not Allowed', 'Repository-Status nur lesend abrufen.') unless $q->request_method eq 'GET';
    my ($status, $out) = run_shell(backend_cmd('repository-status'));
    my $public = eval { repository_public_status(decode_json($out)) };
    reject_request('503 Service Unavailable', 'Repository-Status momentan nicht verfügbar. Bestehende Sicherungen und Einstellungen bleiben unverändert.') if $status != 0 || !$public;
    json_response($public);
  }
  reject_request('405 Method Not Allowed', 'Diese Repository-Aktion benötigt eine ausdrückliche POST-Bestätigung.') unless $q->request_method eq 'POST';
  reject_request('403 Forbidden', 'Sitzungsbestätigung abgelaufen. Bitte erneut versuchen.') unless valid_csrf_request();
  my ($config_status, $config_out) = run_shell(backend_cmd('config'));
  my $saved = eval { decode_json($config_out) };
  reject_request('403 Forbidden', 'Zuerst die Root-Freigabe in den Einstellungen bestätigen und speichern.')
    unless $config_status == 0 && ref($saved) eq 'HASH' && JSON::PP::is_bool($saved->{root_permission_ack}) && $saved->{root_permission_ack};
  reject_request('400 Bad Request', 'Bitte bestätigen, dass die Wiederherstellungsdatei ausserhalb dieses LoxBerry sicher aufbewahrt wird.')
    if $action eq 'repository-confirm-key' && ($q->param('recovery_key_saved') || '') ne '1';
  repository_key_download() if $action eq 'repository-key-export';
  my ($status, $out) = run_shell(backend_cmd($action));
  reject_request('409 Conflict', 'Repository-Aktion fehlgeschlagen. Ziel und Repository-Status prüfen. Bestehende Sicherungen wurden nicht durch diese Anfrage freigegeben.') if $status != 0;
  my ($read_status, $read_out) = run_shell(backend_cmd('repository-status'));
  my $public = eval { repository_public_status(decode_json($read_out)) };
  reject_request('503 Service Unavailable', 'Die Aktion wurde ausgeführt, der aktuelle Repository-Status konnte jedoch nicht gelesen werden. Bitte Status aktualisieren, bevor du die Aktion wiederholst.') if $read_status != 0 || !$public;
  my $notice = $action eq 'repository-init' ? 'Repository eingerichtet. Jetzt die Wiederherstellungsdatei herunterladen und ausserhalb dieses LoxBerry sicher aufbewahren.' : 'Aufbewahrung der Wiederherstellungsdatei bestätigt. Vor dem Backup die gespeicherten Einstellungen und die Zielprüfung kontrollieren.';
  json_response({ ok => JSON::PP::true, data => $public, message => $notice }) if $ajax_request;
  redirect_with(msg => ($action eq 'repository-init' ? 'repository_initialized' : 'repository_key_confirmed'));
}

if ($action eq 'restore-plan') {
  reject_request('400 Bad Request', 'Ungültige Backup-ID.') unless $backup_id =~ /^[A-Za-z0-9._-]+$/;
  my ($status, $out, $binding) = reviewed_restore_plan($backup_id, scalar($q->param('destination')) // '/', scalar($q->param('volume_map')) || '[]');
  reject_request($status == 5 ? '409 Conflict' : '400 Bad Request', $out || 'Restore-Vorschau fehlgeschlagen.') if $status != 0;
  json_response({ ok => JSON::PP::true, text => $out, preview_binding => $binding });
}

if ($action eq 'acknowledge-failure') {
  reject_request('405 Method Not Allowed', 'Hinweise nur durch eine ausdrückliche POST-Bestätigung zurücksetzen.') unless $q->request_method eq 'POST';
  reject_request('403 Forbidden', 'Sitzungsbestätigung abgelaufen. Bitte erneut versuchen.') unless valid_csrf_request();
  my $token = $q->param('failure_token') || '';
  reject_request('400 Bad Request', 'Ungültige Fehlerbestätigung.') unless $token =~ /\A[a-f0-9]{64}\z/;
  my ($status, $out) = run_shell(backend_cmd('acknowledge-failure', $token));
  reject_request('409 Conflict', 'Der Fehlerhinweis hat sich geändert. Bitte die aktuelle Meldung prüfen.') if $status == 19;
  my $result = eval { decode_json($out) };
  reject_request('500 Internal Server Error', 'Der Hinweis konnte nicht zurückgesetzt werden. Protokolle und Wiederanläufe bleiben unverändert.')
    unless $status == 0 && ref($result) eq 'HASH' && $result->{ok} && ($result->{failure_token} || '') eq $token;
  json_response({ ok => JSON::PP::true, failure_token => $token, message => 'Hinweis zurückgesetzt. Die Fehlerursache wird dadurch nicht behoben. Protokolle, Prüfergebnisse und ausstehende Neustarts von Diensten bleiben erhalten.' }) if $ajax_request;
  redirect_with(msg => 'failure_acknowledged');
}

if ($action eq 'delete-verification-report') {
  reject_request('405 Method Not Allowed', 'Ein Prüfbericht kann nur durch eine bestätigte POST-Anfrage gelöscht werden.') unless $q->request_method eq 'POST';
  reject_request('403 Forbidden', 'Bitte zuerst am LoxBerry anmelden.') unless length($ENV{REMOTE_USER} // '');
  reject_request('403 Forbidden', 'Sitzungsbestätigung abgelaufen. Bitte erneut versuchen.') unless valid_csrf_request();
  reject_request('400 Bad Request', 'Bitte das Löschen dieses Prüfberichts ausdrücklich bestätigen.') unless ($q->param('confirm_delete_report') // '') eq '1';
  my $token = $q->param('report_token') // '';
  reject_request('400 Bad Request', 'Ungültige Backup-ID oder ungültiger Berichtsstand.')
    unless $backup_id =~ /\A[A-Za-z0-9_-][A-Za-z0-9._-]{0,254}\z/ && index($backup_id, '..') < 0 && $token =~ /\A[a-f0-9]{64}\z/;
  my ($status, $out) = run_shell(backend_cmd('delete-verification-report', $backup_id, $token));
  reject_request('409 Conflict', 'Ein anderer Vorgang ist aktiv. Bitte nach seinem Abschluss den Prüfbericht erneut öffnen.') if $status == 5;
  reject_request('409 Conflict', 'Dieser Berichtsstand ist nicht mehr aktuell oder nicht mehr vorhanden. Bitte den Prüfbericht erneut öffnen.') if $status == 19;
  reject_request('409 Conflict', 'Das gespeicherte Backup-Ziel ist nicht verfügbar oder wurde geändert. Bitte Ziel und Einbindung prüfen.') if $status == 14;
  my $result = !$status && eval { decode_json($out) };
  reject_request('500 Internal Server Error', 'Das Löschen des Prüfberichts konnte nicht bestätigt werden. Bitte den Bericht erneut öffnen und seinen Stand prüfen.')
    unless ref($result) eq 'HASH' && JSON::PP::is_bool($result->{ok}) && $result->{ok}
      && JSON::PP::is_bool($result->{report_deleted}) && $result->{report_deleted} && ($result->{backup_id} // '') eq $backup_id;
  json_response({ ok => JSON::PP::true, deleted => JSON::PP::true, backup_id => $backup_id, report_token => $token,
    message => notice_text('verification_report_deleted') }) if $ajax_request;
  redirect_with(msg => 'verification_report_deleted');
}

if ($action =~ /^(?:task-overview|source-info|backup-preview|storage-info|verification-report|inspect-backup|runtime-cleanup-preview)$/) {
  my @args = ($action);
  if ($action eq 'verification-report' || $action eq 'inspect-backup') {
    reject_request('400 Bad Request', 'Ungültige Backup-ID.') unless $backup_id =~ /^[A-Za-z0-9._-]+$/;
    push @args, $backup_id;
  }
  my ($status, $out) = run_shell(backend_cmd(@args));
  my $data = eval { decode_json($out) };
  # Missing selected mounts are an actionable report, not a broken endpoint.
  # Preserve the inventory so the user can correct an old selection safely.
  json_response($data) if $action eq 'source-info' && ref($data) eq 'HASH' && ref($data->{volumes}) eq 'ARRAY';
  reject_request($status == 5 ? '409 Conflict' : '500 Internal Server Error', $out || 'Die Daten konnten nicht geladen werden.') if $status != 0 || !$data;
  json_response($data);
}

if ($q->request_method eq 'POST') {
  if (!valid_csrf_request()) {
    reject_request('403 Forbidden', 'Sitzungsbestätigung abgelaufen. Die Eingaben bleiben erhalten; bitte erneut versuchen.') if $ajax_request;
    $error = 'Die Sitzungsbestätigung ist abgelaufen. Die Eingaben bleiben erhalten; bitte erneut speichern.';
  }

  if ($error) {
    # Render a fresh token without discarding a submitted settings draft.
  }
  elsif ($action =~ /^(?:protect-backup|verify-backup|record-restore-test|restore-files|maintenance-config|maintenance-preview|maintenance-run|runtime-cleanup-run|recover-services)$/) {
    my @args = ($action);
    if ($action eq 'maintenance-config') {
      my $policy = $q->param('policy_json');
      if (!defined $policy) {
        my %values = (retention_mode => ($q->param('retention_mode') || 'count'), integrity_enabled => ($q->param('integrity_enabled') ? JSON::PP::true : JSON::PP::false));
        for my $key (qw(keep_daily keep_weekly keep_monthly log_retention_days quarantine_retention_days integrity_interval_days)) {
          my $value = $q->param($key) // '';
          $error = 'Bitte die Wartungseinstellungen vollständig mit gültigen Zahlen ausfüllen.' unless $value =~ /^\d+$/;
          $values{$key} = 0 + $value if $value =~ /^\d+$/;
        }
        $policy = encode_json(\%values);
      }
      push @args, $policy;
    } elsif ($action eq 'maintenance-run' || $action eq 'runtime-cleanup-run') {
      push @args, $q->param('preview_digest') || '';
    } elsif ($action ne 'maintenance-preview' && $action ne 'recover-services') {
      my $id = $q->param('backup_id') || '';
      if ($id !~ /^[A-Za-z0-9._-]+$/) {
        $error = 'Ungültige Backup-ID.';
      } else {
        push @args, $id;
        push @args, ($q->param('protected') ? 'true' : 'false') if $action eq 'protect-backup';
        push @args, ($q->param('path') || ''), ($q->param('destination') || '') if $action eq 'restore-files';
        if ($action eq 'record-restore-test') {
          my $result = $q->param('result') || '';
          my $tested_at = $q->param('tested_at') || '';
          my $note = $q->param('note') || '';
          if ($tested_at =~ /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/) {
            # Native-form fallback: datetime-local uses the LoxBerry timezone.
            # JavaScript submits an explicit UTC instant from the browser zone.
            my ($year, $month, $day, $hour, $minute, $second) = ($1, $2, $3, $4, $5, $6 || 0);
            my $epoch = eval { timelocal($second, $minute, $hour, $day, $month - 1, $year) };
            if (!defined $epoch || strftime('%Y-%m-%dT%H:%M', localtime($epoch)) ne substr($tested_at, 0, 16)) {
              $error = 'Der Testzeitpunkt ist in der lokalen Zeitzone nicht gültig.';
            } else {
              $tested_at = strftime('%Y-%m-%dT%H:%M:%SZ', gmtime($epoch));
            }
          }
          $error = 'Bitte Ergebnis, Testzeitpunkt und höchstens 2000 Zeichen Notiz angeben.'
            unless $result =~ /^(?:passed|failed)$/ && length($tested_at) && length($tested_at) <= 40 && length($note) <= 2000;
          push @args, $result, $tested_at, $note;
        }
      }
    }
    if (!$error) {
      my ($status, $out) = run_shell(backend_cmd(@args));
      if ($status != 0) {
        $error = escapeHTML($out);
      } elsif ($action eq 'verify-backup' || $action eq 'restore-files') {
        my ($new_task) = $out =~ /^([A-Za-z0-9._-]+\.log)\s*$/m;
        redirect_with(msg => ($action eq 'verify-backup' ? 'verification_started' : 'file_restore_started'), active_task => ($new_task || ''));
      } elsif ($ajax_request) {
        my $data = eval { decode_json($out) };
        my %messages = (
          'maintenance-config' => 'Einstellungen für Aufbewahrung und Integritätsprüfung gespeichert.',
          'maintenance-preview' => 'Löschvorschau erstellt. Es wurde noch nichts gelöscht.',
          'maintenance-run' => 'Aufbewahrungsbereinigung abgeschlossen. Die ausgeführten Schritte stehen im Ergebnis.',
          'runtime-cleanup-run' => 'Bereinigung der ausgewählten Laufzeitdateien abgeschlossen.',
          'protect-backup' => ($q->param('protected') ? 'Löschschutz für dieses Backup aktiviert.' : 'Löschschutz aufgehoben. Das Backup wurde nicht gelöscht.'),
          'record-restore-test' => 'Dein persönlicher Testeintrag wurde gespeichert. Das Plugin hat dabei keinen Restore durchgeführt.',
        );
        json_response({ ok => JSON::PP::true, data => $data, message => ($action eq 'recover-services' ? "Wiederanlaufprüfung beendet. Bitte die folgenden Meldungen zum Zustand der Dienste beachten:\n$out" : ($messages{$action} || 'Aktion abgeschlossen.')) });
      } else {
        $message = 'Aktion abgeschlossen.';
        if ($action eq 'maintenance-preview') {
          my $preview = eval { decode_json($out) };
          $message = '<strong>Löschvorschau – noch nichts gelöscht:</strong><pre>' . escapeHTML($out) . '</pre>';
          if ($preview && ($preview->{preview_digest} || '') =~ /^[a-f0-9]{64}$/) {
            my $digest = escapeHTML($preview->{preview_digest});
            my $native_csrf = csrf_field();
            $message .= qq{<form data-ajax="false" method="post">$native_csrf<input type="hidden" name="action" value="maintenance-run"><input type="hidden" name="preview_digest" value="$digest"><button type="submit" class="danger">Genau diese Löschvorschau ausführen</button></form>};
          }
        }
      }
    }
  }
  elsif ($action eq 'import-config') {

    my $upload = $q->upload('settings_file');

    if (!$upload) {
      $error = 'Keine Einstellungsdatei ausgewählt.';
    } else {
      binmode $upload;
      my $settings_json = eval { read_upload_limited($upload, $MAX_CONFIG_UPLOAD) };
      if ($@) {
        $error = escapeHTML($@);
        $settings_json = '';
      }
        my $imported = eval { decode_json($settings_json) };

      if (!$imported || ref($imported) ne 'HASH') {
        $error ||= 'Einstellungsdatei konnte nicht gelesen werden. Erwartet wird eine JSON-Datei aus diesem Plugin.';
      } else {
        my $backup_root = $imported->{backup_root} || '';
        my $excludes = ref($imported->{rsync_extra_excludes}) eq 'ARRAY' ? join("\n", @{$imported->{rsync_extra_excludes}}) : '';
        my $stop_docker = bool_arg($imported->{stop_docker_before_backup});
        my $create_export = bool_arg($imported->{create_export_after_backup});
        my $keep_backups = $imported->{keep_backups} || '10';
        my $schedule_enabled = bool_arg($imported->{schedule_enabled});
        my $schedule_mode = $imported->{schedule_mode} || 'daily';
        my $schedule_time = $imported->{schedule_time} || '02:00';
        my $schedule_weekdays = array_csv($imported->{schedule_weekdays}, $imported->{schedule_weekday} || '0');
        my $schedule_monthdays = array_csv($imported->{schedule_monthdays}, $imported->{schedule_monthday} || '1');
        my $schedule_months = array_csv($imported->{schedule_months}, '*');
        my @weekdays = split /,/, $schedule_weekdays;
        my @monthdays = split /,/, $schedule_monthdays;
        my $pre_hook = $imported->{pre_backup_hook} || '';
        my $post_hook = $imported->{post_backup_hook} || '';
        my $root_permission_ack = 'false';
        my $backup_mode = $imported->{backup_mode} || 'full';
        my $metadata_mode = $imported->{metadata_mode} || 'native-strict';
        my $stop_targets = eval { stop_targets_csv($imported->{stop_targets}) };
        $error = escapeHTML($@) if $@;
        my $mail_notify_enabled = bool_arg($imported->{mail_notify_enabled});
        my $mail_notify_to = $imported->{mail_notify_to} || '';
        my $mail_notify_success = exists $imported->{mail_notify_success} ? bool_arg($imported->{mail_notify_success}) : 'true';
        my $mail_notify_failure = exists $imported->{mail_notify_failure} ? bool_arg($imported->{mail_notify_failure}) : 'true';
        my $mail_notify_stopped = exists $imported->{mail_notify_stopped} ? bool_arg($imported->{mail_notify_stopped}) : 'true';
        my $mail_notify_restore = exists $imported->{mail_notify_restore} ? bool_arg($imported->{mail_notify_restore}) : 'true';
        my $sources = eval { source_selection_json(encode_json(exists $imported->{source_selection} ? $imported->{source_selection} : { policy => 'legacy', overrides => {} })) };
        $error = escapeHTML($@) if $@;
        my $runtime_logs = eval { runtime_logs_import_arg($imported) };
        $error = escapeHTML($@) if $@;

        my ($status, $out) = $error ? (1, $error) : run_shell(
          backend_cmd(
            'save-config',
            $backup_root,
            $excludes,
            $stop_docker,
            $create_export,
            $keep_backups,
            $schedule_enabled,
            $schedule_mode,
            $schedule_time,
            $weekdays[0] || '0',
            $monthdays[0] || '1',
            $schedule_months,
            $schedule_weekdays,
            $schedule_monthdays,
            $pre_hook,
            $post_hook,
            $root_permission_ack,
            $backup_mode,
            $stop_targets,
            $mail_notify_enabled,
            $mail_notify_to,
            $mail_notify_success,
            $mail_notify_failure,
            $mail_notify_stopped,
            $mail_notify_restore,
            $metadata_mode,
            $sources,
            $runtime_logs
          )
        );

        if ($status == 0) {
          redirect_with(msg => 'config_imported');
        } else {
          $error = escapeHTML($out);
        }
      }
    }
  }

  elsif ($action eq 'save-config') {

    my $backup_root = $q->param('backup_root') || '';
    my $backup_mode = $q->param('backup_mode') || 'full';
    my $metadata_mode = $q->param('metadata_mode') || 'native-strict';
    my $keep_backups = $q->param('keep_backups') || '10';
    my @source_args = ('');
    if (defined $q->param('source_selection_json')) {
      my $sources = eval { source_selection_json(scalar $q->param('source_selection_json')) };
      if ($@) { $error = $@; } else { @source_args = ($sources); }
    }

    my $schedule_enabled = $q->param('schedule_enabled') ? 'true' : 'false';
    my $schedule_mode = $q->param('schedule_mode') || 'daily';
    my $schedule_time = $q->param('schedule_time') || '02:00';
    my @schedule_weekdays = $q->param('schedule_weekdays');
    $error = 'Bitte mindestens einen Wochentag auswählen.' if $schedule_enabled eq 'true' && $schedule_mode eq 'weekly' && !@schedule_weekdays;
    @schedule_weekdays = ('0') unless @schedule_weekdays;
    my $schedule_weekdays = join(',', @schedule_weekdays);
    my @schedule_monthdays = $q->param('schedule_monthdays');
    $error = 'Bitte mindestens einen Monatstag auswählen.' if $schedule_enabled eq 'true' && $schedule_mode eq 'monthly' && !@schedule_monthdays;
    @schedule_monthdays = ('1') unless @schedule_monthdays;
    my $schedule_monthdays = join(',', @schedule_monthdays);
    my @schedule_months = $q->param('schedule_months');
    $error = 'Bitte mindestens einen Monat auswählen.' if $schedule_enabled eq 'true' && $schedule_mode eq 'monthly' && !@schedule_months;
    @schedule_months = ('*') unless @schedule_months;
    my $schedule_months = join(',', @schedule_months);

    my $pre_hook = $q->param('pre_backup_hook') || '';
    my $post_hook = $q->param('post_backup_hook') || '';
    my $excludes = $q->param('rsync_extra_excludes') || '';

    my $stop_docker = $q->param('stop_docker_before_backup') ? 'true' : 'false';
    my $create_export = $q->param('create_export_after_backup') ? 'true' : 'false';
    my $mail_notify_enabled = $q->param('mail_notify_enabled') ? 'true' : 'false';
    my $mail_notify_to = $q->param('mail_notify_to') || '';
    my $mail_notify_success = $q->param('mail_notify_success') ? 'true' : 'false';
    my $mail_notify_failure = $q->param('mail_notify_failure') ? 'true' : 'false';
    my $mail_notify_stopped = $q->param('mail_notify_stopped') ? 'true' : 'false';
    my $mail_notify_restore = $q->param('mail_notify_restore') ? 'true' : 'false';

    my $root_permission_ack = $q->param('root_permission_ack') ? 'true' : 'false';
    $error ||= portable_settings_error($metadata_mode, $backup_mode, $create_export, $backup_root);
    my $stop_targets = '';

    if ($q->param('stop_targets_loaded')) {
      my @stop_targets = $q->param('stop_targets');
      $stop_targets = eval { stop_targets_csv(\@stop_targets) };
      $error ||= escapeHTML($@) if $@;
    } else {
      my ($current_status, $current_json) = run_shell(backend_cmd('config'));
      if ($current_status == 0) {
        $stop_targets = eval {
          my $current = decode_json($current_json);
          die "Die gespeicherte Dienstauswahl konnte nicht gelesen werden.\n" unless ref($current) eq 'HASH';
          stop_targets_csv($current->{stop_targets});
        };
        $error ||= escapeHTML($@) if $@;
      } else {
        $error ||= escapeHTML($current_json || 'Die gespeicherte Dienstauswahl konnte nicht gelesen werden.');
      }
    }

    my ($status, $out) = $error ? (1, $error) : run_shell(
      backend_cmd(
        'save-config',
        $backup_root,
        $excludes,
        $stop_docker,
        $create_export,
        $keep_backups,
        $schedule_enabled,
        $schedule_mode,
        $schedule_time,
        $schedule_weekdays[0] || '0',
        $schedule_monthdays[0] || '1',
        $schedule_months,
        $schedule_weekdays,
        $schedule_monthdays,
        $pre_hook,
        $post_hook,
        $root_permission_ack,
        $backup_mode,
        $stop_targets,
        $mail_notify_enabled,
        $mail_notify_to,
        $mail_notify_success,
        $mail_notify_failure,
        $mail_notify_stopped,
        $mail_notify_restore,
        $metadata_mode,
        @source_args,
        (defined $q->param('runtime_logs_present') ? ($q->param('include_runtime_logs') ? 'true' : 'false') : '')
      )
    );

    if ($status == 0) {
      redirect_with(msg => 'saved');
    } else {
      $error = escapeHTML($out);
    }
  }

  elsif ($action eq 'backup') {
    my $accept_warnings = $q->param('accept_preflight_warnings') ? 'accept-warnings' : '';
    my ($check_status, $check_out) = run_shell(backend_cmd('preflight-backup'));
    my $check = eval { decode_json($check_out) };
    $check = undef unless ref($check) eq 'HASH';
    $preflight_result = $check;
    if ($check_status != 0 || !$check || (($check->{status} || '') eq 'error')) {
      $error = $check ? 'Backup nicht gestartet: Die Vorprüfung ist fehlgeschlagen. Bitte die Prüfdetails beachten.' : escapeHTML($check_out || 'Backup-Vorprüfung fehlgeschlagen.');
    } elsif (($check->{status} || '') eq 'warning' && $accept_warnings ne 'accept-warnings') {
      my $warnings = ref($check->{warnings}) eq 'ARRAY' ? join("\n", @{$check->{warnings}}) : 'Preflight meldet Warnungen.';
      $preflight_warning = escapeHTML($warnings);
    } else {
      my ($status, $out) = run_shell(backend_cmd('start', '', $accept_warnings));
      if ($status == 0) {
        my ($started_id) = $out =~ /([A-Za-z0-9._-]+)/;
        if ($started_id) {
          $active_task = "backup-$started_id.log";
          redirect_with(msg => 'backup_started', active_task => $active_task);
        }
        redirect_with(msg => 'backup_started');
      } else {
        $error = escapeHTML($out);
      }
    }
  }

  elsif ($action eq 'stop-backup') {

    my $stop_task = $q->param('task') || '';
    my ($stop_id) = $stop_task =~ /^backup-([A-Za-z0-9._-]+)\.log$/;

    if (!$stop_id) {
      $error = 'Ungültiger Backup-Task.';
    } else {
      my ($status, $out) = run_shell(backend_cmd('stop', $stop_id));

      if ($status == 0) {
        redirect_with(msg => 'backup_stop_requested', active_task => $stop_task);
      } else {
        $error = escapeHTML($out);
      }
    }
  }

  elsif ($action eq 'delete-backup') {

    my $delete_id = $q->param('backup_id') || '';

    if ($delete_id !~ /^[A-Za-z0-9._-]+$/) {
      $error = 'Ungültige Backup-ID.';
    } else {
      my ($status, $out) = run_shell(backend_cmd('delete', $delete_id));

      if ($status == 0) {
        redirect_with(msg => 'backup_deleted');
      } else {
        $error = escapeHTML($out);
      }
    }
  }

  elsif ($action eq 'delete-export') {

    my $delete_export_id = $q->param('backup_id') || '';

    if ($delete_export_id !~ /^[A-Za-z0-9._-]+$/) {
      $error = 'Ungültige Backup-ID.';
    } else {
      my ($status, $out) = run_shell(backend_cmd('delete-export', $delete_export_id));

      if ($status == 0) {
        redirect_with(msg => 'export_deleted');
      } else {
        $error = escapeHTML($out);
      }
    }
  }

  elsif ($action eq 'start-export') {

    my $export_id = $q->param('backup_id') || '';

    if ($export_id !~ /^[A-Za-z0-9._-]+$/) {
      $error = 'Ungültige Backup-ID.';
    } else {
      my ($status, $out) = run_shell(backend_cmd('start-export', $export_id));

      if ($status == 0) {
        my ($task_id) = $out =~ m{^([A-Za-z0-9._-]+\.log)\s*$}m;
        $task_id ||= "export-$export_id.log";
        redirect_with(msg => 'export_started', active_task => $task_id);
      } else {
        $error = escapeHTML($out);
      }
    }
  }

  elsif ($action eq 'import') {

    my $upload = $q->upload('backup_archive');

    if (!$upload) {
      $error = 'Keine Backup-Datei ausgewählt.';
    } else {
      my $import_dir = "$datadir/imports";
      if (-l $import_dir) {
        $error = 'Das Import-Verzeichnis ist unsicher und darf kein symbolischer Link sein.';
      } else {
        make_path($import_dir, { mode => 0700 }) unless -d $import_dir;
        chmod 0700, $import_dir;
        $error = 'Das Import-Verzeichnis konnte nicht sicher angelegt werden.' unless -d $import_dir && !-l $import_dir;
      }
      if (!$error) {
      my $original_name = basename($q->param('backup_archive') || 'backup.tar.gz');
      $original_name =~ s/[^A-Za-z0-9._-]+/_/g;
      $original_name = 'backup.tar.gz' unless length $original_name;
      my ($fh, $tmpfile) = tempfile('hostbackup-import-XXXXXX-', SUFFIX => "-$original_name", DIR => $import_dir, UNLINK => 0);
      binmode $upload;
      binmode $fh;
      chmod 0600, $tmpfile;

      my $declared_length = $ENV{CONTENT_LENGTH} || 0;
      my $available = available_bytes($import_dir);
      my $reserve = 512 * 1024 * 1024;
      if ($declared_length =~ /^\d+$/ && $declared_length > $MAX_BACKUP_UPLOAD) {
        $error = 'Die Backup-Datei ist grösser als das erlaubte Upload-Limit.';
      } elsif ($available && $available <= $reserve) {
        $error = 'Für den Backup-Upload ist nicht genügend freier Speicher verfügbar.';
      } else {
        my $total = 0;
        my $buffer;
        while (!$error) {
          my $count = read($upload, $buffer, 1024 * 1024);
          if (!defined $count) {
            $error = 'Backup-Upload konnte nicht gelesen werden.';
            last;
          }
          last if $count == 0;
          $total += $count;
          if ($total > $MAX_BACKUP_UPLOAD || ($available && $total + $reserve > $available)) {
            $error = 'Der Backup-Upload überschreitet das Grössenlimit oder den verfügbaren Speicherplatz.';
            last;
          }
          my $offset = 0;
          while ($offset < $count) {
            my $written = syswrite($fh, $buffer, $count - $offset, $offset);
            if (!defined $written || $written == 0) {
              $error = 'Backup-Upload konnte nicht vollständig gespeichert werden.';
              last;
            }
            $offset += $written;
          }
        }
      }

      if (!close $fh) {
        $error ||= 'Backup-Upload konnte nicht abgeschlossen werden.';
      }

      if ($error) {
        unlink $tmpfile;
      } else {
        my ($status, $out) = run_shell(backend_cmd('start-import', $tmpfile));

        if ($status == 0) {
          my ($task_id) = $out =~ m{^([A-Za-z0-9._-]+\.log)\s*$}m;
          $task_id ||= '';
          redirect_with(msg => 'import_started', active_task => $task_id);
        } else {
          unlink $tmpfile;
          $error = escapeHTML($out);
        }
      }
      }
    }
  }

  elsif ($action eq 'restore-backup') {

    my $restore_backup_id = $q->param('backup_id') || '';
    my $confirm_restore = $q->param('confirm_restore') ? 1 : 0;
    my $restore_challenge = $q->param('restore_challenge') || '';
    my $confirm_degraded = $q->param('confirm_degraded') ? 'confirm-degraded' : '';
    my $destination = $q->param('restore_destination') // '';
    my $volume_map = $q->param('restore_volume_map') || '[]';
    ($restore_id, $restore_destination, $restore_map) = ($restore_backup_id, $destination, $volume_map);

    if ($restore_backup_id !~ /^[A-Za-z0-9._-]+$/) {
      $error = 'Ungültige Backup-ID.';
    } elsif ($q->param('restore_preview_only')) {
      # Ordinary HTML submission without JavaScript: display a plan, never start.
      my ($status, $text, $binding) = reviewed_restore_plan($restore_backup_id, $destination, $volume_map);
      if ($status) { $error = escapeHTML($text); }
      else { ($shown_plan, $shown_binding) = ($text, $binding); }
    } elsif ($destination !~ m{\A/} || ($q->param('preview_binding') // '') !~ /\A[a-f0-9]{64}\z/ || !constant_time_equal(scalar($q->param('preview_binding')), restore_binding(restore_source_root(), $restore_backup_id, $destination, $volume_map))) {
      $error = 'Bitte für dieses Backup, Ziel und diese Volume-Zuordnung zuerst eine aktuelle Restore-Vorschau erstellen.';
    } elsif (!$confirm_restore) {
      $error = 'Restore muss ausdrücklich bestätigt werden.';
    } elsif ($restore_challenge ne $restore_backup_id) {
      $error = 'Zur Bestätigung muss die vollständige Backup-ID eingegeben werden.';
    } else {
      my ($check_status, $check_out) = run_shell(backend_cmd('preflight-restore', $restore_backup_id));
      my $check = $check_status == 0 ? eval { decode_json($check_out) } : undef;

      if ($check_status != 0 || !$check || (($check->{status} || '') eq 'error')) {
        $error = escapeHTML($check_out || 'Restore-Check fehlgeschlagen.');
      } elsif ($check->{requires_offline_restore}) {
        $error = 'Portable Sicherung kann nicht aus der Weboberfläche wiederhergestellt werden. Bitte Rescue-/Offline-Helper verwenden.';
      } elsif ($check->{requires_degraded_confirmation} && $confirm_degraded ne 'confirm-degraded') {
        $error = 'Vor dem Restore muss der Hinweis zu den bewusst ausgelassenen Metadaten bestätigt werden.';
      } else {
        my ($status, $out) = run_shell(backend_cmd('start-restore', $restore_backup_id, $confirm_degraded, $destination, $volume_map));

        if ($status == 0) {
          redirect_with(msg => 'restore_started', active_task => "restore-$restore_backup_id.log");
        } else {
          $error = escapeHTML($out);
        }
      }
    }
  }
  if ($ajax_request) {
    json_response({ ok => JSON::PP::false, error => $error, ($preflight_result ? (preflight => $preflight_result, metadata_probe => $preflight_result->{metadata_probe}) : ()) }, '400 Bad Request') if $error;
    json_response({ ok => JSON::PP::false, warning => $preflight_warning, requires_confirmation => JSON::PP::true }) if $preflight_warning;
    json_response({ ok => JSON::PP::true, message => 'Aktion abgeschlossen.' });
  }
}

my ($config_status, $config_json) = run_shell(backend_cmd('config'));

my $config = {};
my $config_loaded = 0;

if ($config_status == 0) {
  my $decoded = eval { decode_json($config_json) };
  if ($decoded && ref($decoded) eq 'HASH') {
    $config = $decoded;
    $config_loaded = 1;
  } else {
    $error ||= 'Die Plugin-Konfiguration ist beschädigt und wurde nicht mit Standardwerten überschrieben.';
  }
} else {
  $error ||= escapeHTML($config_json || 'Die Plugin-Konfiguration konnte nicht geladen werden.');
}

if ($action eq 'save-config' && $error && $config_loaded) {
  $pending_settings = 1;
  for my $name (qw(backup_root backup_mode metadata_mode keep_backups schedule_mode schedule_time pre_backup_hook post_backup_hook mail_notify_to)) {
    $config->{$name} = $q->param($name) // '';
  }
  for my $name (qw(schedule_enabled root_permission_ack create_export_after_backup mail_notify_enabled mail_notify_success mail_notify_failure mail_notify_stopped mail_notify_restore stop_docker_before_backup)) {
    $config->{$name} = $q->param($name) ? JSON::PP::true : JSON::PP::false;
  }
  for my $name (qw(schedule_weekdays schedule_monthdays schedule_months)) {
    my @values = $q->param($name);
    $config->{$name} = \@values;
  }
  $config->{rsync_extra_excludes} = [split /\r?\n/, ($q->param('rsync_extra_excludes') || '')];
  $config->{include_runtime_logs} = $q->param('include_runtime_logs') ? JSON::PP::true : JSON::PP::false
    if defined $q->param('runtime_logs_present');
  if (defined $q->param('source_selection_json')) {
    my $sources = eval { source_selection_json(scalar $q->param('source_selection_json')) };
    $config->{source_selection} = decode_json($sources) if defined $sources && !$@;
  }
  if ($q->param('stop_targets_loaded')) {
    my @targets = grep { valid_stop_target_value($_) } $q->param('stop_targets');
    $config->{stop_targets} = [map { my ($type, $name) = split /:/, $_, 2; { type => $type, name => $name } } @targets];
  }
}
if ($action eq 'maintenance-config' && $error && $config_loaded) {
  $pending_settings = 1;
  for my $name (qw(retention_mode keep_daily keep_weekly keep_monthly log_retention_days quarantine_retention_days integrity_interval_days)) {
    $config->{$name} = $q->param($name) // $config->{$name};
  }
  $config->{integrity_enabled} = $q->param('integrity_enabled') ? JSON::PP::true : JSON::PP::false;
}

if ($restore_id !~ /^[A-Za-z0-9._-]+$/) {
  $restore_id = '';
}

if ($browse_id !~ /^[A-Za-z0-9._-]+$/) {
  $browse_id = '';
}

if ($browse_path =~ m{(^/|(^|/)\.\.(/|$))}) {
  $browse_path = '';
}

my $restore_check = undef;
my $restore_plan = '';
my $restore_error = '';

if ($restore_id) {
  my ($check_status, $check_json) = run_shell(backend_cmd('preflight-restore', $restore_id));
  if ($check_status == 0) {
    $restore_check = eval { decode_json($check_json) };
  } else {
    $restore_error = escapeHTML($check_json);
  }

  $restore_plan = $shown_plan;
}

my $browse_data = undef;
my $browse_error = '';

if ($browse_id) {
  my ($browse_status, $browse_json) = run_shell(backend_cmd('browse', $browse_id, $browse_path));
  if ($browse_status == 0) {
    $browse_data = eval { decode_json($browse_json) };
  } else {
    $browse_error = escapeHTML($browse_json);
  }
}

my $cfg_backup_root = escapeHTML($config->{backup_root} || '');
my $cfg_source_selection = escapeHTML(JSON::PP->new->canonical->encode($config->{source_selection} || { policy => 'legacy', overrides => {} }));
my $cfg_backup_mode = $config->{backup_mode} || 'full';
my $cfg_metadata_mode = $config->{metadata_mode} || 'native-strict';
$cfg_metadata_mode = 'native-strict' unless $cfg_metadata_mode =~ /^(?:native-strict|network-compatible|fake-super|portable-archive)$/;
my $cfg_keep = escapeHTML($config->{keep_backups} || '10');
my %maintenance_defaults = (keep_daily => 7, keep_weekly => 4, keep_monthly => 6, log_retention_days => 30, quarantine_retention_days => 7, integrity_interval_days => 7);
my %maintenance_values = map { $_ => escapeHTML(defined $config->{$_} ? $config->{$_} : $maintenance_defaults{$_}) } keys %maintenance_defaults;
my $retention_count_selected = ($config->{retention_mode} || 'count') eq 'count' ? ' selected' : '';
my $retention_gfs_selected = ($config->{retention_mode} || '') eq 'gfs' ? ' selected' : '';
my $integrity_checked = checked_attr($config->{integrity_enabled});
my $cfg_pre_hook = escapeHTML($config->{pre_backup_hook} || '');
my $cfg_post_hook = escapeHTML($config->{post_backup_hook} || '');
my $cfg_excludes = escapeHTML(join "\n", @{$config->{rsync_extra_excludes} || []});

my $cfg_create_export = checked_attr($config->{create_export_after_backup});
my $cfg_include_runtime_logs = checked_attr($config->{include_runtime_logs});
my $cfg_mail_notify_enabled = checked_attr($config->{mail_notify_enabled});
my $cfg_mail_notify_to = escapeHTML($config->{mail_notify_to} || '');
my $cfg_mail_notify_success = checked_attr(exists $config->{mail_notify_success} ? $config->{mail_notify_success} : 1);
my $cfg_mail_notify_failure = checked_attr(exists $config->{mail_notify_failure} ? $config->{mail_notify_failure} : 1);
my $cfg_mail_notify_stopped = checked_attr(exists $config->{mail_notify_stopped} ? $config->{mail_notify_stopped} : 1);
my $cfg_mail_notify_restore = checked_attr(exists $config->{mail_notify_restore} ? $config->{mail_notify_restore} : 1);
my $cfg_schedule_enabled = checked_attr($config->{schedule_enabled});
my $cfg_root_permission_ack = checked_attr($config->{root_permission_ack});

my $cfg_schedule_time = escapeHTML($config->{schedule_time} || '02:00');
my $active_task_attr = escapeHTML($active_task);
my $native_task_info = length($active_task_attr)
  ? qq{<noscript><p>Ausgewählter Vorgang: <code>$active_task_attr</code>. Für die laufende Statusanzeige bitte JavaScript aktivieren.</p></noscript>}
  : '';
my $config_action_disabled = $config_loaded ? '' : ' disabled aria-disabled="true"';

my $cfg_mode = $config->{schedule_mode} || 'daily';

my $daily_checked = $cfg_mode eq 'daily' ? ' checked' : '';
my $weekly_checked = $cfg_mode eq 'weekly' ? ' checked' : '';
my $monthly_checked = $cfg_mode eq 'monthly' ? ' checked' : '';
my $full_mode_checked = $cfg_backup_mode eq 'snapshot' ? '' : ' checked';
my $snapshot_mode_checked = $cfg_backup_mode eq 'snapshot' ? ' checked' : '';
my $native_strict_checked = $cfg_metadata_mode eq 'native-strict' ? ' checked' : '';
my $network_compatible_checked = $cfg_metadata_mode eq 'network-compatible' ? ' checked' : '';
my $fake_super_checked = $cfg_metadata_mode eq 'fake-super' ? ' checked' : '';
my $portable_archive_checked = $cfg_metadata_mode eq 'portable-archive' ? ' checked' : '';
my $metadata_advanced_open = $cfg_metadata_mode =~ /^(?:network-compatible|fake-super)$/ ? ' open' : '';
my $repository_setup_hidden = $cfg_metadata_mode eq 'portable-archive' ? '' : ' hidden';
my @cfg_weekdays = ref($config->{schedule_weekdays}) eq 'ARRAY' ? @{$config->{schedule_weekdays}} : ($config->{schedule_weekday} || '0');
my %cfg_weekdays = map { $_ => 1 } @cfg_weekdays;
my @weekday_checked = map { checked_attr($cfg_weekdays{"$_"}) } 0..6;
my @cfg_monthdays = ref($config->{schedule_monthdays}) eq 'ARRAY' ? @{$config->{schedule_monthdays}} : ($config->{schedule_monthday} || '1');
my %cfg_monthdays = map { $_ => 1 } @cfg_monthdays;
my @monthday_checked = map { checked_attr($cfg_monthdays{"$_"}) } 0..31;
my @cfg_months = ref($config->{schedule_months}) eq 'ARRAY' ? @{$config->{schedule_months}} : ('*');
my %cfg_months = map { $_ => 1 } @cfg_months;
my $all_months_checked = checked_attr($cfg_months{'*'});
my @month_checked = map { checked_attr($cfg_months{'*'} || $cfg_months{"$_"}) } 0..12;

my $info_backup_root = info_button('Hier legst du fest, wohin die Backups geschrieben werden. Verwende einen separat eingebundenen Datenträger oder eine Netzfreigabe. Erkannte Ziele können per Klick oder Drag und Drop übernommen werden. Wenn der Systemdatenträger ausfällt, hilft ein Backup auf demselben Datenträger nicht.');
my $info_backup_mode = info_button('Die Sicherungsart bestimmt, ob vorhandene Daten erneut gespeichert werden. Vollbackup erstellt eine eigenständige vollständige Kopie bzw. ein Vollarchiv. Platzsparende Sicherungsstände verwenden bei der Dateisicherung Hardlinks zu einer geeigneten vorherigen Sicherung (bisher: Inkrementeller Snapshot). Bei Portable Sicherung speichert ein verschlüsseltes Repository gemeinsame Datenblöcke nur einmal; dafür zuerst die Repository-Einrichtung mit externer Schlüsselaufbewahrung abschliessen und den automatischen tar.gz-Export bewusst ausschalten. Jeder Stand beschreibt den vollständigen gesicherten Dateibaum, ist aber als einzelner Repository-Ordner nicht eigenständig. Der erste Lauf benötigt eine vollständige Basiskopie. Ein Sicherungsstand ist kein atomarer Dateisystem-Snapshot laufender Datenbanken; Dienste gezielt stoppen oder Datenbank-Dumps erstellen.');
my $info_sources = info_button(join("\n\n",
  'Datenquellen bestimmen, WAS gesichert wird. Das Backup-Ziel bestimmt, WOHIN geschrieben wird. Das Sicherungsverfahren (bisher Metadaten-Profil) regelt die Speicherung von Dateirechten und Zusatzinformationen. Die Quellenauswahl ist unabhängig vom Gerätetyp, also auch für ODROID und Raspberry Pi gleich.',
  'Läuft LoxBerry selbst in einem Container, gelten die dort sichtbaren Quellen. Docker und Daten auf dem äusseren Host werden nicht automatisch erkannt, gestoppt oder mitgesichert.',
  'Lokale Laufwerke; Netzfreigaben einzeln (empfohlen): Standard bei einer Neuinstallation. Das System sowie lokale Boot- und USB-Datenträger werden berücksichtigt, sofern sie nicht ausgeschlossen wurden. Netzfreigaben werden nur nach ausdrücklicher Auswahl einbezogen.',
  'Alle eingebundenen Laufwerke und Netzfreigaben: Bezieht auch Netzfreigaben automatisch ein. Das kann sehr grosse Backups verursachen; auch Automount-Freigaben können beim Sichern gelesen werden. Nur wählen, wenn dieser umfassende Sicherungsumfang gewünscht ist.',
  'Bestehende Installationen ohne neue Quellenauswahl behalten beim Update den umfassenden Modus. Es gibt keine automatische Umstellung. Gespeicherte Ausnahmen bleiben bei einem Wechsel der Grundregel erhalten.',
  'Ausschlüsse haben Vorrang: Das Backup-Ziel selbst wird nicht mitgesichert. Liegen auf seinem Datenträger weitere Backups, den ganzen entsprechenden Backup-Ordner oder Datenträger ausschliessen. Nicht pauschal /media ausschliessen, wenn dort auch USB-Nutzdaten liegen.',
  'Bei der empfohlenen Grundregel: Gewünschte Netzfreigaben zuerst einbinden, Liste aktualisieren und einzeln auswählen. Automount-Sammelbereiche werden nicht pauschal aktiviert. Fehlt eine ausdrücklich ausgewählte Quelle später, wird der Backup-Start blockiert, statt sie unbemerkt auszulassen.',
  'Die technischen Einbindungen sind nur zur Übersicht eingeklappt. Aufklappen verändert keine Auswahl. Mit Grundregel verwenden entfernst du eine einzeln gesetzte Ausnahme.',
  'Nach Änderungen zuerst speichern und dann Nächstes Backup prüfen ausführen. Erst der gespeicherte Stand gilt für manuelle und zeitgesteuerte Backups. Backup-Ziel, Sicherungsverfahren und Zeitplan werden durch den Wechsel der Grundregel nicht geändert.'
), 'source-selection-help-text');
my $info_metadata_mode = info_button('Das Sicherungsverfahren (bisher: Metadaten-Profil) bestimmt, wie Linux-Dateirechte und Zusatzinformationen gespeichert werden. Linux-Dateisicherung nutzt geeignete Linux-Ziele direkt. Portable Sicherung speichert Metadaten innerhalb des Backupformats und ist für NAS und andere Ziele mit eingeschränkter Linux-Unterstützung vorgesehen. Zwei Spezialverfahren bleiben unter Erweiterte Einstellungen erhalten. Die benötigten Eigenschaften werden am konkreten Ziel geprüft; es gibt keine Garantie für jedes NAS und keine automatische Umstellung bestehender Einstellungen.');
my $info_metadata_native = info_button('Linux-Dateisicherung, bisher Native Strict (native-strict). Standard bei einer Neuinstallation. Verwendet rsync mit -aHAX, numerischen Benutzer- und Gruppen-IDs sowie Sparse-Dateien. Erforderlich sind Eigentümer, Gruppen, Rechte, Zeitstempel, ACLs, Hardlinks, xattrs und damit auch File Capabilities. Geeignet für lokale Linux-Dateisysteme wie ext4, xfs und btrfs. Fehlt eine erforderliche Funktion, darf die Zielprüfung nicht umgangen werden.');
my $info_metadata_network = info_button('Dateisicherung mit reduzierten Metadaten, bisher Network Compatible (network-compatible). Lässt xattrs und File Capabilities bewusst aus. Das ist ein neutraler Hinweis, kein pauschaler NAS-Kompatibilitätsmodus. Eigentümer, Gruppen, Dateirechte, Links, ACLs und Sparse-Dateien müssen weiterhin funktionieren. Freigaben mit festen Eigentümern oder Rechten können ungeeignet sein. Die Vorprüfung bleibt verbindlich; vor einem Restore muss der reduzierte Metadatenumfang bestätigt werden.');
my $info_metadata_fake_super = info_button('Metadaten in Dateiattributen speichern, bisher Fake Super (fake-super). Für Ziele, die user-xattrs zuverlässig unterstützen, aber native Unix-Eigentümer oder privilegierte Metadaten nicht direkt speichern können. rsync --fake-super legt diese Angaben unter user.rsync.* ab und liest sie beim Restore wieder aus. Das hilft nicht, wenn die Freigabe auch user-xattrs ablehnt. Nur nach erfolgreicher Zielprüfung verwenden; keine automatische Aktivierung für NAS.');
my $info_metadata_portable = info_button('Portable Sicherung, bisher Portable Archive (portable-archive). Für NAS und andere Ziele ohne geeignete direkte Linux-Metadatenfunktionen. Ein Vollbackup bewahrt diese Informationen in einem eigenständigen rootfs.tar-Archiv. Platzsparende Sicherungsstände verwenden stattdessen ein verschlüsseltes Repository mit gemeinsam gespeicherten Datenblöcken. Eigentümer, Rechte, ACLs, xattrs und Links bleiben im Sicherungsformat erhalten; die eigene Zielprüfung muss dennoch erfolgreich sein. Vor Repository-Nutzung den geheimen Wiederherstellungsschlüssel ausserhalb des LoxBerry aufbewahren und bestätigen. Vollarchive werden nicht umgewandelt. Der System-Restore erfolgt offline; Repository-Stände benötigen zusätzlich leeren geeigneten Linux-Zwischenspeicher für den vollständigen Stand plus Reserve. Kein direkter Online-Restore oder automatischer Wechsel zwischen x86 und ARM.');
my $info_retention = info_button('Standard-Aufbewahrung: Anzahl fertiger Backups, erlaubt 1 bis 3650. Unter Erweiterte Aufbewahrung sind alternativ Tages-, Wochen- und Monatsstände möglich. Geschützte Backups und die letzte geeignete Sicherung bleiben erhalten; deshalb kann die tatsächliche Anzahl höher sein. Die Löschvorschau erklärt, was behalten oder entfernt würde. Nach einem erfolgreichen Backup wird die gespeicherte Aufbewahrungsregel angewendet. Hardlinks erhalten die Dateien verbleibender Snapshots; das Löschen einer Referenz löscht nicht deren weiterhin verwendete Daten.');
my $info_schedule = info_button('Der Zeitplan erstellt Backups automatisch per Cron. Täglich bedeutet jeden Tag zur Startzeit. Wöchentlich bedeutet an den gewählten Wochentagen zur Startzeit. Monatlich bedeutet an den gewählten Tagen in den gewählten Monaten zur Startzeit.');
my $info_time = info_button('Diese Uhrzeit gilt für alle Zeitplanarten. Bei täglich ist sie die einzige zeitliche Einstellung. Bei wöchentlich und monatlich wird sie mit den gewählten Tagen kombiniert.');
my $info_weekdays = info_button('Nur bei wöchentlichen Backups relevant. Du kannst einen oder mehrere Wochentage auswählen, zum Beispiel Montag und Freitag. An jedem gewählten Tag startet ein Backup zur angegebenen Startzeit.');
my $info_monthdays = info_button('Nur bei monatlichen Backups relevant. Du kannst einen oder mehrere Kalendertage auswählen, zum Beispiel 1, 15 oder 31. Wenn ein gewählter Tag im aktuellen Monat nicht existiert, läuft das Backup automatisch am letzten Tag dieses Monats. Beispiel: 31 wird im Februar am 28. oder 29. und in Monaten mit 30 Tagen am 30. ausgeführt.');
my $info_months = info_button('Nur bei monatlichen Backups relevant. Mit Alle Monate läuft der Monatsplan jeden Monat. Alternativ kannst du einzelne Monate wählen, zum Beispiel Jan, Apr, Jul und Okt für Quartalsbackups.');
my $info_pre_hook = info_button('Optionales Skript, das direkt vor dem Backup ausgeführt wird. Sinnvoll für Datenbank-Dumps oder das Vorbereiten von Diensten. Das Skript muss absolut angegeben werden und wird aus Sicherheitsgründen nur ausgeführt, wenn es Root gehört und nicht durch andere Benutzer beschreibbar ist.');
my $info_post_hook = info_button('Optionales Skript, das nach dem Backup ausgeführt wird. Sinnvoll zum Aufräumen, Dienste wieder in einen gewünschten Zustand zu bringen oder Benachrichtigungen auszuführen. Es gelten dieselben Sicherheitsregeln wie beim Skript vor dem Backup.');
my $info_excludes = info_button('Hier kannst du Pfade vom Backup ausschliessen, je ein Pfad pro Zeile. Das gilt für alle Sicherungsverfahren und ist sinnvoll für grosse Medienarchive, Netzfreigaben oder Daten, die separat gesichert werden. Zu viele Ausschlüsse können die Wiederherstellung unvollständig machen. Den tatsächlichen Umfang unter Nächstes Backup prüfen kontrollieren.');
my $info_runtime_logs = info_button('Seit Paket 1.2.4 werden flüchtige Inhalte der verwalteten LoxBerry-Logbereiche log/plugins und log/system_tmpfs samt bekannten Ramlog-Spiegeln standardmässig ausgelassen. Verzeichnisse und Rechte bleiben erhalten. Daten, Konfigurationen und dauerhafte Installationsprotokolle bleiben enthalten. Aktivieren, wenn diese Diagnoseprotokolle ausdrücklich mitgesichert werden sollen; laufende Logrotation kann dann wieder Hinweise oder Fehler verursachen. Gilt für alle Sicherungsverfahren.');
my $info_stop_targets = info_button('Wähle gezielt Docker-Container oder sicher steuerbare Dienste aus, die vor dem Backup angehalten und danach wieder gestartet werden. Laufende Dienste werden erkannt; zusätzlich werden LoxBerry-/Plugin-nahe Dienste angezeigt, auch wenn sie gerade inaktiv sind. Kritische LoxBerry-, Web-, SSH-, Netzwerk- und Backup-Dienste werden nicht angeboten und auch bei einer älteren gespeicherten Auswahl nicht gestoppt. Mehrere Namen desselben Dienstes werden zusammengefasst; die Auswahl über einen bisherigen Namen bleibt erhalten. LoxBerry-Plugins ohne eigenen Dienst werden nicht hart beendet; dafür sind Pre-/Post-Backup-Hooks der sichere Weg. Empfohlene Auswahl setzen ersetzt die aktuelle Auswahl durch die erkannten Empfehlungen. Auswahl leeren entfernt alle Häkchen. Beides stoppt noch keinen Dienst: Auswahl kontrollieren und zuerst speichern; wirksam wird sie beim nächsten Backup.');
my $info_export = info_button('Erstellt nach jedem Backup zusätzlich ein komprimiertes tar.gz-Archiv. Das ist praktisch zum Download, Kopieren oder Archivieren, benötigt aber zusätzlichen Speicherplatz und Zeit. Bei portablen Repository-Sicherungsständen ist dieser automatische Export nicht verfügbar und muss ausdrücklich deaktiviert werden: Einzelne Standordner enthalten nicht alle gemeinsam gespeicherten Datenblöcke.');
my $info_mail = info_button('Sendet Mailbenachrichtigungen über die zentrale LoxBerry-Benachrichtigung. SMTP-Zugangsdaten werden nicht im Plugin gespeichert.');
my $info_mail_to = info_button('Optional. Wenn leer, verwendet LoxBerry Host Backup die in LoxBerry hinterlegte Standardadresse aus der Mail- und Benachrichtigungskonfiguration.');
my $info_mail_events = info_button('Wähle aus, bei welchen Ereignissen eine Mailbenachrichtigung gesendet werden soll.');
my $info_root = info_button('Diese Bestätigung ist nötig, weil Vollbackup und Restore Systemdateien, Berechtigungen, Docker-Daten und Cronjobs betreffen. Es werden keine Passwörter gespeichert; erlaubt wird nur der Start des Backend-Skripts dieses Plugins.');
my $info_config_export = info_button('Lädt nur die Einstellungen dieses Plugins als kleine JSON-Datei herunter. Enthalten sind zum Beispiel Backup-Verzeichnis, Ausschlüsse, Zeitplan und ausgewählte Stop-Ziele, aber keine Backup-Daten und keine Passwörter.');
my $info_config_import = info_button('Liest eine zuvor exportierte Einstellungsdatei wieder ein. Das ist praktisch nach einer Neuinstallation des Plugins. Danach bitte Pfade prüfen und die Root-Freigabe aus Sicherheitsgründen erneut bestätigen.');
my $info_table = info_button('Diese Liste zeigt vorhandene Backups mit Status, Host, Grösse und Fertigstellungszeit. Nach neuen Backups wird zusätzlich eine kurze Plausibilitätsprüfung angezeigt. Ein vollständiges Backup sollte den Status complete und möglichst Prüfung ok haben, bevor du es für Restore-Tests verwendest.');
my $info_import = info_button('Importiert ein extern gespeichertes Backup-Archiv im Format tar.gz, zum Beispiel von deinem PC, NAS oder einem anderen Datenträger. Für Restore eines bereits unten gelisteten Backups brauchst du diese Datei-Auswahl nicht.');
my $info_delete = info_button('Löscht den Backup-Ordner und ein eventuell vorhandenes Export-Archiv dieses Backups. Das kann nicht rückgängig gemacht werden. Bei grossen Backups oder langsamen Datenträgern kann das Löschen mehrere Minuten dauern.');
my $info_delete_export = info_button('Löscht nur das tar.gz-Exportarchiv dieses Backups. Das eigentliche Backup bleibt erhalten und kann später erneut exportiert werden.');
my $info_restore = info_button('Wählt dieses Backup für eine Wiederherstellung aus. Danach wird unterhalb der Backup-Liste die Restore-Prüfung mit Bestätigung und Startbutton für genau dieses Backup eingeblendet.');
my $info_browse = info_button('Öffnet den Datei-Explorer für dieses Backup. Damit kannst du prüfen, welche Dateien im Backup enthalten sind.');
my $info_browse_pending = info_button('Dieses Backup ist noch nicht vollständig abgeschlossen. Dateien, Restore und Export werden erst freigegeben, wenn Status, Manifest und rootfs vollständig sind.');
my $info_download = info_button('Export erstellt ein tar.gz-Archiv im Backup-Verzeichnis. Sobald es fertig ist, kann es separat heruntergeladen werden. Die Erstellung grosser Archive läuft im Hintergrund.');
my $info_download_ready = info_button('Lädt das bereits erstellte tar.gz-Exportarchiv dieses Backups auf deinen Computer herunter. Das ist nicht der Restore; für eine Wiederherstellung bitte den Restore-Button verwenden.');
my $info_export_recreate = info_button('Erstellt das tar.gz-Exportarchiv für dieses Backup neu. Ein vorhandenes Export-Archiv wird ersetzt; das eigentliche Backup bleibt unverändert.');
my $info_backup_start = info_button('Prüft zuerst wichtige Voraussetzungen wie benötigte Werkzeuge, Schreibzugriff, freien Speicher und laufende Docker-Container. Nur wenn eine übergehbare Warnung erkannt wird, erscheint anschliessend eine Bestätigung für einen zweiten Startversuch. Echte Fehler können nicht übergangen werden.');
my %action_help = map { $_ => action_info($_) } qw(
  backup-preview storage-info runtime-cleanup-preview diagnostics recover-services stop-backup
  retention-mode retention-buckets log-retention quarantine-retention integrity-enabled integrity-interval
  maintenance-settings maintenance-preview restore-files restore-destination restore-volumes restore-preview restore-start
);

sub render_target_notice {
  my ($target_info) = @_;
  return '<section class="inline-notice loading">Dateisystem-Pr&uuml;fung wird geladen...</section>' unless $target_info && %{$target_info};
  if (exists $target_info->{configured} && !$target_info->{configured}) {
    my $target_message = validation_display_text($target_info->{message}, 'Noch kein Backup-Verzeichnis festgelegt.');
    return qq{<section class="inline-notice info"><strong>Backup-Ziel:</strong> $target_message Die Dateisystem-Pr&uuml;fung startet nach dem Speichern automatisch.</section>};
  }
  my $target_state = $target_info->{status} || 'error';
  $target_state = 'error' unless $target_state =~ /^(?:ok|info|warning|error)$/;
  # Backend JSON is Unicode; this legacy HTML response is byte-oriented.
  # ASCII entities preserve umlauts and other characters without a global codec.
  my $target_message = validation_display_text($target_info->{message}, 'Dateisystem- und Mount-Pr&uuml;fung lieferte keine Detailmeldung.');
  my $target_fs = validation_display_text($target_info->{fs_type}, 'unbekannt', 160);
  my $free_mb = validation_display_text($target_info->{available_mb}, '', 64);
  my $target_free = $free_mb =~ /\A[0-9]+\z/ ? "frei ca. $free_mb MB" : 'freier Speicher nicht ermittelbar';
  return qq{<section class="inline-notice $target_state"><strong>Dateisystem-Pr&uuml;fung:</strong> $target_message<br><span>Erkannt: <code>$target_fs</code>, $target_free.</span></section>};
}

# Inventory only. Do not enumerate /media/smb, probe dormant automounts, or
# put mount sources/options (which can contain credentials) into the page.
sub picker_mount_types {
  open my $fh, '<:raw', '/proc/self/mountinfo' or return {};
  my (%layers, %types, %visible_id);
  while (my $line = <$fh>) {
    my ($head, $tail) = split / - /, $line, 2;
    next unless defined $tail;
    my ($id, $parent, undef, undef, $path) = split / /, $head, 6;
    my ($fs) = split / /, $tail, 2;
    next unless defined $path && $id =~ /^\d+$/ && $parent =~ /^\d+$/ && defined $fs && length $fs;
    $path =~ s/\\(040|011|012|134)/chr(oct($1))/ge;
    next if $path =~ /[\x00-\x1f\x7f]/;
    push @{$layers{$path}}, { id => $id, parent => $parent, fs => $fs };
  }
  close $fh;
  # Resolve parents before their children, independently of mountinfo order.
  MOUNT: for my $path (sort keys %layers) {
    my @stack = @{$layers{$path}};
    # An ambiguous stack must hide, rather than reveal, a network ancestor.
    $types{$path} = 'unknown';
    my ($bottom, $top) = ($stack[0], $stack[0]);
    if (@stack > 1) {
      next unless @stack == 2;
      ($bottom) = grep { $_->{fs} eq 'autofs' } @stack;
      ($top) = grep { $_->{fs} ne 'autofs' } @stack;
      next unless $bottom && $top && $bottom->{id} ne $top->{id}
        && $top->{parent} eq $bottom->{id} && $bottom->{parent} ne $top->{id} && $bottom->{parent} ne $bottom->{id};
    }
    # A share below a covered mount can still be listed in mountinfo.
    my $dir = $path;
    while ($dir =~ s{/[^/]+$}{}) {
      my $ancestor = $dir || '/';
      next unless exists $layers{$ancestor};
      next MOUNT unless defined $visible_id{$ancestor} && $visible_id{$ancestor} eq $bottom->{parent};
      last;
    }
    $types{$path} = $top->{fs};
    $visible_id{$path} = $top->{id};
  }
  return \%types;
}

sub picker_mount_type {
  my ($path, $mounts) = @_;
  return '' unless defined $path && $path =~ m{^/} && $path !~ m{(?:^|/)\.{1,2}(?:/|$)|[\x00-\x1f\x7f]};
  $path =~ s{/+$}{};
  while (length $path) {
    return $mounts->{$path} if exists $mounts->{$path};
    $path =~ s{/[^/]*$}{};
  }
  return '';
}

sub is_real_network_mount {
  my ($path, $mounts) = @_;
  return picker_mount_type($path, $mounts) =~ /^(?:cifs|smb3?|nfs|nfs4|fuse\.sshfs|sshfs|curlftpfs|fuse|fuseblk)$/i;
}

sub classify_target_path {
  my ($path, $mounts) = @_;
  my $fs = picker_mount_type($path, $mounts);
  # Avoid one potentially blocking df per NAS. The saved target has its own
  # live free-space and identity checks in the backend.
  return (0, $fs, undef) if is_real_network_mount($path, $mounts) || $fs eq 'autofs' || $fs eq 'unknown';
  my $probe = $path;
  while (defined $probe && !-e $probe && $probe ne '/') {
    $probe =~ s{/+[^/]+$}{};
    $probe = '/' unless length $probe;
  }
  $probe = '/' unless defined $probe && length $probe && -e $probe;
  if (!$fs && open(my $fh, '-|', 'findmnt', '-no', 'FSTYPE', '-T', $probe)) {
    $fs = <$fh> // '';
    close $fh;
  }
  chomp $fs;
  $fs ||= 'unbekannt';
  my $free = 0;
  if (open(my $fh, '-|', 'df', '-Pm', $probe)) {
    my @lines = <$fh>;
    close $fh;
    if (defined $lines[1] && $lines[1] =~ /^\S+\s+\S+\s+\S+\s+(\d+)/) {
      $free = $1;
    }
  }
  $free ||= 0;
  my $recommended = $fs =~ /^(ext2|ext3|ext4|xfs|btrfs)$/ ? 1 : 0;
  return ($recommended, $fs, $free);
}

sub target_label_from_path {
  my ($path) = @_;
  return 'Backup-Ziel' unless defined $path && length $path;
  $path =~ s{/loxberry-hostbackup/?$}{};
  $path =~ s{//+}{/}g;
  my ($label) = $path =~ m{/([^/]+)$};
  return $label || $path;
}

sub render_backup_target_picker {
  my ($current_root) = @_;
  my $mounts = picker_mount_types();
  my @groups = (
    { id => 'current', title => 'Aktueller Pfad', description => 'Der derzeit gespeicherte Zielpfad.', targets => [] },
    { id => 'usb', title => 'USB-Speicher', description => 'Erkannte USB-Datenträger und LoxBerry-USB-Pfade.', targets => [] },
    { id => 'network', title => 'Netzwerkspeicher', description => 'Typische LoxBerry-Mountpoints für Samba, NFS oder FTP.', targets => [] },
    { id => 'local', title => 'Weitere lokale Pfade', description => 'Weitere sinnvolle lokale Speicherorte.', targets => [] },
  );
  my %group_by_id = map { $_->{id} => $_ } @groups;
  my %seen;

  my $add_target = sub {
    my ($path, $group_id, $label) = @_;
    return unless defined $path && length $path;
    $path = encode('UTF-8', $path) if utf8::is_utf8($path);
    $label = encode('UTF-8', $label) if defined $label && utf8::is_utf8($label);
    $path =~ s{//+}{/}g;
    return if $path eq '/' || $path =~ m{^/(proc|sys|dev|run|tmp)(/|$)};
    if ($group_id eq 'network' || $path =~ m{^/media/smb(?:/|$)}) {
      return unless is_real_network_mount($path, $mounts);
    }
    return if $seen{$path}++;
    $group_id ||= 'local';
    $group_id = 'local' unless $group_by_id{$group_id};
    my ($recommended, $fs, $free) = classify_target_path($path, $mounts);
    push @{$group_by_id{$group_id}->{targets}}, {
      path => $path,
      label => $label || target_label_from_path($path),
      recommended => $recommended,
      fs => $fs,
      free => $free,
    };
  };

  my $storage_value = sub {
    my ($item, @keys) = @_;
    return '' unless ref($item) eq 'HASH';
    for my $key (@keys) {
      return $item->{$key} if defined $item->{$key} && length $item->{$key};
    }
    return '';
  };

  eval {
    require LoxBerry::Storage;

    my @usb = eval { LoxBerry::Storage::get_usbstorage() };
    for my $item (@usb) {
      my $path = $storage_value->($item, qw(path mountpoint mount dir directory devicepath USBSTORAGE_DEVICEPATH));
      my $label = $storage_value->($item, qw(name label device USBSTORAGE_DEVICE USBSTORAGE_NAME));
      next unless length $path;
      $add_target->("$path/loxberry-hostbackup", 'usb', $label);
    }

    my @netshares = eval { LoxBerry::Storage::get_netshares() };
    for my $item (@netshares) {
      my $path = $storage_value->($item, qw(path mountpoint mount dir directory sharepath NETSHARE_SHAREPATH));
      my $label = $storage_value->($item, qw(name label sharename NETSHARE_SHARENAME));
      next unless length $path;

      $add_target->("$path/loxberry-hostbackup", 'network', $label);
    }

    1;
  };

  # LoxBerry::Storage may not list every active SMB share. The kernel's mount
  # paths are authoritative even when autofs occupies the same directory.
  for my $path (sort keys %$mounts) {
    next unless $path =~ m{\A/media/smb/[^/]+/[^/]+\z} && $mounts->{$path} =~ /\A(?:cifs|smb3)\z/;
    $add_target->("$path/loxberry-hostbackup", 'network');
  }

  $add_target->($current_root, 'current', 'Aktueller Zielpfad') if defined $current_root && length $current_root;

  my @base_dirs = (
    [ '/media/usb', 'usb' ],
    [ '/opt/loxberry/system/storage/usb', 'usb' ],
    [ '/mnt/ftp_client', 'network' ],
    [ '/mnt/nfs_client', 'network' ],
    [ '/mnt/samba', 'network' ],
    [ '/mnt', 'local' ],
  );
  for my $base (@base_dirs) {
    my ($base_path, $group_id) = @$base;
    my @entries;
    if (picker_mount_type($base_path, $mounts) eq 'autofs') {
      # A dormant parent can contain already active USB or network mounts.
      # Restrict enumeration to those children without opening the parent.
      @entries = sort map { m{\A\Q$base_path\E/([^.\/][^/]*)\z} ? ($1) : () } keys %$mounts;
    } else {
      next unless -d $base_path;
      opendir(my $dh, $base_path) or next;
      @entries = sort grep { $_ !~ /^\./ } readdir($dh);
      closedir($dh);
    }

    for my $entry (@entries) {
      next if $entry =~ /^(lost\+found|System Volume Information)$/i;
      next if $base_path eq '/mnt' && $entry =~ /^(ftp_client|nfs_client|samba)$/;

      my $path = "$base_path/$entry";
      next if picker_mount_type($path, $mounts) =~ /^(?:autofs|unknown)$/;
      next unless exists $mounts->{$path} || -d $path;

      $add_target->("$path/loxberry-hostbackup", $group_id, $entry);
    }
  }

  my $has_targets = 0;
  for my $group (@groups) {
    $has_targets ||= @{$group->{targets}};
  }
  return '' unless $has_targets;

  my $groups_html = '';
  for my $group (@groups) {
    my @targets = @{$group->{targets}};
    next unless @targets;
    @targets = @targets[0..5] if $group->{id} ne 'network' && @targets > 6;
    my $buttons = '';
    for my $target (@targets) {
      my $safe_path = escapeHTML($target->{path});
      my $safe_label = escapeHTML($target->{label});
      my $class = $target->{recommended} ? ' is-recommended' : ' is-warning';
      my $state = $target->{recommended} ? 'empfohlen' : 'pr&uuml;fen';
      my $safe_fs = escapeHTML($target->{fs});
      my $space = defined $target->{free} ? 'frei ca. ' . escapeHTML($target->{free}) . ' MB' : 'Speicherpr&uuml;fung nach dem Speichern';
      $buttons .= qq{<button data-role="none" type="button" class="path-choice$class" draggable="true" data-backup-root="$safe_path"><span class="path-choice-head"><strong>$safe_label</strong> <em>$state</em></span><span class="path-choice-path">$safe_path</span><span class="path-choice-meta">$safe_fs &middot; $space</span></button>};
    }
    my $safe_title = escapeHTML($group->{title});
    my $count = scalar @targets;
    $groups_html .= qq{<details class="target-picker-group"><summary><span>$safe_title</span><small>$count verf&uuml;gbar</small></summary><div class="target-picker-actions">$buttons</div></details>};
  }

  my $info_targets = info_button('Klick übernimmt den Pfad ins Backup-Verzeichnis. Linux-Dateisysteme wie ext4, xfs oder btrfs sind für Geschwindigkeit, Rechte und inkrementelle Snapshots empfohlen.');

  return qq{
<details class="schedule-detail target-picker">
<summary>Backup-Ziel auswählen $info_targets</summary>
<div class="target-picker-groups">$groups_html</div>
</details>
};
}

sub validation_display_text {
  my ($value, $fallback, $limit) = @_;
  return $fallback unless defined($value) && !ref($value) && length($value);
  $limit ||= 4096;
  my $truncated = length($value) > $limit;
  $value = substr($value, 0, $limit) if $truncated;
  my $escaped = escapeHTML($value);
  # JSON fields are Unicode, while this CGI also prints existing UTF-8 markup
  # as bytes. ASCII entities preserve non-ASCII values without changing the
  # output layer (which would double-encode the existing page).
  $escaped =~ s/([^\x00-\x7f])/sprintf('&#%d;', ord($1))/ge;
  return $escaped . ($truncated ? ' &hellip; [gek&uuml;rzt]' : '');
}

sub render_validation_details {
  my ($validation, $backup_id) = @_;
  return '' unless ref($validation) eq 'HASH' && %$validation;
  my $status = !ref($validation->{status}) ? ($validation->{status} || '') : '';
  my $summary = $status eq 'ok' ? 'Pr&uuml;fdetails' : 'Hinweise ansehen';
  my $id = validation_display_text($backup_id, '', 160);
  my $checked = validation_display_text($validation->{checked_at}, 'nicht gespeichert', 160);
  my $items = '';
  my $checks = ref($validation->{checks}) eq 'ARRAY' ? $validation->{checks} : [];
  my $count = 0;
  for my $check (@$checks) {
    last if $count++ >= 100;
    if (ref($check) ne 'HASH') {
      $items .= '<li class="validation-check muted">Ein gespeicherter Pr&uuml;fpunkt ist nicht lesbar.</li>';
      next;
    }
    my $name = validation_display_text($check->{name}, 'Unbenannter Pr&uuml;fpunkt', 256);
    my $has_result = JSON::PP::is_bool($check->{ok});
    my $ok = $has_result && $check->{ok};
    my $optional = JSON::PP::is_bool($check->{optional}) && $check->{optional};
    my $informational = JSON::PP::is_bool($check->{informational}) && $check->{informational};
    my ($class, $label) = !$has_result ? ('muted', 'Ergebnis nicht lesbar')
      : $ok ? ('ok', 'OK')
      : ($optional || $informational) ? ('warning', 'Hinweis')
      : ('error', 'Nicht erf&uuml;llt');
    $label .= ' (optional)' if $optional;
    $label .= ' (Information)' if $informational;
    my $value = validation_display_text($check->{value}, '', 4096);
    my $details = validation_display_text($check->{details}, '', 4096);
    $items .= qq{<li class="validation-check $class"><strong>$name</strong><span class="validation-check-state">$label</span>};
    $items .= qq{<p class="validation-check-value">$value</p>} if length($value);
    $items .= qq{<p class="validation-check-value">$details</p>} if length($details);
    $items .= '</li>';
  }
  $items = '<li class="validation-check muted">Keine lesbaren Einzelpr&uuml;fungen gespeichert. F&uuml;r weitere Angaben das zugeh&ouml;rige Backup-Log pr&uuml;fen.</li>' unless length($items);
  $items .= '<li class="validation-check muted">Weitere Pr&uuml;fpunkte sind ausgeblendet; der vollst&auml;ndige Bericht liegt als backup-validation.json im Backup.</li>' if @$checks > 100;
  return qq{<details class="backup-validation-details" data-backup-id="$id"><summary>$summary</summary><div class="backup-validation-body"><p><strong>Abschlusspr&uuml;fung dieses Backups</strong><br>Gepr&uuml;ft: $checked</p><p>Dies sind die gespeicherten Pr&uuml;fergebnisse beim Backup-Abschluss, nicht der separate Bericht der Dateiinhaltspr&uuml;fung und kein Restore-Test. Optionale oder informative Hinweise sind nicht automatisch ein Fehler.</p><ul class="backup-validation-checks">$items</ul></div></details>};
}

sub render_backup_rows {
  my ($backups) = @_;

  if (!$backups || ref($backups) ne 'ARRAY' || !@$backups) {
    return '<tr><td colspan="8" class="empty">Noch keine Backups vorhanden.</td></tr>';
  }

  my $html = '';

  for my $backup (@$backups) {
    my $raw_id = $backup->{backup_id} || '';
    my $id = escapeHTML($raw_id);
    my $status = escapeHTML($backup->{status} || 'unbekannt');
    my $host = escapeHTML(($backup->{host} || {})->{hostname} || '');
    my $finished = escapeHTML($backup->{finished_at} || '');

    my $size = int(($backup->{size_bytes} || 0) / 1024 / 1024);
    my $files = escapeHTML($backup->{files_count} || '0');
    my $export_status = $backup->{export_status} || ($backup->{export_file} ? 'available' : 'missing');
    my $export_message = escapeHTML($backup->{export_message} || '');
    my $export_path = escapeHTML($backup->{export_file} || '');
    my $export_size = int(($backup->{export_size_bytes} || 0) / 1024 / 1024);
    my $export = '-';
    if ($export_status eq 'available') {
      $export = qq{<span class="export-state ok">vorhanden</span><small class="export-size">${export_size} MB</small>};
      $export .= qq{<small class="muted">Pfad: <code>$export_path</code></small>} if length $export_path;
    } elsif ($export_status eq 'running') {
      $export = qq{<span class="export-state running">Export läuft</span>};
    } elsif ($export_status eq 'interrupted') {
      $export = qq{<span class="export-state failed">Export unterbrochen</span><small class="muted">Unfertige Exportdatei gefunden. Bitte den Export erneut erstellen. Das Backup selbst bleibt erhalten.</small>};
    } elsif ($export_status eq 'failed') {
      $export = qq{<span class="export-state failed">fehlgeschlagen</span>};
      $export .= qq{<small class="muted">$export_message</small>} if length $export_message;
    }
    my $validation = ref($backup->{validation}) eq 'HASH' ? $backup->{validation} : {};
    my $backup_status = $backup->{status} || '';
    my $validation_status = !ref($validation->{status}) ? ($validation->{status} || '') : '';
    my $is_complete = ($backup_status eq 'complete' && $validation_status eq 'ok')
      || ($backup_status eq 'complete_with_warnings' && $validation_status eq 'warning');
    my $storage_format = (($backup->{backup} || {})->{storage_format}) || $backup->{storage_format} || 'directory';
    my $is_repository = $storage_format eq 'portable-repository';
    my $is_portable = $storage_format eq 'portable-tar' || $is_repository;
    $export = '<span class="muted">Repository-Stand; kein Einzelarchiv</span>' if $is_repository;
    my $csrf = csrf_field();
    my $validation_label = '';
    my $delete_label = $is_complete ? 'L&ouml;schen' : 'Unvollst&auml;ndiges Backup l&ouml;schen';
    if ($backup_status =~ /^complete(?:_with_warnings)?$/) {
      if ($validation_status eq 'ok') {
        $validation_label = '<small class="backup-health ok">Pr&uuml;fung ok</small>';
      } elsif ($validation_status eq 'warning') {
        $validation_label = '<small class="backup-health warning">Pr&uuml;fung mit Hinweis</small>';
      } elsif ($validation_status eq 'error') {
        $validation_label = '<small class="backup-health error">Pr&uuml;fung fehlerhaft</small>';
      } else {
        $validation_label = '<small class="backup-health muted">Pr&uuml;fung nicht vorhanden</small>';
      }
    } elsif ($backup_status eq 'running') {
      $validation_label = '<small class="backup-health muted" data-live-backup-note>Im Backup als laufend vermerkt. Aktivit&auml;t noch nicht best&auml;tigt.</small>';
    } elsif (($backup->{status} || '') =~ /^(stopped|failed|unbekannt)$/) {
      $validation_label = '<small class="backup-health warning">Unvollst&auml;ndig: bei Bedarf l&ouml;schen</small>';
    }
    $validation_label .= render_validation_details($validation, $raw_id);
    my $active_task_hidden = hidden_active_task();
    my $pinned = $backup->{pinned} || $backup->{protected};
    my $pin_value = $pinned ? '' : '1';
    my $pin_label = $pinned ? 'Schutz aufheben' : 'Vor Löschung schützen';
    my $delete_disabled = $pinned ? ' disabled title="Zuerst den Backup-Schutz aufheben"' : '';
    my $backup_actions;
    my $export_action = '';

    if ($is_complete) {
      my %backup_help = map { $_ => action_info($_, $raw_id) } qw(
        inspect-backup verify-backup verification-report recovery-sheet protect-backup record-restore-test
      );
      if ($is_repository) {
        $export_action = '';
      } elsif ($export_status eq 'available' || ($export_status eq 'interrupted' && $backup->{previous_export_present})) {
        $export_action = qq{
<form data-ajax="false" method="get" class="inline-form">
<input data-role="none" type="hidden" name="action" value="download-export">
<input data-role="none" type="hidden" name="backup_id" value="$id">
$active_task_hidden
<button data-role="none" type="submit">Export-Archiv herunterladen</button>$info_download_ready
</form>
<form data-ajax="false" method="post" class="inline-form loading-form">
$csrf
<input data-role="none" type="hidden" name="action" value="start-export">
<input data-role="none" type="hidden" name="backup_id" value="$id">
$active_task_hidden
<button data-role="none" type="submit">Export neu erstellen</button>$info_export_recreate
</form>
<form data-ajax="false" method="post" class="inline-form delete-export-form">
$csrf
<input data-role="none" type="hidden" name="action" value="delete-export">
<input data-role="none" type="hidden" name="backup_id" value="$id">
$active_task_hidden
<button data-role="none" class="danger" type="submit">Export-Archiv löschen</button>$info_delete_export
</form>
};
      } elsif ($export_status eq 'running') {
        $export_action = qq{<span class="pending-action">Export läuft</span>$info_download};
      } else {
        my $export_label = $export_status eq 'interrupted' ? 'Export erneut erstellen' : 'Export erstellen';
        $export_action = qq{
<form data-ajax="false" method="post" class="inline-form loading-form">
$csrf
<input data-role="none" type="hidden" name="action" value="start-export">
<input data-role="none" type="hidden" name="backup_id" value="$id">
$active_task_hidden
<button data-role="none" type="submit">$export_label</button>$info_download
</form>
};
      }

      my $browse_action = $is_repository ? '' : $is_portable
        ? qq{<span class="pending-action">Dateiansicht bei portablen Vollarchiven nicht verf&uuml;gbar</span>$info_browse}
        : qq{
<form data-ajax="false" method="get" class="inline-form" data-return-anchor="backup-browser" action="#backup-browser">
<input data-role="none" type="hidden" name="browse_id" value="$id">
$active_task_hidden
<button data-role="none" type="submit">Dateien</button>$info_browse
</form>
};
      my $restore_action = qq{
<form data-ajax="false" method="get" class="inline-form" data-return-anchor="restore-panel" action="#restore-panel">
<input data-role="none" type="hidden" name="restore_id" value="$id">
$active_task_hidden
<button data-role="none" type="submit">Restore</button>$info_restore
</form>
};
      if ($is_repository) {
        my $repository_help = action_info('repository-restore', $raw_id);
        $restore_action = qq{<div class="repository-restore-note"><span>Portable Sicherungsstände: Restore nur offline über einen leeren Linux-Zwischenspeicher. Die Standgrösse beschreibt den logischen Sicherungsumfang, nicht den zusätzlich belegten NAS-Speicher.</span>$repository_help <a href="https://github.com/herdan75/LoxBerry-Plugin-HostBackup/blob/develop/docs/PORTABLE-REPOSITORY.md" target="_blank" rel="noopener noreferrer">Anleitung für Repository-Restore</a></div>};
      }
      $backup_actions = qq{
$browse_action
$restore_action
$export_action
<details class="backup-extra-actions"><summary>Prüfen und schützen</summary>
<form data-ajax="false" method="get" class="inline-form operation-form"><input data-role="none" type="hidden" name="action" value="inspect-backup"><input data-role="none" type="hidden" name="backup_id" value="$id"><button data-role="none" type="submit">Backup-Struktur prüfen</button>$backup_help{'inspect-backup'}</form>
<form data-ajax="false" method="post" class="inline-form">$csrf<input data-role="none" type="hidden" name="action" value="verify-backup"><input data-role="none" type="hidden" name="backup_id" value="$id"><button data-role="none" type="submit">Dateiinhalte prüfen</button>$backup_help{'verify-backup'}</form>
<form data-ajax="false" method="get" class="inline-form operation-form"><input data-role="none" type="hidden" name="action" value="verification-report"><input data-role="none" type="hidden" name="backup_id" value="$id"><button data-role="none" type="submit">Prüfbericht</button>$backup_help{'verification-report'}</form>
<form data-ajax="false" method="get" class="inline-form"><input data-role="none" type="hidden" name="action" value="recovery-sheet"><input data-role="none" type="hidden" name="backup_id" value="$id"><button data-role="none" type="submit">Wiederherstellungsblatt</button>$backup_help{'recovery-sheet'}</form>
<form data-ajax="false" method="post" class="inline-form">$csrf<input data-role="none" type="hidden" name="action" value="protect-backup"><input data-role="none" type="hidden" name="backup_id" value="$id"><input data-role="none" type="hidden" name="protected" value="$pin_value"><button data-role="none" type="submit">$pin_label</button>$backup_help{'protect-backup'}</form>
<details class="restore-test-record"><summary>Externen Restoretest dokumentieren $backup_help{'record-restore-test'}</summary>
<p>Dokumentiere nur einen von dir tatsächlich durchgeführten Test. Das ist deine persönliche Aufzeichnung; das Plugin bestätigt damit weder den Restore-Erfolg noch die Wiederherstellbarkeit und ändert keine Restore-Freigabe.</p>
<form data-ajax="false" method="post" class="restore-test-form">$csrf
<input data-role="none" type="hidden" name="action" value="record-restore-test"><input data-role="none" type="hidden" name="backup_id" value="$id">
<label><span>Ergebnis des externen Tests</span><select data-role="none" name="result" required><option value="">Bitte wählen</option><option value="passed">Erfolgreich</option><option value="failed">Fehlgeschlagen</option></select></label>
<label><span>Datum und Uhrzeit des Tests</span><input data-role="none" type="datetime-local" name="tested_at" required></label>
<p class="muted">Es gilt die Zeitzone deines Browsers; ohne JavaScript die Zeitzone des LoxBerry. Gespeichert wird der eindeutige UTC-Zeitpunkt.</p>
<label><span>Notiz: Testumgebung, Umfang und Beobachtung (optional)</span><textarea data-role="none" name="note" maxlength="2000" rows="3"></textarea></label>
<button data-role="none" type="submit">Persönlichen Testeintrag speichern</button>
</form></details>
</details>
};
    } else {
      $backup_actions = qq{
<span class="pending-action">Noch nicht vollst&auml;ndig</span>$info_browse_pending
};
    }

    my $live_attr = $backup_status eq 'running' ? qq{ data-live-backup="$id"} : '';
    my ($manage_open, $manage_close) = ('', '');
    if ($backup_status eq 'running') {
      $status = '<span data-live-backup-state>Status offen</span>';
      $backup_actions = '<button data-role="none" type="button" data-show-backup-progress hidden>Fortschritt ansehen</button>';
      $manage_open = '<details data-live-backup-manage hidden><summary>Unvollst&auml;ndigen Stand verwalten</summary><p>Vor dem L&ouml;schen den Vorgang im Live-Status und das Backup-Ziel pr&uuml;fen.</p>';
      $manage_close = '</details>';
    }
    $html .= qq{
<tr$live_attr>
<td data-label="ID"><code>$id</code></td>
<td data-label="Status">$status$validation_label</td>
<td data-label="Host">$host</td>
<td data-label="Grösse">${size} MB</td>
<td data-label="Dateien">$files</td>
<td data-label="Fertiggestellt">$finished</td>
<td data-label="Export">$export</td>
<td data-label="Aktionen">
<div class="row-actions">
$backup_actions
$manage_open
<form data-ajax="false" method="post" class="inline-form delete-backup-form">
$csrf
<input data-role="none" type="hidden" name="action" value="delete-backup">
<input data-role="none" type="hidden" name="backup_id" value="$id">
$active_task_hidden
<button data-role="none" class="danger" type="submit"$delete_disabled>$delete_label</button>$info_delete
</form>
$manage_close
</div>
</td>
</tr>
};
  }

  return $html;
}

sub validated_stop_targets {
  my ($json) = @_;
  my $targets = decode_json($json);
  die "Invalid stop-target list\n" unless ref($targets) eq 'ARRAY';
  my %seen;
  for my $target (@$targets) {
    die "Invalid stop-target record\n" unless ref($target) eq 'HASH';
    for my $key (qw(type name label group status details)) {
      die "Invalid stop-target field\n" unless defined($target->{$key}) && !ref($target->{$key});
    }
    die "Invalid stop-target identity\n" unless valid_stop_target_name($target->{type}, $target->{name})
      && !$seen{$target->{type} . ':' . $target->{name}}++;
    die "Invalid stop-target state\n" unless JSON::PP::is_bool($target->{selected}) && JSON::PP::is_bool($target->{recommended});
  }
  my %identities = map { ($_->{type} . ':' . $_->{name}) => ($_->{type} . ':' . $_->{name}) } @$targets;
  for my $target (@$targets) {
    next unless exists $target->{aliases};
    die "Invalid stop-target aliases\n" unless $target->{type} eq 'systemd' && ref($target->{aliases}) eq 'ARRAY'
      && valid_stop_target_name('systemd', $target->{name});
    my %aliases;
    my $identity = 'systemd:' . $target->{name};
    for my $alias (@{$target->{aliases}}) {
      die "Invalid stop-target alias\n" unless valid_stop_target_name('systemd', $alias) && !$aliases{$alias}++;
      my $key = 'systemd:' . $alias;
      die "Ambiguous stop-target alias\n" if exists($identities{$key}) && $identities{$key} ne $identity;
      $identities{$key} = $identity;
    }
  }
  return $targets;
}

sub render_stop_targets {
  my ($targets) = @_;
  my $hidden = '<input data-role="none" type="hidden" name="stop_targets_loaded" value="1">';

  if (!$targets || ref($targets) ne 'ARRAY' || !@$targets) {
    return $hidden . '<p class="empty">Keine ausw&auml;hlbaren Dienste oder Container gefunden.</p>';
  }

  my @group_order = ('Docker-Container', 'LoxBerry-/Plugin-Dienste', 'Weitere Systemdienste', 'Weitere Dienste');
  my %order = map { $group_order[$_] => $_ } 0..$#group_order;
  my %group_hint = (
    'Docker-Container' => 'Empfohlen bei Containern mit Datenbanken, Konfigurationen oder vielen Schreibzugriffen. Gestoppt wird nur, was vor dem Backup wirklich l&auml;uft; danach wird genau das wieder gestartet.',
    'LoxBerry-/Plugin-Dienste' => 'Dienste mit Bezug zu LoxBerry oder Plugins. Sinnvoll bei Diensten mit Datenbanken, Logs oder h&auml;ufig ge&auml;nderten Dateien. Plugins ohne eigenen Dienst werden nicht angeboten; daf&uuml;r sind Hooks der sichere Weg.',
    'Weitere Systemdienste' => 'Expertenbereich. Nur ausw&auml;hlen, wenn du den Dienst kennst und ein kurzer Stopp w&auml;hrend des Backups unkritisch ist.',
    'Weitere Dienste' => 'Sonstige erkannte Dienste.',
  );
  my %groups;
  my $recommended_total = 0;

  for my $target (@$targets) {
    next unless ref($target) eq 'HASH';
    my $type = $target->{type} || '';
    my $name = $target->{name} || '';
    next unless $type =~ /^(docker|systemd|plugin)$/ && length $name;
    $recommended_total++ if $target->{recommended} && $type =~ /^(docker|systemd)$/;
    my $group = $target->{group} || 'Weitere Dienste';
    push @{$groups{$group}}, $target;
  }

  my $html = $hidden;
  $html .= '<div class="stop-target-row">';
  if ($recommended_total) {
    $html .= qq{<div class="stop-target-toolbar"><button data-role="none" type="button" data-stop-target-preset="recommended">Empfohlene Auswahl setzen</button><button data-role="none" type="button" data-stop-target-preset="clear">Auswahl leeren</button><span>$recommended_total Stop-Ziele empfohlen</span></div>};
  }

  for my $group (sort { ($order{$a} // 99) <=> ($order{$b} // 99) || $a cmp $b } keys %groups) {
    my $safe_group = escapeHTML($group);
    my $total_count = scalar @{$groups{$group}};
    my $selected_count = 0;
    for my $target (@{$groups{$group}}) {
      $selected_count++ if $target->{selected};
    }
    my $count_label = $selected_count ? "$selected_count von $total_count ausgew&auml;hlt" : "$total_count verf&uuml;gbar";
    my $safe_hint = $group_hint{$group} || '';
    my $hint_html = length($safe_hint) ? qq{<p class="stop-target-hint">$safe_hint</p>} : '';
    $html .= qq{<details class="stop-target-group"><summary><span>$safe_group</span><small>$count_label</small></summary>$hint_html<div class="stop-target-grid">};

    for my $target (sort { ($a->{label} || $a->{name} || '') cmp ($b->{label} || $b->{name} || '') } @{$groups{$group}}) {
      my $type = $target->{type} || '';
      my $name = $target->{name} || '';
      my $value = escapeHTML("$type:$name");
      my $label = escapeHTML($target->{label} || $name);
      my $status = $target->{status} || '';
      my $details = $target->{details} || '';
      my $is_stoppable = $type =~ /^(docker|systemd)$/;
      my $checked = $is_stoppable ? checked_attr($target->{selected}) : '';
      my $recommended = ($is_stoppable && $target->{recommended}) ? ' data-recommended="1"' : '';
      my $aliases = exists($target->{aliases}) ? ' data-stop-aliases="' . escapeHTML(encode_json($target->{aliases})) . '"' : '';
      my $meta = join(' - ', grep { length $_ } ($status, $details));
      my $meta_html = length($meta) ? '<small>' . escapeHTML($meta) . '</small>' : '';
      my $reason_html = ($is_stoppable && $target->{recommended})
        ? '<small class="stop-target-reason">Empfohlen: laufender Dienst mit wahrscheinlichen Daten&auml;nderungen</small>'
        : '';
      my $disabled = $is_stoppable ? '' : ' disabled';
      my $name_attr = $is_stoppable ? ' name="stop_targets"' : '';

      $html .= qq{<label class="stop-target-item}.($is_stoppable ? '' : ' is-disabled').qq{"><input data-role="none" type="checkbox"$name_attr value="$value"$checked$disabled$recommended$aliases><span><strong>$label</strong>$meta_html$reason_html</span></label>};
    }

    $html .= '</div></details>';
  }

  $html .= '</div>';

  return $html;
}

if ($action eq 'target-notice') {
  my ($target_status, $target_json) = run_shell(backend_cmd('target-info'));
  my $target_info = {};
  if ($target_status == 0) {
    $target_info = eval { decode_json($target_json) } || {};
  }
  print header(-type => 'text/html', -charset => 'utf-8', -status => ($target_status == 0 ? '200 OK' : '500 Internal Server Error'));
  print $target_status == 0 ? render_target_notice($target_info) : '<section class="inline-notice error"><strong>Technischer Fehler:</strong> Dateisystem-Pr&uuml;fung konnte nicht geladen werden.</section>';
  exit;
}

if ($action eq 'backup-list') {
  my ($list_status, $list_json) = run_shell(backend_cmd('list'));
  my $backups;
  if ($list_status == 0) {
    $backups = eval { decode_json($list_json) };
    $list_status = 1 unless ref($backups) eq 'ARRAY' && !grep { ref($_) ne 'HASH' } @$backups;
  }
  print header(-type => 'text/html', -charset => 'utf-8', -status => ($list_status == 0 ? '200 OK' : '500 Internal Server Error'));
  print $list_status == 0 ? render_backup_rows($backups) : '<tr><td colspan="8" class="empty">Backup-Liste konnte nicht geladen werden.</td></tr>';
  exit;
}

if ($action eq 'stop-targets') {
  my ($target_status, $target_json) = run_shell(backend_cmd('stop-targets'));
  my $targets;
  if ($target_status == 0) {
    $targets = eval { validated_stop_targets($target_json) };
    $target_status = 1 if $@;
  }
  my $http_status = $target_status == 0 ? '200 OK' : $target_status == 124 ? '504 Gateway Timeout' : '500 Internal Server Error';
  print header(-type => 'text/html', -charset => 'utf-8', -status => $http_status);
  print $target_status == 0 ? render_stop_targets($targets) : '<p class="empty">Dienste und Container konnten nicht geladen werden.</p>';
  exit;
}

my $target_notice = render_target_notice(undef);
my $backup_target_picker = render_backup_target_picker($config->{backup_root} || '');
my $csrf_html = csrf_field();
my $csrf_attr = escapeHTML($csrf_token);
my $draft_stops_attr = escapeHTML(encode_json([map { ref($_) eq 'HASH' ? (($_->{type} || '') . ':' . ($_->{name} || '')) : $_ } @{$config->{stop_targets} || []}]));
my $preflight_accept_control = '';
if (length $preflight_warning) {
  $preflight_accept_control = '<label class="checkline preflight-confirm"><input data-role="none" type="checkbox" name="accept_preflight_warnings" value="1" required><span>Backup trotz dieser Warnhinweise starten</span></label>';
}

my $style_url = asset_url('style.css');
my $script_url = asset_url('hostbackup.js');
our $htmlhead = qq{
<link rel="stylesheet" href="$style_url">
};

LoxBerry::Web::lbheader(
  "LoxBerry Host Backup",
  undef,
  undef
);

print <<HTML;

<div class="loading-overlay" id="loading-overlay" aria-live="polite" aria-hidden="true">
<div class="loading-box">
<span class="loading-spinner" aria-hidden="true"></span>
<span id="loading-text">Aktion wird ausgeführt...</span>
</div>
</div>

<main class="page" id="hostbackup-app" data-enhance="false" data-csrf-token="$csrf_attr" data-pending-settings="$pending_settings" data-draft-stops="$draft_stops_attr">
<noscript><section class="notice">JavaScript ist deaktiviert. Bitte geänderte Einstellungen ausdrücklich über „Plugineinstellungen speichern“ sichern, bevor du eine andere Aktion ausführst. Live-Status und komfortable Speicherhinweise sind ohne JavaScript nicht verfügbar.</section></noscript>

<header class="topbar">
<div class="brand">
<img class="brand-icon" src="/system/images/icons/loxberryhostbackup/icon_64.png" alt="">
<div>
<h1>LoxBerry Host Backup</h1>
<p>Vollbackup für LoxBerry, Docker, DietPi und native Dienste.</p>
</div>
</div>

<div class="topbar-actions">
<form data-ajax="false" method="post">
$csrf_html
<input data-role="none" type="hidden" name="action" value="backup">
$preflight_accept_control
<button data-role="none" class="primary" type="submit"$config_action_disabled>Backup starten</button>$info_backup_start
</form>
</div>
</header>
<nav class="section-shortcuts" aria-label="Bereiche in Host Backup">
<a data-ajax="false" href="#operational-overview">Übersicht</a>
<a data-ajax="false" href="#task-monitor">Live-Status</a>
<a data-ajax="false" href="#backups">Backups</a>
<a data-ajax="false" href="#backup-settings">Einstellungen</a>
</nav>
<section class="notice" id="action-feedback" role="status" aria-live="polite" hidden></section>
HTML

if ($message) {
  my $anchor = $error ? '' : ' id="server-action-notice" tabindex="-1"';
  print qq{<section class="notice ok"$anchor>$message</section>};
}

if ($error) {
  print qq{<section class="notice error" id="server-action-notice" tabindex="-1"><pre>$error</pre></section>};
}

if (!$config_loaded) {
  print qq{<section class="notice warning"><strong>Gespeicherte Einstellungen wurden nicht geladen.</strong> Die unten sichtbaren Ersatzwerte sind nicht der gespeicherte Stand. Speichern und Backup-Start bleiben gesperrt, damit eine vorhandene Konfiguration nicht versehentlich ersetzt wird.</section>};
}

if ($preflight_warning) {
  print qq{<section class="notice warning"><strong>Backup noch nicht gestartet:</strong><pre>$preflight_warning</pre><span>Prüfe den Hinweis. Wenn du trotzdem fortfahren möchtest, aktiviere oben die Bestätigung und starte das Backup erneut.</span></section>};
}
if ($preflight_result && $error) {
  print '<section class="notice error"><details open><summary>Details der fehlgeschlagenen Backup-Vorprüfung</summary><pre>' . escapeHTML(JSON::PP->new->pretty->encode($preflight_result)) . '</pre></details></section>';
}

print <<HTML;

<section class="panel wizard-panel">
<details>
<summary>Kurzanleitung</summary>
<ol>
<li><strong>Backup-Ziel wählen und speichern:</strong> Verwende einen separaten Datenträger oder ein geeignetes NAS-Ziel. Ein Backup auf der Systemkarte schützt nicht vor deren Ausfall. Übernimm den Zielpfad, bestätige die Root-Freigabe und speichere; erst danach kann das Plugin Dateisystem, Mount und freien Speicher prüfen.</li>
<li><strong>Datenquellen verstehen und auswählen:</strong> <code>/</code> enthält die normalen System- und Datenordner, etwa <code>/etc</code>, <code>/opt</code> und <code>/home</code>, soweit nicht ausgeschlossen. Standard bei Neuinstallation ist „Lokale Laufwerke; Netzfreigaben einzeln (empfohlen)“: eingebundene lokale Boot-/Datenlaufwerke sind enthalten, gewünschte Netzfreigaben musst du einzeln auswählen. Bestehende Einstellungen und Ausnahmen bleiben bei Updates erhalten. Die Zahl unter „System- und technische Einbindungen“ zählt nur Einbindungen, nicht sämtliche gesicherten Ordner. Der Infobutton neben Datenquellen erklärt die Auswahl.</li>
<li><strong>Doppelte Backups vermeiden:</strong> Der Backup-Zielordner wird automatisch ausgeschlossen, nicht unbedingt der gesamte Backup-Datenträger. Weitere alte Backups, Images und Archivordner bewusst ausschliessen. Beispiel: <code>/media/usb/PI_Backup</code> ausschliessen, Nutzdaten auf <code>/media/usb/USB_Loxberry</code> eingeschlossen lassen. Nicht pauschal <code>/media</code> ausschliessen, wenn dort Nutzdaten liegen. Virtuelle Systembereiche wie <code>/proc</code>, <code>/sys</code>, <code>/dev</code>, <code>/run</code> und <code>/tmp</code> bleiben ausgeschlossen; ihre Häkchen sind für einen Restore nicht nötig.</li>
<li><strong>Flüchtige Diagnoseprotokolle:</strong> Ab 1.2.4 werden reguläre Inhalte der verwalteten LoxBerry-Logbereiche standardmässig ausgelassen, auch nach einem Update. Verzeichnisse, Rechte und Links bleiben erhalten. Daten, Konfigurationen und dauerhafte Installationsnachweise werden nicht durch diese Regel ausgeschlossen. Unter „Skripte und Ausschlüsse“ kannst du die Diagnoseprotokolle ausdrücklich mitsichern; dann können Änderungen während der Kopie wieder Hinweise oder Fehler auslösen. Die Vorprüfung zeigt die Regel für alle Sicherungsverfahren.</li>
<li><strong>Sicherungsverfahren passend zum Ziel wählen:</strong> <em>Linux-Dateisicherung</em> ist Standard für geeignete lokale Linux-Ziele. <em>Portable Sicherung</em> speichert Linux-Metadaten innerhalb des Backupformats und ist für NAS mit eingeschränkten Dateirechten vorgesehen; die eigene Zielprüfung bleibt erforderlich. Die beiden Spezialverfahren unter <em>Erweiterte Einstellungen</em> sind keine allgemeine NAS-Lösung. Ihre Infobuttons erklären die Voraussetzungen. Bei einem Fehler die einzelnen Prüfschritte lesen; kein Verfahren wird automatisch umgestellt. Der System-Restore einer portablen Sicherung erfolgt offline.</li>
<li><strong>Sicherungsart und freien Platz beachten:</strong> <em>Vollbackup</em> speichert jeden Stand vollständig neu; bei Portable Sicherung entsteht ein eigenständiges Vollarchiv. <em>Platzsparende Sicherungsstände</em> verwenden vorhandene Daten wieder: bei der Dateisicherung über Hardlinks, bei Portable Sicherung über gemeinsame Datenblöcke in einem verschlüsselten Repository. Der erste Stand benötigt eine vollständige Basiskopie. Ein portables Vollarchiv selbst bleibt nicht inkrementell.</li>
<li class="quick-guide-portable"><strong>Portable Sicherungsstände einrichten (nur bei Bedarf):</strong> Für portable Vollbackups ist diese Einrichtung nicht erforderlich.
<ol class="portable-setup-steps">
<li><em>Portable Sicherung</em> und zunächst <em>Vollbackup</em> wählen. Backup-Ziel und Root-Freigabe prüfen und speichern.</li>
<li>Direkt unter <em>Sicherungsverfahren</em> die <em>Einrichtung für platzsparende Sicherungsstände</em> öffnen, den Status prüfen und das Repository am gespeicherten Ziel einrichten.</li>
<li>Die geheime Wiederherstellungsdatei herunterladen, ausserhalb dieses LoxBerry sicher aufbewahren und erst danach die Aufbewahrung bestätigen. Ohne passenden Schlüssel ist nach einem Geräteverlust kein Restore möglich.</li>
<li><em>Platzsparende Sicherungsstände</em> wählen. Unter <em>Sicherungsart / Zusatzexport</em> den automatischen tar.gz-Export ausdrücklich deaktivieren, speichern und <em>Nächstes Backup prüfen</em> ausführen.</li>
</ol>
<p>Der Repository-Restore erfolgt offline. Dafür zusätzlich einen leeren Linux-Zwischenspeicher für den gesamten Stand plus Reserve vorsehen.</p>
</li>
<li><strong>Dienste und Container bewusst auswählen:</strong> Bei Neuinstallation sind keine zu stoppenden Dienste oder Container vorausgewählt. Unter „Zu stoppende Dienste vor dem Backup“ die „Empfohlene Auswahl setzen“, kontrollieren und speichern. Diese Dienste werden während des Backups unterbrochen und danach wieder gestartet, sofern sie vorher liefen und vom Plugin gestoppt wurden. Für Datenbanken gegebenenfalls zusätzlich geeignete Dumps über ein Vorab-Skript erstellen. Entscheidend sind auch die tatsächlichen Docker-Volumes und Bind-Mount-Datenquellen; angehakte Overlay-Einbindungen allein garantieren keine konsistente Anwendungssicherung.</li>
<li><strong>Apps mit eigener Überwachung:</strong> LoxPanel-Plugin 0.3.0 bis 0.7.0 vor der Vorprüfung in seiner eigenen Oberfläche stoppen und nach dem Backup dort wieder einschalten; ein blosses Docker-Stoppen genügt nicht. HostBackup prüft den bewussten Stopp. Erkannte neuere LoxPanel-Steuerungen mit Watchdog-Sperre werden automatisch koordiniert. AudioServer4Home und andere Überwachungen weiterhin separat abstimmen.</li>
<li><strong>LoxBerry in einem Container:</strong> Das Backup umfasst nur die dort sichtbaren ausgewählten Quellen. Docker und Anwendungen auf dem äusseren Host werden nicht automatisch erkannt, gestoppt oder gesichert.</li>
<li><strong>Alle Änderungen zuerst speichern, dann prüfen:</strong> Manuelle und zeitgesteuerte Backups verwenden die gespeicherten Einstellungen. Öffne danach „Nächstes Backup prüfen“ und kontrolliere eingeschlossene Nutzdaten, Ausschlüsse, Ziel und Metadaten-Prüfung. Fehler vor dem Start beheben; eine erfolgreiche Vorschau ist keine Garantie für den späteren Lauf.</li>
<li><strong>Manuelles Testbackup kontrollieren:</strong> Prüfe nach dem Lauf Abschlussstatus, Live-Log, Dateizahl und Backup-Inhalt. Unter „Prüfen und schützen“ stehen Strukturprüfung und Dateiinhaltsprüfung bereit. Fehlt eine Prüfsummen-Vergleichsbasis, wird sie zuerst angelegt; das ist noch kein erfolgreicher Vergleich und kein Restore-Test.</li>
<li><strong>Aufbewahrung und regelmässige Prüfung:</strong> Unter „Optionen und Freigaben“, direkt unter den zu stoppenden Diensten, findest du „Erweiterte Aufbewahrung und Integritätsprüfung“. Nur bei Bedarf anpassen und speichern. Die Löschvorschau zeigt den gespeicherten Stand und löscht selbst nichts.</li>
<li><strong>Zeitplan nach dem Test aktivieren:</strong> Wähle täglich, wöchentlich oder monatlich sowie Startzeit und passende Tage. Erneut speichern. Zeitgesteuerte Backups nutzen dieselben gespeicherten Quellen, Ausschlüsse und Stop-Ziele.</li>
<li><strong>Wiederherstellung vor dem Ernstfall testen:</strong> Das Plugin erstellt ein dateibasiertes Backup, kein bootfähiges Datenträger-Image. Partitionen und Bootloader werden nicht automatisch eingerichtet. Separate Boot- und Datenlaufwerke benötigen beim Restore eine ausdrückliche Volume-Zuordnung. Wiederherstellungsblatt herunterladen und getrennt aufbewahren; Restore-Vorschau prüfen und auf einem separaten Testdatenträger in einer Test-/Rescue-Umgebung testen. Ein erfolgreicher Backup- oder Prüflauf beweist noch keine Bootfähigkeit; ein Restore auf <code>/</code> kann das laufende System überschreiben und Dateien löschen.</li>
</ol>
</details>
</section>

<section class="panel" id="operational-overview">
<h2>Übersicht</h2>
<div class="panel-content">
<div class="overview-grid" id="overview-values"><p>Letztes Backup und nächster Termin werden geladen...</p></div>
<form data-ajax="false" method="post" id="acknowledge-failure-form" hidden>
$csrf_html
<input data-role="none" type="hidden" name="action" value="acknowledge-failure">
<input data-role="none" type="hidden" name="failure_token" value="">
<p class="overview-last-failure" id="overview-last-failure" hidden></p>
<button data-role="none" type="submit" aria-describedby="acknowledge-failure-note">Hinweis zurücksetzen</button>
<p class="muted" id="acknowledge-failure-note">Blendet nur diesen Hinweis aus. Die Fehlerursache wird dadurch nicht behoben. Protokolle, Prüfergebnisse und ausstehende Neustarts von Diensten bleiben erhalten.</p>
</form>
<details class="overview-details" id="overview-details">
<summary>Details und Prüfaktionen</summary>
<div class="overview-detail-grid" id="overview-detail-values"></div>
<div class="config-actions">
<span class="action-with-help"><button data-role="none" type="button" data-load-action="backup-preview">Nächstes Backup prüfen</button>$action_help{'backup-preview'}</span>
<span class="action-with-help"><button data-role="none" type="button" data-load-action="storage-info">Speicherbelegung berechnen</button>$action_help{'storage-info'}</span>
<span class="action-with-help"><button data-role="none" type="button" data-load-action="runtime-cleanup-preview">Laufzeitdateien prüfen</button>$action_help{'runtime-cleanup-preview'}</span>
<span class="action-with-help"><a data-ajax="false" class="button-link" href="?action=diagnostics">Diagnosepaket herunterladen</a>$action_help{'diagnostics'}</span>
</div>
<p class="muted">Vorschau und Zeitplan verwenden die gespeicherten Einstellungen. Eine Speicherberechnung kann bei grossen Backups länger dauern.</p>
</details>
<form data-ajax="false" method="post" id="recover-services-form" hidden>
$csrf_html
<input data-role="none" type="hidden" name="action" value="recover-services">
<p>Ein Dienst-Wiederanlauf ist noch offen. Bitte zuerst die Journal-/Loghinweise prüfen.</p>
<button data-role="none" type="submit">Offene Dienste wieder starten</button>$action_help{'recover-services'}
</form>
<button data-role="none" type="button" id="operation-result-toggle" aria-controls="operation-result" aria-expanded="false" hidden>Letztes Ergebnis anzeigen</button>
<div id="operation-result" tabindex="-1" role="region" aria-label="Prüfergebnis" hidden></div>
</div>
</section>

<section class="panel task-monitor" id="task-monitor" data-active-task="$active_task_attr" tabindex="-1">
<div class="task-monitor-header"><h2>Live-Status</h2><span class="task-state state-running" id="task-state">Kein laufender Task ausgewählt</span><button data-role="none" type="button" id="task-monitor-toggle" aria-controls="task-monitor-content" aria-expanded="true">Live-Status ausblenden</button></div>
<div class="panel-content" id="task-monitor-content">
$native_task_info
<label class="task-history-label"><span>Aktuelle und letzte Vorgänge</span><select data-role="none" id="task-history"><option value="">Noch kein Vorgang ausgewählt</option></select></label>
<div class="task-actions">
<span class="task-heartbeat" id="task-heartbeat">Nach einem gestarteten Backup werden hier Status und Log angezeigt.</span>
<form data-ajax="false" method="post" class="stop-task-form" id="stop-task-form">
$csrf_html
<input data-role="none" type="hidden" name="action" value="stop-backup">
<input data-role="none" type="hidden" name="task" value="$active_task_attr">
<button data-role="none" class="danger" type="submit">Backup stoppen</button>$action_help{'stop-backup'}
</form>
</div>
<details class="notice error" id="task-container-issues" hidden></details>
<section id="backup-progress-panel" class="task-progress-panel" aria-label="Fortschritt des aktuellen Backup-Schritts" hidden>
<div class="task-progress-heading"><span id="backup-activity-dot" class="task-activity-dot" aria-hidden="true" hidden></span><strong id="backup-progress-title"></strong></div>
<progress data-role="none" id="backup-progress" max="100" aria-labelledby="backup-progress-title" aria-describedby="backup-progress-detail" hidden></progress>
<p id="backup-progress-detail"></p>
</section>
<section id="integrity-progress-panel" class="task-progress-panel integrity-progress-panel" aria-label="Fortschritt der Integritätsprüfung" hidden>
<div class="task-progress-heading"><span id="integrity-activity-dot" class="task-activity-dot" aria-hidden="true" hidden></span><strong id="integrity-progress-title"></strong></div>
<progress data-role="none" id="integrity-progress" max="100" aria-labelledby="integrity-progress-title" aria-describedby="integrity-progress-detail"></progress>
<p id="integrity-progress-detail"></p>
<p class="muted" id="integrity-progress-age"></p>
</section>
<section id="integrity-result" class="notice integrity-result" role="status" aria-live="polite" hidden>
<strong id="integrity-result-title"></strong><p id="integrity-result-text"></p>
<form data-ajax="false" method="get" class="operation-form" id="integrity-report-form" hidden>
<input data-role="none" type="hidden" name="action" value="verification-report"><input data-role="none" type="hidden" name="backup_id" value="">
<button data-role="none" type="submit" aria-describedby="integrity-report-help">Prüfbericht anzeigen</button>
<p class="muted" id="integrity-report-help">Öffnet den zuletzt gespeicherten Prüfbericht am eingestellten Backup-Ziel, ohne eine neue Prüfung zu starten. Bitte das Prüfdatum beachten.</p>
</form>
</section>
<pre class="terminal" id="task-log">Noch keine Live-Ausgabe vorhanden.</pre>
<div class="task-actions"><button data-role="none" type="button" id="log-follow">Zum Ende des Logs</button><a data-ajax="false" class="button-link" id="download-task-log" hidden>Vollständiges Log herunterladen</a></div>
<p class="muted">Die Live-Ansicht zeigt den letzten Log-Ausschnitt. Das vollständige Original steht als Download bereit. Beim Hochscrollen bleibt deine Leseposition erhalten.</p>
<button data-role="none" type="button" data-close-view="task-monitor">Live-Status ausblenden</button>
</div>
</section>

<section class="panel settings-panel" id="backup-settings">

<h2>Einstellungen</h2>

<form data-ajax="false" method="post" class="settings-form" id="settings-save-form">

$csrf_html
<input data-role="none" type="hidden" name="action" value="save-config">

<fieldset class="settings-load-guard"$config_action_disabled>

<fieldset class="schedule-card wide">
<legend>Grundeinstellungen</legend>

<div class="settings-subtitle">Speicherort und Aufbewahrung</div>

<div class="settings-form nested-settings">

<div class="target-input-stack">
$backup_target_picker
<label>
<span>Backup-Verzeichnis $info_backup_root</span>
<input data-role="none" id="backup-root-input" name="backup_root" value="$cfg_backup_root">
</label>
</div>

<div id="target-notice">$target_notice</div>

<label>
<span>Anzahl Backups behalten $info_retention</span>
<input data-role="none" name="keep_backups" type="number" min="1" max="3650" value="$cfg_keep">
</label>

</div>

</fieldset>

<fieldset class="schedule-card wide">
<legend id="source-selection-legend">Datenquellen $info_sources</legend>
<details id="source-selection-panel" class="source-selection-panel">
<summary>Laufwerke und Netzfreigaben auswählen <span id="source-selection-summary"></span></summary>
<input data-role="none" type="hidden" id="source-selection-json" name="source_selection_json" value="$cfg_source_selection">
<p class="source-intro">Wähle die zusätzlichen Datenquellen für dein Systembackup. Das Backup-Ziel und deine Ausschlüsse bleiben geschützt.</p>
<label class="source-policy-label"><span>Grundregel</span><select data-role="none" id="source-policy" data-source-policy disabled><option value="local">Lokale Laufwerke; Netzfreigaben einzeln (empfohlen)</option><option value="legacy">Alle eingebundenen Laufwerke und Netzfreigaben</option></select></label>
<p class="muted" id="source-policy-note"></p>
<div id="source-volume-list">Datenquellen werden geladen. Gespeicherte Ausnahmen bleiben erhalten.</div>
<details id="source-technical-details" class="source-secondary-details" hidden>
<summary id="source-technical-summary">System- und technische Einbindungen</summary>
<p>Hier sind System-, Automount- und Container-Einbindungen zusammengefasst. Die Gruppierung ändert nicht, welche Daten gesichert werden.</p>
<div id="source-technical-list"></div>
</details>
<p id="source-selection-notices" class="muted" role="status"></p>
<div class="source-selection-actions">
<button data-role="none" type="button" id="source-selection-reload">Liste aktualisieren</button>
<p class="source-save-note">Nach Änderungen <strong>zuerst speichern</strong>, danach „Nächstes Backup prüfen“ öffnen.</p>
</div>
<details class="source-secondary-details source-selection-help">
<summary>Hinweise zur Auswahl</summary>
<ul>
<li>Das System sowie lokale Boot- und USB-Datenträger bleiben bei der lokalen Grundregel enthalten, sofern sie nicht ausgeschlossen wurden. Das gilt auch für bereits eingebundene lokale Laufwerke unter Automount-Bereichen.</li>
<li>Netzfreigaben zuerst einbinden und danach einzeln auswählen. Automount-Sammelbereiche werden nicht pauschal aktiviert.</li>
<li>Fehlt eine ausdrücklich ausgewählte Quelle beim Backup-Start, wird der Start blockiert. Sie wird nicht unbemerkt ausgelassen.</li>
<li>Nicht pauschal /media ausschliessen, wenn dort auch Nutzdaten liegen. Vorhandene Backup-Ausschlüsse haben weiterhin Vorrang.</li>
</ul>
</details>
<noscript>Die interaktive Laufwerksauswahl benötigt JavaScript. Die bisher gespeicherte Auswahl bleibt unverändert.</noscript>
</details>
</fieldset>

<fieldset class="schedule-card wide" id="backup-method-settings">
<legend>Sicherungsverfahren $info_metadata_mode</legend>
<div class="settings-subtitle">Passendes Sicherungsverfahren für das verwendete Backup-Ziel</div>
<div class="metadata-default-note"><strong>Standardeinstellung:</strong> Linux-Dateisicherung. Für NAS mit eingeschränkten Linux-Dateirechten Portable Sicherung prüfen. Bestehende Einstellungen werden nicht automatisch geändert.</div>
<div class="schedule-modes metadata-modes">
<label><input data-role="none" type="radio" name="metadata_mode" value="native-strict"$native_strict_checked><span class="metadata-profile-copy"><span class="metadata-profile-title"><strong>Linux-Dateisicherung</strong><span class="metadata-default-badge">Standard</span>$info_metadata_native</span><span class="metadata-profile-summary">Geeignete Linux-Ziele wie ext4, xfs und btrfs; Dateirechte und Metadaten direkt speichern.</span></span></label>
<label><input data-role="none" type="radio" name="metadata_mode" value="portable-archive"$portable_archive_checked><span class="metadata-profile-copy"><span class="metadata-profile-title"><strong>Portable Sicherung</strong>$info_metadata_portable</span><span class="metadata-profile-summary">Für NAS und andere Ziele mit eingeschränkten Linux-Dateirechten. Metadaten innerhalb des Backupformats; System-Restore offline.</span></span></label>
</div>
<details class="repository-setup" id="portable-repository-panel" data-config-loaded="$config_loaded"$repository_setup_hidden>
<summary>Einrichtung für platzsparende Sicherungsstände</summary>
<p><strong>Nur für Portable Sicherung mit platzsparenden Sicherungsständen.</strong> Für portable Vollbackups ist diese Einrichtung nicht erforderlich. Ziel und Root-Freigabe zuerst speichern. Vorhandene Vollarchive bleiben unverändert.</p>
<p>Der Backup-Speicher wird verschlüsselt. Die Wiederherstellungsdatei enthält den geheimen Schlüssel: ausserhalb dieses LoxBerry sicher aufbewahren, nicht im Forum oder mit Diagnosepaketen teilen. Ohne passenden Schlüssel ist nach einem Geräteverlust kein Restore möglich. Die Datei ersetzt nicht die Sicherungsdaten auf dem NAS.</p>
<div id="repository-status" role="status" aria-live="polite">Status noch nicht geladen. Es wird nichts automatisch eingerichtet.</div>
<button data-role="none" type="button" id="repository-status-refresh">Status prüfen</button>
<div class="repository-actions">
<div class="repository-action"><button data-role="none" type="submit" form="repository-init-form"$config_action_disabled>1. Repository am gespeicherten Ziel einrichten</button></div>
<div class="repository-action"><button data-role="none" type="submit" form="repository-key-export-form"$config_action_disabled>2. Geheime Wiederherstellungsdatei herunterladen</button></div>
<div class="repository-action">
<label class="checkline"><input data-role="none" type="checkbox" name="recovery_key_saved" value="1" form="repository-confirm-key-form" required><span>Ich habe die heruntergeladene Wiederherstellungsdatei ausserhalb dieses LoxBerry sicher aufbewahrt und kann sie dort wieder öffnen.</span></label>
<button data-role="none" type="submit" form="repository-confirm-key-form"$config_action_disabled>3. Sichere Aufbewahrung bestätigen</button>
</div>
</div>
<p class="muted">Diese Aktionen starten kein Backup und verändern die Sicherungsart nicht. Ein Download ersetzt weder die Vorprüfung noch einen Wiederherstellungstest.</p>
<p>Danach <strong>Platzsparende Sicherungsstände</strong> wählen, unter <strong>Sicherungsart / Zusatzexport</strong> den automatischen tar.gz-Export ausschalten, speichern und <strong>Nächstes Backup prüfen</strong> ausführen. Für den Offline-Restore ist zusätzlicher Linux-Zwischenspeicher für den vollständigen Stand plus Reserve nötig. <a href="https://github.com/herdan75/LoxBerry-Plugin-HostBackup/blob/develop/docs/PORTABLE-REPOSITORY.md" target="_blank" rel="noopener noreferrer">Einrichtung und Wiederherstellung im Detail</a></p>
</details>
<details class="metadata-advanced" id="metadata-advanced"$metadata_advanced_open>
<summary>Erweiterte Einstellungen <span id="metadata-advanced-selection"></span></summary>
<p>Für besondere Ziele und bestehende Konfigurationen. Diese Verfahren sind nicht für jede Netzfreigabe geeignet; die Zielprüfung bleibt erforderlich.</p>
<div class="schedule-modes metadata-modes">
<label><input data-role="none" type="radio" name="metadata_mode" value="network-compatible"$network_compatible_checked><span class="metadata-profile-copy"><span class="metadata-profile-title"><strong>Dateisicherung mit reduzierten Metadaten</strong>$info_metadata_network</span><span class="metadata-profile-summary">Ohne xattrs und File Capabilities. Eigentümer, Rechte, ACLs und Links bleiben erforderlich.</span></span></label>
<label><input data-role="none" type="radio" name="metadata_mode" value="fake-super"$fake_super_checked><span class="metadata-profile-copy"><span class="metadata-profile-title"><strong>Metadaten in Dateiattributen speichern</strong>$info_metadata_fake_super</span><span class="metadata-profile-summary">Benötigt zuverlässig unterstützte user.*-Dateiattribute auf dem Ziel.</span></span></label>
</div>
</details>
</fieldset>

<fieldset class="schedule-card wide" id="backup-type-settings">
<legend>Sicherungsart $info_backup_mode</legend>
<div class="settings-subtitle">Vollständig neu speichern oder vorhandene Daten wiederverwenden</div>
<div class="schedule-modes">
<label><input data-role="none" type="radio" name="backup_mode" value="full"$full_mode_checked> Vollbackup</label>
<label><input data-role="none" type="radio" name="backup_mode" value="snapshot"$snapshot_mode_checked> Platzsparende Sicherungsstände</label>
</div>
<div class="backup-extra-export" id="backup-extra-export">
<div class="settings-subtitle">Zusatzexport</div>
<label class="checkline">
<input data-role="none" type="checkbox" name="create_export_after_backup" value="1"$cfg_create_export>
<span>Nach jedem Backup ein tar.gz-Archiv erstellen $info_export</span>
</label>
<p>Optionaler zusätzlicher Export; benötigt mehr Speicher und Zeit. Bei portablen platzsparenden Sicherungsständen nicht verfügbar: die Option ausdrücklich deaktivieren. Sie wird nicht automatisch geändert.</p>
</div>
</fieldset>

<fieldset class="schedule-card wide">

<legend>Automatische Backups $info_schedule</legend>

<div class="settings-subtitle">Definition automatische Backups</div>

<label class="checkline schedule-enable">
<input data-role="none" type="checkbox" name="schedule_enabled" value="1"$cfg_schedule_enabled>
<span>Zeitplan aktivieren</span>
</label>

<div class="schedule-modes">
<label><input data-role="none" type="radio" name="schedule_mode" value="daily"$daily_checked> Täglich</label>
<label><input data-role="none" type="radio" name="schedule_mode" value="weekly"$weekly_checked> Wöchentlich</label>
<label><input data-role="none" type="radio" name="schedule_mode" value="monthly"$monthly_checked> Monatlich</label>
</div>

<label>
<span>Startzeit $info_time</span>
<input data-role="none" class="schedule-time-input" name="schedule_time" type="time" value="$cfg_schedule_time">
</label>

<details class="schedule-detail" data-schedule-panel="weekly">
<summary>Wochentage $info_weekdays</summary>
<div class="choice-grid">
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="1"$weekday_checked[1]> Montag</label>
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="2"$weekday_checked[2]> Dienstag</label>
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="3"$weekday_checked[3]> Mittwoch</label>
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="4"$weekday_checked[4]> Donnerstag</label>
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="5"$weekday_checked[5]> Freitag</label>
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="6"$weekday_checked[6]> Samstag</label>
<label><input data-role="none" type="checkbox" name="schedule_weekdays" value="0"$weekday_checked[0]> Sonntag</label>
</div>
</details>

<details class="schedule-detail" data-schedule-panel="monthly">
<summary>Tage im Monat $info_monthdays</summary>
<div class="day-grid">
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="1"$monthday_checked[1]> 1</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="2"$monthday_checked[2]> 2</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="3"$monthday_checked[3]> 3</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="4"$monthday_checked[4]> 4</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="5"$monthday_checked[5]> 5</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="6"$monthday_checked[6]> 6</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="7"$monthday_checked[7]> 7</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="8"$monthday_checked[8]> 8</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="9"$monthday_checked[9]> 9</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="10"$monthday_checked[10]> 10</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="11"$monthday_checked[11]> 11</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="12"$monthday_checked[12]> 12</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="13"$monthday_checked[13]> 13</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="14"$monthday_checked[14]> 14</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="15"$monthday_checked[15]> 15</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="16"$monthday_checked[16]> 16</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="17"$monthday_checked[17]> 17</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="18"$monthday_checked[18]> 18</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="19"$monthday_checked[19]> 19</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="20"$monthday_checked[20]> 20</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="21"$monthday_checked[21]> 21</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="22"$monthday_checked[22]> 22</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="23"$monthday_checked[23]> 23</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="24"$monthday_checked[24]> 24</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="25"$monthday_checked[25]> 25</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="26"$monthday_checked[26]> 26</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="27"$monthday_checked[27]> 27</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="28"$monthday_checked[28]> 28</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="29"$monthday_checked[29]> 29</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="30"$monthday_checked[30]> 30</label>
<label><input data-role="none" type="checkbox" name="schedule_monthdays" value="31"$monthday_checked[31]> 31</label>
</div>
</details>

<details class="schedule-detail" data-schedule-panel="monthly">
<summary>Monate $info_months</summary>
<div class="choice-grid month-grid">
<label><input data-role="none" type="checkbox" name="schedule_months" value="*"$all_months_checked> Alle Monate</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="1"$month_checked[1]> Jan</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="2"$month_checked[2]> Feb</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="3"$month_checked[3]> März</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="4"$month_checked[4]> Apr</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="5"$month_checked[5]> Mai</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="6"$month_checked[6]> Jun</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="7"$month_checked[7]> Jul</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="8"$month_checked[8]> Aug</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="9"$month_checked[9]> Sep</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="10"$month_checked[10]> Okt</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="11"$month_checked[11]> Nov</label>
<label><input data-role="none" type="checkbox" name="schedule_months" value="12"$month_checked[12]> Dez</label>
</div>
</details>

</fieldset>

<fieldset class="schedule-card wide settings-group">
<legend>Skripte und Ausschlüsse</legend>

<div class="settings-subtitle">Vor- und Nachbearbeitung</div>

<div class="settings-form nested-settings">

<label>
<span>Skript vor dem Backup $info_pre_hook</span>
<input data-role="none" class="hook-input" name="pre_backup_hook" value="$cfg_pre_hook">
</label>

<label>
<span>Skript nach dem Backup $info_post_hook</span>
<input data-role="none" class="hook-input" name="post_backup_hook" value="$cfg_post_hook">
</label>

<label class="wide">
<span>Vom Backup ausschliessen $info_excludes</span>
<textarea data-role="none" name="rsync_extra_excludes" rows="5">$cfg_excludes</textarea>
</label>

<input data-role="none" type="hidden" name="runtime_logs_present" value="1">
<label class="checkline">
<input data-role="none" type="checkbox" name="include_runtime_logs" value="1"$cfg_include_runtime_logs aria-describedby="runtime-logs-note">
<span>Flüchtige LoxBerry-Diagnoseprotokolle mitsichern $info_runtime_logs</span>
</label>
<p id="runtime-logs-note" class="runtime-logs-note">Standardmässig ausgeschaltet. Nur zur Fehlersuche aktivieren: Ändern sich z. B. Logdateien während des Backups, kann die Sicherung abbrechen.</p>

</div>

</fieldset>

<fieldset class="schedule-card wide settings-group" id="options-permissions-settings">
<legend>Optionen und Freigaben</legend>

<label class="checkline root-confirm">
<input data-role="none" type="checkbox" name="root_permission_ack" value="1"$cfg_root_permission_ack required>
<span>Root-Freigabe bestätigen $info_root</span>
</label>

<details class="schedule-detail mail-detail">
<summary>Mailbenachrichtigung $info_mail</summary>

<label class="checkline">
<input data-role="none" type="checkbox" name="mail_notify_enabled" value="1"$cfg_mail_notify_enabled>
<span>Mailbenachrichtigung aktivieren</span>
</label>

<div class="settings-form nested-settings mail-settings">
<label class="wide">
<span>Mailadresse $info_mail_to</span>
<input data-role="none" type="email" name="mail_notify_to" value="$cfg_mail_notify_to" placeholder="leer = LoxBerry-Standardadresse">
</label>

<label class="wide">
<span>Ereignisse $info_mail_events</span>
<div class="choice-grid mail-event-grid">
<label><input data-role="none" type="checkbox" name="mail_notify_success" value="1"$cfg_mail_notify_success> Backup erfolgreich</label>
<label><input data-role="none" type="checkbox" name="mail_notify_failure" value="1"$cfg_mail_notify_failure> Fehler</label>
<label><input data-role="none" type="checkbox" name="mail_notify_stopped" value="1"$cfg_mail_notify_stopped> Abbruch</label>
<label><input data-role="none" type="checkbox" name="mail_notify_restore" value="1"$cfg_mail_notify_restore> Restore</label>
</div>
</label>
</div>
</details>

<input data-role="none" type="hidden" name="stop_docker_before_backup" value="">

<details class="stop-target-panel">
<summary>Zu stoppende Dienste vor dem Backup $info_stop_targets</summary>
<div id="stop-targets-list" class="stop-targets-list loading">
<span class="mini-spinner" aria-hidden="true"></span>
<span>Dienste und Container werden geladen...</span>
</div>
<div id="stop-targets-status" class="stop-target-status" role="status" aria-live="polite" aria-atomic="true"></div>
</details>

<details class="maintenance-card" id="maintenance-settings-panel">
<summary>Erweiterte Aufbewahrung und Integritätsprüfung $action_help{'maintenance-settings'}</summary>
<p>Standard ist die Anzahl oben unter „Anzahl Backups behalten“. Optional können Tages-, Wochen- und Monatsstände aufbewahrt werden. Geschützte Backups und die letzte geeignete Sicherung bleiben erhalten.</p>
<div class="settings-form nested-settings maintenance-settings">
<label><span>Aufbewahrungsart $action_help{'retention-mode'}</span><select data-role="none" name="retention_mode" form="maintenance-settings-form"><option value="count"$retention_count_selected>Anzahl Backups (Standard)</option><option value="gfs"$retention_gfs_selected>Tages-, Wochen- und Monatsstände</option></select></label>
<div class="retention-help-note">Tages-, Wochen- und Monatsstände: Bedeutung und Standardwerte $action_help{'retention-buckets'}</div>
<label><span>Tagesstände behalten</span><input data-role="none" name="keep_daily" form="maintenance-settings-form" type="number" min="0" max="3650" required value="$maintenance_values{keep_daily}"></label>
<label><span>Wochenstände behalten</span><input data-role="none" name="keep_weekly" form="maintenance-settings-form" type="number" min="0" max="520" required value="$maintenance_values{keep_weekly}"></label>
<label><span>Monatsstände behalten</span><input data-role="none" name="keep_monthly" form="maintenance-settings-form" type="number" min="0" max="120" required value="$maintenance_values{keep_monthly}"></label>
<label><span>Task-Logs aufbewahren (Tage) $action_help{'log-retention'}</span><input data-role="none" name="log_retention_days" form="maintenance-settings-form" type="number" min="1" max="3650" required value="$maintenance_values{log_retention_days}"></label>
<label><span>Quarantäne aufbewahren (Tage) $action_help{'quarantine-retention'}</span><input data-role="none" name="quarantine_retention_days" form="maintenance-settings-form" type="number" min="1" max="3650" required value="$maintenance_values{quarantine_retention_days}"></label>
<label class="checkline"><input data-role="none" name="integrity_enabled" form="maintenance-settings-form" type="checkbox" value="1"$integrity_checked><span>Regelmässige Prüfsummenprüfung aktivieren (Standard: aus) $action_help{'integrity-enabled'}</span></label>
<label><span>Prüfintervall (Tage) $action_help{'integrity-interval'}</span><input data-role="none" name="integrity_interval_days" form="maintenance-settings-form" type="number" min="1" max="365" required value="$maintenance_values{integrity_interval_days}"></label>
</div>
<p class="muted">Prüfsummen erkennen Änderungen seit ihrer ersten Erfassung; sie beweisen keinen erfolgreichen Restore. Fehlt eine Vergleichsbasis, wird sie zuerst angelegt. Prüfungen verursachen zusätzliche Lesezugriffe.</p>
<div class="maintenance-actions">
<button data-role="none" type="submit" form="maintenance-settings-form"$config_action_disabled>Wartungseinstellungen speichern</button>
<span class="maintenance-preview-action"><button data-role="none" type="submit" form="maintenance-preview-form"$config_action_disabled>Löschvorschau anzeigen</button>$action_help{'maintenance-preview'}</span>
</div>
<p class="muted">Die Vorschau löscht nichts. Erst die separate Bestätigung führt genau die geprüfte Auswahl aus; bei zwischenzeitlichen Änderungen muss neu geprüft werden.</p>
</details>

</fieldset>

</fieldset>

</form>

<!-- Independent action forms avoid nesting forms inside the settings form. -->
<form data-ajax="false" method="post" id="repository-init-form" hidden>$csrf_html
<input data-role="none" type="hidden" name="action" value="repository-init">
</form>
<form data-ajax="false" method="post" id="repository-key-export-form" hidden>$csrf_html
<input data-role="none" type="hidden" name="action" value="repository-key-export">
</form>
<form data-ajax="false" method="post" id="repository-confirm-key-form" hidden>$csrf_html
<input data-role="none" type="hidden" name="action" value="repository-confirm-key">
</form>
<form data-ajax="false" method="post" id="maintenance-settings-form" hidden>$csrf_html
<input data-role="none" type="hidden" name="action" value="maintenance-config">
</form>
<form data-ajax="false" method="post" id="maintenance-preview-form" class="maintenance-preview-form" hidden>$csrf_html
<input data-role="none" type="hidden" name="action" value="maintenance-preview">
</form>

<aside class="settings-change-popup" id="settings-change-popup" role="region" aria-live="polite" aria-hidden="true" aria-labelledby="settings-change-title">
<div class="settings-change-popup-header">
<div>
<strong id="settings-change-title">Ungespeicherte Änderungen</strong>
<span>Diese Einstellungen wurden noch nicht übernommen.</span>
</div>
<button data-role="none" type="button" id="settings-change-toggle" aria-expanded="false" aria-controls="settings-change-list">Details anzeigen</button>
</div>
<ul id="settings-change-list" class="settings-change-list" hidden></ul>
<button data-role="none" class="primary settings-change-save" type="submit" form="settings-save-form"$config_action_disabled>Änderungen speichern</button>
</aside>

<fieldset class="schedule-card wide settings-group config-card">
<legend>Konfiguration verwalten</legend>

<div class="settings-subtitle">Plugin-Konfiguration</div>

<div class="config-actions">
<button data-role="none" type="submit" form="settings-save-form"$config_action_disabled>Plugineinstellungen speichern</button>
</div>

<div class="settings-subtitle config-subtitle">Einstellungsdatei sichern und wiederherstellen</div>

<div class="config-actions">

<form data-ajax="false" method="get" class="inline-form">
<input data-role="none" type="hidden" name="action" value="download-config">
<button data-role="none" type="submit"$config_action_disabled>Einstellungen exportieren</button>
$info_config_export
</form>

<form data-ajax="false" method="post" action="?action=import-config" enctype="multipart/form-data" class="inline-form">
$csrf_html
<input data-role="none" type="hidden" name="action" value="import-config">
<input data-role="none" class="config-file" type="file" name="settings_file" accept="application/json,.json">
<button data-role="none" type="submit">Einstellungen importieren</button>
$info_config_import
</form>
</div>
</fieldset>

</section>

<section class="panel backups-panel" id="backups">

<h2>Backups $info_table</h2>
<div class="panel-content" id="backup-list-tools">
<span role="status" aria-live="polite" id="backup-list-message"></span>
<button data-role="none" type="button" id="backup-list-retry" hidden>Liste aktualisieren</button>
</div>

<fieldset class="backup-content">
<legend>Verwaltung Backups</legend>

<form data-ajax="false" class="import" method="post" action="?action=import" enctype="multipart/form-data">

$csrf_html
<input data-role="none" type="hidden" name="action" value="import">

<input data-role="none" class="config-file" type="file" name="backup_archive" accept="application/gzip,application/x-gzip,.tar.gz,.tgz">

<button data-role="none" type="submit">Externes Backup importieren</button>$info_import

</form>

<table>

<thead>
<tr>
<th>ID</th>
<th>Status</th>
<th>Host</th>
<th>Grösse</th>
<th>Dateien</th>
<th>Fertiggestellt</th>
<th>Export</th>
<th>Aktionen</th>
</tr>
</thead>

<tbody id="backup-list-body">
<tr><td colspan="8" class="empty"><span class="mini-spinner"></span> Backup-Liste wird geladen...</td></tr>
HTML


print <<HTML;
</tbody>
</table>
</fieldset>
HTML

if ($browse_id) {
  my $safe_browse_id = escapeHTML($browse_id);
  my $safe_browse_path = escapeHTML($browse_path || '/');
  my $close_browse_url = base_url_with_active_task() . '#backups';

  print qq{
<button data-role="none" type="button" data-show-view="backup-browser" aria-controls="backup-browser" aria-expanded="false" hidden>Dateiansicht wieder anzeigen</button>
<div class="subpanel" id="backup-browser" tabindex="-1" role="region" aria-labelledby="backup-browser-heading">
<div class="detail-header">
<h3 id="backup-browser-heading">Dateien in Backup <code>$safe_browse_id</code></h3>
<a data-ajax="false" data-skip-scroll-save="1" data-close-view="backup-browser" class="button-link" href="$close_browse_url">Ansicht schliessen</a>
</div>
<p>Pfad: <code>$safe_browse_path</code></p>
<details><summary>Datei oder Ordner getrennt wiederherstellen $action_help{'restore-files'}</summary>
<form data-ajax="false" method="post" class="partial-restore-form" action="#server-action-notice">$csrf_html
<input data-role="none" type="hidden" name="action" value="restore-files"><input data-role="none" type="hidden" name="backup_id" value="$safe_browse_id">
<label><span>Pfad innerhalb des Backups, ohne führenden Schrägstrich</span><input data-role="none" type="text" name="path" required placeholder="etc/hostname"></label>
<label><span>Bestehendes Zielverzeichnis</span><input data-role="none" type="text" name="destination" required placeholder="/media/usb/Daten/Wiederherstellung"></label>
<p>Die Dateien werden in einen neuen, eindeutig benannten Unterordner geschrieben. Vorhandene Dateien werden dabei nicht überschrieben.</p>
<button data-role="none" type="submit">Getrennte Wiederherstellung starten</button></form></details>
<section class="inline-notice warning">Der Datei-Explorer dient nur zur Ansicht des Backup-Inhalts. F&uuml;r eine vollst&auml;ndige Wiederherstellung bitte den Restore-Button des gew&uuml;nschten Backups verwenden. Bei inkrementellen Snapshots sind kleine Gr&ouml;ssen normal: Unver&auml;nderte Dateien werden per Hardlink geteilt und belegen nicht mehrfach Speicher.</section>
};

  if ($browse_error) {
    print qq{<section class="notice error"><pre>$browse_error</pre></section>};
  } elsif ($browse_data && ref($browse_data->{items}) eq 'ARRAY') {
    if (length $browse_path) {
      my @parts = split m{/+}, $browse_path;
      pop @parts;
      my $parent = join '/', @parts;
      my $parent_url = url_with_active_task(browse_id => $browse_id, path => $parent) . '#backup-browser';
      print qq{<p><a data-ajax="false" href="$parent_url">Eine Ebene höher</a></p>};
    }

    print qq{
<table>
<thead>
<tr>
<th>Name</th>
<th>Typ</th>
<th>Grösse</th>
<th>Aktion</th>
</tr>
</thead>
<tbody>
};

    for my $item (@{$browse_data->{items}}) {
      my $name = escapeHTML($item->{name} || '');
      my $type = escapeHTML($item->{type} || '');
      my $path = $item->{path} || '';
      my $size = int(($item->{size} || 0) / 1024);
      my $open = '-';

      if (($item->{type} || '') eq 'directory') {
        my $url = url_with_active_task(browse_id => $browse_id, path => $path) . '#backup-browser';
        $open = qq{<a data-ajax="false" href="$url">Öffnen</a>};
      }

      print qq{
<tr>
<td>$name</td>
<td>$type</td>
<td>${size} KB</td>
<td>$open</td>
</tr>
};
    }

    print qq{
</tbody>
</table>
};
  }

  print qq{</div>};
}

print qq{</section>};

if ($restore_id) {
  my $safe_restore_id = escapeHTML($restore_id);
  my $safe_destination = escapeHTML($restore_destination);
  my $safe_map = escapeHTML($restore_map);
  my $close_restore_url = base_url_with_active_task() . '#backups';
  my $degraded_confirmation = '';
  my $offline_notice = '';
  my $restore_submit_disabled = '';
  if ($restore_check) {
    my $degraded_required = $restore_check->{requires_degraded_confirmation} ? ' required' : '';
    $degraded_confirmation = qq{
<label class="checkline root-confirm">
<input data-role="none" type="checkbox" name="confirm_degraded" value="1"$degraded_required>
<span>Nur bei einem entsprechenden Prüfergebnis: Ich akzeptiere die in der Restore-Vorschau genannten Einschränkungen, etwa fehlende xattrs/File Capabilities oder andere unvollständige Metadaten.</span>
</label>};
  }
  if ($restore_check && $restore_check->{requires_offline_restore}) {
    $offline_notice = '<section class="inline-notice warning">Diese portable Sicherung kann nicht aus der Weboberfl&auml;che zur&uuml;ckgespielt werden. Starte den Restore in einer Rescue-/Offline-Umgebung mit <code>HOSTBACKUP_OFFLINE_RESTORE=1</code>.</section>';
    $restore_submit_disabled = ' disabled';
  }

  print qq{
<button data-role="none" type="button" data-show-view="restore-panel" aria-controls="restore-panel" aria-expanded="false" hidden>Restore-Auswahl wieder anzeigen</button>
<section class="panel restore-panel" id="restore-panel" tabindex="-1" aria-labelledby="restore-panel-heading">
<h2 id="restore-panel-heading">Restore</h2>
<fieldset class="backup-content">
<legend>Wiederherstellung vorbereiten</legend>
<p>Restore nur in Rescue-/Testumgebung verwenden.</p>
<div class="subpanel">
<div class="detail-header">
<h3>Ausgewähltes Backup: <code>$safe_restore_id</code></h3>
<a data-ajax="false" data-skip-scroll-save="1" data-close-view="restore-panel" class="button-link" href="$close_restore_url">Restore-Auswahl schliessen</a>
</div>
};

  if ($restore_error) {
    print qq{<section class="notice error"><pre>$restore_error</pre></section>};
  }

  if ($restore_check) {
    my $check_status = escapeHTML($restore_check->{status} || 'unbekannt');
    print qq{<p><strong>Restore-Check:</strong> $check_status</p>};

    if (ref($restore_check->{warnings}) eq 'ARRAY' && @{$restore_check->{warnings}}) {
      print '<ul class="warnings">';
      for my $warning (@{$restore_check->{warnings}}) {
        print '<li>' . escapeHTML($warning) . '</li>';
      }
      print '</ul>';
    }

    if (ref($restore_check->{notices}) eq 'ARRAY' && @{$restore_check->{notices}}) {
      print '<section class="inline-notice info"><strong>Hinweis:</strong><ul>';
      for my $notice (@{$restore_check->{notices}}) {
        print '<li>' . escapeHTML($notice) . '</li>';
      }
      print '</ul></section>';
    }

    if (ref($restore_check->{checks}) eq 'ARRAY') {
      print '<table class="check-table"><thead><tr><th>Prüfung</th><th>Status</th><th>Wert</th></tr></thead><tbody>';
      for my $check (@{$restore_check->{checks}}) {
        my $name = escapeHTML($check->{name} || '');
        my $ok = $check->{ok} ? 'ok' : 'nicht ok';
        my $value = escapeHTML($check->{value} || '');
        print qq{<tr><td>$name</td><td>$ok</td><td>$value</td></tr>};
      }
      print '</tbody></table>';
    }
  }

  my $safe_plan = escapeHTML($restore_plan);
  my $plan_state = length($safe_plan) ? ' open' : ' hidden';
  my $plan_text_state = length($safe_plan) ? '' : ' hidden';
  my $plan_notice = 'Vor dem Start die Vorschau für das ausgewählte Ziel prüfen.';
  if ($q->request_method eq 'POST' && $action eq 'restore-backup' && $q->param('restore_preview_only')) {
    $plan_notice = $error || 'Vorschau erstellt. Bitte die Angaben unten prüfen. Es wurde kein Restore gestartet.';
  }

  print qq{
<section class="inline-notice warning">Achtung: Ein Restore kann das aktuelle System &uuml;berschreiben und sollte nur mit einem gepr&uuml;ften Backup durchgef&uuml;hrt werden.</section>
<form data-ajax="false" method="post" class="restore-start-form" action="#server-action-notice">
$csrf_html
<input data-role="none" type="hidden" name="action" value="restore-backup">
<input data-role="none" type="hidden" name="backup_id" value="$safe_restore_id">
<input data-role="none" type="hidden" name="preview_binding" value="$shown_binding">
$offline_notice
$degraded_confirmation
<label><span>Restore-Ziel (bestehendes Verzeichnis) $action_help{'restore-destination'}</span><input data-role="none" type="text" name="restore_destination" value="$safe_destination" required></label>
<p class="muted">Mit / wird das aktuelle System wiederhergestellt. Für einen vorbereiteten Offline-Datenträger dessen Einhängepfad eintragen. Separate Daten-Volumes werden nur mit ausdrücklicher Zuordnung wiederhergestellt.</p>
<details><summary>Volume-Zuordnung für zusätzliche Datenträger $action_help{'restore-volumes'}</summary><label><span>Zuordnung als JSON-Liste; leer lassen mit []</span><textarea data-role="none" name="restore_volume_map" rows="3">$safe_map</textarea></label><p class="muted">Beispiel: [&#123;&quot;source&quot;:&quot;/media/usb/Daten&quot;,&quot;destination&quot;:&quot;/mnt/recovery-root/media/usb/Daten&quot;&#125;]. Beide Ziele müssen bereits eingehängt beziehungsweise angelegt sein.</p></details>
<span class="action-with-help"><button data-role="none" type="button" data-restore-preview>Restore-Vorschau erstellen</button>$action_help{'restore-preview'}</span>
<noscript><button type="submit" name="restore_preview_only" value="1" formnovalidate formaction="#restore-plan-notice">Vorschau ohne JavaScript erstellen</button></noscript>
<p id="restore-plan-notice" class="muted" role="status" tabindex="-1">$plan_notice</p>
<details id="restore-plan-details" class="restore-plan-details"$plan_state><summary>Restore-Vorschau</summary><pre id="restore-plan-output" class="terminal"$plan_text_state>$safe_plan</pre></details>
<label>
<span>Backup-ID zur Sicherheitsbestätigung eingeben</span>
<input data-role="none" type="text" name="restore_challenge" value="" autocomplete="off" required pattern="[A-Za-z0-9._-]+" placeholder="$safe_restore_id">
</label>
<label class="checkline root-confirm">
<input data-role="none" type="checkbox" name="confirm_restore" value="1" required>
<span>Ich bestätige die Wiederherstellung dieses Backups am Ziel der geprüften Vorschau.</span>
</label>
<span class="action-with-help"><button data-role="none" class="danger" type="submit"$restore_submit_disabled>Restore starten</button>$action_help{'restore-start'}</span>
</form>
</div>
</fieldset>
</section>
};
}

print <<HTML;

</main>

<script src="$script_url" defer></script>

HTML

LoxBerry::Web::lbfooter();
