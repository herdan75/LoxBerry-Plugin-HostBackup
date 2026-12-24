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

## Update über die erste 1.2.7-beta

Beide Betas melden intern `1.2.7`. Die erste Beta erhält deshalb kein
automatisches Update auf die korrigierte Fassung. In diesem Fall das
[aktualisierte ZIP](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.7-beta/LoxBerryHostBackup_1.2.7.zip)
manuell über die bestehende Installation einspielen. Das ZIP nicht entpacken.
Die Datei mit der Endung `.fixture` ist ausschliesslich für Regressionstests bestimmt.

SHA-256 des aktuellen ZIPs

`fa896b81c0eba5da91f7ccfe4825437ecfa5fabe98c15149389f4868b68a7dba`

## Update von 1.2.6

1. Laufende Aufgaben abschliessen lassen und die Einstellungen exportieren.
   Für Host Backup in der Pluginverwaltung automatische Updates inklusive
   Vorabversionen wählen. Vorhandene Sicherungen und Markerdatei beibehalten.
2. Nach dem Update bei erreichbarer Freigabe **Nächstes Backup prüfen** wählen. Erneutes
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
Die [Vorabversion](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.7-beta) ist für den
automatischen Vorabkanal freigegeben. Der reguläre Kanal bleibt auf 1.2.6.
Ein Wechsel zurück zum regulären Kanal löst kein automatisches Downgrade aus.

## Prüfnachweis

Der [reguläre Prüflauf](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426580)
und der [Praxistest](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426567)
prüften den Programmstand `1311e22`. Bei zwei Neustarts der Ubuntu-Server-VM
lief die DietPi-/LoxBerry-VM durch. Beide Vollsicherungen wurden auf einem
separaten virtuellen Datenträger wiederhergestellt. Die konkrete Hardware
und der Start des wiederhergestellten Systems bleiben separat zu prüfen.

[Prüfumfang und frühere Befunde](DEVELOP-1.2.7-VALIDATION.md) ·
[Anleitung](../README.md) · [Versionsverlauf](../CHANGELOG.md)
