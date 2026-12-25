/* Kept outside Perl heredocs: browser syntax and escaping are tested directly. */
(function (root) {
  'use strict';
  function normalizeLogForDisplay(value) {
    return String(value || '').replace(/\r\n?/g, '\n').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  }
  function controlState(controls) {
    var items = Array.from(controls || []);
    if (!items.length) return '';
    if (items[0].type === 'radio') return (items.find(function (item) { return item.checked; }) || {}).value || '';
    if (items[0].type === 'checkbox') {
      if (items.length === 1 && !/^(stop_targets|schedule_weekdays|schedule_monthdays|schedule_months)$/.test(items[0].name)) return items[0].checked ? '1' : '0';
      return items.filter(function (item) { return item.checked; }).map(function (item) { return item.value; }).sort().join('\u001f');
    }
    return items[0].value || '';
  }
  function validStopTargetName(type, name) {
    if (typeof name !== 'string') return false;
    // The final lookahead also rejects trailing newlines (unlike JavaScript $).
    if (type === 'docker') return /^[A-Za-z0-9][A-Za-z0-9_.-]*(?![\s\S])/.test(name);
    return type === 'systemd' && name.length <= 255 &&
      /^[A-Za-z0-9_:.\\-]+(?:@[A-Za-z0-9_:.@\\-]+)?\.service(?![\s\S])/.test(name);
  }
  function validStopTargetValue(value) {
    if (typeof value !== 'string') return false;
    var separator = value.indexOf(':');
    return separator > 0 && validStopTargetName(value.slice(0, separator), value.slice(separator + 1));
  }
  function stopTargetSelection(values, targets) {
    var identities = new Map();
    if (!Array.isArray(values) || values.some(function (value) { return !validStopTargetValue(value); })) throw new Error('invalid-stop-targets');
    targets.forEach(function (target) {
      if (!target || !validStopTargetValue(target.value) || identities.has(target.value)) throw new Error('invalid-stop-targets');
      identities.set(target.value, target.value);
    });
    targets.forEach(function (target) {
      if (target.aliases === undefined) return;
      if (!target.value.startsWith('systemd:') || !Array.isArray(target.aliases)) throw new Error('invalid-stop-targets');
      var seen = new Set();
      target.aliases.forEach(function (alias) {
        if (!validStopTargetName('systemd', alias) || seen.has(alias)) throw new Error('invalid-stop-targets');
        seen.add(alias);
        var value = 'systemd:' + alias;
        if (identities.has(value) && identities.get(value) !== target.value) throw new Error('invalid-stop-targets');
        identities.set(value, target.value);
      });
    });
    var selected = Array.from(new Set(values.map(function (value) { return identities.get(value) || value; })));
    return { selected: selected, missing: selected.filter(function (value) { return !identities.has(value); }) };
  }
  function validateSettings(values, repository) {
    if (values.metadata_mode === 'portable-archive' && values.backup_mode === 'snapshot') {
      if (values.create_export_after_backup === '1') return 'Für portable Sicherungsstände den automatischen tar.gz-Export ausdrücklich deaktivieren. Repository-Stände teilen Datenblöcke und sind keine einzelnen Exportarchive.';
      if (!repository || repository.target_matches !== true || repository.available !== true || repository.initialized !== true || repository.key_confirmed !== true) return 'Portable Sicherungsstände benötigen ein geprüftes Repository am gespeicherten Backup-Ziel und die bestätigte Aufbewahrung der Wiederherstellungsdatei. Ziel und Root-Freigabe zuerst mit Vollbackup speichern; unter Sicherungsverfahren die „Einrichtung für platzsparende Sicherungsstände“ abschliessen und den Status prüfen. Danach diese Sicherungsart erneut wählen.';
    }
    if (values.schedule_enabled === '1') {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.schedule_time || '')) return 'Bitte eine gültige Startzeit wählen.';
      if (values.schedule_mode === 'weekly' && !values.schedule_weekdays) return 'Für den wöchentlichen Zeitplan mindestens einen Wochentag wählen.';
      if (values.schedule_mode === 'monthly' && (!values.schedule_monthdays || !values.schedule_months)) return 'Für den monatlichen Zeitplan mindestens einen Tag und einen Monat wählen.';
    }
    return '';
  }
  function updateDirty(initial, changed, name, value, now) {
    if (!Object.prototype.hasOwnProperty.call(initial, name)) initial[name] = value;
    if (initial[name] === value) delete changed[name];
    else if (!changed[name] || changed[name].value !== value) changed[name] = { value: value, at: now };
    return changed;
  }
  function logViewport(scrollTop, clientHeight, scrollHeight) { return scrollHeight - scrollTop - clientHeight < 40; }
  function phaseLabel(phase) { return ({
    retention: 'Aufbewahrung prüfen und alte Backups bereinigen', selecting_sources: 'Ausgewählte Datenquellen erfassen',
    checking_sources: 'Quellen und Dienstzustand nach dem Kopieren prüfen', calculating_size: 'Sicherungsgrösse und Dateianzahl ermitteln',
    verifying: 'Gesicherte Daten prüfen', baseline_created: 'Prüfsummen erstellt', verified: 'Vergleich bestanden', changed: 'Abweichungen gefunden',
    copying: 'Daten kopieren', queued: 'Wartet auf den Start', launched: 'Vorgang gestartet', initializing: 'Sicherung vorbereiten',
    preflight: 'Voraussetzungen prüfen', pre_hook: 'Skript vor dem Backup ausführen', post_hook: 'Skript nach dem Backup ausführen',
    stopping_services: 'Ausgewählte Dienste und Container anhalten', restarting_services: 'Zuvor gestoppte Dienste und Container wieder starten',
    validating: 'Abschlussprüfung durchführen', recording_integrity: 'Prüfsummen für spätere Vergleiche speichern',
    archiving: 'Exportarchiv erstellen', inspecting: 'Sicherungsdateien prüfen', extracting: 'Archiv entpacken',
    planning: 'Wiederherstellung vorbereiten', preparing: 'Wiederherstellung vorbereiten', restoring: 'Dateien wiederherstellen',
    failed: 'Vorgang fehlgeschlagen', complete: 'Abgeschlossen', stopped: 'Vorgang gestoppt',
    process_missing: 'Vorgangsprozess nicht mehr erreichbar', preflight_error: 'Vorprüfung fehlgeschlagen',
    preflight_warning: 'Vorprüfung erfordert eine Bestätigung', busy: 'Durch einen anderen Vorgang blockiert',
    cleanup_failed: 'Abschluss oder Wiederanlauf von Diensten fehlgeschlagen', launch_failed: 'Vorgang konnte nicht gestartet werden',
    export_failed: 'Zusätzlicher Export fehlgeschlagen', target_unavailable: 'Backup-Ziel nicht erreichbar',
    recovery_missing_containers: 'Frühere Container sind nicht mehr vorhanden',
    recovered_after_interruption: 'Dienst-Wiederanlauf nach Unterbrechung abgeschlossen'
  })[phase] || phase; }
  function taskStateLabel(state) { return ({running:'läuft',starting:'startet',queued:'wartet',finished:'abgeschlossen',failed:'fehlgeschlagen',cleanup_failed:'fehlgeschlagen; Wiederanlauf unvollständig',stopped:'gestoppt',interrupted:'unterbrochen',stale:'ohne neue Ausgabe',error:'Status nicht verfügbar'})[state] || String(state || ''); }
  function natural(value) { return Number.isSafeInteger(value) && value >= 0; }
  function freshBackupSample(stamp, now) { return natural(stamp) && natural(now) && stamp <= now && now - stamp <= 30; }
  // Only the *current* output line can describe this work step. In particular
  // never resurrect a completed rsync/list check from earlier in the log tail.
  function backupMeasurement(content, phase, now, mtime) {
    if (!natural(now) || (phase !== 'copying' && phase !== 'selecting_sources')) return null;
    var text = String(content || ''), cut = Math.max(0, text.length - 32768), tail = text.slice(cut).trimEnd();
    var start = Math.max(tail.lastIndexOf('\n'), tail.lastIndexOf('\r')) + 1;
    if ((!start && cut && !/[\r\n]/.test(text[cut-1])) || tail.length - start > 4096) return null;
    var line = tail.slice(start);
    if (line.startsWith('HOSTBACKUP_PROGRESS ')) {
      try {
        var v = JSON.parse(line.slice(20));
        if (!v || v.schema_version !== 1 || v.kind !== 'backup' || v.phase !== phase ||
            !natural(v.done) || !natural(v.updated_at) || v.updated_at > now) return null;
        var metrics = phase === 'selecting_sources' ? ['source_entries'] : ['archive_bytes','repository_entries','repository_bytes'];
        if (!metrics.includes(v.metric) || (v.total !== null &&
            (v.metric !== 'repository_entries' || !natural(v.total) || v.done > v.total))) return null;
        return {metric:v.metric, done:v.done, total:v.total, updated_at:v.updated_at};
      } catch (ignore) { return null; }
    }
    if (phase !== 'copying' || !natural(mtime) || mtime > now) return null;
    // Match a complete LC_ALL=C rsync report, including --human-readable.
    // Its byte percentage can refer to one file. Only the settled to-chk
    // counters measure progress through the file list, including skipped data.
    var rsync = /^[ \t]*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?[kKMGTPE]?[ \t]+(?:100|[1-9]?\d)%[ \t]+\d+(?:\.\d+)?[kKMGTPE]?B\/s[ \t]+\d+:[0-5]\d:[0-5]\d[ \t]+\(xfr#\d+, to-chk=(\d+)\/(\d+)\)$/.exec(line);
    if (!rsync) return null;
    var left = Number(rsync[1]), total = Number(rsync[2]);
    return natural(left) && natural(total) && total > 0 && left <= total ?
      {metric:'rsync_entries', done:total-left, total:total, updated_at:mtime} : null;
  }
  function backupProgressUpdate(previous, task, data, content) {
    if (typeof task !== 'string' || !task.startsWith('backup-') || !data || data.task !== task || data.state !== 'running' || !natural(data.now)) return null;
    var phase = typeof data.phase === 'string' ? data.phase : '', sameTask = previous && previous.task === task;
    var samePhase = sameTask && previous.phase === phase, prior = samePhase && previous.lastMeasurement;
    var sample = backupMeasurement(content, phase, data.now, data.mtime), hadSample = !!sample, advanced = false;
    if (sample && prior && sample.metric === prior.metric) {
      if (sample.updated_at < prior.updated_at || sample.done < prior.done || sample.total !== prior.total) sample = null;
      else if (sample.done === prior.done) sample = prior; // Unchanged counters never renew freshness on a poll.
      else advanced = true;
    } else if (sample) {
      // The repository checks the frozen list first, then processes payload.
      if (prior && (sample.updated_at < prior.updated_at || (prior.metric === 'repository_bytes' && sample.metric === 'repository_entries'))) sample = null;
      else advanced = sample.done > 0;
    }
    var fresh = !!sample && freshBackupSample(sample.updated_at, data.now);
    var logChanged = sameTask && natural(previous.size) && natural(data.size) && data.size > previous.size &&
      natural(previous.mtime) && data.mtime >= previous.mtime;
    var phaseChanged = sameTask && previous.phase && phase && !samePhase;
    return { task:task, phase:phase, size:data.size, mtime:data.mtime, measurement:sample,
      lastMeasurement:sample || prior || null, fresh:fresh,
      activity:hadSample ? fresh && advanced : !!(freshBackupSample(data.mtime, data.now) && (logChanged || phaseChanged)) };
  }
  function integrityProgress(content, now) {
    var text = normalizeLogForDisplay(content), start = Math.max(0, text.length - 32768);
    if (start > 0 && text[start - 1] !== '\n') { var newline = text.indexOf('\n', start); if (newline < 0) return null; start = newline + 1; }
    var lines = text.slice(start).split('\n');
    for (var index = lines.length - 1; index >= 0; index--) {
      var line = lines[index];
      if (!line.startsWith('HOSTBACKUP_PROGRESS ') || line.length > 4096) continue;
      try {
        var value = JSON.parse(line.slice(20));
        if (!value || Array.isArray(value) || value.schema_version !== 1 || value.kind !== 'integrity' ||
            typeof value.phase !== 'string' || ['structure','reading','comparing','repository'].indexOf(value.phase) < 0) continue;
        if (!['updated_at','entries_checked','files_checked','bytes_read'].every(function (key) { return Number.isSafeInteger(value[key]) && value[key] >= 0; })) continue;
        if (value.files_checked > value.entries_checked) continue;
        if (value.bytes_total !== null && (!Number.isSafeInteger(value.bytes_total) || value.bytes_total < value.bytes_read)) continue;
        if (!Number.isFinite(now) || value.updated_at > now + 60) continue;
        return value;
      } catch (ignore) { /* A bounded log tail can start/end in a partial record. */ }
    }
    return null;
  }
  function integrityProgressUpdate(previous, candidate, now) {
    var fields = ['updated_at','phase','entries_checked','files_checked','bytes_read','bytes_total'];
    var phases = {structure:0,reading:1,repository:1,comparing:2};
    var backwards = previous && candidate && (candidate.updated_at < previous.updated_at ||
      candidate.entries_checked < previous.entries_checked || candidate.files_checked < previous.files_checked ||
      candidate.bytes_read < previous.bytes_read || phases[candidate.phase] < phases[previous.phase]);
    var changed = !!candidate && !backwards && (!previous || fields.some(function (key) { return previous[key] !== candidate[key]; }));
    var progress = changed ? candidate : previous || null;
    return { progress: progress, changed: changed, fresh: !!progress && now >= progress.updated_at && now - progress.updated_at <= 30 };
  }
  function validReportBackupId(value) {
    return typeof value === 'string' && value.length <= 255 && value.indexOf('..') < 0 &&
      /^[A-Za-z0-9_-][A-Za-z0-9._-]*(?![\s\S])/.test(value);
  }
  function integrityOutcome(state, phase) {
    if (state === 'finished') {
      if (phase === 'baseline_created') return { tone: 'info', title: 'Prüfsummen erfolgreich erstellt – Vergleichsbasis gespeichert', text: 'Die Dateien wurden gelesen und ihre Prüfsummen gespeichert. Es gab noch keinen früheren Vergleichsstand. Eine erneute Prüfung vergleicht die Dateien mit dieser Basis; ein Restore-Test wurde nicht durchgeführt.' };
      if (phase === 'verified' || phase === 'ok') return { tone: 'ok', title: 'Integritätsprüfung bestanden', text: 'Für den geprüften Umfang wurden keine Abweichungen gemeldet. Umfang und Details stehen im Prüfbericht. Dies ersetzt keinen Wiederherstellungstest.' };
      return { tone: 'info', title: 'Prüfvorgang abgeschlossen', text: 'Bitte das Ergebnis im Prüfbericht dieses Backups ansehen. Der Abschluss allein bestätigt noch keinen erfolgreichen Inhaltsvergleich.' };
    }
    if (state === 'failed' && phase === 'changed') return { tone: 'warning', title: 'Abweichungen von der Vergleichsbasis gefunden', text: 'Die Prüfung konnte die Übereinstimmung nicht bestätigen. Im Prüfbericht stehen die betroffenen Dateien oder Metadaten. Die Vergleichsbasis wurde nicht ersetzt. Bitte die Details prüfen; eine Abweichung beweist nicht allein beschädigte Dateiinhalte.' };
    if (/^(failed|cleanup_failed|error|interrupted|stopped)$/.test(state)) return { tone: 'error', title: state === 'stopped' ? 'Integritätsprüfung abgebrochen' : 'Integritätsprüfung nicht erfolgreich abgeschlossen', text: 'Die Integrität wurde nicht bestätigt. Bitte die Fehlermeldung im Protokoll prüfen. Ein bereits vorhandener Prüfbericht kann von einem früheren Lauf stammen; das Prüfdatum beachten.' };
    return null;
  }
  function containerIssueMessages(issues) {
    if (!Array.isArray(issues)) return [];
    return issues.slice(0, 100).filter(function (issue) {
      return issue && typeof issue.id === 'string' && /^[a-f0-9]{12,64}(?![\s\S])/.test(issue.id) &&
        typeof issue.state === 'string' && /^(running|missing|unavailable)(?![\s\S])/.test(issue.state);
    }).map(function (issue) {
      var name = validStopTargetName('docker', issue.name) ? issue.name : issue.id;
      var when = ({ before_copy: 'vor dem Kopieren', after_copy: 'nach dem Kopieren' })[issue.stage] || 'im Sicherungsablauf';
      var messages = {
        running: {
          title: 'Container „' + name + '“ wurde unerwartet wieder gestartet',
          short: name + ' — läuft trotz Backup-Stopp wieder',
          explanation: 'Bei der Kontrolle ' + when + ' lief der für dieses Backup gestoppte Container wieder. Die Konsistenz der Sicherung konnte deshalb nicht bestätigt werden.',
          advice: 'Mögliche Auslöser sind eine automatische Überwachung, eine andere Containerverwaltung oder ein manueller Start; der genaue Auslöser ist nicht bekannt. Bitte die Anwendung über ihre eigene Oberfläche pausieren bzw. ihren Wartungsmodus verwenden, falls vorhanden. Erneut prüfen und sichern, dabei keine Updates oder Neustarts ausführen. Nach dem Backup die pausierte Anwendung wieder freigeben.'
        },
        missing: {
          title: 'Container „' + name + '“ ist unter seiner ursprünglichen ID nicht mehr vorhanden',
          short: name + ' — ursprünglicher Container nicht mehr vorhanden',
          explanation: 'Bei der Kontrolle ' + when + ' war der zuvor gestoppte Container unter seiner ursprünglichen ID nicht mehr vorhanden. Eine Neuerstellung ist möglich, aber damit nicht nachgewiesen. Ein Ersatzcontainer wurde nicht automatisch ausgewählt.',
          advice: 'Bitte in der zugehörigen Anwendung oder Containerverwaltung prüfen, ob ein Update oder eine automatische Neuerstellung erfolgt ist. Diese Vorgänge für die Sicherungszeit pausieren; danach die Stoppauswahl kontrollieren, erneut prüfen und sichern.'
        },
        unavailable: {
          title: 'Docker-Zustand von „' + name + '“ konnte nicht geprüft werden',
          short: name + ' — Docker-Zustand nicht ermittelbar',
          explanation: 'Die Kontrolle ' + when + ' konnte den gestoppten Zustand nicht bestätigen. Dies ist kein Nachweis für einen Neustart oder eine Löschung.',
          advice: 'Bitte prüfen, ob Docker erreichbar ist und die Containerübersicht geladen werden kann. Nach Behebung des Problems erneut prüfen und sichern. Bleibt der Fehler bestehen, das vollständige Backup-Log zur Diagnose verwenden.'
        }
      };
      return Object.assign({ id: issue.id }, messages[issue.state]);
    });
  }
  function metadataLabel(mode) { return ({ 'native-strict': 'Linux-Dateisicherung', 'portable-archive': 'Portable Sicherung', 'network-compatible': 'Dateisicherung mit reduzierten Metadaten', 'fake-super': 'Metadaten in Dateiattributen speichern' })[mode] || String(mode || 'Unbekannt'); }
  function backupModeLabel(mode) { return ({ full: 'Vollbackup', snapshot: 'Platzsparende Sicherungsstände' })[mode] || String(mode || 'Unbekannt'); }
  function advancedMetadata(mode) { return mode === 'network-compatible' || mode === 'fake-super'; }
  function sourceSelection(value) {
    var selection = typeof value === 'string' ? JSON.parse(value) : value;
    if (!selection || !/^(local|legacy)$/.test(selection.policy) || !selection.overrides || Array.isArray(selection.overrides) || typeof selection.overrides !== 'object') throw new Error('Die gespeicherte Datenquellenauswahl ist ungültig. Bitte nicht überschreiben.');
    var overrides = Object.create(null);
    Object.keys(selection.overrides).sort().forEach(function (path) { if (typeof selection.overrides[path] !== 'boolean') throw new Error('Ungültige Datenquellen-Ausnahme.'); overrides[path] = selection.overrides[path]; });
    return { overrides: overrides, policy: selection.policy };
  }
  function sourceIncluded(selection, volume, volumes) {
    if (volume.path === '/') return true;
    if (volume.forced_excluded || !volume.selectable && volume.kind !== 'system' && volume.kind !== 'automount') return false;
    if (Object.prototype.hasOwnProperty.call(selection.overrides, volume.path)) return selection.overrides[volume.path] && volume.kind !== 'automount' && volume.kind !== 'system';
    var parents = (volumes || []).filter(function (item) { return item.path !== '/' && item.path !== volume.path && volume.path.indexOf(item.path + '/') === 0; }).sort(function (a, b) { return b.path.length - a.path.length; });
    var blocked = []; parents.some(function (parent) { if (sourceIncluded(selection, parent, volumes)) return true; blocked.push(parent); return false; });
    var ancestor = Object.keys(selection.overrides).filter(function (path) { return volume.path.indexOf(path + '/') === 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    // A known local USB mount may sit below an autofs container. Include that
    // mount, not the container or its network siblings, unless explicitly denied.
    var localAutomountChild = selection.policy === 'local' && volume.kind === 'local' && blocked.every(function (parent) { return parent.kind === 'automount'; }) && (!ancestor || selection.overrides[ancestor] !== false);
    if (parents.length && !sourceIncluded(selection, parents[0], volumes) && !localAutomountChild) return false;
    if (ancestor && selection.overrides[ancestor] === false) return false;
    return selection.policy === 'legacy' || volume.kind === 'local';
  }
  function sourceDisplayGroup(selection, volume) {
    // Group only the presentation; the selection calculation and controls are
    // identical in both lists. Deliberate exceptions must remain prominent.
    if (volume.path === '/' || volume.kind === 'unmounted' || Object.prototype.hasOwnProperty.call(selection.overrides, volume.path)) return 'primary';
    var technicalLog = ['/opt/loxberry/log/plugins', '/opt/loxberry/log/ramlog', '/opt/loxberry/log/system_tmpfs'].indexOf(volume.path) !== -1;
    return volume.kind === 'system' || volume.kind === 'automount' || volume.fstype === 'overlay' || technicalLog ? 'technical' : 'primary';
  }
  function sourceNotices(notices, errors) {
    // This exact compatibility notice is already covered by the policy note.
    // Never hide errors or other notices (especially missing selected mounts).
    var legacyNotice = 'Bestehende Konfiguration: bisheriger Sicherungsumfang bleibt erhalten. Fuer einen begrenzten Umfang lokale Quellen waehlen und Netzfreigaben einzeln aktivieren.';
    var allSourcesNotice = 'Alle eingebundenen Quellen: Auch Netzfreigaben werden mitgesichert. Fuer einen begrenzten Umfang lokale Laufwerke waehlen und Netzfreigaben einzeln aktivieren.';
    return (notices || []).filter(function (notice) { return notice !== legacyNotice && notice !== allSourcesNotice; }).concat(errors || []);
  }
  var core = { normalizeLogForDisplay: normalizeLogForDisplay, controlState: controlState, validStopTargetName: validStopTargetName, validStopTargetValue: validStopTargetValue, stopTargetSelection: stopTargetSelection, validateSettings: validateSettings, updateDirty: updateDirty, logViewport: logViewport, phaseLabel: phaseLabel, integrityProgress: integrityProgress, integrityProgressUpdate: integrityProgressUpdate, integrityOutcome: integrityOutcome, validReportBackupId: validReportBackupId, containerIssueMessages: containerIssueMessages, metadataLabel: metadataLabel, backupModeLabel: backupModeLabel, advancedMetadata: advancedMetadata, sourceSelection: sourceSelection, sourceIncluded: sourceIncluded, sourceDisplayGroup: sourceDisplayGroup, sourceNotices: sourceNotices };
  core.backupProgressUpdate = backupProgressUpdate;
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  if (!root.document) return;
  var document = root.document;
  var app = document.getElementById('hostbackup-app');
  if (!app || !root.fetch || !root.FormData) return; // Native forms remain usable.
  var initial = {}, changed = {}, pendingDraft = app.dataset.pendingSettings === '1';
  var currentTask = (document.getElementById('task-monitor') || {}).dataset.activeTask || '';
  var integrityRecords = new Map(), reducedMotion = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var backupRecords = new Map(), taskSelectionEpoch = 0, backupSampleExpiry;
  var userSelectedTask = false, taskInFlight = false, overviewInFlight = false, followLog = true, finalTask = '';
  var overviewEpoch = 0, overviewRefreshPending = false;
  var csrfRefresh = null, busyForms = new WeakSet(), busyCount = 0, pendingImport = false, intentionalNavigation = false;
  var reportDownloadUrl = null;
  var displayedVerification = null, deletingReports = new Set(), deletedReports = new Set();
  var liveReportRequest = null;
  var viewOpeners = Object.create(null), reportSequence = 0, backupListSequence = 0;
  // An explicit action may reveal its result, but a slow response must never
  // scroll someone away from a newer action, keyboard navigation or reading.
  var navigationEpoch = 0;
  ['pointerdown', 'click', 'keydown', 'wheel', 'touchstart', 'input', 'submit'].forEach(function (name) {
    document.addEventListener(name, function (event) { if (event.isTrusted) ++navigationEpoch; }, { capture: true, passive: true });
  });
  function navigation(opener) { return { epoch: navigationEpoch, opener: opener || document.activeElement }; }
  function mayReveal(intent) { return !intent || intent.epoch === navigationEpoch; }
  var sourceVolumes = [], sourceLoading = false;
  var stopTargetsLoading = false;
  var repositoryState = null, repositoryLoading = false, repositoryWriting = false, repositoryStatusTarget = null;
  var labels = {
    backup_root: 'Backup-Verzeichnis', keep_backups: 'Anzahl Backups behalten', metadata_mode: 'Sicherungsverfahren', backup_mode: 'Sicherungsart',
    schedule_enabled: 'Automatische Backups', schedule_mode: 'Zeitplan', schedule_time: 'Startzeit', schedule_weekdays: 'Wochentage',
    schedule_monthdays: 'Monatstage', schedule_months: 'Monate', pre_backup_hook: 'Skript vor dem Backup', post_backup_hook: 'Skript nach dem Backup',
    rsync_extra_excludes: 'Zusätzliche Ausschlüsse', root_permission_ack: 'Root-Freigabe', mail_notify_enabled: 'Mailbenachrichtigung',
    mail_notify_to: 'Mailadresse', mail_notify_success: 'Mail bei Erfolg', mail_notify_failure: 'Mail bei Fehler', mail_notify_stopped: 'Mail bei Abbruch',
    mail_notify_restore: 'Mail bei Restore', stop_targets: 'Zu stoppende Dienste/Container', create_export_after_backup: 'Export nach dem Backup',
    retention_mode: 'Aufbewahrungsart', keep_daily: 'Tagesstände', keep_weekly: 'Wochenstände', keep_monthly: 'Monatsstände',
    source_selection_json: 'Laufwerke und Netzfreigaben',
    include_runtime_logs: 'Flüchtige LoxBerry-Diagnoseprotokolle mitsichern',
    log_retention_days: 'Log-Aufbewahrung', quarantine_retention_days: 'Quarantäne-Aufbewahrung', integrity_enabled: 'Regelmässige Integritätsprüfung', integrity_interval_days: 'Prüfintervall'
  };
  function byId(id) { return document.getElementById(id); }
  function all(selector, target) { return Array.from((target || app).querySelectorAll(selector)); }
  function el(tag, text, className) { var node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; }
  function actionOf(form) { return (form.querySelector('[name="action"]') || {}).value || ''; }
  function settingsForm(form) { return form && (form.id === 'settings-save-form' || form.id === 'maintenance-settings-form'); }
  function tracked(item) { return settingsForm(item.form) && (item.name === 'source_selection_json' || !/^(hidden|submit|button|file)$/.test(item.type)); }
  function controls(name) { return all('#settings-save-form [name], #maintenance-settings-form [name]').filter(function (item) { return item.name === name && tracked(item); }); }
  function names() { return Array.from(new Set(all('#settings-save-form [name], #maintenance-settings-form [name]').filter(tracked).map(function (item) { return item.name; }))); }
  function states() { var result = {}; names().forEach(function (name) { result[name] = controlState(controls(name)); }); return result; }
  function capture(form) { names().forEach(function (name) { if (!form || controls(name).some(function (item) { return item.form === form; })) { initial[name] = controlState(controls(name)); delete changed[name]; } }); }
  function dirty() { return pendingDraft || Object.keys(changed).length > 0; }
  function readable(name, value) {
    if (uiCompact) {
      if (name === 'schedule_mode') return uiFrequency(value);
      if (name === 'schedule_months' && value.split('\u001f').includes('*')) return 'Alle Monate';
      if (name === 'schedule_weekdays' && value) return value.split('\u001f').map(function (day) {
        return ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][Number(day)] || day;
      }).join(', ');
      if (/^(schedule_enabled|create_export_after_backup|include_runtime_logs|root_permission_ack|mail_notify_(enabled|success|failure|stopped|restore)|integrity_enabled)$/.test(name)) {
        return value === '1' ? 'Ja' : 'Nein';
      }
      if (name === 'retention_mode') {
        var select = controls(name)[0];
        if (select && select.selectedOptions && select.selectedOptions.length) return select.selectedOptions[0].textContent;
      }
    }
    if (name === 'metadata_mode') return metadataLabel(value);
    if (name === 'backup_mode') return backupModeLabel(value);
    if (name === 'source_selection_json') { try { var selection = sourceSelection(value); return (selection.policy === 'legacy' ? 'Alle eingebundenen Laufwerke und Netzfreigaben' : 'Lokale Laufwerke; Netzfreigaben einzeln (empfohlen)') + ' · ' + Object.keys(selection.overrides).length + ' gespeicherte Ausnahmen'; } catch (ignore) { return 'Ungültige Auswahl – bitte prüfen'; } }
    if (/hook$/.test(name)) return value ? 'Eingetragen' : 'Leer';
    if (name === 'rsync_extra_excludes') return value.split(/\r?\n/).filter(function (line) { return line.trim(); }).length + ' Einträge';
    if (name === 'stop_targets') return (value ? value.split('\u001f').length : 0) + ' Ziele ausgewählt';
    return value.replace(/\u001f/g, ', ').slice(0, 120) || 'Keine Auswahl / leer';
  }
  function renderDirty() {
    var popup = byId('settings-change-popup'), list = byId('settings-change-list');
    if (!popup || !list) return;
    list.replaceChildren();
    Object.keys(changed).forEach(function (name) {
      var item = el('li'), copy = el('span'), time = el('time', changed[name].at.toLocaleTimeString(uiCompact ? 'de-CH' : undefined));
      copy.append(el('strong', labels[name] || name), el('small', readable(name, changed[name].value)));
      time.dateTime = changed[name].at.toISOString(); item.append(copy, time); list.append(item);
    });
    if (pendingDraft) list.append(el('li', 'Nicht gespeicherte Eingaben aus dem vorherigen Versuch. Bitte prüfen und erneut speichern.'));
    popup.classList.toggle('is-visible', dirty()); popup.setAttribute('aria-hidden', dirty() ? 'false' : 'true');
    if (uiNav) {
      var settingsLink = uiNav.querySelector('a[href="#backup-settings"]');
      settingsLink.classList.toggle('hb-dirty', dirty());
      settingsLink.setAttribute('aria-label', dirty() && uiCompact ? 'Einstellungen – ungespeicherte Änderungen' : 'Einstellungen');
    }
    byId('settings-change-title').textContent = 'Ungespeicherte Änderungen' + (Object.keys(changed).length ? ' (' + Object.keys(changed).length + ')' : '');
  }
  function onSettingChange(event) {
    if (/^(restore_destination|restore_volume_map)$/.test(event.target.name) && event.target.closest('.restore-start-form')) {
      resetRestorePreview(event.target.form);
      return;
    }
    if (event.target.hasAttribute('data-source-policy') || event.target.hasAttribute('data-source-path')) {
      var input = byId('source-selection-json');
      try {
        var selection = sourceSelection(input.value);
        if (event.target.hasAttribute('data-source-policy')) selection.policy = event.target.value;
        else selection.overrides[event.target.dataset.sourcePath] = event.target.checked;
        input.value = JSON.stringify(sourceSelection(selection));
        updateDirty(initial, changed, input.name, input.value, new Date()); renderSources(); renderDirty(); clearPreflight();
        if (event.target.dataset.sourcePath) focusSourceChoice(event.target.dataset.sourcePath);
      } catch (error) { feedback(error.message, 'error'); }
      return;
    }
    if (!settingsForm(event.target.form) || !event.target.name || event.target.type === 'hidden') return;
    updateDirty(initial, changed, event.target.name, controlState(controls(event.target.name)), new Date());
    updateSchedule(); if (event.target.name === 'metadata_mode') updateMetadataSelection(); renderDirty(); clearPreflight();
  }
  function updateMetadataSelection() {
    var panel = byId('metadata-advanced'), summary = byId('metadata-advanced-selection');
    var mode = controlState(controls('metadata_mode'));
    if (panel && advancedMetadata(mode)) panel.open = true;
    if (summary) summary.textContent = advancedMetadata(mode) ? '· ' + metadataLabel(mode) + ' ausgewählt' : '';
    var repositoryPanel = byId('portable-repository-panel');
    if (repositoryPanel) {
      repositoryPanel.hidden = mode !== 'portable-archive';
      // Readiness is needed even with the setup disclosure closed. This never
      // initializes a repository or changes the user's saved configuration.
      if (!repositoryPanel.hidden && !repositoryState) loadRepositoryStatus();
    }
  }
  function renderRepositoryStatus(errorMessage) {
    var panel = byId('portable-repository-panel'), status = byId('repository-status'); if (!panel || !status) return;
    var data = repositoryState, usable = !!(data && data.available === true && panel.dataset.configLoaded === '1');
    status.textContent = errorMessage || (repositoryLoading ? 'Repository-Status wird gelesen…' : !data ? 'Status noch nicht geladen. Es wird nichts automatisch eingerichtet.' : !data.available ? 'Portable Sicherungsstände sind mit dieser Installation oder diesem Ziel noch nicht verfügbar. Vollarchive und bestehende Sicherungen bleiben unverändert.' : !data.initialized ? 'Am gespeicherten Ziel ist noch kein Repository eingerichtet.' : data.key_confirmed ? 'Repository eingerichtet; sichere Aufbewahrung der Wiederherstellungsdatei bestätigt.' : data.key_exported ? 'Wiederherstellungsdatei wurde zum Download bereitgestellt. Jetzt ausserhalb dieses LoxBerry sicher aufbewahren und anschliessend bestätigen.' : 'Repository eingerichtet. Die Wiederherstellungsdatei muss noch heruntergeladen und sicher aufbewahrt werden.');
    status.setAttribute('aria-busy', repositoryLoading || repositoryWriting ? 'true' : 'false');
    byId('repository-status-refresh').disabled = repositoryLoading || repositoryWriting;
    [['repository-init-form', usable && !data.initialized], ['repository-key-export-form', usable && data.initialized], ['repository-confirm-key-form', usable && data.initialized && data.key_exported && !data.key_confirmed]].forEach(function (item) {
      Array.from(byId(item[0]).elements).filter(function (control) { return control.matches('button[type="submit"],input[type="checkbox"]'); }).forEach(function (control) { control.disabled = repositoryLoading || repositoryWriting || !item[1]; });
    });
  }
  async function loadRepositoryStatus() {
    if (!byId('repository-status') || repositoryLoading || repositoryWriting) return;
    var savedTarget = initial.backup_root;
    repositoryLoading = true; renderRepositoryStatus();
    try { var data = await request('repository-status'); repositoryState = savedTarget === initial.backup_root ? data : null; repositoryStatusTarget = repositoryState ? savedTarget : null; }
    catch (error) { repositoryState = null; repositoryLoading = false; renderRepositoryStatus('Repository-Status momentan nicht verfügbar. Bitte später erneut prüfen. Es wird nichts automatisch eingerichtet.'); return; }
    finally { repositoryLoading = false; }
    renderRepositoryStatus();
  }
  function repositoryForSettings() {
    if (!repositoryState || repositoryLoading || repositoryWriting) return null;
    return Object.assign({}, repositoryState, { target_matches: repositoryStatusTarget === initial.backup_root && controlState(controls('backup_root')) === initial.backup_root });
  }
  async function submitRepositoryForm(form, intent) {
    if (repositoryWriting || repositoryLoading || !requireSaved() || !form.reportValidity()) return;
    var action = actionOf(form);
    var keySaved = action === 'repository-confirm-key' && form.elements.namedItem('recovery_key_saved').checked;
    if (!repositoryState || repositoryState.available !== true) { feedback('Zuerst den Repository-Status erfolgreich prüfen.', 'warning', undefined, intent); return; }
    if (action === 'repository-init' && !root.confirm('Am gespeicherten Backup-Ziel einen verschlüsselten Speicher für portable Sicherungsstände einrichten? Bestehende Archive bleiben unverändert. Danach muss die Wiederherstellungsdatei ausserhalb dieses LoxBerry aufbewahrt werden.')) return;
    repositoryWriting = true; setBusy(form, true); renderRepositoryStatus();
    try {
      var token = await refreshCSRF();
      if (!requireSaved(intent)) return;
      var body = new URLSearchParams(new FormData(form)); body.set('csrf_token', token);
      if (action === 'repository-confirm-key') body.set('recovery_key_saved', keySaved ? '1' : '');
      var options = { method: 'POST', headers: { 'X-HostBackup-Request': '1', 'X-CSRF-Token': token }, body: body };
      if (action === 'repository-key-export') {
        var controller = new AbortController(), timer = root.setTimeout(function () { controller.abort(); }, 120000);
        try {
          var response = await root.fetch(url(action), Object.assign({ cache: 'no-store', credentials: 'same-origin', signal: controller.signal }, options));
          if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || '') || !/attachment/i.test(response.headers.get('Content-Disposition') || '')) throw new Error('Download fehlgeschlagen. Status prüfen und die Wiederherstellungsdatei erneut herunterladen.');
          // Never decode or render secret contents. Only the explicit download
          // receives the body; normal reports and diagnostics cannot reuse it.
          var blob = await response.blob();
          if (!blob.size || blob.size > 1048576) throw new Error('Wiederherstellungsdatei hat eine unerwartete Grösse.');
          var downloadUrl = URL.createObjectURL(blob), link = el('a'); link.href = downloadUrl; link.download = 'loxberryhostbackup-recovery-key.json'; link.hidden = true; document.body.append(link); link.click(); link.remove();
          root.setTimeout(function () { URL.revokeObjectURL(downloadUrl); }, 30000);
          feedback('Wiederherstellungsdatei zum Download bereitgestellt. Bitte ausserhalb dieses LoxBerry sicher aufbewahren und erst danach bestätigen.', 'ok');
        } finally { root.clearTimeout(timer); }
      } else {
        var result = await request(action, {}, Object.assign({ timeout: 120000 }, options));
        repositoryState = result.data || null; feedback(result.message || 'Repository-Aktion abgeschlossen. Status prüfen.', 'ok');
        if (action === 'repository-confirm-key') form.elements.namedItem('recovery_key_saved').checked = false;
      }
      focusView(byId('repository-status'), intent);
    } catch (error) { feedback(error.name === 'AbortError' ? 'Die Repository-Antwort dauert zu lange. Vor einem erneuten Versuch den Status prüfen.' : error.message, 'error', undefined, intent); }
    finally { repositoryWriting = false; setBusy(form, false); await loadRepositoryStatus(); }
  }
  // Presentation only: reuse the real CGI controls, validation and requests.
  // Native forms/anchors are unchanged when JavaScript or History is unavailable.
  var uiSections = ['operational-overview', 'backups', 'backup-settings', 'task-monitor'];
  var uiSection = uiSections[0], uiCompact = false, uiRestoring = false, uiHistoryReady = false;
  var uiNav, uiSwitch, uiLive, uiLiveLabel, uiLiveBar, uiActiveTask = '', uiDialog, uiResultHome, uiPreflight, uiPreflightHome;
  var uiInitialDetails = null, uiModalDepth = 0, uiChild = '';
  var uiHistoryId = 'hostbackup-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  function uiSectionOf(node) {
    if (!node) return null;
    if (node.closest('#restore-panel')) return 'backups';
    if (node.closest('.wizard-panel')) return 'operational-overview';
    return uiSections.find(function (id) { return byId(id).contains(node); }) || null;
  }
  function uiDetailsKey(details) {
    if (details.id) return 'id:' + details.id;
    var row = details.closest('#backup-list-body tr');
    if (row) {
      var input = row.querySelector('[name="backup_id"]');
      if (!input) return null;
      var type = details.className || 'details';
      return 'row:' + input.value + ':' + type + ':' + all('details', row).filter(function (d) { return (d.className || 'details') === type; }).indexOf(details);
    }
    // Technical details within the visible report are a separate Back step.
    // Include the report generation so no previous report's details are reused.
    if (details.closest('#operation-result')) return 'report:' + reportSequence + ':' + all('details', byId('operation-result')).indexOf(details);
    var section = uiSectionOf(details);
    if (!section) return null;
    var summary = details.querySelector(':scope > summary');
    if (!summary) return null;
    return section + ':' + (details.className || 'details') + ':' + summary.textContent.trim();
  }
  function uiSnapshot() {
    var row = app.querySelector('.hb-backup-details[open]'), rowDialog = uiCurrentRow();
    return { scope: uiHistoryId, step: uiStep, child: uiChild, row: row && uiDetailsKey(row), rowDepth: uiRowDepth,
      rowScroll: rowDialog ? rowDialog.scrollTop : 0, reportScroll: uiDialog && uiDialog.open ? uiDialog.scrollTop : 0,
      changes: !byId('settings-change-list').hidden, section: uiSection, modal: !!(uiDialog && uiDialog.open), modalDepth: uiModalDepth,
      help: all('.info-help.is-open .info-bubble[id]').map(function (bubble) { return bubble.id; }),
      details: all('details').map(function (d) { return [uiDetailsKey(d), d.open]; }).filter(function (e) { return e[0]; }),
      scroll: root.scrollY };
  }
  function uiRemember() {
    if (!uiCompact || !uiHistoryReady || uiRestoring) return;
    root.history.replaceState(Object.assign({}, root.history.state, { hostbackupUI: uiSnapshot() }), '', root.location.href);
  }
  function uiPush(previous, key) {
    if (!uiCompact || !uiHistoryReady || uiRestoring) return;
    root.history.replaceState(Object.assign({}, root.history.state, { hostbackupUI: previous }), '', root.location.href);
    uiStep = key || '';
    var destination = new URL(root.location.href);
    if (previous.section !== uiSection) destination.hash = uiSection;
    root.history.pushState(Object.assign({}, root.history.state, { hostbackupUI: uiSnapshot() }), '', destination.href);
  }
  function uiApplySection(section) {
    if (uiSections.indexOf(section) === -1) section = uiSections[0];
    uiSection = section;
    uiDashboardLayout();
    uiSections.forEach(function (id) { byId(id).hidden = uiCompact && id !== section; });
    var wizard = app.querySelector('.wizard-panel'); if (wizard) wizard.hidden = uiCompact && section !== uiSections[0];
    var restore = byId('restore-panel'); if (restore) restore.classList.toggle('hb-other-section', uiCompact && section !== 'backups');
    if (uiNav) all('a', uiNav).forEach(function (link) {
      if (uiCompact && link.hash === '#' + section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }
  function uiNavigate(section, record) {
    if (!uiCompact || !section || section === uiSection) return;
    var previous = uiSnapshot();
    if (section !== 'backups') {
      all('.hb-backup-details[open]').forEach(function (details) { details.open = false; });
      uiSyncRows(); uiRowDepth = 0;
    }
    uiApplySection(section);
    root.scrollTo(0, 0);
    if (record !== false) uiPush(previous);
  }
  function uiShowResult() {
    if (!uiCompact || !uiDialog || uiDialog.open || !byId('operation-result').childElementCount) return;
    var previous = uiSnapshot(), result = byId('operation-result');
    uiDialog.append(result); uiDialog.showModal(); uiModalDepth = 0;
    uiPush(previous);
  }
  function uiHideResult() {
    if (!uiDialog || !uiDialog.open) return;
    if (uiDialog.contains(byId('action-feedback'))) uiFeedbackDestination(null);
    uiDialog.close(); uiModalDepth = 0;
    uiSyncRows();
    uiResultHome.after(byId('operation-result'));
  }
  function uiCloseResultStep() {
    if (!uiCompact || !uiDialog || !uiDialog.open) return false;
    if (root.history.state && root.history.state.hostbackupUI && root.history.state.hostbackupUI.modal) root.history.go(-1 - uiModalDepth);
    else { setView('operation-result', false, true); }
    return true;
  }
  function uiRestore(event) {
    var state = event.state && event.state.hostbackupUI;
    if (!uiCompact || !state || uiSections.indexOf(state.section) === -1 || !Array.isArray(state.details)) return;
    // A native CGI navigation may reconstruct the page. Routes and disclosure
    // state can be restored then, but never reopen an old report payload.
    var sameDocument = state.scope === uiHistoryId;
    uiStep = state.step || '';
    uiRowDepth = Number.isInteger(state.rowDepth) ? Math.max(0, state.rowDepth) : 0;
    var reopenReport = sameDocument && state.modal;
    navigationEpoch += 1; uiRestoring = true;
    try {
      if (!reopenReport && uiDialog.open) { reportSequence += 1; setView('operation-result', false, true); }
      uiApplySection(state.section);
      var saved = new Map(state.details);
      all('details').forEach(function (details) {
        var key = uiDetailsKey(details);
        // Do not reopen a disclosure that the backend marked unavailable.
        if (key && saved.has(key) && !details.hidden && details.open !== saved.get(key)) details.open = saved.get(key);
      });
      if (!byId('backup-list-body').querySelector('.row-actions')) uiInitialDetails = saved;
      uiSyncRows();
      uiChangeList(!!state.changes && dirty());
      if (reopenReport && byId('operation-result').childElementCount) { setView('operation-result', true, false); uiShowResult(); uiModalDepth = Number.isInteger(state.modalDepth) ? Math.max(0, state.modalDepth) : 0; }
      var openHelp = new Set(sameDocument && Array.isArray(state.help) ? state.help : []);
      all('.info-help').forEach(function (help) {
        var bubble = help.querySelector('.info-bubble[id]'), info = help.querySelector('.info-button');
        if (!bubble || !info) return;
        var shown = openHelp.has(bubble.id); help.classList.toggle('is-open', shown); info.setAttribute('aria-expanded', shown ? 'true' : 'false');
        if (shown) positionInfoBubble(help);
      });
      var dialog = uiCurrentRow();
      if (dialog) dialog.scrollTop = state.rowScroll || 0;
      if (uiDialog.open) uiDialog.scrollTop = state.reportScroll || 0;
      if (sameDocument && state.recentFocus && uiSection === 'operational-overview') {
        var recent = all('.hb-recent-row').find(function (button) { return button.dataset.backupId === state.recentFocus; });
        if (recent) recent.focus({ preventScroll: true });
      }
      root.scrollTo(0, state.scroll || 0);
    } finally { uiRestoring = false; }
  }
  // The dialog hosts the original forms, including server-side disabled states.
  // Keep row identity and the native GET destinations intact across list refreshes.
  var uiRowDepth = 0, uiStep = '', uiFeedbackHome, uiInitialRowScroll = 0;
  function uiCurrentRow() { return app.querySelector('.hb-row-dialog[open]'); }
  function uiFeedbackDestination(dialog) {
    var message = byId('action-feedback');
    if (dialog) {
      if (message.parentNode !== dialog) dialog.insertBefore(message, dialog.querySelector('.row-actions, #operation-result'));
    } else if (uiFeedbackHome && message.closest('dialog')) uiFeedbackHome.after(message);
  }
  function uiSyncRows() {
    if (!uiCompact) return;
    all('.hb-backup-details').forEach(function (details) {
      var dialog = details.querySelector('.hb-row-dialog');
      var show = details.open && uiSection === 'backups';
      if (show && !dialog.open && !uiDialog.open) {
        dialog.showModal();
        dialog.scrollTop = 0;
      } else if (!show && dialog.open) {
        if (dialog.contains(byId('action-feedback'))) uiFeedbackDestination(null);
        dialog.close();
      }
    });
  }
  function uiBackIf(key) {
    var state = root.history.state && root.history.state.hostbackupUI;
    if (!uiCompact || !state || state.scope !== uiHistoryId || !key || key !== state.step) return false;
    root.history.back();
    return true;
  }
  function uiCloseRow(details) {
    var state = root.history.state && root.history.state.hostbackupUI;
    if (state && state.scope === uiHistoryId && state.row === uiDetailsKey(details)) {
      root.history.go(-1 - uiRowDepth);
    } else {
      details.open = false; uiSyncRows(); uiRemember();
    }
  }
  function uiDisclosureStep(previous, node, key) {
    if (uiDialog.open && uiDialog.contains(node)) uiModalDepth += 1;
    else if (node.closest('.hb-row-dialog')) uiRowDepth += 1;
    uiPush(previous, key);
  }
  function uiChangeList(open) {
    var button = byId('settings-change-toggle');
    byId('settings-change-list').hidden = !open;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
    button.textContent = open ? 'Details ausblenden' : 'Details anzeigen';
  }
  function uiFormatCell(cell, format) {
    var node = cell && cell.firstChild;
    if (!node || node.nodeType !== 3) return;
    var raw = node.textContent.trim(), value = format(raw);
    if (value && value !== raw) {
      var label = el('span', value, 'hb-cell-label');
      label.title = node.textContent;
      node.replaceWith(label);
    }
  }
  function uiEnhanceRows(target) {
    if (!uiHistoryReady || !uiCompact) return;
    all('#backup-list-body .row-actions', target).forEach(function (actions) {
      var row = actions.closest('tr'), id = row && row.querySelector('[name="backup_id"]');
      if (!id || actions.closest('.hb-backup-details')) return;
      var status = row.querySelector('[data-label="Status"]'), date = row.querySelector('[data-label="Fertiggestellt"]');
      uiFormatCell(status, function (state) {
        return ({complete: 'Abgeschlossen', complete_with_warnings: 'Mit Hinweisen', stopped: 'Gestoppt', failed: 'Fehlgeschlagen', interrupted: 'Unterbrochen'})[state];
      });
      uiFormatCell(date, uiDisplayDate);
      // A running backup must retain its direct link to progress.
      if (row.hasAttribute('data-live-backup')) return;
      var disclosure = el('details', undefined, 'hb-backup-details');
      var summary = el('summary', 'Details und Aktionen');
      summary.setAttribute('aria-haspopup', 'dialog');
      var dialog = el('dialog', undefined, 'hb-row-dialog');
      var header = el('div', undefined, 'hb-dialog-heading'), close = el('button', '×', 'hb-row-close');
      var name = 'Backup · ' + (date && date.textContent.trim() || id.value);
      dialog.setAttribute('aria-label', name);
      close.type = 'button'; close.dataset.role = 'none'; close.setAttribute('aria-label', 'Backup-Details schliessen');
      close.addEventListener('click', function () { uiCloseRow(disclosure); });
      dialog.addEventListener('cancel', function (event) {
        event.preventDefault();
        if (uiRowDepth) root.history.back(); else uiCloseRow(disclosure);
      });
      var info = ['ID ' + id.value];
      var health = status && status.querySelector('.backup-health');
      if (health) info.push(health.textContent.trim());
      ['Host', 'Grösse'].forEach(function (key) {
        var cell = row.querySelector('[data-label="' + key + '"]');
        if (cell && cell.textContent.trim()) info.push(cell.textContent.trim());
      });
      header.append(el('h3', name), close);
      actions.before(disclosure); disclosure.append(summary, dialog);
      dialog.append(header, el('p', info.join(' · '), 'hb-row-meta'), actions);
    });
    if (uiInitialDetails && byId('backup-list-body').querySelector('.hb-backup-details')) {
      all('#backup-list-body details').forEach(function (details) { var key = uiDetailsKey(details); if (uiInitialDetails.has(key) && !details.hidden) details.open = uiInitialDetails.get(key); });
      uiInitialDetails = null; uiSyncRows();
      if (uiCurrentRow()) uiCurrentRow().scrollTop = uiInitialRowScroll;
      uiInitialRowScroll = 0; uiRemember();
    }
  }
  function uiMeasureBar() {
    if (!uiCompact) return;
    var top = root.getComputedStyle(uiNav).position === 'fixed' ? 0 : uiNav.offsetHeight;
    app.style.setProperty('--hb-nav-height', top + 'px');
    app.style.setProperty('--hb-sticky-height', (top + uiLive.offsetHeight + 12) + 'px');
  }
  // Only return through browser history for a GET that originated in this
  // same tab and row. Bookmarks and links from other sites close in place.
  function uiRememberChild(form) {
    if (!uiCompact || !form.dataset.returnAnchor || !form.closest('.hb-row-dialog[open]')) return;
    var field = form.elements.browse_id || form.elements.restore_id;
    if (field) uiChildLink(form.dataset.returnAnchor, field.value);
  }
  function uiChildLink(child, id) {
    uiRemember();
    try {
      root.sessionStorage.setItem('hostbackup-child', JSON.stringify({ from: root.location.href.split('#')[0], child: child, id: id }));
    } catch (ignore) {}
  }
  function uiChildOrigin() {
    try {
      var previous = JSON.parse(root.sessionStorage.getItem('hostbackup-child'));
      root.sessionStorage.removeItem('hostbackup-child');
      if (entry && entry.type === 'back_forward' && root.history.state && root.history.state.hostbackupUI) {
        return root.history.state.hostbackupUI.child || '';
      }
      if (!previous || previous.from !== document.referrer || root.history.length < 2 || !entry || entry.type !== 'navigate') return '';
      var field = previous.child === 'backup-browser' ? 'browse_id' : 'restore_id';
      if (previous.child === root.location.hash.slice(1) && new URL(root.location.href).searchParams.get(field) === previous.id) return previous.child;
    } catch (ignore) {}
    return '';
  }
  function uiSettingsError(error, intent) {
    if (uiCompact && mayReveal(intent)) {
      uiNavigate('backup-settings');
      var values = states();
      var mode = values.metadata_mode === 'portable-archive' && values.backup_mode === 'snapshot';
      byId(mode ? 'hb-settings-mode' : 'hb-settings-schedule').open = true;
    }
    feedback(error, 'warning', undefined, intent);
  }
  function uiFrequency(mode) {
    return ({daily: 'Täglich', weekly: 'Wöchentlich', monthly: 'Monatlich'})[mode] || 'Aktiv';
  }
  function uiSetupSettings() {
    var form = byId('settings-save-form'), groups = [];
    // Retain the original cards, disabled guard, form owners and listeners.
    // Never clone fields: pending drafts and separately submitted controls
    // (repository, maintenance) must survive switching either way.
    function field(name) { return form.querySelector('[name="' + name + '"]'); }
    function selected(name) {
      var input = form.querySelector('[name="' + name + '"]:checked');
      return input ? input.value : '';
    }
    function group(id, title, members, describe) {
      var cards = members.map(function (name) { return field(name).closest('.schedule-card'); });
      var details = el('details', undefined, 'hb-settings-group'), summary = el('summary');
      details.id = 'hb-settings-' + id;
      details.open = id === 'target';
      var hint = el('span', undefined, 'hb-settings-hint');
      summary.append(el('span', title), hint);
      details.append(summary);
      groups.push({ details: details, cards: cards, refresh: function () { hint.textContent = describe(); } });
    }
    group('target', 'Backup-Ziel und Datenquellen', ['backup_root', 'source_selection_json'], function () {
      return field('backup_root').value.trim() || 'Noch kein Ziel gewählt';
    });
    group('mode', 'Sicherungsverfahren und Sicherungsart', ['metadata_mode', 'backup_mode'], function () {
      return metadataLabel(selected('metadata_mode')) + ' · ' + backupModeLabel(selected('backup_mode'));
    });
    group('schedule', 'Zeitplan', ['schedule_enabled'], function () {
      if (!field('schedule_enabled').checked) return 'Automatische Backups aus';
      return uiFrequency(selected('schedule_mode')) + ' · ' + (field('schedule_time').value || 'Startzeit fehlt');
    });
    group('scripts', 'Skripte und Ausschlüsse', ['pre_backup_hook'], function () {
      return field('include_runtime_logs').checked ? 'Flüchtige Diagnoseprotokolle eingeschlossen' : 'Flüchtige Diagnoseprotokolle ausgeschlossen';
    });
    group('options', 'Optionen und Freigaben', ['root_permission_ack'], function () {
      return field('root_permission_ack').checked ? 'Dienste, Mail und Wartung' : 'Root-Freigabe erforderlich';
    });
    function refresh(event) {
      if (uiCompact) groups.forEach(function (item) {
        if (item.details.contains(event.target)) item.refresh();
      });
    }
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);
    // Native form validation also runs for controls inside closed details.
    // Reveal each invalid control before the browser focuses the first one.
    form.addEventListener('invalid', function (event) {
      if (!uiCompact) return;
      uiNavigate('backup-settings');
      for (var node = event.target.parentElement; node && node !== form; node = node.parentElement) {
        if (node.tagName === 'DETAILS') node.open = true;
      }
    }, true);
    return function (compact) {
      groups.forEach(function (item) {
        var details = item.details;
        if (compact) {
          if (!details.parentNode) {
            item.cards[0].before(details);
            item.cards.forEach(function (card) { details.append(card); });
          }
          item.refresh();
        } else if (details.parentNode) {
          item.cards.forEach(function (card) { details.before(card); });
          details.remove();
        }
      });
    };
  }
  // The dashboard moves the existing form (including CGI flags and CSRF token).
  // Keep the native home and server-side disabled state for the classic layout.
  var uiDashboard, uiLastOverview, uiOverviewLost = false;
  function uiDashboardLayout() {
    if (!uiHistoryReady) return;
    if (!uiDashboard) {
      var actions = app.querySelector('.topbar-actions'), start = actions.querySelector('button[type="submit"]');
      var panel = el('div', undefined, 'hb-dashboard'), lead = el('div', undefined, 'hb-dashboard-lead');
      var title = el('h3', undefined, 'hb-dashboard-title'), note = el('p', undefined, 'hb-dashboard-note');
      var target = el('div', undefined, 'hb-dashboard-target'), heading = el('div', undefined, 'hb-target-heading');
      var badge = el('span', undefined, 'hb-target-state'), path = el('p', undefined, 'hb-target-path');
      var settings = el('button', 'Ziel und Einstellungen', 'hb-target-settings');
      settings.type = 'button'; settings.dataset.role = 'none';
      settings.addEventListener('click', function () {
        uiNavigate('backup-settings');
        var targetGroup = byId('hb-settings-target');
        targetGroup.open = true;
        targetGroup.querySelector('summary').focus({ preventScroll: true });
        uiRemember();
      });
      var capacity = el('div', undefined, 'hb-capacity'), meter = el('meter'), usage = el('span'), free = el('span');
      meter.max = 100; meter.setAttribute('aria-label', 'Belegung des gesamten Backup-Ziels');
      capacity.append(usage, free, meter); capacity.hidden = true;
      heading.append(el('strong', 'Backup-Ziel'), badge);
      target.append(heading, path, capacity, settings); lead.append(title, note); panel.append(lead, target);
      byId('overview-values').before(panel);
      var recent = el('section', undefined, 'hb-recent'), header = el('div', undefined, 'hb-recent-header');
      var showAll = el('button', 'Alle anzeigen'), rows = el('div');
      showAll.type = 'button'; showAll.dataset.role = 'none';
      showAll.addEventListener('click', function () { uiNavigate('backups'); });
      header.append(el('h3', 'Letzte Sicherungen'), showAll);
      recent.append(header, rows); recent.hidden = true;
      byId('overview-details').before(recent);
      uiDashboard = { panel: panel, lead: lead, title: title, note: note, path: path, badge: badge,
        capacity: capacity, meter: meter, usage: usage, free: free, recent: recent, rows: rows,
        home: actions.parentNode, actions: actions, start: start, disabled: start.disabled,
        preview: uiPreflight.querySelector('button') };
    }
    var home = uiCompact ? uiDashboard.lead : uiDashboard.home;
    if (uiDashboard.actions.parentNode !== home) home.append(uiDashboard.actions);
    uiDashboard.panel.hidden = !uiCompact;
    if (uiDashboard.compact !== uiCompact) {
      uiDashboard.compact = uiCompact;
      uiRenderOverviewValues();
    }
    uiRenderDashboard();
  }
  // Display the recorded LoxBerry wall clock, even in a different browser zone.
  function uiDisplayDate(value) {
    if (!uiCompact || !value) return value;
    return String(value).replace(/^(\d{4})-(\d{2})-(\d{2})[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/, function (_, y, m, d, time, zone) {
      return d + '.' + m + '.' + y + ' · ' + time + (zone === 'Z' ? ' UTC' : zone ? ' UTC' + zone : '');
    });
  }
  function uiCapacity(target) {
    var view = uiDashboard, used = target.used_bytes, total = target.total_bytes;
    var free = target.free_bytes;
    if (!Number.isFinite(free) && Number.isFinite(target.available_mb)) free = target.available_mb * 1048576;
    // Filesystems can reserve blocks. Neither free nor used is inferred from the other.
    var known = Number.isFinite(total) && total > 0 && Number.isFinite(used) && used >= 0 && used <= total;
    var percent = known ? 100 * (used / total) : 0;
    view.capacity.hidden = !target.configured || !target.readable;
    view.free.textContent = Number.isFinite(free) && free >= 0 ? byteLabel(free) + ' frei' : 'Freier Speicher unbekannt';
    view.meter.hidden = view.usage.hidden = !known;
    view.meter.value = percent;
    view.meter.classList.toggle('is-high', percent >= 90);
    view.usage.textContent = known ? percent.toLocaleString('de-CH', { maximumFractionDigits: 1 }) + ' % belegt' : '';
    view.meter.title = known ? byteLabel(used) + ' von ' + byteLabel(total) + ' belegt' : '';
  }
  async function uiOpenRecent(event) {
    var button = event.currentTarget, id = button.dataset.backupId, intent = navigation(button);
    if (button.hasAttribute('aria-busy') || backupListTargetWrites) return;
    var epoch = backupListTargetEpoch;
    button.setAttribute('aria-busy', 'true');
    // Get the current, server-authorised actions. A missing/deleted entry must
    // never open an old row, even when the list still shows cached data.
    var loaded = await fragment('backup-list', byId('backup-list-body'));
    button.removeAttribute('aria-busy');
    if (!mayReveal(intent) || !uiCompact || uiSection !== 'operational-overview' ||
        epoch !== backupListTargetEpoch || !button.isConnected || uiDashboard.recent.hidden) return;
    var matches = loaded && all('#backup-list-body .hb-backup-details').filter(function (details) {
      var input = details.querySelector('[name="backup_id"]');
      return input && input.value === id;
    });
    if (!matches || matches.length !== 1) {
      feedback(loaded ? 'Diese Sicherung ist nicht mehr verfügbar. Bitte prüfe die Backup-Liste.' :
        'Die Backup-Liste konnte nicht aktualisiert werden. Bitte versuche es erneut.', 'warning', undefined, intent);
      overview(); return;
    }
    // The shortcut represents one history step, including the section switch.
    var previous = uiSnapshot(), details = matches[0];
    previous.recentFocus = id;
    uiApplySection('backups'); details.open = true; uiRowDepth = 0;
    uiSyncRows(); uiPush(previous, uiDetailsKey(details));
  }
  function uiRecentBackups(data) {
    var view = uiDashboard, target = data.target || {};
    var recent = uiCompact && target.readable && target.configured && Array.isArray(data.recent_backups) ?
      data.recent_backups.filter(function (item) { return item && validReportBackupId(item.backup_id) &&
        (item.validation === 'ok' || item.validation === 'warning'); }).slice(0, 3) : [];
    view.recent.hidden = !recent.length;
    // Preserve focus across the regular overview poll.
    var key = JSON.stringify([target.path, recent]);
    if (key === view.recentKey) return;
    view.recentKey = key;
    view.rows.replaceChildren();
    recent.forEach(function (item) {
      var button = el('button', undefined, 'hb-recent-row');
      button.type = 'button'; button.dataset.role = 'none'; button.dataset.backupId = item.backup_id;
      button.setAttribute('aria-haspopup', 'dialog');
      var mode = item.mode === 'snapshot' ? 'Platzsparender Stand' : item.mode === 'full' ? 'Vollbackup' : 'Backup';
      var size = Number.isFinite(item.size_bytes) && item.size_bytes >= 0 ? ' · ' + byteLabel(item.size_bytes) : '';
      var name = el('strong', uiDisplayDate(item.finished_at) || item.backup_id);
      name.title = item.backup_id;
      var state = el('span', item.validation === 'warning' ? 'Mit Hinweisen' : 'Erfolgreich', 'hb-recent-state');
      state.dataset.result = item.validation;
      var arrow = el('span', '›', 'hb-recent-arrow'); arrow.setAttribute('aria-hidden', 'true');
      button.append(name, el('span', mode + size, 'hb-recent-info'), state, arrow);
      button.addEventListener('click', uiOpenRecent);
      view.rows.append(button);
    });
  }
  function uiSavedRetention(policy) {
    if (policy && policy.mode === 'count' && Number.isInteger(policy.count) && policy.count > 0)
      return policy.count + (policy.count === 1 ? ' Stand' : ' Stände');
    if (policy && policy.mode === 'gfs' && [policy.daily, policy.weekly, policy.monthly].every(function (v) { return Number.isInteger(v) && v >= 0; }))
      return policy.daily + ' täglich · ' + policy.weekly + ' wöchentlich · ' + policy.monthly + ' monatlich';
    return 'Unbekannt';
  }
  function appendOverviewValues(container, items, compact) {
    items.forEach(function (item) {
      var card = el('div', undefined, 'overview-item'), label = el('strong', item[0] + (compact ? '' : ': '), 'overview-label');
      var value = el('span', compact ? uiDisplayDate(item[1]) : String(item[1]), 'overview-value');
      if (compact) value.title = String(item[1]);
      if (item[3]) value.dataset.result = item[3];
      card.append(label, value);
      if (item[2]) card.append(el('span', item[2], 'hb-overview-note'));
      container.append(card);
    });
  }
  function uiRenderOverviewValues() {
    var container = byId('overview-values'), data = !uiOverviewLost && !backupListTargetWrites && uiLastOverview;
    var target = data && data.target || {};
    if (uiDashboard) {
      uiCapacity(target);
      uiRecentBackups(data || {});
    }
    if (!data) {
      container.textContent = uiOverviewLost ? 'Übersicht momentan nicht erreichbar. Sie wird erneut geladen.' : 'Übersicht wird geladen …';
      byId('overview-detail-values').replaceChildren();
      return;
    }
    var next = data.next_run && (data.next_run.local || data.next_run.note) || 'Zeitplan deaktiviert';
    container.replaceChildren();
    if (!uiCompact) {
      var active = data.active_task && typeof data.active_task === 'object' ? data.active_task.task : data.active_task;
      appendOverviewValues(container, [['Letztes erfolgreiches Backup', data.last_success ? data.last_success.finished_at || data.last_success.backup_id : 'Noch keines bekannt'],
        ['Nächster Termin', next], ['Aktueller Vorgang', active ? taskName(active) : 'Keiner'],
        ['Freier Speicher am Ziel', target.readable && target.available_mb != null && target.available_mb >= 0 ? byteLabel(target.available_mb * 1048576) : 'Momentan nicht ermittelbar']]);
      return;
    }
    var readable = target.configured && target.readable;
    var count = readable && Number.isInteger(data.backup_count) && data.backup_count >= 0 ? data.backup_count : 'Unbekannt';
    var check = readable && data.last_validation, status = check && check.status;
    var result = status === 'ok' ? 'Erfolgreich' : status === 'warning' ? 'Mit Hinweisen' : status === 'error' ? 'Fehlgeschlagen' :
      count === 0 ? 'Noch keine' : 'Unbekannt';
    var date = check && (uiDisplayDate(check.checked_at) || (check.finished_at && 'Backup vom ' + uiDisplayDate(check.finished_at)));
    appendOverviewValues(container, [['Nächster Termin', next], ['Sicherungsstände', count],
      ['Letzte Abschlussprüfung', result, date, status], ['Aufbewahrung', uiSavedRetention(data.retention)]], true);
  }
  function uiRenderDashboard() {
    var view = uiDashboard;
    if (!view) return;
    var blocked = uiCompact && ((!uiLastOverview && !uiOverviewLost) || !!uiActiveTask || busyForms.has(view.start.form));
    view.start.disabled = view.disabled || blocked;
    view.preview.disabled = blocked || view.preview.dataset.pending === '1';
    if (!uiCompact) return;
    var data = !uiOverviewLost && uiLastOverview || {}, target = data.target || {};
    var unavailable = uiOverviewLost || !uiLastOverview;
    var title, note, warning = true;
    if (uiActiveTask) {
      title = taskName(uiActiveTask) + (uiLive.dataset.state === 'unavailable' ? ' · Status offen' : ' ' + taskStateLabel(uiLive.dataset.state));
      note = 'Den aktuellen Stand findest du im Live-Status.';
      warning = /^(unavailable|stale)$/.test(uiLive.dataset.state);
    } else if (unavailable) {
      title = uiOverviewLost ? 'Übersicht nicht erreichbar' : 'Übersicht wird geladen …';
      note = uiOverviewLost ? 'Die Abfrage wird automatisch wiederholt.' : '';
      warning = uiOverviewLost;
    } else if (data.pending_service_recovery) {
      title = 'Wiederanlauf ausstehend'; note = 'Bitte prüfe die offenen Dienste weiter unten.';
    } else if (!target.configured) {
      title = 'Backup-Ziel einrichten'; note = 'Wähle in den Einstellungen den Speicherort für deine Sicherungen.';
    } else if (!target.readable) {
      title = 'Backup-Ziel nicht lesbar'; note = 'Prüfe die Verbindung und die Einstellungen für das Backup-Ziel.';
    } else if (data.last_failure && !data.last_failure_acknowledged) {
      title = 'Fehlerhinweis vorhanden'; note = 'Die Einzelheiten zum protokollierten Fehler findest du weiter unten.';
    } else if (data.last_validation && data.last_validation.status === 'error') {
      title = 'Abschlussprüfung fehlgeschlagen'; note = 'Prüfe die Einzelheiten unter Backups.';
    } else if (data.last_success) {
      warning = data.last_success.validation === 'warning';
      title = warning ? 'Gesichert mit Hinweisen' : 'Erfolgreich gesichert';
      note = uiDisplayDate(data.last_success.finished_at) || data.last_success.backup_id || '';
    } else {
      title = 'Erstes Backup vorbereiten'; note = 'Prüfe vor dem Start die gespeicherten Einstellungen.'; warning = false;
    }
    view.lead.classList.toggle('has-warning', warning);
    view.title.textContent = title; view.note.textContent = note; view.note.hidden = !note;
    view.badge.textContent = unavailable ? 'Status offen' : !target.configured ? 'Nicht eingerichtet' : target.readable ? 'Lesbar' : 'Nicht lesbar';
    view.badge.classList.toggle('is-readable', !unavailable && !!target.configured && !!target.readable);
    view.path.textContent = target.configured && target.path ? target.path : 'Kein Zielpfad verfügbar';
  }
  function uiUpdateLive(active, state, phase) {
    if (!uiLive) return;
    if (!active || /^(finished|failed|cleanup_failed|stopped|interrupted)$/.test(state)) {
      uiActiveTask = ''; uiLive.hidden = true;
      uiLiveBar.hidden = true; uiLiveBar.removeAttribute('value');
    } else {
      if (active === uiActiveTask && !state) return; // A summary cannot replace detailed task status.
      state = state === 'error' ? 'unavailable' : state || 'running';
      if (active !== uiActiveTask || state !== 'running') {
        uiLiveBar.hidden = true; uiLiveBar.removeAttribute('value');
      }
      uiActiveTask = active;
      uiLive.dataset.state = state;
      var label = taskName(active) + ' · ' + (state === 'unavailable' ? 'Status momentan nicht erreichbar' : taskStateLabel(state));
      if (phase && state === 'running') label += ' – ' + phaseLabel(phase);
      if (uiLiveLabel.textContent !== label) uiLiveLabel.textContent = label;
      uiLive.hidden = !uiCompact;
    }
    uiRenderDashboard();
  }
  function uiInitialize() {
    if (!root.history || !root.history.pushState || !root.HTMLDialogElement || !root.HTMLDialogElement.prototype.showModal) return;
    var setSettingsLayout = uiSetupSettings();
    uiChild = uiChildOrigin();
    uiFeedbackHome = document.createComment('Meldung');
    byId('action-feedback').before(uiFeedbackHome);
    uiNav = app.querySelector('.section-shortcuts');
    uiSwitch = el('button', 'Alle Bereiche anzeigen', 'hb-layout-switch');
    uiSwitch.type = 'button'; uiSwitch.dataset.role = 'none';
    uiNav.append(uiSwitch);
    uiLive = el('div', undefined, 'hb-live-strip'); uiLive.hidden = true;
    uiLiveLabel = el('span', ''); uiLiveLabel.setAttribute('role', 'status');
    var liveButton = el('button', 'Live-Status öffnen'); liveButton.type = 'button'; liveButton.dataset.role = 'none';
    uiLiveBar = el('progress'); uiLiveBar.max = 100; uiLiveBar.hidden = true; uiLiveBar.setAttribute('aria-label', 'Fortschritt des aktuellen Schritts, nicht des Gesamtvorgangs');
    uiLive.append(uiLiveLabel, liveButton, uiLiveBar); uiNav.after(uiLive);
    var syncProgress = function () {
      var bar = currentTask && currentTask === uiActiveTask ?
        byId(currentTask.startsWith('verify-') ? 'integrity-progress' : 'backup-progress') : null;
      var known = uiLive.dataset.state === 'running' && bar && !bar.hidden && !bar.closest('.task-progress-panel').hidden && bar.hasAttribute('value');
      uiLiveBar.hidden = !known;
      if (known) uiLiveBar.value = bar.value; else uiLiveBar.removeAttribute('value');
    };
    var progressObserver = new MutationObserver(syncProgress);
    ['backup-progress-panel','integrity-progress-panel'].forEach(function (id) { progressObserver.observe(byId(id), {subtree:true,attributes:true,attributeFilter:['hidden','value']}); });
    uiPreflight = app.querySelector('[data-load-action="backup-preview"]').closest('.action-with-help');
    uiPreflightHome = document.createComment('Vorprüfung: ursprüngliche Position'); uiPreflight.before(uiPreflightHome);
    uiDialog = el('dialog', undefined, 'hb-result-dialog'); uiDialog.setAttribute('aria-label', 'Prüfergebnis');
    uiResultHome = document.createComment('Prüfergebnis: ursprüngliche Position');
    byId('operation-result').before(uiResultHome); app.append(uiDialog);
    uiDialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      if (uiModalDepth) root.history.back(); else uiCloseResultStep();
    });
    if (root.ResizeObserver) {
      var observer = new root.ResizeObserver(uiMeasureBar);
      observer.observe(uiNav); observer.observe(uiLive);
    } else root.addEventListener('resize', uiMeasureBar);
    liveButton.addEventListener('click', function () { if (uiActiveTask) selectTask(uiActiveTask, true); else uiNavigate('task-monitor'); });
    var classic = false; try { classic = root.sessionStorage.getItem('hostbackup-layout') === 'classic'; } catch (ignore) {}
    uiCompact = !classic; uiHistoryReady = true;
    function layout() {
      app.classList.toggle('hb-compact', uiCompact);
      setSettingsLayout(uiCompact);
      uiSwitch.textContent = uiCompact ? 'Alle Bereiche anzeigen' : 'Kompakte Ansicht';
      var logLink = uiNav.querySelector('a[href="#task-monitor"]'); logLink.textContent = uiCompact ? 'Protokolle' : 'Live-Status';
      (uiCompact ? uiSections : [uiSections[0],uiSections[3],uiSections[1],uiSections[2]]).forEach(function (id) { uiNav.insertBefore(uiNav.querySelector('a[href="#' + id + '"]'), uiSwitch); });
      uiApplySection(uiSection);
      renderDirty();
      if (uiCompact) { uiEnhanceRows(app); app.querySelector('.topbar-actions').prepend(uiPreflight); }
      else {
        uiPreflightHome.after(uiPreflight);
        all('.hb-backup-details').forEach(function (d) { d.before(d.querySelector('.row-actions')); d.remove(); });
        all('.hb-cell-label').forEach(function (cell) { cell.replaceWith(cell.title); });
      }
      uiLive.hidden = !uiCompact || !uiActiveTask;
      uiMeasureBar();
      if (!uiInitialDetails) uiRemember();
    }
    // Initial route is derived from the real CGI destination, including no-JS
    // file/restore links and a resumed active task.
    var hash = root.location.hash.slice(1), savedUI = root.history.state && root.history.state.hostbackupUI;
    if (uiCompact && savedUI && Array.isArray(savedUI.details)) {
      uiInitialDetails = new Map(savedUI.details);
      uiInitialRowScroll = savedUI.rowScroll || 0;
      uiRowDepth = Number.isInteger(savedUI.rowDepth) ? Math.max(0, savedUI.rowDepth) : 0;
      uiStep = savedUI.step || '';
    }
    uiSection = uiSectionOf(byId(hash)) || (byId('restore-panel') || byId('backup-browser') ? 'backups' : currentTask ? 'task-monitor' : 'operational-overview');
    layout();
    if (uiInitialDetails) all('details').forEach(function (details) { var key = uiDetailsKey(details); if (uiInitialDetails.has(key) && !details.hidden) details.open = uiInitialDetails.get(key); });
    uiSwitch.addEventListener('click', function () {
      if (uiDialog.open) uiHideResult();
      uiCompact = !uiCompact; try { root.sessionStorage.setItem('hostbackup-layout', uiCompact ? 'compact' : 'classic'); } catch (ignore) {}
      layout();
    });
    root.addEventListener('popstate', uiRestore);
    document.addEventListener('click', function (event) {
      if (!uiCompact || event.defaultPrevented || !app.contains(event.target)) return;
      var summary = event.target.closest('summary');
      if (!summary || event.target.closest('button,a,input,select,textarea,label') || summary.parentElement.hidden || !uiDetailsKey(summary.parentElement)) return;
      var details = summary.parentElement, key = uiDetailsKey(details), previous = uiSnapshot();
      event.preventDefault();
      if (details.open && uiBackIf(key)) return;
      details.open = !details.open;
      if (details.matches('.hb-backup-details')) { uiRowDepth = 0; uiSyncRows(); }
      uiDisclosureStep(previous, details, details.open ? key : '');
      if (details.open && !details.closest('dialog')) summary.scrollIntoView({ block: 'nearest' });
    });
  }
  function viewToggle(id) {
    return byId(id + '-toggle') || app.querySelector('[data-show-view="' + id + '"]');
  }
  function focusView(node, intent) {
    if (!node || !mayReveal(intent)) return;
    if (uiCompact) {
      var group = node.closest('.hb-settings-group');
      if (group) group.open = true;
      if (node.id === 'operation-result') uiShowResult(); else uiNavigate(uiSectionOf(node));
      uiMeasureBar();
    }
    if (!node.getClientRects().length) return;
    if (!node.hasAttribute('tabindex') && !node.matches('button,input,select,textarea,summary,a[href]')) node.tabIndex = -1;
    node.focus({ preventScroll: true });
    if (uiCompact && uiSections.includes(node.id)) root.scrollTo(0, 0);
    else node.scrollIntoView({ block: 'start' });
  }
  function backupOpener(id, backupId) {
    if (!backupId) return null;
    return all('form[data-return-anchor="' + id + '"]', byId('backup-list-body')).find(function (form) {
      var input = form.elements[id === 'backup-browser' ? 'browse_id' : 'restore_id'];
      return input && input.value === backupId;
    });
  }
  function currentOpener(opener) {
    if (!opener || opener.isConnected) return opener;
    var form = opener.form, id = form && form.elements.backup_id;
    if (!id) return null;
    var replacement = all('form', byId('backup-list-body')).find(function (candidate) {
      return candidate.elements.backup_id && candidate.elements.backup_id.value === id.value && actionOf(candidate) === actionOf(form);
    });
    return replacement && replacement.querySelector('button[type="submit"]');
  }
  function setView(id, visible, focus) {
    var node = byId(id); if (!node) return;
    var emptyResult = id === 'operation-result' && !node.childElementCount;
    if (emptyResult) visible = false;
    var content = id === 'task-monitor' ? byId('task-monitor-content') : node;
    if (!content) return;
    var hadFocus = content.contains(document.activeElement), toggle = viewToggle(id);
    content.hidden = !visible;
    if (id === 'operation-result' && !visible) uiHideResult();
    if (id === 'task-monitor' && !visible) { clearBackupProgress(); stopIntegrityPulse(); cancelLiveReportRequest(); }
    if (toggle) {
      toggle.setAttribute('aria-expanded', visible ? 'true' : 'false');
      if (id === 'task-monitor') toggle.textContent = visible ? 'Live-Status ausblenden' : 'Live-Status anzeigen';
      else toggle.hidden = visible || emptyResult || (uiCompact && id === 'action-feedback' && node.dataset.reportSequence !== undefined);
    }
    if (visible && focus) focusView(node);
    else if (!visible && (hadFocus || focus === true) && focus !== false) {
      var opener = currentOpener(viewOpeners[id]);
      if (id === 'backup-browser' || id === 'restore-panel') {
        var form = backupOpener(id, new URL(root.location.href).searchParams.get(id === 'backup-browser' ? 'browse_id' : 'restore_id'));
        if (form) opener = form.querySelector('button[type="submit"]');
      }
      if (!opener || !opener.isConnected || !opener.getClientRects().length) opener = toggle;
      if (opener) { opener.focus({ preventScroll: true }); opener.scrollIntoView({ block: 'nearest' }); }
    }
  }
  function closeViewButton(id, label) {
    var button = el('button', label || 'Schliessen', 'view-close');
    button.type = 'button'; button.dataset.role = 'none'; button.dataset.closeView = id;
    button.setAttribute('aria-controls', id === 'task-monitor' ? 'task-monitor-content' : id);
    return button;
  }
  function feedback(text, kind, sequence, intent) {
    var node = byId('action-feedback'), toggle = viewToggle('action-feedback');
    if (!toggle) {
      toggle = el('button', 'Letzte Meldung anzeigen', 'view-reopen'); toggle.type = 'button'; toggle.dataset.role = 'none';
      toggle.id = 'action-feedback-toggle'; toggle.dataset.showView = 'action-feedback'; toggle.setAttribute('aria-controls', 'action-feedback'); node.before(toggle);
    }
    if (uiCompact) uiFeedbackDestination(uiDialog.open ? uiDialog : uiCurrentRow());
    node.replaceChildren(el('span', text), closeViewButton('action-feedback', 'Meldung schliessen'));
    if (sequence !== undefined) node.dataset.reportSequence = String(sequence); else delete node.dataset.reportSequence;
    node.className = 'notice dismissible-notice ' + (kind || ''); setView('action-feedback', true, false);
    if (intent && mayReveal(intent)) { viewOpeners['action-feedback'] = intent.opener; focusView(node, intent); }
  }
  function discardReportContent() {
    displayedVerification = null;
    if (reportDownloadUrl) { URL.revokeObjectURL(reportDownloadUrl); reportDownloadUrl = null; }
    var target = byId('operation-result'); target.replaceChildren();
    return target;
  }
  function prepareReport(opener) {
    var target = discardReportContent();
    var toolbar = el('div', undefined, 'result-toolbar'); toolbar.append(closeViewButton('operation-result', 'Ergebnis schliessen')); target.append(toolbar);
    if (opener) viewOpeners['operation-result'] = opener;
    setView('operation-result', true, false); return target;
  }
  function requireSaved(intent) {
    if (!dirty()) return true;
    feedback('Zuerst Änderungen speichern: Backup, Vorschau und Wartung verwenden ausschliesslich den gespeicherten Stand. Deine Eingaben bleiben erhalten.', 'warning');
    if (mayReveal(intent)) { if (uiCompact) uiNavigate('backup-settings'); byId('settings-change-popup').querySelector('button[type="submit"]').focus(); } return false;
  }
  function url(action, params) { var value = new URL(root.location.pathname, root.location.href); value.searchParams.set('action', action); Object.keys(params || {}).forEach(function (key) { value.searchParams.set(key, params[key]); }); value.searchParams.set('_', Date.now()); return value.href; }
  async function request(action, params, options) {
    options = Object.assign({ cache: 'no-store', credentials: 'same-origin' }, options || {});
    // JSON errors must also be returned for GET actions (including lock refusal).
    options.headers = Object.assign({ 'X-HostBackup-Request': '1' }, options.headers || {});
    var controller = new AbortController(), timeout = root.setTimeout(function () { controller.abort(); }, options.timeout || 20000);
    options.signal = controller.signal; delete options.timeout;
    try {
      var response = await root.fetch(url(action, params), options);
      var text = await response.text(), data;
      try { data = JSON.parse(text); } catch (ignore) { data = { ok: false, error: 'Unerwartete Serverantwort (HTTP ' + response.status + ').' }; }
      if (!response.ok || data.ok === false && !data.requires_confirmation) { var failure = new Error(data.error || 'HTTP ' + response.status); failure.data = data; throw failure; }
      return data;
    } catch (error) { if (error.name === 'AbortError') throw new Error('Die Antwort dauert zu lange. Der Vorgang kann im Hintergrund weiterlaufen. Bitte Status prüfen, bevor du ihn erneut startest.'); throw error; }
    finally { root.clearTimeout(timeout); }
  }
  async function refreshCSRF() {
    if (!csrfRefresh) csrfRefresh = request('csrf-token').then(function (data) {
      var token = data.csrf_token || data.token;
      if (!token) throw new Error('Sitzungsbestätigung konnte nicht erneuert werden. Eingaben bleiben erhalten.');
      app.dataset.csrfToken = token; all('[name="csrf_token"]').forEach(function (input) { input.value = token; }); return token;
    }).finally(function () { csrfRefresh = null; });
    return csrfRefresh;
  }
  function csrfFields() { var input = el('input'); input.type = 'hidden'; input.name = 'csrf_token'; input.value = app.dataset.csrfToken; return input; }
  function clearPreflight() { all('.preflight-confirm').forEach(function (node) { node.remove(); }); }
  function showPreflight(form, data, intent) {
    clearPreflight(); var label = el('label', undefined, 'checkline preflight-confirm'), checkbox = el('input');
    checkbox.type = 'checkbox'; checkbox.name = 'accept_preflight_warnings'; checkbox.value = '1'; checkbox.required = true; checkbox.dataset.role = 'none';
    label.append(checkbox, el('span', data.warning + ' – Backup trotz dieser Warnhinweise starten')); form.prepend(label);
    feedback('Backup noch nicht gestartet: ' + data.warning + ' Prüfe die Warnung und bestätige sie nur, wenn du fortfahren möchtest.', 'warning');
    focusView(checkbox, intent);
  }
  function renderSources() {
    var input = byId('source-selection-json'); if (!input) return;
    var selection = sourceSelection(input.value), target = byId('source-volume-list'), policy = byId('source-policy');
    var technicalTarget = byId('source-technical-list'), technicalDetails = byId('source-technical-details'), technicalSummary = byId('source-technical-summary');
    var grouped = technicalTarget && technicalDetails && technicalSummary, technicalCount = 0, technicalIncluded = 0;
    policy.value = selection.policy;
    byId('source-policy-note').textContent = selection.policy === 'legacy' ? 'Alle eingebundenen Laufwerke und Netzfreigaben werden grundsätzlich einbezogen. Das kann sehr grosse Backups verursachen. Ausschlüsse und gespeicherte Ausnahmen bleiben wirksam.' : 'Standard bei Neuinstallation: lokale Laufwerke einschliessen, Netzfreigaben einzeln auswählen. Ausschlüsse und gespeicherte Ausnahmen bleiben wirksam.';
    byId('source-selection-summary').textContent = selection.policy === 'legacy' ? '· alle eingebundenen Quellen' : '· lokale Laufwerke (empfohlen)';
    target.replaceChildren();
    if (technicalTarget) technicalTarget.replaceChildren();
    var volumes = sourceVolumes.slice();
    Object.keys(selection.overrides).forEach(function (path) { if (!volumes.some(function (volume) { return volume.path === path; })) volumes.push({ path: path, kind: 'unmounted', selectable: true, reason: 'Gespeicherte Ausnahme; momentan nicht eingebunden. Eine aktiv ausgewählte Quelle muss vor dem Backup eingebunden werden, sonst wird der Start blockiert.' }); });
    volumes.forEach(function (volume) {
      var row = el('div', undefined, 'source-volume'), label = el('label'), box = el('input'), text = el('span'), title = el('strong', volume.path);
      box.type = 'checkbox'; box.dataset.role = 'none'; box.dataset.sourcePath = volume.path; box.checked = sourceIncluded(selection, volume, volumes); box.disabled = !volume.selectable;
      var kind = ({ local: 'Lokales Laufwerk', network: 'Netzfreigabe', automount: 'Automount-Bereich', system: 'System', unmounted: 'Nicht eingebunden' })[volume.kind] || volume.kind || '';
      text.append(title, el('small', kind + (volume.fstype ? ' · ' + volume.fstype : '') + (volume.selectable ? '' : ' · ' + (volume.reason || 'Fest vorgegeben'))));
      label.append(box, text); row.append(label);
      if (Object.prototype.hasOwnProperty.call(selection.overrides, volume.path)) {
        var reset = el('button', 'Grundregel verwenden'); reset.type = 'button'; reset.dataset.sourceReset = volume.path; reset.dataset.role = 'none';
        row.append(reset);
      }
      if (volume.kind === 'unmounted') row.append(el('small', volume.reason, 'source-volume-note'));
      if (grouped && sourceDisplayGroup(selection, volume) === 'technical') {
        technicalTarget.append(row); technicalCount += 1; if (box.checked) technicalIncluded += 1;
      } else target.append(row);
    });
    if (grouped) {
      technicalSummary.textContent = 'System- und technische Einbindungen (' + technicalCount + ' · ' + technicalIncluded + ' im Backup)';
      // Keep the static <details> and its open state intact across refreshes.
      technicalDetails.hidden = technicalCount === 0;
    }
    if (!volumes.length) target.append(el('p', 'Keine zusätzlichen eingebundenen Datenquellen erkannt.'));
  }
  async function loadSources() {
    if (!byId('source-selection-json') || sourceLoading) return;
    sourceLoading = true; byId('source-selection-reload').disabled = true;
    try {
      var data = await request('source-info'); sourceVolumes = data.volumes || [];
      renderSources(); byId('source-policy').disabled = false;
      byId('source-selection-notices').textContent = sourceNotices(data.notices, data.errors).join(' ');
    } catch (error) { byId('source-selection-notices').textContent = 'Datenquellen konnten nicht geladen werden: ' + error.message + ' Die gespeicherte Auswahl und deine Eingaben bleiben erhalten.'; }
    finally { sourceLoading = false; byId('source-selection-reload').disabled = false; }
  }
  function focusSourceChoice(path) {
    var box = all('[data-source-path]').find(function (item) { return item.dataset.sourcePath === path; });
    var target = box && !box.disabled && box.getClientRects().length ? box : byId('source-policy');
    if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); }
  }
  function renderMetadataProbe(target, probe) {
    if (!probe || !Array.isArray(probe.checks)) return;
    var panel = el('section', undefined, 'metadata-probe'); panel.append(el('h3', 'Metadatenprüfung: ' + metadataLabel(probe.mode)));
    if (probe.message) panel.append(el('p', probe.message));
    probe.checks.forEach(function (check) {
      var details = el('details', undefined, 'metadata-probe-check'), status = ({ ok: 'OK', error: 'Fehler', skipped: 'Nicht geprüft' })[check.status] || check.status || 'Unbekannt';
      details.open = check.status === 'error'; details.append(el('summary', status + ' · ' + check.name));
      if (check.details) details.append(el('p', typeof check.details === 'string' ? check.details : JSON.stringify(check.details)));
      [['Erwartet', check.expected], ['Ermittelt', check.actual], ['Exit-Code', check.exit_code], ['Fehlerausgabe', check.stderr]].forEach(function (item) { if (item[1] !== undefined && item[1] !== null && item[1] !== '') { details.append(el('strong', item[0] + ':'), el('pre', typeof item[1] === 'string' ? item[1] : JSON.stringify(item[1], null, 2))); } });
      panel.append(details);
    });
    (probe.advice || []).forEach(function (advice) { panel.append(el('p', advice)); });
    if (probe.mode === 'network-compatible' && probe.status === 'error') {
      panel.append(el('p', 'Dateisicherung mit reduzierten Metadaten (bisher Network Compatible) lässt nur xattrs und File Capabilities weg. Fehler bei Eigentümern, Rechten, Links oder ACLs bleiben blockierend. Portable Sicherung kann Metadaten innerhalb des Backupformats bewahren; auch ihre Zielprüfung muss erfolgreich sein. Der System-Restore erfolgt offline.'));
      panel.append(el('p', 'Als nächsten Versuch Sicherungsverfahren „Portable Sicherung“ und Sicherungsart „Vollbackup“ auswählen, Änderungen speichern und danach „Nächstes Backup prüfen“ ausführen. Das erstellt ein eigenständiges Vollarchiv.'));
      var apply = el('button', 'Portable Sicherung und Vollbackup auswählen'); apply.type = 'button'; apply.dataset.archiveProfileDraft = '1'; apply.dataset.role = 'none'; panel.append(apply);
      panel.append(el('small', 'Ändert nur die Auswahl in den Einstellungen. Speichern und Backup-Start erfolgen ausdrücklich durch dich.'));
    }
    target.append(panel);
  }
  function renderPreflightChecks(target, preflight, failedOnly) {
    if (!preflight || typeof preflight !== 'object') return;
    var checks = Array.isArray(preflight.checks) ? preflight.checks : [];
    checks.filter(function (check) { return check && typeof check === 'object' && (!failedOnly || check.ok === false); }).forEach(function (check) {
      var label = typeof check.name === 'string' ? check.name : 'Vorprüfung';
      var value = typeof check.value === 'string' || typeof check.value === 'number' ? String(check.value) : '';
      var detail = typeof check.details === 'string' ? check.details : '';
      var line = el('p'), status = check.ok === false ? 'Nicht erfüllt' : check.applicable === false ? 'Nicht erforderlich' : check.ok === true ? 'OK' : check.informational === true ? 'Nicht geprüft' : 'Nicht bestätigt';
      line.append(el('strong', label + ': ' + status));
      if (detail || value) line.append(document.createTextNode(' – ' + (detail || value)));
      target.append(line);
    });
    if (!failedOnly && Array.isArray(preflight.notices)) preflight.notices.filter(function (notice) { return typeof notice === 'string'; }).forEach(function (notice) { target.append(el('p', notice)); });
  }
  function detailedError(error) { return !!(error.data && (error.data.metadata_probe || error.data.preflight)); }
  function renderRequestError(error, opener, intent) {
    if (!detailedError(error)) return;
    var target = prepareReport(opener);
    target.append(el('h3', 'Backup nicht gestartet'));
    var preflight = error.data.preflight || {};
    renderPreflightChecks(target, preflight, true);
    renderMetadataProbe(target, error.data.metadata_probe || preflight.metadata_probe);
    var details = el('details'); details.append(el('summary', 'Vollständige Vorprüfung'), el('pre', JSON.stringify(preflight, null, 2))); target.append(details);
    focusView(target, intent);
  }
  function syncActiveTaskLinks(target) {
    if (!currentTask) return;
    all('form[data-return-anchor]', target).forEach(function (form) {
      if ((form.method || 'get').toLowerCase() !== 'get' || form.querySelector('[name="active_task"]')) return;
      var input = el('input'); input.type = 'hidden'; input.name = 'active_task'; input.dataset.role = 'none'; form.append(input);
    });
    all('[name="active_task"]', target).forEach(function (input) { input.value = currentTask; });
    all('a[href]', target).forEach(function (link) {
      // A local section shortcut already stays on this document. Turning it
      // into a URL with another task query makes native use reload the page.
      if ((link.getAttribute('href') || '').charAt(0) === '#') return;
      var address = new URL(link.href, root.location.href);
      if (address.origin === root.location.origin && address.pathname === root.location.pathname && (address.searchParams.has('active_task') || address.searchParams.has('browse_id') || address.searchParams.has('restore_id'))) {
        address.searchParams.set('active_task', currentTask); link.href = address.href;
      }
    });
  }
  var backupTaskStates = null, backupListReadAt = null, backupListTargetWrites = 0, backupListTargetEpoch = 0;
  function invalidateBackupListTarget() {
    ++backupListTargetWrites; ++backupListTargetEpoch; ++backupListSequence;
    ++overviewEpoch; uiLastOverview = null; uiOverviewLost = false;
    uiRenderOverviewValues(); uiRenderDashboard();
    if (displayedVerification) { discardReportContent(); setView('operation-result', false, false); }
    var restoreForm = app.querySelector('.restore-start-form'); if (restoreForm) resetRestorePreview(restoreForm);
    if (uiCompact) uiFeedbackDestination(null);
    backupListReadAt = null; byId('backup-list-body').replaceChildren();
    byId('backup-list-message').textContent = 'Die Einstellungen werden gespeichert. Die Liste wird anschliessend vom gespeicherten Ziel geladen.';
    byId('backup-list-retry').setAttribute('aria-busy', 'true');
  }
  function refreshRunningRows() {
    all('tr[data-live-backup]').forEach(function (row) {
      var id = row.dataset.liveBackup, task = 'backup-' + id + '.log';
      var state = validReportBackupId(id) && backupTaskStates ? backupTaskStates.get(task) : '';
      var running = state === 'running', waiting = state === 'starting' || state === 'queued';
      var terminal = /^(finished|failed|cleanup_failed|stopped|interrupted|error)$/.test(state || '');
      row.querySelector('[data-live-backup-state]').textContent = running ? 'Backup läuft' : waiting ? 'Backup wird vorbereitet' : terminal ? 'Vorgang beendet' : 'Status offen';
      row.querySelector('[data-live-backup-note]').textContent = running || waiting ? 'Der aktuelle Vorgang ist im Live-Status sichtbar.' : terminal ? 'Der Lauf ist beendet; das Backup ist nicht als vollständig bestätigt.' : 'Im Backup als laufend vermerkt. Ein aktiver Vorgang ist nicht bestätigt.';
      row.querySelector('[data-show-backup-progress]').hidden = !running && !waiting;
      // An old manifest can outlive the bounded task history. Keep manual cleanup
      // available behind a disclosure, only after a successful backend overview.
      var manage = row.querySelector('[data-live-backup-manage]');
      manage.hidden = !backupTaskStates || running || waiting || !validReportBackupId(id);
      if (manage.hidden) manage.open = false;
    });
  }
  async function fragment(action, target) {
    if (!target) return;
    if (action === 'backup-list' && backupListTargetWrites) return;
    if (action === 'stop-targets') return loadStopTargets();
    if (action === 'target-notice') { target.setAttribute('role', 'status'); target.setAttribute('aria-live', 'polite'); target.setAttribute('aria-atomic', 'true'); target.setAttribute('aria-busy', 'true'); }
    var controller = new AbortController(), timer = root.setTimeout(function () { controller.abort(); }, 20000);
    var listSequence = action === 'backup-list' ? ++backupListSequence : 0;
    if (listSequence) { byId('backup-list-retry').hidden = false; byId('backup-list-retry').setAttribute('aria-busy', 'true'); }
    try {
      var response = await root.fetch(url(action, currentTask ? { active_task: currentTask } : {}), { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      var markup = await response.text();
      if (listSequence && listSequence !== backupListSequence) return;
      // Refresh data without throwing away open disclosures or an unfinished
      // personal restore-test form. Read the state at response time, not start.
      var rowStates = Object.create(null);
      if (action === 'backup-list') all('tr', target).forEach(function (row) {
        var identity = row.querySelector('[name="backup_id"]') || row.querySelector('[data-backup-id]');
        var key = identity && (identity.value || identity.dataset.backupId); if (!key) return;
        var counts = Object.create(null), detailsState = Object.create(null), active = document.activeElement;
        all('details', row).forEach(function (details) { var type = details.className || 'details'; counts[type] = (counts[type] || 0) + 1; detailsState[type + ':' + counts[type]] = details.open; });
        var focusKey = row.contains(active) ? { tag: active.tagName, name: active.name || '', form: active.form ? actionOf(active.form) : '', help: active.getAttribute('aria-describedby') || '', details: active.tagName === 'SUMMARY' ? active.parentElement.className : '', text: active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' ? '' : active.textContent, start: active.selectionStart, end: active.selectionEnd } : null;
        rowStates[key] = { details: detailsState, focus: focusKey,
          draft: all('.restore-test-form [name]', row).filter(function (input) { return !/^(hidden|submit)$/.test(input.type); }).map(function (input) { return [input.name, input.value]; }) };
      });
      var oldDialog = listSequence && uiCurrentRow();
      var hadNotice = oldDialog && oldDialog.contains(byId('action-feedback'));
      var rowScroll = oldDialog && oldDialog.scrollTop;
      if (hadNotice) uiFeedbackDestination(null);
      target.innerHTML = markup; enhanceTables(target); syncActiveTaskLinks(target);
      if (listSequence) {
        backupListReadAt = new Date(); byId('backup-list-message').textContent = ''; byId('backup-list-retry').textContent = 'Liste aktualisieren';
        refreshRunningRows();
      }
      if (action === 'backup-list') all('tr', target).forEach(function (row) {
        var identity = row.querySelector('[name="backup_id"]') || row.querySelector('[data-backup-id]');
        var state = identity && rowStates[identity.value || identity.dataset.backupId]; if (!state) return;
        var counts = Object.create(null);
        all('details', row).forEach(function (details) { var type = details.className || 'details'; counts[type] = (counts[type] || 0) + 1; var key = type + ':' + counts[type]; if (Object.prototype.hasOwnProperty.call(state.details, key)) details.open = state.details[key]; });
        if (uiCompact && row.querySelector('.hb-backup-details[open]')) {
          uiSyncRows();
          var newDialog = uiCurrentRow();
          if (newDialog && hadNotice) uiFeedbackDestination(newDialog);
          if (newDialog && rowScroll) newDialog.scrollTop = rowScroll;
        }
        state.draft.forEach(function (entry) { var input = all('.restore-test-form [name]', row).find(function (item) { return item.name === entry[0]; }); if (input) input.value = entry[1]; });
        if (state.focus) {
          var saved = state.focus, replacement = all('summary,button,a,input,select,textarea', row).find(function (item) {
            return item.tagName === saved.tag && (item.name || '') === saved.name && (item.form ? actionOf(item.form) : '') === saved.form && (item.getAttribute('aria-describedby') || '') === saved.help && (item.tagName !== 'SUMMARY' || item.parentElement.className === saved.details) && (!saved.text || item.textContent === saved.text);
          });
          if (replacement && replacement.getClientRects().length) { replacement.focus({ preventScroll: true }); if (typeof saved.start === 'number' && replacement.setSelectionRange) { try { replacement.setSelectionRange(saved.start, saved.end); } catch (ignore) {} } }
        }
      });
      return true;
    } catch (error) {
      // Never replace existing settings or a usable old fragment after a refresh error.
      if (action === 'backup-list' && listSequence === backupListSequence) {
        if (!backupListReadAt) target.replaceChildren();
        byId('backup-list-message').textContent = backupListReadAt ?
          'Liste konnte nicht aktualisiert werden. Angezeigt wird der zuletzt geladene Stand vom ' + backupListReadAt.toLocaleString('de-CH') + '.' :
          'Backup-Liste konnte nicht geladen werden. Ob Backups vorhanden sind, ist unbekannt.';
        byId('backup-list-retry').textContent = 'Liste erneut laden';
      }
      else if (action === 'target-notice') {
        var notice = el('section', 'Dateisystemprüfung momentan nicht verfügbar. Gespeicherte Einstellungen bleiben erhalten.', 'inline-notice warning');
        var retry = el('button', 'Erneut prüfen', 'target-notice-retry'); retry.type = 'button'; retry.dataset.role = 'none'; retry.dataset.targetNoticeRetry = '1';
        notice.append(retry); target.replaceChildren(notice);
      }
    } finally { root.clearTimeout(timer); if (listSequence && listSequence === backupListSequence) byId('backup-list-retry').setAttribute('aria-busy', 'false'); if (action === 'target-notice') target.setAttribute('aria-busy', 'false'); }
  }
  function stopTargetsStatus(message, failed, loading) {
    var status = byId('stop-targets-status');
    if (!status) return;
    status.classList.toggle('warning', !!failed);
    status.replaceChildren(el('span', message));
    var retry = el('button', failed ? 'Erneut laden' : 'Liste aktualisieren');
    retry.type = 'button'; retry.dataset.role = 'none'; retry.dataset.stopTargetRetry = '1'; retry.disabled = !!loading;
    status.append(retry);
  }
  function checkedStopFragment(text) {
    // Reject login/error pages and malformed responses before touching any form.
    var fragment = document.createElement('template'); fragment.innerHTML = text;
    var content = fragment.content, markers = content.querySelectorAll('[name="stop_targets_loaded"]');
    if (markers.length !== 1 || markers[0].tagName !== 'INPUT' || markers[0].type !== 'hidden' || markers[0].value !== '1' ||
        content.querySelector('form,script,iframe,object,embed,style,link,meta,base,svg,math,textarea,select,[form]')) throw new Error('invalid-stop-targets');
    var names = new Set();
    Array.from(content.querySelectorAll('*')).forEach(function (node) {
      if (!/^(INPUT|LABEL|STRONG|SMALL|DIV|DETAILS|SUMMARY|BUTTON|SPAN|P)$/.test(node.tagName)) throw new Error('invalid-stop-targets');
      if (Array.from(node.attributes).some(function (attribute) { return /^on/i.test(attribute.name); })) throw new Error('invalid-stop-targets');
      if (node.tagName === 'BUTTON' && node.type !== 'button') throw new Error('invalid-stop-targets');
      if (node.hasAttribute('name') && node !== markers[0]) {
        if (node.tagName !== 'INPUT' || node.type !== 'checkbox' || node.name !== 'stop_targets' ||
            !validStopTargetValue(node.value) || names.has(node.value)) throw new Error('invalid-stop-targets');
        names.add(node.value);
      }
    });
    return content;
  }
  async function loadStopTargets() {
    var target = byId('stop-targets-list');
    if (!target || stopTargetsLoading) return;
    stopTargetsLoading = true;
    target.setAttribute('aria-busy', 'true');
    stopTargetsStatus('Dienste und Container werden geladen. Die aktuelle Auswahl bleibt erhalten.', false, true);
    // Discovery has its own 45-second backend budget; allow transport/rendering
    // headroom without extending the unrelated overview and filesystem requests.
    var controller = new AbortController(), timer = root.setTimeout(function () { controller.abort(); }, 60000);
    try {
      var response = await root.fetch(url('stop-targets'), { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      if (!/^text\/html(?:;|$)/i.test(response.headers.get('Content-Type') || '')) throw new Error('invalid-stop-targets');
      var content = checkedStopFragment(await response.text());
      if (controller.signal.aborted) throw new Error('stop-targets-timeout');
      var hadList = !!target.querySelector('[name="stop_targets_loaded"]');
      // Read the controls at response time, not request time: the user may have
      // changed a checkbox while a refresh was in flight.
      var required = hadList ? all('[name="stop_targets"]', target).filter(function (item) { return item.checked; }).map(function (item) { return item.value; }) : JSON.parse(app.dataset.draftStops || '[]');
      var incoming = Array.from(content.querySelectorAll('[name="stop_targets"]'));
      var identities = incoming.map(function (item) { return { value: item.value, aliases: item.dataset.stopAliases === undefined ? undefined : JSON.parse(item.dataset.stopAliases) }; });
      var selection = stopTargetSelection(required, identities);
      var baseline = hadList ? stopTargetSelection(initial.stop_targets ? initial.stop_targets.split('\u001f') : [], identities).selected.sort().join('\u001f') : null;
      // Resolve saved/unsaved alias selections only in the displayed controls.
      // Configuration changes still require the user's explicit Save action.
      var previous = hadList || pendingDraft ? selection.selected : null;
      var missing = selection.missing;
      if (missing.length) {
        // A valid inventory can change (removed container, inactive service).
        // Retain explicit selections without trapping the user in a failed
        // initial load: unavailable targets can be deliberately deselected.
        var group = el('details', undefined, 'stop-target-group'); group.open = true;
        group.dataset.stopTargetUnavailable = '1';
        group.append(el('summary', 'Ausgewählte Ziele derzeit nicht angeboten'));
        group.append(el('p', 'Diese Ziele bleiben in der Auswahl sichtbar. Ein Ziel kann fehlen, inaktiv oder geschützt sein. Geschützte Systemdienste werden auch mit gespeichertem Häkchen nicht gestoppt. Auswahl prüfen und nicht mehr benötigte Ziele bewusst abwählen; danach speichern.', 'stop-target-hint'));
        var grid = el('div', undefined, 'stop-target-grid');
        missing.forEach(function (value) {
          var label = el('label', undefined, 'stop-target-item'), input = el('input'), copy = el('span');
          input.type = 'checkbox'; input.name = 'stop_targets'; input.value = value; input.checked = true; input.dataset.role = 'none';
          copy.append(el('strong', value), el('small', 'Derzeit nicht angeboten; bisherige Auswahl beibehalten.'));
          label.append(input, copy); grid.append(label); incoming.push(input);
        });
        Array.from(content.querySelectorAll('p.empty')).forEach(function (node) { node.remove(); });
        group.append(grid); content.append(group);
      }
      var savedState = controlState(incoming);
      if (previous) incoming.forEach(function (item) { item.checked = previous.indexOf(item.value) !== -1; });
      var openGroups = all('details', target).map(function (item) { return item.open; });
      Array.from(content.querySelectorAll('details')).forEach(function (item, index) { if (!item.dataset.stopTargetUnavailable && index < openGroups.length) item.open = openGroups[index]; });
      target.replaceChildren(content); target.classList.remove('loading');
      if (!hadList) initial.stop_targets = savedState;
      else initial.stop_targets = baseline;
      updateDirty(initial, changed, 'stop_targets', controlState(controls('stop_targets')), new Date()); renderDirty();
      stopTargetsStatus(missing.length ? 'Diensteliste geladen. ' + missing.length + ' ausgewählte Ziele werden derzeit nicht angeboten und bleiben zur Prüfung sichtbar.' : 'Diensteliste geladen. Auswahl prüfen und Änderungen zuerst speichern.', missing.length > 0, false);
    } catch (error) {
      var message = controller.signal.aborted ? 'Zeitlimit beim Laden der Dienste nach 60 Sekunden erreicht.' :
        error.message === 'HTTP 504' ? 'Die Dienstermittlung auf dem LoxBerry hat ihr Zeitlimit erreicht (HTTP 504).' :
        /^HTTP \d+$/.test(error.message) ? 'Diensteliste konnte nicht geladen werden (' + error.message + ').' :
        error.message === 'invalid-stop-targets' ? 'Der Server hat keine gültige Diensteliste geliefert. Bitte Anmeldung prüfen und erneut laden.' :
        'Die Verbindung zum Laden der Dienste ist fehlgeschlagen.';
      if (!target.querySelector('[name="stop_targets_loaded"]')) { target.replaceChildren(); target.classList.remove('loading'); }
      stopTargetsStatus(message + ' Deine gespeicherte Auswahl und noch nicht gespeicherte Änderungen bleiben erhalten.', true, false);
    } finally {
      root.clearTimeout(timer); stopTargetsLoading = false; target.setAttribute('aria-busy', 'false');
    }
  }
  function updateSchedule() {
    var mode = controlState(controls('schedule_mode'));
    all('[data-schedule-panel]').forEach(function (panel) { panel.classList.toggle('schedule-hidden', panel.dataset.schedulePanel !== mode); });
    var allMonths = app.querySelector('[name="schedule_months"][value="*"]');
    all('[name="schedule_months"]:not([value="*"])').forEach(function (input) { input.disabled = !!(allMonths && allMonths.checked); });
  }
  function enhanceTables(target) {
    uiEnhanceRows(target);
    all('table', target).forEach(function (table) {
      var headings = all('thead th', table).map(function (th) { return th.textContent.trim(); });
      all('tbody tr', table).forEach(function (row) { Array.from(row.children).forEach(function (cell, index) { if (!cell.dataset.label && headings[index] && !cell.hasAttribute('colspan')) cell.dataset.label = headings[index]; }); });
    });
  }
  function positionInfoBubble(help) {
    var bubble = help.querySelector('.info-bubble'); if (!bubble) return;
    bubble.style.marginLeft = '0px'; bubble.style.maxHeight = ''; bubble.classList.remove('info-bubble-above');
    var anchor = help.getBoundingClientRect(), rect = bubble.getBoundingClientRect();
    var dialog = help.closest('dialog[open]'), bounds = dialog && dialog.getBoundingClientRect();
    var left = bounds ? bounds.left : 0, right = bounds ? bounds.right : root.innerWidth;
    var below = Math.max(0, (bounds ? bounds.bottom : root.innerHeight) - anchor.bottom - 20);
    var above = Math.max(0, anchor.top - (bounds ? bounds.top : 0) - 20);
    var useAbove = rect.height > below && above > below;
    if (useAbove) bubble.classList.add('info-bubble-above');
    bubble.style.maxHeight = Math.floor(useAbove ? above : below) + 'px'; bubble.style.overflowY = 'auto';
    rect = bubble.getBoundingClientRect();
    var shift = Math.min(0, right - 12 - rect.right);
    if (rect.left + shift < left + 12) shift += left + 12 - rect.left - shift;
    bubble.style.marginLeft = shift + 'px';
  }
  function infoEvent(event) { var help = event.target.closest('.info-help'); if (help) positionInfoBubble(help); }
  document.addEventListener('pointerover', infoEvent);
  document.addEventListener('focusin', infoEvent);
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (uiCompact && uiStep.startsWith('help:') && uiBackIf(uiStep)) {
      event.preventDefault();
      if (document.activeElement && document.activeElement.closest('.info-help')) document.activeElement.blur();
      return;
    }
    all('.info-help.is-open').forEach(function (help) { help.classList.remove('is-open'); help.querySelector('.info-button').setAttribute('aria-expanded', 'false'); });
    if (document.activeElement && document.activeElement.closest('.info-help')) document.activeElement.blur();
  });
  root.addEventListener('resize', function () { all('.info-help').filter(function (help) { return help.matches(':hover') || help.contains(document.activeElement); }).forEach(positionInfoBubble); });
  function byteLabel(bytes) { if (bytes === null || bytes === undefined) return 'unbekannt'; var value = Number(bytes), unit = 0, units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']; while (value >= 1024 && unit < 4) { value /= 1024; unit += 1; } return value.toLocaleString('de-CH', { maximumFractionDigits: 2 }) + ' ' + units[unit]; }
  function reportRows(target, headers, rows) {
    var table = el('table', undefined, 'report-table'), head = el('thead'), body = el('tbody'), tr = el('tr');
    headers.forEach(function (header) { tr.append(el('th', header)); }); head.append(tr);
    rows.forEach(function (row) { var line = el('tr'); row.forEach(function (value, index) { var td = el('td', String(value === undefined || value === null ? '' : value)); td.dataset.label = headers[index]; line.append(td); }); body.append(line); }); table.append(head, body); target.append(table);
  }
  function addReportDeletion(target, actions, context) {
    var button = el('button', 'Prüfbericht löschen', 'danger');
    button.type = 'button'; button.dataset.role = 'none'; button.id = 'delete-verification-report';
    button.disabled = deletingReports.has(context.token);
    button.addEventListener('click', async function () {
      var intent = navigation(button), sequence = reportSequence;
      function current() { return context === displayedVerification && context.epoch === backupListTargetEpoch &&
        !backupListTargetWrites && !target.hidden && sequence === reportSequence &&
        (!context.task || (currentTask === context.task && !byId('integrity-report-form').hidden && byId('integrity-report-form').elements.backup_id.value === context.id)); }
      if (!current() || deletingReports.has(context.token) || !root.confirm('Den angezeigten Prüfbericht für Backup „' + context.id +
          '“ wirklich löschen? Nur der gespeicherte Prüfbericht wird entfernt. Backup, Prüfsummen-Vergleichsbasis und persönliche Restore-Testeinträge bleiben erhalten.')) return;
      deletingReports.add(context.token); button.disabled = true; busyCount += 1;
      try {
        var csrf = await refreshCSRF();
        if (!current()) return; // The panel, saved target or selected task changed while confirming the session.
        var body = new URLSearchParams({action:'delete-verification-report', backup_id:context.id, report_token:context.token, confirm_delete_report:'1', csrf_token:csrf});
        var reply = await request('delete-verification-report', {}, {method:'POST', headers:{'X-CSRF-Token':csrf}, body:body});
        if (reply.ok !== true || reply.deleted !== true || reply.backup_id !== context.id || reply.report_token !== context.token)
          throw new Error('Die Löschung konnte dem angezeigten Bericht nicht zugeordnet werden. Bitte den Prüfbericht erneut öffnen.');
        deletedReports.add(context.token);
        // A fresh/newer report or another result must never be cleared by this receipt.
        if (!displayedVerification || displayedVerification.token !== context.token) return;
        if (target.hidden) { discardReportContent(); setView('operation-result', false, false); return; }
        prepareReport(null);
        target.append(el('h3', 'Prüfbericht gelöscht'), el('p', 'Der angezeigte Prüfbericht für Backup „' + context.id + '“ wurde gelöscht. Backup, Vergleichsbasis und persönliche Restore-Testeinträge bleiben erhalten.'));
        focusView(target, intent);
      } catch (error) {
        if (current()) feedback(error.message + ' Bitte den Prüfbericht erneut öffnen, um den aktuellen Stand zu sehen.', 'error', undefined, intent);
      } finally {
        deletingReports.delete(context.token); busyCount -= 1;
        var retry = byId('delete-verification-report');
        if (retry && displayedVerification && displayedVerification.token === context.token) retry.disabled = false;
      }
    });
    actions.append(button);
  }
  function renderReport(action, data, opener, intent, reportTask) {
    var target = prepareReport(opener);
    if (action === 'verification-report') {
      displayedVerification = {id:data.backup_id, token:data.report_token, task:reportTask || '', epoch:backupListTargetEpoch};
      data = Object.assign({}, data); delete data.report_token; // Transport-only revision, not part of the downloadable report.
    }
    if (action === 'backup-preview') {
      target.append(el('h3', 'Vorschau des nächsten Backups'), el('p', 'Gespeicherter Stand: ' + backupModeLabel(data.backup_mode) + ' / ' + metadataLabel(data.metadata_mode)));
      if (data.preflight && data.preflight.status === 'error') target.append(el('p', 'Backup noch nicht möglich: Bitte die folgenden Prüfergebnisse beachten.'));
      renderPreflightChecks(target, data.preflight, false);
      target.append(el('p', data.full_baseline_required ? 'Eine neue vollständige Basiskopie ist erforderlich. Dieser Lauf benötigt Platz für alle ausgewählten Daten. Erst danach können passende Sicherungsstände unveränderte Daten gemeinsam nutzen.' : 'Inkrementelle Referenz: ' + (data.reference_id || 'keine')));
      target.append(el('p', 'Verfügbar: ' + byteLabel(data.available_mb == null ? null : data.available_mb * 1048576) + ' · geschätzte Basiskopie: ' + byteLabel(data.baseline_estimate_mb == null ? null : data.baseline_estimate_mb * 1048576)));
      reportRows(target, ['Datenquelle', 'Im Backup', 'Grund'], (data.source_volumes || []).map(function (volume) { return [volume.path, volume.included ? 'Ja' : 'Nein', volume.reason]; }));
      var exclusions = el('details'), list = el('ul'); exclusions.append(el('summary', 'Wirksame Ausschlüsse')); (data.excludes || []).forEach(function (rule) { list.append(el('li', rule)); }); exclusions.append(list); target.append(exclusions);
      renderMetadataProbe(target, data.metadata_probe || (data.preflight || {}).metadata_probe);
    } else if (action === 'storage-info') {
      target.append(el('h3', 'Speicherbelegung'), el('p', 'Backups ohne doppelt gezählte Hardlinks: ' + byteLabel(data.backups_unique_allocated_bytes) + ' · Exporte: ' + byteLabel(data.exports_bytes) + ' · fehlgeschlagene Backups: ' + byteLabel(data.failed_bytes)));
      target.append(el('p', 'Logische Dateigrösse und belegter Speicher unterscheiden sich. Gemeinsam genutzte Dateien dürfen nicht pro Snapshot aufsummiert werden.'));
      target.append(el('p', 'Zusatzbedarf des nächsten Laufs: noch nicht sicher bestimmbar. Eine Schätzung für eine neue Basiskopie steht in der Sicherungsvorschau.'));
      if (data.root_state) target.append(el('p', 'Auf dem LoxBerry-System: Protokolle ' + byteLabel(data.root_state.logs_bytes) + ' · Quarantäne ' + byteLabel(data.root_state.quarantine_bytes) + ' · gespeicherte Prüfsummen ' + byteLabel(data.root_state.integrity_bytes) + ' · freier Speicherplatz ' + byteLabel(data.root_state.free_bytes)));
      reportRows(target, ['Backup', 'Status', 'Logische Grösse', 'Belegte Blöcke', 'Geteilte Dateien'], (data.backups || []).map(function (item) { return [item.backup_id, item.status, byteLabel(item.logical_bytes), byteLabel(item.allocated_bytes), item.shared_file_count]; }));
    } else if (/^(maintenance-preview|maintenance-run|runtime-cleanup-preview|runtime-cleanup-run)$/.test(action)) {
      target.append(el('h3', data.applied ? 'Wartung abgeschlossen' : 'Löschvorschau – noch nichts gelöscht'));
      reportRows(target, ['Bleibt erhalten', 'Grund'], (data.keep || []).map(function (item) { return [item.backup_id, (item.reasons || []).join(', ')]; }));
      reportRows(target, ['Zur Löschung vorgesehen', 'Status', 'Belegte Blöcke'], (data.delete || []).map(function (item) { return [item.backup_id, item.status, byteLabel(item.allocated_bytes)]; }));
      if (!data.applied && data.preview_digest && ((data.delete || []).length || (data.artifacts || []).length || (data.files || []).length)) {
        var form = el('form'); form.method = 'post'; form.dataset.ajax = 'false'; form.append(csrfFields());
        [['action', action.indexOf('runtime-') === 0 ? 'runtime-cleanup-run' : 'maintenance-run'], ['preview_digest', data.preview_digest]].forEach(function (item) { var input = el('input'); input.type = 'hidden'; input.name = item[0]; input.value = item[1]; form.append(input); });
        var button = el('button', 'Genau diese Löschvorschau ausführen', 'danger'); button.type = 'submit'; form.append(button); target.append(form);
      }
      if (data.artifacts && data.artifacts.length) reportRows(target, ['Weitere Bereinigung', 'Typ'], data.artifacts.map(function (item) { return [item.path || item.name, item.kind || item.type]; }));
      if (data.files) reportRows(target, ['Laufzeitdatei', 'Bereich', 'Grösse'], data.files.map(function (item) { return [item.name, item.directory, byteLabel(item.size_bytes)]; }));
    } else if (action === 'verification-report' || action === 'inspect-backup' || action === 'record-restore-test') {
      target.append(el('h3', action === 'record-restore-test' ? 'Persönlicher Restore-Test' : action === 'verification-report' ? 'Integritätsbericht' : 'Strukturprüfung'));
      if (action === 'verification-report') target.append(el('p', 'Backup: ' + (data.backup_id || 'unbekannt')),
        el('p', 'Zuletzt gespeicherter Bericht am eingestellten Backup-Ziel. Bitte das Prüfdatum beachten: Er kann aus einem früheren oder späteren Prüflauf stammen.', 'muted'));
      var statusLabels = { not_checked: 'Kein Prüfbericht der Dateiinhaltsprüfung gespeichert. Dieser Bericht ist von den Hinweisen der Backup-Abschlussprüfung getrennt.', stale: 'Der gespeicherte Bericht lässt sich dem aktuellen Backup-Stand nicht sicher zuordnen. Er bestätigt daher nicht dessen aktuellen Inhalt.', structure_verified: 'Die Repository-Struktur wurde geprüft, jedoch nicht der vollständige Inhalt.', baseline_created: 'Eine Prüfsummen-Basis wurde neu erstellt. Erst spätere Prüfungen vergleichen die Dateien mit diesem Stand. Dies bestätigt nicht rückwirkend die ursprüngliche Sicherung.', baseline_exists: 'Eine Prüfsummen-Basis ist vorhanden. Es wurde kein neuer Inhaltsvergleich durchgeführt.', verified: data.verification_scope === 'entire-shared-repository-data' ? 'Die Datenintegrität des gemeinsamen Repositorys wurde geprüft.' : 'Die Dateien stimmen mit der gespeicherten Prüfsummen-Basis überein.', changed: 'Abweichungen von der gespeicherten Prüfsummen-Basis gefunden. Bitte die Details prüfen.', error: 'Die Prüfung konnte nicht vollständig durchgeführt werden.' };
      if (action !== 'record-restore-test') target.append(el('p', statusLabels[data.status] || ('Status: ' + (data.status || 'siehe Prüfergebnis'))));
      if (data.message) target.append(el('p', String(data.message), data.status === 'error' ? 'notice error' : 'muted'));
      if (data.restore_test) {
        var manual = data.restore_test;
        target.append(el('p', 'Persönlich dokumentierter Restore-Test: ' + (manual.result === 'passed' ? 'Erfolgreich' : 'Fehlgeschlagen') + ' am ' + uiDisplayDate(manual.tested_at) + '. Vom Plugin nicht überprüft.'));
        if (!manual.applies_to_current_manifest) target.append(el('p', 'Dieser Eintrag bezieht sich auf einen früheren Manifeststand, nicht auf den aktuellen Backup-Stand.'));
      } else target.append(el('p', 'Restore-Test: nicht nachgewiesen. Noch kein persönlicher Testeintrag vorhanden.'));
      target.append(el('p', 'Eine Struktur- oder Prüfsummenprüfung ersetzt keinen erfolgreichen Restore-Test. Persönliche Testeinträge ändern keine Restore-Freigaben.'));
      if (data.restore_test_history && data.restore_test_history.length) reportRows(target, ['Testzeitpunkt (UTC)', 'Persönliches Ergebnis', 'Notiz', 'Aktueller Backup-Stand'], data.restore_test_history.map(function (entry) { return [uiDisplayDate(entry.tested_at), entry.result === 'passed' ? 'Erfolgreich' : 'Fehlgeschlagen', entry.note || '', entry.applies_to_current_manifest ? 'Ja' : 'Nein']; }));
      if (action === 'verification-report' && data.report_available !== false && data.status !== 'not_checked') target.append(el('p', 'Geprüft am: ' + (uiDisplayDate(data.checked_at) || 'unbekannt') + ' · Vergleichsbasis vom: ' + (uiDisplayDate(data.baseline_at) || 'unbekannt')));
      if (data.changes) reportRows(target, ['Datei', 'Änderung'], data.changes.map(function (item) { return [item.path, item.change]; }));
      if (action === 'verification-report' && data.report_available !== false && data.status !== 'not_checked') {
        var actions = el('div', undefined, 'actions');
        var reportText = JSON.stringify(data, null, 2);
        if (reportText.length <= 16777216) {
          reportDownloadUrl = URL.createObjectURL(new Blob([reportText], { type: 'application/json;charset=utf-8' }));
          var download = el('a', 'Prüfbericht herunterladen', 'button-link'); download.id = 'verification-download'; download.href = reportDownloadUrl;
          download.download = String(data.backup_id || 'backup').replace(/[^A-Za-z0-9._-]/g, '_') + '-verification.json'; download.dataset.ajax = 'false'; actions.append(download);
        }
        if (data.report_available === true && validReportBackupId(data.backup_id) &&
            typeof displayedVerification.token === 'string' && displayedVerification.token.length === 64 && /^[a-f0-9]+$/.test(displayedVerification.token)) {
          addReportDeletion(target, actions, displayedVerification);
        }
        if (actions.childElementCount) target.append(actions);
      }
    } else target.append(el('h3', 'Ergebnis'));
    var details = el('details'), raw = el('pre', JSON.stringify(data, null, 2)); details.append(el('summary', 'Technische Details'), raw); target.append(details);
    focusView(target, intent);
  }
  function taskName(task) { return ({ backup: 'Backup', restore: 'Restore', export: 'Export', import: 'Import', verify: 'Integritätsprüfung' })[(task || '').split('-')[0]] || 'Vorgang'; }
  function renderContainerIssues(issues) {
    var panel = byId('task-container-issues'); if (!panel) return;
    var messages = containerIssueMessages(issues), key = JSON.stringify(messages);
    if (panel.dataset.issuesKey === key) return; // Preserve the user's collapsed state while polling.
    panel.dataset.issuesKey = key; panel.replaceChildren(); panel.hidden = !messages.length;
    if (!messages.length) { panel.open = false; return; }
    panel.append(el('summary', 'Fehlerursache: Containerprüfung'));
    messages.forEach(function (message) {
      var item = el('div'); item.append(el('strong', message.title), el('p', 'Ursprüngliche Container-ID: ' + message.id, 'muted'), el('p', message.explanation), el('p', message.advice)); panel.append(item);
    });
    panel.append(el('p', 'Dies beschreibt den Zustand bei der Sicherungsprüfung, nicht zwingend den aktuellen Zustand. Den Schutz nicht durch Abwählen wichtiger Dienste umgehen: Eine laufende Datenbank ist nicht automatisch konsistent gesichert.', 'muted'));
    panel.open = true;
  }
  function selectTask(task, explicit) {
    if (uiLiveBar && task !== uiActiveTask) uiLiveBar.hidden = true;
    if (!task) return;
    if (explicit) { userSelectedTask = true; setView('task-monitor', true, true); }
    if (task === currentTask) return;
    cancelLiveReportRequest();
    if (displayedVerification && displayedVerification.task) { discardReportContent(); setView('operation-result', false, false); }
    currentTask = task; ++taskSelectionEpoch; finalTask = ''; followLog = true; byId('task-log').textContent = 'Log wird geladen...';
    clearBackupProgress();
    byId('integrity-report-form').hidden = true; byId('integrity-report-form').elements.backup_id.value = ''; delete byId('integrity-report-form').dataset.reportTask;
    stopIntegrityPulse();
    byId('integrity-progress-panel').hidden = true; byId('integrity-result').hidden = true;
    renderContainerIssues([]);
    syncActiveTaskLinks(app);
    var input = byId('stop-task-form').querySelector('[name="task"]'); input.value = task; pollTask();
  }
  async function overview() {
    if (overviewInFlight) { overviewRefreshPending = true; return; } overviewInFlight = true;
    var epoch = overviewEpoch;
    try {
      var data = await request('task-overview'), details = byId('overview-detail-values');
      if (epoch !== overviewEpoch) return; // An acknowledgement supersedes older in-flight polls.
      var active = data.active_task && typeof data.active_task === 'object' ? data.active_task.task : data.active_task;
      // Continue live task tracking during target changes, but don't present
      // backup IDs or capacity from the old target as belonging to the new one.
      uiLastOverview = backupListTargetWrites ? null : data; uiOverviewLost = false;
      // An inactive overview is authoritative even when the old log has been pruned.
      // Preserve phase and availability from task-status while the same task is selected.
      if (active) {
        var entry = (data.tasks || []).find(function (item) { return item && item.task === active; });
        if (active !== uiActiveTask || currentTask !== active || (entry && entry.state === 'stale')) {
          uiUpdateLive(active, entry && entry.state);
        }
      } else if (uiActiveTask) uiUpdateLive('');
      uiRenderDashboard();
      backupTaskStates = Array.isArray(data.tasks) ? new Map(data.tasks.filter(function (item) { return item && typeof item.task === 'string'; }).map(function (item) { return [item.task, item.state]; })) : null;
      refreshRunningRows();
      var failure = data.last_failure ? data.last_failure.task + ' · ' + taskStateLabel(data.last_failure.state) : '';
      var failureIssues = containerIssueMessages(data.last_failure && data.last_failure.container_issues);
      if (failureIssues.length) failure += ' · ' + failureIssues.map(function (issue) { return issue.short; }).join('; ') + '. Details im Live-Status dieses Vorgangs.';
      if (data.last_failure && data.last_failure.phase === 'recovery_missing_containers') {
        failure += ' · Frühere Docker-Container sind nicht mehr vorhanden. Nicht wieder gestartet; im Log dokumentiert. Diese veralteten Einträge blockieren keine weiteren Vorgänge.';
      }
      uiRenderOverviewValues(); details.replaceChildren();
      byId('recover-services-form').hidden = !data.pending_service_recovery;
      var failureNotice = byId('overview-last-failure'), failureForm = byId('acknowledge-failure-form');
      var showFailure = !!failure && data.last_failure_acknowledged !== true;
      failureNotice.hidden = !showFailure; failureForm.hidden = !showFailure;
      failureForm.elements.failure_token.value = data.last_failure_token || '';
      failureForm.querySelector('button[type="submit"]').disabled = !/^[a-f0-9]{64}$/.test(data.last_failure_token || '');
      failureNotice.replaceChildren(el('strong', 'Letzter protokollierter Fehler: '), document.createTextNode(failure));
      if (!backupListTargetWrites) appendOverviewValues(details, [['Backup-ID des letzten Erfolgs', data.last_success ? data.last_success.backup_id : 'Noch keines bekannt'],
        ['Backup-Ziel', data.target && data.target.configured ? data.target.path : 'Noch nicht konfiguriert'],
        ['Vorgangsdatei', active || 'Keiner'], ['Letzter Fehler', failure || 'Keiner bekannt']]);
      var select = byId('task-history'), tasks = data.tasks || []; select.replaceChildren(el('option', 'Vorgang auswählen'));
      select.firstChild.value = ''; tasks.forEach(function (item) { var option = el('option', item.task + ' · ' + taskStateLabel(item.state)); option.value = item.task; select.append(option); });
      if (active && !userSelectedTask && (!currentTask || currentTask === finalTask)) selectTask(active, false);
      if (currentTask && !tasks.some(function (item) { return item.task === currentTask; })) { var extra = el('option', currentTask); extra.value = currentTask; select.append(extra); }
      select.value = currentTask;
    } catch (error) {
      if (epoch !== overviewEpoch) return;
      uiOverviewLost = true;
      if (uiActiveTask && uiActiveTask !== currentTask) uiUpdateLive(uiActiveTask, 'unavailable');
      uiRenderDashboard(); uiRenderOverviewValues();
      backupTaskStates = null; refreshRunningRows();
    }
    finally { overviewInFlight = false; if (overviewRefreshPending) { overviewRefreshPending = false; overview(); } }
  }
  function stopIntegrityPulse() {
    var dot = byId('integrity-activity-dot'); if (dot) dot.classList.remove('is-pulsing');
  }
  function stopBackupPulse() {
    var dot = byId('backup-activity-dot');
    dot.classList.remove('is-pulsing'); dot.hidden = true;
  }
  function clearBackupProgress() {
    root.clearTimeout(backupSampleExpiry);
    stopBackupPulse();
    byId('backup-progress-panel').hidden = true;
    var bar = byId('backup-progress'); bar.hidden = true; bar.removeAttribute('value');
    byId('backup-progress-title').textContent = '';
    byId('backup-progress-detail').textContent = '';
  }
  function renderBackupStatus(task, data, content) {
    root.clearTimeout(backupSampleExpiry);
    var update = backupProgressUpdate(backupRecords.get(task), task, data, content);
    if (update) backupRecords.set(task, update);
    if (!update || document.hidden || byId('task-monitor-content').hidden) { clearBackupProgress(); return; }
    var panel = byId('backup-progress-panel'), bar = byId('backup-progress'), dot = byId('backup-activity-dot');
    var p = update.measurement, determinate = update.fresh && p.total > 0;
    panel.hidden = false; bar.hidden = !determinate;
    byId('backup-progress-title').textContent = (p && {
      source_entries:'Quellliste zusammenstellen', archive_bytes:'Portables Archiv schreiben',
      repository_entries:'Quellliste für den Repository-Sicherungsstand prüfen', repository_bytes:'Daten im Repository-Sicherungslauf verarbeiten',
      rsync_entries:'Dateiliste mit rsync abarbeiten'
    }[p.metric]) || (update.phase ? phaseLabel(update.phase) : 'Backup läuft');
    var detail;
    if (determinate) {
      var percent = Math.floor(p.done / p.total * 100); bar.value = percent;
      detail = percent + ' % der Liste (' + p.done.toLocaleString('de-CH') + ' von ' + p.total.toLocaleString('de-CH') +
        ' Einträgen ' + (p.metric === 'repository_entries' ? 'geprüft' : 'bearbeitet') + '). Kein Gesamtfortschritt des Backups.';
    } else {
      bar.removeAttribute('value');
      if (p && !update.fresh) detail = 'Seit ' + (data.now - p.updated_at) + ' Sekunden keine neue Messung. Der Vorgang kann ohne neue Ausgabe weiterarbeiten.';
      else if (p) {
        var count = p.done.toLocaleString('de-CH');
        detail = ({source_entries:count + ' Einträge erfasst', archive_bytes:byteLabel(p.done) + ' ins Archiv geschrieben',
          repository_bytes:byteLabel(p.done) + ' verarbeitet', repository_entries:count + ' Einträge geprüft'})[p.metric] +
          '. Kein Prozentwert für diesen Schritt verfügbar.';
      } else detail = 'Für diesen Schritt liegt kein aktueller Messwert vor. Neue Protokollausgabe kann Aktivität zeigen; die Restdauer ist nicht bekannt.';
    }
    byId('backup-progress-detail').textContent = detail;
    if (update.fresh) {
      // A stalled next HTTP request must not keep an old reading looking live.
      // This timer can only retire a sample; it never advances or animates it.
      backupSampleExpiry = root.setTimeout(function () {
        stopBackupPulse(); bar.hidden = true; bar.removeAttribute('value');
        byId('backup-progress-detail').textContent = 'Seit über 30 Sekunden keine neue Messung. Der Vorgang kann ohne neue Ausgabe weiterarbeiten.';
      }, (31 - (data.now - p.updated_at)) * 1000);
    }
    if (determinate || !update.activity || (reducedMotion && reducedMotion.matches)) stopBackupPulse();
    else { stopBackupPulse(); dot.hidden = false; void dot.offsetWidth; dot.classList.add('is-pulsing'); }
  }
  function cancelLiveReportRequest() {
    if (!liveReportRequest) return;
    if (liveReportRequest.sequence === reportSequence) {
      reportSequence += 1;
      if (byId('action-feedback').dataset.reportSequence === String(liveReportRequest.sequence)) setView('action-feedback', false, false);
    }
    liveReportRequest = null;
  }
  function renderIntegrityStatus(task, state, phase, content, now, backupId) {
    var panel = byId('integrity-progress-panel'), result = byId('integrity-result'), bar = byId('integrity-progress');
    var dot = byId('integrity-activity-dot');
    var reportForm = byId('integrity-report-form');
    var outcome = task.startsWith('verify-') ? integrityOutcome(state, phase) : null;
    var reportAvailable = !!outcome && validReportBackupId(backupId);
    reportForm.hidden = !reportAvailable;
    reportForm.elements.backup_id.value = reportAvailable ? backupId : '';
    if (reportAvailable) { if (reportForm.dataset.reportTask !== task) reportForm.dataset.reportTask = task; }
    else delete reportForm.dataset.reportTask;
    bar.removeAttribute('value'); bar.hidden = true;
    if (!task.startsWith('verify-')) { stopIntegrityPulse(); panel.hidden = true; result.hidden = true; return; }
    if (outcome) {
      stopIntegrityPulse();
      panel.hidden = true;
      result.className = 'notice integrity-result ' + outcome.tone;
      if (byId('integrity-result-title').textContent !== outcome.title) byId('integrity-result-title').textContent = outcome.title;
      if (byId('integrity-result-text').textContent !== outcome.text) byId('integrity-result-text').textContent = outcome.text;
      result.hidden = false;
      byId('task-state').textContent = outcome.title;
      byId('task-state').className = 'task-state state-' + ({info:'info',ok:'finished',warning:'stale',error:'failed'}[outcome.tone]);
      return;
    }
    result.hidden = true;
    panel.hidden = false;
    var update = integrityProgressUpdate(integrityRecords.get(task), integrityProgress(content, now), now);
    var progress = update.progress, detail = byId('integrity-progress-detail'), age = byId('integrity-progress-age');
    if (progress) integrityRecords.set(task, progress);
    dot.hidden = false;
    byId('integrity-progress-title').textContent = progress ? ({structure:'Backup-Struktur prüfen',reading:'Dateiinhalte lesen und Prüfsummen berechnen',comparing:'Prüfsummen auswerten und Ergebnis speichern',repository:'Gemeinsames Repository prüfen'}[progress.phase]) : 'Integritätsprüfung läuft';
    if (!progress) {
      stopIntegrityPulse();
      detail.textContent = 'Für diesen Lauf sind noch keine Fortschrittsdaten verfügbar. Es wird kein Prozentwert geschätzt.';
      age.textContent = 'Der Vorgang kann auch ohne neue Protokollzeile weiterarbeiten.';
      return;
    }
    var seconds = Math.max(0, Math.floor(now - progress.updated_at)), stale = !update.fresh;
    var counts = progress.files_checked.toLocaleString('de-CH') + ' Dateiinhalte vollständig gelesen · ' + byteLabel(progress.bytes_read) + ' gelesen';
    if (progress.phase === 'reading' && progress.bytes_total > 0) {
      stopIntegrityPulse(); dot.hidden = true; bar.hidden = stale;
      var percent = Math.min(100, Math.floor(progress.bytes_read / progress.bytes_total * 100));
      bar.value = percent;
      detail.textContent = percent + ' % der Archivdatei gelesen (' + byteLabel(progress.bytes_read) + ' von ' + byteLabel(progress.bytes_total) + '). Der Prüfabschluss folgt danach.';
    } else if (progress.phase === 'reading' || progress.phase === 'comparing') {
      detail.textContent = counts + (progress.phase === 'reading' ? '. Gesamtumfang nicht vorab ermittelt; kein Prozentwert.' : '. Das Ergebnis steht erst nach Abschluss fest.');
    } else {
      detail.textContent = progress.phase === 'repository' ? 'Diese Prüfung liefert keine laufenden Bytezähler. Es wird kein Prozentwert geschätzt.' : 'Manifest, Sicherungsformat und enthaltene Dateien werden kontrolliert. Danach folgt die Inhaltsprüfung.';
    }
    if (!dot.hidden) {
      if (stale || document.hidden || byId('task-monitor-content').hidden || (reducedMotion && reducedMotion.matches)) stopIntegrityPulse();
      else if (update.changed) {
        // One gentle acknowledgement of a new measured record, never a timer heartbeat.
        stopIntegrityPulse(); void dot.offsetWidth; dot.classList.add('is-pulsing');
      }
    }
    age.textContent = stale ? 'Seit ' + seconds + ' Sekunden keine neue Fortschrittsmeldung. Das kann bei langen Lese- oder Prüfschritten vorkommen; eine fortlaufende Verarbeitung ist damit nicht bestätigt.' : 'Letzte Fortschrittsmeldung vor ' + seconds + ' Sekunden. Die Anzeige basiert auf tatsächlichen Arbeitsschritten.';
  }
  async function pollTask() {
    if (!currentTask || taskInFlight) return; var task = currentTask, epoch = taskSelectionEpoch; taskInFlight = true;
    try {
      var data = await request('task-status', { task: task }); if (epoch !== taskSelectionEpoch) return;
      var state = data.state || 'running', terminal = /^(finished|failed|cleanup_failed|stopped|interrupted|error)$/.test(state);
      byId('task-state').className = 'task-state state-' + state;
      byId('task-state').textContent = taskName(task) + ' ' + taskStateLabel(state);
      if (task === uiActiveTask) uiUpdateLive(task, state, data.phase);
      byId('task-heartbeat').textContent = (data.phase ? 'Phase: ' + phaseLabel(data.phase) + '. ' : '') + (terminal ? 'Die Eingaben auf dieser Seite bleiben erhalten.' : 'Letzte Log-Aktualisierung vor ' + Math.max(0, Number(data.now || 0) - Number(data.mtime || 0)) + ' Sekunden.');
      renderContainerIssues(data.container_issues);
      var content = ''; try { content = new TextDecoder().decode(Uint8Array.from(root.atob(data.content_b64 || ''), function (char) { return char.charCodeAt(0); })); } catch (ignore) { content = data.content || ''; }
      renderBackupStatus(task, data, content);
      renderIntegrityStatus(task, state, data.phase || '', content, Number(data.now || 0), data.verification_backup_id);
      var log = byId('task-log'), left = log.scrollLeft, top = log.scrollTop, atEnd = followLog && logViewport(log.scrollTop, log.clientHeight, log.scrollHeight);
      var normalized = normalizeLogForDisplay(content) || data.error || 'Noch keine Logausgabe vorhanden.';
      if (log.textContent !== normalized) log.textContent = normalized;
      log.scrollLeft = left; log.scrollTop = atEnd ? log.scrollHeight : top;
      var downloadLog = byId('download-task-log'); downloadLog.hidden = data.log_available === false;
      if (downloadLog.hidden) downloadLog.removeAttribute('href'); else downloadLog.href = url('download-log', { task: task });
      byId('stop-task-form').hidden = terminal || task.indexOf('backup-') !== 0;
      byId('stop-task-form').querySelector('[name="task"]').value = task;
      if (terminal && finalTask !== task) { finalTask = task; overviewEpoch += 1; fragment('backup-list', byId('backup-list-body')); overview(); }
    } catch (error) { if (epoch !== taskSelectionEpoch) return;
      if (task === uiActiveTask) uiUpdateLive(task, 'unavailable');
      clearBackupProgress(); stopIntegrityPulse(); byId('task-heartbeat').textContent = 'Status momentan nicht erreichbar; der Vorgang kann weiterlaufen. Automatischer neuer Versuch folgt.'; byId('integrity-progress').hidden = true; }
    finally { taskInFlight = false; if (epoch !== taskSelectionEpoch) pollTask(); }
  }
  function setBusy(form, busy) {
    if (busy) { busyForms.add(form); busyCount += 1; } else { busyForms.delete(form); busyCount = Math.max(0, busyCount - 1); }
    form.setAttribute('aria-busy', busy ? 'true' : 'false');
    if (uiDashboard && form === uiDashboard.start.form) uiRenderDashboard();
    // Keep controls editable: a failed request must not discard a user's newer draft.
  }
  var restorePreviewSequence = 0;
  function restoreChoices(form) {
    return JSON.stringify(['backup_id','restore_destination','restore_volume_map'].map(function (key) { return form.elements[key].value; }));
  }
  function resetRestorePreview(form) {
    restorePreviewSequence += 1; form.elements.preview_binding.value = '';
    form.elements.confirm_restore.checked = false;
    if (form.elements.confirm_degraded) form.elements.confirm_degraded.checked = false;
    form.querySelector('[data-restore-preview]').disabled = false;
    byId('restore-plan-details').open = false; byId('restore-plan-details').hidden = true; byId('restore-plan-output').textContent = '';
    byId('restore-plan-notice').textContent = 'Ziel oder Volume-Zuordnung geändert. Bitte die Vorschau erneut erstellen.';
  }
  async function submitForm(form, intent) {
    if (busyForms.has(form)) return false;
    var action = actionOf(form);
    var changeListTarget = false, listActionEpoch = form.closest('#backup-list-body') ? backupListTargetEpoch : null;
    // Freeze the displayed notice before CSRF refresh; polling may reveal a new one meanwhile.
    var failureToken = action === 'acknowledge-failure' ? form.elements.failure_token.value : '';
    var restoreConfirmation;
    if (action === 'restore-backup') {
      if (!form.elements.preview_binding.value) {
        feedback('Bitte zuerst die Restore-Vorschau für dieses Ziel erstellen und prüfen.', 'warning');
        form.querySelector('[data-restore-preview]').focus(); return false;
      }
      restoreConfirmation = restoreChoices(form);
    }
    if (action === 'backup' && uiCompact && uiActiveTask) { selectTask(uiActiveTask, true); return false; }
    if (action === 'backup' && !requireSaved()) return false;
    if (action === 'maintenance-preview' && !requireSaved()) return false;
    if (action === 'save-config') { var error = validateSettings(states(), repositoryForSettings()); if (error) { uiSettingsError(error, intent); return false; } }
    if (action === 'import-config' && dirty() && !root.confirm('Die importierten Einstellungen ersetzen den gespeicherten Stand und deine ungespeicherten Eingaben. Trotzdem importieren?')) return false;
    var confirmations = { 'delete-backup': 'Dieses Backup dauerhaft löschen? Geschützte Backups und die letzte geeignete Sicherung können nicht gelöscht werden.', 'delete-export': 'Nur dieses Exportarchiv löschen? Das eigentliche Backup bleibt erhalten.', 'restore-backup': 'Restore wirklich starten? Die Systemdateien am Ziel werden überschrieben. Ausschlüsse und Volume-Zuordnung vorher in der Vorschau prüfen.', 'stop-backup': 'Backup stoppen? HostBackup versucht anschliessend, die für dieses Backup gestoppten Dienste und Container anhand des Wiederanlauf-Journals wieder zu starten.', 'maintenance-run': 'Genau die angezeigte Löschvorschau ausführen? Diese Dateien werden dauerhaft entfernt.' };
    if (action === 'runtime-cleanup-run') confirmations[action] = 'Die angezeigten alten Log- und Quarantänedateien endgültig löschen? Offene Wiederanlauf-Journale bleiben erhalten.';
    if (action === 'recover-services') confirmations[action] = 'Die im offenen Wiederanlauf-Journal vermerkten Dienste jetzt erneut starten?';
    if (action === 'restore-backup') confirmations[action] = 'Backup ' + form.elements.backup_id.value + ' auf ' + form.elements.restore_destination.value + ' wiederherstellen? Dateien am Ziel können ersetzt oder gelöscht werden. Es gelten die Volume-Zuordnungen der Vorschau.';
    if (confirmations[action] && !root.confirm(confirmations[action])) return false;
    setBusy(form, true); var submitted, importDraft = action === 'import-config' ? states() : null;
    var outputSequence = ++reportSequence, opener = intent.opener, revealTask = false;
    try {
      var token = await refreshCSRF();
      if (listActionEpoch !== null && listActionEpoch !== backupListTargetEpoch) {
        feedback('Backup-Ziel geändert. Bitte das Backup in der neu geladenen Liste auswählen.', 'warning', undefined, intent); return false;
      }
      if (action === 'restore-backup' && (restoreConfirmation !== restoreChoices(form) || !form.elements.preview_binding.value || !form.elements.confirm_restore.checked)) {
        feedback('Restore nicht gestartet. Bitte Ziel, Vorschau und Bestätigung erneut prüfen.', 'warning', undefined, intent); return false;
      }
      if (action === 'backup' && uiCompact && uiActiveTask) return false;
      if ((action === 'backup' || action === 'maintenance-preview') && !requireSaved(intent)) return false;
      if (action === 'save-config') { var validationError = validateSettings(states(), repositoryForSettings()); if (validationError) { uiSettingsError(validationError, intent); return false; } }
      // One synchronous snapshot: inputs may change while the token request is in flight.
      submitted = states();
      var body = new FormData(form); body.set('csrf_token', token);
      if (action === 'acknowledge-failure') body.set('failure_token', failureToken);
      if (action === 'record-restore-test') {
        var testDate = new Date(body.get('tested_at'));
        if (!Number.isFinite(testDate.getTime())) throw new Error('Bitte einen gültigen Testzeitpunkt angeben.');
        body.set('tested_at', testDate.toISOString());
      }
      if (action === 'maintenance-config') { var policy = {}; Array.from(form.elements).forEach(function (item) { if (labels[item.name]) policy[item.name] = item.type === 'checkbox' ? item.checked : item.type === 'number' ? Number(item.value) : item.value; }); body.set('policy_json', JSON.stringify(policy)); }
      var multipart = form.enctype === 'multipart/form-data';
      changeListTarget = action === 'import-config' || (action === 'save-config' && submitted.backup_root !== initial.backup_root);
      if (changeListTarget) invalidateBackupListTarget();
      feedback('Aktion wird ausgeführt. Eingaben bleiben bei einem Fehler erhalten.');
      var data = await request(action, {}, { method: 'POST', headers: { 'X-HostBackup-Request': '1', 'X-CSRF-Token': token }, body: multipart ? body : new URLSearchParams(body), timeout: multipart || /maintenance-run|save-config|restore-backup/.test(action) ? 3600000 : 120000 });
      if (data.requires_confirmation) { showPreflight(form, data, intent); return false; }
      if (action === 'acknowledge-failure') {
        if (data.failure_token !== failureToken) throw new Error('Die Fehlerbestätigung konnte nicht zugeordnet werden. Bitte die aktuelle Meldung prüfen.');
        overviewEpoch += 1;
        if (form.elements.failure_token.value === failureToken) {
          form.hidden = true; byId('overview-last-failure').hidden = true;
          if (form.contains(document.activeElement)) byId('overview-details').querySelector('summary').focus({ preventScroll: true });
        }
        feedback(data.message, 'ok', undefined, intent); overview();
      } else if (action === 'save-config' || action === 'maintenance-config') {
        Object.keys(submitted).forEach(function (name) { if (controls(name).some(function (item) { return item.form === form; })) { initial[name] = submitted[name]; updateDirty(initial, changed, name, controlState(controls(name)), new Date()); } });
        if (action === 'save-config') { pendingDraft = false; pendingImport = false; }
        renderDirty(); clearPreflight(); fragment('target-notice', byId('target-notice'));
        ++overviewEpoch; overview();
        if (action === 'save-config' && byId('portable-repository-panel')) { repositoryState = null; repositoryStatusTarget = null; renderRepositoryStatus(); if (!byId('portable-repository-panel').hidden) loadRepositoryStatus(); }
        feedback(dirty() ? 'Gespeichert. Währenddessen geänderte Eingaben sind noch ungespeichert.' : 'Einstellungen gespeichert. Backups verwenden jetzt diesen Stand.', 'ok', undefined, intent);
      } else if (action === 'import-config') {
        // Only this explicitly requested replacement navigates; never task completion.
        if (JSON.stringify(importDraft) !== JSON.stringify(states())) { pendingImport = true; feedback('Import gespeichert. Inzwischen wurden weitere Eingaben geändert; diese bleiben hier erhalten. Zum Anzeigen des importierten Stands die Seite nach dem Sichern deiner Eingaben neu laden.', 'warning'); }
        else { changed = {}; pendingDraft = false; intentionalNavigation = true; root.location.assign(root.location.pathname + '#backup-settings'); }
      } else {
        if (data.redirect) { var redirect = new URL(data.redirect, root.location.href), task = redirect.searchParams.get('active_task');
          // Show a confirmed start immediately, even after navigation. Invalidate
          // any outstanding pre-start overview without moving the user's focus.
          if (task && /^(backup|restore-backup|restore-files|start-export|import|verify-backup)$/.test(action)) {
            overviewEpoch += 1; uiUpdateLive(task, 'starting');
          }
          if (task && outputSequence === reportSequence && mayReveal(intent)) {
          selectTask(task, false); userSelectedTask = false;
          // Only a successful explicit start changes the view. Polling never
          // opens closed panels or repeatedly steals the user's scroll position.
          if (/^(backup|restore-backup|restore-files|start-export|import|verify-backup)$/.test(action)) {
            reportSequence += 1; clearPreflight(); setView('operation-result', false, false);
            byId('overview-details').open = false; revealTask = true;
          }
        } }
        // Some writes also return internal JSON. Only real reports belong in
        // the result panel; for e.g. protection the useful result is the notice.
        var hasReport = !!data.data && /^(maintenance-preview|maintenance-run|runtime-cleanup-run|record-restore-test)$/.test(action);
        feedback(data.message || 'Aktion abgeschlossen bzw. im Hintergrund gestartet.', 'ok', undefined, revealTask || hasReport ? null : intent);
        if (hasReport && outputSequence === reportSequence) renderReport(action, data.data, opener, intent);
        if (revealTask) setView('task-monitor', true, true);
        fragment('backup-list', byId('backup-list-body')); overview(); pollTask();
      }
      return true;
    } catch (error) {
      feedback(error.message + ' Deine Eingaben wurden nicht verworfen.', 'error', undefined, detailedError(error) ? null : intent);
      if (action === 'acknowledge-failure') { overviewEpoch += 1; overview(); }
      else if (outputSequence === reportSequence) renderRequestError(error, opener, intent);
      return false;
    }
    finally {
      setBusy(form, false);
      if (changeListTarget && --backupListTargetWrites === 0 && !intentionalNavigation) {
        ++overviewEpoch; fragment('backup-list', byId('backup-list-body')); overview();
      }
    }
  }
  document.addEventListener('submit', async function (event) {
    var form = event.target; if (!app.contains(form)) return;
    var intent = navigation(event.submitter);
    if ((form.method || 'get').toLowerCase() !== 'post') {
      if (!form.classList.contains('operation-form')) { uiRememberChild(form); return; }
      event.preventDefault(); var params = Object.fromEntries(new FormData(form)), sequence = ++reportSequence, opener = intent.opener;
      var reportTask = form.id === 'integrity-report-form' ? form.dataset.reportTask : '', readEpoch = backupListTargetEpoch;
      if (params.action === 'verification-report' && (backupListTargetWrites || !validReportBackupId(params.backup_id))) return;
      if (form.id === 'integrity-report-form' && (!reportTask || reportTask !== currentTask || form.hidden || !validReportBackupId(params.backup_id))) return;
      if (reportTask) liveReportRequest = {sequence:sequence,task:reportTask};
      var reportIsCurrent = function () { return sequence === reportSequence && readEpoch === backupListTargetEpoch && (!reportTask ||
        (reportTask === currentTask && form.dataset.reportTask === reportTask && form.elements.backup_id.value === params.backup_id && !form.hidden && !byId('task-monitor-content').hidden)); };
      feedback('Prüfergebnis wird geladen...', undefined, sequence);
      try {
        var result = await request(params.action, params);
        if (reportIsCurrent()) {
          if (params.action === 'verification-report' && (!result || result.backup_id !== params.backup_id)) throw new Error('Der Prüfbericht gehört nicht zum ausgewählten Backup. Bitte erneut laden.');
          if (params.action === 'verification-report' && deletedReports.has(result.report_token)) throw new Error('Dieser Prüfbericht wurde inzwischen gelöscht. Bitte den aktuellen Stand erneut laden.');
          setView('action-feedback', false, false); renderReport(params.action, result, opener, intent, reportTask);
        }
      } catch (error) { if (reportIsCurrent()) feedback(error.message, 'error', undefined, intent); }
      finally { if (liveReportRequest && liveReportRequest.sequence === sequence) liveReportRequest = null; }
      return;
    }
    event.preventDefault();
    if (/^repository-(?:init|key-export|confirm-key)$/.test(actionOf(form))) { await submitRepositoryForm(form, intent); return; }
    if (form.id === 'settings-save-form' && byId('maintenance-settings-form')) {
      var maintenance = byId('maintenance-settings-form');
      if (uiCompact && Object.keys(changed).some(function (name) { return controls(name).some(function (control) { return control.form === maintenance; }); }) && !maintenance.reportValidity()) return;
      if (await submitForm(form, intent)) { var advanced = byId('maintenance-settings-form'); if (Object.keys(changed).some(function (name) { return controls(name).some(function (control) { return control.form === advanced; }); })) await submitForm(advanced, intent); }
    } else await submitForm(form, intent);
  });
  document.addEventListener('input', onSettingChange);
  document.addEventListener('change', onSettingChange);
  document.addEventListener('click', async function (event) {
    if (!app.contains(event.target)) return;
    var intent = navigation(event.target.closest('button,a'));
    var folder = event.target.closest('#backup-browser a[href$="#backup-browser"]');
    if (uiCompact && folder && event.button === 0 && !event.defaultPrevented && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
      var next = new URL(folder.href, root.location.href);
      if (next.origin === root.location.origin && next.pathname === root.location.pathname && next.searchParams.has('browse_id')) {
        uiChildLink('backup-browser', next.searchParams.get('browse_id'));
      }
    }
    var progressButton = event.target.closest('[data-show-backup-progress]');
    if (progressButton && !progressButton.hidden) {
      var runningId = progressButton.closest('tr[data-live-backup]').dataset.liveBackup;
      if (validReportBackupId(runningId)) selectTask('backup-' + runningId + '.log', true);
      return;
    }
    var shortcut = event.target.closest('.section-shortcuts a');
    if (shortcut && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && event.button === 0) {
      event.preventDefault(); var section = byId(shortcut.hash.slice(1));
      if (section && section.id === 'task-monitor') setView(section.id, true, true);
      else focusView(section);
      return;
    }
    if (event.target.closest('#backup-list-retry')) { if (byId('backup-list-retry').getAttribute('aria-busy') !== 'true') { await fragment('backup-list', byId('backup-list-body')); focusView(byId('backup-list-tools'), intent); } return; }
    var close = event.target.closest('[data-close-view]');
    if (close && app.contains(close)) {
      event.preventDefault();
      if (uiCompact && uiChild && close.dataset.closeView === uiChild && !uiStep && root.location.hash === '#' + uiChild) {
        root.history.back(); return;
      }
      if (close.dataset.closeView === 'operation-result' && uiCloseResultStep()) return;
      if (close.dataset.closeView === 'operation-result') reportSequence += 1;
      if (close.dataset.closeView === 'action-feedback' && byId('action-feedback').dataset.reportSequence === String(reportSequence)) reportSequence += 1;
      setView(close.dataset.closeView, false, true); return;
    }
    var show = event.target.closest('[data-show-view], #operation-result-toggle');
    if (show && app.contains(show)) { event.preventDefault(); setView(show.dataset.showView || 'operation-result', true, true); return; }
    if (event.target.closest('#task-monitor-toggle')) { event.preventDefault(); setView('task-monitor', byId('task-monitor-content').hidden, false); return; }
    var helpText = event.target.closest('.info-bubble');
    if (helpText) { event.preventDefault(); helpText.focus({ preventScroll: true }); return; }
    if (event.target.closest('[data-archive-profile-draft]')) {
      event.preventDefault();
      [['metadata_mode', 'portable-archive'], ['backup_mode', 'full']].forEach(function (choice) { var control = controls(choice[0]).find(function (item) { return item.value === choice[1]; }); if (control) { control.checked = true; control.dispatchEvent(new Event('change', { bubbles: true })); } });
      updateMetadataSelection(); feedback('Portable Sicherung und Vollbackup sind ausgewählt, aber noch nicht gespeichert. Bitte Änderungen speichern und danach „Nächstes Backup prüfen“ ausführen. Der System-Restore ist nur offline möglich.', undefined, undefined, intent); return;
    }
    var resetSource = event.target.closest('[data-source-reset]');
    if (resetSource) { event.preventDefault(); var sourceInput = byId('source-selection-json'), selectedSources = sourceSelection(sourceInput.value); delete selectedSources.overrides[resetSource.dataset.sourceReset]; sourceInput.value = JSON.stringify(sourceSelection(selectedSources)); updateDirty(initial, changed, sourceInput.name, sourceInput.value, new Date()); renderSources(); renderDirty(); clearPreflight(); focusSourceChoice(resetSource.dataset.sourceReset); return; }
    if (event.target.closest('#source-selection-reload')) { event.preventDefault(); await loadSources(); focusView(byId('source-selection-notices').textContent ? byId('source-selection-notices') : byId('source-volume-list'), intent); return; }
    if (event.target.closest('#repository-status-refresh')) { event.preventDefault(); await loadRepositoryStatus(); focusView(byId('repository-status'), intent); return; }
    var retryTargetNotice = event.target.closest('[data-target-notice-retry]');
    if (retryTargetNotice) { event.preventDefault(); var targetNotice = byId('target-notice'); if (targetNotice.getAttribute('aria-busy') === 'true') return; retryTargetNotice.disabled = true; await fragment('target-notice', targetNotice); focusView(targetNotice, intent); return; }
    var info = event.target.closest('.info-button');
    if (info) {
      event.preventDefault();
      var help = info.closest('.info-help'), previousUI = uiCompact ? uiSnapshot() : null;
      var key = 'help:' + info.getAttribute('aria-describedby');
      if (help.classList.contains('is-open') && uiBackIf(key)) { info.blur(); return; }
      var shown = help.classList.toggle('is-open');
      info.setAttribute('aria-expanded', shown ? 'true' : 'false');
      if (shown) positionInfoBubble(help); else info.blur();
      if (previousUI) uiDisclosureStep(previousUI, help, shown ? key : '');
      return;
    }
    var picker = event.target.closest('[data-backup-root]');
    if (picker) { event.preventDefault(); setBackupRoot(picker.dataset.backupRoot); return; }
    var preset = event.target.closest('[data-stop-target-preset]');
    var stopRetry = event.target.closest('[data-stop-target-retry]');
    if (stopRetry) { event.preventDefault(); await loadStopTargets(); focusView(byId('stop-targets-status'), intent); return; }
    if (preset) { event.preventDefault(); all('[name="stop_targets"]').forEach(function (box) { box.checked = preset.dataset.stopTargetPreset === 'recommended' && box.dataset.recommended === '1'; }); updateDirty(initial, changed, 'stop_targets', controlState(controls('stop_targets')), new Date()); renderDirty(); return; }
    var load = event.target.closest('[data-load-action]');
    if (load) {
      event.preventDefault(); if (load.dataset.loadAction === 'backup-preview' && !requireSaved()) return;
      var sequence = ++reportSequence; load.dataset.pending = '1'; load.disabled = true; feedback('Ergebnis wird berechnet...', undefined, sequence);
      try {
        var report = await request(load.dataset.loadAction, {}, { timeout: 3600000 });
        if (sequence === reportSequence) { setView('action-feedback', false, false); renderReport(load.dataset.loadAction, report, load, intent); }
      } catch (error) { if (sequence === reportSequence) { feedback(error.message, 'error', undefined, detailedError(error) ? null : intent); renderRequestError(error, load, intent); } }
      finally { delete load.dataset.pending; load.disabled = false; if (uiDashboard && load === uiDashboard.preview) uiRenderDashboard(); } return;
    }
    var preview = event.target.closest('[data-restore-preview]');
    if (preview) {
      var form = preview.closest('form'), plan = byId('restore-plan-details'); preview.disabled = true;
      var generation = ++restorePreviewSequence, choices = restoreChoices(form);
      form.elements.preview_binding.value = '';
      byId('restore-plan-notice').textContent = 'Die Vorschau verändert keine Dateien.';
      var beforePlan = uiCompact && !plan.open && uiSnapshot();
      plan.hidden = false; plan.open = true; byId('restore-plan-output').hidden = false; byId('restore-plan-output').textContent = 'Restore-Vorschau wird berechnet...';
      if (beforePlan) uiPush(beforePlan, uiDetailsKey(plan));
      focusView(plan, intent);
      try {
        var data = new FormData(form), result = await request('restore-plan', { backup_id: data.get('backup_id'), destination: data.get('restore_destination'), volume_map: data.get('restore_volume_map') }, { timeout: 3600000 });
        // Do not reopen a preview the user collapsed while waiting.
        if (generation !== restorePreviewSequence || choices !== restoreChoices(form)) return;
        if (!result || !result.text || !/^[a-f0-9]{64}$/.test(result.preview_binding || '')) throw new Error('Keine gültige Restore-Vorschau erhalten. Bitte erneut prüfen.');
        form.elements.preview_binding.value = result.preview_binding;
        byId('restore-plan-notice').textContent = 'Vorschau für Backup ' + data.get('backup_id') + ' auf Ziel ' + data.get('restore_destination') + '.';
        byId('restore-plan-output').textContent = result.text;
      } catch (error) { if (generation === restorePreviewSequence) { byId('restore-plan-output').textContent = error.message; feedback(error.message, 'error'); } }
      finally { if (generation === restorePreviewSequence) preview.disabled = false; }
    }
  });
  function setBackupRoot(path) { var input = byId('backup-root-input'); if (input && path) { input.value = path; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); input.focus(); } }
  document.addEventListener('dragstart', function (event) { var picker = event.target.closest('[data-backup-root]'); if (picker && event.dataTransfer) event.dataTransfer.setData('text/plain', picker.dataset.backupRoot); });
  byId('backup-root-input').addEventListener('dragover', function (event) { event.preventDefault(); });
  byId('backup-root-input').addEventListener('drop', function (event) { event.preventDefault(); setBackupRoot(event.dataTransfer.getData('text/plain')); });
  byId('settings-change-toggle').addEventListener('click', function () {
    var open = byId('settings-change-list').hidden;
    if (!open && uiBackIf('changes')) return;
    var before = uiCompact && uiSnapshot();
    uiChangeList(open);
    if (before) uiPush(before, open ? 'changes' : '');
  });
  byId('task-history').addEventListener('change', function () { selectTask(this.value, true); });
  byId('task-log').addEventListener('scroll', function () { followLog = logViewport(this.scrollTop, this.clientHeight, this.scrollHeight); });
  byId('overview-details').addEventListener('toggle', function () { if (!this.open) { reportSequence += 1; setView('operation-result', false, false); } });
  byId('log-follow').addEventListener('click', function () { followLog = true; byId('task-log').scrollTop = byId('task-log').scrollHeight; });
  root.addEventListener('beforeunload', function (event) { if (!intentionalNavigation && (dirty() || busyCount || pendingImport)) { event.preventDefault(); event.returnValue = ''; } });
  root.addEventListener('pagehide', function () { if (reportDownloadUrl) URL.revokeObjectURL(reportDownloadUrl); });
  root.addEventListener('focus', function () { refreshCSRF().catch(function () {}); overview(); });
  byId('integrity-activity-dot').addEventListener('animationend', stopIntegrityPulse);
  byId('backup-activity-dot').addEventListener('animationend', stopBackupPulse);
  if (reducedMotion && reducedMotion.addEventListener) reducedMotion.addEventListener('change', function () { stopIntegrityPulse(); stopBackupPulse(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { clearBackupProgress(); stopIntegrityPulse(); } else { refreshCSRF().catch(function () {}); overview(); pollTask(); } });
  // The native fragment works before JS. On a fresh navigation, it can drift
  // out of view when the async backup table or other panels above it grow.
  // Repair only this explicit landing, never Back/Forward or a user's scroll.
  var hashTarget = root.location.hash.slice(1), entry = root.performance && root.performance.getEntriesByType && root.performance.getEntriesByType('navigation')[0];
  var landing = /^(backup-browser|restore-panel|restore-plan-notice|task-monitor|backups|backup-settings|operational-overview|server-action-notice)$/.test(hashTarget) && (!entry || entry.type === 'navigate') ? byId(hashTarget) : null;
  var landingIntent = navigation(), landingFocused = false;
  function settleLanding() {
    if (!landing || !mayReveal(landingIntent)) return;
    root.requestAnimationFrame(function () {
      if (root.location.hash !== '#' + landing.id || !mayReveal(landingIntent) || !landing.getClientRects().length) return;
      var top = landing.getBoundingClientRect().top;
      var canScrollDown = root.scrollY + root.innerHeight < document.documentElement.scrollHeight - 1;
      if (!landingFocused || top < -1 || (canScrollDown && top > root.innerHeight * 0.4)) focusView(landing, landingIntent);
      landingFocused = true;
    });
  }
  uiInitialize();
  settleLanding();
  capture(); renderDirty(); updateSchedule(); updateMetadataSelection(); enhanceTables(app); byId('stop-task-form').hidden = true;
  var repositoryPanel = byId('portable-repository-panel');
  if (repositoryPanel) { renderRepositoryStatus(); repositoryPanel.addEventListener('toggle', function () { if (this.open && !repositoryState) loadRepositoryStatus(); }); if (repositoryPanel.open) loadRepositoryStatus(); }
  try { renderSources(); } catch (error) { feedback(error.message, 'error'); } loadSources().then(settleLanding);
  fragment('target-notice', byId('target-notice')).then(settleLanding); fragment('backup-list', byId('backup-list-body')).then(settleLanding); fragment('stop-targets', byId('stop-targets-list')).then(settleLanding);
  overview().then(settleLanding); pollTask().then(settleLanding); root.setInterval(function () { if (!document.hidden) { overview(); pollTask(); } }, 5000);
  root.setInterval(function () { if (!document.hidden) refreshCSRF().catch(function () {}); }, 1800000);
}(typeof window === 'undefined' ? globalThis : window));
