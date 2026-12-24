# Praxistest mit DietPi, LoxBerry und Ubuntu

Der [GitHub-Workflow](../../.github/workflows/practice-hostbackup.yml) startet
auf einem kurzlebigen Ubuntu-Runner zwei eigenständige KVM-Maschinen. Jeder
Gast hat einen eigenen Kernel und startet mit systemd. Nur der Ubuntu-Gast
mit dem Samba-Dienst wird während des Backup-Tests neu gestartet. Der
GitHub-Runner und die LoxBerry-VM laufen dabei durch. Der Test prüft keine
physische USB-Platte, keine Docker-Konfiguration des Anwenders und keinen
Neustart des Rechners, auf dem beide virtuellen Maschinen laufen.

## Testaufbau

- Auf dem offiziellen DietPi-Image für x86-64 durchläuft der Gast die
  Erstinstallation. Der offizielle Installer verwendet das Git-Tag 4.0.1.7.1
  von LoxBerry. Das Skript kontrolliert die Commit-ID dieses Tags.
  Nach dem Boot müssen LoxBerry, Apache und autofs aktiv sein.
- Die LoxBerry-Pluginverwaltung installiert das geprüfte Original-ZIP
  von 1.2.6. Beim Update verwendet sie das ZIP aus dem getesteten Commit.
  Die Konfiguration muss das Update vor der ersten Zielprüfung bytegleich
  überstehen. Der Test verwendet die unveränderte LoxBerry-Map
  `/opt/loxberry/system/autofs/auto.smb`.
- Ubuntu Server 24.04 stellt die Freigabe `LoxBerryBackup` über eine
  separate ext4-Platte bereit. Die VM kennt nur die Testdaten. Jeder
  Durchlauf erzeugt neue Zugangsdaten. SSH und SMB sind auf dem Runner
  ausschliesslich über die Loopback-Adresse erreichbar.
- Beide portablen Vollsicherungen umfassen auch LoxBerry und die
  Betriebssystemdateien. Das Testlabor, das Restore-Ziel und ausgewählte
  wechselnde Systemdaten sind ausgeschlossen. Die zusätzlichen Ausschlüsse
  stehen in [exercise.sh](exercise.sh).

## Auswertung

1. Vor dem ersten Neustart protokolliert der Test die vom Plugin tatsächlich
   gespeicherte Zielidentität, die Boot-IDs und die UUID des ext4-Datenträgers.
2. Nach dem ersten Ubuntu-Neustart muss die UUID gleich und die Boot-ID des
   Servers neu sein. Die Boot-ID des Clients darf sich nicht ändern. Der
   SMB-Dienst kann schon antworten, während der CIFS-Client noch keine Daten
   lesen kann. Nur für Zugriffsfehler hat der Test eine begrenzte Wartezeit.
   Abweichender Dateiinhalt oder ein falscher Marker beenden den Test.
3. Der erste Versuch mit 1.2.6 zeigt das Verhalten nach der automatischen
   Wiederverbindung. Bleibt die Vorprüfung erfolgreich, löst der Test
   separat eine echte Neueinbindung über autofs aus. Der Test weist diese
   Fälle getrennt aus und ändert die gespeicherten Kennungen nicht.
4. Nach der Aktualisierung müssen Zielprüfung und Vorprüfung erfolgreich
   sein. Bei der Migration dürfen sich nur die SMB-Quelle, der Dateisystemtyp
   und die flüchtige Gerätenummer ändern. Anschliessend folgen die zweite
   Sicherung und ein weiterer Neustart des Ubuntu-Gasts.
5. Auf einem dritten virtuellen Datenträger stellt die installierte
   Kommandozeilenanwendung beide Sicherungen in getrennten Verzeichnissen
   wieder her. Der Test prüft die SHA-256-Werte beider Archive, die Inhalte
   der Testdateien, Links, ACLs, erweiterte Attribute, die jeweilige
   Plugin-Konfiguration und das standardmässige Weglassen flüchtiger
   Diagnoseprotokolle. Ein Boot des wiederhergestellten Systems ist nicht
   Bestandteil dieses Tests.

Ein grüner Lauf erfordert alle Prüfschritte. Bei einem Fehler in der
Installation findet keine erfolgreiche Bewertung des Backups statt.
Paketquellen und Netzzugänge müssen für die Ersteinrichtung verfügbar sein.
Die Prüfsummen der Basisimages und des Installationsskripts sind festgelegt.
Der Workflow hat nur Leserechte im Repository, lädt keine Datenträger oder
Backups hoch und ändert keine Release- oder Updatekanäle.
