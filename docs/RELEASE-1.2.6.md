# LoxBerry Host Backup 1.2.6 · 10.12.2026

**Stabiles Release:** Die Programmlogik der am 29.11.2026 veröffentlichten
**1.2.6-beta** wurde unverändert übernommen. Wer diese Beta bereits nutzt,
benötigt kein erneutes Funktionsupdate. Beide Pakete melden der
LoxBerry-Pluginverwaltung die numerische Version `1.2.6`.

## Neu gegenüber 1.2.5

- **Live-Status:** Bei Vollbackups, inkrementellen Sicherungen und
  Integritätsprüfungen zeigt ein dezenter Punkt neue Aktivität an. Ist der
  Umfang des aktuellen Schritts bekannt, erscheint ein Fortschrittsbalken.
  Dafür ist kein zusätzlicher Dateiscan nötig. 100 % eines Schritts bedeuten
  noch nicht, dass das gesamte Backup abgeschlossen ist.
- **Integritätsprüfung:** Das Ergebnis zeigt, ob erstmals Prüfsummen als
  Vergleichsbasis erstellt wurden, der Vergleich bestanden wurde, Abweichungen
  vorliegen oder die Prüfung fehlgeschlagen ist. Bei zulässigen Linux-
  Spezialdateien prüft das Plugin Typ und Metadaten, ohne die Dateien als
  Datenstrom zu öffnen. Die strengeren Import- und Restore-Regeln bleiben bestehen.
- **Prüfbericht:** Nach der Prüfung direkt im Live-Status öffnen oder nach
  Rückfrage nur den angezeigten Bericht löschen. Backup, Vergleichsbasis,
  Protokolle und persönliche Restore-Testeinträge bleiben erhalten.
- **Bedienung und Planung:** Aktionen führen direkt zur gewählten Ansicht.
  Der letzte Fehlerhinweis lässt sich zurücksetzen, ohne Protokolle zu löschen.
  Die Monatsplanung berücksichtigt auch bei mehreren ausgewählten Tagen den
  Ersatztermin am Monatsende. Änderungen an Backup, Ziel oder Volume-Zuordnung
  erfordern vor dem Restore eine neue Vorschau.

## Installation und Update

Das reguläre Update über die LoxBerry-Pluginverwaltung verwenden.
Vorabversionen müssen nicht zugelassen sein. Alternativ das
[Installations-ZIP](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.6/LoxBerryHostBackup_1.2.6.zip)
unverändert hochladen. Dies empfiehlt sich auch bei einem älteren oder
unbekannten manuellen Testpaket mit derselben Versionsnummer.

Laufende Vorgänge zuerst abschliessen lassen, Einstellungen exportieren und
bewährte Sicherungen aufbewahren. Direkt über die bestehende Installation
aktualisieren, **nicht vorher deinstallieren**. Danach Ziel, Quellen und
Stop-Auswahl kontrollieren, **Nächstes Backup prüfen** ausführen und ein
manuelles Backup samt Wiederanlauf der Dienste kontrollieren.

## Prüfnachweise

Die [Beta-Tag-Pipeline](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/46264108139)
und der [Prüflauf auf develop](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/46265530803)
für den übernommenen Stand `7cc350e` waren erfolgreich. Geprüft wurden unter
anderem Sicherung und Wiederherstellung unter Linux und auf SMB-Freigaben,
die Bedienung im Browser und das Installationspaket.

Für die stabile Freigabe wird das Paket unter Tag `v1.2.6` neu gebaut und
geprüft. Erst nach der Prüfung des öffentlichen ZIPs werden `main/release.cfg`
und `develop/prerelease.cfg` auf dasselbe stabile Paket umgestellt.
Die Prüfnachweise für den stabilen Build, den öffentlichen Download und die
Updatekanäle werden beim [GitHub-Release 1.2.6](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.6)
ergänzt. Die Beta-Prüfungen sind kein Nachweis für das neu gebaute ZIP.

Eine bestandene Integritätsprüfung ersetzt keinen eigenen
[Wiederherstellungstest](DR-TESTPLAN.md). Portable System-Restores erfolgen
offline. Für Repository-Stände sind das vollständige gemeinsame Repository
und die extern gesicherte Wiederherstellungsdatei mit Schlüssel erforderlich.

[Anleitung](../README.md) · [Versionsverlauf](../CHANGELOG.md) ·
[Vorabversion 1.2.6-beta](RELEASE-1.2.6-beta.md)
