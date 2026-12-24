# Changelog

Alle nennenswerten Änderungen an diesem Projekt werden in dieser Datei
dokumentiert.

Aktuelle stabile Version: 1.2.6 (10.12.2026).
Frühere Versionen bleiben als historische Einträge erhalten.
Die LoxBerry-Pluginseite wird separat gepflegt.
Restore-Funktionen sollten weiterhin zuerst in einer Test- oder Rescue-Umgebung
validiert werden.

## [1.2.7-beta] - 2026-12-24

### Freigabe für den LoxBerry-Vorabkanal

- Der Vorabkanal liefert das geprüfte Paket 1.2.7-beta. Stable bleibt auf 1.2.6.
  Bei bereits installierter erster Beta das aktualisierte ZIP manuell einspielen,
  da beide Pakete dieselbe Versionsnummer melden.

### Änderungen an der ersten Beta

- Beim Speichern am selben Zielpfad die Registrierung prüfen und bei
  abweichender Freigabe oder fehlendem Marker unverändert lassen.
- Flüchtige Diagnoseprotokolle standardmässig auslassen. Der Schalter
  übermittelt jetzt sowohl die Aktivierung als auch die Deaktivierung.
  Vorhandene Einstellungen bleiben beim Upgrade erhalten.
- Ein individuelles Grössenlimit für den Import beim Speichern beibehalten.
- Verdeckte Netzwerkfreigaben aus der Zielauswahl entfernen.
- [Erweiterte GitHub-Tests](docs/DEVELOP-1.2.7-VALIDATION.md) für Updates,
  SMB-Ausfälle, Docker-Wiederanlauf und Offline-Wiederherstellung in QEMU.
- Der [Praxistest mit DietPi und LoxBerry](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426567)
  umfasst zwei Neustarts des Ubuntu-SMB-Servers und die Wiederherstellung
  beider portablen Vollsicherungen.

### Erste Beta

