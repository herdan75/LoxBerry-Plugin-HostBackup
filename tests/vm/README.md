# VM-Test für Host Backup

Der GitHub-Job `vm` prüft zwei Upgrade-Pfade ab 1.2.6. Mit zwei Argumenten installiert `run.sh` die archivierte 1.2.7-beta. Mit einem dritten Argument installiert es stattdessen die im selben Job aus `develop` erzeugte `candidate.zip`. Das Skript prüft die SHA-256-Werte beider historischen ZIP-Dateien und protokolliert die Prüfsumme des aktuellen Testpakets. Es lädt keine Version über den LoxBerry-Updatekanal und veröffentlicht nichts.

## Prüfablauf

1. Ein Ubuntu-24.04-Container ohne externes Netz startet Samba und QEMU. Als Freigabe dient ein neu angelegtes ext4-Dateisystem. Die Gast-VM startet mit einem Debian-12-Kernel und dessen initramfs. Die beiden Docker-Basisimages sind per Digest festgelegt. Die Pakete für den Imagebau stammen aus den signaturgeprüften Distributionsquellen.
2. Der Gast installiert 1.2.6 mit den Paket-Hooks im LoxBerry-Verzeichnisbaum, verbindet die Freigabe über eine direkte autofs-Map und CIFS und erstellt ein portables Vollbackup. Grosse Betriebssystemverzeichnisse und das Testlabor sind ausgeschlossen. Die Testdaten überschreiten die normalen Mindestwerte für Dateigrösse und Anzahl.
3. Der Test trennt die Mounts, stoppt Samba und prüft, dass das Ziel unbrauchbar ist und kein Marker auf dem lokalen Verzeichnis entsteht. Nach dem Neustart von Samba und autofs müssen beide Gerätenummern gewechselt haben. Die VM läuft dabei weiter.
4. Wenn 1.2.6 die autofs-Schicht registriert hat, muss die Vorprüfung genau den gemeldeten Identitätsfehler liefern. Falls `findmnt` zuerst CIFS erkennt, verifiziert der Test zunächst die korrekte Vorprüfung. Anschliessend setzt er die drei historischen autofs-Felder mit den tatsächlich gemessenen Werten ein und erwartet die Ablehnung wegen der abweichenden Quelle. Das Protokoll unterscheidet beide Fälle.
5. Nach dem Upgrade muss die alte Konfiguration vor dem ersten Zielzugriff bytegleich vorliegen. Anschliessend darf die Migration nur Quelle, Typ und Gerätenummer ändern. Marker, Pfad und übrige Einstellungen müssen nach allen zehn Verbindungszyklen übereinstimmen.
6. Nach einem zweiten erfolgreichen Backup beendet der Server den QEMU-Prozess während des dritten Schreibvorgangs. Der Test prüft die tatsächlich auf Samba sichtbare Teilgrösse vor und nach dem Stromausfall. Nach erneutem Booten muss die Vorprüfung die unvollständige Sicherung ablehnen.
7. Die installierte Kommandozeilenanwendung führt zwei Offline-Wiederherstellungen auf einer separaten virtuellen ext4-Platte aus. Der Test vergleicht die Prüfsummen aller Testdateien beider Sicherungsstände sowie Hardlink, Symlink, ACL und erweitertes Attribut.

## Protokolldateien und Konfiguration

Beide Sicherungsstände enthalten einen eigenen Eintrag in `/opt/loxberry/log/system/plugininstall.log`. Nach jeder Wiederherstellung prüft der Test diesen Inhalt, die bytegleiche Wiederherstellung der damaligen Konfiguration und den unveränderten Zustand der aktiven Konfiguration.

Die flüchtige Datei `/opt/loxberry/log/plugins/sample/volatile.log` muss bei der Wiederherstellung von 1.2.6 und der archivierten Beta fehlen. Im Durchlauf mit `develop` schaltet der Test die Laufzeitprotokolle nach der Migration über `loxberryhostbackup-sudo save-config` ein. Die wiederhergestellte Datei muss genau den Inhalt des zweiten Sicherungsstands tragen.

## Grenzen

Die VM enthält Debian mit dem LoxBerry-Verzeichnisbaum und der Benutzerkennung für die echten Installationsskripte. Eine vollständige DietPi-/LoxBerry-Installation, die Weboberfläche und eine physische USB-Festplatte gehören nicht zu diesem Job. Der Ausfall betrifft den Samba-Dienst und die Automounts. Ein kompletter Neustart des Ubuntu-Hosts wird damit nicht nachgestellt. Der Stromausfall betrifft den Gast. Die Test-Wiederherstellung prüft die ausgewählten Daten und keine Bootfähigkeit des wiederhergestellten Systems.

Das Startskript benötigt einen kurzlebigen x86-64-Runner mit Docker, Root-Rechten und Loop-Mounts. Nur die beiden temporären Verzeichnisse für virtuelle Platten und Freigabe werden an den Testcontainer weitergereicht. Wenn verfügbar, erhält QEMU Zugriff auf KVM. Andernfalls wird Softwareemulation verwendet.
