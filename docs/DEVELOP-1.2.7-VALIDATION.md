# Host Backup 1.2.7 im Test

**Stand 24.12.2026** · Stable 1.2.6 · Pre-Release 1.2.7-beta

Die
[aktualisierte Beta](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/tag/v1.2.7-beta)
enthält die Korrekturen des getesteten Programmstands `1311e22`.
Das Installationspaket und die erste Beta haben die interne Version `1.2.7`.

Die erste Beta (`8204786`) dient nur als Vergleich für die Regressionstests.
Die Tests laden dafür die ursprüngliche GitHub-Datei mit der ID `933022616`
und prüfen die SHA-256-Summe
`f1dbaedd17c861628660f7f0db061423979975089dbe8f17f979e623da684276`.
Das [geprüfte Installationspaket](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/releases/download/v1.2.7-beta/LoxBerryHostBackup_1.2.7.zip)
hat die SHA-256-Summe
`fa896b81c0eba5da91f7ccfe4825437ecfa5fabe98c15149389f4868b68a7dba`.
[Systemtests](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51564453484)
und [Update über die erste Beta](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51567785684)
wurden vor der Umschaltung erfolgreich abgeschlossen.

## In der aktualisierten Beta behobene Fehler der ersten Beta

- **Falsches Ziel nach erneutem Speichern.** Bei gleichem Pfad kann die
  bisherige Registrierung durch die eines fremden Datenträgers ersetzt werden.
  Bei einem Zielkonflikt die Einstellungen unverändert lassen, Freigabe und
  Marker prüfen und das ursprüngliche Ziel wieder verbinden. Die Korrektur
  überprüft den gespeicherten Marker und die Mount-Identität vor dem Speichern.
  Ein ausdrücklich gewählter anderer Zielpfad bleibt möglich.
- **Diagnoseprotokolle.** Die erste Beta ignorierte beim Speichern beide Änderungen
  am Schalter. Der korrigierte Aufruf übernimmt die Auswahl. Neue Installationen
  und alte Konfigurationen ohne Einstellung lassen flüchtige Diagnoseprotokolle
  standardmässig weg. Eine ausdrücklich aktivierte Einstellung bleibt beim
  Update erhalten und lässt sich wieder abschalten. Die Regel gilt für bekannte
  LoxBerry-Diagnosebereiche. Dauerhafte Protokolle wie `log/system/plugininstall.log`
  und Konfigurationsdaten bleiben geschützt.
- **Importgrenze.** Beim Speichern einer anderen Einstellung setzt das
  ursprüngliche ZIP eine individuell konfigurierte Importgrenze von
  beispielsweise 1024 MiB auf 65536 MiB zurück. Der Teststand behält die
  bestehende Grenze bei.
- **Verdeckte Freigabe in der Auswahlliste.** Eine übergeordnete Einbindung
  kann eine darunter aufgeführte Freigabe unerreichbar machen. Die korrigierte
  Anzeige prüft die sichtbaren übergeordneten Mounts, unabhängig von der
  Reihenfolge der Einträge.

## Automatische Prüfungen

| GitHub-Job | Was der Job prüft |
| --- | --- |
| `build` | Python-, Shell-, Perl- und Browser-Tests, echte Linux- und CIFS-Sicherungen, Restic, Restore, Paketinhalt und Berechtigungen |
| `upgrades` | Originalpakete 1.0.0, 1.2.0, 1.2.4, 1.2.5 und 1.2.6 jeweils direkt auf Beta und Testpaket. Installationsskripte, Konfiguration, Zielmarker, Zeitplan und bestehende Daten. Separater Test mit aktivierten Diagnoseprotokollen und ein Docker-Stopp mit Prozessabbruch |
| `outages` | Je zehn Durchgänge mit archivierter Beta und aktuellem Backend. Echte SMB-, autofs- und ext4-Mounts, wechselnde Kennungen, ältere und neue Archive samt Wiederherstellung, falsche Freigabe, Schreibschutz, falscher Marker, voller Datenträger, Verbindungsabbruch beim Schreiben und Gerätewechsel |
| `vm` | [QEMU-Test](../tests/vm/README.md) mit den installierten Paketen. Der Gast bleibt während zehn Samba-Neustarts aktiv. Eine weitere Sicherung wird mitten im Schreibvorgang abgebrochen. Die Wiederherstellung beider vollständigen Sicherungen erfolgt nach einem Neustart auf einer separaten virtuellen Platte |

