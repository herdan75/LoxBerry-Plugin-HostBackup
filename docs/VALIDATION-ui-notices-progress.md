# Lokaler Prüfnachweis: Meldungen und Integritätsfortschritt

Stand: 29.11.2026, unveröffentlichte Änderungen auf `develop`, Basis `1953a39`.
Diese Arbeit verändert weder Versionsnummer noch Updatekanäle.
Ergänzung zur ruhigen Aktivitätsanzeige auf Basis des geprüften Commits `dca2d2e`.

## Korrekturen

- UTF-8-Bytes werden vor der JSON-Ausgabe genau einmal dekodiert. Bereits
  dekodiertes Unicode, Zahlen, Wahrheitswerte und `null` bleiben unverändert.
  Kein globaler Ausgabefilter; Binärdownloads bleiben bytegenau erhalten.
- Dynamische Hinweise zum Backup-Ziel werden sicher als HTML-Entities ausgegeben.
- AJAX-Antworten und Seitenmeldungen verwenden dieselben verständlichen Texte,
  nicht interne Kennungen wie `task_started`. Schweizer Schreibweise ohne scharfes S.
- Veraltete Empfehlungen zu portablen Vollbackups und Repository-Ständen sowie
  zu den Grenzen des reduzierten Metadatenprofils wurden sprachlich berichtigt.
- Fortschritt und Ergebnis der Inhaltsprüfung stehen innerhalb des schliessbaren
  Live-Status. Der technische Originaltext bleibt als Protokoll erhalten.

## Fortschrittsvertrag und Grenzen

`integrity --progress` schreibt begrenzte JSON-Meldungen ausschliesslich nach
stderr; stdout bleibt für den unveränderten Abschlussbericht reserviert.
Zähler melden tatsächlich gelesene Bytes, fertig gehashte eindeutige Dateien und
abgeschlossene Pfade. Hardlink-Aliasse werden nicht doppelt gelesen. Meldungen
erfolgen etwa alle fünf Sekunden bei Arbeit sowie bei Phasenwechseln.

Nur die bekannte Grösse eines portablen Vollarchivs liefert einen Prozentwert
für das Lesen. 100 Prozent gelesen bedeutet noch keinen bestandenen Vergleich.
Native Dateibäume und Repositorys erhalten keinen erfundenen Gesamtumfang.
Bei unbekanntem Umfang steht statt eines unbestimmten Laufbalkens ein kleiner
Punkt neben der Phase. Eine neue, höchstens 30 Sekunden alte Rückmeldung löst
einen einzigen sanften Puls von 1,8 Sekunden aus. Gleichbleibende Browserabrufe,
alte oder rückwärts laufende Messwerte erzeugen keinen Puls. Pro Aufgabe bleiben
die zuletzt akzeptierten Zähler erhalten. Bei ausgeblendeter Ansicht, fehlenden
neuen Meldungen, Verbindungsfehlern und reduzierter Bewegung gibt es keine
fortlaufende Animation. Bekannte Archivgrössen behalten einen schmalen echten
Prozentbalken. Backend und Leseumfang bleiben unverändert; kein Vorabscan.
Struktur-/Repository-Prüfungen liefern nicht kontinuierlich Messwerte. Bei alten
Messwerten wird der Balken ausgeblendet; das Programm behauptet keine Aktivität,
die es nicht belegen kann. Bestehende laufende Prüfungen ohne Messwerte bleiben
darstellbar. Ein Aufgabenwechsel verwirft auch verspätete Fehlerantworten.

Erste Vergleichsbasis, erfolgreicher Vergleich, Abweichung und fehlgeschlagener
Prüflauf haben getrennte Ergebnisanzeigen. Prüfsummen, Vergleichsbasis und
Sicherheitsprüfungen werden durch die Fortschrittsanzeige nicht verändert.

## Nachweise

- 192 ausgewählte Python-Regressionsfälle: OK, 15 umgebungsbedingte Skips.
- Darin 17 neue Fortschrittsfälle: reale Leseblöcke, Drosselung, Hardlinks,
  TAR-Gesamtgrösse, unbekannter Gesamtumfang, Byte-identische Vergleichsbasis,
  Lesefehler, geänderte Dateien, stdout-/stderr-Trennung und CLI-Vertrag.
