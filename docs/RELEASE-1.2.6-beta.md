# LoxBerry Host Backup 1.2.6-beta · 29.11.2026

**Historische Vorabversion.** Seit dem 10.12.2026 ist dieser Programmstand als [stabiles Release 1.2.6](RELEASE-1.2.6.md) verfügbar. Die folgenden Angaben beziehen sich auf den Stand vom 29.11.2026.

- **Live-Status für Vollbackups und inkrementelle Backups:** Ein dezenter Punkt zeigt neue Aktivität. Ein Balken erscheint, wenn der Umfang des aktuellen Arbeitsschritts feststeht. Es gibt keinen zusätzlichen Scan. 100 % eines Schritts ist noch kein abgeschlossenes Backup.
- **Integritätsprüfung:** Die Oberfläche unterscheidet zwischen neu gespeicherter Prüfbasis, bestandenem Vergleich, Abweichungen und Fehlern. Bei der lesenden Prüfung vorhandener Linux-Sicherungen führen zulässige Spezialdateien nicht mehr pauschal zu einem Importfehler. Das ist kein Wiederherstellungstest.
- **Prüfbericht:** Im Live-Status direkt öffnen oder nach Rückfrage nur den angezeigten Bericht löschen. Backup, Prüfsummenbasis, Protokolle und persönliche Restore-Testeinträge bleiben erhalten.
- **Bedienung:** Dateien, Vorschau und Prüfaktionen führen direkt zur passenden Ansicht. Der letzte Fehlerhinweis lässt sich quittieren, ohne Originalprotokolle zu löschen. Monatsendtermine, die Zuordnung der Restore-Vorschau und die Statusanzeige wurden korrigiert.

**Installation:** In der LoxBerry-Pluginverwaltung für Host Backup Vorabversionen zulassen und nach Updates suchen. Über die bestehende Installation aktualisieren; keine vorherige Deinstallation. Das Plugin meldet intern **1.2.6**. Wer auch den letzten manuellen 1.2.5-Teststand verwendet, bekommt damit eine höhere Versionsnummer. Ohne zugelassene Vorabversionen bleibt 1.2.5 das angebotene stabile Release.

[Pre-Release auf GitHub](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.6-beta) · [Installations-ZIP](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.6-beta/LoxBerryHostBackup_1.2.6.zip) · [Alle Änderungen](../CHANGELOG.md)

Die Programmlogik entspricht dem getesteten Entwicklungsstand `eeaf759`. Der [zugehörige Prüflauf](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/46261686201) umfasst echte Linux- und SMB-Sicherungen, Wiederherstellung in der Testumgebung, Browser- und Paketprüfungen. Das Release-Paket wird am Tag erneut gebaut und geprüft; der öffentliche Download wird vor Aktivierung des Vorabkanals kontrolliert.