- Der in [Issue #3](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/issues/3)
  gemeldete Fehlalarm `Backup target device identity changed.` nach erneutem
  Einhängen einer SMB-Freigabe ist behoben. Host Backup aktiviert `autofs` durch
  Öffnen des Verzeichnisses und ermittelt die Freigabe über die Mount-ID des Kernels.
- Bei dynamischen Zielen entfällt der Vergleich flüchtiger `MAJ:MIN`-Werte
  auch für bestehende Registrierungen. Bei gleichem Mountpoint, gleicher
  `autofs`-Map und passendem Marker wird eine frühere `autofs`-Registrierung
  automatisch auf die aktive CIFS-/SMB3-Freigabe umgestellt. Fehlt die
  Freigabe, bricht die Prüfung ab. Lokale Gerätekennungen werden weiter geprüft.
- Die Zielauswahl zeigt auch mehr als sechs Netzwerkfreigaben und berücksichtigt
  aktive SMB-Freigaben unter `/media/smb`. Die Speicherprüfung für das gewählte
  Netzwerkziel erfolgt nach dem Speichern.
- Interne Pluginversion `1.2.7`, Tag `v1.2.7-beta`, Paket
  `LoxBerryHostBackup_1.2.7.zip`. Der reguläre Kanal bleibt auf 1.2.6.
  [Release Notes](docs/RELEASE-1.2.7-beta.md)

## [1.2.6] - 2026-12-10

- Stabile Freigabe der veröffentlichten `1.2.6-beta` vom 29.11.2026 ohne
  Änderungen an der Programmlogik. Beide Pakete melden intern `1.2.6`.
  Wer diese Beta bereits installiert hat, benötigt kein erneutes Funktionsupdate.
- Gegenüber 1.2.5: Live-Fortschritt bei Backups und Integritätsprüfungen ohne
  zusätzlichen Scan, verständlichere Prüfergebnisse und direkter Zugriff auf
  den Prüfbericht. Beim Löschen eines Berichts bleiben Sicherung und Prüfbasis
  erhalten. Die lesende Prüfung unterstützt zulässige Linux-Spezialdateien.
- Verbesserte Navigation, korrigierte Monatsendplanung und eine an Backup,
  Ziel und Volume-Zuordnung gebundene Restore-Vorschau. Die Einzelheiten
  stehen im folgenden Beta-Eintrag.
- Stabiler Tag `v1.2.6`, Paket `LoxBerryHostBackup_1.2.6.zip`. Nach Prüfung
  des öffentlichen Downloads erhalten beide Updatekanäle dasselbe stabile
  Paket. [Release Notes und Prüfnachweise](docs/RELEASE-1.2.6.md).

## [1.2.6-beta] - 2026-11-29

- Interne Pluginversion `1.2.6`, Tag `v1.2.6-beta`, Paket
  `LoxBerryHostBackup_1.2.6.zip`. Nach Prüfung des öffentlichen Downloads
  wurde nur der Vorabkanal umgestellt; der reguläre Kanal blieb bei 1.2.5.
  [Release Notes](docs/RELEASE-1.2.6-beta.md).

- Live-Status für Vollbackups und inkrementelle Sicherungen: Dezenter
  Aktivitätspunkt bei neuer Rückmeldung; ein Balken erscheint nur für einen
  Arbeitsschritt mit festem Umfang. Quellenauswahl, Linux-Dateikopie und
  portable Sicherungen verwenden Zähler aus dem laufenden Vorgang – ohne
  zusätzlichen Dateiscan oder geschätzten Gesamtfortschritt. Bleibt eine
  Statusabfrage hängen, wird ein veralteter Fortschrittsbalken dennoch ausgeblendet.
- Im geöffneten Prüfbericht lässt sich nach Rückfrage nur dieser Bericht
  löschen. Backup, Vergleichsbasis, Abschlussprüfung und persönliche
  Restore-Testeinträge bleiben erhalten. Eine inzwischen neuere Berichtsversion
  wird nicht durch einen alten Löschdialog entfernt.
- Nach einem Klick auf Dateien, Restore oder eine Prüfung direkt die gewünschte
  Ansicht zeigen, auch wenn die Backup-Liste noch lädt. Beim Schliessen
  möglichst zum auslösenden Button zurückkehren; verspätete Antworten und
  Hintergrundaktualisierungen unterbrechen die neue Auswahl nicht.
- Monatsplanung: Auch bei mehreren gewählten Tagen (z. B. 29. und 31.) den
  vorgesehenen Ersatztermin am Monatsende ausführen.
- Web-Restore: Vorschau an Backup, Ziel und Volume-Zuordnung binden.
  Geänderte Eingaben erfordern vor dem Start eine neue Vorschau; ohne
  JavaScript ist der Vorschau-Schritt ebenfalls verfügbar.
- Live-Status: Startphase ohne Prozess-ID nicht vorschnell als Fehler werten;
  einen beendeten Import nach Logbereinigung nicht erneut als laufend anzeigen.
- Einen unterbrochenen Export von einem laufenden Export unterscheiden und die
  Wiederholung anbieten. Fehler bei der Platzabfrage auf USB/NAS als solche
  ausgeben; unbekannt ist weder null freier Speicher noch eine Startfreigabe.
- Sprungnavigation im Seitenkopf, direkter Live-Status für aktive Backups und
  erneut ladbare Backup-Liste. Ein Lesefehler ist keine leere Sicherungsliste.
- Nach einer Integritätsprüfung den zuletzt gespeicherten Prüfbericht direkt im
  Live-Status öffnen können. Backup-Zuordnung und Antwort-ID prüfen, veraltete
  Antworten nach Aufgabenwechsel oder Schliessen verwerfen. Keine neue Prüfung
  starten; Prüfbasis und vorhandene Löschschutzregeln bleiben unverändert.
- Bei unbekanntem Prüfumfang den unruhigen Laufbalken durch einen kleinen Punkt
  ersetzen. Er hellt nur bei einer neuen, aktuellen Rückmeldung einmal sanft auf;
  wiederholte oder veraltete Meldungen erzeugen keinen Puls. Bei bekanntem Umfang
  bleibt ein schmaler Prozentbalken. Reduzierte Bewegung berücksichtigen; kein
  zusätzlicher Scan und keine Änderung der eigentlichen Integritätsprüfung.
- UTF-8-Ausgabe der Webmeldungen korrigieren: Umlaute werden an der
  JSON-Schnittstelle genau einmal codiert. Bestätigungen, Fehlermeldungen und
  eingebettete Backend-Texte bleiben lesbar; HTML und Binärdownloads behalten
  ihre bisherigen Ausgabepfade. Tatsächliche CGI-Serialisierung zusätzlich testen.
- Hinweis- und Hilfetexte sprachlich vereinheitlichen (Schweizer Schreibweise),
  irreführende Aussagen zum Dienstneustart und zur portablen Sicherung korrigieren.
  Aktionsbestätigungen wie `task_started` durch verständliche Texte ersetzen.
- Inhaltsprüfung direkt im Live-Status mit gedrosselten echten Lesezählern und
  eindeutiger Ergebnisanzeige ergänzen. Prozentwerte nur für die bekannte Grösse
  eines portablen Vollarchivs; bei unbekanntem Umfang keine Schätzung vortäuschen.
  Ausbleibende Messwerte kennzeichnen und den Aktivitätsbalken dann ausblenden.
  Erste Prüfbasis, bestandener Vergleich, Abweichungen und Abbruch bleiben getrennt.
  Fortschrittsmeldungen verändern weder Prüfsummen noch Vergleichsbasis oder
  Erfolgsentscheidung. Bestehende Vorgänge ohne Messwerte bleiben darstellbar.
- Inhalts- und Strukturprüfung vorhandener Sicherungen von der strengen
  Importprüfung trennen: zulässige Linux-Spezialdateien werden bei lesenden
  Prüfungen nicht mehr pauschal abgewiesen. FIFOs, Sockets und Gerätedateien
  werden nur anhand ihrer Metadaten geprüft, niemals als Datenstrom geöffnet.
  Beim Dateihashing einen zwischenzeitlichen Wechsel zu einer FIFO abfangen,
  ohne auf einen schreibenden Prozess zu warten.
  Die Sicherheitsregeln vor Import und Wiederherstellung bleiben unverändert.
- Spezialdateitypen in neuen Prüfbasis-Einträgen ausdrücklich unterscheiden.
  Alte Vergleichsbasen ohne Typangabe werden nicht stillschweigend ersetzt oder
  als vollständig geprüft ausgegeben; der Prüfbericht erklärt diese Einschränkung.
- Den Hinweis auf den letzten protokollierten Fehler separat zurücksetzen können.
  Protokolle, Aufgabenstatus, Prüfberichte und offene Dienst-Wiederanläufe bleiben
  erhalten. Neue Fehlervorgänge werden weiterhin angezeigt.
- Regressionstests für Spezialdateien, die vollständige Verifizierungs-Aufrufkette
  und das dauerhafte Bestätigen der Fehleranzeige ergänzen. Die Prüfnachweise zu
  [Spezialdateien und Fehleranzeige](docs/VALIDATION-verification-and-error-notice.md)
  sowie [Meldungen und Fortschritt](docs/VALIDATION-ui-notices-progress.md)
  beziehen sich auf die jeweils angegebenen Entwicklungsstände.

## [1.2.5] - 2026-11-14

- Reguläre Freigabe des seit 31.10.2026 veröffentlichten Vorabstands
  `1.2.5-beta`, ohne neue Runtime-Änderungen. Enthalten sind die Quellenkorrekturen
  für systemd-nspawn/cgroup, die unveränderte Verarbeitung von Unicode-Zeichen
  in Mount-Namen und die verbesserte, zeitlich begrenzte Docker-Erkennung.
- Programm- und Paketversion bleiben numerisch `1.2.5`; stabiler Tag `v1.2.5`
  und Paket `LoxBerryHostBackup_1.2.5.zip`. Nach erfolgreicher Prüfung des öffentlichen
  ZIPs verweisen reguläre und Vorabversions-Kanaldatei auf dasselbe stabile Paket.
  Ein Branch-Push allein aktiviert die neue Version nicht.
- Bestehende Installationen von 1.2.5-beta und gleich nummerierte manuelle
  1.2.5-Pakete erhalten keinen numerischen Versionssprung. Die veröffentlichte
  Beta und der geprüfte Teststand `da034bd` enthalten dieselbe Programmlogik;
  kein erneutes Funktionsupdate erforderlich. Bei einem älteren oder unbekannten
  Testpaket das endgültige stabile ZIP direkt darüber installieren.
- README, Release-Dokumentation und Kanalprüfungen nachgezogen. Keine neuen
  Sicherungsmodi und keine automatische Änderung gespeicherter Einstellungen.
  Vorhandene Beta-Testnachweise und die erneute Prüfung der stabilen Freigabe
  bleiben getrennt dokumentiert: [Release Notes](docs/RELEASE-1.2.5.md).
- GitHub-Buildumgebung auf Ubuntu 24.04 festgelegt, da das inzwischen auf 26.04
  umgestellte `ubuntu-latest` mit der festgelegten Browser-Testversion nicht
  kompatibel ist. Keine Änderung der installierten Plugin-Dateien oder Browser-
  Testabhängigkeiten; vollständige Freigabeprüfung auf der festgelegten Plattform.

## [1.2.5-beta] - 2026-10-31

- Interne Programm- und Paketversion 1.2.5, Tag `v1.2.5-beta` und
  `LoxBerryHostBackup_1.2.5.zip`. Programmlogik unverändert gegenüber dem
  geprüften Teststand `da034bd`; nur Freigabedokumentation und Kanalmetadaten
  werden nachgezogen. Bestehende manuelle 1.2.5-Installationen erhalten keinen
  numerischen Versionssprung. [Release Notes](docs/RELEASE-1.2.5-beta.md).

- Quellenprüfung in systemd-nspawn korrigieren: Der vom Kernel angehängte
  terminale Marker `//deleted` wird nur in Mount-Root-Identitäten akzeptiert.
  Die vollständige Kennung bleibt für Vergleiche erhalten. Benutzerpfade,
  Mount-Ziele, Namespace-Kennungen und der Schutz ausgewählter Quellen bleiben
  geprüft; technische Mounts werden nicht einfach aus dem Inventar entfernt.
- Weitere Container-Sonderfälle abdecken: Führende Elternsegmente wie `/..`
  nur in internen cgroup-/cgroup2-Mount-Roots erlauben und unverändert vergleichen.
  Mount-Inventare nach ihren tatsächlichen Feld-/Zeilentrennern lesen, damit
  Unicode-Leerzeichen weder Pfade verkürzen noch zusätzliche Datensätze erzeugen.
  Strenge Benutzerpfade, Ausschlüsse und Erkennung geänderter Quellen beibehalten.
- Docker-Vorprüfung zwischen fehlendem Client, unerreichbarer Engine und
  erreichbarer Engine mit null laufenden Containern unterscheiden. Abfragen
  zeitlich begrenzen und Fehler nicht als bekannte Anzahl null ausgeben.
  Ohne erforderlichen Docker-Stopp kein falscher Startblock; konfigurierte
  Docker-Stopps benötigen weiterhin eine erreichbare Engine. Kein automatischer
  Zugriff auf Docker ausserhalb des LoxBerry-Containers.
- Die zusätzliche Docker-Inventarisierung beim Schreiben der Backup-Dokumentation
  ebenfalls zeitlich begrenzen und Fehler als unbekannten Zustand festhalten.
  Vollständiges `docker.json` atomar schreiben; fehlende optionale Inventardaten
  dürfen den Backup-Worker nicht abbrechen. Echte Dateischreibfehler und nicht
  ausführbare erforderliche Docker-Stopps bleiben blockierend.
- Regressionen für Mount-Identitäten und Docker-Prüfzustände ergänzen; bestehende
  NAS-, Quellen-, Dienstestopp-, Recovery-, Watchdog-, UI- und Sicherheitstests
  bleiben Teil der vollständigen GitHub-Prüfung.
- Vorabkanal auf 1.2.5-beta umgestellt, nach erfolgreicher Tag-Pipeline und
  Prüfung des öffentlichen ZIPs. Stabiles Release und regulärer Updatekanal
  bleiben 1.2.4.

## [1.2.4] - 2026-10-23

- Reguläres Release mit allen Korrekturen aus 1.2.1-beta, 1.2.2-beta und
  1.2.3-beta sowie den nachfolgenden Quellen-, Laufzeitdaten- und Watchdog-
  Korrekturen. Beide LoxBerry-Updatekanäle verwenden das Paket 1.2.4 unter
  `v1.2.4`. Update ohne vorherige Deinstallation; gleich nummerierte manuelle
  Testpakete mit dem endgültigen ZIP überschreiben, da kein Versionssprung erfolgt.
  Freigabebasis, Prüfgrenzen und Upgrade-Hinweise: [Release Notes](docs/RELEASE-1.2.4.md).

- LoxPanel 0.9.9 unterstützen: Die im offiziellen Installationspaket in eine
  Hilfsfunktion ausgelagerte Watchdog-Sperrprüfung erkennen. Die vorhandene
  Sperre vor dem Container-Stopp bis nach dem Wiederanlaufversuch halten;
  kein Image-Update, keine Container-Neuanlage und kein zusätzlicher Modus.
  Alte manuelle Stoppvarianten und bisherige Sperrvarianten bleiben unterstützt.
  Erkennung und Regressionen verwenden das veröffentlichte Originalpaket,
  nicht nur dessen Versionsnummer. Keine allgemeine Freigabe unbekannter
  Controller und keine neue AudioServer4Home-Automatisierung.
- LoxPanel-Kompatibilität anhand echter veröffentlichter Plugin-Pakete korrigieren:
  Die Versionen 0.3.0 bis 0.7.0 verwenden einen bewussten Stoppmarker statt der
  erst später hinzugefügten Watchdog-Sperre. Vorprüfung und Worker unterscheiden
  diese Verfahren; ein bestätigter manueller Stopp bleibt erhalten und wird
  nicht von HostBackup aufgehoben. Ungeeignete oder noch laufende Konfigurationen
  werden bereits vor Anlage eines Backup-Verzeichnisses verständlich gemeldet.
  Neue Tests verwenden die veröffentlichten Controller mit Herkunfts-/Hashbeleg.
- Containerprobleme verständlich anzeigen: Unerwarteter Wiederstart, entfernte
  Container und nicht prüfbarer Docker-Zustand erhalten getrennte Erklärungen
  mit ursprünglichem Containernamen, ID und nächsten Schritten. Die Diagnose
  bleibt beim Vorgang gespeichert und im Live-Status aufklappbar, auch nach
  Cleanup, langem Log oder Seitenreload. Ein unbekannter Verursacher wird nicht
  als bewiesener Watchdog-Fehler ausgegeben; keine neue Einstellung nötig.
- Nachbesserung für LoxPanel: Beim ausgewählten Container die vorhandene
  Watchdog-Sperre vor dem Stopp erwerben und bis nach dem Wiederanlauf halten.
  Kein neuer Modus, keine dauerhafte Abschaltung, keine Container-Neuerstellung
  und kein Image-Update. Fehler- und Abbruchpfade geben die Sperre ebenfalls frei.
  Lesbarkeit für den LoxBerry-Benutzer, Sperrdatei und unterstütztes
  Controller-Protokoll werden geprüft; fremder Plugin-Code wird nicht ausgeführt.
- Tatsächlich gestoppte Docker-Container vor und nach dem Kopieren anhand des
  lokalen Journals prüfen. Fremder Wiederanlauf, fehlende ID oder eine nicht
  verfügbare Docker-Abfrage bleiben konkrete Konsistenzfehler; Ersatzcontainer
  werden nicht automatisch übernommen. AudioServer4Home und andere Überwachungen
  sind dadurch nicht automatisch koordiniert und müssen weiterhin über ihre
  eigene Oberfläche vor der Vorprüfung gestoppt und danach wieder gestartet werden.
- Regression der neuen Quellenprüfung korrigiert: gültige Docker-/Linux-
  Namespace-Einbindungen mit Kennungen wie `net:[123]` werden als Mount-Identität
  erkannt und nicht mehr als ungültiger Quellpfad abgewiesen. Benutzerpfade,
  Mount-Ziele und der Schutz gegen überdeckte Sicherungsquellen bleiben strikt.
  Fehlgeschlagene oder unlesbare Quellenantworten werden ohne nachfolgenden
  JSON-Traceback als verständlicher Vorprüfungsfehler ausgegeben.
- Hinweis zur optionalen Mitsicherung flüchtiger Diagnoseprotokolle kompakt und
  in normaler Schrift darstellen; keine Kollision mit LoxBerrys globaler
  `wide`-Typografie. Standard bleibt aus, Einsatzzweck Fehlersuche und mögliche
  Logrotationsfehler werden kurz erklärt. Desktop-/Handy-Layouttest ergänzt.
- Gemeinsame Laufzeitdaten-Regel vor der Dateiaufzählung für rsync, TAR und
  portable Repository-Sicherungen. Reguläre Diagnoseinhalte unter LoxBerry
  `log/plugins`, `log/system_tmpfs` und den zugehörigen bekannten Ramlog-Pfaden
  standardmässig auslassen; Verzeichnisstruktur und Metadaten, Links, Sonderdateien,
  dauerhafte Installationsnachweise und Nutzdaten erhalten. Keine allgemeine
  `.log`-Ausnahme, kein pauschales Ignorieren von Kopierfehlern.
- Erweiterte Option `include_runtime_logs` mit sichtbarer Erklärung in Oberfläche,
  Vorprüfung und Kurzanleitung. Auch bestehende Konfigurationen verwenden ohne
  explizite Freigabe den neuen Standard; alte Speicheraufrufe erhalten eine bereits
  gesetzte Option. Ungewöhnliche Bind-Mounts und ausdrücklich ausgewählte Teilquellen
  bleiben in der normalen, strengen Verarbeitung.
- Mount-Änderungen anhand des vor der Kopie eingefrorenen Quellenumfangs bewerten:
  vollständig ausgeschlossene Freigaben dürfen verschwinden; Änderungen an
  ausgewählten Quellen, erforderlichen Eltern und neu überdeckten Quellpfaden
  bleiben blockierend. Begrenzte Diagnoseberichte nennen betroffene Pfade.
  Verbindliche Quellengrenzen und Ausschlüsse liegen lokal im geschützten Journal,
  nicht in veränderbaren Dateien auf dem NAS.
- Kopierwerkzeug, Kopierstatus und anschliessende Quellenprüfung getrennt
  dokumentieren. Ein TAR-Fehler wird nicht mehr als rsync-Fehler bezeichnet;
  rsync-Code 24 ist keine allgemeine Freigabe für andere Kopierwerkzeuge.
- TAR berücksichtigt auch die Metadaten rotierender Diagnoseverzeichnisse:
  Nur eindeutig zugeordnete Verzeichnisänderungen mit unveränderter Identität,
  Eigentümern, Rechten, ACLs und xattrs sowie passenden Archivmetadaten dürfen
  als unkritisch gelten. Originalstatus und Bewertungsbeleg bleiben erhalten;
  wichtige Dateien, gemischte Fehler und unbekannte Meldungen bleiben Fehler.
- Automatische Aufbewahrung erhält zusätzlich den letzten vollständig geprüften
  Stand je Host-/Formatlinie, wenn ein neuerer Stand Hinweise enthält.
- Aus Primärquellen abgeleitete Randfälle: Dateilisteneinträge mit führendem
  `#` oder `;` verlustfrei an rsync übergeben und NUL-Dateilisten nicht mit
  zeilengetrennten Ausschlusslisten vermischen. Den rekursionsähnlichen
  rsync-Sonderfall für `.` vermeiden, damit nach der Auswahl entstandene
  Wurzeleinträge nicht nachträglich hinzukommen. Eindeutig nachgewiesene
  Automount-/Datenträger-Schichten am selben Pfad unterstützen; mehrdeutige
  Überdeckungen bleiben gesperrt.
- Regressionen und reale Linux-Simulationen für Logrotation, wichtige fehlende
  Dateien, Metadaten-Restore, inkrementelle Wiederverwendung, private Mount-
  Namensräume und Installations-/Wiederanlaufpfade. Prüfgrenzen und Ergebnisse
  stehen in `docs/DEVELOP-1.2.4-VALIDATION.md`. Die GitHub-Prüfung der Programmbasis
  `62c13f4` ist erfolgreich; Tag-, Download- und Kanalprüfung werden bei der
  Veröffentlichung separat nachgewiesen.

## [1.2.3-beta] - 2026-10-19

- Konkrete systemd-Namen durchgehend unterstützen: `@`-Instanzen auch mit weiteren
  `@` im Instanzteil, `:`, `-`, `_`, Punkte, wörtliche Backslashes/`\xHH`, führende
  zulässige Satzzeichen und bis 255 Zeichen einschliesslich `.service`.
  Auswahl, Journal und Wiederanlauf behalten den Namen unverändert; kein Unescaping.
  `systemctl --` schützt vor einer Optionsauswertung führender Bindestriche.
  Leere Templates, Steuerzeichen, Globs, `/` und Shell-Sonderzeichen bleiben
  abgewiesen; gültige Zeichen lösen kein `Invalid restart operation` mehr aus.
- Gespeicherte ungültige Stop-Auswahlen vor dem ersten Dienst-/Container-Stopp
  mit verständlicher Fehlermeldung abweisen. Gesamtablauf einschliesslich
  gemischter Stop-Auswahl, Backup und Wiederanlauf in den Prüfplan aufnehmen;
  ungültige Namen bleiben abgewiesen, Sicherheitsprüfungen werden nicht umgangen.
- Dienstempfehlungen korrigiert: allgemeine Begriffe wie `db` nur als ganze
  Begriffe erkennen; `dbus` ist kein Datenbankdienst. Empfehlungen verwenden den
  tatsächlichen systemd-Dienstnamen; Aliase werden zusammengefasst und vorhandene
  Auswahlen erhalten. Avahi, ModemManager und `dbus-broker` zusätzlich schützen.
- Vor einem Dienst-Stopp tatsächlichen Namen und Aliase erneut prüfen. Alte
  gespeicherte Auswahlen geschützter Dienste ohne Änderung der Konfiguration
  überspringen und protokollieren; keine Stop-Journale dafür erzeugen. Ihre
  Dateien bleiben gemäss Quellenauswahl gesichert. Bereits offene Wiederanläufe
  bleiben unverändert. Echte Stop-Fehler weiterhin blockieren und ihren
  Rückgabecode deutlicher protokollieren. Keine zusätzlichen Einstellungen oder
  Sicherungsmodi.
- Docker-Wiederanlauf unterscheidet laufende, gestoppte, nachweislich fehlende und
  nicht zuverlässig abfragbare Container. Fehlende IDs werden nur nach einer
  ausdrücklichen Docker-Fehlmeldung und erfolgreicher vollständiger Inventur
  in einem inaktiven Vorgang automatisch abgeschlossen. Kein Start eines
  gleichnamigen Ersatzcontainers und keine falsche Erfolgsmeldung.
- Neue Stop-Journale speichern vollständige Container-IDs und Namen; alte kurze
  IDs bleiben unterstützt. Stoppen erfolgt nach der Auflösung über die konkrete
  ID, nicht über einen möglicherweise inzwischen neu belegten Namen.
- Entfernen oder Neuerstellen von Containern zwischen vollständig abgeschlossenen
  Backups berücksichtigen: neue Backups lösen die aktuelle ID auf. Gelöschte
  gespeicherte Stop-Auswahlen nur nach ausdrücklicher Fehlmeldung und unabhängig
  bestätigter vollständiger Docker-Namensliste überspringen; Abfragefehler bleiben
  Fehler. Alte Wiederanlauf-Journale starten weiterhin keinen Ersatz nach Namen.
- Reine Alt-ID-Journale aus der offenen Warteschlange in die root-geschützte
  `recovery-history/` verschieben. Der Vorgang bleibt als fehlgeschlagen
  sichtbar, der Nachweis erhalten; solche Einträge blockieren nach der Prüfung
  keine weiteren Backups oder Deinstallationen. Tatsächlich offene Wiederanläufe
  und aktive Vorgänge behalten ihren Schutz. Historie bis zur bewussten
  Deinstallation aufbewahren, nicht mit einer erfolgreichen Wiederherstellung
  verwechseln.
- Cron-Mails bei unverändertem Wiederanlauf-Fehler begrenzen: erster und geänderter
  Fehler sofort, gleiche Erinnerung frühestens nach 24 Stunden. Versuche bleiben
  im Fünfminutentakt und im Vorgangslog erhalten; manuelle Aufrufe zeigen das
  Ergebnis immer. Ein während eines aktiven Backups/Restores verschwundener
  Container lässt dessen Wiederanlauf weiterhin zunächst fehlschlagen.
- Regressionstests und Abnahmeplan für gelöschte/ersetzte Container, alte IDs,
  Docker-/Berechtigungsfehler, Mischfälle, Meldungsintervalle und erhaltene
  Schutzgrenzen ergänzen. Keine neue Einstellung oder Sicherungsart.
- Vorabversion `v1.2.3-beta` mit numerischer Paketversion `1.2.3`; geprüft auf
  Entwicklungsbasis `d4e8e38` in
  [CI-Lauf 39298263840](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/39298263840).
  Das Update erfolgt ohne vorherige Deinstallation; auch Neuinstallationen sind
  möglich. Bestehende Einstellungen und offene Wiederanlauf-Nachweise bleiben
  erhalten. Aktive Vorgänge vorher beenden lassen und danach ein Testbackup prüfen.
- Tag `v1.2.3-beta` auf `3818549` mit erfolgreicher
  [Tag-CI 39303332839](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/39303332839)
  veröffentlicht. Öffentliches ZIP ohne Anmeldung geprüft, identisch mit dem
  Workflow-Artefakt. Die Kanaldatei verweist auf 1.2.3; der Aktivierungscommit und
  sein live abgefragter Feed werden separat geprüft. `main`, stabiler Kanal 1.2.0
  und ältere Pakete bleiben unverändert.
  Diese Korrekturen fehlen im älteren 1.2.2-beta-Paket. Nachweise und Grenzen:
  [Release Notes 1.2.3-beta](docs/RELEASE-1.2.3.md). Automatisierte Tests ersetzen
  keinen Test auf dem betroffenen Anwendergerät oder einen Hardware-Restore.

## [1.2.2-beta] - 2026-10-15

- Hinweise der gespeicherten Backup-Abschlussprüfung direkt beim betroffenen
  Backup lesbar gemacht; ursprüngliche Abschlussprüfung und optionaler
  Inhaltsprüfbericht bleiben ausdrücklich getrennt. Fehlende oder fehlerhafte
  Berichte werden nicht als erfolgreiche Prüfung dargestellt.
- Inhaltsprüfbericht mit unterscheidbaren Zuständen für fehlende, nicht lesbare
  und nicht mehr zum Backup passende Berichtsdaten; keine scheinbar gültigen
  Downloads oder Erfolgsanzeige für nicht verfügbare Nachweise.
- Prüfergebnisse, Live-Status, Aktionsmeldungen und Restore-Vorschauen vollständig
  schliessbar und erneut aufrufbar gemacht. Anzeige schliessen stoppt keinen
  Vorgang und verwirft keine ungespeicherten Eingaben.
- Nach erfolgreichem manuellem Start eines Hintergrundvorgangs die vorherige
  Prüfansicht schliessen und den Live-Status einmalig sichtbar machen.
  Automatische Aktualisierungen respektieren geschlossene Ansichten und
  verändern die Scrollposition nicht; Startfehler lassen Prüfergebnisse erhalten.
  Das gilt auch für den Start eines externen Backup-Imports.
- Laufende Inhaltsprüfungen behalten ihre Vorgangs-ID auch beim Öffnen anderer
  Backup-Ansichten und beim erneuten Laden der Seite.
- Zielauswahl zusätzlich mit Enter und Leertaste bedienbar; weiterhin nur
  Entwurfsänderung, kein automatisches Speichern oder Starten.
- Zusätzliche aufwendige Vorprüfungen während einer belegten Vorgangssperre
  frühzeitig abweisen. Gespeicherte Hinweise, Status und die Dateiansicht älterer
  Backups bleiben verfügbar; Ansicht schliessen löst keinen Abbruch aus.
  Eine längere Pause der Logausgabe ist allein kein Nachweis eines Stillstands.
- Langsame Dienst-/Container-Ermittlung korrigiert: systemd-Eigenschaften werden
  gebündelt statt mit wiederholten Einzelaufrufen abgefragt. Ein gemeinsames
  Zeitlimit von 45 Sekunden plus höchstens 2 Sekunden zum Beenden begrenzt
  die Ermittlung; unvollständige oder
  fehlgeschlagene Abfragen werden nicht als erfolgreiche leere Liste übernommen.
  Legitimerweise nicht ausgegebene leere `ExecStart`-Listen werden berücksichtigt;
  Dienstidentität und Zustandsangaben bleiben Pflichtfelder.
- Die Diensteliste erhält ein eigenes Browser-Zeitlimit von 60 Sekunden,
  verständliche Fehlerhinweise und eine Schaltfläche zum erneuten Laden.
  Gespeicherte sowie noch nicht gespeicherte Auswahlen bleiben bei Fehlern
  erhalten; Änderungen während des Ladens werden berücksichtigt. Andere
  Abfragen erhalten keine längeren Zeitlimits.
- Nicht mehr gefundene ausgewählte Ziele bleiben sichtbar und angehakt,
  können aber bewusst abgewählt werden. Gelöschte Container oder inzwischen
  inaktive Dienste blockieren dadurch nicht das Bearbeiten der Auswahl.
- Dienstgruppen, Auswahlschaltflächen und lange Zielnamen passen sich schmalen
  Bildschirmen an, ohne rechts abgeschnitten zu werden.
- Empfehlungen unterscheiden aktive von inaktiven Diensten. Geschützte
  Systemdienste bleiben ausgeschlossen; Stoppen, Wiederanlauf und die
  Sicherheitsprüfung vor dem Backup werden nicht abgeschwächt.
- Verhaltens-, CGI- und echte Browser-Regressionstests für langsame Antworten,
  gemeinsame Zeitlimits, fehlerhafte Antworten, Wiederholung und Auswahl-Schutz
  ergänzt. Tests stoppen keine Dienste auf dem Entwicklungsrechner.
- Vorabversion `v1.2.2-beta` mit numerischer Plugin- und Paketversion `1.2.2`.
  Der stabile Kanal und `main` bleiben auf 1.2.0; ältere Pakete bleiben unverändert.
  Der Vorabkanal wird erst nach erfolgreicher Tag-Pipeline und Prüfung des
  öffentlichen Beta-ZIPs aktiviert. Keine weiteren Änderungen der Programmlogik
  gegenüber der geprüften Entwicklungsbasis `3242c6a`.
  Nachweise und Grenzen: [Release Notes 1.2.2-beta](docs/RELEASE-1.2.2.md).
  Die Tests ersetzen keine Prüfung auf dem betroffenen Anwendergerät und keinen
  vollständigen Hardware-Restore.

## [1.2.1-beta] - 2026-10-07

- Inode-Vorprüfung korrigiert: Gesamtzahl und freie Inodes werden gemeinsam
  ausgewertet. NAS-/Dateisystemmeldungen mit `0/0/0`, unbekannten oder nicht
  auswertbaren Angaben gelten nicht mehr fälschlich als erschöpfter Dateispeicher.
  Eine bekannte positive Gesamtzahl mit null freien Inodes blockiert weiterhin.
- Unbekannte Inode-Kapazität wird ausdrücklich als nicht ermittelbar angezeigt;
  Schreibzugriff, Zielidentität, Quellenauswahl, Speicherplatz und Metadaten bleiben
  eigenständige Pflichtprüfungen. Keine NAS-Sonderausnahme und kein neuer Modus.
- Regressionstests um die Inode-Zustände und die gemeinsame Vorprüfung auf einem
  echten, eingeschränkten CIFS-Testziel ergänzt. Bestehende Tests für portable
  Vollbackups, inkrementelle Repository-Stände und Metadaten-Restore bleiben erhalten.
- Vorabversion `v1.2.1-beta` mit numerischer Plugin- und Paketversion `1.2.1`.
  Der stabile Kanal und `main` bleiben auf 1.2.0. Der Vorabkanal wird erst nach
  erfolgreicher Tag-Pipeline und Prüfung des öffentlichen Beta-ZIPs aktiviert.
  Bestehende develop-Testpakete mit interner Version 1.2.1 erzeugen dadurch kein
  höheres Update-Angebot; bei Bedarf das Beta-ZIP ohne Deinstallation installieren.
- Release-Dokumentation, öffentliche Downloadlinks und Kanaltests aktualisiert;
  keine weiteren Änderungen der Programmlogik gegenüber der geprüften
  Entwicklungsbasis `faac705`. Nachweise und Grenzen:
  [Release Notes 1.2.1-beta](docs/RELEASE-1.2.1.md).

## [1.2.0] - 2026-10-04

- Übernahme der geprüften Beta-Basis `af2d55d` als reguläres Release ohne
  Programmänderungen. Die in 1.2.0-beta eingeführten portablen Repository-Stände,
  verständlichen Sicherungsverfahren und Bedienungshilfen bleiben unverändert.
- GitHub-Tag `v1.2.0` und stabiles `LoxBerryHostBackup_1.2.0.zip`. Programm- und
  Paketversion bleiben numerisch `1.2.0`; für bereits installierte 1.2.0-beta
  entsteht kein Versionssprung und kein neues automatisches Update-Angebot.
  Bei Bedarf das stabile ZIP ohne vorherige Deinstallation darüber installieren.
- Stabile Veröffentlichung über `main`; `develop` wird auf dieselbe Basis
  nachgeführt. Beide Update-Kanäle sollen auf das stabile Paket verweisen und
  werden erst nach erfolgreicher Prüfung des öffentlichen ZIP-Downloads umgestellt.
  Frühere Tags, ZIPs und historische Release-Einträge bleiben erhalten.
- Dokumentation und Installationshinweise auf das reguläre Release aktualisiert.
  Keine neue pauschale NAS-Kompatibilitäts- oder Hardware-Restore-Zusage durch
  den Wechsel von Beta zu Stable. Freigabestatus, Prüfbelege und bekannte Grenzen
  stehen in den [Release Notes für 1.2.0](docs/RELEASE-1.2.0.md).

## [1.2.0-beta] - 2026-09-25

- Verständliche Namen für weiterhin vier Sicherungsverfahren: Linux-Dateisicherung,
  Portable Sicherung sowie zwei ausdrücklich erweiterte Metadatenverfahren.
  Bestehende Konfigurationen werden nicht automatisch umgestellt.
- Portable Sicherung um platzsparende, verschlüsselte Repository-Stände ergänzt.
  Folgesicherungen verwenden unveränderte Datenblöcke erneut; das bestehende
  eigenständige TAR-Vollbackup bleibt unverändert verfügbar.
- Zielgebundene Einrichtung mit separatem Wiederherstellungsschlüssel,
  verpflichtender externer Schlüsselbestätigung und echter Metadaten-Vorprüfung.
- Einrichtung für portable Sicherungsstände direkt beim Sicherungsverfahren
  eingeordnet, nur bei Portable Sicherung sichtbar und zunächst zugeklappt.
  Zusatzexport zur Sicherungsart verschoben; Kurzanleitung um klare
  Einrichtungsschritte und die getrennte Schlüsselbestätigung ergänzt.
- Erweiterte Aufbewahrung und Integritätsprüfung unter Optionen und Freigaben
  direkt nach den zu stoppenden Diensten eingeordnet; Schrift und Abstände
  den übrigen Aufklappbereichen angeglichen. Speicher- und Vorschauaktionen
  bleiben getrennt, vorhandene Einstellungen unverändert.
- Infobutton am Titel der erweiterten Aufbewahrung ergänzt: erklärt Fristen,
  optionale Integritätsprüfung und ihre Grenzen sowie Speichern und Löschvorschau,
  ohne beim Lesen den Bereich aufzuklappen oder eine Aktion auszulösen.
- Authentifizierte Veröffentlichung erst nach erfolgreicher Kopier-/Quellprüfung;
  gemeinsame Repository-Daten werden nicht als einzelne Backup-Ordner gelöscht.
- Offline-Wiederherstellung mit zusätzlichem Linux-Zwischenspeicher und expliziten
  Volume-Zuordnungen. Keine automatische Hardware- oder Architekturmigration.
- Linux-/SMB-Tests für eingeschränkte Zielrechte, inkrementelle Wiederverwendung,
  Schlüsselverlust-Szenario, Metadaten und sichere Aufbewahrung ergänzt.
- Programm- und Paketversion `1.2.0`, GitHub-Tag `v1.2.0-beta`. Der Vorabkanal
  wurde nach Prüfung des öffentlichen ZIPs auf 1.2.0 umgestellt; Stable 1.0.0 bleibt
  unverändert. Freigabestatus und Grenzen stehen in den
  [Release Notes](docs/RELEASE-1.2.0-beta.md). Automatisierte Tests sind keine
  pauschale NAS- oder bootfähige Hardware-Restore-Abnahme.

## [1.1.0-beta] - 2026-09-20

### Installation und Fehleranzeige

- Neuinstallation nach einer unvollständigen früheren Deinstallation abgesichert:
  gespeicherte Konfiguration vor dem Austausch sichern und geschützte alte
  Programmkopien gezielt vorbereiten, auch ohne die Upgrade-Bereinigung der Plattform.
  Der echte unprivilegierte Kopierweg wird unter Linux geprüft. Eine dauerhafte
  geschützte Konfigurationssicherung übersteht abgebrochene Installationen,
  neue Installations-IDs und Neustarts bis zum erfolgreichen Abschluss.
- Schutz vor der Aktivierung eines zurückgebliebenen Weiterleitungs-Launchers
  bleibt erhalten. Backup-Ziele werden nicht bereinigt oder in ihren Rechten geändert.
- Eine nicht erreichbare Dateisystem-Prüfung erscheint als normale Hinweisbox
  mit erneutem Prüfversuch statt als übergrosser unformatierter Text. Gespeicherte
  Einstellungen und offene Eingaben bleiben erhalten.

### Datenquellen, NAS-Diagnose und Bedienung

- Neue Konfigurationen sichern lokale Laufwerke und nur ausdrücklich gewählte
  Netzfreigaben; autofs-Sammelbereiche werden nicht ungewollt rekursiv kopiert.
  Bestehende Konfigurationen behalten ihren Umfang mit sichtbarem Umstellungshinweis.
- Kompakte Laufwerksauswahl mit gespeicherten Ausnahmen, Vorschau und dem
  bestehenden Speicherhinweis; lokale USB-Nutzdaten bleiben auswählbar.
- Layoutkorrektur der Datenquellen: Texte und Aufklapptitel gegen globale
  LoxBerry-Schriftregeln isoliert, Hinweise gekürzt und technische System-/Docker-
  Einbindungen in aufklappbare Details gruppiert. Die Sicherungsauswahl bleibt
  unverändert; bewusst gesetzte Ausnahmen bleiben in der Hauptliste sichtbar.
- Grundregel „Bisheriges Verhalten“ verständlich in „Alle eingebundenen Laufwerke
  und Netzfreigaben“ umbenannt, lokale Regel als Empfehlung/Standard bei
  Neuinstallation beschrieben und Infobutton neben Datenquellen ergänzt.
  Ausführliche Hilfe erklärt Quellen, Ziele, Profile, Ausschlüsse, Automount
  und Speichern; lange Infofenster bleiben scrollbar innerhalb des Sichtbereichs.
  Gespeicherte Werte und Auswahlregeln bleiben unverändert.
- Kontextbezogene Infobuttons für Struktur-/Inhaltsprüfung, Prüfbericht,
  Wiederherstellungsblatt, Löschschutz und persönliche Restore-Testeinträge
  ergänzt. Weitere Hilfen erklären Übersicht-Prüfaktionen, Diagnose-Download,
  Dienst-Wiederanlauf, Backup-Stopp, erweiterte Aufbewahrung, Prüfsummenintervalle,
  Löschvorschau sowie getrennten Restore, Restore-Ziel und Volume-Zuordnungen.
  Hilfen nennen Voraussetzungen, Dauer und Grenzen und lösen selbst keine
  Aktion aus. Keine Änderung an Sicherungsumfang oder Backend-Abläufen.
- Kurzanleitung zu einer vollständigen Einrichtungs- und Prüfreihenfolge ergänzt:
  Root-Unterordner und technische Einbindungen, Neuinstallations-/Updateverhalten,
  automatischer Zielordner-Ausschluss gegenüber weiteren Backup-Datenträgern,
  zunächst leere Stop-Dienstauswahl und konsistente Docker-/Datenbankdaten,
  Speichern vor der Vorschau, Basiskopie/Speicherbedarf und manueller Test vor
  dem Zeitplan. Restore-Grenzen, Volume-Zuordnung und separater Testdatenträger
  ausdrücklich erklärt. Nur Anleitungstexte, keine neuen Standardwerte.
- Kein Backup-Start ohne gespeichertes Ziel, kein stilles Übergehen einer
  ausgewählten, nicht eingebundenen Freigabe. Explizite Dateilisten und
  Mount-Prüfung begrenzen Vollbackups, Snapshots und Portable Archives.
- Metadatenprüfung protokolliert jeden Schritt, Soll-/Ist-Werte und begrenzte
  Werkzeugfehler; letzter Bericht unter `/var/lib/loxberryhostbackup/metadata-probe.json`.
  Konkrete Hinweise zu festen CIFS-Rechten und Portable Archive/Vollbackup.
- Fehlende Unix-Metadaten werden weiterhin nicht als Erfolg behandelt;
  Network Compatible überspringt ausschliesslich xattrs und File Capabilities.
- Zusätzliche Regressionstests und isolierter echter Linux-Samba/CIFS-Test für
  feste Eigentümer/Rechte, Archiv-Roundtrip und ausgewählte Datenquellen.
- Plugin- und ZIP-Version `1.1.0`, GitHub-Tag `v1.1.0-beta`. Der Vorabkanal wurde
  nach Prüfung des öffentlichen ZIP-Downloads auf 1.1.0 umgestellt. Das reguläre
  Release 1.0.0 und sein Download bleiben unverändert.

## [1.0.0] - 2026-09-19

### Übernahme auf main und erste Hauptversion

- Vollständigen develop-Stand `4da7cf6` per Fast-forward auf `main` übernommen,
  einschliesslich sämtlicher Korrekturen bis zum aktualisierten 0.7.1-Vorabpaket.
- Plugin-Version auf `1.0.0` ohne Beta-Zusatz gesetzt; der Paketbau erzeugt
  `LoxBerryHostBackup_1.0.0.zip` und die dazu passende Laufzeit-Version.
- Gegenüber dem übernommenen Stand keine Änderung der Backup-/Restorelogik.
  README, aktuelle Release Notes, Sicherheitsmodell, Testplan, Umsetzungsbericht
  und Beschreibungsentwürfe auf den Hauptstand nachgeführt. Historische
  Versionsverläufe und Prüfnachweise behalten ihre damaligen Bezeichnungen.
- Reguläres GitHub-Release `v1.0.0` ohne Pre-Release-Kennzeichnung mit geprüftem ZIP.
  `main/release.cfg` und `develop/prerelease.cfg` zeigen auf dasselbe Paket.
  Die Kanaldateien werden erst nach erfolgreicher Prüfung des öffentlichen
  Downloads aktiviert. Auch bisherige Vorabkanal-Nutzer können auf 1.0.0 wechseln.
- `develop` auf die veröffentlichte Release-Basis nachgeführt. Bisherige
  Release-Tags, Downloads und `pre-develop` bleiben unverändert.
- Bei bereits installiertem 1.0.0-Testpaket kein höherer Versionshinweis:
  für finale Kanalmetadaten und Dokumentation das Release-ZIP manuell installieren.
- Wiki-/Pluginseiten- und Forumtexte bereitgestellt; externe Seiten werden
  dadurch nicht automatisch bearbeitet.

### Enthalten gegenüber dem bisherigen main-Stand 0.5.8

- Vier Metadaten-Profile einschliesslich Network Compatible für geeignete
  CIFS-/NFS-/NAS-Ziele; keine blockierende Warnung allein durch dieses Profil.
- Sicherere Ziele, Importe, Exporte, Downloads, Restore-Vorschauen, geschützte
  Root-Helfer und Neustart-Journale. Einstellungen bleiben bei Updates erhalten;
  Root-Laufzeitdaten liegen ausserhalb der von LoxBerry neu angelegten Logordner.
- Reparierte Installation mit Cron-Symlink-Unterstützung und begrenzter
  Zeitplaneinrichtung; keine rekursive Launcher-/Backend-Startschleife.
- Kompakte Übersicht, Speicherhinweis für ungespeicherte Änderungen, lesbare Logs,
  Aufgabenhistorie, Wartungs- und Integritätsprüfungen sowie Diagnosepaket.
- Automatischer Dienst-Wiederanlauf setzt bei belegter Sperre still aus;
  echte Fehler bleiben sichtbar. Eigene Live-Phase für die Aufbewahrung.
- Ausführliche Einzeländerungen stehen in den historischen Abschnitten darunter.

### Updatehinweise und Prüfgrenzen

- Von 0.5.8 oder älter erstellt der erste inkrementelle Lauf wegen fehlender
  Profilinformationen eine neue vollständige Basiskopie. Genügend Platz und Zeit
  einplanen. Von 0.6.x/0.7.x erzwingt die Versionsänderung allein keine Basiskopie.
- Geänderte Einstellungen vor Backup oder Vorschau ausdrücklich speichern.
- Der vorbereitete 1.0.0-Stand bestand 205 Linux-Tests ohne Skips und 15
  Browser-Prüfblöcke; vor dem Upload wird auch der Release-Tag vollständig geprüft.
- Vollständiger Offline-Restore mit Systemstart und NAS-/Hardwarematrix bleiben
  offen. Ebenso Speicherberechnung ohne Zwischenfortschritt und generische
  HTTP-500-Anzeige bei einer gesperrten Laufzeitprüfung. AP-14 bleibt ausgenommen.

## [0.7.1-beta] - 2026-09-13

### Aktualisiertes Pre-Release-Paket ohne Versionssprung

- Das bestehende ZIP `LoxBerryHostBackup_0.7.1.zip` und der Pre-Release-Tag
  `v0.7.1-beta` werden auf den korrigierten develop-Stand aktualisiert. Interne
  Version `0.7.1`, Download-Adresse und Stable 0.5.8 bleiben gleich. Bereits
  installierte 0.7.1-Versionen erhalten deshalb keinen höheren Versionshinweis;
  für die Korrektur das aktualisierte ZIP erneut installieren, ohne Deinstallation.

- Der automatische Dienst-Wiederanlauf beim Boot und alle fünf Minuten verwendet
  `recover-services --scheduled`. Ist die globale Vorgangssperre belegt, setzt
  dieser Aufruf ohne Ausgabe und mit Erfolgscode aus; die nächste Cron-Ausführung
  versucht es erneut. Dadurch entstehen keine Cron-Mails allein wegen eines noch
  laufenden Backups, Restores oder anderen gesperrten Vorgangs. Journale und aktive
  Aufgaben bleiben unangetastet. Manuelle Aufrufe melden eine belegte Sperre weiter;
  technische Sperrfehler und fehlgeschlagene Dienststarts werden nicht unterdrückt.
- Während der abschliessenden Aufbewahrungsprüfung wechselt die laufende Aufgabe
  jetzt auf `retention`, statt bei `validating` stehenzubleiben. Der Live-Status zeigt
  „Aufbewahrung prüfen und alte Backups bereinigen“. Erst nach diesem Schritt wird
  die Aufgabe abgeschlossen; Aufbewahrungsregeln und Löschschutz bleiben unverändert.
- Regressionstests für stille Cron-Sperrkonflikte, unveränderte Journale und spätere
  Wiederanläufe, sichtbare echte Fehler sowie die Phasenfolge ergänzt; zusätzlich
  Linux-Test mit echter `flock`-Sperre und Browserprüfung der Phasenanzeige.
- [Linux-Prüfung des Korrekturstands 416e8ff](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/34764161868):
  203 Tests ohne Skips, darunter echte Sperr-, Metadaten- und Root-/Webbenutzertests,
  sowie 15 Browser-Prüfblöcke erfolgreich. Der Dokumentations-/Release-Stand wird
  vor Ersetzen des Downloads erneut geprüft; Nachweis und Prüfsumme beim Release.
- Backup-Mail-Einstellungen, Daten, Aufbewahrungsregeln und Löschschutz bleiben
  unverändert. Die Korrektur gilt erst nach Installation des aktualisierten Pakets.

### Versionierung und Update

- Interne Plugin-Version `0.7.1`, Pre-Release `v0.7.1-beta` und neues ZIP
  `LoxBerryHostBackup_0.7.1.zip`. LoxBerry erkennt damit ein Update gegenüber
  0.7.0 einschliesslich der manuellen Testpakete. Stable bleibt 0.5.8;
  ältere Release-Tags und Downloads werden nicht ersetzt. Ausnahme ist die oben
  dokumentierte Aktualisierung dieses 0.7.1-beta-Pakets unter derselben Adresse.
- Veröffentlicht den Programmstand `39254c6` mit angepassten Versionsdaten,
  README, Release Notes, Prüfbericht, Sicherheits- und Testdokumentation.
- Keine neue Basiskopie allein wegen des Updates von 0.7.0 auf 0.7.1;
  die vorhandenen Referenz-/Profilprüfungen bleiben unverändert. Beim Umstieg
  von 0.5.8 oder älter wird weiterhin zuerst eine vollständige Basiskopie benötigt.

### Installation und Bedienung

- Übersicht kompakter gestaltet: vier wichtige Statuswerte bleiben sichtbar;
  vollständige IDs, Zielpfad und Prüf-/Diagnoseaktionen liegen im standardmässig
  geschlossenen Bereich „Details und Prüfaktionen“. Auf-/Zuklappen ist auch per
  Tastatur möglich und bleibt bei automatischer Aktualisierung erhalten.
  Fehlerhinweis, offene Dienst-Wiederanläufe und geladene Prüfergebnisse bleiben
  ausserhalb des aufklappbaren Bereichs sichtbar. Responsive Browserprüfungen
  decken vier/zwei/eine Spalte und lange Zielpfade ab.
- Update-/Wiederinstallationsfehler korrigiert: PREROOT gibt nach Sicherung der
  Konfiguration ausschliesslich die alten Plugin-Bin-Verzeichnisse für
  LoxBerrys unprivilegierten Dateiaustausch frei. Geschützte Helferstände,
  Root-Status und Backups bleiben unberührt.
- POSTROOT prüft vor Aktivierung, dass `hostbackup.sh` das eigentliche
  Backup-Programm ist. Ein bei fehlgeschlagenem Dateiaustausch zurückgebliebenes
  Startskript darf den bisherigen funktionierenden Programmstand nicht ersetzen.
  Der Root-Einstieg weist solche falschen Programmstände ebenfalls sofort ab.
- Die Zeitplan-Einrichtung wartet höchstens 30 Sekunden (plus maximal 5 Sekunden
  zum Beenden), damit ein Fehler nicht unbegrenzt die Plugin-Installation sperrt.
- Linux-Regression ergänzt: tatsächliches Löschen/Kopieren als unprivilegierter
  Plattformbenutzer, Nachstellung des alten Kopierfehlers, Reparatur und erneute
  Installation derselben Version, unveränderte Einstellungen und alte Helferstände,
  Abweisung eines Startskripts als Backend und Schutz vor Symlink-Zielen.
- Die zuvor separat unter interner Version `0.7.0` bereitgestellten
  Testkorrekturen werden mit 0.7.1-beta als neues Pre-Release angeboten.
- Übersicht und Live-Status verwenden weisse Inhaltsflächen passend zu den
  Einstellungen. Beschriftungen und Werte in der Übersicht sind getrennt und
  bleiben auch ohne CSS durch Doppelpunkt und Leerzeichen lesbar.
- CSS und JavaScript erhalten inhaltsabhängige Ladeadressen. Damit werden
  aktualisierte Oberflächendateien auch bei unveränderter Plugin-Version neu
  geladen; alte Browser-Caches müssen nicht manuell geleert werden.
- Browserprüfung ergänzt um die tatsächlich vom CGI erzeugten Asset-Adressen,
  alte zwischengespeicherte Styles, weisse Flächen sowie Desktop-/Mobilabstände.

### Prüfung und offene Punkte

- Der zugrunde liegende Teststand `39254c6` bestand 191 Linux-Tests ohne Skips
  und 14 Browser-Prüfblöcke. Der Release-Tag durchläuft die Linux-Prüfungen vor
  Veröffentlichung erneut; Ergebnisse und Paketprüfsumme stehen beim Release.
- Speicherberechnung ohne Zwischenfortschritt und die unverständliche
  HTTP-500-Anzeige bei gesperrter Laufzeitdateien-Prüfung bleiben offen.
  Die Fehlerkette wurde isoliert nachgestellt, nicht live auf dem Nutzergerät.
- AP-14 bleibt ausgenommen. Vollständige Offline-Restore-/NAS-Hardwareabnahme
  bleibt separat erforderlich; ein erfolgreicher CI-Lauf ersetzt sie nicht.

## [0.7.0-beta] - 2026-09-13

### Versionierung und Update

- Neuer Pre-Release-Kanalstand mit interner Plugin-Version `0.7.0`, Tag
  `v0.7.0-beta` und Paket `LoxBerryHostBackup_0.7.0.zip`. LoxBerry kann ihn
  über `prerelease.cfg` als neues Update erkennen; Stable bleibt auf 0.5.8.
- Paketveröffentlichung nach erfolgreicher Linux-CI. Das ZIP von 0.7.0-beta
  wird für die unten dokumentierte Installationskorrektur unter demselben Namen
  ersetzt; ältere Releases bleiben unverändert. Ausführliche Updatehinweise in
  `docs/RELEASE-0.7.0-beta.md`.
- Einstellungen vor dem Update exportieren und danach kontrollieren.
  Änderungen stets vor manuellen und automatischen Backups speichern.
- Beim Umstieg von 0.5.8 und älter bleibt eine neue vollständige Basiskopie
  erforderlich; erst danach ist wieder inkrementelle Hardlink-Nutzung möglich.
  Eine vorhandene passende 0.6.x-Referenz wird nicht allein wegen der neuen
  Versionsnummer ausgeschlossen.

### Installationskorrektur ohne Versionswechsel - 2026-09-13

- POSTROOT-Abbruch `Unsafe trusted directory: /etc/cron.d` auf LoxBerry behoben.
  Der vorgesehene Root-eigene Symlink auf `system/cron/cron.d` wird akzeptiert;
  Ziel, Eigentümer und Schreibrechte bleiben geprüft. Unbekannte, defekte oder
  ungeschützte Verknüpfungen werden weiterhin abgelehnt.
- Nach dem zweiten Installationsprotokoll und der tatsächlichen Rechteausgabe
  ergänzt: Das vorgesehene Cron-Ziel mit `root:root 775` beziehungsweise `2775`
  wird unterstützt. Gruppenschreibrecht ist nur für GID 0 zulässig; fremde
  Eigentümer, andere schreibberechtigte Gruppen und Weltschreibrecht bleiben
  verboten. Die erste Symlink-Korrektur allein hatte diesen Fall nicht abgedeckt.
- Die Linux-Installationsmatrix bildet nun die Rechte `755`, `775`, `2755` und
  `2775` ab, reproduziert beide bisherigen Ablehnungen und prüft danach die
  vollständige Installation mit echtem Backend sowie die Neuinstallation
  derselben Version. Ausführbare Helfer bleiben auch bei Gruppenschreibrecht
  für `root` gesperrt; Cron-Dateien bleiben Root-eigen und `644`.
- Keine Änderung gemeinsamer LoxBerry-/Systemverzeichnisrechte und keine
  Lockerung des Schutzes ausführbarer Root-Helfer. Der Recovery-Cron-Eintrag
  wird über eine zufällige temporäre Datei atomar installiert.
- Linux-Installationstest mit echtem Backend ergänzt: normales Cron-Verzeichnis,
  LoxBerry-Symlink mit LoxBerry-eigenen Elternverzeichnissen, Zeitplaninstallation,
  erneute Installation derselben Version und Erhalt gespeicherter Einstellungen.
  Linux-Abnahme: alle 188 Tests ohne Skips und zehn Browser-Prüfblöcke bestanden.
- Plugin-Version `0.7.0`, Pre-Release `v0.7.0-beta` und ZIP-URL bleiben gleich.
  Nach einem Fehlversuch das frisch heruntergeladene ZIP erneut installieren;
  bei bereits eingetragener Version 0.7.0 gibt es keine höhere Updateversion.

### Daten- und Wiederherstellungssicherheit

- Restore übernimmt die beim Backup gespeicherten Ausschlüsse; rsync-Löschungen
  können ausgeschlossene Nutzdaten nicht mehr unabsichtlich entfernen.
- Echte Restore-Vorschau, ausdrückliches Offline-Ziel und Volume-Zuordnungen;
  Portable-Archive-Restore berücksichtigt Ausschlüsse und meldet Auslassungen.
- Dauerhafte lokale Dienst-Neustartjournale mit Eintrag vor dem Stoppen,
  Wiederanlauf bei fehlendem Backup-Medium, Boot-/Fünfminuten-Retry und Schutz
  vor verspäteten Stopps bereits abgeschlossener Backups.
- Privilegierte Helfer in atomar aktivierte, root-eigene Versionsverzeichnisse
  verschoben; Webaktionen bleiben über eine begrenzte Befehlsliste zugänglich.
- Import-Sidecars gegen Linkangriffe geschützt, Archivpfade effizient geprüft
  und importierte Strukturen/Manifestangaben lokal erneut plausibilisiert.
- Speichervergleich für eine neue Snapshot-Basiskopie und volle Inodes korrigiert;
  tägliche, wöchentliche und monatliche Starts verwenden denselben Prüfweg.
- Export-/Logdownloads werden aus root-geschützten Dateien über das Backend
  gestreamt. Exportprüfung und Ausgabe verwenden denselben geöffneten Dateideskriptor.
- Metadatenprobe führt eine echte Rückkopie durch; Snapshot-Wiederverwendung wird
  über identische Pfade mit übereinstimmendem Gerät/Inode gemessen.
- Fake-Super-Transfers umgehen den in der Linux-Abnahme erkannten rsync-3.2.7-
  Fehler lokaler `-M`-Optionen über einen fest definierten lokalen Transport
  ohne SSH oder Netzwerkdienst. Zwischenkopie und Zielinhalt werden geprüft.

### Bedienung und Erweiterungen

- Speicherhinweis, Absicherung ungespeicherter Änderungen, erneuerbare CSRF-Tokens,
  Prüfung widersprüchlicher Profil-/Zeitplaneinstellungen und frühe Uploadgrenzen.
- Startübersicht, Auftragshistorie und Sicherungsvorschau der gespeicherten
  Einstellungen mit Volumes, Ausschlüssen und Snapshot-Referenz.
- Lesbare, nicht umbrechende Live-Logzeilen, kontrolliertes Scrollen und vollständiger
  Logdownload; Hilfen und Bedienelemente funktionieren auch in nachgeladenen Ansichten.
- Speicherübersicht unterscheidet logische Grösse, Belegung, Hardlinks und Exporte.
- Einzeldatei-/Ordner-Restore in einen neuen Unterordner und Recovery-Blatt je Backup.
- Optionale Inhaltsprüfbasis, zeitgesteuerte Vergleichsprüfung und exportierbarer
  Prüfbericht; Prüfbasis, Inhaltsvergleich und echter Restoretest bleiben getrennt.
- Eigene externe Restoretests mit Datum, Ergebnis und Notiz lokal dokumentieren;
  eindeutig als persönliche Angabe gekennzeichnet, ohne Änderung der Restore-Freigabe.
- Anzahlaufbewahrung bis 3650 oder tägliche/wöchentliche/monatliche Aufbewahrung,
  Schutz einzelner Sicherungen und bestätigte Bereinigung mit Vorschau.
- Gesonderte Bereinigung alter Logs/Quarantäne und Diagnosepaket mit anonymisierter
  Konfiguration; ausgewählte Originalprotokolle müssen vor Weitergabe geprüft werden.

### Qualität und Abgrenzung

- Linux-Abnahme für 0.7.0-beta: 187 Tests ohne Skips, zehn Browser-Prüfblöcke,
  privilegierte Installation/Neustart-Rechte, Metadaten-Roundtrips und ZIP-Build
  erfolgreich; datierter Lauf im Umsetzungsbericht verlinkt.
- Verhaltenstests für Sicherheitsgrenzen, Abbrüche, Restore, Metadaten, Downloads,
  Wartung und Browserinteraktionen ergänzt; Linux-Integration in CI verpflichtend.
- README, Release Notes, Umsetzungsbericht und Disaster-Recovery-Testplan
  aktualisiert. Lokaler Gesamtlauf: 176 Tests mit 13 Windows-bedingten Skips;
  zehn echte Browser-Prüfblöcke und ShellCheck erfolgreich.
- Echte NAS- und vollständige Offline-Hardwaretests bleiben vor stabiler
  Freigabe erforderlich. Die Linux-CI-Ergebnisse stehen beim jeweiligen Release;
  automatisierte Fixtures ersetzen keinen realen System-Restore.
- `Network Compatible` bleibt ein bewusstes Profil ohne xattrs und File
  Capabilities: Der Hinweis blockiert weder manuelle noch zeitgesteuerte
  Backups und erfordert keine zusätzliche Startbestätigung.
- Die zurückgestellte AP-14 zur Mail-/Benachrichtigungssemantik bleibt unverändert.

## [0.6.1-beta] - 2026-08-02

### Versionierung

- Pre-Release-Version auf 0.6.1 angehoben, damit LoxBerry den korrigierten Stand
  als neues Plugin-Update erkennt und automatisch zur Installation anbietet.
- `prerelease.cfg` verweist auf den neuen Tag `v0.6.1-beta` und das Paket
  `LoxBerryHostBackup_0.6.1.zip`; der stabile Kanal bleibt auf Version 0.5.8.

### Neustart und Einstellungen

- Privilegierte Task-Logs liegen dauerhaft unter
  `/var/lib/loxberryhostbackup/logs`. Das von LoxBerry beim Boot gegebenenfalls
  neu erzeugte Plugin-Logverzeichnis darf plattformkonform
  `loxberry:loxberry` gehören und blockiert Konfiguration, Weboberfläche sowie
  automatische Backups nach einem Neustart nicht mehr.
- Schlägt das Laden der gespeicherten Konfiguration fehl, kennzeichnet die
  Oberfläche sichtbare Werte ausdrücklich als Ersatzwerte und sperrt Speichern,
  Export sowie Backup-Start. Eine vorhandene Konfiguration kann dadurch nicht
  versehentlich mit Standardwerten überschrieben werden.

### Backup und Live-Status

- Die Backup-Vorprüfung erkennt, wenn ein inkrementell konfigurierter Lauf ohne
  kompatible Hardlink-Referenz eine vollständige Basiskopie erstellen muss. Sie
  schätzt den Platzbedarf anhand des letzten abgeschlossenen Backups zuzüglich
  Reserve und blockiert bei eindeutig zu wenig Speicher, bevor Dienste oder
  Container gestoppt werden.
- Die Live-Loganzeige stellt `rsync`-Wagenrückläufe als echte Zeilenenden dar,
  entfernt reine Terminal-Steuerzeichen und verhindert automatische
  Zeilenumbrüche. Alle Fortschrittsmeldungen bleiben erhalten; lange Zeilen sind
  horizontal scrollbar.

### Qualität

- Ein Root-Rechte-Test simuliert das von LoxBerry nach einem Neustart mit
  `loxberry`-Besitz angelegte Plugin-Logverzeichnis und prüft, dass die
  gespeicherte Konfiguration sowie die Task-Abfragen weiterhin funktionieren.

## [0.6.0-beta] - 2026-08-02

### Versionierung

- Entwicklungsstand auf Version 0.6.0 angehoben und als `0.6.0-beta` für den
  Pre-Release-Kanal vorbereitet.
- `prerelease.cfg` verweist auf den Tag `v0.6.0-beta` und das Paket
  `LoxBerryHostBackup_0.6.0.zip`; der stabile Kanal in `release.cfg` bleibt auf
  Version 0.5.8.

### Sicherheit

- Privilegierte Installationsschritte in den von LoxBerry als Root gestarteten
  Hook `postroot.sh` verschoben; `postinstall.sh` benötigt keine Root-Rechte
  mehr.
- Bestehende `config.json` wird beim Upgrade im Root-Hook gesichert und nach der
  Installation mit geschützten Besitzrechten wiederhergestellt.
- Die Wiederherstellung der gesicherten Einstellungen erfolgt nun bereits zu
  Beginn von `postroot.sh`, damit nachfolgende Installationsprüfungen keinen
  sichtbaren Rückfall auf die mitgelieferten Standardwerte verursachen.
- Das gesicherte Konfigurationsverzeichnis wird für die eigentliche
  LoxBerry-Aktualisierung kontrolliert an den Benutzer `loxberry` übergeben und
  die systemweiten Basisvariablen `LBPCONFIG`, `LBPDATA` und `LBPLOG` werden
  korrekt um den Plugin-Unterordner ergänzt.
- Privilegierte Webaktionen auf einen root-eigenen Dispatcher mit fester
  Aktionsliste und bereinigter Umgebung begrenzt; direkte sudoers-Freigabe des
  Plugin-Backends entfernt.
- Backup-Ziele an Marker und Mount-Identität gebunden; kanonische Pfad- und
  Symlink-Prüfungen vor Schreiben, Import, Export, Restore und Löschen ergänzt.
- Globale und Backup-spezifische Locks sowie atomare Task-State-Dateien mit
  PID-Startzeit eingeführt.
- CSRF-Schutz für alle POST-Aktionen, begrenzte Streaming-Uploads und gehärtete
  Tar-Importprüfung gegen Traversal, Link-Angriffe, Duplikate und Archive-Bombs
  ergänzt.
- Konfiguration root-eigen, atomar und fail-closed gespeichert; unsichere
  Helper-Include-Pfade entfernt.

### Backup und Restore

- Metadatenprofile `Native Strict`, `Network Compatible`, `Fake Super` und
  `Portable Archive` mit Ziel-Roundtrip und sichtbarer Fidelitätsangabe ergänzt.
- Als Hardlink-Referenz für inkrementelle Snapshots werden nur erfolgreich
  validierte Backups mit demselben Metadaten-Profil verwendet. Backups aus
  Version 0.5.8 und älter enthalten diese Profilinformation noch nicht und
  werden deshalb nicht als `--link-dest` ausgewählt. Der erste inkrementelle
  Lauf nach dem Update erstellt in diesem Fall nochmals eine vollständige
  Basiskopie; der darauffolgende erfolgreiche Lauf kann den neuen Stand wieder
  inkrementell verwenden.
- CIFS-/NFS-kompatibler Modus lässt xattrs und File Capabilities bewusst aus,
  zeigt dies beim erfolgreichen Backup nur als neutralen Hinweis und blockiert
  weder manuelle noch zeitgesteuerte Starts; beim Restore bleibt die separate
  Bestätigung erhalten.
- Backup erst nach erfolgreicher Validierung finalisiert; Exit-Code 24 wird als
  sichtbarer Hinweis behandelt, andere rsync-Fehler bleiben Fehler.
- Restore auf finalisierte, validierte Backups begrenzt, Restore-ID-Challenge,
  Quellschutz, Dry-Run, strikte Exit-Auswertung und Offline-Gate für Portable
  Archive ergänzt.
- Stop-/Restart- und Hook-Ablauf fail-closed und mit überprüfbarem Cleanup-Status
  umgesetzt.

### Import, Export und Qualität

- Exporte enthalten Metadaten, SHA-256-Prüfsumme und einen Descriptor mit Hash
  des finalen Manifests.
- Importe werden in root-eigenem Staging geprüft und erst nach Manifest-,
  Validierungs- und Markerprüfung atomar veröffentlicht.
- UI-Status für Backup, Restore, Import, Export und `cleanup_failed` präzisiert.
- Automatisierte Archiv-/Web-Sicherheitstests, Shell-/Perl-/PHP-/sudoers-Checks,
  least-privilege CI und ein verbindlicher Disaster-Recovery-Testplan ergänzt.
- Installationspakete schließen generierte Python-Cachedateien zuverlässig aus.
- Kurzanleitung um Ziel-Speichern, Metadaten-Profil und automatische Zeitpläne
  ergänzt; die vier Profilkarten beschreiben Ziel, Umfang und Einschränkungen
  nun entscheidungsorientiert.
- Info-Beschreibungen werden an den sichtbaren Browserbereich angepasst und
  nicht mehr am rechten oder unteren Fensterrand abgeschnitten.
- Ein noch nicht konfiguriertes Backup-Verzeichnis wird als neutraler Hinweis
  statt als fehlgeschlagene Dateisystem-Prüfung dargestellt; echte technische
  Ladefehler bleiben davon klar unterscheidbar.
- Die Bestätigung zum Start trotz Preflight-Warnhinweisen ist standardmäßig
  ausgeblendet und erscheint erst, nachdem tatsächlich eine übergehbare Warnung
  erkannt wurde; die Warnung wird dabei getrennt von echten Fehlern angezeigt.
- Das Metadaten-Profil kennzeichnet `Native Strict` sichtbar als
  Standardeinstellung. Jede der vier Auswahlmöglichkeiten besitzt nun einen
  eigenen, ausführlichen Info-Button; die Karten selbst bleiben kompakt und
  nennen den vorgesehenen Zieltyp.
- Nach jeder noch nicht gespeicherten Einstellungsänderung erscheint ein
  nicht blockierender Speicherhinweis mit geändertem Bereich, neuem Wert,
  Uhrzeit und direkter Speicheraktion. Auch Radio-Auswahlen wie das
  Metadaten-Profil sowie dynamisch geladene Dienst-/Container-Ziele werden
  erfasst; beim Zurückstellen auf den Ausgangswert verschwindet der Eintrag.
- Die JavaScript-Ausgabe des Speicherhinweises berücksichtigt die Escape-
  Verarbeitung des Perl-CGI-Heredocs. Dadurch starten Dateisystemprüfung,
  Backup-Liste und Dienst-/Container-Auswahl wieder zuverlässig; ein Test prüft
  nun zusätzlich die Syntax des tatsächlich an den Browser ausgegebenen Codes.

Die bestehende Benachrichtigungs- und Mailsemantik ist in diesem Stand bewusst
nicht überarbeitet worden.

## [0.5.8] - 2026-06-22

### Release

- Version 0.5.8 als Release-Kanal bereitgestellt.
- `release.cfg` auf das stabile Release-ZIP `v0.5.8` aktualisiert.
- Enthält die Korrekturen aus `0.5.8-beta` für den robusteren Export-Live-Status.

## [0.5.8-beta] - 2026-06-22

### Stabilität

- Export-Live-Status robuster gemacht: Export-Logs werden vor dem Hintergrundjob sicher angelegt, fehlende Export-Logs werden über `export-info` abgefangen und laufende Export-Neuerstellungen werden zuverlässig als `running` erkannt.

## [0.5.7] - 2026-06-22

### Release

- Version 0.5.7 als Release-Kanal bereitgestellt.
- `release.cfg` auf das stabile Release-ZIP `v0.5.7` aktualisiert.
- Enthält die Korrekturen aus `0.5.7-beta` für Detailansichten, Export/Import und Konfigurationsimport.

## [0.5.7-beta] - 2026-06-22

### Stabilität

- Detailansichten für Datei-Explorer und Restore schliessen nun über eine robuste Basis-URL ohne alte Query-Parameter.
- Export-Neuerstellungen werden in der Backup-Liste und in `export-info` korrekt als laufend angezeigt, auch wenn noch ein altes Export-Archiv vorhanden ist.
- Export-Archiv-Löschung ist gegen gleichzeitig laufende Export-Jobs gesperrt.
- Lange Export- und Import-Jobs schreiben Heartbeat-Einträge ins Log, damit der Live-Status nicht fälschlich als veraltet erscheint.
- Hintergrund-Importe akzeptieren nur noch zuvor im Plugin-Staging abgelegte `.tar.gz`-Archive.
- Importierte Plugin-Einstellungen übernehmen die Root-Freigabe nicht mehr automatisch; sie muss nach dem Import erneut bestätigt werden.

## [0.5.6-beta] - 2026-06-21

### Weboberfläche

- Aktion `Ansicht schliessen` und `Restore-Auswahl schliessen` korrigiert, damit Datei-Explorer und Restore-Auswahl eine saubere URL ohne `browse_id` oder `restore_id` verwenden und wirklich ausgeblendet werden.

## [0.5.5-beta] - 2026-06-21

### Paketierung

- Pre-Release-Paket neu erstellt, damit die ZIP-Einträge Unix-Pfade mit `/` verwenden und von LoxBerry sauber entpackt werden können.
- Windows-Paketierungsskript korrigiert, damit künftige Builds keine Backslash-Pfade im ZIP erzeugen.

## [0.5.4-beta] - 2026-06-21

### Weboberfläche

- Aktion `Ansicht schliessen` und `Restore-Auswahl schliessen` korrigiert, damit Datei-Explorer und Restore-Auswahl wieder vollständig ausgeblendet werden.
- Infotext für `Export neu erstellen` ergänzt, damit klar ist, dass nur das tar.gz-Exportarchiv neu erzeugt wird und der Backup-Snapshot unverändert bleibt.

## [0.5.3-beta] - 2026-06-21

### Weboberfläche

- Aktion `Ansicht schliessen` und `Restore-Auswahl schliessen` robuster gemacht, damit Detailansichten wieder korrekt geschlossen werden.
- Export-Aktionen eindeutiger beschriftet: Download, Neuerstellung und Löschung des Export-Archivs sind klar getrennt.
- Separates Löschen eines vorhandenen `.tar.gz`-Exportarchivs ergänzt, ohne den eigentlichen Backup-Snapshot zu entfernen.
- Export-Status in der Backup-Liste lesbarer dargestellt.

## [0.5.2] - 2026-06-20

### Release

- Version 0.5.2 als stabilen Release-Kanal bereitgestellt.
- `release.cfg` auf das stabile Release-ZIP `v0.5.2` aktualisiert.

## [0.5.2-beta] - 2026-06-20

### Update-Kanal

- Pre-Release-CFG-URL im Plugin auf die präzisere `refs/heads/develop`-Adresse umgestellt.
- Pre-Release-Metadaten auf ein neues ZIP-Paket aktualisiert, damit LoxBerry die aktuelle Version eindeutig erkennt.

## [0.5.1-beta] - 2026-06-20

### Weboberfläche

- Einrichtungs-Wizard in Kurzanleitung umbenannt.
- Kurzanleitung produktiver formuliert und um Restore-Konzept ergänzt.
- Sichtbare Texte im betroffenen UI-Bereich auf echte Umlaute vereinheitlicht.

## [0.5.0-beta] - 2026-06-20

### Import und Export

- Export vorhandener Backups läuft nun als Hintergrundjob mit Live-Status,
  damit grosse `.tar.gz`-Archive keinen Browser- oder Webserver-Timeout mehr
  auslösen.
- Export-Archive werden zuerst als temporäre Datei erstellt, per `tar -tzf`
  geprüft und danach atomar auf den finalen Archivnamen verschoben.
- Die Backup-Liste zeigt Exportstatus, Archivgrösse und Archivpfad an.
- Import externer Backup-Archive läuft nun ebenfalls als Hintergrundjob mit
  Live-Status. Hochgeladene Importdateien werden nach erfolgreichem Import oder
  bei Fehlern automatisch bereinigt.

### Weboberflaeche

- Datei-Explorer und Restore-Auswahl können direkt wieder geschlossen werden.
- Eine kompakte Kurzanleitung erklärt die wichtigsten Schritte für Backup-Ziel,
  Ausschlüsse, Backup-Modus, Stop-Ziele, Erstkontrolle und Restore-Konzept.

## [0.4.3] - 2026-06-02

### Benachrichtigung

- Mailbenachrichtigungen ueber die zentrale LoxBerry-Benachrichtigung ergaenzt.
- Optionale Empfaengeradresse im Plugin: Wenn leer, verwendet LoxBerry die globale Standardadresse.
- Erfolgreiche Backups senden nun nur noch eine Mail und erzeugen keinen zusaetzlichen Eintrag in der LoxBerry-Notification-Uebersicht.
- Fehler, Abbruch und Restore-Ereignisse bleiben als LoxBerry-Notifications sichtbar.

## [0.4.2] - 2026-05-31

### Weboberflaeche

- Backup-Zielauswahl ueberarbeitet und optisch an die restliche LoxBerry-Oberflaeche angepasst.
- Aufklappbare Bereiche für Backup-Ziele, Zeitplan, Stop-Ziele und Backup-Verwaltung weiter vereinheitlicht.
- Manuelle Korrekturen aus `develop` uebernommen und README sowie Update-Metadaten auf Version 0.4.2 nachgezogen.

## [0.4.1] - 2026-05-25

### Weboberfläche

- Der Datei-Explorer erklärt nun kurz, warum inkrementelle Snapshots trotz
  vollständiger Ansicht nur wenig zusätzlichen Speicher belegen können.

## [0.4.0] - 2026-05-25

### Backup-Konsistenz

- Neue Auswahl für Stop-Ziele ergänzt: Docker-Container und systemd-Dienste
  werden erkannt, in Gruppen angezeigt und können einzeln für das Backup
  ausgewählt werden.
- Das Plugin stoppt nur ausgewählte Ziele, die vor dem Backup wirklich liefen,
  und startet genau diese Ziele nach erfolgreichem Backup, Fehler oder manuellem
  Abbruch wieder.
- Gestoppte Docker-Container und systemd-Dienste werden im Backup-Manifest und
  im Log protokolliert, damit nachvollziehbar bleibt, welche Ziele wieder
  gestartet werden mussten.
- Bei manuellem Abbruch wird das Backup als `stopped` markiert. Die
  Weboberfläche fragt anschliessend, ob das unvollständige Backup direkt
  gelöscht werden soll.
- LoxBerry-nahe Dienste werden separat gruppiert; kritische Systemdienste wie
  Netzwerk, Webserver, SSH, Docker-Daemon und systemd-Basisdienste werden nicht
  zur Auswahl angeboten.

### Weboberfläche

- Die Dienst-/Container-Auswahl wird per AJAX nachgeladen, damit die
  Einstellungsseite weiterhin schnell sichtbar bleibt.
- Die Dienst-/Container-Auswahl ist kompakter, pro Rubrik einklappbar und
  blendet kritische LoxBerry-, Web-, SSH- und Backup-Dienste aus.
- Die erweiterten Zeitplanfelder `Tage im Monat`, `Monate` und die Stop-Ziele
  sind standardmässig eingeklappt, damit die Einstellungsseite übersichtlich
  bleibt.
- LoxBerry-Plugins ohne eigenen sicher steuerbaren Dienst werden nicht als
  Stop-Ziel angeboten, um unzuverlässige Stop-/Start-Aktionen zu vermeiden.
- Neuer Button `Empfohlene Auswahl setzen` markiert laufende Docker-Container
  und typische datenintensive Dienste wie Datenbanken, MQTT/Zigbee, Node-RED,
  Stats4Lox, Grafana oder InfluxDB.
- Löschdialoge und Ladehinweise weisen jetzt darauf hin, dass das Entfernen
  grosser Backups auf langsamen Datenträgern mehrere Minuten dauern kann.
- Das Nachladen von Dateisystem-Prüfung, Backup-Liste und Stop-Zielen wurde
  robuster gemacht und nutzt wieder kompatible JavaScript-Techniken ohne
  `fetch`/`NodeList.forEach` im initialen Ladepfad.

## [0.3.2] - 2026-05-25

### Weboberfläche

- Layout der Einstellungsbereiche weiter vereinheitlicht und an die Backup-
  Verwaltung angeglichen.
- Konfigurationsbuttons optisch an die bestehenden Backup-Import-Controls
  angepasst.
- Restore-Bereich in denselben Innenrahmen wie die Backup-Verwaltung gesetzt.
- Texte und Info-Hinweise auf Schweizer Schreibweise ohne scharfes S
  vereinheitlicht.

## [0.3.1] - 2026-05-25

### Weboberfläche

- Weboberfläche auf die LoxBerry-Standard-Einbettung mit
  `LoxBerry::Web::lbheader` und `lbfooter` umgestellt. Dadurch bleiben die
  LoxBerry-Navigation, das Haus-Symbol und die Kopfzeile sichtbar.
- Separaten Button `Zurück zu LoxBerry` entfernt, da die Navigation nun wieder
  über die LoxBerry-Kopfzeile erfolgt.
- Konfigurationsaktionen in eine eigene Rubrik `Konfiguration verwalten`
  verschoben.
- Bereichsflächen und Backup-Tabelle optisch näher an neutrale LoxBerry-
  Grautöne angeglichen.
- Backup-Liste und Dateisystem-Prüfung werden nach dem Seitenaufbau per
  AJAX nachgeladen, damit die Weboberfläche schneller sichtbar ist.
- Info-Buttons, Restore-Bereich, Konfigurationsaktionen und die
  Dateisystem-Hinweise konsistent nachgezogen und alte zu breite
  Eingabe-/Button-Regeln entschärft.

## [0.3.0] - 2026-05-24

### Geändert

- Version auf die erste vorsichtig freigegebene Fassung angehoben.
- Stable- und Pre-Release-Updatekanal zeigen auf das freigegebene Paket.
- Plugin-Metadaten bereinigt und doppelte Auto-Update-Einträge entfernt.
- Lokale Build- und Testaltlasten aus dem Arbeitsstand entfernt.
- Live-Log für schnelle inkrementelle Backups entschärft: rsync sendet weniger
  Dateinamen und die Weboberfläche liest pro Statusabfrage nur einen begrenzten
  Log-Ausschnitt.
- Aufbewahrung bei inkrementellen Snapshots in Oberfläche und README genauer
  erklärt.

## [0.2.0] - 2026-05-24

### Hinweis

- Erste vorsichtige Beta-/Testversion.
- Installation, Konfiguration, Vollbackup und inkrementelle Snapshot-Backups
  wurden auf einem LoxBerry-/DietPi-Testsystem geprüft.
- Inkrementelle Snapshots wurden auf `ext4` mit Hardlinks und deutlicher
  Speicherersparnis erfolgreich geprüft.
- Ein produktiver Ende-zu-Ende-Restore auf ein frisch installiertes Zielsystem
  steht noch aus.

### Dokumentation

- README vollständig auf den aktuellen Funktionsstand gebracht.
- Installations-, Ersttest- und Bedienablauf so ergänzt, dass eine fremde Person
  das Plugin installieren, konfigurieren und testen kann.
- Status klarer beschrieben: Installation, Konfiguration und echte Backups sind
  getestet; ein produktiver Ende-zu-Ende-Restore ist noch offen.
- USB-Beispiel für Backup-Ziel und Ausschlüsse ergänzt.
- Vollbackup, inkrementeller Snapshot, erster Snapshot als Basiskopie und
  Hardlink-Voraussetzungen dokumentiert.
- Live-Status, Backup-Liste, Explorer, Export, Löschen, Import externer
  Archive und Restore-Auswahl beschrieben.
- Verhalten laufender oder unvollständiger Backups dokumentiert.
- Einstellungen-Export/-Import und Grenzen von Export-Archiven beschrieben.
- Deinstallation und verbleibende externe Backup-Daten dokumentiert.

### LoxBerry-Kompatibilität

- Sudoers-Regel in den LoxBerry-Standardordner `sudoers/sudoers` verschoben,
  damit LoxBerry sie während der Plugin-Installation selbst installiert.
- `postinstall.sh` schreibt nicht mehr direkt nach `/etc/sudoers.d`, da das
  Postinstall-Skript auf LoxBerry ohne Root-Rechte laufen kann.
- `uninstall.sh` entfernt den Cron-Eintrag defensiv; die sudoers-Datei wird von
  LoxBerry verwaltet.
- `postinstall.sh` in den ZIP-Root verschoben, damit LoxBerry das Skript korrekt
  ausführt.
- Restore-Helper von `sbin/` nach `bin/` verschoben, da LoxBerry `sbin/` beim
  Test nicht installiert hat.
- Plugin-Icons ergänzt, damit LoxBerry keine Default-Icon-Warnung ausgeben muss.
- Offizielle LoxBerry-Plugin-Pfadvariablen berücksichtigt.
- Skriptpfad-basierte Erkennung des tatsächlichen Pluginordners ergänzt.
- Default-Konfiguration in das Plugin-Verzeichnis `config/` verschoben.
- `postinstall.sh` nutzt LoxBerry-Installationsargumente für Pluginordner und
  Basisverzeichnis.
- Web-Backend-Aufrufe verwenden `sudo -n`, damit fehlende sudoers-Regeln nicht
  hängen bleiben.

### Planung Und Aufbewahrung

- Zeitgesteuerte Backups per `/etc/cron.d/loxberryhostbackup` ergänzt.
- Auswahl für tägliche, wöchentliche und monatliche Backups ergänzt.
- Wöchentlicher Zeitplan kann mehrere Wochentage speichern und als Cron-Liste
  ausgeben.
- Monatlicher Zeitplan kann mehrere Monatstage sowie einzelne Monate speichern
  und als Cron-Liste ausgeben.
- Monatliche Backups erhalten einen Fallback auf den letzten Tag des Monats,
  wenn ein gewählter Monatstag wie 29, 30 oder 31 im jeweiligen Monat nicht
  existiert.
- Der Cron-Aufruf bleibt beim Monatsende-Fallback auf die relevanten
  Monatsend-Tage begrenzt.
- Info-Texte zum Zeitplan erklären detailliert, welche Felder bei täglich,
  wöchentlich und monatlich relevant sind.
- Zeitplan-Oberfläche klarer strukturiert.
- Aufbewahrung auf 1 bis 10 Backups begrenzt.
- Retention-Regel ergänzt: Bei gesetztem Limit werden nach erfolgreichem Backup
  alte Backups entfernt.
- Retention berücksichtigt nur vollständig abgeschlossene Backups mit
  `manifest.json`-Status `complete`, damit laufende oder unvollständige
  Backups nicht versehentlich in die normale Rotation fallen.
- Cron-Eintrag wird bei Deinstallation entfernt.

### Weboberfläche

- Dateisystem-Prüfung für das Backup-Verzeichnis ergänzt. Die Oberfläche zeigt
  den erkannten Dateisystemtyp, Mount und freien Speicher an und warnt bei
  NTFS/FUSE bzw. nicht typischen Linux-Dateisystemen, besonders für
  inkrementelle Snapshots. Der Hinweis nennt zusätzlich, dass `ext4` in der
  Praxis deutlich schneller als NTFS/FUSE sein kann.
- Kopfbereich mit Plugin-Icon, kompakter Titelgestaltung und Link zurück zur
  LoxBerry-Administration überarbeitet.
- Sichtbare deutsche Texte in der Weboberfläche auf echte Umlaute vereinheitlicht.
- Einstellungen-Seite ergänzt.
- Backup-Verzeichnis, Backup-Modus, Ausschlüsse, Docker-Verhalten, automatische
  Exporte, Retention, Zeitplan und Hooks konfigurierbar gemacht.
- Backup-Modus kann zwischen Vollbackup und inkrementellem Snapshot gewählt
  werden.
- Einstellungen können als JSON-Datei exportiert und nach einer Neuinstallation
  wieder importiert werden.
- Info-Buttons mit Hover-/Fokus-Hinweisen für Einstellungen und Backup-Aktionen
  ergänzt.
- Sicherheitsbestätigung für Root-Freigaben ergänzt.
- Backup- und Restore-Start prüfen, ob die Root-Freigabe zuvor bestätigt wurde.
- Live-Loganzeige für laufende Backup- und Restore-Jobs ergänzt.
- Live-Status unterscheidet laufende, abgeschlossene, fehlgeschlagene und
  gestoppte Jobs klarer.
- Live-Status stoppt die Aktualisierungsanzeige nach Abschluss und lädt die
  Backup-Liste danach neu.
- Live-Status bleibt erhalten, wenn während eines laufenden Backups ein anderes
  vollständiges Backup im Explorer geöffnet wird.
- Stop-Button im Live-Status ergänzt, um laufende Backups abbrechen zu können.
- Backup-Liste zeigt Status, Host, Grösse, Dateianzahl, Abschlusszeit,
  Exportstatus und Aktionen.
- Aktionen für laufende oder unvollständige Backups werden gesperrt, bis das
  Backup vollständig abgeschlossen ist.
- Backup-Liste um Aktionen für Dateien anzeigen, Restore auswählen, Export
  herunterladen und Löschen erweitert.
- Backup-Liste um Lösch-Button pro Backup mit Bestätigungsdialog ergänzt.
- Import-Bereich klarer als Import externer `tar.gz`-Backup-Archive benannt.
- Restore-Bereich wird nur noch angezeigt, wenn ein Backup für Restore
  ausgewählt wurde.
- Restore-Bereich mit Backup-Auswahl, Restore-Check, Restore-Plan und
  Startbestätigung aus der Backup-Liste ergänzt.
- Sichtbare Ladeanzeige für längere Formularaktionen ergänzt.
- Formularaktionen leiten nach erfolgreichem Speichern oder Backup-Start auf
  eine normale Seite weiter, damit der Browser beim Aktualisieren keine erneute
  Formularübermittlung anbietet.

### Backend

- `rsync`-basiertes Host-Backup ergänzt.
- Inkrementeller Snapshot-Modus mit `rsync --link-dest` ergänzt; jeder Snapshot
  bleibt direkt restore-fähig.
- Wenn noch kein vorheriges vollständiges Backup existiert, wird der erste
  Snapshot automatisch als vollständige Basiskopie erstellt.
- Preflight-Check warnt bei Snapshot-Modus, wenn das Backup-Ziel kein typisches
  Linux-Dateisystem für Hardlinks ist.
- Restore-Backend ergänzt.
- Manifest pro Backup ergänzt.
- Paketliste, systemd-Service-Liste, Mount-Liste und Docker-Inventar ergänzt.
- Backup- und Restore-Logs geben mehr Live-Fortschritt aus:
  Phasenmeldungen, rsync-Datei-/Fortschrittsausgabe, Export- und
  Retention-Schritte.
- Abschlussmeldung und `complete`-Manifest werden erst nach Export-Archiv und
  Aufbewahrungsregel geschrieben.
- Backup-Liste kann Status, Abschlusszeit, Grösse und Dateianzahl aus Logdateien
  und Backup-Ordnern ableiten, wenn `manifest.json` fehlt oder veraltet ist.
- Docker-Stop/Start protokolliert Container-Namen und IDs, arbeitet
  containerweise und nutzt Timeouts, wenn verfügbar.
- Backend-Kommando zum Stoppen laufender Backups ergänzt; zuvor durch das Backup
  gestoppte Docker-Container werden danach wieder gestartet.
- Task-Log-Suche auf mehrere LoxBerry-Logpfade erweitert.
- Sicherheitsprüfungen für Backup-IDs zentralisiert und auf Export, Import,
  Move, Explorer, Delete und Restore angewendet.
- Importierte Tar-Archive werden enger geprüft: nur ein sicherer
  Top-Level-Backupordner, keine absoluten Pfade und keine `..`-Pfade.
- Tar-Aufrufe für Export/Import gehärtet.
- Pre-/Post-Backup-Hooks werden nur ausgeführt, wenn sie Root gehören,
  ausführbar sind und nicht von Gruppe/anderen beschreibbar sind.

### Paketierung

- Plugin-ZIP-Build per `package.ps1` ergänzt.
- Plugin-ZIP-Build per `package.sh` für Linux/GitHub Actions ergänzt.
- GitHub Actions Workflow für automatischen ZIP-Build und Release-Asset-Upload
  ergänzt.
- `release.cfg` und `prerelease.cfg` für LoxBerry-Updates ergänzt.
- Installierbares ZIP zunächst nur über den GitHub-Pre-Release-Kanal vorgesehen.
- `.gitattributes` für passende Zeilenenden ergänzt.
- `.gitignore` für lokale Test- und Build-Artefakte ergänzt.

## [0.1.0] - Entwicklungsversion

### Hinweis

- Früher interner Entwicklungsstand vor der Beta-/Testversion 0.2.0.
- Nur für Tests auf nicht-kritischen Systemen vorgesehen.

[Unreleased]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.5...develop
[1.2.5]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.5-beta...v1.2.5
[1.2.5-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.4...v1.2.5-beta
[1.2.4]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.0...v1.2.4
[1.2.3-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.2-beta...v1.2.3-beta
[1.2.2-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.1-beta...v1.2.2-beta
[1.2.1-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/compare/v1.2.0...v1.2.1-beta
[1.2.0]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.0
[1.2.0-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.0-beta
[1.1.0-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.1.0-beta
[1.0.0]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.0.0
[0.7.1-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.7.1-beta
[0.7.0-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.7.0-beta
[0.6.1-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.6.1-beta
[0.6.0-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.6.0-beta
[0.5.8]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.8
[0.5.8-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.8-beta
[0.5.7]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.7
[0.5.7-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.7-beta
[0.5.6-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.6-beta
[0.5.5-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.5-beta
[0.5.4-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.4-beta
[0.5.3-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.3-beta
[0.5.2]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.2
[0.5.2-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.2-beta
[0.5.1-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.1-beta
[0.5.0-beta]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.5.0-beta
[0.4.3]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.4.3
[0.4.2]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.4.2
[0.4.1]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.4.1
[0.4.0]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.4.0
[0.3.2]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.3.2
[0.3.1]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.3.1
[0.3.0]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.3.0
[0.2.0]: https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v0.2.0-beta