Die Tests für die archivierte Beta prüfen bei den drei bekannten Speicherfehlern,
dass der Fehler wirklich auftritt. Das Testpaket muss sich in denselben Situationen
korrekt verhalten. Die archivierte Beta ist ausschliesslich für diese Vergleiche bestimmt.
Der Schritt zum Hochladen eines Release-Pakets setzt die erfolgreiche Ausführung
von Build und Systemtests voraus. Ein Push auf `develop` löst keine Veröffentlichung aus.

## Frühere Meldungen und zugehörige Regressionstests

Für jeden Eintrag steht hier ein exemplarischer Test aus der Testsuite.
GitHub überprüft auch, dass diese Tests im Quellcode weiterhin vorhanden sind.
[Issue 1](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/issues/1)
betrifft die Bedienung und Hintergrundaufträge.
[Issue 3](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/issues/3)
beschreibt die wechselnde autofs-Kennung. Issue 2 war eine Berechtigungsprüfung
ohne beschriebenen Pluginfehler.

| Gemeldeter oder abgeprüfter Fall | Automatisierter Test |
| --- | --- |
| #3, autofs 0:57 auf 0:40 mit CIFS 0:60 | `test_target_mount.test_visible_layer_is_selected_by_id_in_either_order` |
| Alte autofs-Registrierung einmalig übernehmen | `test_target_registration.test_matching_automount_migrates_once_and_pins_the_actual_source` |
| Kein Überschreiben einer zwischenzeitlich geänderten Konfiguration | `test_target_registration.test_concurrent_new_target_is_not_overwritten_by_stale_migration` |
| Individuelles Importlimit beim Speichern beibehalten | `test_target_resave.test_retention_save_preserves_custom_import_limit` |
| Neue Freigabe trotz kopiertem Marker ablehnen | `test_target_resave.test_other_share_with_copied_marker_is_still_rejected` |
| Lokale Platte ausgetauscht | `test_target_resave.test_replaced_local_device_is_rejected` |
| Auch die siebte NAS-Freigabe anzeigen | `test_target_picker.test_all_active_shares_including_the_seventh_are_offered_once` |
| Verdeckte SMB-Freigabe ausblenden | `test_target_picker.test_overmounted_parent_hides_only_its_old_children` |
| Fehlende Inode-Angabe auf CIFS | `test_preflight_cifs.test_real_cifs_unknown_inodes_allow_portable_full_preflight` |
| Echte Inode-Erschöpfung blockiert | `test_preflight_cifs.test_known_exhausted_inodes_still_block_with_successful_portable_probe` |
| Leeres oder unlesbares Backup-Verzeichnis unterscheiden | `test_backup_list_availability.test_open_error_is_distinct_from_valid_empty` |
| Kein erfundener freier Platz | `test_web_notice_encoding.test_target_notice_unknown_free_space_is_not_zero` |
| #1, abgebrochene Exporte neu starten | `test_web_notice_encoding.test_interrupted_export_can_retry_and_finished_trio_can_be_downloaded` |
| #1, temporäre Dateien bei Exportfehlern bereinigen | `test_runtime_safety.test_export_errexit_cleans_only_temporary_files_and_preserves_status` |
| #1, Hintergrundauftrag verständlich melden | `test_web_notice_encoding.test_background_start_returns_readable_notice_not_internal_key` |
| #1, Ersteinrichtung und Reihenfolge | `test_quick_guide.test_save_precedes_preview_and_automatic_schedule_uses_saved_settings` |
| Geschützter Download trotz fehlender Leserechte des Webbenutzers | `test_download_behavior.test_root_only_export_can_be_streamed_without_making_it_web_readable` |
| Installationsrechte und Cron-Verknüpfung | `test_install_hooks.test_real_backend_install_with_loxberry_cron_symlink` |
| Container-Mounts mit gelöschten Pfaden | `test_live_source_integration.test_real_deleted_bind_root_stays_selected_and_readable` |
| cgroup-Namensräume | `test_source_selection.test_cgroup_namespace_parent_roots_preserve_identity_and_excluded_scope` |
| Unicode und nicht UTF-8-kodierte Pfade | `test_live_source_integration.test_real_unicode_whitespace_and_non_utf8_bind_root_roundtrip` |
| Ausgewähltes Volume verschwindet | `test_live_source_integration.test_selected_volume_unmount_is_rejected` |
| Docker-Status unbekannt oder null | `test_docker_preflight.test_probe_states_count_only_successful_valid_inventory` |
| Fehler im Docker-Inventar verdeckt keinen Kopierfehler | `test_docker_manifest.test_optional_inventory_does_not_hide_copy_failure_and_recovery` |
| Fehlender Container und ausstehender Wiederanlauf | `test_docker_recovery.test_mixed_missing_and_failed_start_preserves_actual_pending_recovery` |
| Dienstestopp schlägt fehl | `test_systemd_stop_safety.test_failed_instance_stop_aborts_before_docker_and_recovers_all_stopped_native_services` |
| Watchdog während Kopie und Prüfung | `test_watchdog_coordination.test_guard_survives_stop_pipeline_through_copy_and_source_verification` |
| Manueller Stopp und Hinweis zum Neustart | `test_watchdog_preflight.test_manual_stop_is_green_and_explains_manual_restart` |
| Konkurrierende Aufträge und Sperren | `test_preflight_concurrency.test_busy_public_preflights_exit_before_permission_target_or_repository_work` |
| Diagnoseprotokolle ohne Auswahl ausgeschaltet | `test_settings_workflow.test_old_save_keeps_runtime_log_choice_and_defaults_old_installations` |
| Diagnoseprotokolle ausdrücklich an- und abwählen | `test_settings_workflow.test_explicit_runtime_log_selection_persists_boolean_and_source_scope` |
| RAMlog und zugehörige Bind-Mounts | `test_live_source_integration.test_gnu_tar_real_ramlog_and_paired_binds_roundtrip` |
| Rotation verdeckt keinen echten Datenverlust | `test_rsync_vanished_integration.test_real_rsync_unknown_file_among_known_logs_keeps_warning` |
| TAR-Fehler bei fehlenden dauerhaften Daten | `test_live_source_integration.test_gnu_tar_missing_persistent_data_is_not_accepted` |
| Monatsende und kurze Monate | `test_runtime_safety.test_month_end_cron_wakes_for_every_combination_and_guard_filters_extra_days` |
| Echter Fortschritt bei Voll- und inkrementeller Kopie | `test_backup_rsync_live.test_native_full_and_incremental_expose_real_fixed_list_counts` |
| Spezialdateien bei Inhaltsprüfung | `test_integrity_special_files.test_each_special_kind_is_recorded_and_verified_without_hashing_it` |
| Bericht löschen und Prüfbasis behalten | `test_integrity_progress.test_deleting_archive_report_keeps_reference_and_progress_for_next_check` |
| Bestätigte Fehler und ausstehender Wiederanlauf | `test_failure_acknowledgement.test_acknowledgement_survives_reads_without_changing_evidence_history_or_recovery` |
| Aufbewahrung schützt unvollständige Sicherungen | `test_maintenance.test_incomplete_backups_not_deleted_without_explicit_review` |
| Wiederherstellung nur mit passender Vorschau | `test_web_notice_encoding.test_only_reviewed_restore_fields_can_start` |
| Konfiguration beim Offline-Restore und Ausschlüsse | `test_recovery_workflow.test_real_tar_restores_saved_config_offline_and_preserves_saved_exclusions` |
| Portable inkrementelle Sicherung, Wiederherstellung und Aufbewahrung | `test_repository.test_real_selection_metadata_incremental_restore_and_retention` |

