# LoxBerry Host Backup 1.2.7-beta · 24.12.2026

Diese Vorabversion korrigiert die Zielprüfung bei automatisch eingebundenen
SMB-Freigaben. In [Issue #3](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/issues/3)
brach die Vorprüfung nach einem Neustart des SMB-Servers mit
`Backup target device identity changed.` ab, obwohl dieselbe Freigabe wieder
erreichbar war.

## Änderungen gegenüber dem ersten Beta-Paket

- Beim Speichern am gleichen Zielpfad bleiben die bestehende Zuordnung und
  die Markerdatei bei einer abweichenden Freigabe geschützt.
- Flüchtige Diagnoseprotokolle werden nur auf Wunsch gesichert. Der Schalter
  speichert beide Zustände. Eine vorhandene Auswahl bleibt erhalten.
- Ein individuelles Importlimit bleibt beim Speichern erhalten.
- Die Zielauswahl blendet verdeckte Freigaben aus.

Die interne Versionsnummer bleibt `1.2.7`. Wer die erste Beta verwendet,
kann die Pakete anhand der SHA-256-Prüfsumme auf der
[Release-Seite](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.7-beta)
unterscheiden. Ausschliesslich `LoxBerryHostBackup_1.2.7.zip` installieren.
Die Datei mit der Endung `.fixture` enthält die erste Beta für Regressionstests.

## Update von 1.2.6

1. Laufende Aufgaben abschliessen lassen und die Einstellungen exportieren.
   Das Update über die bestehende Installation ausführen. Die vorhandenen
   Sicherungen und die Markerdatei am Ziel beibehalten.
2. Bei erreichbarer Freigabe **Nächstes Backup prüfen** wählen. Erneutes
   Speichern der Einstellungen ist für die Übernahme nicht erforderlich.
3. Ein manuelles Backup durchführen und den neuen Sicherungsstand auf der
   vorgesehenen Freigabe kontrollieren. Nach einer erneuten Einbindung der
   Freigabe die Vorprüfung wiederholen.

Wenn die Prüfung weiterhin fehlschlägt, zuerst die SMB-Freigabe, die
`autofs`-Zuordnung und die vorhandene Markerdatei kontrollieren. Die Markerdatei
beibehalten und das ursprüngliche Ziel wieder verbinden.

## So erkennt das Plugin die Freigabe

Beim Öffnen des Verzeichnisses löst Host Backup die automatische Einbindung
aus. Die Mount-ID des geöffneten Verzeichnisses zeigt, welches Dateisystem
Linux für den Zugriff verwendet. So kann das Plugin die SMB-Quelle auch dann
ermitteln, wenn `autofs` und CIFS am selben Pfad eingetragen sind.

Hat 1.2.6 die `autofs`-Map als Quelle gespeichert, übernimmt Host Backup die
aktive CIFS-/SMB3-Freigabe nur bei passendem Mountpoint, gleicher Map und
übereinstimmendem Marker. Danach wird die konkrete Freigabe geprüft. Fehlt
der Daten-Mount, bricht die Prüfung ab, damit das Backup nicht versehentlich
in einem lokalen Verzeichnis landet.

Eine bei der erneuten Einbindung geänderte Gerätekennung (`MAJ:MIN`) führt
bei dynamischen Zielen auch mit alten Einstellungen zu keinem Fehlalarm mehr.
Die Geräteprüfung für lokale Datenträger bleibt bestehen.

Bei der LoxBerry-Standardmap muss die SMB-Quelle zudem zum Server und zur
Freigabe im Pfad unter `/media/smb` passen. Kann das Plugin eine alte
`autofs`-Zuordnung nicht eindeutig einer SMB-Freigabe zuordnen, bleibt die
Konfiguration unverändert. Andere frühere `autofs`-Ziele erst nach Kontrolle
des eingebundenen Datenträgers neu registrieren.

## NAS-Zielauswahl

Die Zielauswahl zeigt auch die siebte und weitere aktive Netzwerkfreigaben.
Bereits eingebundene SMB-Ziele unter `/media/smb/<Server>/<Freigabe>` sind
auch dann sichtbar, wenn die Speicherliste von LoxBerry sie nicht enthält.
Der freie Speicher wird für das gespeicherte Ziel geprüft. Dadurch muss die
Oberfläche nicht für jeden Vorschlag eine NAS-Abfrage starten. Bei einer noch
inaktiven Freigabe kann der Zielpfad weiterhin direkt eingegeben werden.

## Paket und Updatekanäle

Die LoxBerry-Pluginverwaltung erhält die numerische Version `1.2.7`.
Das Paket zum Tag `v1.2.7-beta` heisst `LoxBerryHostBackup_1.2.7.zip`.
Die [Vorabversion](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.7-beta) ist für manuelle Tests verfügbar.
Beide LoxBerry-Updatekanäle bleiben bis zur ausdrücklichen Freigabe auf
1.2.6. Bereits installierte Betaversionen werden nicht zurückgesetzt.

## Prüfnachweis

Der [reguläre Prüflauf](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426580)
und der [Praxistest](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426567)
prüften den Programmstand `1311e22`. Bei zwei Neustarts der Ubuntu-Server-VM
lief die DietPi-/LoxBerry-VM durch. Beide Vollsicherungen wurden auf einem
separaten virtuellen Datenträger wiederhergestellt. Die konkrete Hardware
und der Start des wiederhergestellten Systems bleiben separat zu prüfen.

[Prüfumfang und frühere Befunde](DEVELOP-1.2.7-VALIDATION.md) ·
[Anleitung](../README.md) · [Versionsverlauf](../CHANGELOG.md)