- Echte CGI-Antworten statt ausschliesslich JavaScript-Mocks: Erfolgs-/Fehlermeldungen,
  sämtliche festen Seitenmeldungen, Aktionsstarts, Unicode, JSON-Typen, sichere
  HTML-Zielhinweise und unveränderte Downloads. Der alte CGI-Stand reproduziert
  den UTF-8-Fehler in drei unabhängigen Fällen; Unicode-/Binärkontrollen bleiben grün.
- Tatsächliche Shell-/Python-Aufrufkette: erste Prüfbasis, erfolgreicher Vergleich,
  Erkennung einer Inhaltsänderung, erhaltene Fehlerentscheidung und Fortschrittsrecords.
- Node-Tests: strenger Parser für begrenzte/abgeschnittene Logs, Typen, Phasen,
  ungültige Zahlen und Ergebnisdarstellung. JavaScript- und Bash-Syntax geprüft.
- Browser: 71 Szenarien bestanden, Desktop und Mobilgerät mit echter CGI/Produktions-JavaScript und
  simuliertem Backend; Fortschritt, unbekannte/veraltete Werte, Ergebniszustände,
  Aufgabenwechsel, Schliessen und unveränderte ungespeicherte Einstellungen.

## Noch kein Nachweis

Kein Einspielen auf dem produktiven LoxBerry und kein Zugriff auf das tatsächliche
USB-Backup. Ein erfolgreicher Inhaltsvergleich ersetzt weiterhin keinen
System-Restore-Test.

## GitHub-Nachweis des Ausgangsstands und ergänzende UI-Prüfung

Der ursprüngliche Stand `dca2d2e` hat die vollständige Linux-/CIFS-, Browser- und
Paketpipeline bestanden: [GitHub-Lauf 46211756930](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/46211756930).

Für die anschliessende reine Anzeigeänderung wurden lokal 77 ausgewählte
Python-Fälle ohne Fehler oder Skips sowie die Node-Regressionsfälle geprüft.
Die fokussierten Browserfälle prüfen Desktop und Mobilgerät: einmaliger Puls nur
bei neuer Rückmeldung, kein erneuter Puls bei gleicher oder verspäteter Meldung,
statischer Punkt ohne Messwerte, echte Prozentanzeige bei bekannter Grösse,
Verbindungsfehler, Schliessen/Wiederöffnen, Aufgabenwechsel und reduzierte Bewegung.
Der separate GitHub-Lauf des neuen Commits ist der massgebliche Nachweis für
dessen vollständige Linux-Regressionsprüfung; der ältere Lauf gilt nur für den
Ausgangsstand. Keine Veröffentlichung oder Änderung der Updatekanäle.

## Direkter Prüfbericht im Live-Status (lokale Ergänzung auf `3a35f6d`)

Nach Abschluss zeigt die Ergebnisanzeige einen lesenden GET-Button zum letzten
gespeicherten Bericht. Die Backend-Statusantwort ordnet vorhandene reguläre
Prüflogs anhand des festgelegten Aufgaben-ID-Formats einem validierten Backup
zu; es werden weder Datenquellen durchsucht noch neue Prüfbasisdateien erzeugt.
Die Oberfläche zerlegt keine Lognamen, prüft die Antwort-ID und verwirft
verspätete Antworten nach Aufgabenwechsel oder Schliessen. Wiederholtes Polling
erhält den Tastaturfokus auf dem Button. Der Bericht bleibt schliessbar.

Die Zuordnung ist keine historische Ziel-/Prüflaufbindung: Der vorhandene
Berichtsendpunkt liest den letzten Bericht am gespeicherten Backup-Ziel.
Backup-ID, Prüfdatum und dieser Hinweis bleiben deshalb sichtbar. Fehlender,
unlesbarer oder veralteter Bericht wird nicht als aktueller Erfolg ausgegeben.

Löschpfade bleiben unverändert: Ansicht schliessen löscht keine Daten. Beim
regulären Löschen des Backups werden seine Vergleichsbasis, der Bericht und
persönliche Restore-Testeinträge mitbereinigt. Separates Zurücksetzen der Basis
wird nicht angeboten; Fehlerhinweis- oder Logbereinigung entfernt sie nicht.

