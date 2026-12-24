# LoxBerry Host Backup

**Stabile Version: 1.2.6 vom 10.12.2026.**

**Automatisches Update bei aktiviertem Pre-Release-Kanal** · [1.2.7-beta vom 24.12.2026](docs/RELEASE-1.2.7-beta.md)

Dateibasiertes Host-Backup und Restore für LoxBerry, Docker und Linux-Dienste:
lokale und portable NAS-Sicherungen, Vollbackups, platzsparende Sicherungsstände,
Zeitplanung, Datenquellenauswahl und Integritätsprüfung.

[Download und Update](#installation) · [Release Notes 1.2.6](docs/RELEASE-1.2.6.md) ·
[Versionsverlauf](CHANGELOG.md)

## Aktualisierte 1.2.7-beta

Die aktualisierte Beta prüft beim Speichern am gleichen Pfad die bisherige
Zielregistrierung. Bei einem Zielkonflikt die ursprüngliche Freigabe wieder
verbinden und die Markerdatei prüfen. Verdeckte Netzwerkfreigaben werden
ausgeblendet. Ein individuelles Importlimit bleibt beim Speichern erhalten.

Flüchtige Diagnoseprotokolle sind standardmässig ausgeschlossen. Die Auswahl
lässt sich jetzt ein- und ausschalten. Eine bereits gespeicherte Auswahl
bleibt beim Update erhalten.

Die erste und die aktualisierte Beta zeigen beide die Version `1.2.7` an.
Wer die erste Beta installiert hat, erhält bei gleicher Versionsnummer kein
automatisches Update. In diesem Fall das aktuelle ZIP von der
[GitHub-Release-Seite](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.7-beta)
anhand der SHA-256-Prüfsumme prüfen und über die bestehende Installation einspielen.
[Prüfumfang und bekannte Einschränkungen](docs/DEVELOP-1.2.7-VALIDATION.md)

## Neu in 1.2.7-beta

Die Vorprüfung erkennt eine per `autofs` eingebundene SMB-Freigabe auch nach
einem erneuten Einhängen wieder. Eine geänderte Gerätenummer allein löst bei
diesem Ziel keinen Fehler mehr aus. Für bestehende Ziele aus 1.2.6 zuerst
**Nächstes Backup prüfen** ausführen. Die Einstellungen müssen dafür nicht
erneut gespeichert werden. [Hinweise zur Übernahme](docs/RELEASE-1.2.7-beta.md)

## Neu in 1.2.6

Die stabile Version übernimmt die Programmlogik der veröffentlichten
**1.2.6-beta** vom 29.11.2026 unverändert. Wer diese Beta bereits verwendet,
benötigt kein erneutes Funktionsupdate.

- **Live-Status:** Bei Vollbackups, inkrementellen Sicherungen und Inhaltsprüfungen
  zeigt ein Punkt neue Aktivität an. Prozentwerte gibt es nur für einen Schritt mit
  bekanntem Umfang. Bleibt eine Rückmeldung aus, verschwindet der Fortschrittsbalken
  auch bei hängender Statusabfrage. 100 % eines Schritts bedeutet nicht «Backup fertig».
- **Inhaltsprüfung und Prüfbericht:** Bei Linux-Spezialdateien werden Typ und
  Metadaten geprüft, ohne FIFOs, Sockets oder Gerätedateien als Datenstrom zu öffnen.
  Der letzte Prüfbericht lässt sich aus dem Live-Status öffnen und nach Bestätigung
  einzeln löschen. Backup und Prüfbasis bleiben erhalten. Import und Restore
  behalten ihre strengeren Regeln.
- **Planung und Restore:** Mehrere gewählte Monatstage nutzen bei kurzen Monaten
  den vorgesehenen Ersatztermin. Änderungen an Backup, Restore-Ziel oder
  Volume-Zuordnung erfordern vor dem Start eine neue Vorschau – auch ohne JavaScript.
- **Bedienung und Fehlermeldungen:** Aktionen führen zum gewählten Backup, Bericht
  oder Live-Status. Der letzte Fehlerhinweis lässt sich bestätigen, ohne Protokolle
  zu löschen oder offene Dienst-Wiederanläufe auszublenden. Unterbrochene Exporte,
  nicht lesbare Backup-Listen und nicht ermittelbarer Zielspeicher werden als solche
  angezeigt.

## Neu in 1.2.5

- **Container und Mount-Pfade:** Vom Kernel erzeugte Mount-Root-Kennungen mit
  `//deleted` sowie cgroup-Kennungen mit führenden Elternsegmenten werden als
  interne Identitäten erkannt. Unicode-Leerzeichen in Mount-Namen bleiben
  unverändert. Benutzerpfade und Mount-Ziele bleiben streng geprüft; ausgewählte
  verschwundene, ersetzte oder überdeckte Quellen bleiben Fehler.
- **Docker-Vorprüfung:** Kein Docker, eine nicht erreichbare Docker-Engine und
  eine erreichbare Engine ohne laufende Container werden getrennt angezeigt.
  Nicht benötigtes Docker blockiert das Backup nicht. Sind Docker-Stopps
  konfiguriert, muss die erforderliche Engine erreichbar sein.
- **Docker-Zusatzdokumentation:** Auch die Inventarabfrage während des Backups
  hat ein Zeitlimit. Eine nicht erreichbare Engine wird als unbekannter Zustand
  dokumentiert und bricht ohne erforderliche Docker-Stopps die Sicherung nicht
  ab. Schreibfehler am Ziel und echte Stopp-/Wiederanlauffehler bleiben Fehler.
- Keine neuen Sicherungsmodi, keine Änderung gespeicherter Quellen oder Ziele.
  Die Programmlogik entspricht dem veröffentlichten Vorabstand `v1.2.5-beta`
  und dem geprüften Teststand `da034bd`. Für die stabile Freigabe werden nur
  Veröffentlichungsdokumentation, Kanalmetadaten und zugehörige Tests nachgezogen.

**Bei LoxBerry in einem Container:** Gesichert werden die dort sichtbaren und
ausgewählten Quellen. Docker auf dem äusseren Host wird nicht automatisch
erkannt, gestoppt oder mitgesichert. Die Korrektur öffnet keinen Docker-Socket
und verbindet sich nicht selbständig mit einer anderen Engine.

[Prüfumfang und Grenzen für 1.2.5](docs/DEVELOP-1.2.5-VALIDATION.md)

## Neu in 1.2.4

- **LoxPanel 0.9.9:** HostBackup koordiniert dessen Watchdog-Sperre für den
  ausgewählten Container automatisch, vom Stopp bis nach dem Wiederanlaufversuch.
  Kein Image-Update und keine Container-Neuanlage. Die Erkennung prüft das
  tatsächlich unterstützte Sperrprotokoll, nicht nur die Versionsnummer.
- **Weniger unnötige Abbrüche durch Diagnoseprotokolle:** Flüchtige Inhalte in
  bekannten LoxBerry-Logbereichen werden standardmässig bereits aus der Dateiliste
  ausgelassen, für alle Sicherungsverfahren. Verzeichnisstruktur, Rechte und
  Links bleiben erhalten; Daten, Konfigurationen und dauerhafte
  Installationsnachweise werden nicht durch diese Regel ausgeschlossen.
  Die optionale Mitsicherung ist standardmässig aus und kann bei Logrotation
  wieder zu Kopierfehlern führen. Keine pauschale Ausnahme für beliebige
  `.log`-Dateien oder wichtige geänderte Quelldaten.
- **Genauere Quellenprüfung:** Änderungen an vollständig ausgeschlossenen
  Einbindungen blockieren den Lauf nicht mehr. Verschwundene, ersetzte oder neu
  überdeckte ausgewählte Quellen bleiben Fehler. Gültige Docker-Namespace-
  Einbindungen lösen keine falsche Meldung über einen relativen Quellpfad aus.
- **Verständliche Containerdiagnose:** Unerwarteter Wiederanlauf, entfernte IDs
  und nicht erreichbares Docker werden getrennt mit Namen, ID und nächsten
  Schritten angezeigt. Ein unbekannter Verursacher wird nicht als bewiesen
  ausgegeben. Änderungen zwischen abgeschlossenen Backups bleiben möglich.
- **Sicherere Aufbewahrung:** Neue Stände mit Hinweisen verdrängen nicht den
  letzten vollständig geprüften Stand derselben Host-/Formatlinie.

Aus 1.2.1 bis 1.2.3 sind die NAS-Inode-Korrektur, robustere Dienstelisten mit
Zeitlimits, schliessbare Ergebnisansichten, lesbare Prüfberichte, sichere
systemd-Instanznamen und die Behandlung veralteter Docker-Wiederanläufe enthalten.
Nachweislich gelöschte Container-IDs blockieren nach ihrer Prüfung weder neue
Backups noch die Deinstallation; ihr Nachweis bleibt archiviert. Echte offene
Wiederanläufe behalten ihren Schutz, unveränderte Fehler erzeugen nicht mehr
alle fünf Minuten eine Mail. Keine zusätzlichen Sicherungsmodi.

> [!IMPORTANT]
> **LoxPanel und AudioServer4Home:** Die automatische Koordination wurde mit
> LoxPanel **0.9.9** und den bereits unterstützten Sperrvarianten geprüft.
> Bei den veröffentlichten LoxPanel-Versionen **0.3.0 bis 0.7.0** ist weiterhin
> ein Stopp in der eigenen Oberfläche **vor der Vorprüfung** erforderlich;
> danach dort selbst wieder einschalten. Ein blosses `docker stop` genügt nicht.
> **AudioServer4Home wird nicht automatisch koordiniert:** vor der Vorprüfung
> in seiner eigenen Oberfläche stoppen und danach selbst wieder einschalten.
> Keine manuellen Container-Updates oder Starts während der Sicherung.
> Änderungen künftiger Watchdog-Protokolle können eine erneute Prüfung erfordern.

> [!IMPORTANT]
> **Update ohne vorherige Deinstallation.** Aktive Vorgänge beenden lassen,
> Einstellungen exportieren und bewährte Backups behalten. Ziel, Quellen,
> Ausschlüsse, Verfahren und Zeitplan bleiben erhalten. Standard seit 1.2.4:
> flüchtige LoxBerry-Diagnoseprotokolle sind ohne ausdrückliche Freigabe aus.
> Nach dem Update Stop-Auswahl kontrollieren, speichern, **Nächstes Backup prüfen**
> ausführen und ein manuelles Backup samt Wiederanlauf kontrollieren.

> [!IMPORTANT]
> **Erst Einstellungen speichern, dann sichern.** Automatische Backups verwenden
> ausschliesslich die zuletzt gespeicherten Werte. Die Freigabe trotz laufender
> Container garantiert keine konsistenten Datenbanken.

Das Plugin erstellt kein bootfähiges Disk-Image. Portable System-Restores
erfolgen offline; Repository-Stände benötigen das gemeinsame Repository und
den extern gesicherten Wiederherstellungsschlüssel. Ein erfolgreicher
Backup-Abschluss oder eine Inhaltsprüfung ist kein vollständiger System-Restore
und keine Garantie für die Konsistenz weiterlaufender Anwendungen.
Zusätzliche unabhängige Sicherungen und ein eigener Restore-Test bleiben wichtig.

## Zweck

LoxBerry Host Backup ist ein hostnahes Backup- und Restore-Plugin für
LoxBerry-Systeme.

Es soll nicht nur LoxBerry selbst sichern, sondern auch Programme, Dienste und
Daten, die parallel auf demselben Rechner laufen.

Typische Beispiele:

- LoxBerry-Konfiguration und Plugin-Daten
- Docker-Container, Docker-Volumes und Bind-Mounts
- DietPi-/Debian-Dienste und deren Daten
- systemd-Units, Cronjobs, Skripte und native Programme
- Benutzer- und Anwendungsdaten unter `/opt`, `/home`, `/var/lib` usw.

Das Plugin basiert bewusst nicht auf Raspberry-Pi-spezifischen Tools. Es sichert
Dateien mit `rsync`, als portables TAR-Vollbackup oder in einem verschlüsselten
portablen Repository. Der Fokus liegt auf der Wiederherstellung von Diensten,
Daten, Konfigurationen und Systemumgebung, nicht auf einem bootfähigen Disk-Image.

## Plattform-Kompatibilität

Ziel ist eine möglichst breit kompatible Nutzung auf Linux-basierten
LoxBerry-/DietPi-/Debian-Systemen, z. B. Raspberry Pi, ODROID, VM oder x86.

Voraussetzungen:

- Linux mit Bash
- Perl mit `JSON::PP`
- Perl-CGI-Unterstützung für die Weboberfläche
- `rsync` für verzeichnisbasierte Backups und Restores
- Python 3 für die sichere Prüfung importierter Archive
- `tar`, `find`, `awk`, `sed`, `tail`, `base64`, `stat`
- `cron` für automatische Backups
- `sudo` für privilegierte Aktionen aus der Weboberfläche

Für portable Repository-Stände gelten zusätzliche Werkzeug-, Schlüssel- und
Speichervoraussetzungen aus der [Repository-Anleitung](docs/PORTABLE-REPOSITORY.md).
Die checksum-geprüfte Restic-Engine wird für die unterstützten Architekturen mit
dem Pluginpaket geliefert; fehlende Metadaten-Prüfwerkzeuge werden nicht übergangen.

Docker ist optional. Wenn Docker vorhanden ist, kann das Plugin Container
inventarisieren und optional vor dem Backup stoppen sowie danach wieder starten.

Wichtig: Plattformwechsel, z. B. ODROID zu Raspberry Pi oder ARM zu x86, sind
nicht automatisch garantiert. Daten und portable Dienste lassen sich oft
wiederherstellen, hardware- oder architekturspezifische Pakete, Kernelmodule,
Bootloader und Docker-Images können aber manuelle Nacharbeit erfordern.

## Was Gesichert Wird

Das Plugin erstellt:

- kein sektorbasiertes Blockdevice-/Disk-Image
- kein garantiert hardwareunabhängiges Bare-Metal-Komplettimage
- ein dateibasiertes Systembackup als Verzeichniskopie, TAR oder portables Repository

Standardquelle ist `/`.

Standardmässig ausgeschlossen:

- `/proc`
- `/sys`
- `/dev`
- `/run`
- `/tmp`
- `/lost+found`
- `/var/cache`
- das konfigurierte Backup-Ziel selbst

Enthalten sind unter anderem:

- `/etc`
- `/opt`
- `/home`
- `/var/lib`
- gemountete Datenpfade entsprechend der gespeicherten Datenquellenauswahl und
  den zusätzlichen Ausschlüssen
- Docker-Daten, sofern sie im gesicherten Dateisystem liegen
- systemd-Units
- Cronjobs
- LoxBerry-Konfiguration
- Plugin-Daten
- native Anwendungsdaten

## Mailbenachrichtigung

Das Plugin kann nach Backup-, Abbruch- und Restore-Ereignissen eine
Mailbenachrichtigung senden. SMTP-Zugangsdaten werden nicht im Plugin
gespeichert. Wenn im Plugin keine Mailadresse eingetragen ist, verwendet
LoxBerry Host Backup die globale Standardadresse aus der
LoxBerry-Mail-/Benachrichtigungskonfiguration.

Erfolgreiche Backups werden nur per Mail gemeldet und erzeugen keinen
zusaetzlichen Eintrag in der LoxBerry-Notification-Uebersicht. Fehler, Abbruch
und Restore-Ereignisse bleiben bewusst LoxBerry-Notifications, damit kritische
Ereignisse auch im System sichtbar sind.

## Restore Und Migration

Ein Restore kann einem nahezu vollständigen 1:1-System sehr nahe kommen, wenn
das Zielsystem ähnlich ist.

Am zuverlässigsten ist ein Restore bei:

- gleicher CPU-Architektur
- ähnlicher Linux-/DietPi-/Debian-Version
- vergleichbarer Hardware
- identischer oder ähnlicher Docker-Umgebung

Beispiele:

- Raspberry Pi zu Raspberry Pi
- ODROID zu ODROID
- ARM64 zu ARM64
- Debian zu Debian

Plattformwechsel wie ODROID zu Raspberry Pi, ARM zu x86 oder grosse
Distributionssprünge können manuelle Nacharbeiten erfordern. Das betrifft vor
allem Bootloader, Kernelmodule, Netzwerkinterfaces, UUIDs, Mountpoints,
Device Trees und Docker-Images anderer Architektur.

Empfohlenes Restore-Vorgehen:

1. Zielsystem frisch installieren.
2. LoxBerry installieren.
3. Plugin installieren.
4. Backup importieren oder vorhandenen Backup-Pfad eintragen.
5. Restore in einer Rescue-/Testumgebung vorbereiten und prüfen.
6. Restore gezielt durchführen.

Ein Online-Restore auf einem laufenden System ist riskanter, weil Dienste und
Dateien parallel aktiv sein können.
Portable Sicherungen werden ausschliesslich offline wiederhergestellt. Für
Repository-Stände werden die vollständige gemeinsame Datenbasis, die externe
Wiederherstellungsdatei und ausreichend zusätzlicher Linux-Zwischenspeicher
benötigt; der normale Einzelarchiv-Import ersetzt diese Schritte nicht.
Siehe [Offline-Wiederherstellung](docs/PORTABLE-REPOSITORY.md#offline-wiederherstellung).

## Aktueller Validierungsstand

Die [Release Notes für 1.2.6](docs/RELEASE-1.2.6.md) verlinken die Prüfläufe
der übernommenen Beta und die Nachweise für die stabile Freigabe.
Linux-, CIFS-, Browser- und Paketprüfungen ersetzen keinen vollständigen
Restore-Test auf der eigenen Hardware. Die nachfolgenden Zahlen gelten für
frühere Versionen.

### Frühere Prüfstände

Die unverändert übernommene Programmbasis für **1.2.5**, Commit `da034bd`, bestand die
[GitHub-Prüfung 41189024061](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/41189024061):
874 Tests in der Hauptsuite mit zehn zunächst ausgelassenen, später separat
ausgeführten Integrations-/Paketprüfungen; zusätzlich 144 Linux-/CIFS-
Integrationstest-Durchläufe, 15 unprivilegierte Downloadtests, 67 Browserfälle
und acht Paketprüfungen. Zusätzlich waren die
[Beta-Tag-Pipeline 41195340829](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/41195340829)
und die [Beta-Kanalprüfung 41196464065](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/41196464065)
erfolgreich. Diese Nachweise bleiben als historische Vorabprüfungen erhalten.
Die [stabile Tag-Pipeline 43602978550](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/43602978550)
bestand denselben vollständigen Prüfumfang auf Ubuntu 24.04. Das öffentliche
stabile ZIP wurde ohne Anmeldung geladen, bytegleich zum CI-Paket und gegen
68 versionierte Paketdateien sowie zwölf ausführbare Dateimodi geprüft. Seine
40 Laufzeitdateien entsprechen unverändert der Beta. Live-Feeds und abschliessende
Branch-CI bleiben separate Nachweise; die endgültigen Belege stehen in den
[Release Notes](docs/RELEASE-1.2.5.md) und beim
[GitHub-Release](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.5).
Die positive Anwender-Rückmeldung und das Ausbleiben weiterer gemeldeter Probleme
sind keine allgemeine Hardware- oder vollständige System-Restore-Abnahme.

Die Programmbasis von 1.2.4, Commit `62c13f4`, bestand die
[GitHub-Prüfung 39995108339](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/39995108339):
825 Tests mit zehn vorgesehenen Auslassungen, zusätzliche Linux-/CIFS-/Repository-
Prüfungen, 65 Browserprüfungen und acht Paketprüfungen. Die Auslassungen sind keine
bestandenen Einzeltests. Release-Tag, öffentlicher Download und beide Updatekanäle
werden gesondert geprüft; die endgültigen Belege stehen in den
[Release Notes](docs/RELEASE-1.2.4.md) und beim
[GitHub-Release](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.4).

Die folgenden historischen Praxistests sind **kein** vollständiger Hardware-
oder Restore-Nachweis für die aktuelle Version:

- Bash-Syntax für Backend, Postinstall, Restore-Helper und Uninstall
- Perl/CGI-Syntax mit lokalem `CGI.pm`-Stub
- Backend-Kommandos `list`, `config`, `preflight-backup`, `task-status`
- Plugin-ZIP-Paketierung
- Installation und Update über den LoxBerry Plugin Manager
- Weboberfläche auf einem LoxBerry-Testsystem
- Speichern der Einstellungen über die LoxBerry-sudoers-Regel
- Echtes Backup auf LoxBerry-/DietPi-Hardware inklusive Live-Log
- Stoppen und Wiederanlauf ausgewählter Docker-Container und Dienste im Backup-Ablauf
- Export-Archiv nach einem Backup

Noch nicht produktiv validiert:

- echter Restore auf ein frisch installiertes Zielsystem
- Docker-/Datenbank-Konsistenz in allen produktiven Anwendungsszenarien
- Migration zwischen unterschiedlichen CPU-Architekturen

Die Regressionssuite ergänzt Verhaltenstests für Importangriffe, Dienst-Neustart,
Zeitpläne, Ausschlüsse beim Restore, Metadaten-Roundtrips, Downloads, Aufbewahrung,
Inhaltsprüfung und Browserbedienung. Windows-Prüfungen ersetzen die separat
erforderlichen Linux-, NAS- und Offline-Restoretests nicht. Die
[Linux-Abnahme des Teststands 39254c6](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/34759728463)
bestand 191 Tests ohne Skips, alle 14 Browser-Prüfblöcke, Rechte-/Metadatenprüfungen
und den ZIP-Build. Der [nachgebesserte Stand 416e8ff](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/34764161868)
bestand 203 Linux-Tests ohne Skips sowie 15 Browser-Prüfblöcke, einschliesslich
echter konkurrierender Dateisperren und Root-/Webbenutzerprüfungen. Auch der
[übernommene Stand 4da7cf6](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/34764755275)
bestand diese 203 Linux-Tests und 15 Browser-Prüfblöcke. Der
[vorbereitete 1.0.0-Stand c981111](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/35440782063)
bestand 205 Linux-Tests ohne Skips und 15 Browser-Prüfblöcke. Die Release-Pipeline
prüft zusätzlich den tatsächlichen Tag vor dem Veröffentlichen des ZIPs; den
zugehörigen Lauf nennt die [Release-Seite](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.0.0).
Der lokale
Umsetzungs- und Prüfstand wird in [IMPLEMENTATION-2026-09.md](docs/IMPLEMENTATION-2026-09.md)
geführt. Die [GitHub-Prüfläufe](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/workflows/build-plugin.yml?query=branch%3Amain)
zeigen den jeweiligen Commit, die Ergebnisse und das gebaute Testpaket.
Eine echte LoxBerry-/NAS-/Offline-Hardwareabnahme ist damit nicht nachgewiesen
und bleibt für den verlässlichen produktiven Disaster-Recovery-Einsatz separat erforderlich.
Die Veröffentlichung bescheinigt keine bestandene Hardware-Abnahme.

Für die Entwicklungsbasis von 1.2.0-beta wurden zusätzlich Repository- und
Portable-Tests unter Linux sowie auf einem echten, gezielt eingeschränkten
SMB-/CIFS-Mount ausgeführt. Der
[Prüflauf zu 667dca2](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/36098171134)
bezieht sich auf diese Entwicklungsbasis, nicht auf das anschliessend versionierte
Release-Paket. Die [Beta-Release-Notes](docs/RELEASE-1.2.0-beta.md) dokumentieren
die damalige Freigabe. Die [Release Notes für 1.2.0](docs/RELEASE-1.2.0.md)
trennen diese vorhandenen Belege von der Prüfung des stabilen Pakets und Downloads.
Die unveränderte Übernahme als reguläres Release ist kein neuer Hardware-Nachweis.
Reale QNAP-/Synology-Geräte,
Stromausfälle und ein bootfähiger vollständiger Hardware-Restore sind damit
nicht nachgewiesen.

Für 1.2.1-beta kommen gezielte Inode-Parser-, Vorprüfungs- und Startschutztests
sowie ein echter CIFS-Test mit unbekannter Inode-Gesamtzahl hinzu. Unbekannte
Kapazität darf allein nicht blockieren; bekannte erschöpfte Inodes und andere
Pflichtfehler müssen weiterhin blockieren. Die
[Release Notes für 1.2.1-beta](docs/RELEASE-1.2.1.md) trennen die geprüfte
Entwicklungsbasis von Tag-Pipeline, öffentlichem Paket und Kanalaktivierung.
Ein konkretes Synology-/QNAP-Gerät, NFS 4.1 oder ein bootfähiger vollständiger
Hardware-Restore ist damit weiterhin nicht nachgewiesen.

1.2.2-beta übernimmt den geprüften Entwicklungsstand `3242c6a` ohne weitere
Änderungen der Programmlogik. Zusätzliche Tests decken Dienstelisten-Zeitlimits,
CGI-Fehlerantworten, schliessbare Ansichten, Aktionsrouting, Prüfberichte und
konkurrierende Vorgangssperren ab. Browseraktionen verwenden kontrollierte
Backend-Fixtures; sie sind kein Nachweis für das NAS, die produktiven Dienste
oder den laufenden Backup-Prozess eines Anwenders. Paket-/Tag-Prüfung und
Kanalaktivierung bleiben von der Entwicklungsabnahme getrennt; siehe
[Release Notes für 1.2.2-beta](docs/RELEASE-1.2.2.md) und
[Aktionsmatrix im Testplan](docs/DR-TESTPLAN.md#aktionsmatrix-jeder-sichtbare-button-hat-einen-prüfauftrag).

1.2.3-beta wurde nach der Entwicklungsabnahme von `d4e8e38` auch unter dem Tag
`v1.2.3-beta` auf Commit `3818549` vollständig geprüft:
[Tag-CI 39303332839](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/39303332839),
Build und Release erfolgreich. Dazu gehören Namens-/Alias-Tests, vollständige
Backup-Worker-Abläufe, alte Docker-Journale, Installation über einen vorhandenen
Stand sowie Linux-/CIFS-, Browser- und Paketprüfungen. Das öffentliche ZIP ist
ohne Anmeldung erreichbar und stimmt mit dem Workflow-Artefakt überein.
Prüfsumme, Testumfang und getrennten Feed-Nachweis nennen die
[Release Notes](docs/RELEASE-1.2.3.md).

### Weiterhin bekannte Grenzen

- **Speicherbelegung berechnen:** durchsucht alle erkannten Backup-Dateien und
  liefert erst am Ende ein Ergebnis, derzeit ohne Fortschrittsanzeige. Auf
  grossen oder langsamen Zielen kann das lange dauern. Die Browser-Wartefrist
  beträgt eine Stunde; ein Abbruch im Browser beendet den Backend-Aufruf nicht
  zwingend. Ob der gemeldete konkrete Lauf hing oder noch rechnete, ist nicht
  durch eine Live-Diagnose bestätigt.
- **Konkurrierende Prüfaktionen:** Aufwendige Prüf-/Speicheraktionen können
  während einer belegten Vorgangssperre abgewiesen werden. 1.2.2-beta zeigt für
  diesen Sperrkonflikt einen verständlichen Hinweis mit HTTP 409; andere Fehler
  bleiben als Fehler sichtbar. Prüfungen nacheinander ausführen und bei unklarem
  Status nicht wiederholt starten. Das belegt nicht die Ursache eines konkreten
  Stillstands auf dem Anwendergerät.
- Die zurückgestellte AP-14 zur Mail-/Benachrichtigungssemantik bleibt ausgenommen.

## Installation

1. In der LoxBerry-Pluginverwaltung nach Updates suchen oder das unten verlinkte
   Plugin-ZIP unter **Plugins > Plugin installieren** hochladen.
   Der reguläre Kanal liefert **1.2.6**. Wer **1.2.7-beta** automatisch
   erhalten möchte, aktiviert für Host Backup die Updates mit Vorabversionen.
2. Nach der Installation die Plugin-Oberfläche öffnen und bei Neuinstallationen
   die Root-Freigabe bewusst bestätigen.
3. Backup-Ziel auf einem separaten Datenträger, Sicherungsverfahren, Quellen,
   Ausschlüsse und zu stoppende Dienste prüfen.
4. **Änderungen speichern** und **Nächstes Backup prüfen** ausführen.
5. Ein manuelles Testbackup vollständig abschliessen lassen und den Wiederanlauf
   kontrollieren. Anschliessend den eigenen Restore-Test planen.

Die Weboberfläche ist in die normale LoxBerry-Oberfläche eingebettet. Die
LoxBerry-Kopfzeile mit Haus-Symbol und Menü bleibt sichtbar, sodass jederzeit
zur LoxBerry-Administration gewechselt werden kann.

[**Vorabversion 1.2.7-beta herunterladen**](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.7-beta/LoxBerryHostBackup_1.2.7.zip) · [Update-Hinweise](docs/RELEASE-1.2.7-beta.md)

[**Stabile Version 1.2.6 herunterladen**](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.6/LoxBerryHostBackup_1.2.6.zip)

Öffentliche Plugin-ZIPs direkt installieren, **nicht entpacken**.
Ein GitHub-Konto ist für den Release-Download nicht nötig. Nur Downloads aus
GitHub Actions sind äussere Artefakt-ZIPs, aus denen das innere Plugin-ZIP
zuerst entpackt werden muss. Freigabe- und Prüfnachweise stehen in den
[Release Notes zu 1.2.6](docs/RELEASE-1.2.6.md).

Frühere Pakete: [1.2.5](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.5/LoxBerryHostBackup_1.2.5.zip)
· [1.2.4](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.4/LoxBerryHostBackup_1.2.4.zip)
· [1.2.6-beta](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.6-beta/LoxBerryHostBackup_1.2.6.zip)
· [Release-Historie](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases).

### Update auf 1.2.6

Einstellungen exportieren, bewährte Backups behalten und laufende Aufgaben
beenden lassen. Das Update direkt über die bestehende Installation ausführen,
**nicht vorher deinstallieren**. Ein aktiver Backup-/Recovery-Vorgang darf die
Installation weiterhin vorübergehend sperren. Keinen zweiten Installationsversuch
parallel zu einem noch laufenden alten starten.

- **Von 1.2.5 oder älter:** Das reguläre Update auf 1.2.6 verwenden.
- **Von der veröffentlichten 1.2.6-beta:** Die Pluginverwaltung vergleicht
  numerische Versionen. Beide Pakete melden `1.2.6` und enthalten dieselbe
  Programmlogik. Daher ist kein weiteres Update zu erwarten oder erforderlich.
- **Bei einem älteren oder unbekannten manuellen 1.2.6-Teststand:** Das
  stabile ZIP direkt über die bestehende Installation laden.

Backup-Ziel, Sicherungsverfahren, Quellenregeln, Ausschlüsse, Zeitplan und
Wiederanlauf-Nachweise bleiben erhalten. Vorhandene Backups werden nicht in ein
anderes Format umgewandelt. **Standard seit 1.2.4:** Flüchtige Diagnoseprotokolle
in bekannten LoxBerry-Logbereichen sind ohne ausdrückliche Freigabe ausgeschlossen.
Die Vorschau zeigt den tatsächlichen Umfang; Nutzdaten und Konfigurationen
werden nicht durch diese Regel ausgeschlossen. Eine bereits ausdrücklich
aktivierte Mitsicherung bleibt erhalten.

Nach dem Update die Diensteliste neu laden, gewünschte Stop-Ziele kontrollieren
und speichern. LoxPanel 0.9.9 wird bei ausgewähltem Container automatisch
koordiniert; AudioServer4Home weiterhin vor der Vorprüfung über seine eigene
Oberfläche stoppen und danach dort wieder einschalten. Anschliessend
**Nächstes Backup prüfen** und ein manuelles Testbackup durchführen.
Unbekannte Inode-Angaben allein blockieren nicht; andere Pflichtfehler müssen
weiterhin geklärt werden. Die Freigabe trotz laufender Container ersetzt deren
kontrolliertes Stoppen oder anwendungsspezifische Datenbank-Dumps nicht.

Für eingerichtete portable Repository-Stände die externe Wiederherstellungsdatei
weiter sicher aufbewahren. Der Konfigurationsexport enthält diesen Schlüssel
nicht. Neue optionale Inhaltsprüfungen und Aufbewahrungsregeln bewusst konfigurieren;
Inhaltsprüfungen benötigen zusätzlichen Speicher und Zeit.

**Wichtig beim Umstieg von 0.5.8 und älter:** Der erste inkrementelle Lauf
benötigt nochmals eine vollständige Basiskopie, weil diesen alten Backups die
Information zum Sicherungsverfahren fehlt. Erst ein nachfolgender erfolgreicher
Lauf kann wieder Hardlinks verwenden. Genügend zusätzlichen freien Platz einplanen;
das letzte brauchbare Backup wird nicht vorab zur Platzbeschaffung gelöscht.
Ein Update neuerer Pakete erzwingt allein durch die Versionsnummer keine neue
Basiskopie: Entscheidend ist eine verwendbare Referenz mit passendem Verfahren.

## Erste Tests Auf LoxBerry

Empfohlene Reihenfolge:

1. Plugin installieren.
2. Weboberfläche öffnen.
3. Backup-Ziel auf einen externen oder separaten Pfad setzen.
4. Alte Backup-, Image- oder Archivordner auf demselben Host ausschliessen.
5. Root-Freigabe bestätigen und Einstellungen speichern.
6. Manuelles Backup starten.
7. Live-Status beobachten.
8. Nach Abschluss Backup-Liste prüfen.
9. Bei Verzeichnissicherungen Dateien über den Backup-Explorer prüfen; bei
   portablen Repository-Ständen die Struktur-/Inhaltsprüfung und den Offline-Test nutzen.
10. Falls das Format einen Einzelarchiv-Export unterstützt, diesen bei Bedarf
    herunterladen. Repository-Stände nicht als einzelne Backup-Ordner kopieren;
    vollständiges Repository und externe Wiederherstellungsdatei sichern.
11. Restore nur auf einem Testsystem oder in einer Rescue-Umgebung prüfen.

## Funktionen

- Vollbackups als Verzeichniskopie per `rsync` oder eigenständiges portables TAR
- platzsparende Verzeichnisstände per `rsync --link-dest` sowie portable,
  verschlüsselte Repository-Stände mit Wiederverwendung gemeinsamer Datenblöcke
- weiterhin vier Sicherungsverfahren für native Linux-, geeignete CIFS-/NFS-
  und portable Ziele; die zwei Spezialverfahren stehen unter erweiterten Einstellungen
- Restore eines ausgewählten Backups
- Restore-Check und Restore-Plan vor dem Start
- Live-Status für laufende Backup-, Restore-, Export- und Import-Jobs
- Stop-Button für laufende Backups
- Backup-Liste mit Status, Grösse, Dateianzahl, Abschlusszeit und Exportstatus
- Backup-Explorer für Verzeichnissicherungen in der Weboberfläche
- Import externer `.tar.gz`-Backup-Archive im Hintergrund
- Einzelarchiv-Export geeigneter Backups als `.tar.gz` mit SHA-256- und Manifest-Bezug;
  nicht für portable Repository-Stände
- Löschen vorhandener Backups
- Export und Import der Plugin-Einstellungen als JSON-Datei
- Docker- und Dienst-Inventarisierung
- auswählbares Stoppen/Starten einzelner Docker-Container und systemd-Dienste
- Kurzanleitung für die wichtigsten Einstellungen und Kontrollen
- zeitgesteuerte Backups per Cron
- tägliche, wöchentliche und monatliche Zeitpläne
- Monatsende-Fallback bei monatlichen Backups am 29., 30. oder 31.
- Anzahlaufbewahrung für 1 bis 3650 Backups oder tägliche/wöchentliche/monatliche Aufbewahrung mit Schutz einzelner Sicherungen
- Pre-/Post-Backup-Hooks
- Manifest pro Backup mit Host-, LoxBerry- und Inventardaten
- sichtbare Ladeanzeige bei längeren Formularaktionen
- Link zurück zur LoxBerry-Administration

Laufende oder unvollständige Backups können nicht geöffnet, exportiert oder für
Restore ausgewählt werden. Diese Aktionen werden erst freigegeben, wenn das
Backup vollständig abgeschlossen ist.
Formatgrenzen bleiben auch danach bestehen: Portable Repository-Stände bieten
keinen normalen Einzelarchiv-Export, Backup-Explorer oder direkten Online-Restore.

## Einstellungen

> [!IMPORTANT]
> **Geänderte Einstellungen müssen immer zuerst gespeichert werden.**
> Eine Auswahl oder Eingabe in der Weboberfläche ist zunächst nur eine
> ungespeicherte Änderung. Erst mit **Änderungen speichern** werden die Werte in
> die Plugin-Konfiguration übernommen. Das gilt insbesondere für
> Backup-Verzeichnis, Ausschlüsse, Aufbewahrung, Sicherungsverfahren, Sicherungsart,
> ausgewählte Dienste und Container sowie den Zeitplan. Speichere die Änderungen
> deshalb **vor dem Start eines manuellen Backups und bevor du dich auf ein
> automatisches Backup verlässt**. Ohne Speichern verwendet das Plugin weiterhin
> die zuletzt gespeicherten Werte; bei einer Neuinstallation ist gegebenenfalls
> noch kein gültiges Backup-Ziel oder kein aktiver Zeitplan vorhanden. Der
> eingeblendete Speicherhinweis erinnert daran, speichert die Änderung aber nicht
> automatisch.

Die Weboberfläche enthält Info-Buttons neben wichtigen Feldern und Aktionen. Die
Hinweise erklären, wofür ein Feld gedacht ist. Ihre Position wird an den
sichtbaren Browserbereich angepasst, damit auch Info-Buttons am rechten oder
unteren Fensterrand vollständig lesbar bleiben.

Sobald eine Einstellung geändert wird, erscheint unten rechts ein nicht
blockierender Speicherhinweis. Er nennt den geänderten Bereich, den neuen Wert
und die Uhrzeit der Änderung und bietet direkt **Änderungen speichern** an. Das
gilt auch für Optionsfelder wie Sicherungsverfahren, Sicherungsart und Zeitplan. Wird
ein Feld auf seinen zuletzt gespeicherten Wert zurückgestellt, verschwindet sein
Eintrag wieder; ohne Änderungen bleibt der Hinweis vollständig ausgeblendet.

### Root-Freigabe

Das Plugin benötigt kontrollierte Root-Rechte, weil ein vollständiges Host-
Backup und ein Restore Systemdateien, Berechtigungen, Docker-Daten, Cronjobs und
Dienste betreffen.

In der Weboberfläche muss diese Freigabe bewusst bestätigt werden. Ohne diese
Bestätigung starten Backup- und Restore-Aktionen nicht.

Es werden keine Passwörter gespeichert. Die LoxBerry-sudoers-Regel erlaubt dem
LoxBerry-Webuser ausschliesslich einen root-eigenen Dispatcher. Dieser akzeptiert
nur die für die Weboberfläche benötigten Aktionen, startet ein fest verdrahtetes,
root-eigenes Backend und verwirft die aufrufende Umgebung. Der Dispatcher und
der geschützte Laufzeitbereich werden während der Installation über den von
LoxBerry als Root ausgeführten Hook `postroot.sh` eingerichtet. Bei einem
Upgrade sichert `preroot.sh` zuvor die bestehende `config.json`. `postroot.sh`
stellt sie unmittelbar zu Beginn der privilegierten Nacharbeiten wieder her,
bevor weitere Installationsprüfungen laufen. Damit bleiben Backup-Ziel,
Sicherungsverfahren, Ausschlüsse, Zeitplan, Stop-Ziele und die übrigen
Plugin-Einstellungen bei künftigen Updates erhalten.

### Backup-Verzeichnis

Ohne gespeicherten Pfad zeigt die Oberfläche einen neutralen Hinweis; eine
Dateisystem-Prüfung ist dann noch nicht möglich. Für echte Backups muss ein
absoluter Pfad auf einem externen oder separaten Datenträger verwendet und über
**Einstellungen speichern** übernommen werden.

Beispiel:

```text
/media/usb/PI_Backup/loxberry-hostbackup
```

Das konfigurierte Backup-Verzeichnis wird automatisch vom Backup ausgeschlossen,
damit das Backup sich nicht selbst wieder mitsichert.

Das Plugin prüft den eingestellten Speicherort und zeigt in der Oberfläche den
erkannten Dateisystemtyp an. Für platzsparende **Dateisicherungen mit Hardlinks**
wird ein Linux-Dateisystem wie `ext4`, `xfs` oder `btrfs` empfohlen.
**Portable Sicherungsstände** benötigen dagegen keine Linux-Rechte oder Hardlinks
auf dem NAS: Metadaten und gemeinsame Blöcke liegen im Repository. Seine eigene
Zielprüfung bleibt erforderlich. Bei der Dateisicherung ist `ext4` in der Praxis meist deutlich
schneller als NTFS/FUSE, besonders bei sehr vielen kleinen Dateien. NTFS/FUSE
kann zusätzlich Hardlinks, Besitzer, Rechte oder Linux-Metadaten nur
eingeschränkt abbilden.

Beim Speichern wird das Ziel mit einer zufälligen Markerdatei und seiner
Mount-Identität registriert. Vor Backup, Restore, Import, Export und Löschen
werden Marker, Mountpoint, Quelle und Dateisystem erneut geprüft. Dadurch wird
ein nicht eingehängtes NAS nicht unbemerkt durch das gleichnamige lokale
Verzeichnis ersetzt. Benutzerdefinierte Ziele auf dem Root-Dateisystem sind
standardmässig gesperrt.

**Ab 1.2.7-beta** öffnet Host Backup das Zielverzeichnis, um die automatische
Einbindung auszulösen. Über die Mount-ID des geöffneten Verzeichnisses ermittelt
das Plugin die tatsächlich verwendete Freigabe. Hat 1.2.6 nur die `autofs`-Map
gespeichert, übernimmt das Plugin die CIFS-/SMB3-Freigabe automatisch, wenn
Mountpoint, Map und Marker übereinstimmen. Bei fehlender Freigabe bricht die
Prüfung ab. Die Gerätekennung lokaler Datenträger wird weiterhin geprüft.

Wenn der Backup-Datenträger noch andere alte Backups, Images oder Archivdaten
enthält, sollten diese zusätzlich ausgeschlossen werden.

Beispiel für ein System mit zwei USB-Mounts:

```text
Backup-Verzeichnis:
/media/usb/PI_Backup/loxberry-hostbackup

Vom Backup ausschliessen:
/media/usb/PI_Backup
```

In diesem Beispiel enthält `PI_Backup` ausschliesslich Sicherungen. Das neue
HostBackup wird dort unter `loxberry-hostbackup` gespeichert, ohne diesen
Datenträger einschliesslich alter DietPi-Backups und Images nochmals zu sichern.
Nutzdaten unter `/media/usb/USB_Loxberry` bleiben dagegen eingeschlossen.

### Sicherungsart

Die Sicherungsart ist vom Sicherungsverfahren getrennt. Es gibt zwei Arten:

- `Vollbackup`: Jeder Stand enthält eine eigenständige vollständige Kopie; beim
  portablen Verfahren ist das ein Vollarchiv.
- `Platzsparende Sicherungsstände`: Die Dateisicherung nutzt `rsync --link-dest`
  und Hardlinks auf eine geeignete vorherige Sicherung. **Portable Sicherung**
  verwendet stattdessen ein verschlüsseltes Restic-Repository, in dem vorhandene
  Datenblöcke wiederverwendet werden. Jeder Stand beschreibt den vollständigen
  gesicherten Dateibaum. Ein Repository-Stand ist jedoch kein eigenständiger
  Backup-Ordner und benötigt für den Restore die gemeinsame Datenbasis sowie den
  Schlüssel. Bisher hiess diese Auswahl `Inkrementeller Snapshot`.

Portable Sicherungsstände sind erst nach bewusster Repository-Einrichtung und
bestätigter externer Schlüsselaufbewahrung verfügbar. Einrichtung, Grenzen und
Offline-Wiederherstellung stehen in [Portable Repository](docs/PORTABLE-REPOSITORY.md).
Die folgenden Angaben zu Hardlink-Referenzen gelten für die Dateisicherungsverfahren.

Unter **Sicherungsart / Zusatzexport** steht ausserdem **Nach jedem Backup ein
tar.gz-Archiv erstellen**. Dieser optionale Zusatzexport benötigt Speicher und
Zeit; er wird bei einem Wechsel des Sicherungsverfahrens nicht automatisch
umgestellt. Für portable platzsparende Sicherungsstände muss er ausdrücklich
deaktiviert bleiben.

Beim ersten inkrementellen Snapshot existiert noch kein vorheriges vollständiges
Backup. Das Plugin erstellt dann automatisch eine vollständige Basiskopie. Ab
dem zweiten erfolgreichen Snapshot werden unveränderte Dateien per Hardlink auf
das vorherige Backup referenziert.

Als Referenz wird nur ein erfolgreich validierter Snapshot mit demselben
Sicherungsverfahren verwendet. Backups aus Version 0.5.8 und älter enthalten diese
Profilinformation noch nicht und können daher nicht als `--link-dest` dienen.
Nach einem Update von einem solchen Altbestand wird der erste inkrementelle Lauf
nochmals als vollständige Basiskopie erstellt. Der nächste erfolgreiche Lauf
mit unverändertem Sicherungsverfahren kann diese neue Basiskopie wieder
inkrementell verwenden. Im Live-Log zeigt `Snapshot reference: .../rootfs` die
verwendete Referenz; `No complete previous backup found. Creating first snapshot
as full copy.` kennzeichnet eine neue vollständige Basiskopie.

Die Vorprüfung erkennt diesen Basiskopiefall vor dem Start. Ist ein älteres
abgeschlossenes Backup mit Größenangabe vorhanden, verwendet das Plugin dessen
Belegung als Schätzwert und verlangt zusätzlich 20 Prozent beziehungsweise
mindestens 1 GiB Reserve. Reicht der freie Speicher dafür erkennbar nicht aus,
wird der Lauf noch vor dem Stoppen ausgewählter Dienste und Container beendet.
Ein normaler inkrementeller Lauf mit passender Hardlink-Referenz bleibt davon
unverändert.

Für zuverlässige Hardlinks, Rechte und Linux-Metadaten wird ein Linux-
Dateisystem wie `ext4`, `xfs` oder `btrfs` als Backup-Ziel empfohlen. Auf
NTFS/FUSE-Zielen kann die Speicherersparnis oder Metadatenunterstützung
eingeschränkt sein.

### Sicherungsverfahren

Das Sicherungsverfahren (bisher `Metadaten-Profil`) muss zum Ziel passen.
Normal angezeigt werden **Linux-Dateisicherung** und **Portable Sicherung**.
Die zwei Spezialverfahren stehen unter **Erweiterte Einstellungen**; ist eines
davon bereits ausgewählt, ist dieser Bereich beim Öffnen aufgeklappt. Das
Aufklappen allein ändert nichts. Die Standardeinstellung einer Neuinstallation
bleibt Linux-Dateisicherung; NAS-Ziele verlangen eine bewusste Auswahl und eine
erfolgreiche Zielprüfung, keine automatische Herabstufung.

Die technischen Konfigurationswerte und bestehende Sicherungen bleiben kompatibel:

| Anzeige | Bisheriger Name | Unveränderter Konfigurationswert |
| --- | --- | --- |
| Linux-Dateisicherung | Native Strict | `native-strict` |
| Portable Sicherung | Portable Archive | `portable-archive` |
| Dateisicherung mit reduzierten Metadaten | Network Compatible | `network-compatible` |
| Metadaten in Dateiattributen speichern | Fake Super | `fake-super` |

Jedes Verfahren hat einen Infobutton mit Voraussetzungen und Restore-Grenzen:

- `Linux-Dateisicherung`: für lokale Linux-Ziele mit ext4, xfs oder btrfs. `rsync`
  sichert Besitzer, Rechte, ACLs, xattrs, File Capabilities und Hardlinks
  vollständig. Fehlt eine benötigte Funktion, wird das Backup als Fehler
  beendet.
- `Dateisicherung mit reduzierten Metadaten`: `rsync -aHA` ohne xattrs. Dieses Profil ist für CIFS-
  oder NFS-Ziele gedacht, die einzelne Linux-xattrs mit `Operation not
  supported` ablehnen. Das bewusste Auslassen wird als neutraler Hinweis im
  Manifest und in der Oberfläche dokumentiert. Ein ansonsten erfolgreiches
  Backup erhält `complete`/`ok` und läuft auch per Zeitplan ohne Bestätigung;
  ein Restore benötigt wegen der reduzierten Metadaten weiterhin eine
  zusätzliche Bestätigung.
- `Metadaten in Dateiattributen speichern`: für Ziele mit user-xattrs, aber ohne native Unix-Metadaten.
  rsync speichert privilegierte Angaben in `user.rsync.*`; das Profil darf nur
  verwendet werden, wenn das Ziel user-xattrs zuverlässig unterstützt.
  Dieses Profil verwendet zwei lokale rsync-Prozesse mit einem fest definierten
  lokalen Transport, um einen bekannten Fehler lokaler `-M`-Aufrufe in rsync
  3.2.7 zu umgehen. Dafür werden weder SSH noch ein Netzwerkdienst benötigt;
  die Sicherung bleibt auf dem eingebundenen lokalen/NAS-Dateisystem.
- `Portable Sicherung`: für Ziele ohne geeignete Linux-Metadatenfunktionen.
  `Vollbackup` erzeugt weiterhin einen eigenständigen metadatentreuen `rootfs.tar`-
  Container. `Platzsparende Sicherungsstände` verwenden ein verschlüsseltes
  Repository mit inkrementell gespeicherten Datenblöcken, getrennt gesichertem
  Schlüssel und expliziter Einrichtung. Beide Varianten erfordern einen Offline-
  System-Restore; Repository-Stände benötigen zusätzlich Linux-Zwischenspeicher
  für den vollständigen Stand plus Reserve. Es gibt kein zusätzliches Profil.

Vor jedem Backup führt das Backend einen kleinen Metadaten-Roundtrip auf dem
registrierten Ziel aus. Ein Profil wird nicht stillschweigend herabgestuft.
Ab 1.1.0-beta zeigt eine fehlgeschlagene Prüfung die
betroffenen Schritte mit Soll-/Ist-Werten, Exit-Code und begrenzter
Werkzeugausgabe. Die letzte Diagnose liegt zusätzlich root-geschützt unter
`/var/lib/loxberryhostbackup/metadata-probe.json`; sie wird bei der nächsten
Metadatenprüfung ersetzt. Bei zeitgesteuerten Startfehlern stehen die Details
auch im Aufgabenlog.

**Dateisicherung mit reduzierten Metadaten ist kein allgemeiner Kompatibilitätsmodus für jede
CIFS-Einbindung:** Besitzer, Gruppe, Rechte, ACLs und Links müssen weiterhin
erhalten bleiben. Feste CIFS-Eigentümer oder Dateirechte können diese Prüfung
zu Recht scheitern lassen. Falls das Ziel diese Eigenschaften nicht speichern
kann: **Portable Sicherung und Vollbackup wählen, Einstellungen speichern und
erneut prüfen.** Das ist der einfache Weg zu einem eigenständigen Vollarchiv mit
Metadaten in `rootfs.tar`. Für inkrementelle NAS-Sicherungen kann anschliessend
ausdrücklich ein Repository eingerichtet und auf platzsparende Sicherungsstände
umgestellt werden. Die eigene Zielprüfung muss in beiden Fällen erfolgreich sein.
Der System-Restore erfolgt offline; siehe [Repository-Anleitung](docs/PORTABLE-REPOSITORY.md).

File Capabilities können für einzelne Systemprogramme sicherheitsrelevant sein;
deshalb ist das Weglassen von xattrs eine bewusste, sichtbare Entscheidung und
keine pauschale Behandlung von rsync-Code 23 als Erfolg.

### Portable Sicherungsstände sicher einrichten (ab 1.2.0)

Die Einrichtung eines Repositorys ist eine ausdrückliche Zusatzaktion, kein
automatischer Formatwechsel bestehender Vollarchive. Unter **Sicherungsverfahren**
erscheint direkt bei gewählter **Portable Sicherung** die zugeklappte
**Einrichtung für platzsparende Sicherungsstände**. Bei anderen Verfahren bleibt
dieser Zusatzbereich ausgeblendet. Portable Vollbackups benötigen kein Repository.
Die Kurzanleitung fasst den Ablauf in vier Schritten zusammen:

1. **Portable Sicherung** und zunächst **Vollbackup** wählen. Backup-Ziel und
   Root-Freigabe prüfen und speichern.
2. Unter **Sicherungsverfahren** die **Einrichtung für platzsparende
   Sicherungsstände** öffnen, den Status prüfen und das Repository am gespeicherten
   Ziel ausdrücklich einrichten. Ungespeicherte Änderungen blockieren die Aktion
   in der Oberfläche.
3. Die **geheime Wiederherstellungsdatei** herunterladen und ausserhalb des
   LoxBerry sicher aufbewahren. Diese Datei enthält den Schlüssel; sie gehört
   nicht in öffentliche Logs, Forenbeiträge oder Diagnosepakete. Erst nach der
   tatsächlichen Aufbewahrung die separate Checkbox setzen und **Sichere
   Aufbewahrung bestätigen** ausführen. Ein Download bestätigt dies nicht automatisch.
4. **Platzsparende Sicherungsstände** wählen. Unter **Sicherungsart / Zusatzexport**
   den automatischen tar.gz-Export bewusst deaktivieren, speichern und **Nächstes
   Backup prüfen** ausführen.

Der erste Stand benötigt eine vollständige Basiskopie;
spätere Stände verwenden gespeicherte Datenblöcke wieder. Vollarchive werden weder
umgewandelt noch als Repository-Basiskopie verwendet. Bei einem neuen Backup-Ziel
die Einrichtung dort wiederholen; eine Bestätigung des alten Ziels reicht nicht.

Auf- und Zuklappen oder ein Profilwechsel initialisieren kein Repository und
ändern weder Sicherungsart noch Exportoption automatisch. Die Bestätigung der
extern aufbewahrten Wiederherstellungsdatei gehört ausschliesslich zur separaten
Repository-Aktion; normales Speichern der Einstellungen bestätigt sie nicht.

Die Statusabfrage ist rein lesend. Einrichtung, Download und Bestätigung sind
CSRF-geschützte POST-Aktionen und erfordern die gespeicherte Root-Freigabe. Der
Schlüsseldownload wird als nicht zwischenspeicherbares Attachment ausgegeben;
sein Inhalt erscheint nicht in Status, Einstellungsdatei oder Berichtsansicht.
Der Download kann später wiederholt werden. Ein bestehendes Repository wird
nicht durch erneutes Öffnen oder Aktualisieren der Seite neu eingerichtet.

Die Wiederherstellungsdatei ersetzt nicht die Daten auf dem Backup-Ziel.
Ein Repository und die Schlüsselbestätigung sind ausserdem kein Nachweis eines
erfolgreichen System-Restores. Die konkrete Engine-/Zielprüfung sowie ein
Offline-Restore-Test bleiben Voraussetzung der Freigabe. Die Einrichtung selbst
startet kein Backup und stellt weder Sicherungsverfahren noch Sicherungsart um.

### Laufwerke und Netzfreigaben auswählen

Unter **Laufwerke und Netzfreigaben** lassen sich die Grundregel und einzelne
eingebundene Quellen auswählen. Änderungen wirken erst nach dem Speichern,
auch bei zeitgesteuerten Backups.
Der Infobutton neben **Datenquellen** erklärt beide Regeln, den Unterschied
zwischen Quelle, Backup-Ziel und Sicherungsverfahren sowie Ausnahmen, Ausschlüsse,
Automount und das Speichern. Längere Hinweise sind scrollbar, auch per Tastatur.

- **Lokale Laufwerke; Netzfreigaben einzeln (empfohlen):** Standard bei einer
  Neuinstallation, unabhängig vom Gerätetyp. Lokale Laufwerke bleiben enthalten, Netzfreigaben und
  Automount-Bereiche dagegen nicht automatisch. Eine gewünschte Netzfreigabe
  zuerst einbinden, aktualisieren und ausdrücklich auswählen.
- **Alle eingebundenen Laufwerke und Netzfreigaben:** Bezieht Netzfreigaben
  automatisch ein und kann dadurch sehr grosse Backups erzeugen. Ausschlüsse
  und gespeicherte Ausnahmen bleiben wirksam. Dieser funktionsbezogene Name
  ersetzt „Bisheriges Verhalten“ auch für Nutzer einer Neuinstallation.
- **Bestehende Konfiguration ohne neue Auswahl:** Das bisherige Verhalten bleibt
  erhalten, einschliesslich der bisher mitgesicherten Netzfreigaben. Zum Schutz
  vor unbeabsichtigt grossen Backups die Grundregel bewusst auf lokale Laufwerke
  ändern, gewünschte Freigaben auswählen und speichern. Das Update ändert den
  Sicherungsumfang nicht stillschweigend.
- Bei der empfohlenen Grundregel wird ein `autofs`-Sammelverzeichnis nicht pauschal freigegeben: einzelne
  eingebundene Freigaben auswählen. Eine aktiv ausgewählte, aber nicht mehr
  eingebundene Quelle verhindert den Start, statt unbemerkt im Backup zu fehlen.
- Zusätzliche Ausschlüsse und der Ausschluss des Backup-Ziels haben Vorrang.
  `/media/usb/PI_Backup` kann ausgeschlossen bleiben, während Nutzdaten auf
  `/media/usb/USB_Loxberry` mitgesichert werden. `/media` nicht pauschal ausschliessen,
  wenn dort gewünschte Nutzdaten liegen.
- Bei einer Sicherung auf eine lokale ext4-USB-Platte passt diese empfohlene
  Grundregel auch auf einem ODROID N2+. Datenquellen ändern weder das
  Sicherungsverfahren noch Sicherungsart, Ziel oder Zeitplan: eine bisher passende Linux-Dateisicherung
  und ein inkrementeller Snapshot können beibehalten werden. Nach der Umstellung
  Nutzdaten-Laufwerk und Backup-Ausschluss kontrollieren, speichern und die
  Vorschau prüfen; der geänderte Sicherungsumfang gilt erst für folgende Backups.
- **Nächstes Backup prüfen** zeigt den gespeicherten Umfang. Beim Backup wird die
  Dateiliste nach dem Dienst-Stopp erfasst und ohne rekursives Nachladen kopiert.
  Dies verhindert, dass ausgeschlossene Netzfreigaben nachträglich betreten
  werden. Verschwundene, ersetzte oder überdeckte Quellen bleiben Fehler;
  Änderungen vollständig ausgeschlossener Einbindungen dürfen den Lauf nicht
  blockieren.
- Ohne gespeichertes Backup-Ziel startet kein Backup mehr in einem lokalen
  Standardverzeichnis. Ein separates Ziel auswählen und zuerst speichern.

Die Auswahl wird im Backup als `source-selection.json` dokumentiert. Ein darin
nicht eingeschlossenes Volume kann nicht versehentlich für einen Volume-Restore
freigegeben werden. Die Auswahl und Dateilisten-Prüfung ersetzen keinen echten
Restore-Test; die Erfassung benötigt zusätzliche Zeit bei vielen Dateien.

### Automatische Backups

Automatische Backups können täglich, wöchentlich oder monatlich laufen.

Bei einem manuellen Start prüft das Plugin zuerst die Voraussetzungen. Eine
Bestätigung zum Fortfahren wird nur eingeblendet, wenn dabei eine übergehbare
Warnung erkannt wurde, beispielsweise sehr wenig freier Speicher oder laufende
Docker-Container ohne Stop-Auswahl. Echte Fehler können nicht bestätigt und
übergangen werden. Ein neutraler Hinweis des Profils `Dateisicherung mit reduzierten Metadaten` löst
diese Bestätigung nicht aus.

- Täglich: Nur die Uhrzeit ist relevant.
- Wöchentlich: Ein oder mehrere Wochentage und die Uhrzeit sind relevant.
- Monatlich: Ein oder mehrere Monatstage, ein oder mehrere Monate und die
  Uhrzeit sind relevant.

Bei monatlichen Backups gilt ein Monatsende-Fallback: Wenn z. B. der 31.
gewählt ist und ein Monat nur 30, 29 oder 28 Tage hat, startet das Backup am
letzten Tag dieses Monats.

Der Zeitplan wird installiert als:

```text
/etc/cron.d/loxberryhostbackup
```

Der Cron-Eintrag wird bei der Deinstallation wieder entfernt.

Alle Zeitplanarten verwenden denselben Startweg:
übergehbare Preflight-Warnungen werden für den automatischen Lauf akzeptiert,
echte Fehler blockieren. Auch ein abgewiesener Start bleibt als fehlgeschlagener
Versuch mit Protokoll sichtbar. Ein leeres Wochen-/Monatsraster wird nicht
stillschweigend als Sonntag, Monatserster oder alle Monate gespeichert.

### Backups Behalten

Standard bleibt die Anzahlaufbewahrung mit 10 Backups; zusätzlich sind
1 bis 3650 auswählbar. Alternativ lässt sich tägliche, wöchentliche und monatliche
Aufbewahrung kombinieren (GFS: standardmässig 7/4/6 Zeitgruppen). Pro Zeitgruppe
bleibt die jüngste passende Sicherung erhalten. Nach einem erfolgreichen Backup
wird diese gespeicherte Regel angewendet.

Einzeln geschützte Sicherungen und die jüngste brauchbare Sicherung bleiben immer
erhalten. Schutz kann die konfigurierte Anzahl überschreiten. Vor einer manuellen
Bereinigung zeigt die Vorschau die betroffenen Sicherungen und Gründe; verändert
sich die Grundlage, muss die Vorschau erneuert werden. Das letzte gute Backup
wird nicht vor einer neuen Basiskopie zur Platzbeschaffung gelöscht.

Bei Hardlink-basierten Dateisicherungsständen ist das sicher, weil jeder Stand als eigener
Backup-Ordner sichtbar bleibt. Unveränderte Dateien sind per Hardlink mehrfach
referenziert. Wird ein alter Snapshot gelöscht, verschwinden nur dessen
Verzeichniseinträge; Datei-Inhalte bleiben erhalten, solange sie noch von einem
jüngeren Snapshot referenziert werden. Erst wenn kein verbleibender Snapshot
mehr auf einen Datei-Inhalt zeigt, wird der Speicher freigegeben.

Portable Repository-Stände teilen dagegen Datenblöcke im Repository. Nur die
integrierte Aufbewahrung und Löschfunktion verwenden; Standordner oder interne
Repository-Dateien nicht manuell löschen oder verschieben. Die Entfernung eines
Standes bedeutet nicht, dass sofort dessen ganze logische Grösse frei wird.
Gemeinsame Blöcke müssen für verbleibende Stände erhalten bleiben.

Logische Dateigrösse, belegte Blöcke und gemeinsam genutzte Hardlinks sind
verschiedene Werte. Die zusätzliche Speicherübersicht misst diese ausdrücklich
auf Anforderung; bei grossen NAS-Zielen kann das dauern. Einzelwerte mehrerer
Snapshots dürfen wegen gemeinsamer Inodes nicht einfach addiert werden.
Eine Belegungsmessung ist keine Prognose für das nächste Backup.

Laufende, fehlgeschlagene oder unvollständige Backup-Verzeichnisse werden dabei
nicht als reguläre Backups gezählt. Sie müssen bei Bedarf manuell geprüft und
gelöscht werden.

### Vom Backup Ausschliessen

Ein Eintrag pro Zeile.

Sinnvoll für sehr grosse Datenpfade, alte Backupordner, Netzwerkshares,
temporäre Daten oder Verzeichnisse, die nicht Teil des Disaster-Recovery-
Backups sein sollen.

Beispiel:

```text
/media/usb/PI_Backup
/var/cache/apt
```

In diesem Beispiel enthält `PI_Backup` ausschliesslich Backups und wird deshalb
vollständig ausgeschlossen. Ein separater Datenpfad wie
`/media/usb/USB_Loxberry` bleibt eingeschlossen, sofern seine Daten mitgesichert
werden sollen. Nicht pauschal alle USB-Mounts ausschliessen. Die Sicherungsvorschau
zeigt gespeicherte Regeln, erkannte Volumes und eine verwendbare Snapshot-Referenz.

### Dienste Und Container Anhalten

**Ab 1.2.3-beta:** Konkrete systemd-Namen werden
durchgehend unverändert behandelt: auch Instanzen mit weiteren `@` im Instanzteil,
`:`, `-`, `_`, Punkte, wörtliche Backslashes/`\xHH` und führende zulässige
Satzzeichen, bis 255 ASCII-Zeichen einschliesslich `.service`. Escape-Sequenzen
werden nicht aufgelöst und Namen nicht als Shellcode ausgewertet;
`systemctl --` trennt sie von Optionen.
Leere Templates, Steuerzeichen, Platzhalter, `/` und Shell-Sonderzeichen bleiben
abgewiesen. Eine ungültige gespeicherte Stop-Auswahl wird vor dem ersten Stopp
erkannt. Namensgültigkeit ersetzt weder die Prüfung der tatsächlichen
Dienstidentität noch den Schutz kritischer Dienste.

**Dienstempfehlungen ab 1.2.3-beta:** Allgemeine Empfehlungsbegriffe
wie `db` werden als ganze Begriffe geprüft, nicht als Teil von `dbus`. Aliase
desselben systemd-Dienstes werden über den tatsächlichen Dienstnamen zu einem
Eintrag zusammengefasst; bereits gespeicherte Auswahlen bleiben zugeordnet.
Avahi, ModemManager und D-Bus einschliesslich `dbus-broker` und ihrer bekannten
Aliase werden nicht zum Stoppen angeboten. Vor einem Stopp prüft das Backend
den tatsächlichen Namen und die gemeldeten Aliase erneut. Alte gespeicherte
Auswahlen geschützter Dienste werden dabei ohne Konfigurationsänderung im Log
vermerkt und übersprungen; dafür entsteht kein Wiederanlauf-Auftrag.
Nicht mehr sicher auflösbare gespeicherte native Dienste blockieren dagegen
bewusst den Backupstart; deren Auswahl muss geprüft und gegebenenfalls angepasst
werden. Das ist von den ausdrücklich geschützten, übersprungenen Diensten getrennt.
**Die Dateien dieser Dienste bleiben gemäss Quellenauswahl im Backup enthalten.**
Ein echter Stop-Fehler eines erlaubten Dienstes verhindert weiterhin das Backup
und wird mit Rückgabecode protokolliert. Bereits offene Wiederanlauf-Aufträge
werden durch diese Änderung nicht umgeschrieben oder verworfen.

In den Einstellungen kann gezielt ausgewählt werden, welche Docker-Container
oder systemd-Dienste vor dem Backup gestoppt und danach wieder gestartet werden.
Das Plugin liest dazu die vorhandenen Container und sicher steuerbare Dienste
aus, gruppiert sie kompakt und merkt sich die Auswahl.
Installierte LoxBerry-Plugins ohne eigenen sicher steuerbaren Dienst werden
nicht als Stop-Ziel angeboten, weil sie nicht zuverlässig automatisch wieder
gestartet werden können.
Mit `Empfohlene Auswahl setzen` markiert das Plugin automatisch laufende
Container und typische datenintensive Dienste, z. B. Datenbanken, MQTT/Zigbee,
Node-RED, Stats4Lox, Grafana oder InfluxDB. Die Empfehlung kann danach manuell
angepasst werden.

**Ab 1.2.2-beta:** Die Dienstermittlung ist insgesamt auf 45 Sekunden
plus höchstens 2 Sekunden zum Beenden begrenzt; die Oberfläche wartet dafür bis
zu 60 Sekunden einschliesslich
Übertragung. Bei einem Fehler `Erneut laden` verwenden. Eine bereits geladene
Liste und ungespeicherte Auswahlen bleiben erhalten; eine unvollständige Antwort
wird nicht übernommen. Bei einer gültigen Liste bleiben nicht mehr gefundene
ausgewählte Ziele sichtbar und angehakt; nicht mehr benötigte Ziele bewusst
abwählen. Nach erfolgreichem Laden die gewünschten Ziele auswählen,
**Änderungen speichern** und anschliessend **Nächstes Backup prüfen** öffnen.
Die Freigabe eines Backups trotz laufender Container ersetzt deren Stoppen nicht
und garantiert keine konsistenten Datenbanken. Die Korrektur aus 1.2.2-beta
bleibt in 1.2.4 enthalten.

Das verbessert die Konsistenz von Container-, Datenbank- und Dienst-Daten, kann
aber diese Dienste während des Backups unterbrechen. Das Plugin startet nur
Ziele wieder, die vor dem Backup wirklich liefen und durch dieses Backup
gestoppt wurden. Kritische LoxBerry-, Web-, SSH-, Docker- und Backup-Dienste
werden in der Auswahl nicht angeboten. LoxBerry-Plugins ohne eigenen
systemd-Dienst werden nicht hart beendet; dafür sind Pre-/Post-Backup-Hooks
der sicherere Weg.

**Watchdogs und automatische Container-Neustarts:** LoxPanel 0.9.9 verwendet
eine von HostBackup unterstützte gemeinsame Sperre. Ist sein Container zum
Stoppen ausgewählt, hält HostBackup diese Sperre vom kontrollierten Stopp bis
nach dem Wiederanlaufversuch und gibt sie auch bei Fehlern wieder frei.
Bereits ausgeschaltete Container werden nicht eigenmächtig gestartet.
Die Vorprüfung prüft das vorhandene Protokoll; eine spätere Versionsnummer
allein ist keine Kompatibilitätszusage. Bei den veröffentlichten LoxPanel-Paketen
0.3.0 bis 0.7.0 sowie bei AudioServer4Home ist der bewusste Stopp vor der
Vorprüfung in der eigenen Plugin-Oberfläche nötig, mit anschliessendem
manuellem Wiedereinschalten. Ein blosses `docker stop` kann von deren
Überwachung rückgängig gemacht werden und ist nicht gleichwertig.
Andere Überwachungen müssen passend zur Anwendung abgestimmt werden.

HostBackup prüft tatsächlich gestoppte Container vor und nach der Kopie.
Unerwarteter Wiederanlauf, entfernte IDs und nicht erreichbares Docker erhalten
getrennte Diagnosen mit ursprünglichem Namen, ID und nächsten Schritten.
Diese Diagnose bleibt beim Vorgang erhalten, auch nach Cleanup und Neuladen;
sie behauptet keinen unbekannten Verursacher. Kein Ersatzcontainer wird nach
Namen übernommen. Manuelle Container-Starts und Updates während des Backups
deshalb vermeiden. Änderungen zwischen abgeschlossenen Backups bleiben möglich.

Die Wiederanlaufliste liegt dauerhaft im lokalen, root-geschützten Verzeichnis
`/var/lib/loxberryhostbackup/restart-journals/`, unabhängig vom Backup-Medium.
Der Eintrag wird vor dem Stoppen eines zuvor laufenden Ziels synchronisiert.
Auch bei Abbruch oder fehlendem Backup-Medium können offene Wiederanläufe dadurch
nachgeholt werden. Die separate Cron-Regel versucht dies beim Boot und alle fünf
Minuten erneut; noch laufende Aufgaben werden nicht gestört. Diese Wiederanläufe
gelten nur für zuvor vom Plugin ausgewählte Stop-Ziele, nicht für beliebige Dienste.
Das Manifest hält zusätzlich die Stop-Ziele fest. Ein abgebrochenes Backup wird
als `stopped` markiert; schlägt der Wiederanlauf fehl, bleibt ein Fehlerzustand
mit offenem Journal sichtbar. Unvollständige Backups vor einer Löschung prüfen.

**Docker-Wiederanlauf ab 1.2.3-beta:**
Neue Journale speichern die vollständige Docker-ID und den Namen; vorhandene
Journale mit kurzen IDs bleiben lesbar. Fehlt ein früherer Container, muss Docker
dies ausdrücklich melden und eine erfolgreiche vollständige Containerliste das
Fehlen bestätigen. Nur bei nicht mehr laufenden Backup-/Restore-Aufgaben wird
dieser Eintrag danach automatisch aus der offenen Wiederanlauf-Liste genommen.
Ein gleichnamiger Ersatzcontainer wird nicht gestartet. Der frühere Vorgang bleibt
als fehlgeschlagen sichtbar, nicht als erfolgreich wiederhergestellt.

Normale Container-Updates **zwischen abgeschlossenen Backups** bleiben möglich:
Ein neues Backup ermittelt für den gespeicherten Containernamen die aktuell
vorhandene vollständige ID. Ist eine gespeicherte Stop-Auswahl inzwischen
gelöscht, wird sie nur nach ausdrücklicher Fehlmeldung und einer unabhängigen,
gültigen vollständigen Docker-Namensliste übersprungen und im Log vermerkt.
Es gibt dann nichts zu stoppen; die gespeicherte Auswahl wird nicht verändert.
Docker-/Abfragefehler bleiben dagegen Fehler. Das ist von der Wiederherstellung
einer alten ID zu unterscheiden, die niemals einen Ersatzcontainer startet.

Der korrigierte Stand kann als Plugin-Update über die bestehende Installation
installiert werden; eine vorherige Deinstallation oder manuelle Änderung der
Journale ist nicht nötig. Einstellungen und Wiederanlauf-Nachweise bleiben
erhalten. Ein gerade laufender Backup-/Recovery-Vorgang kann die Installation
vorübergehend sperren; nach dessen Ende erneut versuchen. Das aktuelle
Release mit diesen Korrekturen (mindestens 1.2.4) verwenden, nicht lediglich ein
älteres betroffenes Paket erneut installieren.

**Update ist nicht Deinstallation:** LoxBerry 4.0.0.15 und 4.0.1.1 führen beim
Update zuerst die Vorbereitung aus dem eingehenden Paket aus; der alte
Deinstallations-Hook wird dabei nicht aufgerufen. Die Sperre wegen eines offenen
Journals verhindert deshalb nicht grundsätzlich das Update
([LoxBerry-Installationsablauf](https://github.com/mschlenstedt/Loxberry/blob/4.0.0.15/sbin/plugininstall.pl)). Paketfreigabe
und Aktivierung des Vorabfeeds erfolgen getrennt; eine höhere Paketversion allein
aktiviert keinen Updatekanal. Ein anderer
Installationsfehler lässt sich erst anhand seines Installationslogs beurteilen.

Der vollständige Nachweis bleibt unter
`/var/lib/loxberryhostbackup/recovery-history/` root-geschützt erhalten,
bis das Plugin bewusst deinstalliert wird. Reine Alt-ID-Fälle blockieren nach
dieser Prüfung weder neue Backups noch die Deinstallation. Bei nicht erreichbarem
Docker, fehlenden Berechtigungen oder echten Startfehlern bleiben die betroffenen
Einträge dagegen offen und geschützt. Automatische Versuche laufen weiterhin
alle fünf Minuten; Cron-Ausgaben erfolgen beim ersten Fehler, bei einer Änderung
des Fehlerzustands und danach bei unverändertem Fehler frühestens nach 24 Stunden.
Jeder Versuch bleibt im Vorgangslog dokumentiert. Der manuelle Wiederanlauf zeigt
das Ergebnis immer an. Keine zusätzliche Bedienung erforderlich; laufende
Backups/Restores melden einen fehlgeschlagenen Wiederanlauf weiterhin zuerst als
Fehler, statt ihn während des Vorgangs still zu übergehen.

**In Version 1.0.0 enthalten:** Die Boot-/Fünfminuten-Regel
ruft `recover-services --scheduled` auf. Hält gerade ein Backup, Restore oder anderer
Vorgang die globale Sperre, endet nur dieser automatische Versuch ohne Ausgabe
und mit Erfolgscode. Der nächste Cron-Termin versucht den Wiederanlauf erneut;
aktive Aufgaben, Dienste und offene Journale werden dabei nicht verändert.
Das verhindert Cron-Mails allein wegen einer erwartbaren belegten Sperre.
Technische Fehler und fehlgeschlagene Dienststarts bleiben sichtbar. Der manuelle
Aufruf `recover-services` meldet eine belegte Sperre weiterhin als Fehler.
Die konfigurierten Backup-Mailbenachrichtigungen werden dadurch nicht geändert.

Nach erfolgreicher Backup-Prüfung kann die Aufbewahrung älterer Sicherungen noch
Zeit benötigen. Der Live-Status zeigt dafür
„Aufbewahrung prüfen und alte Backups bereinigen“ (`retention`) statt weiterhin
`validating`. Die Aufgabe bleibt bis zum Abschluss dieses Schritts als laufend
markiert und hält ihre Sperre; die Aufbewahrungsregeln bleiben unverändert.

Für Datenbanken oder Anwendungen mit eigenen Backup-Mechanismen können
zusätzliche Pre-/Post-Backup-Hooks sinnvoll sein.

### Export-Archiv Erstellen

Wenn aktiviert, wird nach jedem Backup zusätzlich ein `.tar.gz`-Archiv erstellt.

Das ist praktisch zum Herunterladen, Kopieren oder Archivieren. Es benötigt aber
zusätzlichen Speicherplatz und Zeit. Bei inkrementellen Snapshots kann ein
Export-Archiv deutlich grösser sein als der zusätzliche Speicherverbrauch des
Snapshot-Ordners, weil das Archiv einen transportierbaren Stand enthält.
Das Archiv wird erst aus einem finalisierten und validierten Backup erstellt.
Eine SHA-256-Datei und ein Descriptor binden es an die finale `manifest.json`;
Download und Statusprüfung lehnen fehlende oder widersprüchliche
Integritätsdaten ab.

### Einstellungen Exportieren Und Importieren

Die Plugin-Einstellungen können als kleine JSON-Datei exportiert und nach einer
Neuinstallation wieder importiert werden.

Enthalten sind zum Beispiel:

- Backup-Verzeichnis
- Sicherungsart
- Ausschlüsse
- ausgewählte Stop-Ziele für Container und Dienste
- Export-Option
- Zeitplan
- Aufbewahrung
- Pre-/Post-Backup-Hooks

Nicht enthalten sind Backup-Daten oder Passwörter.

Nach einem Import sollten die Pfade trotzdem kurz geprüft werden, weil sich
USB-Mounts oder Laufwerksnamen nach einer Neuinstallation ändern können.
Die Root-Freigabe wird aus Sicherheitsgründen nicht aus der Einstellungsdatei
übernommen und muss nach dem Import erneut bestätigt werden.

### Hooks

Pre- und Post-Backup-Hooks sind optionale ausführbare Skripte mit absolutem
Pfad.

Sie müssen Root gehören und dürfen nicht durch Gruppe oder andere Benutzer
beschreibbar sein.

Sie können genutzt werden, um Datenbanken zu dumpen, Dienste vorzubereiten oder
nach dem Backup aufzuräumen.

## Live-Status

**Ab 1.2.6:** Über die Sprunglinks im Seitenkopf gelangst du direkt zu
Übersicht, Live-Status, Backups oder Einstellungen. Bei einem bestätigten aktiven
Backup führt die Liste zum Fortschritt statt zur Bereinigung. Ist die Liste
vorübergehend nicht lesbar, kannst du sie erneut laden; ein noch angezeigter
älterer Stand ist nicht mit einer aktuellen oder leeren Liste gleichzusetzen.
Ein abgeschlossener Import bleibt auch dann abgeschlossen, wenn sein
Detailprotokoll bereits bereinigt wurde.

Übersicht und Live-Status haben wie die Einstellungen weisse Inhaltsflächen.
In der Übersicht stehen Beschriftung und Wert mit Abstand untereinander;
direkt sichtbar bleiben letztes erfolgreiches Backup, nächster Termin, aktueller
Vorgang und freier Zielspeicher. Je nach Fensterbreite stehen diese Angaben in
vier, zwei oder einer Spalte. **Details und Prüfaktionen** klappt die vollständige
Backup-ID, den Zielpfad, die Vorgangsdatei und die Prüf-/Diagnoseschaltflächen auf.
Der Bereich ist anfangs geschlossen; automatische Aktualisierungen verändern
seinen Zustand nicht. Das Aufklappen startet keine Prüfung. Der letzte
protokollierte Fehler und offene Dienst-Wiederanläufe bleiben auch bei
geschlossenem Detailbereich sichtbar.

**Vollbackups und inkrementelle Backups (ab 1.2.6):** Direkt über dem
Live-Log siehst du, was die Sicherung gerade tut. Beim Erfassen der Datenquellen
zeigt sie die bereits erfassten Einträge. Solange der Gesamtumfang unbekannt ist,
hellt ein kleiner Punkt bei neuer Aktivität kurz auf. Er bleibt ruhig, wenn kein
neuer Messwert oder Logeintrag vorliegt. Das allein bedeutet keinen Stillstand;
die Zeitangabe bezieht sich auf die letzte Rückmeldung.

Ein Balken bezieht sich immer auf **den benannten Arbeitsschritt**, nie auf die
gesamte Laufzeit. Bei der Linux-Dateisicherung zeigt er die abgearbeiteten
Einträge, sobald rsync eine feste Listengrösse meldet – auch Einträge, die ein
Snapshot wiederverwenden kann. Bei portablen Sicherungsständen lässt sich das
Prüfen der fertigen Quellliste in Prozent anzeigen. Beim Schreiben des portablen
Vollarchivs oder beim Verarbeiten der Repository-Daten werden dagegen gemeldete
Bytes ohne geschätzten Gesamtwert angezeigt. **100 % eines Schritts bedeutet
nicht «Backup fertig»**: Dafür ist der Abschlussstatus massgebend. Die Anzeige
benötigt keinen zusätzlichen Dateiscan. Ausblenden stoppt die Sicherung nicht.

**Ab 1.2.6:** Mit **Hinweis zurücksetzen** lässt sich
die Meldung zum letzten protokollierten Fehler dauerhaft bestätigen. Das löscht
keine Protokolle und erklärt keinen fehlgeschlagenen Vorgang für erfolgreich.
Ein neuer Fehler erscheint wieder; offene Dienst-Wiederanläufe bleiben unabhängig
davon sichtbar und müssen weiterhin geklärt werden.

Ab 1.2.6 erscheinen Aktionsmeldungen als Klartext
statt interner Kennungen wie `task_started`. Die Integritätsprüfung zeigt direkt
im **Live-Status** ihre Prüfphase sowie tatsächlich gelesene Bytes und vollständig
gehashte Dateiinhalte. Mehrere Hardlinks auf denselben Inhalt werden dabei nur
einmal gelesen. Bei portablen Vollarchiven ist ein Prozentwert für das Lesen der
Archivdatei möglich; er bestätigt noch keinen erfolgreichen Prüfabschluss.
Für Dateibäume und gemeinsame Repositorys wird keine Gesamtgrösse erfunden.
Bei unbekanntem Umfang ersetzt ein kleiner Punkt den laufenden Balken. Er hellt
nur bei einer neuen, aktuellen Rückmeldung einmal sanft auf, nicht bei jedem
Browserabruf. Bereits gelesene Daten und das Alter der letzten Rückmeldung
bleiben sichtbar. Bei bekannter Archivgrösse bleibt der schmale Prozentbalken.
Die Einstellung für reduzierte Bewegung wird berücksichtigt. Es gibt keinen
zusätzlichen Vorabscan und keine Änderung der eigentlichen Inhaltsprüfung.
Struktur- und Repository-Prüfungen liefern nicht in jedem Schritt laufende Zähler.
Bleiben Messwerte länger aus, weist die Anzeige darauf hin; der Punkt ruht und
ein vorhandener Balken wird ausgeblendet. Schliessen der Anzeige beendet keine Prüfung.

Nach Abschluss steht das Ergebnis oberhalb des technischen Protokolls.

Der Button **Prüfbericht anzeigen** im Live-Status öffnet direkt den zuletzt
gespeicherten Bericht des zugeordneten Backups am eingestellten Ziel. Er startet
keine neue Prüfung und verändert keine Einstellungen. Backup-ID und Prüfdatum
bleiben sichtbar: Bei mehreren Prüfläufen oder einem fehlgeschlagenen Lauf kann
der gespeicherte Bericht aus einem anderen Lauf stammen. Die Ergebnisansicht
lässt sich schliessen und wieder anzeigen, ohne die Vergleichsbasis zu löschen.

Die Ergebnisanzeige unterscheidet:

- **Prüfsummen erfolgreich erstellt – Vergleichsbasis gespeichert:** erster Lauf
  ohne frühere Prüfbasis; kein rückwirkender Nachweis der ursprünglichen Sicherung.
- **Integritätsprüfung bestanden:** der Vergleich bzw. die Repository-Prüfung
  war erfolgreich. Kein Ersatz für einen Wiederherstellungstest.
- **Abweichungen von der Vergleichsbasis gefunden:** Details im Prüfbericht
  prüfen; die Vergleichsbasis bleibt unverändert.
- **Integritätsprüfung nicht erfolgreich abgeschlossen:** Fehler im Protokoll
  prüfen; ein älterer Prüfbericht bestätigt diesen fehlgeschlagenen Lauf nicht.

**Auf dem eigenen LoxBerry ausprobieren:** Ein bereits erfolgreich abgeschlossenes
Backup am eingestellten Ziel reicht; seine Daten müssen dafür nicht geändert werden.

1. Unter **Backups → Prüfen und schützen → Dateiinhalte prüfen** die Prüfung für
   das gewünschte Backup starten. **Backup-Struktur prüfen** und **Nächstes
   Backup prüfen** starten nicht diese Dateiinhaltsprüfung.
2. Den **Live-Status** im geöffneten Browser beobachten. Bei einer
   Linux-Dateisicherung ist der Punkt sichtbar, beim Lesen eines portablen
   Vollarchivs der Prozentbalken. Portable Repository-Stände zeigen keinen
   Prozentwert. Bei kleinen Archiven kann die Lesephase schon zwischen zwei
   Anzeigenaktualisierungen enden. Für den Balkentest ein grösseres portables
   Vollbackup verwenden; ein zusätzlicher tar.gz-Export zählt dafür nicht.
3. Nach Abschluss **Prüfbericht anzeigen** wählen und Backup-ID sowie Prüfdatum
   kontrollieren. Wurde bei einer Dateisicherung oder einem portablen Vollarchiv
   erst die Vergleichsbasis angelegt, dieselbe Sicherung nochmals prüfen: Dieser
   Lauf vergleicht ihren Inhalt mit der gespeicherten Basis.

**Nur den Prüfbericht löschen (ab 1.2.6):** Öffne **Prüfbericht anzeigen**
im Live-Status oder **Backups → Prüfen und schützen → Prüfbericht**. Wähle im
geöffneten Bericht **Prüfbericht löschen**, kontrolliere die Backup-ID und bestätige.
Damit entfernst du nur den angezeigten Bericht. **Backup, Prüfsummen-Vergleichsbasis,
Abschlussprüfung, Protokolle und persönliche Restore-Testeinträge bleiben erhalten.**
**Abbrechen** ändert nichts; **Schliessen** blendet nur die Ansicht aus.

Bei der nächsten manuellen oder geplanten Dateiinhaltsprüfung kann ein neuer
Bericht entstehen. Bestehende Prüfsummen werden weiterhin als Vergleichsbasis
verwendet. Wurde der angezeigte Bericht inzwischen ersetzt, lade ihn vor dem
Löschen erneut. **Nicht verwechseln:** **Löschen** in der Backup-Zeile betrifft
die ganze Sicherung; für das Entfernen eines Berichts ist das nicht nötig.

**Navigation ab 1.2.6:** Wähle bei einer Linux-Dateisicherung
**Dateien**, um direkt zur Dateiansicht zu springen. **Öffnen** wechselt in das
gewählte Verzeichnis, **Eine Ebene höher** zurück. **Ansicht schliessen** führt
zur passenden Schaltfläche in der Backup-Liste zurück, wenn die Zeile noch
vorhanden ist. Bei **Restore** erscheint die Vorbereitung zum gewählten Backup;
dieser Klick startet keine Wiederherstellung. Neue Vorgänge zeigen den
**Live-Status**, Prüfungen ihren Bericht und Fehler die zugehörige Meldung.
Wenn du zwischenzeitlich woanders weiterliest, zieht dich eine verspätete
Antwort nicht zurück. Ein Download bleibt ein Download ohne Ansichtswechsel.

**Ab 1.2.2-beta:** Geladene Prüfergebnisse, Aktionsmeldungen,
Restore-Vorschauen und der Live-Status lassen sich vollständig schliessen und
bei Bedarf wieder anzeigen. Automatische Aktualisierungen öffnen bewusst
geschlossene Ansichten nicht wieder. Das Schliessen betrifft nur die Anzeige:
Ein laufender Vorgang läuft weiter, ungespeicherte Eingaben bleiben erhalten.
Zum Abbrechen eines Backups dient ausschliesslich **Backup stoppen**.

CSS und JavaScript werden über ihren Inhaltsstand geladen, sodass auch
Korrekturen ohne Versionssprung nach erneutem Öffnen der Plugin-Seite sichtbar
werden.

Nach dem Start eines Backups erscheint ein Live-Status. Er zeigt fortlaufend,
was das Backend gerade macht, z. B. Dienst-/Container-Stop, `rsync`-Fortschritt,
Export und Aufbewahrung.
Nach einem erfolgreich selbst gestarteten Hintergrundvorgang wird die vorherige
Prüfansicht geschlossen und der Live-Status einmalig sichtbar gemacht. Weitere
Statusabfragen verschieben die Ansicht nicht; ein Startfehler lässt den
Prüfbericht zur Fehlersuche erhalten. Diese Bedienkorrektur ist in 1.2.2-beta
enthalten und umfasst auch **Externes Backup
importieren**. Die Zielauswahl lässt sich dort auch mit Enter oder Leertaste
bedienen; sie ändert nur den Entwurf, ohne zu speichern oder ein Backup zu starten.

Während ein Backup läuft:

- bleibt der Live-Status beim Navigieren im Plugin erhalten
- kann seine Anzeige geschlossen und später erneut geöffnet werden (ab 1.2.2-beta)
- kann ein laufendes Backup über `Backup stoppen` abgebrochen werden
- sind Datei-Explorer, Restore und Export für dieses laufende Backup gesperrt

Export und Import grosser `.tar.gz`-Archive laufen ebenfalls als Hintergrundjob
mit Live-Status. Dadurch bleibt die Weboberfläche erreichbar, während das Archiv
erstellt, geprüft oder importiert wird.

Die Webanzeige stellt die von `rsync` verwendeten Wagenrückläufe als echte
Zeilenenden dar und entfernt reine Terminal-Steuerzeichen. Alle
Meldungen des angezeigten Ausschnitts bleiben getrennt lesbar. Lange Einzelzeilen
werden nicht mitten im Text umgebrochen, sondern können horizontal gescrollt
werden. Die Liveanzeige ist bewusst begrenzt; das **vollständige Originalprotokoll**
kann separat heruntergeladen werden und bleibt unverändert. Wer nach oben
scrollt, wird durch Aktualisierungen nicht wieder ans Ende versetzt.

Nach Abschluss stoppt die Anzeige der letzten Log-Aktualisierung. Die
Backup-Liste wird anschliessend aktualisiert.
Ungespeicherte Einstellungen werden dabei nicht durch eine automatische
Seitennavigation verworfen. Auch ohne Start-Link erkennt die Übersicht laufende
Zeitplanaufträge und bietet die Auftragshistorie an.

**Ansichten während eines Backups:** Die gespeicherten Prüfhinweise und Dateien
älterer, abgeschlossener Backups können weiterhin angesehen werden. Aufwendige
zusätzliche Vorprüfungen werden ab 1.2.2-beta bei belegter Vorgangssperre
frühzeitig abgewiesen; sie warten nicht auf den Abschluss des Backups. Öffnen
oder Schliessen einer Ansicht hält den Hintergrundvorgang nicht an.

Die Angabe **Letzte Log-Aktualisierung** bezeichnet die letzte Ausgabe in der
Logdatei, nicht den Zeitpunkt der letzten Statusabfrage. Ein stiller Kopierlauf
kann daher längere Zeit keine neue Logzeile erzeugen. Beim Hochscrollen bleibt
die Leseposition erhalten; **Zum Ende des Logs** zeigt wieder die neueste
Ausgabe. Fehlende Logausgabe allein beweist weder Stillstand noch Fortschritt.

### Verhalten Nach Einem LoxBerry-Neustart

LoxBerry kann das normale Plugin-Logverzeichnis beim Start neu anlegen und dem
Benutzer `loxberry` zuweisen. Host Backup verwendet dieses plattformverwaltete
Verzeichnis deshalb nicht für privilegierte Task-Dateien. Backup-, Restore-,
Import- und Export-Logs liegen dauerhaft und root-geschützt unter:

```text
/var/lib/loxberryhostbackup/logs/
```

Die Oberfläche liest diese Logs ausschliesslich über den begrenzten
Root-Dispatcher. Die gespeicherte Konfiguration bleibt unabhängig davon unter
`/opt/loxberry/config/plugins/loxberryhostbackup/config.json` erhalten. Kann die
Konfiguration aus einem anderen technischen Grund nicht geladen werden, werden
Speichern und Backup-Start gesperrt. Sichtbare Ersatzwerte können dadurch nicht
versehentlich über die vorhandenen Einstellungen geschrieben werden.

Zusätzlich liegen Dienst-Neustartjournale unter
`/var/lib/loxberryhostbackup/restart-journals/`. Vor einem Dienst-Stopp wird dort
dauerhaft festgehalten, was gegebenenfalls neu gestartet werden muss. Das
funktioniert auch bei verschwundenem Backup-Medium. Offene Neustarts werden
beim Booten, danach alle fünf Minuten und vor einem neuen Backup erneut versucht.
Laufende Aufträge bleiben unberührt; nur im Journal festgehaltene Dienste oder
Container werden behandelt. Misslingt ein Neustart, bleibt das Journal erhalten.
Ab 1.2.3-beta werden ausschliesslich
bestätigt nicht mehr vorhandene Docker-IDs in inaktiven Vorgängen gesondert
behandelt; der Nachweis bleibt in `recovery-history/` erhalten. Siehe
[Dienst-Wiederanlauf](#dienste-und-container-anhalten).

## Backup-Liste Und Aktionen

Die Backup-Liste zeigt pro Backup:

- ID
- Status
- Host
- Grösse
- Dateianzahl
- Abschlusszeit
- Exportstatus
- verfügbare Aktionen

Mögliche Aktionen:

- `Dateien`: Backup-Explorer für ein vollständiges Backup öffnen.
- `Restore`: Restore-Bereich für genau dieses Backup vorbereiten.
- `Export`: vorhandenes Export-Archiv herunterladen oder Export anstossen.
- `Löschen`: Backup und zugehöriges Export-Archiv entfernen.

`Datei auswählen` und `Externes Backup importieren` sind für bereits extern
gespeicherte `.tar.gz`-Backup-Archive gedacht, z. B. wenn ein Backup vom PC oder
einem anderen Speicherort wieder in das Plugin geholt werden soll.

## Restore

Ein vollständiger Restore schreibt entweder nach `/` (laufender Host, riskant)
oder in ein ausdrücklich gewähltes Offline-Zielverzeichnis. Bestehende Dateien
im freigegebenen Zielbereich können ersetzt und beim rsync-Restore gelöscht werden.
Die zum Backup gespeicherten Ausschlüsse bleiben beim Restore geschützt;
fehlende oder unsichere Ausschlussdateien blockieren den Vorgang.

Der Restore ist deshalb absichtlich mehrstufig:

Ab 1.2.6 ist die Vorschau an Backup-ID, Zielpfad und Volume-Zuordnung
gebunden. Änderst du diese Angaben, erstelle die Vorschau erneut. Die Bestätigung
ersetzt keine aktuelle Ziel- oder Dateisystemprüfung durch das Backend. Auch ohne
JavaScript kannst du erst die Vorschau erstellen und anschliessend separat starten.

1. In der Backup-Liste beim gewünschten Backup `Restore` wählen.
2. Ziel und gegebenenfalls Volume-Zuordnungen angeben; Restore-Check und echte
   Datei-/Löschvorschau im Restore-Bereich prüfen.
3. Die vollständige Backup-ID als Sicherheits-Challenge eingeben.
4. Restore per Checkbox ausdrücklich bestätigen.
5. Bei einem degradierten Backup den Metadatenverlust separat akzeptieren.
6. Restore starten.

Der Restore-Bereich wird nur angezeigt, wenn vorher ein Backup aus der Liste
ausgewählt wurde.

Für einen vollständigen Restore ist ein frisch installiertes Zielsystem oder
eine Rescue-/Offline-Umgebung vorzuziehen.

Nur finalisierte Backups mit passender Validierung sind restorefähig. Die
Quelle wird durch Marker und Manifest-ID gebunden, laufende Operationen sind
global und pro Backup gesperrt, und ein Restore wertet nur Exit-Code 0 als
Erfolg. Portable Sicherung ist in der Weboberfläche absichtlich nicht startbar;
hierfür ist der Offline-Helper vorgesehen.

Separate Quell-Volumes werden nicht stillschweigend auf das Root-Dateisystem
zurückkopiert. Sie benötigen eine ausdrückliche Zuordnung zu vorhandenen,
sicheren Zielverzeichnissen; die Vorschau benennt ausgelassene Volumes. Portable
Archive erfordert zusätzlich ein Offline-Ziel ungleich `/`, respektiert dieselben
Ausschlüsse und löscht keine am Ziel zusätzlich vorhandenen Dateien.

Einzelne Dateien oder Ordner lassen sich in einen **neu angelegten**
`recovered-…`-Unterordner an einem alternativen Ort zurückholen. Dieser Weg
überschreibt keine dort vorhandenen Benutzerdateien und stoppt keine Dienste.
Ein unvollständiger Wiederherstellungsordner bleibt bei Fehlern zur Prüfung
erhalten. Symbolische Links werden als Links wiederhergestellt, nicht verfolgt.
Das je Backup herunterladbare Recovery-Blatt enthält die dazu passenden
Offline-Schritte; Bootpartition, Bootloader und Systemtest bleiben eigene Schritte.

## Inhaltsprüfung, Wartung und Diagnose

Seit 1.2.0 liegt **Erweiterte Aufbewahrung und Integritätsprüfung**
unter **Optionen und Freigaben**, direkt unter **Zu stoppende Dienste vor dem
Backup**. Der Bereich ist zunächst zugeklappt und verwendet dieselbe kompakte
Schriftgrösse wie die übrigen Einstellungsbereiche. Die neue Anordnung und das
Aufklappen ändern keine gespeicherten Werte und aktivieren keine Prüfung.
Der Infobutton direkt am Aufklapptitel erklärt Aufbewahrung, optionale
Integritätsprüfung, deren Grenzen sowie Speichern und Löschvorschau. Das Lesen
der Hilfe klappt den Bereich nicht auf und startet keine Aktion.

**Wartungseinstellungen speichern** übernimmt die dortigen Werte weiterhin als
eigene Aktion. **Löschvorschau anzeigen** bleibt davon getrennt: zuerst geänderte
Einstellungen speichern, dann die Vorschau des gespeicherten Stands prüfen.
Die Vorschau speichert keine Einstellungen und löscht nichts; eine Löschung
erfordert weiterhin eine separate Bestätigung. Auch ohne JavaScript bleiben die
eigenen Speicher- und Vorschaubuttons nutzbar.

Die optionale Inhaltsprüfung ist standardmässig ausgeschaltet. Bei Aktivierung
wird nach einem erfolgreichen neuen Backup eine Prüfbasis aufgezeichnet. Ein
späterer Vergleich erkennt Änderungen und fehlende Dateien. Für vorhandene
Sicherungen bedeutet der erste Lauf nur **Prüfbasis erstellt**, nicht nachträglich
bewiesene Originaltreue. Die automatische Prüfung kontrolliert stündlich, ob nach
dem gespeicherten Intervall (Standard: 7 Tage) eine Sicherung fällig ist, und prüft
höchstens eine fällige Sicherung pro Aufruf. Ein Prüfbericht kann heruntergeladen werden.

**Ab 1.2.6:** Lesende Struktur- und Inhaltsprüfungen
akzeptieren auch die von der Sicherung erhaltenen Linux-Spezialdateien. Bei FIFOs,
Sockets und Gerätedateien werden Typ und Metadaten erfasst, nicht deren Inhalt
geöffnet. Normale Dateien werden weiterhin per Prüfsumme verglichen. Die strengeren
Import- und Restore-Regeln werden dadurch nicht gelockert. Enthält eine alte
Prüfbasis nur unspezifische Spezialdatei-Einträge, weist der Bericht auf diese
fehlende Typinformation hin; die alte Basis wird nicht automatisch überschrieben.

**Ab 1.2.2-beta:** Bei **Prüfung mit Hinweis** lassen sich die einzelnen
Hinweise und Prüfpunkte der gespeicherten Backup-Abschlussprüfung direkt am
betroffenen Backup öffnen. Das ist ein lesender Zugriff auf
`backup-validation.json`, kein neuer Prüflauf. Die Abschlussprüfung und der
**Prüfbericht** der optionalen Inhaltsprüfung sind unterschiedliche Nachweise.
Ein fehlender oder nicht lesbarer Abschlussbericht wird entsprechend angezeigt
und nicht als erfolgreiche Prüfung ausgegeben.

Der separate **Prüfbericht** der Inhaltsprüfung unterscheidet ab 1.2.2-beta
zwischen noch nicht vorhandenem Bericht, nicht lesbaren Berichtsdaten und einem
Bericht, der nicht mehr zum aktuellen Backup passt. Keiner dieser Zustände gilt
als erfolgreiche Inhaltsprüfung; für nicht verfügbare Berichtsdaten wird kein
scheinbar gültiger Bericht-Download angeboten. Ein vorhandener veralteter Bericht
bleibt als entsprechend gekennzeichnete Historie herunterladbar.

`Kopie abgeschlossen`, `Struktur geprüft`, `Inhalt mit Prüfbasis verglichen` und
`vollständiger Restore getestet` sind ausdrücklich unterschiedliche Nachweise.
Eine Inhaltsprüfung ersetzt keinen Teststart des wiederhergestellten Systems.
Einen selbst durchgeführten Praxistest kannst du je Backup über
**Externen Restoretest dokumentieren** mit Datum, Ergebnis und kurzer Notiz
festhalten. Diese lokale Historie ist ausdrücklich eine persönliche Angabe,
keine vom Plugin überprüfte Boot-/Funktionsbestätigung. Sie ändert weder den
Backupstatus noch die Sicherheitsfreigabe für einen Restore. Geänderte Manifeste
entwerten die Zuordnung eines früheren Testnachweises zum aktuellen Stand.
Ohne dokumentierten Praxistest bleibt die Wiederherstellung nicht nachgewiesen.
Notizen können sensible Angaben enthalten und gehören nicht ungeprüft in
einen öffentlich geteilten Prüfbericht. Bis zu 20 Testeinträge bleiben erhalten.
Prüfbasis und Schutzmarkierungen liegen im lokalen root-geschützten Pluginstatus;
sie werden nicht als unabhängig vertrauenswürdiger Nachweis aus einem fremden
Import übernommen. Umfangreiche Inhaltsprüfungen lesen alle betreffenden Daten
und können auf einem NAS lange dauern.

Die Prüfbasis benötigt zusätzlich lokalen Speicher unter
`/var/lib/loxberryhostbackup/integrity/`, auch wenn das Backup auf einem NAS liegt.
Der Platzbedarf wächst mit Dateizahl, Pfadlängen und Metadaten je Sicherung;
ein Vergleich benötigt vorübergehend einen zweiten Index. Je Prüflauf gelten
maximal 2 GiB Indexplatz und mindestens 256 MiB freie Reserve für lokalen Status.
Reicht der Platz nicht, schlägt die optionale Prüfung mit einem Fehler fehl;
eine vorhandene Prüfbasis wird nicht stillschweigend ersetzt. Die Speicherübersicht
weist lokalen Platz für Prüfindizes, Logs und Quarantäne getrennt aus. Beim
bestätigten Löschen einer Sicherung entfernt das Plugin auch deren zugehörige
lokale Prüfbasis und Bericht. Schlägt nur diese Nachbereinigung fehl, wird das
gemeldet; die bereits gelöschte Sicherung wird dadurch nicht wiederhergestellt.

Fehlgeschlagene Backups bleiben zur bewussten Sichtung und Löschung erhalten.
Alte Aufgabenprotokolle und quarantänisierte Importe lassen sich separat mit
Vorschau bereinigen (Standardalter 30 beziehungsweise 7 Tage). Offene Neustartjournale
werden dabei niemals entfernt. Bereinigung ist endgültig und nicht rückgängig zu machen.

Ein Diagnose-ZIP enthält Version, ausgewählten Taskstatus, anonymisierte
Konfiguration und Mountinformationen. Das optional ausgewählte Originalprotokoll
ist vollständig und kann weiterhin private Pfade oder Adressen enthalten:
**vor dem Weitergeben prüfen**. Pro Diagnosepaket sind maximal 100 MiB Logdaten
vorgesehen; grössere Originalprotokolle separat herunterladen.

## Docker Und Datenbanken

Laufende Container und Datenbanken können während eines Live-Backups
inkonsistente Dateien erzeugen.

Für wichtige Dienste sollten daher entweder:

- betroffene Container oder Dienste vor dem Backup gestoppt werden
- Pre-/Post-Hooks für Datenbank-Dumps verwendet werden
- oder applikationsspezifische Backup-Mechanismen genutzt werden

## Kommandozeile

Als root den vertrauenswürdigen Einstieg verwenden:

```sh
/usr/local/sbin/loxberryhostbackup
```

Wichtige Backend-Kommandos:

```sh
/usr/local/sbin/loxberryhostbackup task-overview
/usr/local/sbin/loxberryhostbackup backup-preview
/usr/local/sbin/loxberryhostbackup start
/usr/local/sbin/loxberryhostbackup task-status backup-YYYYMMDD-HHMMSS.log
/usr/local/sbin/loxberryhostbackup browse BACKUP_ID
/usr/local/sbin/loxberryhostbackup export BACKUP_ID
/usr/local/sbin/loxberryhostbackup inspect-backup BACKUP_ID
/usr/local/sbin/loxberryhostbackup verify-backup BACKUP_ID
/usr/local/sbin/loxberryhostbackup storage-info
/usr/local/sbin/loxberryhostbackup maintenance-preview
/usr/local/sbin/loxberryhostbackup restore-plan BACKUP_ID /mnt/recovery-root
```

Offline-Restore eines eigenständigen portablen Vollarchivs (`portable-tar`):

```sh
ALLOW_RESTORE=1 HOSTBACKUP_OFFLINE_RESTORE=1 /usr/local/sbin/loxberryhostbackup restore BACKUP_ID confirm-degraded /mnt/recovery-root
```

Für `portable-repository` gilt stattdessen der dokumentierte
[Repository-Recovery-Ablauf](docs/PORTABLE-REPOSITORY.md#offline-wiederherstellung)
mit Schlüssel und leerem Linux-Zwischenspeicher. Der obige direkte Archivbefehl,
Einzelordner-Export und Verschieben eines einzelnen Standes sind dafür nicht geeignet.

Weitere Backend-Kommandos wie `cat-file` oder `move` sind vorhanden, werden in
der Weboberfläche aber nicht als Standardworkflow geführt.

## Dateien Und Verzeichnisse

Typische LoxBerry-Zielpfade:

```text
/opt/loxberry/webfrontend/htmlauth/plugins/loxberryhostbackup/
/opt/loxberry/bin/plugins/loxberryhostbackup/
/opt/loxberry/config/plugins/loxberryhostbackup/
/opt/loxberry/data/plugins/loxberryhostbackup/
/opt/loxberry/log/plugins/loxberryhostbackup/
/var/lib/loxberryhostbackup/
/var/lib/loxberryhostbackup/logs/
```

Das Verzeichnis unter `/opt/loxberry/log/plugins/` wird von LoxBerry verwaltet
und darf nach einem Neustart `loxberry:loxberry` gehören. Sicherheitskritische
Task-Zustände und Task-Logs liegen unter `/var/lib/loxberryhostbackup/` und
bleiben `root:root` mit eingeschränkten Rechten.

Systemdateien:

```text
/opt/loxberry/system/sudoers/LoxBerryHostBackup
/etc/cron.d/loxberryhostbackup
/usr/local/sbin/loxberryhostbackup-sudo
/usr/local/sbin/loxberryhostbackup
/usr/libexec/loxberryhostbackup/releases/
/usr/libexec/loxberryhostbackup/current
/etc/cron.d/loxberryhostbackup-recovery
/var/lib/loxberryhostbackup
```

Der Root-Einstieg bindet jeden Aufruf an eine unveränderliche, root-eigene
Helferversion. Ein Update schaltet den Verweis `current` atomar um; bereits
laufende Aufgaben verwenden weiterhin ihre bisherige Helferversion. Python-Caches
werden dort nicht angelegt. Alte Helferversionen werden nicht während laufender
Aufgaben entfernt.

## Deinstallation

Bei der Deinstallation entfernt das Plugin seine LoxBerry-Plugin-Dateien und den
Cron-Eintrag `/etc/cron.d/loxberryhostbackup`.

Aktive Vorgänge und tatsächlich noch offene Dienst-Wiederanläufe bleiben aus
Sicherheitsgründen geschützt. Ab 1.2.3-beta blockieren bestätigte,
automatisch archivierte Alt-IDs gelöschter
Docker-Container die Deinstallation nicht mehr. Das bedeutet nicht, dass ein
Docker-Ausfall oder ein echter Dienst-Startfehler automatisch ignoriert wird.
Die lokale Wiederanlauf-Historie wird bei einer bewussten Deinstallation zusammen
mit den lokalen Laufzeitdaten entfernt; benötigte Nachweise vorher sichern.

Backup-Daten auf externen Datenträgern werden nicht automatisch gelöscht. Sie
sollen bewusst erhalten bleiben, damit ein Restore oder eine spätere manuelle
Prüfung möglich bleibt.

## Bekannte Grenzen

- produktive Nutzung weiterhin mit eigener Prüfung der Sicherungen und Wiederherstellung
- noch kein echter Ende-zu-Ende-Restore auf LoxBerry/DietPi produktiv validiert
- kein Ersatz für applikationsspezifische Datenbank-Backups
- Plattformmigration kann manuelle Nacharbeit erfordern
- Bootloader-, Kernel- und Partitionslayout-Themen werden nicht gelöst
- sehr grosse Backups und Exporte müssen auf Speicherplatz und Laufzeit getestet werden
- platzsparende Dateisicherungsstände benötigen zuverlässige Hardlinks, z. B.
  auf `ext4`; portable Sicherungsstände verwenden stattdessen ein Repository
- portable Repository-Stände benötigen einen extern aufbewahrten Schlüssel und
  für den System-Restore vollständigen zusätzlichen Linux-Zwischenspeicher;
  kein direkter Online-Restore und kein Export eines einzelnen Standordners
- kein sektorbasiertes Raw-Disk-/Blockdevice-Image wie z. B. `dd` oder Clonezilla

Der verbindliche Restore-Testplan steht in
[`docs/DR-TESTPLAN.md`](docs/DR-TESTPLAN.md); Sicherheitsgrenzen und
Bedrohungsmodell stehen in [`docs/SECURITY.md`](docs/SECURITY.md).

## Entwicklung

Repository:

```text
https://github.com/herdan75/LoxBerry-Plugin-HostBackup
```

Branch-Zuordnung für 1.2.7-beta

- `main`: stabiler Stand 1.2.6
- `develop`: Vorabversion 1.2.7-beta
- `pre-develop`: älterer Referenzstand; unverändert

Öffentliche Update-Dateien und Freigabereihenfolge:

- `main/release.cfg`: regulärer Updatekanal
- `develop/prerelease.cfg`: Vorabkanal

Der reguläre Kanal bietet 1.2.6 an. Der Vorabkanal bietet 1.2.7-beta an.
Bereits installierte Versionen werden nicht automatisch zurückgesetzt.
Die in `plugin.cfg` hinterlegten Kanaladressen und frühere Release-Pakete
bleiben unverändert. Die [Pluginseite](https://wiki.loxberry.de/plugins/host-backup/start)
wird separat gepflegt.

Paket lokal bauen:

```powershell
powershell -ExecutionPolicy Bypass -File .\package.ps1
```

Alternativ unter Linux/GitHub Actions:

```sh
./package.sh
```
