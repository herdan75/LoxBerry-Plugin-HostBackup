# Lokale Prüfung: Verifizierung und Fehlerhinweis

Stand: 29.11.2026, Entwicklungsstand auf `develop`, Ausgangscommit `940a909`.
Nicht veröffentlicht und nicht auf einem produktiven LoxBerry installiert.

## Behobene Ursache und Umfang

Der Verifizierungs-Worker verwendete vor dem Prüfsummenvergleich die strenge
Importprüfung. Diese lehnte auch Spezialdateien ab, die eine reguläre Sicherung
erhalten kann. Die Fehlermeldung war daher kein Beweis beschädigter Dateiinhalte.

- Struktur- und Inhaltsprüfung verwenden jetzt eine gesonderte lesende Inspektion.
  Bekannte FIFO-, Socket- und Gerätedateien werden nicht als Datenstrom gelesen.
- Neue Vergleichsbasen unterscheiden die Spezialdateitypen und Gerätenummern.
  Normale Dateien werden weiterhin gehasht. Ein Dateiaustausch gegen eine FIFO
  vor dem Öffnen darf nicht auf einen schreibenden Prozess warten.
- Eine alte Spezialdatei-Basis ohne Typinformation wird nicht automatisch ersetzt
  und erhält keinen unberechtigten Verifizierungserfolg. Der Bericht erklärt dies.
- Import und Restore behalten ihre strengen Prüfungen. Sie können entsprechende
  Spezialdateien weiterhin ablehnen; diese Änderung ist kein Restore-Nachweis.
- `Hinweis zurücksetzen` bestätigt nur die sichtbare Fehlermeldung. Neue Fehler
  erscheinen erneut; Historie, Prüfberichte und Wiederanlaufjournale bleiben erhalten.
  Ein veralteter Klick darf keinen inzwischen neu eingetretenen Fehler bestätigen.

## Lokale Nachweise

Windows, Python 3.14 und Git Bash; nur isolierte Testverzeichnisse und simulierte
Dienste, keine Aufrufe gegen produktive Backups oder laufende Dienste.

```powershell
$env:PYTHONPATH='tests'
py -3.14 -B -m unittest test_archive_validator test_integrity_special_files test_maintenance test_maintenance_api test_verification_report test_recovery_workflow test_web_security -q
py -3.14 -B -m unittest test_overview test_overview_review test_failure_acknowledgement -q
py -3.14 -B -m unittest test_runtime_safety -q
```

- Erste Gruppe: 153 Tests, 145 bestanden, 8 plattformbedingt übersprungen.
- Zweite Gruppe: 28 Tests, 26 bestanden, 2 plattformbedingt übersprungen.
- Bestehende Runtime-Sicherheitssuite: 43 Tests, 41 bestanden, 2 plattformbedingt
  übersprungen. Einschliesslich Inode-Matrix über alle Profile/Backuparten,
  Aufgabenstatus, Dienst-/Container-Wiederanlauf und Abbruch-/Aufbewahrungspfaden
  in kontrollierten Fixtures. Laufzeit unter Windows rund 17,5 Minuten.
- Zusammen: 224 Python-Tests ausgeführt, 212 bestanden und 12 ausdrücklich
  übersprungen; keine Testfehler. Wiederholungsläufe derselben Tests sind darin
  nicht doppelt gezählt.
- Reale Shell-/Python-Aufrufkette mit TAR/FIFO-Header: Import abgewiesen,
  erste Inhaltsprüfung erstellt Basis, zweite verifiziert, manipulierte Nutzdaten
  werden anschliessend mit `changed` und Exit 19 erkannt. Keine Extraktion des FIFO.
- FIFO-/Socket-/Gerätetypwechsel unter Windows mit kontrollierten Stat-Fixtures
  geprüft. Zusätzlich sind echte Unix-FIFO- und Austauschtests enthalten.
- Fehlerbestätigung: Originaldateien bytegleich, Wiederanlauf bleibt sichtbar,
  neuer Fehler sichtbar, alter Token abgewiesen, atomare Schreibfehler und der
  Übergang `interrupted` zu `failed/process_missing` geprüft.
- Browserfokus mit echtem CGI-Rendering und Produktions-JavaScript: Desktop und
  Mobil bestanden, einschliesslich Reload, zweiter Seite, verspäteter Antworten,
  CSRF-Aktualisierung und Erhalt ungespeicherter Einstellungen.
- Python-, Bash-, Perl- und JavaScript-Syntax sowie `git diff --check` geprüft;
  bestehende `test_web_behavior.cjs` bestanden.

- Vollständige Browser-Regression: 69 Szenarien bestanden mit isoliertem Chrome
  Headless Shell 145.0.7632.6 (zur gesperrten Playwright-Version passend), echtem
  CGI-Rendering und simuliertem Backend. Quittung dieses Laufs:
  `C:\Users\Daniel Hermann\AppData\Local\Temp\hostbackup-browser-Wp1dfH\receipt.json`.
  Ein erster Lauf wurde durch das unerwartete Beenden des installierten
  Edge-Testbrowsers abgebrochen und zählt nicht als bestanden. Der anschliessende
  vollständige Wiederholungslauf ist oben separat ausgewiesen.

## Ausdrücklich nicht nachgewiesen

Dieser lokale Windows-Prüfnachweis umfasst keine vollständige Linux-/CIFS-
GitHub-Pipeline, keine Prüfung des konkreten Kundenbackups und keinen
System-Restore. Nachfolgende GitHub-Läufe sind separat am jeweiligen Commit
nachgewiesen. Echte Unix-Spezialdateien, Linux-Rechte und
entsprechende Symlink-/Prozessprüfungen wurden auf Windows nur dort simuliert,
wo dies im Test ausdrücklich vorgesehen ist; Linux-only-Tests sind übersprungen.
Der erste Lauf ohne vorhandene Prüfbasis ist kein rückwirkender Vergleich mit
dem ursprünglichen Backupzeitpunkt.