Lokale Nachweise für diese Ergänzung:

- Kombinierte Python-Regressionsauswahl: 150 Fälle ausgeführt, 145 bestanden,
  5 übersprungen; keine Fehler. Abgedeckt sind Meldungscodierung, Web-Sicherheit,
  Prüfanzeige/-berichte, Aufbewahrung, Aufgaben-Zuordnung, Containerdiagnose und
  Zurücksetzen der Fehleranzeige. Übersprungene Fälle sind kein Testnachweis.
- Vollständige Browser-Regressionssuite: 73 Szenarien bestanden, einschliesslich
  der neuen Desktop-/Mobilfälle zu Berichtszugriff, Antwortzuordnung, verzögerten
  Antworten, Schliessen, Tastaturfokus und unveränderten Eingaben. Tatsächliches
  CGI mit simuliertem Backend; kein Zugriff auf ein produktives Backup.
- Node-Webverhalten, JavaScript-Syntax, Bash-Syntax und `git diff --check`
  bestanden. Keine Version oder Updatekanäle geändert.
- Dies waren lokale Vorprüfungen vor dem gemeinsamen develop-Commit. Sie sind
  weder ein Hardware-Restore-Nachweis noch der GitHub-Nachweis für den Commit.

## Gemeinsame Regression: Kalender, Restore, Vorgangsstatus, Export und Bedienung

Der Workflow auf `develop` prüft den gemeinsamen Stand einschliesslich
Prüfbericht-Button, Aktivitätspunkt, Prozentanzeige und bestehendem Backup-Live-Log.
Massgebend ist der Lauf **für den jeweiligen Commit** (Build plugin ZIP), nicht
der eines älteren Pakets. Ein erfolgreiches Testartefakt ist kein Release.

| Fall aus dem Betrieb | Regressionsnachweis im Repository | Grenze |
| --- | --- | --- |
| Klaus: USB separat eingehängt, NAS nicht als Quelle, Metadatenprofil und Installation | `test_source_selection.py`, `test_install_hooks.py`, `run-cifs.sh` | Kein USB-Passthrough auf seiner VM und kein VMware-zu-Pi-Systemrestore |
| Frank / Sebastian / MiLox: Synology meldet per SMB keine Inodes | `test_preflight_cifs.py` und `run-cifs.sh` mit echtem Linux-CIFS-Mount; bekannte Erschöpfung separat simuliert | Samba-Testfreigabe, nicht das konkrete DSM oder NFS 4.1 |
| MiLox: systemd-nspawn, interne Mount-Roots, Docker nur auf dem Host | `test_source_selection.py`, `test_live_source_integration.py`, `test_docker_preflight.py` | Kernel-/Mount-Fixtures, kein Zugriff auf den produktiven Host-Docker |
| Sebastian: Timeout der Diensteliste, Squeezelite-Instanzen und systemd-Aliase | `test_stop_targets_web.py`, `test_systemd_stop_safety.py`, Desktop-/Mobil-Browserfälle | Keine produktive Squeezelite-Installation |
| Andreas: alte Docker-IDs, Wiederanlauf, LoxPanel/AudioServer-Watchdogs und veränderliche Dateien | `test_docker_recovery.py`, `test_watchdog_compatibility.py`, `test_watchdog_coordination.py`, `test_rsync_vanished_integration.py` | Kontrollierte Dienste und Linux-Locks; ein erforderlicher Stopp in der AudioServer-Oberfläche bleibt erforderlich |

Neue Schwerpunkte: Monatsend-Kombinationen inklusive Schaltjahr; Zielwechsel
während und nach einer Restore-Vorschau (auch ohne JavaScript); Aufgabenstart ohne
registrierte PID sowie aufgeräumte Importlogs; unterbrochener Export mit oder ohne
vorhandenes Archiv; unbekannter Zielspeicher im Unterschied zu 0 MB; sichere
Navigation, Listenfehler und Schutz laufender Sicherungen. Alle Browserfälle
arbeiten ohne produktive Schreibvorgänge mit gerendertem CGI und Test-Backend.
