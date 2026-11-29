# Lokaler Prüfnachweis: Meldungen und Integritätsfortschritt

Stand: 29.11.2026, unveröffentlichte Änderungen auf `develop`, Basis `1953a39`.
Diese Arbeit verändert weder Versionsnummer noch Updatekanäle.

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
USB-Backup. Die vollständige Linux-/CIFS-Pipeline auf GitHub wurde für diese
lokalen Änderungen noch nicht gestartet. Ein erfolgreicher Inhaltsvergleich
ersetzt weiterhin keinen System-Restore-Test.