## Grenzen und letzte Freigabeprüfung

Der Ausfalltest isoliert den Kopiervorgang mit einer vorgegebenen Quellliste.
Die VM verwendet Debian 12 mit echten Installationsskripten, einem LoxBerry-
Verzeichnisbaum und Testdaten. Wenn das System CIFS zuerst meldet, stellt der
Test die frühere autofs-Zuordnung mit gemessenen Werten nach. Das Protokoll
weist diese Variante aus. Browser- und Dienstetests verwenden auch Testdaten.

Zusätzlich bestanden auf dem Programmstand `1311e22` der
[reguläre Prüflauf](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426580)
und der [Praxistest mit DietPi, LoxBerry und Ubuntu](https://github.com/herdan75/LoxBerry-Plugin-HostBackup/actions/runs/51556426567).
Die Ubuntu-Server-VM startete zweimal neu. Die LoxBerry-VM lief dabei durch.
Nach der Wiederverbindung wurden unter anderem die Zielprüfung, die Übernahme
der Einstellungen und die Wiederherstellung beider portablen Vollsicherungen
auf einem separaten virtuellen Datenträger geprüft.

Die konkrete USB-Platte, die Docker-Konfiguration des Anwenders und die
Bootfähigkeit der wiederhergestellten Installation sind separat zu prüfen.
Für den Starttest den [Wiederherstellungsplan](DR-TESTPLAN.md) verwenden.
