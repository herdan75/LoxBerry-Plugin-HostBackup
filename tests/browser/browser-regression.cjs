'use strict';
// Actual CGI render + production JS/CSS, isolated loopback HTTP fixtures only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const repo = path.resolve(__dirname, '../..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hostbackup-browser-'));
const posix = value => value.replace(/\\/g, '/');
const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
const perlLib = ['tests/browser/perl','tests/perl-stub','tests/perl'].join(':');
const cgiSource=fs.readFileSync(path.join(repo,'webfrontend/htmlauth/index.cgi'),'utf8');
const sourceValidator=cgiSource.match(/^sub source_selection_json \{[\s\S]*?^\}/m)[0];
const runtimeLogsValidator=cgiSource.match(/^sub runtime_logs_import_arg \{[\s\S]*?^\}/m)[0];
const publicRepositoryStatus=cgiSource.match(/^sub repository_public_status \{[\s\S]*?^\}/m)[0];
const portableSettingsValidator=cgiSource.match(/^sub portable_settings_error \{[\s\S]*?^\}/m)[0];
const validatorProgram='use strict; use warnings; use JSON::PP;\n'+sourceValidator+'\n'+runtimeLogsValidator+'\n'+publicRepositoryStatus+'\n'+String.raw`
die "legacy runtime import default" unless runtime_logs_import_arg({}) eq 'false';
die "runtime true changed" unless runtime_logs_import_arg({include_runtime_logs=>JSON::PP::true}) eq 'true';
die "runtime false changed" unless runtime_logs_import_arg({include_runtime_logs=>JSON::PP::false}) eq 'false';
for my $bad ('false', 'true', 0, 1, undef, [], {}) {
  eval { runtime_logs_import_arg({include_runtime_logs=>$bad}) }; die "invalid runtime flag accepted" unless $@;
}
my $public=repository_public_status({initialized=>JSON::PP::true,key_confirmed=>JSON::PP::false,key_exported=>JSON::PP::true,available=>JSON::PP::true,repository_id=>'fixture',engine_version=>'0.19.1',secret=>'NEVER-PUBLIC',password=>'NEVER-PUBLIC',message=>'NEVER-PUBLIC'});
die "repository status leaks extra fields" unless join(',',sort keys %$public) eq 'available,engine_version,initialized,key_confirmed,key_exported,repository_id';
die "repository status booleans changed" unless $public->{initialized} && !$public->{key_confirmed};
die "truthy string accepted as capability" if repository_public_status({available=>'false'})->{available};
eval { repository_public_status([]) }; die "invalid repository status accepted" unless $@;
my $valid = source_selection_json('{"policy":"local","overrides":{"/media/usb/data":true,"/media/smb/nas":false}}');
my $decoded = decode_json($valid); die "source JSON values changed" unless $decoded->{overrides}{'/media/usb/data'} && !$decoded->{overrides}{'/media/smb/nas'};
for my $bad ('{}', '{"policy":"all","overrides":{}}', '{"policy":"local","overrides":{"/mnt":1}}', '{"policy":"local","overrides":{"/":true}}', '{"policy":"local","overrides":{"/mnt/../secret":true}}', '{"policy":"local","overrides":{"/mnt//nas":true}}', '{"policy":"local","overrides":{"/mnt/nas/":true}}', '{"policy":"local","overrides":{},"extra":true}') {
  eval { source_selection_json($bad) }; die "invalid source JSON accepted: $bad" unless $@;
}
print "CGI source selection validator passed\n";
`;
if(process.platform==='win32')execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`perl -e ${quote(validatorProgram)}\n`,encoding:'utf8'});
else execFileSync('perl',['-e',validatorProgram],{cwd:repo,encoding:'utf8'});
const repositoryHandler=cgiSource.match(/^if \(\$action =~ \/\\Arepository-[\s\S]*?^\}/m)[0];
const repositoryGuardProgram='use strict; use warnings; use JSON::PP;\n'+publicRepositoryStatus+'\n'+String.raw`
{ package Request; sub request_method { $_[0]->{method} } sub param { $_[0]->{$_[1]} || '' } }
my ($action,$q,$ajax_request,$csrf_valid,$root_ack,@calls,$response);
sub reject_request { die 'REJECT:'.$_[0]; }
sub json_response { $response=$_[0]; die 'RESPONSE'; }
sub redirect_with { die 'REDIRECT'; }
sub valid_csrf_request { return $csrf_valid; }
sub backend_cmd { return join(' ',@_); }
sub repository_key_download { push @calls,'SECRET_ATTACHMENT'; die 'DOWNLOAD'; }
sub run_shell { my ($cmd)=@_;push @calls,$cmd;return (0,encode_json({root_permission_ack=>$root_ack?JSON::PP::true:JSON::PP::false})) if $cmd eq 'config';return (0,encode_json({available=>JSON::PP::true,initialized=>JSON::PP::true,key_confirmed=>JSON::PP::false,key_exported=>JSON::PP::false,secret=>'NEVER-PUBLIC'})); }
`+'my $handler=sub {\n'+repositoryHandler+'\n};\n'+String.raw`
sub exercise { my ($a,$method,$csrf,$ack,$confirm)=@_;$action=$a;$q=bless({method=>$method,recovery_key_saved=>$confirm},'Request');$ajax_request=1;$csrf_valid=$csrf;$root_ack=$ack;@calls=();$response=undef;eval {$handler->()};return $@; }
for my $a ('repository-init','repository-key-export','repository-confirm-key') {
 die 'write action accepted GET' unless exercise($a,'GET',1,1,'1') =~ /REJECT:405/ && !@calls;
 die 'write action accepted invalid CSRF' unless exercise($a,'POST',0,1,'1') =~ /REJECT:403/ && !@calls;
 die 'write action accepted missing saved root ack' unless exercise($a,'POST',1,0,'1') =~ /REJECT:403/ && join(',',@calls) eq 'config';
}
die 'key confirmation accepted unchecked acknowledgement' unless exercise('repository-confirm-key','POST',1,1,'') =~ /REJECT:400/ && join(',',@calls) eq 'config';
die 'key download not isolated attachment' unless exercise('repository-key-export','POST',1,1,'') =~ /DOWNLOAD/ && join(',',@calls) eq 'config,SECRET_ATTACHMENT';
die 'status accepted POST' unless exercise('repository-status','POST',1,1,'') =~ /REJECT:405/ && !@calls;
die 'read-only status failed' unless exercise('repository-status','GET',0,0,'') =~ /RESPONSE/ && join(',',@calls) eq 'repository-status' && !exists $response->{secret};
die 'valid init failed' unless exercise('repository-init','POST',1,1,'') =~ /RESPONSE/ && join(',',@calls) eq 'config,repository-init,repository-status' && !exists $response->{data}{secret};
die 'valid key confirmation failed' unless exercise('repository-confirm-key','POST',1,1,'1') =~ /RESPONSE/ && join(',',@calls) eq 'config,repository-confirm-key,repository-status';
print "Actual CGI repository guard cases passed\n";
`;
if(process.platform==='win32')execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`perl -e ${quote(repositoryGuardProgram)}\n`,encoding:'utf8'});
else execFileSync('perl',['-e',repositoryGuardProgram],{cwd:repo,encoding:'utf8'});
const failureHandler=cgiSource.match(/^if \(\$action eq 'acknowledge-failure'\) \{[\s\S]*?^\}/m)[0];
// Use the actual Perl JSON encoding boundary for the browser notice. A correct
// JavaScript mock string alone concealed the former double-encoded umlauts.
const noticeEncodingProgram='use strict; use warnings; use Encode qw(encode decode); use JSON::PP;\n'+
  ['json_text_value','json_bytes'].map(name=>cgiSource.match(new RegExp('^sub '+name+' \\{[\\s\\S]*?^\\}','m'))[0]).join('\n')+
  '\nprint json_bytes({message => '+failureHandler.match(/message => ('[^']*')/)[1]+'});\n';
const encodedNotice=process.platform==='win32'
  ?execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`perl -e ${quote(noticeEncodingProgram)}\n`,encoding:'utf8'})
  :execFileSync('perl',['-e',noticeEncodingProgram],{cwd:repo,encoding:'utf8'});
const acknowledgementMessage=JSON.parse(encodedNotice).message;
assert.equal(acknowledgementMessage,'Hinweis zurückgesetzt. Die Fehlerursache wird dadurch nicht behoben. Protokolle, Prüfergebnisse und ausstehende Neustarts von Diensten bleiben erhalten.');
const failureGuardProgram='use strict; use warnings; use JSON::PP;\n'+String.raw`
{ package FailureRequest; sub request_method { $_[0]->{method} } sub param { $_[0]->{$_[1]} || '' } }
my ($action,$q,$ajax_request,$csrf_valid,$backend_status,@calls,$response);
sub reject_request { die 'REJECT:'.$_[0]; }
sub json_response { $response=$_[0]; die 'RESPONSE'; }
sub redirect_with { die 'REDIRECT'; }
sub valid_csrf_request { $csrf_valid }
sub backend_cmd { join(' ',@_) }
sub run_shell { my ($cmd)=@_;push @calls,$cmd;return ($backend_status,encode_json({ok=>JSON::PP::true,failure_token=>'a'x64})); }
`+'my $handler=sub {\n'+failureHandler+'\n};\n'+String.raw`
sub exercise { my ($method,$csrf,$token,$status,$ajax)=@_;$action='acknowledge-failure';$q=bless({method=>$method,failure_token=>$token},'FailureRequest');$ajax_request=$ajax;$csrf_valid=$csrf;$backend_status=$status;@calls=();$response=undef;eval {$handler->()};return $@; }
die 'GET mutates failure acknowledgement' unless exercise('GET',1,'a'x64,0,1) =~ /REJECT:405/ && !@calls;
die 'invalid CSRF mutates failure acknowledgement' unless exercise('POST',0,'a'x64,0,1) =~ /REJECT:403/ && !@calls;
for my $bad ('','../task','A'x64,('a'x64)."\n") { die 'bad token reaches backend' unless exercise('POST',1,$bad,0,1) =~ /REJECT:400/ && !@calls; }
die 'stale token accepted' unless exercise('POST',1,'a'x64,19,1) =~ /REJECT:409/;
die 'backend failure accepted' unless exercise('POST',1,'a'x64,18,1) =~ /REJECT:500/;
die 'acknowledged different token' unless exercise('POST',1,'b'x64,0,1) =~ /REJECT:500/;
die 'valid acknowledgement rejected' unless exercise('POST',1,'a'x64,0,1) =~ /RESPONSE/ && $response->{failure_token} eq ('a'x64) && join(',',@calls) eq 'acknowledge-failure '.('a'x64);
die 'native POST not redirected' unless exercise('POST',1,'a'x64,0,0) =~ /REDIRECT/;
print "Actual CGI failure acknowledgement guard cases passed\n";
`;
if(process.platform==='win32')execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`perl -e ${quote(failureGuardProgram)}\n`,encoding:'utf8'});
else execFileSync('perl',['-e',failureGuardProgram],{cwd:repo,encoding:'utf8'});
const portableSettingsProgram='use strict; use warnings; use JSON::PP;\n'+publicRepositoryStatus+'\n'+portableSettingsValidator+'\n'+String.raw`
my ($repo_status,$config_status,$repo_data,$saved_root,@calls)=(0,0,{},'/fixture/saved');
sub backend_cmd { join(' ',@_) }
sub run_shell { my ($cmd)=@_;push @calls,$cmd;return ($config_status,encode_json({backup_root=>$saved_root})) if $cmd eq 'config';return ($repo_status,encode_json($repo_data)); }
sub check { @calls=();portable_settings_error(@_) }
die 'normal profile queried repository' if check('native-strict','snapshot','false','/new') || @calls;
die 'portable full requires repository' if check('portable-archive','full','false','/new') || @calls;
die 'auto export accepted' unless check('portable-archive','snapshot','true','/fixture/saved') =~ /Export/ && !@calls;
$repo_data={available=>JSON::PP::true,initialized=>JSON::PP::true,key_confirmed=>JSON::PP::true};
die 'ready repository rejected' if check('portable-archive','snapshot','false','/fixture/saved');
die 'wrong target accepted' unless check('portable-archive','snapshot','false','/different') && join(',',@calls) eq 'config';
for my $field ('available','initialized','key_confirmed') {
 for my $bad (JSON::PP::false,'true',1,undef) { $repo_data->{$field}=$bad;die 'unsafe repository status accepted' unless check('portable-archive','snapshot','false','/fixture/saved'); }
 $repo_data->{$field}=JSON::PP::true;
}
$repo_status=1;die 'failed status accepted' unless check('portable-archive','snapshot','false','/fixture/saved');
$repo_status=0;$config_status=1;die 'failed saved config accepted' unless check('portable-archive','snapshot','false','/fixture/saved');
print "Actual CGI portable settings gate passed\n";
`;
if(process.platform==='win32')execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`perl -e ${quote(portableSettingsProgram)}\n`,encoding:'utf8'});
else execFileSync('perl',['-e',portableSettingsProgram],{cwd:repo,encoding:'utf8'});
function renderFixture(metadataMode,runtimeLogs=null) {
  const runtime=runtimeLogs===null?'':runtimeLogs?'1':'0';
  if (process.platform === 'win32') return execFileSync('C:/Program Files/Git/bin/bash.exe', ['-s'], {cwd:repo, input:`HOSTBACKUP_FIXTURE_RUNTIME_LOGS=${quote(runtime)} HOSTBACKUP_FIXTURE_METADATA=${quote(metadataMode)} PERL5LIB=${quote(perlLib)} LBPDATADIR=${quote(posix(temp))} REQUEST_METHOD=GET REMOTE_USER=fixture HTTP_USER_AGENT=fixture perl -MHostBackupFixture webfrontend/htmlauth/index.cgi\n`, encoding:'utf8'});
  return execFileSync('perl',['-MHostBackupFixture','webfrontend/htmlauth/index.cgi'], {cwd:repo,env:{...process.env,HOSTBACKUP_FIXTURE_RUNTIME_LOGS:runtime,HOSTBACKUP_FIXTURE_METADATA:metadataMode,PERL5LIB:perlLib,LBPDATADIR:temp,REQUEST_METHOD:'GET',REMOTE_USER:'fixture',HTTP_USER_AGENT:'fixture'},encoding:'utf8'});
}
let html=renderFixture('native-strict');
const portableHtml=renderFixture('portable-archive');
const runtimeEnabledHtml=renderFixture('native-strict',true);
assert.match(html,/name="runtime_logs_present" value="1"/);
assert.match(html,/name="include_runtime_logs" value="1" aria-describedby="runtime-logs-note">/,'Legacy config defaults to runtime payload omission');
assert.match(runtimeEnabledHtml,/name="include_runtime_logs" value="1" checked/,'Persisted explicit runtime opt-in is rendered unchanged');
// Render the real optional panels with read-only backend fixtures. No restore,
// filesystem mutation or real subprocess is possible in this test process.
const selectionProgram=`BEGIN { $0='webfrontend/htmlauth/index.cgi'; require HostBackupFixture; require CGI; require JSON::PP; my $params=JSON::PP::decode_json($ENV{SELECTION_QUERY}); my $original=\\&CORE::GLOBAL::readpipe; no warnings 'redefine'; *CORE::GLOBAL::readpipe=sub { my ($command)=@_; if ($command =~ /'preflight-restore'/) { $?=0; return '{"status":"ok","checks":[],"warnings":[]}'; } if ($command =~ /'browse'/) { $?=0; return $params->{path} ? '{"items":[{"name":"hostname","path":"etc/hostname","type":"file","size":128}]}' : '{"items":[{"name":"etc","path":"etc","type":"directory"}]}'; } return $original->(@_); }; *CGI::param=sub { return $params->{$_[1] || ''} || ''; }; } do './webfrontend/htmlauth/index.cgi'; die $@ if $@;`;
const selectionPages=new Map();
function selectionPage(params){
  const key=JSON.stringify(params);
  if(!selectionPages.has(key)){
    const env={...process.env,SELECTION_QUERY:key,PERL5LIB:perlLib,LBPDATADIR:posix(temp),REQUEST_METHOD:'GET',REMOTE_USER:'fixture',HTTP_USER_AGENT:'fixture'};
    selectionPages.set(key,process.platform==='win32'
      ?execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,env,input:`perl -e ${quote(selectionProgram)}\n`,encoding:'utf8'})
      :execFileSync('perl',['-e',selectionProgram],{cwd:repo,env,encoding:'utf8'}));
  }
  return selectionPages.get(key);
}
const selectionHtml=selectionPage({browse_id:'fixture-ok',restore_id:'fixture-ok'});
const verifySelectionHtml=selectionPage({browse_id:'fixture-ok',restore_id:'fixture-ok',active_task:'verify-fixture.log'});
assert.match(verifySelectionHtml,/data-active-task="verify-fixture.log"/,'Actual CGI must retain verification task IDs when navigating to file/restore views');
function assertNoNestedFormMarkup(markup) {
  let depth=0;
  for(const tag of markup.matchAll(/<\/?form\b[^>]*>/gi)) {
    if(/^<\/form/i.test(tag[0])) { assert.equal(depth,1,'Form closing tag matches one open form');depth--; }
    else { assert.equal(depth,0,'Actual CGI markup must never nest forms');depth++; }
  }
  assert.equal(depth,0,'All forms are closed');
}
assertNoNestedFormMarkup(html);assertNoNestedFormMarkup(portableHtml);assertNoNestedFormMarkup(selectionHtml);
for(const mode of ['network-compatible','fake-super']) {
  const legacyHtml=renderFixture(mode);
  assert.match(legacyHtml,/<details class="metadata-advanced" id="metadata-advanced" open>/,'Existing advanced selection remains visible without JavaScript: '+mode);
  assert.ok(legacyHtml.includes('name="metadata_mode" value="'+mode+'" checked'),'Existing enum remains checked: '+mode);
}
assert.match(html,/<details class="metadata-advanced" id="metadata-advanced">/,'Normal profile starts with advanced choices collapsed');
// Exercise the real lazy backup-row CGI renderer, not hand-maintained action
// markup. Only its list response and GET action are overridden in this process.
const backupFixture=[{backup_id:'fixture-ok',status:'complete',validation:{status:'ok'},host:{hostname:'fixture'},size_bytes:3221225472,files_count:100,finished_at:'2026-09-13T12:00:00Z',storage_format:'directory',export_status:'missing'}];
const validationWarningName='Abschlusswarnung <img src=x onerror="window.unsafeValidation=true">';
const validationWarningValue='Nur Abschlussprüfung <script>window.unsafeValidation=true</script>';
backupFixture.push({...backupFixture[0],backup_id:'fixture-second',status:'complete_with_warnings',protected:true,export_status:'available',export_file:'/fixture/export.tar.gz',host:{hostname:'second-fixture'},validation:{status:'warning',warnings:['Unveränderte ursprüngliche Abschlusswarnung'],checks:[{name:validationWarningName,ok:false,value:validationWarningValue},{name:'Dateien vorhanden',ok:true,value:'ja'}]}});
backupFixture.push({...backupFixture[0],backup_id:'fixture-repository',backup:{storage_format:'portable-repository'},export_status:'available',export_file:'/fixture/not-a-standalone-export.tar'});
const backupRow='#backup-list-body tr:has([name="backup_id"][value="fixture-ok"])';
const backupRowsProgram=`BEGIN { require HostBackupFixture; require CGI; my $original=\\&CORE::GLOBAL::readpipe; no warnings 'redefine'; *CORE::GLOBAL::readpipe=sub { my ($command)=@_; if ($command =~ /'list'\\s+2>&1$/) { $?=0; return ${quote(JSON.stringify(backupFixture))}; } return $original->(@_); }; *CGI::param=sub { return ($_[1] || '') eq 'action' ? 'backup-list' : ''; }; } do './webfrontend/htmlauth/index.cgi'; die $@ if $@;`;
let backupRows;
if(process.platform==='win32')backupRows=execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`PERL5LIB=${quote(perlLib)} LBPDATADIR=${quote(posix(temp))} REQUEST_METHOD=GET REMOTE_USER=fixture HTTP_USER_AGENT=fixture perl -e ${quote(backupRowsProgram)}\n`,encoding:'utf8'});
else backupRows=execFileSync('perl',['-e',backupRowsProgram],{cwd:repo,env:{...process.env,PERL5LIB:perlLib,LBPDATADIR:temp,REQUEST_METHOD:'GET',REMOTE_USER:'fixture',HTTP_USER_AGENT:'fixture'},encoding:'utf8'});
assert.match(backupRows,/<details class="backup-extra-actions">/);assert.match(backupRows,/value="fixture-ok"/);
const stopFixtureTargets=[{type:'systemd',name:'test.service',label:'Testdienst',group:'LoxBerry-/Plugin-Dienste',status:'active',details:'Fixture systemd service',selected:true,recommended:true},{type:'docker',name:'fixture-container',label:'Fixture-Container',group:'Docker-Container',status:'running',details:'Fixture container',selected:false,recommended:true}];
function renderStopRows(targets) {
  const program=`BEGIN { require HostBackupFixture; require CGI; my $original=\\&CORE::GLOBAL::readpipe; no warnings 'redefine'; *CORE::GLOBAL::readpipe=sub { my ($command)=@_; if ($command =~ /'stop-targets'\\s+2>&1$/) { $?=0; return $ENV{STOP_BROWSER_JSON}; } return $original->(@_); }; *CGI::param=sub { return ($_[1] || '') eq 'action' ? 'stop-targets' : ''; }; } do './webfrontend/htmlauth/index.cgi'; die $@ if $@;`;
  if(process.platform==='win32')return execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`STOP_BROWSER_JSON=${quote(JSON.stringify(targets))} PERL5LIB=${quote(perlLib)} LBPDATADIR=${quote(posix(temp))} REQUEST_METHOD=GET REMOTE_USER=fixture HTTP_USER_AGENT=fixture perl -e ${quote(program)}\n`,encoding:'utf8'});
  return execFileSync('perl',['-e',program],{cwd:repo,env:{...process.env,STOP_BROWSER_JSON:JSON.stringify(targets),PERL5LIB:perlLib,LBPDATADIR:temp,REQUEST_METHOD:'GET',REMOTE_USER:'fixture',HTTP_USER_AGENT:'fixture'},encoding:'utf8'});
}
const richStopRows=renderStopRows(stopFixtureTargets),missingStopRows=renderStopRows(stopFixtureTargets.slice(0,1)),emptyStopRows=renderStopRows([]);
const aliasStopRows=renderStopRows([{...stopFixtureTargets[0],aliases:['test.service','test-old.service','test-other.service']},stopFixtureTargets[1]]);
const legacyAliasStopRows=renderStopRows([{...stopFixtureTargets[0],name:'test-old.service'},stopFixtureTargets[1]]);
const literalStopNames=['-worker.service','_worker.service',':worker.service','.worker.service',
  String.raw`worker@room\x20one@zone.service`,String.raw`raw\q.service`,'worker@@.service'];
const literalStopAlias=String.raw`_old@room\x20one@zone.service`;
const literalStopRows=renderStopRows(literalStopNames.map(name=>({...stopFixtureTargets[0],name,label:name,selected:true,
  aliases:name===literalStopNames[4]?[name,literalStopAlias]:[name]})).concat(stopFixtureTargets[1]));
assert.match(richStopRows,/<details class="stop-target-group">/);assert.match(richStopRows,/name="stop_targets_loaded" value="1"/);
assert.match(html,/value="\/fixture\/backup"/);
assert.doesNotMatch(html,/Speichern und Backup-Start bleiben gesperrt/);
assert.match(html, /<!doctype html><html><head>/);
const assetUrls = {};
const savedSources={overrides:{'/media/smb/disconnected':true},policy:'legacy'};
html=html.replace(/(id="source-selection-json" name="source_selection_json" value=")[^"]*(")/,(_,before,after)=>before+JSON.stringify(savedSources).replace(/"/g,'&quot;')+after);
for (const name of ['style.css', 'hostbackup.js']) {
  const digest = createHash('sha256').update(fs.readFileSync(path.join(repo, 'webfrontend/htmlauth/assets', name))).digest('hex').slice(0, 16);
  const assetUrl = 'assets/' + name + '?v=' + digest;
  assert.ok(html.includes('"' + assetUrl + '"'), 'CGI must render content-fingerprinted asset URL: ' + assetUrl);
  assetUrls[name] = '/' + assetUrl;
}
const task='backup-fixture.log', errors=[], receipts=[];
const assetRequests=[];
const overviewBackupId='20260901-020002', overviewFinishedAt='2026-09-01T02:07:27+02:00';
const overviewTarget='/media/usb/PI_Backup/loxberry-hostbackup/'+'backup-target-with-a-deliberately-long-name-'.repeat(3);
const verificationReport={backup_id:'fixture-ok',status:'verified',checked_files:3,checked_at:'2026-09-13T12:00:00Z',changes:[],content_verified:true,restore_tested:false};
let failSave=true, taskFinished=false, tokenNumber=0, postCount=0, htmlCount=0, statusCount=0, tokenDelay=0, saveDelay=0, lastSavedPath='';
let overviewIssues=false, overviewMissingRecovery=false, reportRequests=0, taskPhase='copying';
let failureNoticeVersion=1,acknowledgedFailureToken=null,failFailureAck=false,overviewDelay=0;
const failurePosts=[];
let panelFlowFixture=false,reportDelay=0,failPanelReport=false,delayedNavigationRead=null;
let containerIssueFixture=false;
let integrityFixture=null;
const integrityTask='verify-progress-fixture.log';
const cleanContainerTask='backup-clean-fixture.log';
const containerIssueData=[
  {id:'a'.repeat(64),name:'loxpanel',state:'running',stage:'after_copy'},
  {id:'b'.repeat(64),name:'sonn-core',state:'missing',stage:'before_copy'},
  {id:'c'.repeat(64),name:'database_1',state:'unavailable',stage:'after_copy'},
  {id:'d'.repeat(64),name:'<img src=x onerror="window.unsafeContainer=true">',state:'running',stage:'after_copy'},
  {id:'<img src=x onerror="window.unsafeContainer=true">',name:'invalid-id',state:'running',stage:'after_copy'},
  {id:'e'.repeat(64),name:'invalid-state',state:'<script>window.unsafeContainer=true</script>',stage:'after_copy'}
];
let actionWiring=false,verificationMode='available',configImportSuccess=false;
let verificationReply=null,verificationReadError=false;
const verificationGetRequests=[];
let deleteResponseGate=null;
const wiredRequests=[];
const runtimeSettingPosts=[];
const startedTasks={backup:'backup-fixture.log','start-export':'export-fixture.log',import:'import-fixture.log','restore-backup':'restore-fixture.log','restore-files':'restore-files-fixture.log','verify-backup':'verify-fixture.log'};
let lastSavedSources, failSources=false, failBackupMetadata=false;
let watchdogPreviewMode=null;
let dockerPreviewMode=null;
function dockerPreflightFixture() {
  const state=dockerPreviewMode,blocked=state==='required-unavailable';
  const check={name:'Docker im LoxBerry-Kontext',ok:state==='unavailable'?null:!blocked,applicable:state!=='absent',informational:state==='absent'||state==='unavailable',required:blocked,value:state==='available'?'running=0':state==='absent'?'nicht erforderlich':'running=unbekannt',details:state==='available'?'':state==='absent'?'Das Docker-Kommando ist in dieser LoxBerry-Umgebung nicht verfuegbar. Keine Docker-Stopps konfiguriert.':blocked?'Docker-Stopps sind konfiguriert und koennen so nicht sicher ausgefuehrt werden.':'Die Docker-Abfrage hat ihr Zeitlimit erreicht; der Container-Status ist unbekannt. <img src=x onerror="window.unsafeDockerProbe=true">'};
  return {status:blocked?'error':state==='unavailable'?'warning':'ok',checks:[check],warnings:state==='unavailable'||blocked?[check.details]:[],notices:[]};
}
function watchdogPreflightFixture() {
  const blocked=watchdogPreviewMode==='blocked';
  return {status:blocked?'error':'ok',checks:[{name:'Docker-Watchdog-Koordination',ok:!blocked,value:blocked?'error':'manual-stop',details:blocked?'LoxPanel vor der Vorprüfung in seiner eigenen Oberfläche stoppen (nicht nur Docker). Nach dem Backup dort wieder starten. <img src=x onerror="window.unsafeWatchdog=true">':'LoxPanel ist bewusst gestoppt. Die Stopppause bleibt unverändert; nach dem Backup dort wieder starten.'}],notices:[]};
}
let targetNoticeMode='http-error',targetNoticeRequests=0;
let stopTargetsMode='ok',stopTargetsRich=false,stopTargetsRequests=0;
const heldStopResponses=[];
const maintenanceFields=['retention_mode','keep_daily','keep_weekly','keep_monthly','log_retention_days','quarantine_retention_days','integrity_enabled','integrity_interval_days'];
const postActions=[],maintenancePolicies=[],maintenancePreviews=[];
let failMaintenance=false,maintenanceDelay=0,savedMaintenance={};
const repositoryState={initialized:false,key_confirmed:false,key_exported:false,available:true,engine_version:'fixture'};
const repositoryPosts=[],recoveryFixture='{"test_only":true,"secret":"FIXTURE-NOT-A-REAL-RECOVERY-KEY"}\n';
const probe={status:'error',mode:'network-compatible',message:'Der Test kann Eigentümer nicht erhalten.',checks:[{name:'Eigentümer und Rechte',status:'error',details:'CIFS erzwingt feste Rechte.',expected:'0:0 640',actual:'1000:1000 666',exit_code:23,stderr:'rsync: <img src=x onerror="window.unsafeProbe=true"> Operation not permitted'},{name:'xattrs',status:'skipped',details:'Bewusst ausgelassen.'}],advice:['Mount-Einstellungen prüfen oder Portable Archive mit Vollbackup und Offline-Restore verwenden.']};
const sourceVolumes=[{path:'/',kind:'system',fstype:'ext4',included:true,selectable:false,reason:'Systemdaten'},{path:'/media/usb',kind:'automount',fstype:'autofs',included:true,selectable:false,reason:'Automount-Bereich; einzelne Laufwerke auswählen'},{path:'/media/usb/data',kind:'local',fstype:'ext4',included:true,selectable:true},{path:'/media/usb/network',kind:'network',fstype:'cifs',included:true,selectable:true},{path:'/media/smb/nas',kind:'network',fstype:'cifs',included:true,selectable:true},{path:'/fixture/backup',kind:'local',fstype:'ext4',included:false,selectable:false,forced_excluded:true,reason:'Backup-Ziel'}];
sourceVolumes.push(...Array.from({length:72},(_,index)=>({path:'/var/lib/docker/overlay2/'+('mount-'+index+'-').repeat(3)+'/merged',kind:'local',fstype:'overlay',included:true,selectable:true})));
sourceVolumes.push(...['/proc','/sys','/dev','/run'].map(mount=>({path:mount,kind:'system',fstype:'tmpfs',included:false,selectable:false,forced_excluded:true,reason:'System-Sonderverzeichnis'})));
sourceVolumes.push(...['/opt/loxberry/log/plugins','/opt/loxberry/log/ramlog','/opt/loxberry/log/system_tmpfs'].map(mount=>({path:mount,kind:'local',fstype:'tmpfs',included:true,selectable:true})));
const longLog = () => Array.from({length:180+statusCount},(_,i)=>`${i}: 3.43G 96% 4.23MB/s ${'long-path/'.repeat(36)} file-${i}`).join('\r');
function json(res,value,status=200){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1');
    if(url.pathname==='/legacy-ui'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
      res.end('<!doctype html><html><head><link rel="stylesheet" href="assets/style.css"></head><body><div class="overview-grid">Previously cached stylesheet</div></body></html>');return;
    }
    if(url.pathname.endsWith('/assets/style.css')||url.pathname.endsWith('/assets/hostbackup.js')){
      assetRequests.push(url.pathname+url.search);
      const file=path.join(repo,'webfrontend/htmlauth',url.pathname.replace(/^\//,''));
      res.writeHead(200,{'Content-Type':file.endsWith('.js')?'application/javascript':'text/css','Cache-Control':'public, max-age=31536000, immutable'});
      if(url.pathname.endsWith('/style.css')&&!url.search){res.end(':root { --hostbackup-legacy-css: cached; } .overview-grid { display: block; }');return;}
      res.end(fs.readFileSync(file));return;
    }
    const action=url.searchParams.get('action');
    if(delayedNavigationRead&&req.method==='GET'&&action===delayedNavigationRead.action){
      const held=delayedNavigationRead;delayedNavigationRead=null;held.started();await held.gate;
    }
    const verificationResponse=action==='verification-report'&&verificationReply?structuredClone(verificationReply):null;
    const verificationResponseError=action==='verification-report'&&verificationReadError;
    if(action==='verification-report')verificationGetRequests.push({method:req.method,backup_id:url.searchParams.get('backup_id')});
    if(req.method==='POST'){
      let body='';for await(const chunk of req)body+=chunk;
      postCount++;assert.equal(req.headers['x-hostbackup-request'],'1');assert.equal(req.headers['x-csrf-token'],'fresh-'+tokenNumber);
      let params=new URLSearchParams(body);
      const boundary=(req.headers['content-type']||'').match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if(boundary){params=new URLSearchParams();for(const part of body.split('--'+(boundary[1]||boundary[2]))){const name=part.match(/name="([^"]+)"/),split=part.indexOf('\r\n\r\n');if(name&&split>=0)params.append(name[1],part.slice(split+4).replace(/\r\n$/,''));}}
      assert.equal(params.get('csrf_token'),'fresh-'+tokenNumber);
      postActions.push(action);
      if(action==='delete-verification-report'){
        assert.deepEqual([...params.keys()].sort(),['action','backup_id','confirm_delete_report','csrf_token','report_token']);
        assert.equal(params.get('action'),action);assert.equal(params.get('confirm_delete_report'),'1');
        const id=params.get('backup_id'),revision=params.get('report_token');
        if(verificationReply?.backup_id!==id||verificationReply?.report_token!==revision)return json(res,{ok:false,error:'Prüfbericht inzwischen geändert. Bitte erneut laden.'},409);
        verificationReply={backup_id:id,status:'not_checked',report_available:false,content_verified:false,restore_test:verificationReply.restore_test};
        const gate=deleteResponseGate;if(gate){gate.started();await gate.wait;}
        return json(res,{ok:true,backup_id:id,report_token:revision,deleted:true});
      }
      if(action==='acknowledge-failure') {
        assert.deepEqual(Array.from(params.keys()).sort(),['action','csrf_token','failure_token'],'Notice acknowledgement submits no settings or backup actions');
        const requested=params.get('failure_token');failurePosts.push(requested);
        if(failFailureAck)return json(res,{ok:false,error:'Bestätigung konnte nicht gespeichert werden.'},500);
        if(requested!==String(failureNoticeVersion).padStart(64,'0'))return json(res,{ok:false,error:'Der Fehlerhinweis hat sich geändert. Bitte die aktuelle Meldung prüfen.'},409);
        acknowledgedFailureToken=requested;
        return json(res,{ok:true,failure_token:requested,message:acknowledgementMessage});
      }
      if(actionWiring){
        assert.ok(['backup','start-export','import','restore-backup','restore-files','verify-backup','stop-backup','recover-services','protect-backup','delete-backup','delete-export','maintenance-preview','maintenance-run','runtime-cleanup-run','import-config'].includes(action),'Unexpected fixture write action '+action);
        assert.equal(params.get('action'),action,'Posted hidden action and endpoint must match');wiredRequests.push({action,params:Object.fromEntries(params)});
        if(Object.hasOwn(startedTasks,action))return json(res,{ok:true,redirect:'?active_task='+startedTasks[action]});
        if(action==='maintenance-preview')return json(res,{ok:true,data:{applied:false,preview_digest:'fixture-saved-digest',keep:[],delete:[{backup_id:'fixture-expired',status:'complete'}]}});
        if(['maintenance-run','runtime-cleanup-run'].includes(action))return json(res,{ok:true,data:{applied:true,keep:[],delete:[]},message:'Fixture-Wartung abgeschlossen'});
        if(action==='import-config')return configImportSuccess?json(res,{ok:true,message:'Fixture-Konfiguration importiert'}):json(res,{ok:false,error:'Absichtlicher Import-Testfehler'},400);
        return json(res,{ok:true,message:'Fixture-Aktion '+action+' abgeschlossen'});
      }
      if(action&&action.startsWith('repository-')) {
        repositoryPosts.push(action);
        if(action==='repository-init') { assert.equal(repositoryState.initialized,false);repositoryState.initialized=true;return json(res,{ok:true,data:repositoryState,message:'Repository eingerichtet. Wiederherstellungsdatei herunterladen.'}); }
        if(action==='repository-key-export') { assert.equal(repositoryState.initialized,true);repositoryState.key_exported=true;res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename="loxberryhostbackup-recovery-key.json"','Cache-Control':'no-store'});res.end(recoveryFixture);return; }
        if(action==='repository-confirm-key') { assert.equal(repositoryState.key_exported,true);assert.equal(params.get('recovery_key_saved'),'1');repositoryState.key_confirmed=true;return json(res,{ok:true,data:repositoryState,message:'Sichere Aufbewahrung bestätigt.'}); }
        throw new Error('Unexpected repository action');
      }
      if(action==='save-config') { assert.equal(params.has('recovery_key_saved'),false,'Repository acknowledgement must never be saved as a setting');for(const name of [...maintenanceFields,'policy_json'])assert.equal(params.has(name),false,'Main settings must not submit maintenance field '+name);lastSavedPath=params.get('backup_root');lastSavedSources=JSON.parse(params.get('source_selection_json'));runtimeSettingPosts.push({present:params.get('runtime_logs_present'),included:params.get('include_runtime_logs')}); await new Promise(resolve=>setTimeout(resolve,saveDelay)); return json(res,failSave?{ok:false,error:'Simulierter Speicherfehler'}:{ok:true,message:'Gespeichert'},failSave?400:200); }
      if(action==='maintenance-config') {
        assert.equal(params.has('backup_root'),false);assert.equal(params.has('source_selection_json'),false);
        const policy=JSON.parse(params.get('policy_json'));assert.deepEqual(Object.keys(policy).sort(),maintenanceFields.slice().sort(),'External form serializes all eight maintenance settings only');
        assert.equal(typeof policy.integrity_enabled,'boolean');for(const name of maintenanceFields.filter(name=>!['retention_mode','integrity_enabled'].includes(name)))assert.equal(typeof policy[name],'number');
        maintenancePolicies.push(policy);await new Promise(resolve=>setTimeout(resolve,maintenanceDelay));
        if(failMaintenance)return json(res,{ok:false,error:'Simulierter Wartungsfehler'},400);
        savedMaintenance={...policy};return json(res,{ok:true,message:'Wartung gespeichert'});
      }
      if(action==='maintenance-preview') {
        assert.deepEqual(Array.from(params.keys()).sort(),['action','csrf_token'],'Preview never submits draft settings');
        maintenancePreviews.push({...savedMaintenance});return json(res,{ok:true,data:{applied:false,keep:[{backup_id:'saved-policy-'+savedMaintenance.keep_daily,reasons:['Gespeicherte Regel']}],delete:[]},message:'Vorschau ohne Löschung erstellt'});
      }
      if(action==='backup'&&watchdogPreviewMode==='blocked')return json(res,{ok:false,error:'Backup nicht gestartet: Die Vorprüfung ist fehlgeschlagen.',preflight:watchdogPreflightFixture()},400);
      if(action==='backup'&&dockerPreviewMode==='required-unavailable')return json(res,{ok:false,error:'Backup nicht gestartet: Docker-Stopps koennen nicht geprueft werden.',preflight:dockerPreflightFixture()},400);
      if(action==='backup'&&failBackupMetadata)return json(res,{ok:false,error:'Backup nicht gestartet: Metadatenprüfung fehlgeschlagen.',preflight:{status:'error',checks:[{name:'Metadaten-Modus',ok:false,value:'network-compatible'}],metadata_probe:probe},metadata_probe:probe},400);
      if(action==='record-restore-test') {
        assert.equal(params.get('backup_id'),'fixture-ok');assert.equal(params.get('result'),'passed');assert.match(params.get('tested_at'),/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        const entry={result:params.get('result'),tested_at:params.get('tested_at'),note:params.get('note'),recorded_at:'2026-09-13T12:00:00Z',source:'manual-user-report',manifest_sha256:'fixture-hash',applies_to_current_manifest:true};
        Object.assign(verificationReport,{restore_tested:true,restore_test:entry,restore_test_history:[entry],restore_test_evidence:'manual-user-report'});
        return json(res,{ok:true,message:'Persönlicher Testeintrag gespeichert.',data:verificationReport});
      }
      return json(res,{ok:true,redirect:'?active_task='+task});
    }
    if(action==='csrf-token'){await new Promise(resolve=>setTimeout(resolve,tokenDelay));return json(res,{csrf_token:'fresh-'+(++tokenNumber),expires_at:Date.now()/1000+3600});}
    if(action==='repository-status')return json(res,repositoryState);
    if(action==='source-info')return json(res,failSources?{ok:false,error:'Mountliste momentan nicht erreichbar'}:{selection:savedSources,volumes:sourceVolumes,notices:['Netzfreigaben bewusst auswählen.']},failSources?500:200);
    if(action==='task-overview') {
      const token=String(failureNoticeVersion).padStart(64,'0');
      const snapshot={tasks:containerIssueFixture?[{task,state:'failed'},{task:cleanContainerTask,state:'finished'}]:[{task,state:taskFinished?'finished':'running'},...(panelFlowFixture?[{task:'export-panel-fixture.log',state:'finished'}]:[])],active_task:containerIssueFixture?null:taskFinished?null:task,last_success:{backup_id:overviewBackupId,finished_at:overviewFinishedAt},next_run:{local:'14.09.2026 02:00'},last_failure:containerIssueFixture?{task,state:'failed',phase:'copying',container_issues:containerIssueData}:overviewIssues?{task:failureNoticeVersion===1?'backup-old-failure.log':'backup-new-failure-'+failureNoticeVersion+'.log',state:'failed',phase:overviewMissingRecovery?'recovery_missing_containers':'cleanup_failed'}:null,last_failure_token:token,last_failure_acknowledged:acknowledgedFailureToken===token,pending_service_recovery:overviewIssues&&!overviewMissingRecovery?1:0,target:{configured:true,readable:true,path:overviewTarget,available_mb:20000}};
      if(overviewDelay)await new Promise(resolve=>setTimeout(resolve,overviewDelay));
      return json(res,snapshot);
    }
    if(['backup-preview','storage-info','runtime-cleanup-preview','diagnostics','inspect-backup','verification-report','recovery-sheet'].includes(action)){reportRequests++;if(reportDelay)await new Promise(resolve=>setTimeout(resolve,reportDelay));}
    if(action==='task-status'){
      statusCount++;
      if(integrityFixture) {
        const requested=url.searchParams.get('task');
        const reply=requested===(integrityFixture.fixture_task||integrityTask)?structuredClone(integrityFixture):{state:'finished',phase:'complete',now:100,mtime:100,content_b64:''};
        if(reply.delay)await new Promise(resolve=>setTimeout(resolve,reply.delay));
        if(reply.httpError)return json(res,{error:'Fixture status unavailable'},500);
        return json(res,reply);
      }
      if(containerIssueFixture){const failed=url.searchParams.get('task')===task;return json(res,{state:failed?'failed':'finished',phase:failed?'copying':'complete',now:100,mtime:99,container_issues:failed?containerIssueData:[],content_b64:Buffer.from(longLog()).toString('base64')});}
      return json(res,{state:taskFinished?'finished':'running',phase:taskFinished?'complete':taskPhase,now:100,mtime:99,content_b64:Buffer.from(longLog()).toString('base64')});
    }
    if(action==='target-notice'){
      targetNoticeRequests++;
      if(targetNoticeMode==='pending')return; // Real browser AbortController timeout, no shortened production timer.
      if(targetNoticeMode==='http-error'){res.writeHead(500,{'Content-Type':'text/html'});res.end('<img src=x onerror="window.unsafeTargetError=true">Backend failure');return;}
      res.end('<section class="inline-notice">Fixture-Ziel verfügbar</section>');return;
    }
    if(action==='backup-list'){res.end(backupRows);return;}
    if(action==='stop-targets'){
      stopTargetsRequests++;const mode=stopTargetsMode;
      const fragment=stopTargetsRich?richStopRows:'<input type="hidden" name="stop_targets_loaded" value="1"><label><input type="checkbox" name="stop_targets" value="systemd:test.service" checked>Testdienst</label><button type="button" data-stop-target-preset="none">Keine Dienste</button>';
      if(mode==='network-error'){res.destroy();return;}
      if(mode==='pending'){heldStopResponses.push({res,fragment});return;}
      if(mode==='http-error'){res.writeHead(500,{'Content-Type':'text/html; charset=utf-8'});res.end('<img src=x onerror="window.unsafeStopError=true">Service discovery failed');return;}
      if(mode==='backend-timeout'){res.writeHead(504,{'Content-Type':'text/html; charset=utf-8'});res.end('<p>Service discovery exceeded its backend deadline.</p>');return;}
      res.writeHead(200,{'Content-Type':mode==='wrong-content-type'?'application/json':'text/html; charset=utf-8','Cache-Control':'no-store'});
      if(mode==='empty'){res.end('');return;}
      if(mode==='malformed'){res.end('<form action="?action=backup"><input name="stop_targets_loaded" value="1"><img src=x onerror="window.unsafeStopError=true"></form>');return;}
      if(mode==='invalid-alias'){res.end('<input type="hidden" name="stop_targets_loaded" value="1"><input type="checkbox" name="stop_targets" value="systemd:test.service" data-stop-aliases="[&quot;bad$(id).service&quot;]">');return;}
      if(mode==='alias-canonical'){res.end(aliasStopRows);return;}
      if(mode==='alias-legacy'){res.end(legacyAliasStopRows);return;}
      if(mode==='literal-names'){res.end(literalStopRows);return;}
      if(mode==='missing-selected'){res.end(missingStopRows);return;}
      if(mode==='no-targets'){res.end(emptyStopRows);return;}
      await new Promise(resolve=>setTimeout(resolve,mode==='slow'?22000:100));res.end(fragment);return;
    }
    if(action==='backup-preview')return json(res,{saved_config:true,backup_mode:'snapshot',metadata_mode:'network-compatible',full_baseline_required:true,excludes:['/fixture/backup/***'],source_volumes:panelFlowFixture?Array.from({length:90},(_,i)=>({path:'/fixture/long-source-'+i,included:true,reason:'Lange Vorprüfung – reine Browser-Testdaten'})):[{path:'/',included:true,reason:'System'}],available_mb:20000,baseline_estimate_mb:3000,...(dockerPreviewMode?{preflight:dockerPreflightFixture()}:watchdogPreviewMode?{preflight:watchdogPreflightFixture()}:{metadata_probe:probe})});
    if(action==='verification-report'){
      if(verificationResponseError)return json(res,{ok:false,error:'Prüfbericht-Testfehler'},500);
      if(verificationResponse)return json(res,verificationResponse);
      if(verificationMode==='missing')return json(res,{backup_id:'fixture-ok',status:'not_checked',content_verified:false,report_available:false,message:'Noch keine Dateiinhaltsprüfung vorhanden.'});
      if(['invalid','unreadable'].includes(verificationMode))return json(res,{backup_id:'fixture-ok',status:'error',content_verified:false,report_available:false,message:'Prüfbericht kann nicht gelesen werden.',report_error:verificationMode==='invalid'?'Invalid JSON':'Permission denied'});
      if(verificationMode==='stale')return json(res,{...verificationReport,status:'stale',content_verified:false,report_available:true,message:'Der vorhandene Prüfbericht ist nicht nachweislich dem aktuellen Manifeststand zugeordnet.'});
      if(verificationMode==='repository')return json(res,{...verificationReport,status:'verified',content_verified:true,report_available:true,verification_scope:'entire-shared-repository-data'});
      return json(res,verificationReport);
    }
    if(action==='storage-info'){
      if(failPanelReport==='busy'){
        if(req.headers['x-hostbackup-request']==='1')return json(res,{ok:false,error:'Während einer laufenden Sicherung ist diese Prüfung gesperrt.'},409);
        res.writeHead(409,{'Content-Type':'text/plain'});res.end('Während einer laufenden Sicherung ist diese Prüfung gesperrt.');return;
      }
      return failPanelReport?json(res,{ok:false,error:'Verspäteter Testfehler'},500):json(res,{backups_unique_allocated_bytes:4096,exports_bytes:0,failed_bytes:0,backups:[]});
    }
    if(action==='runtime-cleanup-preview')return json(res,actionWiring?{applied:false,preview_digest:'fixture-runtime-digest',keep:[],delete:[],files:[{name:'old.log',directory:'logs',size_bytes:10}]}:{applied:false,keep:[],delete:[],files:[]});
    if(action==='inspect-backup')return json(res,{status:'ok',checks:[{name:'Strukturfixture',ok:true}]});
    if(action==='recovery-sheet'){res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="fixture-ok-recovery.txt"'});res.end('Wiederherstellungsblatt ohne Restore');return;}
    if(action==='restore-plan')return json(res,{preview_binding:'a'.repeat(64),text:'Reine Restore-Vorschau\n'+Array.from({length:80},(_,i)=>'Datei '+i+' <img src=x onerror="window.unsafeRestorePlan=true">').join('\n')});
    if(['download-config','download-export','download-log','diagnostics'].includes(action)){res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="fixture-'+action+'.txt"'});res.end('Isolated browser download fixture');return;}
    if(url.pathname==='/system/images/icons/loxberryhostbackup/icon_64.png'){res.writeHead(200,{'Content-Type':'image/png'});res.end(fs.readFileSync(path.join(repo,'icons/icon_64.png')));return;}
    if(url.pathname.startsWith('/system/')){res.writeHead(204);res.end();return;}
    let pageHtml=url.searchParams.get('fixture')==='verify'?verifySelectionHtml:url.searchParams.get('fixture')==='selection'?selectionHtml:url.searchParams.get('fixture')==='portable'?portableHtml:html;
    if(url.searchParams.has('browse_id')||url.searchParams.has('restore_id'))pageHtml=selectionPage(Object.fromEntries(url.searchParams));
    // Mirror the CGI's separately tested active_task attribute for a persisted
    // failed task; the production markup, JS, CSS and poll protocol stay real.
    if(url.searchParams.get('fixture')==='container-issues')pageHtml=pageHtml.replace('data-active-task=""','data-active-task="'+task+'"');
    if(url.searchParams.get('fixture')==='runtime-enabled')pageHtml=runtimeEnabledHtml;
    const stopSelections={'no-stops':[],'alias-stops':['systemd:test-old.service'],'alias-draft':['systemd:test-old.service','systemd:test-other.service','systemd:test.service'],'protected-stops':['systemd:dbus-org.freedesktop.Avahi.service'],
      'literal-stops':literalStopNames.map(name=>'systemd:'+name).filter(value=>value!=='systemd:'+literalStopNames[4]).concat('systemd:'+literalStopAlias)};
    if(Object.hasOwn(stopSelections,url.searchParams.get('fixture')))pageHtml=pageHtml.replace(/(data-draft-stops=")[^"]*(")/,'$1'+JSON.stringify(stopSelections[url.searchParams.get('fixture')]).replace(/"/g,'&quot;')+'$2');
    if(url.searchParams.get('fixture')==='alias-draft')pageHtml=pageHtml.replace('data-pending-settings="0"','data-pending-settings="1"');
    htmlCount++;res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(pageHtml);
  }catch(error){errors.push(error.message);json(res,{error:error.message},500);}
});
async function visible(page,selector){await page.locator(selector).waitFor({state:'visible'});}
async function openRepositoryByKeyboard(page) {
  const panel=page.locator('#portable-repository-panel');await panel.waitFor({state:'visible'});
  if(!await panel.evaluate(node=>node.open)) {await panel.locator(':scope > summary').focus();await page.keyboard.press('Enter');}
  assert.equal(await panel.evaluate(node=>node.open),true,'Repository disclosure opens with keyboard');
}
async function configurationControls(page) {
  // The fixture loads saved stop targets independently after navigation.
  // Snapshot only the fully populated form; retain the strict all-control diff.
  try { await page.locator('#stop-targets-list [name="stop_targets_loaded"]').waitFor({state:'attached'}); }
  catch (error) { throw new Error(error.message+'; stop-target state: '+JSON.stringify(await page.evaluate(()=>({status:document.querySelector('#stop-targets-status')?.textContent,list:document.querySelector('#stop-targets-list')?.innerHTML,saved:document.querySelector('#hostbackup-app')?.dataset.draftStops})))); }
  return page.evaluate(()=>Array.from(document.getElementById('settings-save-form').elements).filter(node=>node.name&&node.name!=='csrf_token').map(node=>[node.name,node.value,node.checked||false]));
}
// isVisible() alone let a regression through: the file list was rendered,
// but its heading was below the viewport. Don't scroll locators into view here.
async function checkDestinationNavigation(browser,base) {
  const before=postCount;
  for(const [view,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
    const page=await browser.newPage({viewport:{width,height}});
    const landed=async(id,withFocus=true)=>{
      await page.waitForFunction(({id,withFocus})=>{
        const node=document.getElementById(id);if(!node)return false;
        const rect=node.getBoundingClientRect(),focused=node===document.activeElement||node.contains(document.activeElement);
        return rect.height>0&&rect.top>=-4&&rect.top<innerHeight-36&&(!withFocus||focused);
      },{id,withFocus},{timeout:8500}).catch(async err=>{throw new Error(view+' '+id+' landing: '+JSON.stringify(await page.evaluate(id=>({hash:location.hash,focus:document.activeElement.id,top:document.getElementById(id)?.getBoundingClientRect().top,scroll:scrollY}),id))+' '+err.message);});
    };
    try {
      for(const [param,id,label] of [['browse_id','backup-browser','Dateien'],['restore_id','restore-panel','Restore']]){
        await page.goto(base);const row=page.locator(backupRow),button=row.getByRole('button',{name:label,exact:true});
        await button.focus();
        await Promise.all([page.waitForURL(url=>url.searchParams.get(param)==='fixture-ok'),page.keyboard.press('Enter')]);
        assert.equal(new URL(page.url()).hash,'#'+id);
        await landed(id);await page.locator('#backup-list-body [name="browse_id"]').first().waitFor({state:'attached'});await landed(id);
        if(param==='browse_id'){
          const open=page.locator('#backup-browser').getByRole('link',{name:'Öffnen'});
          await Promise.all([page.waitForURL(url=>url.searchParams.get('path')==='etc'),open.click()]);
          await landed(id);assert.match(await page.locator('#backup-browser table').innerText(),/hostname/);
          await Promise.all([page.waitForURL(url=>!url.searchParams.get('path')),page.getByRole('link',{name:'Eine Ebene höher'}).click()]);
          await landed(id);
        }
        await page.locator('[data-close-view="'+id+'"]').click();
        await page.waitForFunction(({param})=>{
          const btn=document.activeElement,form=btn?.closest('form');
          if(btn?.tagName!=='BUTTON'||form?.elements.namedItem(param)?.value!=='fixture-ok')return false;
          const r=btn.getBoundingClientRect();return r.top>=-2 && r.bottom<=innerHeight+2;
        },{param},{timeout:8500});
      }
      // Native fragment links are real destinations, even without JavaScript.
      const native=await browser.newPage({viewport:{width,height},javaScriptEnabled:false});
      try {
        await native.goto(base+'?browse_id=fixture-ok#backup-browser');
        await native.getByRole('link',{name:'Öffnen'}).click();
        const heading=await native.locator('#backup-browser h3').boundingBox();
        assert.ok(heading&&heading.y>=-2&&heading.y<height-30,'Native directory heading in viewport');
        await native.getByRole('link',{name:'Eine Ebene höher'}).click();
        assert.equal(new URL(native.url()).hash,'#backup-browser');
      } finally {await native.close();}
      receipts.push(view+': real backup row GETs, directory/parent links, native fallback and restore land at the result; closing returns to the selected row without a write');
      // Navigation and AJAX can finish out of order on a slow NAS. Hold the
      // actual requests until the user deliberately moves to another section.
      for(const action of ['backup-list','storage-info']) {
        let release,requested;
        const gate=new Promise(r=>release=r),started=new Promise(r=>requested=r);
        delayedNavigationRead={action,started:requested,gate};
        try {
          if(action==='backup-list') {
            await page.goto(base+'?browse_id=fixture-ok#backup-browser',{waitUntil:'domcontentloaded'});
            await landed('backup-browser');
          } else {
            await page.locator('#overview-details').evaluate(node=>node.open=true);
            await page.locator('[data-load-action="storage-info"]').click();
          }
          await started;
          await page.locator('.section-shortcuts a[href="#backup-settings"]').click();
          await landed('backup-settings');
          const response=page.waitForResponse(r=>new URL(r.url()).searchParams.get('action')===action);
          release();await (await response).finished();
          if(action==='backup-list') await page.locator('#backup-list-body [name="browse_id"]').first().waitFor({state:'attached'});
          else await page.locator('#operation-result').waitFor({state:'visible'});
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          await landed('backup-settings');
        } finally {release();delayedNavigationRead=null;}
      }
      receipts.push(view+': delayed initial list and report replies do not take focus or scroll away from a newer explicit destination');
    } finally {await page.close();}
  }
  assert.equal(postCount,before,'Opening files, navigating folders and opening restore never writes or executes a restore');
}
async function checkListExperience(browser,base) {
  const render = (raw) => {
    const program = backupRowsProgram.replace(quote(JSON.stringify(backupFixture)), quote(raw));
    return process.platform==='win32'
      ? execFileSync('C:/Program Files/Git/bin/bash.exe',['-s'],{cwd:repo,input:`PERL5LIB=${quote(perlLib)} LBPDATADIR=${quote(posix(temp))} REQUEST_METHOD=GET REMOTE_USER=fixture HTTP_USER_AGENT=fixture perl -e ${quote(program)}\n`,encoding:'utf8'})
      : execFileSync('perl',['-e',program],{cwd:repo,env:{...process.env,PERL5LIB:perlLib,LBPDATADIR:temp,REQUEST_METHOD:'GET',REMOTE_USER:'fixture',HTTP_USER_AGENT:'fixture'},encoding:'utf8'});
  };
  const markup=render(JSON.stringify([{...backupFixture[0],backup_id:'fixture-live',status:'running',validation:{}},...backupFixture]));
  const empty=render('[]');
  assert.match(empty,/Noch keine Backups/);
  for(const malformed of ['not json','{}','[null]']) {const out=render(malformed);assert.match(out,/konnte nicht geladen/);assert.doesNotMatch(out,/Noch keine Backups/);}
  for(const [view,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
    const page=await browser.newPage({viewport:{width,height}});const before=postCount;
    let list='failure',state='unknown',releaseOld,startedOld,localSaveCount=0;
    await page.route('**/*',async route=>{
      const action=new URL(route.request().url()).searchParams.get('action');
      if(action==='save-config'){
        const fields=new URLSearchParams(route.request().postData());
        assert.equal(fields.get('backup_root'),'/fixture/list-draft');++localSaveCount;
        return route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'});
      }
      if(action==='backup-list'&&list==='pending'){
        const pending=new Promise(resolve=>releaseOld=resolve);startedOld();await pending;
        return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:markup});
      }
      if(action==='backup-list')return route.fulfill({status:list==='failure'?500:200,contentType:'text/html; charset=utf-8',body:list==='failure'?'unavailable':list==='empty'?empty:markup});
      if(action==='task-overview')return route.fulfill({status:state==='error'?500:200,contentType:'application/json',body:JSON.stringify({tasks:state==='unknown'?[]:[{task:'backup-fixture-live.log',state}],active_task:state==='running'?'backup-fixture-live.log':null,target:{}})});
      return route.continue();
    });
    try {
      await page.goto(base);const listRetry=page.locator('#backup-list-retry'),notice=page.locator('#backup-list-message');
      await page.waitForFunction(()=>document.querySelector('#backup-list-message').textContent.includes('unbekannt'));
      await page.locator('#backup-root-input').fill('/fixture/list-draft');
      for(const id of ['backups','backup-settings','task-monitor','operational-overview']){
        const shortcut=page.locator('.section-shortcuts a[href="#'+id+'"]');await shortcut.focus();await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(()=>document.activeElement.id),id);
      }
      list='ready';await listRetry.click();const row=page.locator('tr[data-live-backup="fixture-live"]');await row.waitFor();assert.equal(await notice.textContent(),'');
      const manage=row.locator('[data-live-backup-manage]'),progress=row.locator('[data-show-backup-progress]');
      assert.equal(await progress.isVisible(),false);assert.equal(await row.locator('.delete-backup-form button[type="submit"]').isVisible(),false);
      const poll=async expected=>{await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForFunction(expected);};
      state='running';await poll(()=>!document.querySelector('[data-show-backup-progress]').hidden);
      assert.equal(await manage.isVisible(),false);await progress.click();assert.equal(await page.evaluate(()=>document.activeElement.id),'task-monitor');
      state='error';await poll(()=>document.querySelector('[data-show-backup-progress]').hidden&&document.querySelector('[data-live-backup-manage]').hidden);
      state='interrupted';await poll(()=>document.querySelector('[data-live-backup-state]').textContent==='Vorgang beendet');assert.equal(await manage.isVisible(),true);
      list='failure';await listRetry.click();await page.waitForFunction(()=>document.querySelector('#backup-list-message').textContent.includes('zuletzt geladene Stand'));
      assert.equal(await row.isVisible(),true);assert.equal(await listRetry.textContent(),'Liste erneut laden');
      list='empty';await listRetry.click();await page.locator('#backup-list-body').getByText(/Noch keine Backups/).waitFor();assert.equal(await notice.textContent(),'');
      assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/list-draft');assert.equal(postCount,before);
      receipts.push(view+': section shortcuts work by keyboard; list failure, retry, stale-data indication, true empty and malformed output stay distinct; only confirmed live tasks offer progress, without deletion or POST');
      list='ready';await listRetry.click();await row.waitFor();
      list='pending';const oldStarted=new Promise(resolve=>startedOld=resolve);await listRetry.click();await oldStarted;
      list='failure';await page.locator('#settings-change-popup button[type="submit"]').click();
      await page.waitForFunction(()=>document.querySelector('#backup-list-message').textContent.includes('unbekannt'));
      assert.equal(localSaveCount,1);assert.equal(await row.count(),0);assert.equal(await page.locator('#backup-list-body form').count(),0);
      assert.doesNotMatch(await notice.textContent(),/zuletzt geladene/);
      const incoming=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='backup-list'&&response.status()===200);
      releaseOld();await incoming;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await row.count(),0,'late data from the previous target must not expose its actions');
      list='empty';await listRetry.click();await page.locator('#backup-list-body').getByText(/Noch keine Backups/).waitFor();
      assert.equal(localSaveCount,1);assert.equal(postCount,before);receipts.push(view+': saved target change clears rows and their actions before retry; late list response from the previous target cannot restore them');
    } finally {await page.close();}
  }
}
async function checkBackupProgress(browser,base) {
  const full=task,incremental='backup-link-dest.log',archive='backup-portable-archive.log',repository='backup-portable-repository.log',other='export-activity-test.log';
  const ids=[full,incremental,archive,repository,other],before=postCount;
  const rsync=(percent,checks)=>'\r         65,536  '+percent+'%  123.45kB/s    0:00:00'+(checks?' (xfr#4, '+checks+')':'')+'\n';
  const record=(phase,metric,done,total,updated_at)=>'HOSTBACKUP_PROGRESS '+JSON.stringify({schema_version:1,kind:'backup',phase,metric,done,total,updated_at})+'\n';
  for(const [view,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
    const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));
    const panel=page.locator('#backup-progress-panel'),bar=page.locator('#backup-progress'),dot=page.locator('#backup-activity-dot');
    let selected=full,now=100,log='',phase='copying',state='running',mtime=100,statusError=false,statusGate=null;
    const sample=(content,nextPhase='copying',newLog=false)=>{log=(newLog?'':log)+content;phase=nextPhase;mtime=++now;};
    await page.route(url=>['task-overview','task-status'].includes(url.searchParams.get('action')),async route=>{
      const u=new URL(route.request().url()),id=u.searchParams.get('task');
      if(u.searchParams.get('action')==='task-overview')return route.fulfill({json:{active_task:full,tasks:ids.map(task=>({task,state:task===selected?state:'finished'})),target:{}}});
      if(statusGate)await statusGate;
      if(statusError)return route.fulfill({status:503,json:{error:'fixture temporarily unavailable'}});
      return route.fulfill({json:{task:id,state,phase,now,mtime,size:Buffer.byteLength(log),content_b64:Buffer.from(log).toString('base64')}});
    });
    const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const poll=async(action=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))))=>{
      const reply=page.waitForResponse(response=>{const u=new URL(response.url());return u.searchParams.get('action')==='task-status'&&u.searchParams.get('task')===selected;});
      await action();await (await reply).finished();await flush();
    };
    const select=async id=>{selected=id;state='running';await poll(()=>page.locator('#task-history').selectOption(id));};
    const noBar=async(message)=>{assert.equal(await bar.isVisible(),false,message);assert.equal(await bar.getAttribute('value'),null,message);};
    const shownPercent=async expected=>{
      assert.equal(await bar.isVisible(),true,'A known, positive denominator has a visible determinate bar');
      assert.equal(await bar.evaluate(node=>Math.round(100*node.value/node.max)),expected);
      assert.match(await panel.innerText(),new RegExp(expected+'\\s*%'));
      assert.equal(await dot.isVisible(),false,'Known progress needs no activity pulse');
    };
    const noPulse=async message=>assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none',message);
    try {
      sample('[fixture] rsync full\n'+rsync(91,'to-chk=12/16'));
      await page.goto(base);await configurationControls(page);
      if(!await page.locator('#task-monitor-content').isVisible())await page.locator('#task-monitor-toggle').click();
      await bar.waitFor({state:'visible'});await shownPercent(25);
      assert.match(await panel.innerText(),/Einträge|Dateiliste/i,'Full-copy percentage is explicitly a file-list metric, not bytes or total backup completion');
      assert.equal(await panel.evaluate(node=>!!node.closest('#task-monitor-content')),true);
      await page.locator('#backup-root-input').fill('/fixture/keep-backup-progress');
      await panel.screenshot({path:path.join(temp,'backup-progress-'+view+'.png')});
      const bounds=await panel.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+2,'Panel fits the viewport');

      sample('[fixture] rsync --link-dest\n'+rsync(95,'ir-chk=5/20'),'copying',true);await select(incremental);
      await noBar('A partial, growing rsync file list does not give an incremental-backup percentage');
      sample(rsync(99,''));await poll();await noBar('A per-file byte percentage is never backup or file-list progress');
      assert.equal(await dot.isVisible(),true,'New native copy output still signals activity without a denominator');
      sample(rsync(7,'to-chk=2/8'));await poll();await shownPercent(75);
      // Only two seconds of the last reading's lifetime remain. Hold the next
      // HTTP response: expiry must work even when no further poll completes.
      sample(rsync(7,'to-chk=1/8'));now+=29;await poll();await shownPercent(87);
      let release;statusGate=new Promise(resolve=>{release=resolve;});
      const pending=page.waitForRequest(request=>new URL(request.url()).searchParams.get('action')==='task-status');
      const reply=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='task-status');
      try {
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await pending;
        await bar.waitFor({state:'hidden',timeout:6000});
        await noBar('A stalled status request cannot keep an expired file-list bar');
        assert.match(await panel.innerText(),/30 Sekunden keine neue Messung/);
        await noPulse('Expiring a sample does not signal new work');
      } finally {now+=90;statusGate=null;release();await (await reply).finished();await flush();}
      await noBar('An old file-list percentage does not imply ongoing activity');
      sample(rsync(7,'to-chk=0/8'));await poll();await shownPercent(100);
      assert.match(await page.locator('#task-state').innerText(),/läuft/i,'Finishing the file list does not finish the backup');
      sample('','validating');await poll();await noBar('A prior copy percentage cannot spill into validation');

      sample(record('selecting_sources','source_entries',8,null,now+1),'selecting_sources',true);await select(archive);
      await noBar('Discovered sources have no denominator');
      assert.match(await panel.innerText(),/8 (?:Quell)?[Ee]inträge/);
      sample(record('copying','archive_bytes',4096,null,now+1));await poll();
      await noBar('Archive output bytes alone have no denominator');
      assert.match(await panel.innerText(),/4 KiB/);
      assert.equal(await dot.isVisible(),true,'An actual new archive sample produces a discreet activity point');
      assert.equal(await dot.getAttribute('aria-hidden'),'true');
      const animation=await dot.evaluate(node=>({count:getComputedStyle(node).animationIterationCount,name:getComputedStyle(node).animationName,width:node.getBoundingClientRect().width}));
      assert.notEqual(animation.name,'none');assert.equal(animation.count,'1');assert.ok(animation.width>0&&animation.width<=12);
      await panel.screenshot({path:path.join(temp,'backup-activity-'+view+'.png')});
      await dot.evaluate(node=>node.getAnimations().forEach(a=>a.finish()));await flush();await poll();
      await noPulse('Identical polls must not restart a finished pulse');
      now+=90;await poll();await noBar('Idle polls have no progress bar');await noPulse('Idle polls are not work');
      assert.equal(await dot.isVisible(),false,'No point claims current activity from a stale measurement');
      await page.emulateMedia({reducedMotion:'reduce'});
      sample(record('copying','archive_bytes',8192,null,now+1));await poll();await noPulse('Reduced-motion users receive no pulse animation');
      await page.emulateMedia({reducedMotion:'no-preference'});

      sample(record('copying','repository_entries',12,48,now+1),'copying',true);await select(repository);await shownPercent(25);
      sample(record('copying','repository_bytes',32768,null,now+1));await poll();
      await noBar('The repository entry-check denominator does not apply to later repository data writes');
      assert.match(await panel.innerText(),/32 KiB verarbeitet/);
      await page.locator('#task-monitor-toggle').click();await poll();
      assert.equal(await panel.isVisible(),false);await noPulse('Closing live status stops the activity animation');
      await page.locator('#task-monitor-toggle').click();await poll();await noPulse('Opening live status does not replay a measurement');
      statusError=true;await poll();await noBar('A failed poll must not claim progress');await noPulse('A failed poll must not claim activity');statusError=false;
      for(const inactive of ['queued','stale','finished','failed','stopped','interrupted']) {
        state=inactive;await poll();assert.equal(await panel.isVisible(),false,inactive+' must hide backup progress');
      }
      sample(record('copying','repository_entries',12,48,now+1));await select(other);
      assert.equal(await panel.isVisible(),false,'A different task type must ignore even well-formed backup progress');
      assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/keep-backup-progress');
      receipts.push(view+': full and incremental native file-list progress, portable archive/repository phases, unknown amounts, stale/unchanged/error polls, reduced motion, closed monitor, terminal/task switch and unsaved draft');
    } finally {await page.close();}
  }
  assert.equal(postCount,before,'Backup status inspection is read-only');
}
async function checkIntegrityProgress(browser,base) {
  const previousFinished=taskFinished;taskFinished=false;
  const record=(fields={})=>'HOSTBACKUP_PROGRESS '+JSON.stringify({schema_version:1,kind:'integrity',phase:'reading',updated_at:100,entries_checked:3,files_checked:2,bytes_read:50,bytes_total:100,...fields});
  const set=(fields={},progress={})=>{integrityFixture={state:'running',phase:'verifying',now:100,mtime:100,content_b64:Buffer.from(record(progress)).toString('base64'),...fields};};
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      set();
      let activeIntegrityTask=integrityTask;
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(()=>{window.integrityPulseStarts=0;document.addEventListener('animationstart',event=>{if(event.target.id==='integrity-activity-dot')window.integrityPulseStarts++;},true);});
      const refresh=async()=>{await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));};
      const poll=async()=>{const reply=page.waitForResponse(response=>response.url().includes('action=task-status')&&response.url().includes(activeIntegrityTask));await refresh();await reply;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
      const pulseCount=()=>page.evaluate(()=>window.integrityPulseStarts);
      const waitPulseEnd=()=>page.waitForFunction(()=>document.getElementById('integrity-activity-dot').getAnimations().every(animation=>animation.playState!=='running'));
      try {
        await page.goto(base);await configurationControls(page);
        await page.locator('#task-history').evaluate((node,id)=>{node.add(new Option(id,id));node.value=id;node.dispatchEvent(new Event('change',{bubbles:true}));},integrityTask);
        await page.waitForFunction(()=>document.getElementById('integrity-progress').getAttribute('value')==='50');
        const panel=page.locator('#integrity-progress-panel'),bar=page.locator('#integrity-progress'),result=page.locator('#integrity-result'),dot=page.locator('#integrity-activity-dot');
        assert.equal(await panel.evaluate(node=>!!node.closest('#task-monitor-content')),true);
        assert.match(await panel.innerText(),/50 % der Archivdatei gelesen/);
        assert.equal(await bar.isVisible(),true,'Known archive size retains a measured progress bar');
        assert.equal(await dot.isVisible(),false,'Known archive percentage does not also show an activity dot');
        assert.equal(await result.isVisible(),false);
        await page.locator('[name="backup_root"]').fill('/draft/keep-progress');
        const postsBefore=postCount;
        await page.locator('#task-monitor-toggle').click();await refresh();
        assert.equal(await page.locator('#task-monitor-content').isVisible(),false,'Polling never reopens a closed live status');
        await page.locator('#task-monitor-toggle').click();
        await panel.evaluate(node=>node.scrollIntoView({block:'center'}));
        await panel.screenshot({path:path.join(temp,'integrity-progress-'+view+'.png')});
        assert.ok((await panel.boundingBox()).width<=width,'Progress fits the mobile viewport');
        set({now:101}, {updated_at:101,bytes_total:null,bytes_read:150,entries_checked:4,files_checked:3});await poll();
        await page.waitForFunction(()=>document.getElementById('integrity-progress-detail').textContent.includes('3 Dateiinhalte'));
        assert.equal(await bar.getAttribute('value'),null,'Unknown total never invents a percentage');
        assert.equal(await bar.isVisible(),false,'An unknown total has no wide indeterminate progress bar');
        assert.equal(await dot.isVisible(),true);assert.equal(await dot.getAttribute('aria-hidden'),'true');
        await page.waitForFunction(()=>window.integrityPulseStarts===1);
        const activityStyle=await dot.evaluate(node=>{const style=getComputedStyle(node),rect=node.getBoundingClientRect();return {width:rect.width,height:rect.height,duration:style.animationDuration,iterations:style.animationIterationCount};});
        assert.ok(activityStyle.width>=4&&activityStyle.width<=12&&Math.abs(activityStyle.width-activityStyle.height)<1,'Unknown progress uses a small circular indicator: '+JSON.stringify(activityStyle));
        assert.equal(activityStyle.duration,'1.8s');assert.equal(activityStyle.iterations,'1','A measured update pulses only once');
        await panel.evaluate(node=>node.scrollIntoView({block:'center'}));
        await panel.screenshot({path:path.join(temp,'integrity-activity-'+view+'.png')});
        await waitPulseEnd();const firstPulseCount=await pulseCount();await poll();
        assert.equal(await pulseCount(),firstPulseCount,'Polling the same measurement after its pulse ended must not animate again');
        assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none');
        set({now:102}, {updated_at:102,bytes_total:null,bytes_read:200,entries_checked:5,files_checked:4});await poll();
        await page.waitForFunction(count=>window.integrityPulseStarts===count+1,firstPulseCount);
        assert.match(await panel.innerText(),/4 Dateiinhalte vollständig gelesen/);
        const secondPulseCount=await pulseCount();
        set({now:103}, {updated_at:101,bytes_total:null,bytes_read:150,entries_checked:4,files_checked:3});await poll();
        assert.match(await panel.innerText(),/4 Dateiinhalte vollständig gelesen/,'An out-of-order record must not move the measured counters backwards');
        assert.equal(await pulseCount(),secondPulseCount,'An old record is not a new activity signal');
        set({now:182}, {updated_at:102,bytes_total:null,bytes_read:200,entries_checked:5,files_checked:4});await poll();
        await page.waitForFunction(()=>document.getElementById('integrity-progress-age').textContent.includes('80 Sekunden'));
        assert.equal(await bar.isVisible(),false,'Stale readings do not keep an activity animation running');
        assert.equal(await dot.isVisible(),true);assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','A stale measurement leaves only a static dot');
        assert.equal(await pulseCount(),secondPulseCount);
        set({now:183}, {phase:'comparing',updated_at:183,bytes_total:null,bytes_read:200,entries_checked:5,files_checked:4});await poll();
        await page.waitForFunction(()=>document.getElementById('integrity-progress-title').textContent.includes('auswerten'));
        assert.equal(await bar.getAttribute('value'),null,'All bytes read is not successful verification');
        assert.equal(await bar.isVisible(),false);assert.equal(await dot.isVisible(),true);
        await page.waitForFunction(count=>window.integrityPulseStarts===count+1,secondPulseCount);
        const comparingPulseCount=await pulseCount();
        await page.locator('#task-monitor-toggle').click();await poll();
        assert.equal(await dot.isVisible(),false);assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','Closing live status immediately stops the pulse');
        assert.equal(await pulseCount(),comparingPulseCount,'A hidden live panel must not replay a measurement');
        set({now:184}, {phase:'comparing',updated_at:184,bytes_total:null,bytes_read:200,entries_checked:6,files_checked:4});await poll();
        assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','Even a new measured record must not animate inside a closed live panel');
        assert.equal(await pulseCount(),comparingPulseCount);
        await page.locator('#task-monitor-toggle').click();await poll();
        assert.equal(await dot.isVisible(),true);assert.equal(await pulseCount(),comparingPulseCount,'Reopening the same measurement must not restart its pulse');
        set({now:185}, {phase:'comparing',updated_at:185,bytes_total:null,bytes_read:200,entries_checked:7,files_checked:4});await poll();
        await page.waitForFunction(count=>window.integrityPulseStarts===count+1,comparingPulseCount);
        const beforeNetworkError=await pulseCount();
        set({httpError:true});await poll();
        await page.waitForFunction(()=>document.getElementById('task-heartbeat').textContent.includes('momentan nicht erreichbar'));
        assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','A network error stops the activity animation');
        assert.equal(await pulseCount(),beforeNetworkError);
        await page.emulateMedia({reducedMotion:'reduce'});
        set({now:186}, {phase:'comparing',updated_at:186,bytes_total:null,bytes_read:200,entries_checked:8,files_checked:4});await poll();
        assert.equal(await dot.isVisible(),true);assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','Reduced-motion preference suppresses a new measured pulse');
        assert.equal(await pulseCount(),beforeNetworkError);
        await page.emulateMedia({reducedMotion:'no-preference'});await poll();
        assert.equal(await pulseCount(),beforeNetworkError,'Changing the motion preference must not replay old progress');
        for(const [state,phase,title,tone] of [
          ['finished','baseline_created','Vergleichsbasis gespeichert','info'],
          ['finished','verified','Integritätsprüfung bestanden','ok'],
          ['failed','changed','Abweichungen von der Vergleichsbasis','warning'],
          ['failed','failed','nicht erfolgreich abgeschlossen','error']
        ]) {
          set({state,phase});await refresh();
          await page.waitForFunction(value=>document.getElementById('integrity-result-title').textContent.includes(value),title);
          assert.equal(await panel.isVisible(),false);assert.equal(await result.isVisible(),true);
          assert.equal(await dot.isVisible(),false);assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','A terminal outcome has no remaining activity animation');
          assert.ok((await result.getAttribute('class')).split(' ').includes(tone));
          if(phase==='baseline_created') {
            assert.doesNotMatch(await result.innerText(),/Prüfung bestanden/);
            await result.evaluate(node=>node.scrollIntoView({block:'start'}));
            await result.screenshot({path:path.join(temp,'integrity-baseline-'+view+'.png')});
          }
        }
        activeIntegrityTask='verify-legacy-'+view+'-fixture.log';
        set({fixture_task:activeIntegrityTask,content_b64:Buffer.from('old worker without progress records').toString('base64')});
        await page.locator('#task-history').evaluate((node,id)=>{node.add(new Option(id,id));node.value=id;node.dispatchEvent(new Event('change',{bubbles:true}));},activeIntegrityTask);
        await page.waitForFunction(()=>document.getElementById('integrity-progress-detail').textContent.includes('noch keine Fortschrittsdaten'));
        assert.equal(await result.isVisible(),false);assert.equal(await bar.isVisible(),false);
        assert.equal(await dot.isVisible(),true);assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','Missing measurements show a static indicator, not invented activity');
        set({fixture_task:activeIntegrityTask,delay:500,httpError:true});
        const pending=page.waitForRequest(request=>request.url().includes('action=task-status')&&request.url().includes(activeIntegrityTask));
        await refresh();await pending;
        await page.locator('#task-history').selectOption(task);await page.waitForTimeout(650);await refresh();
        await page.waitForFunction(()=>document.getElementById('task-state').textContent.includes('Backup abgeschlossen'));
        assert.equal(await panel.isVisible(),false);assert.equal(await result.isVisible(),false);
        assert.equal(await dot.isVisible(),false);assert.equal(await dot.evaluate(node=>getComputedStyle(node).animationName),'none','Switching to another task clears integrity activity');
        assert.doesNotMatch(await page.locator('#task-heartbeat').innerText(),/momentan nicht erreichbar/,'Old request failure cannot overwrite selected task');
        assert.equal(await page.locator('[name="backup_root"]').inputValue(),'/draft/keep-progress');
        assert.equal(postCount,postsBefore,'Status inspection never submits actions');
        receipts.push(view+': live-status integrity progress keeps measured archive percentages; unknown totals use a small static dot with one brief pulse only per fresh monotonic measurement; repeated/stale/missing/hidden/error/reduced-motion states do not animate; outcomes, task switches, closing and drafts remain correct');
      } finally {await page.close();}
    }
  } finally {integrityFixture=null;taskFinished=previousFinished;}
}
async function checkIntegrityReport(browser,base) {
  const previousFinished=taskFinished;taskFinished=false;
  const firstTask='verify-20261129-opaque-123.log',secondTask='verify-unrelated-name-456.log';
  const firstBackup='20261128-233605-261659',secondBackup='custom_id-with-dashes.7';
  const status=(taskId,backupId,fields={})=>{integrityFixture={fixture_task:taskId,state:'finished',phase:'verified',now:100,mtime:100,content_b64:'',verification_backup_id:backupId,...fields};};
  const reportFor=(backupId,fields={})=>({backup_id:backupId,status:'verified',checked_at:'2026-11-28T10:00:00Z',baseline_at:'2026-11-27T09:00:00Z',content_verified:true,report_available:true,changes:[],...fields});
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      status(firstTask,firstBackup);verificationReply=reportFor(firstBackup);verificationReadError=false;reportDelay=0;
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));
      const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const select=async taskId=>{await page.locator('#task-history').evaluate((node,id)=>{if(!Array.from(node.options).some(option=>option.value===id))node.add(new Option(id,id));node.value=id;node.dispatchEvent(new Event('change',{bubbles:true}));},taskId);};
      const poll=async taskId=>{const reply=page.waitForResponse(response=>response.url().includes('action=task-status')&&new URL(response.url()).searchParams.get('task')===taskId);await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await reply;await frame();};
      try {
        await page.goto(base);await configurationControls(page);await select(firstTask);
        const form=page.locator('#integrity-report-form'),button=form.locator('button[type="submit"]'),report=page.locator('#operation-result');
        await form.waitFor({state:'visible'});
        assert.equal(await form.getAttribute('method'),'get');assert.equal(await form.locator('[name="backup_id"]').inputValue(),firstBackup);
        assert.equal(await form.getAttribute('data-report-task'),firstTask);
        assert.equal(await button.innerText(),'Prüfbericht anzeigen');
        assert.match(await page.locator('#integrity-result').innerText(),/zuletzt gespeicherten Prüfbericht/);
        assert.match(await page.locator('#integrity-result').innerText(),/Prüfdatum/);
        assert.match(await page.locator('#integrity-result').innerText(),/ohne eine neue Prüfung zu starten/);
        await page.locator('[name="backup_root"]').fill('/draft/keep-report');const postsBefore=postCount;
        const openReport=async()=>{const reply=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='verification-report');await button.click();await reply;await frame();};
        const closeReport=async()=>{await report.locator('[data-close-view="operation-result"]').click();await report.waitFor({state:'hidden'});};
        const getsBefore=verificationGetRequests.length;
        await button.focus();
        await poll(firstTask);assert.equal(await page.evaluate(()=>!!document.activeElement.closest('#integrity-report-form')),true,'Unchanged terminal polling preserves keyboard focus on the report button');
        const firstReply=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='verification-report');
        await page.keyboard.press('Enter');await firstReply;await report.waitFor({state:'visible'});await frame();
        assert.deepEqual(verificationGetRequests.slice(getsBefore),[{method:'GET',backup_id:firstBackup}],'Keyboard action reads exactly the backend-bound backup, without parsing the task name');
        assert.match(await report.innerText(),new RegExp(firstBackup));assert.match(await report.innerText(),/2026-11-28T10:00:00Z/);
        assert.match(await report.innerText(),/früheren oder späteren Prüflauf/);
        assert.equal(await page.locator('#verification-download').isVisible(),true);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'operation-result');
        await report.evaluate(node=>node.scrollIntoView({block:'start'}));
        await report.screenshot({path:path.join(temp,'integrity-report-'+view+'.png')});
        assert.ok((await report.boundingBox()).width<=width,'The report stays inside the viewport');
        await closeReport();assert.equal(await page.evaluate(()=>!!document.activeElement.closest('#integrity-report-form')),true,'Closing returns keyboard focus to its report opener');
        const readCount=verificationGetRequests.length;
        await page.locator('#operation-result-toggle').click();await report.waitFor({state:'visible'});await closeReport();
        assert.equal(verificationGetRequests.length,readCount,'Reopening an already displayed report does not rerun verification or re-read it');

        for(const [state,phase] of [['finished','baseline_created'],['finished','verified'],['failed','changed'],['failed','failed'],['interrupted','process_missing']]) {
          status(firstTask,firstBackup,{state,phase});await poll(firstTask);
          assert.equal(await form.isVisible(),true,'A known terminal task offers its stored report even when verification failed');
          assert.equal(await form.locator('[name="backup_id"]').inputValue(),firstBackup);
        }
        for(const [kind,fields,expected,download] of [
          ['missing',{status:'not_checked',report_available:false,content_verified:false,message:'Noch kein gespeicherter Bericht.'},/Noch kein Bericht|Noch kein gespeicherter Bericht/,false],
          ['stale',{status:'stale',content_verified:false,message:'Früherer Bericht, nicht dem aktuellen Stand zugeordnet.'},/nicht sicher zuordnen|Früherer Bericht/,true],
          ['unreadable',{status:'error',report_available:false,content_verified:false,message:'Der gespeicherte Bericht ist nicht lesbar.'},/nicht lesbar/,false]
        ]) {
          verificationReply=reportFor(firstBackup,fields);await openReport();await report.waitFor({state:'visible'});
          assert.match(await report.innerText(),expected,kind);assert.equal(await page.locator('#verification-download').isVisible(),download,kind+' download availability follows the stored report');
          assert.doesNotMatch(await report.innerText(),/Dateien stimmen mit der gespeicherten Prüfsummen-Basis überein/,kind+' cannot masquerade as a successful comparison');
          await closeReport();
        }
        verificationReply=reportFor(secondBackup,{message:'WRONG_BACKUP_PAYLOAD'});await openReport();
        assert.equal(await report.isVisible(),false,'A mismatched response identity cannot be shown as this task report');
        assert.ok((await page.locator('#action-feedback').getAttribute('class')).split(' ').includes('error'));
        assert.doesNotMatch(await page.locator('#operation-result').innerText(),/WRONG_BACKUP_PAYLOAD/);
        verificationReadError=true;await openReport();
        assert.match(await page.locator('#action-feedback').innerText(),/Prüfbericht-Testfehler/);assert.equal(await report.isVisible(),false);
        verificationReadError=false;

        for(const invalid of [undefined,null,'','../other','unsafe\nname','<img src=x onerror=alert(1)>']) {
          status(firstTask,invalid);await poll(firstTask);
          assert.equal(await form.isVisible(),false,'Missing or invalid mapping must not leave a usable report action');
          assert.equal(await form.locator('[name="backup_id"]').inputValue(),'');
        }
        status(firstTask,firstBackup,{state:'running',phase:'verifying'});await poll(firstTask);
        assert.equal(await form.isVisible(),false);assert.equal(await form.locator('[name="backup_id"]').inputValue(),'','An unfinished task cannot retain an old terminal report target');
        status(task,firstBackup);await select(task);await poll(task);
        assert.equal(await form.isVisible(),false);assert.equal(await form.locator('[name="backup_id"]').inputValue(),'','A non-verification task never receives this action');

        for(const errorResponse of [false,true]) {
          status(firstTask,firstBackup);await select(firstTask);await form.waitFor({state:'visible'});
          verificationReply=reportFor(firstBackup,{message:'LATE_OLD_TASK_REPORT'});verificationReadError=errorResponse;reportDelay=500;
          if(await page.locator('#action-feedback').isVisible())await page.locator('[data-close-view="action-feedback"]').click();
          const started=page.waitForRequest(request=>new URL(request.url()).searchParams.get('action')==='verification-report');
          const finished=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='verification-report');
          await button.click();await started;
          status(secondTask,secondBackup);await select(secondTask);await finished;await poll(secondTask);
          assert.equal(await form.locator('[name="backup_id"]').inputValue(),secondBackup,'Task changes use the second explicit backend mapping');
          assert.equal(await form.getAttribute('data-report-task'),secondTask);
          assert.equal(await report.isVisible(),false,'A late old-task report cannot open after task selection changed');
          assert.doesNotMatch(await page.locator('#action-feedback').innerText(),/Prüfbericht-Testfehler/,'A late error cannot overwrite the selected task feedback');
        }
        verificationReadError=false;reportDelay=0;verificationReply=reportFor(secondBackup);
        await openReport();await report.waitFor({state:'visible'});assert.match(await report.innerText(),new RegExp(secondBackup));await closeReport();
        assert.deepEqual(verificationGetRequests.at(-1),{method:'GET',backup_id:secondBackup});

        reportDelay=500;
        const closeStarted=page.waitForRequest(request=>new URL(request.url()).searchParams.get('action')==='verification-report');
        const closeFinished=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='verification-report');
        await button.click();await closeStarted;await page.locator('#task-monitor-toggle').click();await closeFinished;await frame();
        assert.equal(await page.locator('#task-monitor-content').isVisible(),false);assert.equal(await report.isVisible(),false,'Closing live status cancels only its pending report presentation');
        reportDelay=0;
        await page.locator('#task-monitor-toggle').click();await form.waitFor({state:'visible'});await openReport();await report.waitFor({state:'visible'});await closeReport();
        assert.equal(await page.locator('[name="backup_root"]').inputValue(),'/draft/keep-report');
        assert.equal(postCount,postsBefore,'Showing reports never POSTs, starts another verification or saves the draft');
        receipts.push(view+': terminal integrity report button uses the explicit task-to-backup binding and GET only; verifies response identity, preserves honest missing/stale/error states, rejects late task/close responses and keeps drafts, keyboard focus and closable reports');
      } finally {verificationReply=null;verificationReadError=false;reportDelay=0;await page.close();}
    }
  } finally {integrityFixture=null;verificationReply=null;verificationReadError=false;reportDelay=0;taskFinished=previousFinished;}
}
async function checkReportDeletion(browser,base){
  const previousFinished=taskFinished;taskFinished=true;
  const id='fixture-ok',taskId='verify-fixture.log',revision='a'.repeat(64),replacement='b'.repeat(64);
  const report=(token,fields={})=>({backup_id:id,status:'verified',checked_at:'2026-11-29T09:00:00Z',report_available:true,
    content_verified:true,report_token:token,restore_test:{result:'passed',tested_at:'2026-11-20',applies_to_current_manifest:true},...fields});
  const actionOfResponse=r=>new URL(r.url()).searchParams.get('action');
  try {
    for(const [view,width,height] of [['desktop',1440,1000],['mobile',390,844]]){
      const page=await browser.newPage({viewport:{width,height}});
      let accept=false;const prompts=[];page.on('pageerror',error=>errors.push(error.message));
      page.on('dialog',async dialog=>{prompts.push(dialog.message());if(accept)await dialog.accept();else await dialog.dismiss();});
      const before=postCount,result=page.locator('#operation-result'),del=page.getByRole('button',{name:'Prüfbericht löschen',exact:true});
      const open=async live=>{
        const button=live?page.locator('#integrity-report-form button[type="submit"]'):page.locator(backupRow+' form:has([name="action"][value="verification-report"]) button[type="submit"]');
        if(!live)await page.locator(backupRow+' .backup-extra-actions').evaluate(node=>node.open=true);
        const [answer]=await Promise.all([page.waitForResponse(r=>actionOfResponse(r)==='verification-report'),button.click()]);
        await answer.finished();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      };
      try {
        integrityFixture={fixture_task:taskId,verification_backup_id:id,state:'finished',phase:'verified',now:100,mtime:100,content_b64:''};
        verificationReply=report(revision);
        await page.goto(base+'?fixture=verify&active_task='+taskId);await configurationControls(page);
        await open(true);await del.waitFor({state:'visible'});
        assert.doesNotMatch(await result.locator('pre').textContent(),/report_token/,'No transport revision in user report');
        const download=page.waitForEvent('download');await page.locator('#verification-download').click();const file=await (await download).path();
        assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(file,'utf8')),'report_token'),false,'Downloaded JSON is not a deletion receipt');
        const tokens=tokenNumber;
        await del.focus();await page.keyboard.press('Enter');assert.equal(prompts.length,1);assert.match(prompts[0],/fixture-ok.*Nur der gespeicherte Prüfbericht.*Backup, Prüfsummen-Vergleichsbasis und persönliche Restore-Testeinträge bleiben erhalten/);
        assert.equal(postCount,before);assert.equal(tokenNumber,tokens,'Cancel does not even refresh CSRF');assert.ok(await del.isVisible());
        // Change the report on the server between rendering and confirming.
        accept=true;verificationReply=report(replacement);await del.click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('inzwischen geändert'));
        assert.equal(verificationReply.report_token,replacement);assert.equal(postCount,before+1);
        await open(false);await del.waitFor({state:'visible'});tokenDelay=250;
        const success=page.waitForResponse(r=>actionOfResponse(r)==='delete-verification-report'&&r.ok());
        await del.click();await del.evaluate(node=>node.dispatchEvent(new MouseEvent('click',{bubbles:true})));
        await success;await result.getByRole('heading',{name:'Prüfbericht gelöscht'}).waitFor();tokenDelay=0;
        assert.equal(postCount,before+2,'Double click causes exactly one deletion');assert.equal(prompts.length,3,'Only one confirmation even for repeated activation');
        assert.equal(await del.count(),0);assert.equal(await page.locator('#verification-download').count(),0);
        await open(true);assert.match(await result.innerText(),/Kein Prüfbericht.*gespeichert/);assert.match(await result.innerText(),/Persönlich dokumentierter Restore-Test: Erfolgreich/);
        assert.equal(await del.count(),0);assert.equal(await page.locator('#verification-download').count(),0);
        for(const fields of [{report_token:undefined},{report_token:'x'.repeat(64)},{report_token:'c'.repeat(64)+'\n'},{report_available:false,status:'error'},{status:'not_checked'}]){
          verificationReply=report(revision,fields);await open(false);assert.equal(await del.count(),0,'Never offer deletion for absent/unbound/unreadable report');
        }
        // Close during CSRF refresh: the confirmed but abandoned selection cannot write.
        verificationReply=report('c'.repeat(64),{status:'stale'});await open(true);tokenDelay=700;
        const refresh=page.waitForResponse(r=>actionOfResponse(r)==='csrf-token');
        await del.click();await page.locator('[data-close-view="operation-result"]').click();await (await refresh).finished();tokenDelay=0;
        await page.waitForFunction(()=>!document.querySelector('#delete-verification-report')?.disabled);
        assert.equal(postCount,before+2);assert.equal(verificationReply.status,'stale');
        // Accept deletion from live status, but finish the reply after a newer report was opened on a row.
        await open(true);
        let release,received;const receivedPromise=new Promise(r=>received=r);deleteResponseGate={started:received,wait:new Promise(r=>release=r)};
        try{
          const response=page.waitForResponse(r=>actionOfResponse(r)==='delete-verification-report'&&r.ok());
          await del.click();await receivedPromise;verificationReply=report('d'.repeat(64),{message:'NEUER BERICHT BLEIBT SICHTBAR'});
          await open(false);release();await (await response).finished();
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          assert.match(await result.innerText(),/NEUER BERICHT BLEIBT SICHTBAR/);assert.ok(await del.isVisible());
        } finally {release();deleteResponseGate=null;}
        // Switch away from the live task while CSRF is in flight. The old
        // confirmation must neither act on the old nor the newly selected task.
        await open(true);tokenDelay=650;
        const session=page.waitForResponse(r=>actionOfResponse(r)==='csrf-token');
        await del.click();await page.locator('#task-history').selectOption(task);
        await (await session).finished();tokenDelay=0;
        assert.equal(await del.count(),0);assert.equal(verificationReply.report_token,'d'.repeat(64));
        assert.equal(postCount,before+3);assert.ok(postActions.slice(-3).every(a=>a==='delete-verification-report'));
        // A saved target change invalidates both visible controls and a read
        // already in flight, even if the new target happens to use the same ID.
        await open(false);await del.waitFor({state:'visible'});let releaseRead,startedRead;
        const seen=new Promise(r=>startedRead=r);delayedNavigationRead={action:'verification-report',started:startedRead,gate:new Promise(r=>releaseRead=r)};
        const pending=open(false).then(()=>null,error=>error),oldFailSave=failSave;
        try {
          await seen;failSave=false;
          await page.locator('#backup-root-input').fill('/fixture/another-backup-target');
          try {
            await Promise.all([page.waitForResponse(r=>actionOfResponse(r)==='save-config',{timeout:5000}),page.locator('#settings-change-popup button[type="submit"]').click({timeout:5000})]);
          } catch(error){throw new Error(view+' save after pending report: '+error.message+'; '+JSON.stringify(await page.evaluate(()=>({notice:document.querySelector('#action-feedback').textContent,invalid:[...document.querySelector('#settings-save-form').elements].filter(e=>e.validity&&!e.validity.valid).map(e=>[e.name,e.validationMessage]),dirty:document.querySelector('#settings-change-popup').getAttribute('aria-hidden')}))));}
          assert.equal(await del.count(),0);releaseRead();assert.equal(await pending,null);
          assert.equal(await del.count(),0);assert.equal(await page.locator('#verification-download').count(),0);
        } finally {releaseRead();delayedNavigationRead=null;failSave=oldFailSave;}
        receipts.push(view+': explicit report-only delete from row and live status: keyboard cancel, validated revision and fresh CSRF, no duplicate, stale/missing/unsafe responses, close-before-send and delayed-receipt races; personal restore evidence and newer reports remain visible');
        receipts.push(view+': switching the selected live task or saving another target drops obsolete report controls and suppresses delayed reads/writes even for identical backup IDs');
      } finally {tokenDelay=0;verificationReply=null;await page.close();}
    }
  } finally {integrityFixture=null;verificationReply=null;taskFinished=previousFinished;}
}
async function checkDockerPreflight(browser,base) {
  const previousFinished=taskFinished;taskFinished=true;
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
      try {
        await page.goto(base);await configurationControls(page);
        await page.locator('#overview-details').evaluate(node=>node.open=true);
        const result=page.locator('#operation-result'),postsBefore=postCount;
        for(const [state,label] of [['absent','Nicht erforderlich'],['available','OK'],['unavailable','Nicht geprüft'],['required-unavailable','Nicht erfüllt']]) {
          dockerPreviewMode=state;
          await page.locator('[data-load-action="backup-preview"]').click();
          await page.waitForFunction(expected=>document.querySelector('#operation-result').textContent.includes('Docker im LoxBerry-Kontext: '+expected),label);
          const text=await result.innerText();
          if(state==='available')assert.match(text,/running=0/);
          else assert.doesNotMatch(text,/running=0/,'Unknown or absent Docker must not claim a known zero count');
          if(state==='required-unavailable')assert.match(text,/Backup noch nicht möglich/);
          else assert.doesNotMatch(text,/Backup noch nicht möglich|Nicht erfüllt/);
          assert.equal(await result.locator('img').count(),0);assert.equal(await page.evaluate(()=>window.unsafeDockerProbe),undefined);
          assert.equal(postCount,postsBefore,'Read-only Docker preview never starts a backup');
          const layout=await result.evaluate(node=>({right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth}));
          assert.ok(layout.right<=width+1&&layout.overflow<=1,JSON.stringify(layout));
          await page.locator('[data-close-view="operation-result"]').click();await result.waitFor({state:'hidden'});
        }
        await page.locator('.topbar-actions button[type="submit"]').click();
        await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('Backup nicht gestartet'));
        assert.match(await result.innerText(),/Docker im LoxBerry-Kontext: Nicht erfüllt/);
        assert.equal(await page.locator('.preflight-confirm').count(),0,'Required Docker stop failure cannot be overridden as a warning');
        assert.equal(new URL(page.url()).searchParams.has('active_task'),false);
        await page.locator('[data-close-view="operation-result"]').click();await result.waitFor({state:'hidden'});
        receipts.push(view+': Docker absent is not required, reachable zero is OK, unknown is not checked, required unavailable blocks without override; all previews close and render safe text');
      } finally {dockerPreviewMode=null;await page.close();}
    }
  } finally {dockerPreviewMode=null;taskFinished=previousFinished;}
}
async function checkWatchdogPreflight(browser,base) {
  const previousFinished=taskFinished;
  taskFinished=true;watchdogPreviewMode='blocked';
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
      try {
        await page.goto(base);await configurationControls(page);
        const postsBefore=postCount,result=page.locator('#operation-result');
        await page.locator('#overview-details').evaluate(node=>node.open=true);
        await page.locator('[data-load-action="backup-preview"]').click();
        await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('Backup noch nicht möglich'));
        assert.match(await result.innerText(),/Docker-Watchdog-Koordination: Nicht erfüllt/);
        assert.match(await result.innerText(),/LoxPanel vor der Vorprüfung in seiner eigenen Oberfläche stoppen/);
        assert.equal(await result.locator('img').count(),0);assert.equal(await page.evaluate(()=>window.unsafeWatchdog),undefined);
        assert.equal(postCount,postsBefore,'Reading the failed preview never starts a backup');
        await result.screenshot({path:path.join(temp,'watchdog-preflight-'+view+'.png')});
        await page.locator('[data-close-view="operation-result"]').click();await result.waitFor({state:'hidden'});
        await page.locator('.topbar-actions button[type="submit"]').click();
        await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('Backup nicht gestartet'));
        assert.match(await result.innerText(),/LoxPanel vor der Vorprüfung in seiner eigenen Oberfläche stoppen/);
        assert.equal(await page.locator('.preflight-confirm').count(),0,'A missing coordination cannot be overridden as a warning');
        assert.equal(postCount,postsBefore+1);assert.equal(new URL(page.url()).searchParams.has('active_task'),false);
        watchdogPreviewMode='manual';
        await page.locator('[data-load-action="backup-preview"]').click();
        await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('LoxPanel ist bewusst gestoppt'));
        assert.match(await result.innerText(),/Docker-Watchdog-Koordination: OK/);
        assert.match(await result.innerText(),/nach dem Backup dort wieder starten/);
        assert.doesNotMatch(await result.innerText(),/Backup noch nicht möglich/);
        assert.equal(await result.locator('img').count(),0);
        const layout=await result.evaluate(node=>({right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth}));
        assert.ok(layout.right<=width+1&&layout.overflow<=1,JSON.stringify(layout));
        await page.locator('[data-close-view="operation-result"]').click();await result.waitFor({state:'hidden'});
        receipts.push(view+': watchdog preflight displays failed cause and own-app stop instructions before start; blocked start retains details without override or redirect; confirmed manual stop gives restart reminder; report remains closable and safe text');
      } finally {watchdogPreviewMode='blocked';await page.close();}
    }
  } finally {watchdogPreviewMode=null;taskFinished=previousFinished;}
}
async function checkContainerIssues(browser,base) {
  containerIssueFixture=true;
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));
      try {
        const postsBefore=postCount;
        await page.goto(base+'?fixture=container-issues&active_task='+task);
        const panel=page.locator('#task-container-issues'),items=panel.locator(':scope > div'),summary=panel.locator(':scope > summary');
        await visible(page,'#task-container-issues');
        assert.equal(await panel.evaluate(node=>node.open),true,'New container diagnosis opens automatically');
        assert.equal(await items.count(),4,'Multiple valid issues are shown; invalid IDs/states are discarded');
        const running=await items.nth(0).innerText(),missing=await items.nth(1).innerText(),unavailable=await items.nth(2).innerText();
        assert.match(running,/Container „loxpanel“ wurde unerwartet wieder gestartet/);assert.ok(running.includes('a'.repeat(64)));assert.match(running,/nach dem Kopieren/);assert.match(running,/eigene Oberfläche.*Wartungsmodus/);assert.match(running,/genaue Auslöser ist nicht bekannt/);
        assert.match(missing,/Container „sonn-core“ ist unter seiner ursprünglichen ID nicht mehr vorhanden/);assert.ok(missing.includes('b'.repeat(64)));assert.match(missing,/vor dem Kopieren/);assert.match(missing,/Neuerstellung ist möglich, aber damit nicht nachgewiesen/);assert.match(missing,/Stoppauswahl kontrollieren/);
        assert.match(unavailable,/Docker-Zustand von „database_1“ konnte nicht geprüft werden/);assert.ok(unavailable.includes('c'.repeat(64)));assert.match(unavailable,/kein Nachweis für einen Neustart oder eine Löschung/);assert.match(unavailable,/Docker erreichbar/);
        assert.ok((await items.nth(3).innerText()).includes('d'.repeat(64)),'Unsafe container name falls back to the immutable ID');
        assert.doesNotMatch(await panel.innerText(),/invalid-id|invalid-state|<img|<script>/);assert.equal(await panel.locator('img,script').count(),0);assert.equal(await page.evaluate(()=>window.unsafeContainer),undefined);
        assert.match(await panel.innerText(),/nicht zwingend den aktuellen Zustand/);assert.match(await panel.innerText(),/laufende Datenbank ist nicht automatisch konsistent/);
        const diagnosis=await panel.innerText();
        assert.ok((await page.locator('#task-log').textContent()).length>10000,'A long log tail cannot replace the structured diagnosis');
        assert.doesNotMatch(await page.locator('#task-log').textContent(),/loxpanel|sonn-core|database_1/,'Diagnosis is not recovered from a lucky match in the visible log tail');
        const layout=await panel.evaluate(node=>({beforeLog:!!(node.compareDocumentPosition(document.querySelector('#task-log'))&Node.DOCUMENT_POSITION_FOLLOWING),right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth}));
        assert.ok(layout.beforeLog&&layout.right<=width+1&&layout.overflow<=1,view+' diagnosis precedes the log and stays readable in the viewport '+JSON.stringify(layout));
        assert.match(await page.locator('#overview-last-failure').innerText(),/loxpanel.*läuft trotz Backup-Stopp wieder/);
        await panel.screenshot({path:path.join(temp,'container-issues-'+view+'.png')});
        await summary.focus();await page.keyboard.press('Enter');assert.equal(await panel.evaluate(node=>node.open),false);
        await page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='task-status',{timeout:15000});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await panel.evaluate(node=>node.open),false,'Identical polling respects an explicitly collapsed diagnosis');
        await summary.focus();await page.keyboard.press('Enter');assert.equal(await panel.innerText(),diagnosis);
        await page.reload();await visible(page,'#task-container-issues');assert.equal(await panel.innerText(),diagnosis,'Persisted backend issues survive page reload independently of the live log tail');
        await page.locator('#task-history').selectOption(cleanContainerTask);await panel.waitFor({state:'hidden'});
        await page.waitForFunction(()=>document.querySelector('#task-state').textContent.includes('abgeschlossen'));
        assert.equal(await panel.textContent(),'','Selecting a successful task clears the old diagnosis completely');
        await page.locator('#task-history').selectOption(task);await visible(page,'#task-container-issues');assert.equal(await panel.innerText(),diagnosis);
        await page.locator('[data-close-view="task-monitor"]').click();assert.equal(await panel.isVisible(),false);assert.equal(await page.locator('#task-state').isVisible(),true);
        await page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='task-status',{timeout:15000});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await page.locator('#task-monitor-content').isVisible(),false,'Polling never reopens the closed live view because a diagnosis exists');
        await page.locator('#task-monitor-toggle').focus();await page.keyboard.press('Enter');assert.equal(await panel.innerText(),diagnosis);assert.equal(await panel.isVisible(),true);
        assert.equal(postCount,postsBefore,'Reading, reloading and closing error details never changes settings or starts/stops a container or backup');
        assert.equal(await page.evaluate(()=>window.unsafeContainer),undefined);
        receipts.push(view+': persisted container diagnoses show names, full IDs, distinct restart/missing/unavailable causes and self-help above a long log; unsafe fields cannot inject HTML, reload preserves evidence, clean-task selection removes stale issues, and both diagnosis/live views remain keyboard-closable without writes');
      } finally {await page.close();}
    }
  } finally {containerIssueFixture=false;}
}
async function checkFailureAcknowledgement(browser,base) {
  const previousFinished=taskFinished;taskFinished=true;overviewIssues=true;
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      failureNoticeVersion=1;acknowledgedFailureToken=null;failFailureAck=false;
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));
      try {
        await page.goto(base+'?fixture=failure-acknowledgement');
        await visible(page,'#overview-last-failure');await visible(page,'#recover-services-form');
        const form=page.locator('#acknowledge-failure-form'),button=form.locator('button[type="submit"]');
        const oldToken=String(1).padStart(64,'0');
        assert.equal(await form.locator('[name="failure_token"]').inputValue(),oldToken);
        assert.equal(await page.locator('#overview-details').evaluate(node=>node.open),false);
        await page.locator('[name="backup_root"]').fill('/fixture/unsaved-notice-draft');
        await visible(page,'#settings-change-popup');
        assert.match(await form.innerText(),/Fehlerursache wird dadurch nicht behoben.*Protokolle.*Prüfergebnisse.*Neustarts/s);
        const bounds=await form.evaluate(node=>({right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth}));
        assert.ok(bounds.right<=width+1&&bounds.overflow<=1,view+' notice controls remain within viewport '+JSON.stringify(bounds));
        await form.screenshot({path:path.join(temp,'failure-acknowledgement-'+view+'.png')});

        // A failed write must retain the visible notice and every unsaved setting.
        failFailureAck=true;
        await button.focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Bestätigung konnte nicht gespeichert'));
        assert.equal(await form.isVisible(),true);assert.equal(acknowledgedFailureToken,null);
        assert.equal(await page.locator('[name="backup_root"]').inputValue(),'/fixture/unsaved-notice-draft');
        failFailureAck=false;

        // Hold an already captured pre-ack overview response until after POST.
        let releaseOldPoll,readyOldPoll;
        const oldPollReady=new Promise(resolve=>{readyOldPoll=resolve;});
        let interceptNext=true;
        await page.route('**/*',async route=>{
          if(interceptNext&&new URL(route.request().url()).searchParams.get('action')==='task-overview') {
            interceptNext=false;const response=await route.fetch();
            await new Promise(resolve=>{releaseOldPoll=resolve;readyOldPoll();});
            await route.fulfill({response});
          } else await route.continue();
        });
        await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await oldPollReady;
        await button.click();await form.waitFor({state:'hidden'});
        assert.equal(acknowledgedFailureToken,oldToken);
        await page.evaluate(()=>{
          window.failureNoticeReopened=false;
          window.failureObserver=new MutationObserver(()=>{if(!document.querySelector('#acknowledge-failure-form').hidden)window.failureNoticeReopened=true;});
          window.failureObserver.observe(document.querySelector('#acknowledge-failure-form'),{attributes:true,attributeFilter:['hidden']});
        });
        const freshPoll=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='task-overview');
        releaseOldPoll();await freshPoll;
        await page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='task-overview');
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await page.evaluate(()=>window.failureNoticeReopened),false,'Late pre-ack response must not resurrect the notice');
        await page.evaluate(()=>window.failureObserver.disconnect());await page.unroute('**/*');
        assert.equal(await form.isVisible(),false);assert.equal(await page.locator('#recover-services-form').isVisible(),true);
        assert.equal(await page.locator('[name="backup_root"]').inputValue(),'/fixture/unsaved-notice-draft');
        assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
        await page.locator('#overview-details > summary').click();
        assert.match(await page.locator('#overview-detail-values').innerText(),/backup-old-failure.log/,'Historical failure remains inspectable after notice acknowledgement');
        assert.equal(await page.locator('#task-history option').count()>1,true,'Task history is retained');

        // A new browser/page gets the persisted server state, not localStorage.
        const second=await browser.newPage();
        await second.goto(base+'?fixture=failure-acknowledgement-reload');
        await visible(second,'#recover-services-form');
        assert.equal(await second.locator('#acknowledge-failure-form').isVisible(),false);await second.close();

        failureNoticeVersion=2;
        await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await form.waitFor({state:'visible'});
        assert.match(await page.locator('#overview-last-failure').innerText(),/backup-new-failure-2.log/);

        // Freeze the clicked token before async CSRF refresh; do not confirm a
        // newer failure that polling inserts into this same form meanwhile.
        tokenDelay=1200;
        const tokenStarted=page.waitForRequest(request=>new URL(request.url()).searchParams.get('action')==='csrf-token');
        await button.click();await tokenStarted;failureNoticeVersion=3;
        await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(()=>document.querySelector('#overview-last-failure').textContent.includes('backup-new-failure-3.log'));
        await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Fehlerhinweis hat sich geändert'));
        assert.equal(failurePosts.at(-1),String(2).padStart(64,'0'),'POST must retain exactly the notice clicked before token refresh');
        assert.equal(acknowledgedFailureToken,oldToken,'A stale click cannot acknowledge the new error');
        assert.equal(await form.isVisible(),true);tokenDelay=0;
        await button.click();await form.waitFor({state:'hidden'});
        assert.equal(acknowledgedFailureToken,String(3).padStart(64,'0'));
        assert.equal(await page.locator('#recover-services-form').isVisible(),true);
        assert.equal(await page.locator('[name="backup_root"]').inputValue(),'/fixture/unsaved-notice-draft');
        receipts.push(view+': explicit CSRF-protected failure acknowledgement survives polling and another page; delayed polls and stale clicks cannot hide new failures; history, recovery and unsaved settings remain intact');
      } finally {tokenDelay=0;overviewDelay=0;await page.close();}
    }
  } finally {taskFinished=previousFinished;overviewIssues=false;failureNoticeVersion=1;acknowledgedFailureToken=null;failFailureAck=false;}
}
async function checkResultPanels(browser,base) {
  const previousTaskFinished=taskFinished,previousPhase=taskPhase;
  panelFlowFixture=true;taskPhase='copying';
  try {
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      taskFinished=false;
      const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
      // Observe real scroll behaviour without replacing timers, network or UI code.
      await page.addInitScript(()=>{window.panelScrollCalls=[];const original=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(...args){window.panelScrollCalls.push(this.id);return original.apply(this,args);};});
      await page.goto(base);await page.locator('#stop-targets-list [name="stop_targets_loaded"]').waitFor({state:'attached'});await visible(page,'#download-task-log');
      const initial=await configurationControls(page),postsBefore=postCount;
      const result=page.locator('#operation-result'),overview=page.locator('#overview-details');
      assert.equal(await page.locator('#operation-result-toggle').isVisible(),false,'No reopen button is offered before any report exists');
      await overview.locator(':scope > summary').click();
      for(const fail of [false,true]) {
        failPanelReport=fail;reportDelay=500;
        const late=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='storage-info');
        await page.locator('[data-load-action="storage-info"]').click();await page.locator('[data-close-view="action-feedback"]').click();
        await (await late).finished();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await result.isVisible(),false,'Closing pending feedback suppresses its late '+(fail?'failure':'result'));
        assert.equal(await page.locator('#action-feedback').isVisible(),false);assert.equal(await page.locator('#operation-result-toggle').isVisible(),false);
      }
      failPanelReport='busy';reportDelay=0;await page.locator('[data-load-action="storage-info"]').click();
      await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Während einer laufenden Sicherung ist diese Prüfung gesperrt.'));
      assert.doesNotMatch(await page.locator('#action-feedback').textContent(),/Unerwartete Serverantwort/,'Read-only request asks for JSON and shows the real 409 busy explanation');
      await page.locator('[data-close-view="action-feedback"]').click();failPanelReport=false;await overview.locator(':scope > summary').click();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await page.locator('#operation-result-toggle').isVisible(),false,'Closing an empty overview must not create an empty result opener');
      const navigationFields=()=>page.locator('#backup-list-body form:has([name="browse_id"]),#backup-list-body form:has([name="restore_id"])').evaluateAll(forms=>forms.map(form=>Array.from(form.querySelectorAll('[name="active_task"]')).map(input=>input.value)));
      assert.deepEqual(await navigationFields(),[[task],[task],[task],[task]],'Task discovered without an URL is carried in every file/restore navigation form');
      await page.locator('#task-history').selectOption('export-panel-fixture.log');assert.deepEqual(await navigationFields(),Array.from({length:4},()=>['export-panel-fixture.log']),'Explicit task selection updates all navigation fields without duplicates');
      await page.locator('#task-history').selectOption(task);
      const warning=page.locator('#backup-list-body tr:has([name="backup_id"][value="fixture-second"]) .backup-validation-details');
      await warning.waitFor({state:'attached'});
      assert.equal(await warning.evaluate(node=>node.open),false,'Original completion warnings start collapsed');
      assert.match(await warning.locator(':scope > summary').textContent(),/Hinweise ansehen/);
      const reportsBefore=reportRequests;await warning.locator(':scope > summary').focus();await page.keyboard.press('Enter');
      assert.ok((await warning.innerText()).includes(validationWarningName));assert.ok((await warning.innerText()).includes(validationWarningValue),JSON.stringify(await warning.innerText()));
      assert.equal(await warning.locator('img,script').count(),0);assert.equal(await page.evaluate(()=>window.unsafeValidation),undefined,'Backend warning fields must be escaped, not inserted as HTML');
      const warningBounds=await warning.evaluate(node=>({right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth}));assert.ok(warningBounds.right<=width+1&&warningBounds.overflow<=1,view+' original warning details stay within the viewport '+JSON.stringify(warningBounds));
      await warning.screenshot({path:path.join(temp,'completion-warning-'+view+'.png')});
      assert.equal(reportRequests,reportsBefore,'Opening original warnings does not request the unrelated verification report');assert.equal(postCount,postsBefore);
      const fragmentRefresh=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='backup-list');taskFinished=true;await fragmentRefresh;
      await page.waitForFunction(()=>document.querySelector('#task-state').textContent.includes('abgeschlossen'));
      assert.equal(await warning.evaluate(node=>node.open),true,'Refreshing the same backup preserves its expanded completion warnings');
      await warning.locator(':scope > summary').focus();await page.keyboard.press('Space');assert.equal(await warning.evaluate(node=>node.open),false);
      receipts.push(view+': original completion warnings are directly readable, keyboard-collapsible and safely escaped; fragment refresh preserves the open state without fetching an integrity report');

      await overview.locator(':scope > summary').click();await page.locator('[data-load-action="backup-preview"]').click();
      await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('/fixture/long-source-89'));
      assert.equal(await result.locator('[data-close-view="operation-result"]').count(),1,'Every rendered report has its own close control');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'operation-result','Explicit report moves keyboard focus to the result');
      const longBounds=await result.boundingBox();assert.ok(longBounds.height>height,'Fixture reproduces a report taller than the viewport');assert.ok(longBounds.y>=-1&&longBounds.y<height-20,'New long report starts in the viewport');
      const previewHtml=await result.innerHTML();
      await result.locator('[data-close-view="operation-result"]').click();assert.equal(await result.isVisible(),false);await visible(page,'#operation-result-toggle');
      await page.locator('#operation-result-toggle').focus();await page.keyboard.press('Enter');assert.equal(await result.isVisible(),true);assert.equal(await result.innerHTML(),previewHtml,'Reopening does not discard or rerun the original report');
      assert.equal(await overview.evaluate(node=>node.open),true);await overview.locator(':scope > summary').click();await result.waitFor({state:'hidden'});assert.equal(await result.isVisible(),false,'Closing overview hides the complete report rather than leaving an orphan result');
      await page.locator('#operation-result-toggle').click();assert.equal(await result.innerHTML(),previewHtml);
      assert.deepEqual(await configurationControls(page),initial);assert.equal(postCount,postsBefore,'Reading and toggling preview must not change settings or start a job');
      receipts.push(view+': long backup preview closes completely through its own button or overview disclosure, reopens unchanged and preserves every form control');

      await page.locator('#backup-root-input').fill('/fixture/unsaved-panel-test');
      const draft=await configurationControls(page);
      for(const action of ['storage-info','runtime-cleanup-preview','inspect-backup','verification-report']) {
        if(['storage-info','runtime-cleanup-preview'].includes(action)) {await overview.evaluate(node=>node.open=true);await page.locator('[data-load-action="'+action+'"]').click();}
        else {await page.locator(backupRow+' .backup-extra-actions').evaluate(node=>node.open=true);await page.locator(backupRow+' form:has([name="action"][value="'+action+'"]) button[type="submit"]').click();}
        try {await visible(page,'#operation-result');} catch(error) {throw new Error(view+' '+action+': '+error.message+'; state='+JSON.stringify(await page.evaluate(()=>({feedback:document.querySelector('#action-feedback').textContent,result:document.querySelector('#operation-result').textContent,overview:document.querySelector('#overview-details').open}))));}
        await page.waitForFunction(()=>document.activeElement.id==='operation-result');
        const contents=await result.innerHTML();await result.locator('[data-close-view="operation-result"]').click();assert.equal(await result.isVisible(),false,action+' is fully closable');
        await page.locator('#operation-result-toggle').click();assert.equal(await result.innerHTML(),contents,action+' reopens exactly the existing result');
        assert.deepEqual(await configurationControls(page),draft,action+' close/reopen preserves all unsaved settings');
      }
      const recoveryDownload=page.waitForEvent('download');await page.locator(backupRow+' form:has([name="action"][value="recovery-sheet"]) button[type="submit"]').click();
      assert.equal((await recoveryDownload).suggestedFilename(),'fixture-ok-recovery.txt');assert.deepEqual(await configurationControls(page),draft,'Downloading the recovery sheet does not discard the open report or draft');
      assert.equal(postCount,postsBefore,'All report views use read-only requests');
      await page.locator('.topbar-actions button[type="submit"]').click();await visible(page,'#action-feedback');
      assert.match(await page.locator('#action-feedback').textContent(),/Zuerst Änderungen speichern/);assert.equal(postCount,postsBefore,'Draft must still block backup after any panel interaction');
      const feedbackHtml=await page.locator('#action-feedback').innerHTML();await page.locator('[data-close-view="action-feedback"]').click();assert.equal(await page.locator('#action-feedback').isVisible(),false);
      await page.locator('#action-feedback-toggle').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#action-feedback').innerHTML(),feedbackHtml);assert.deepEqual(await configurationControls(page),draft);
      await page.locator('#backup-root-input').fill('/fixture/backup');assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
      receipts.push(view+': storage, cleanup, structure and integrity results plus action messages close/reopen without losing drafts, performing writes or bypassing the save guard; recovery-sheet download stays separate');

      await overview.evaluate(node=>node.open=true);await page.locator('[data-load-action="backup-preview"]').click();
      await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('/fixture/long-source-89'));
      reportDelay=1000;
      const closedLateReport=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='storage-info');
      await page.locator('[data-load-action="storage-info"]').click();await result.locator('[data-close-view="operation-result"]').click();
      await (await closedLateReport).finished();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await result.isVisible(),false,'A report response arriving after explicit close must not reopen its view');
      await page.locator('#operation-result-toggle').click();
      const startedLateReport=page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='storage-info');
      await page.locator('[data-load-action="storage-info"]').click();
      taskFinished=false;
      const monitorScrollBefore=await page.evaluate(()=>window.panelScrollCalls.filter(id=>id==='task-monitor').length);
      const started=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).searchParams.get('action')==='backup');
      await page.locator('.topbar-actions button[type="submit"]').click();await started;await visible(page,'#task-monitor-content');
      await page.waitForFunction(()=>document.activeElement.id==='task-monitor');
      await (await startedLateReport).finished();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));reportDelay=0;
      assert.equal(await result.isVisible(),false);assert.equal(await overview.evaluate(node=>node.open),false,'Successful explicit start closes the old check');
      const monitorBounds=await page.locator('#task-monitor').boundingBox();assert.ok(monitorBounds.y>=-1&&monitorBounds.y<height-20,'Live status is immediately visible after start, without manual scrolling');
      assert.equal(await page.evaluate(()=>window.panelScrollCalls.filter(id=>id==='task-monitor').length),monitorScrollBefore+1,'Explicit start scrolls to live status exactly once');
      assert.equal(postCount,postsBefore+1,'One deliberate backup start is the only POST');
      await page.locator('#task-monitor').screenshot({path:path.join(temp,'live-start-'+view+'.png')});
      await page.locator('[data-close-view="task-monitor"]').click();assert.equal(await page.locator('#task-monitor-content').isVisible(),false);assert.equal(await page.locator('#task-state').isVisible(),true,'Compact current state remains visible while live details are closed');
      if(await page.locator('#action-feedback').isVisible())await page.locator('[data-close-view="action-feedback"]').click();
      await page.evaluate(()=>window.scrollTo(0,0));
      const scrollSnapshot=await page.evaluate(()=>({count:window.panelScrollCalls.length,y:window.scrollY}));
      for(let i=0;i<2;i++)await page.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='task-status',{timeout:15000});
      assert.equal(await page.locator('#task-monitor-content').isVisible(),false);assert.equal(await result.isVisible(),false);assert.equal(await page.locator('#action-feedback').isVisible(),false);
      assert.deepEqual(await page.evaluate(()=>({count:window.panelScrollCalls.length,y:window.scrollY})),scrollSnapshot,'Automatic polling neither reopens closed views nor steals page scroll');
      await page.locator('#task-monitor-toggle').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#task-monitor-content').isVisible(),true);
      await page.locator('#task-monitor-toggle').click();assert.equal(await page.locator('#task-monitor-content').isVisible(),false);
      assert.equal(postCount,postsBefore+1,'Closing or reopening live details must never stop or start a job');assert.deepEqual(await configurationControls(page),initial);
      receipts.push(view+': successful backup start collapses the old preview and focuses live status once; late reports cannot reopen closed results or steal live focus, real polling preserves visibility/scroll, and closing is not cancellation');
      await page.close();

      const selected=await browser.newPage({viewport:{width,height}});selected.on('pageerror',error=>errors.push(error.message));selected.on('dialog',dialog=>dialog.accept());
      await selected.goto(base+'?fixture=selection');await selected.locator('#stop-targets-list [name="stop_targets_loaded"]').waitFor({state:'attached'});
      const emptyStart=selected.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).searchParams.get('action')==='backup');
      await selected.locator('.topbar-actions button[type="submit"]').click();await emptyStart;await selected.waitForFunction(()=>document.activeElement.id==='task-monitor');
      assert.equal(await selected.locator('#operation-result-toggle').isVisible(),false,'Starting without a prior result must not reveal an empty report opener');
      const selectedPosts=postCount,selectedHtml=htmlCount;
      await selected.locator('#backup-root-input').fill('/fixture/unsaved-while-restoring');
      await selected.locator('#restore-panel [name="restore_destination"]').fill('/fixture/rescue-root');
      await selected.locator('#restore-panel [name="restore_challenge"]').fill('fixture-ok');
      await selected.locator('#backup-browser details').evaluate(node=>node.open=true);
      await selected.locator('#backup-browser [name="path"]').fill('etc/hostname');await selected.locator('#backup-browser [name="destination"]').fill('/fixture/restored-files');
      const selectionInputs=()=>selected.locator('#restore-panel input,#restore-panel textarea,#backup-browser input').evaluateAll(nodes=>nodes.filter(node=>!['csrf_token','preview_binding'].includes(node.name)).map(node=>[node.name,node.value,node.checked]));
      const selectionDraft=await selectionInputs(),settingsDraft=await configurationControls(selected);
      await selected.locator('[data-restore-preview]').click();await visible(selected,'#restore-plan-details');
      await selected.waitForFunction(()=>document.querySelector('#restore-plan-output').textContent.includes('Datei 79'));
      assert.equal(await selected.locator('#restore-plan-details').evaluate(node=>node.open),true);assert.equal(await selected.locator('#restore-plan-output img').count(),0);assert.equal(await selected.evaluate(()=>window.unsafeRestorePlan),undefined);
      const plan=await selected.locator('#restore-plan-output').textContent();await selected.locator('#restore-plan-details > summary').focus();await selected.keyboard.press('Enter');assert.equal(await selected.locator('#restore-plan-output').isVisible(),false);
      await selected.keyboard.press('Enter');assert.equal(await selected.locator('#restore-plan-output').textContent(),plan);
      for(const id of ['backup-browser','restore-panel']) {
        await selected.locator('[data-close-view="'+id+'"]').click();assert.equal(await selected.locator('#'+id).isVisible(),false);
        await selected.locator('[data-show-view="'+id+'"]').focus();await selected.keyboard.press('Enter');assert.equal(await selected.locator('#'+id).isVisible(),true);
        assert.deepEqual(await selectionInputs(),selectionDraft);assert.deepEqual(await configurationControls(selected),settingsDraft);
      }
      assert.equal(htmlCount,selectedHtml,'Closing and reopening file/restore views must not navigate');assert.equal(postCount,selectedPosts,'Restore preview and visibility controls never execute a restore');
      const destination=selected.locator('#restore-panel [name="restore_destination"]'),binding=selected.locator('#restore-panel [name="preview_binding"]');
      const volumeMap=selected.locator('#restore-panel [name="restore_volume_map"]');
      await volumeMap.evaluate(node=>node.closest('details').open=true);await volumeMap.fill('[ ]');
      assert.equal(await binding.inputValue(),'');assert.equal(await selected.locator('#restore-plan-details').isVisible(),false);
      let releaseOldPlan,oldPlanStarted;const delayedRestore=new Promise(resolve=>releaseOldPlan=resolve),pendingRestore=new Promise(resolve=>oldPlanStarted=resolve);
      await selected.route(/action=restore-plan/,async route=>{oldPlanStarted();await delayedRestore;await route.fulfill({json:{text:'Old target A',preview_binding:'b'.repeat(64)}});});
      await selected.locator('[data-restore-preview]').click();await pendingRestore;
      await destination.fill('/fixture/target-B');await destination.fill('/fixture/rescue-root');
      const late=selected.waitForResponse(response=>new URL(response.url()).searchParams.get('action')==='restore-plan');
      releaseOldPlan();await late;await selected.waitForLoadState('networkidle');
      assert.equal(await binding.inputValue(),'');assert.equal(await selected.locator('#restore-plan-output').textContent(),'');
      assert.equal(await selected.locator('#restore-plan-details').isVisible(),false);assert.equal(postCount,selectedPosts);
      receipts.push(view+': actual CGI file-browser and restore panels close/reopen in place with all drafts intact; restore preview is keyboard-collapsible, escaped and read-only');
      await selected.close();
    }
  } finally {panelFlowFixture=false;reportDelay=0;failPanelReport=false;taskFinished=previousTaskFinished;taskPhase=previousPhase;}
}
async function checkActionWiring(browser,base) {
  const page=await browser.newPage({viewport:{width:1440,height:1100}});page.on('pageerror',error=>errors.push(error.message));
  let acceptDialog=true,dialogs=0;page.on('dialog',async dialog=>{dialogs++;if(acceptDialog)await dialog.accept();else await dialog.dismiss();});
  const previousFinished=taskFinished;taskFinished=false;actionWiring=true;overviewIssues=true;stopTargetsRich=true;
  const formFor=(action,id)=>page.locator((id?'#backup-list-body tr:has([name="backup_id"][value="'+id+'"]) ':'')+'form:has([name="action"][value="'+action+'"])').first();
  async function openForm(action,id){const form=formFor(action,id);await form.evaluate(node=>{for(let parent=node.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;});return form;}
  async function submit(action,id,cancel=false){
    const form=await openForm(action,id),before=wiredRequests.length,beforeDialogs=dialogs;acceptDialog=!cancel;
    const internal=form.locator('button[type="submit"]'),button=await internal.count()?internal.first():page.locator('button[form="'+await form.getAttribute('id')+'"]');
    await button.evaluate(node=>{for(let parent=node.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;});
    if(cancel){await button.click();assert.equal(dialogs,beforeDialogs+1,action+' requests a real confirmation');assert.equal(wiredRequests.length,before,action+' cancellation sends no POST');acceptDialog=true;return;}
    const response=page.waitForResponse(reply=>reply.request().method()==='POST'&&new URL(reply.url()).searchParams.get('action')===action);
    await Promise.all([response,button.click()]);await page.waitForFunction(()=>!Array.from(document.querySelectorAll('form')).some(node=>node.getAttribute('aria-busy')==='true'));
    // A rendered but off-screen result is not enough. Check the visible heading
    // for each family of actions, without scrolling to it from the test.
    if(action!=='import-config'||!configImportSuccess){
      const destination=Object.hasOwn(startedTasks,action)?'task-monitor':/^(maintenance-preview|maintenance-run|runtime-cleanup-run)$/.test(action)?'operation-result':'action-feedback';
      await page.waitForFunction(id=>{
        const n=document.getElementById(id),b=n.getBoundingClientRect();
        return !n.hidden&&b.top>=-4&&b.top<innerHeight-24&&(document.activeElement===n||n.contains(document.activeElement));
      },destination,{timeout:6000});
    }
    assert.equal(wiredRequests.length,before+1);assert.equal(wiredRequests.at(-1).action,action);return wiredRequests.at(-1).params;
  }
  try {
    await page.goto(base+'?fixture=selection');await page.locator('#stop-targets-list [name="stop_targets_loaded"]').waitFor({state:'attached'});await visible(page,'#download-task-log');
    const settingsBefore=await configurationControls(page),initialPosts=postCount;
    for(const mode of ['missing','invalid','unreadable','stale','available','repository']){
      verificationMode=mode;const form=await openForm('verification-report','fixture-ok'),response=page.waitForResponse(reply=>new URL(reply.url()).searchParams.get('action')==='verification-report');
      await form.locator('button[type="submit"]').click();await response;await page.waitForFunction(()=>document.activeElement.id==='operation-result');
      const text=await page.locator('#operation-result').innerText();
      if(mode==='missing'){assert.match(text,/Noch keine Dateiinhaltsprüfung vorhanden/);assert.equal(await page.locator('#verification-download').count(),0);assert.doesNotMatch(text,/Geprüft am:/);}
      if(['invalid','unreadable'].includes(mode)){assert.match(text,/Prüfbericht kann nicht gelesen werden/);assert.equal(await page.locator('#verification-download').count(),0);assert.doesNotMatch(text,/Dateien stimmen mit/);}
      if(mode==='stale'){assert.match(text,/nicht nachweislich dem aktuellen Manifeststand zugeordnet/);assert.doesNotMatch(text,/Dateien stimmen mit/);}
      if(mode==='available'){assert.match(text,/Dateien stimmen mit/);assert.equal(await page.locator('#verification-download').count(),1);}
      if(mode==='repository'){assert.match(text,/Datenintegrität des gemeinsamen Repositorys/);assert.doesNotMatch(text,/Dateien stimmen mit der gespeicherten Prüfsummen/);assert.equal(await page.locator('#verification-download').count(),1);}
      await page.locator('[data-close-view="operation-result"]').click();
    }
    assert.equal(postCount,initialPosts);assert.deepEqual(await configurationControls(page),settingsBefore);
    receipts.push('Actual report button renders missing, invalid, unreadable, stale and present report contracts distinctly; unavailable reports have no invented date/download, stale results claim no successful verification');

    for(const key of ['Enter','Space']){
      await page.locator('#backup-root-input').fill('/fixture/keyboard-draft');
      const picker=page.locator('[data-backup-root="/fixture/backup"]');await picker.evaluate(node=>{for(let parent=node.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;});
      assert.equal(await picker.evaluate(node=>node.tagName),'BUTTON');await picker.focus();await page.keyboard.press(key);assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/backup');
    }
    await page.locator('#backup-root-input').fill('/fixture/click-draft');await page.locator('[data-backup-root="/fixture/backup"]').click();assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/backup');
    assert.equal(await page.locator('[data-backup-root="/fixture/backup"]').evaluate(node=>{const transfer=new DataTransfer();node.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));return transfer.getData('text/plain');}),'/fixture/backup');
    await page.locator('#backup-root-input').evaluate(node=>{const transfer=new DataTransfer();transfer.setData('text/plain','/fixture/drag-target');node.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}));});
    assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/drag-target');assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');assert.equal(postCount,initialPosts);
    await page.locator('#backup-root-input').fill('/fixture/backup');
    await page.locator('.stop-target-panel').evaluate(node=>{node.open=true;node.querySelectorAll('details').forEach(item=>item.open=true);});
    await page.locator('[data-stop-target-preset="clear"]').click();assert.equal(await page.locator('#stop-targets-list [name="stop_targets"]:checked').count(),0);
    await page.locator('[data-stop-target-preset="recommended"]').click();assert.equal(await page.locator('#stop-targets-list [name="stop_targets"]:checked').count(),2);
    await page.locator('#stop-targets-list [name="stop_targets"][value="docker:fixture-container"]').uncheck();assert.deepEqual(await configurationControls(page),settingsBefore);assert.equal(postCount,initialPosts);
    receipts.push('Real target-picker buttons support Enter, Space and click; drop fills only the draft and marks it unsaved, without saving or starting a backup');
    receipts.push('Service clear/recommended presets operate on actual CGI checkboxes, keep changes unsaved and can return exactly to the saved baseline without a POST');

    await page.locator('#restore-panel [name="restore_destination"]').fill('/fixture/rescue-root');await page.locator('#restore-panel [name="restore_challenge"]').fill('fixture-ok');await page.locator('#restore-panel [name="confirm_restore"]').check();
    await page.locator('[data-restore-preview]').click();await page.waitForFunction(()=>document.querySelector('[name="preview_binding"]').value.length===64);
    await page.locator('#backup-browser details').evaluate(node=>node.open=true);await page.locator('#backup-browser [name="path"]').fill('etc/hostname');await page.locator('#backup-browser [name="destination"]').fill('/fixture/restored-files');
    await page.locator('[name="backup_archive"]').setInputFiles({name:'fixture-backup.tar.gz',mimeType:'application/gzip',buffer:Buffer.from('Isolated upload fixture, never sent to a real backend')});
    await submit('restore-backup',null,true);
    for(const action of ['backup','start-export','import','restore-backup','restore-files','verify-backup']){
      await page.locator('#overview-details').evaluate(node=>node.open=true);await page.locator('[data-load-action="storage-info"]').click();await page.waitForFunction(()=>document.activeElement.id==='operation-result');
      const params=await submit(action,['start-export','verify-backup'].includes(action)?'fixture-ok':null);await page.waitForFunction(()=>document.activeElement.id==='task-monitor');
      assert.equal(await page.locator('#operation-result').isVisible(),false,action+' hides old results');assert.equal(await page.locator('#task-monitor-content').isVisible(),true,action+' shows live status');
      await page.waitForFunction(expected=>document.querySelector('#task-history').value===expected,startedTasks[action]);
      assert.ok((await page.locator('#backup-list-body [name="active_task"]').evaluateAll(nodes=>nodes.map(node=>node.value))).every(value=>value===startedTasks[action]),action+' navigation carries its actual task prefix');
      if(['start-export','verify-backup','restore-backup','restore-files'].includes(action))assert.equal(params.backup_id,'fixture-ok');
      if(action==='restore-backup'){assert.equal(params.restore_destination,'/fixture/rescue-root');assert.equal(params.restore_challenge,'fixture-ok');assert.equal(params.confirm_restore,'1');}
      if(action==='restore-files'){assert.equal(params.path,'etc/hostname');assert.equal(params.destination,'/fixture/restored-files');}
      if(action==='import')assert.match(params.backup_archive,/Isolated upload fixture/);
    }
    await page.goto(base+'?fixture=verify&active_task=verify-fixture.log');await page.waitForFunction(()=>document.querySelector('#task-history').value==='verify-fixture.log');
    assert.match(await page.locator('#task-state').textContent(),/Integritätsprüfung/,'Verification log remains selected after rendering/navigating the actual CGI');
    await page.locator('#task-history').selectOption(task);await visible(page,'#stop-task-form');
    receipts.push('Backup, export, multipart archive import, system restore, file restore and content verification submit the correct action/parameters with fresh CSRF and switch old results to live status; cancelled restore sends nothing');
    for(const [action,id] of [['stop-backup',null],['recover-services',null],['delete-backup','fixture-ok'],['delete-export','fixture-second']]){
      await submit(action,id,true);const params=await submit(action,id);if(id)assert.equal(params.backup_id,id);if(action==='stop-backup')assert.equal(params.task,task);
    }
    assert.equal((await submit('protect-backup','fixture-ok')).protected,'1');assert.equal((await submit('protect-backup','fixture-second')).protected,'','CGI uses an empty protected field to explicitly remove protection');
    receipts.push('Stop, service recovery, backup/export deletion require confirmation and send no request when cancelled; protection and unprotection submit the correct backup ID and flag (isolated fixture only)');
    await submit('maintenance-preview');await submit('maintenance-run',null,true);assert.equal((await submit('maintenance-run')).preview_digest,'fixture-saved-digest');
    await page.locator('#overview-details').evaluate(node=>node.open=true);await page.locator('[data-load-action="runtime-cleanup-preview"]').click();await page.waitForFunction(()=>document.querySelector('#operation-result [name="action"][value="runtime-cleanup-run"]'));
    await submit('runtime-cleanup-run',null,true);assert.equal((await submit('runtime-cleanup-run')).preview_digest,'fixture-runtime-digest');
    receipts.push('Both maintenance execution buttons require confirmation and submit precisely the displayed preview digest; cancellation cannot execute cleanup');
    for(const action of ['download-config','download-export','download-log','diagnostics']){
      const download=page.waitForEvent('download');
      if(['download-log','diagnostics'].includes(action))await page.locator(action==='download-log'?'#download-task-log':'a[href*="action=diagnostics"]').click();
      else {const form=await openForm(action,action==='download-export'?'fixture-second':null);await form.locator('button[type="submit"]').click();}
      assert.equal((await download).suggestedFilename(),'fixture-'+action+'.txt');
    }
    await page.locator('#task-log').evaluate(node=>{node.scrollTop=0;node.dispatchEvent(new Event('scroll'));});await page.locator('#log-follow').click();assert.equal(await page.locator('#task-log').evaluate(node=>node.scrollHeight-node.clientHeight-node.scrollTop<2),true);
    receipts.push('Config/export/log/diagnostics download controls produce actual attachments without navigation; log-follow returns the log viewport to its end');
    await page.locator('[name="settings_file"]').setInputFiles({name:'fixture-settings.json',mimeType:'application/json',buffer:Buffer.from('{}')});await page.locator('#backup-root-input').fill('/fixture/import-draft');
    await submit('import-config',null,true);await submit('import-config');assert.match(await page.locator('#action-feedback').textContent(),/Absichtlicher Import-Testfehler/);assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/import-draft');
    await page.locator('#backup-root-input').fill('/fixture/backup');configImportSuccess=true;const navigated=page.waitForURL(base+'#backup-settings');await submit('import-config');await navigated;
    await page.waitForLoadState('domcontentloaded');await page.locator('#stop-targets-list [name="stop_targets_loaded"]').waitFor({state:'attached'});
    receipts.push('Configuration import respects cancellation with unsaved edits, preserves draft after failure and navigates only after explicit successful replacement');
  } finally {actionWiring=false;verificationMode='available';configImportSuccess=false;overviewIssues=false;stopTargetsRich=false;taskFinished=previousFinished;await page.close();}
}
async function checkStopTargets(browser,base) {
  const page=await browser.newPage({viewport:{width:1440,height:1100}});page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  // Abort one browser request deterministically; closing a TCP socket can make
  // Chromium transparently retry transport connections without another fetch.
  await page.route('**/*',async route=>{
    if(new URL(route.request().url()).searchParams.get('action')==='stop-targets'&&stopTargetsMode==='network-error') {stopTargetsRequests++;await route.abort('failed');}
    else await route.continue();
  });
  const postsBefore=postCount;
  stopTargetsRich=true;stopTargetsMode='slow';
  try {
    const started=Date.now();await page.goto(base);await visible(page,'#settings-save-form');
    const list=page.locator('#stop-targets-list'),status=page.locator('#stop-targets-status'),panel=page.locator('.stop-target-panel');
    const retry=()=>status.locator('[data-stop-target-retry]');
    const selected=()=>list.locator('[name="stop_targets"]:checked').evaluateAll(nodes=>nodes.map(node=>node.value).sort());
    const settled=()=>page.waitForFunction(()=>document.querySelector('#stop-targets-list').getAttribute('aria-busy')==='false',null,{timeout:65000});
    const openGroups=()=>list.locator('.stop-target-group').evaluateAll(nodes=>nodes.forEach(node=>node.open=true));
    const service=()=>list.locator('[name="stop_targets"][value="systemd:test.service"]');
    const container=()=>list.locator('[name="stop_targets"][value="docker:fixture-container"]');
    await panel.evaluate(node=>node.open=true);
    assert.equal(await list.getAttribute('aria-busy'),'true');assert.equal(await status.getAttribute('role'),'status');assert.equal(await status.getAttribute('aria-live'),'polite');
    await page.locator('#backup-root-input').fill('/fixture/draft-while-services-load');
    await list.locator('[name="stop_targets_loaded"]').waitFor({state:'attached',timeout:30000});await settled();
    assert.ok(Date.now()-started>=21000,'A real 22-second service response is accepted beyond the former 20-second deadline');
    assert.deepEqual(await selected(),['systemd:test.service']);assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/draft-while-services-load');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false','Initial asynchronous service loading must retain unrelated unsaved edits');
    await page.locator('#backup-root-input').fill('/fixture/backup');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Saved service selection must not create an unsaved change');
    receipts.push('Real 22-second stop-target response succeeds beyond the former timeout; saved selection and unrelated in-flight edits retain the correct dirty baseline');

    stopTargetsMode='pending';let before=stopTargetsRequests;
    await retry().focus();await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#stop-targets-list').getAttribute('aria-busy')==='true');
    assert.equal(await retry().isEnabled(),false);await openGroups();
    await service().uncheck();await container().check();
    await retry().evaluate(node=>{node.dispatchEvent(new MouseEvent('click',{bubbles:true}));node.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
    assert.equal(stopTargetsRequests,before+1,'Repeated retry clicks while loading must not start overlapping discoveries');
    const held=heldStopResponses.shift();assert.ok(held,'One response is held while the visible controls remain editable');
    held.res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});held.res.end(held.fragment);await settled();
    assert.deepEqual(await selected(),['docker:fixture-container'],'Refreshing must preserve checkbox changes made after the request began');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    await openGroups();await service().check();await container().uncheck();
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','A refresh must not promote unsaved checkbox edits to the saved baseline');
    await service().uncheck();await container().check();
    await page.locator('#backup-root-input').fill('/fixture/unsaved-after-service-refresh');
    const draftBefore=await configurationControls(page),errorTexts={};
    for(const mode of ['http-error','backend-timeout','network-error','empty','malformed','wrong-content-type','invalid-alias']) {
      stopTargetsMode=mode;before=stopTargetsRequests;await retry().click();await settled();
      assert.equal(stopTargetsRequests,before+1);assert.equal(await retry().isEnabled(),true);assert.match(await retry().textContent(),/Erneut laden/);
      errorTexts[mode]=await status.textContent();assert.match(errorTexts[mode],/Dienste|Diensteliste|Container/);
      assert.deepEqual(await configurationControls(page),draftBefore,mode+' must retain every existing settings field and checkbox');
      assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
      assert.equal(await status.locator('img,form,script').count(),0);assert.equal(await page.evaluate(()=>window.unsafeStopError),undefined,'Failure response markup must never execute');
    }
    assert.match(errorTexts['http-error'],/500/);assert.notEqual(errorTexts['network-error'],errorTexts['http-error'],'Network errors and HTTP failures must be distinguishable');
    assert.match(errorTexts['backend-timeout'],/504/);assert.match(errorTexts['backend-timeout'],/Zeitlimit/);
    assert.notEqual(errorTexts.empty,errorTexts['http-error'],'Invalid successful responses are distinct from HTTP failures');
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      await page.setViewportSize({width,height});await status.scrollIntoViewIfNeeded();
      const bounds=await status.evaluate(node=>({left:node.getBoundingClientRect().left,right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth,copy:Array.from(node.querySelectorAll('p,span,button')).map(item=>({font:parseFloat(getComputedStyle(item).fontSize),spacing:getComputedStyle(item).letterSpacing,right:item.getBoundingClientRect().right}))}));
      assert.ok(bounds.left>=0&&bounds.right<=width+1&&bounds.overflow<=1,view+' service status stays within its panel '+JSON.stringify(bounds));
      assert.ok(bounds.copy.length&&bounds.copy.every(item=>item.font<=16&&['normal','0px'].includes(item.spacing)&&item.right<=width+1),view+' service failure/retry uses normal compact typography '+JSON.stringify(bounds));
      const panelBounds=await panel.evaluate(node=>{const rect=node.getBoundingClientRect();return {left:rect.left,right:rect.right,overflow:node.scrollWidth-node.clientWidth,children:Array.from(node.querySelectorAll('.stop-targets-list,.stop-target-row,.stop-target-toolbar,.stop-target-group,.stop-target-grid,.stop-target-item,button,strong,small')).filter(item=>item.getBoundingClientRect().width>0).map(item=>({tag:item.tagName,cls:item.className,left:item.getBoundingClientRect().left,right:item.getBoundingClientRect().right,overflow:item.scrollWidth-item.clientWidth}))};});
      assert.ok(panelBounds.left>=0&&panelBounds.right<=width+1&&panelBounds.overflow<=1&&panelBounds.children.every(item=>item.left>=panelBounds.left-1&&item.right<=panelBounds.right+1&&item.overflow<=1),view+' actual service groups, toolbar and labels fit inside the entire panel '+JSON.stringify(panelBounds));
      await panel.screenshot({path:path.join(temp,'stop-targets-error-'+view+'.png')});
    }
    receipts.push('Stop-target HTTP 500, network failure and empty/malformed/wrong-type responses retain every draft; unsafe markup is not inserted; desktop/mobile retry remains compact');

    stopTargetsMode='missing-selected';await retry().click();await settled();
    const unavailable=()=>list.locator('[data-stop-target-unavailable]');
    assert.equal(await unavailable().count(),1);assert.deepEqual(await selected(),['docker:fixture-container']);
    assert.equal(await unavailable().locator('[name="stop_targets"]').inputValue(),'docker:fixture-container');
    assert.equal(await unavailable().locator('[name="stop_targets"]').isChecked(),true,'A missing selected target must remain visible and checked, not disappear');
    assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/unsaved-after-service-refresh');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    await unavailable().evaluate(node=>node.open=true);await unavailable().locator('[name="stop_targets"]').uncheck();
    assert.deepEqual(await selected(),[],'The user can explicitly deselect an unavailable target without a deadlocked list');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    await unavailable().locator('[name="stop_targets"]').check();
    stopTargetsMode='ok';await retry().click();await settled();
    assert.equal(await unavailable().count(),0);assert.deepEqual(await configurationControls(page),draftBefore,'Reappearing target recovers its unsaved selection without changing any other controls');
    receipts.push('A disappeared selected target remains checked in an editable unavailable group; explicit deselection is possible and rediscovery preserves drafts without saving');

    stopTargetsMode='pending';before=stopTargetsRequests;await retry().focus();await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#stop-targets-list').getAttribute('aria-busy')==='true');
    assert.equal(await retry().isEnabled(),false);
    const timeoutStarted=Date.now();await settled();
    assert.ok(Date.now()-timeoutStarted>=58000,'Exercise the actual production 60-second timeout, without replacing or shortening timers');
    assert.equal(stopTargetsRequests,before+1);assert.match(await status.textContent(),/60|Zeitlimit|Zeitüberschreitung|zu lange/i);
    assert.notEqual(await status.textContent(),errorTexts['http-error']);assert.notEqual(await status.textContent(),errorTexts['network-error']);
    assert.deepEqual(await configurationControls(page),draftBefore);assert.equal(await retry().isEnabled(),true);
    const timedOut=heldStopResponses.shift();assert.ok(timedOut);
    stopTargetsMode='ok';await retry().focus();await page.keyboard.press('Enter');await settled();
    timedOut.res.end(timedOut.fragment);await new Promise(resolve=>setTimeout(resolve,100));
    assert.deepEqual(await selected(),['docker:fixture-container'],'A timed-out response arriving after recovery cannot overwrite the latest selection');
    assert.deepEqual(await configurationControls(page),draftBefore);assert.equal(await list.locator('[name="stop_targets_loaded"]').count(),1);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    await openGroups();await service().check();await container().uncheck();await page.locator('#backup-root-input').fill('/fixture/backup');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Recovery preserves the original saved baseline, not a draft snapshot');
    assert.equal(postCount,postsBefore,'Discovery, errors, keyboard retries and timeout must not save settings or start a backup');
    receipts.push('Actual 60-second discovery timeout aborts safely; keyboard retry succeeds, no concurrent/stale overwrite or POST occurs, and checkbox draft plus saved baseline survive every failure');
    stopTargetsMode='no-targets';await page.goto(base+'?fixture=no-stops');
    await list.locator('[name="stop_targets_loaded"]').waitFor({state:'attached'});await settled();
    assert.equal(await list.locator('[name="stop_targets"]').count(),0);assert.match(await list.textContent(),/Keine auswählbaren Dienste/);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','A genuinely empty inventory with no saved selection is not a settings change');
    await page.goto(base);await settled();
    assert.equal(await list.locator('[name="stop_targets_loaded"]').count(),1);assert.deepEqual(await selected(),['systemd:test.service']);
    assert.equal(await unavailable().count(),1);assert.match(await retry().textContent(),/Erneut laden/);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Preserving an initial unavailable saved selection must not create a draft');
    await panel.evaluate(node=>node.open=true);await unavailable().evaluate(node=>node.open=true);await service().uncheck();
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    await retry().click();await settled();assert.equal(await unavailable().count(),0);assert.equal(await list.locator('[name="stop_targets"]').count(),0);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false','Explicit deselection remains an unsaved change after refresh');assert.equal(postCount,postsBefore);
    receipts.push('Legitimate empty discovery succeeds; initial unavailable saved targets remain checked and editable, and removing one requires explicit deselection with dirty state, never an implicit save');
    stopTargetsMode='alias-legacy';await page.goto(base+'?fixture=alias-stops');await settled();
    assert.deepEqual(await selected(),['systemd:test-old.service']);assert.equal(await unavailable().count(),0);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    await panel.evaluate(node=>node.open=true);
    stopTargetsMode='alias-canonical';await retry().click();await settled();
    assert.deepEqual(await selected(),['systemd:test.service']);assert.equal(await unavailable().count(),0);
    assert.equal(await list.locator('[name="stop_targets"][value="systemd:test-old.service"]').count(),0,'A resolvable alias must not become a false unavailable row');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Canonical display identity does not create an unsaved change');
    await panel.evaluate(node=>node.open=true);await openGroups();await service().uncheck();await container().check();
    await retry().click();await settled();assert.deepEqual(await selected(),['docker:fixture-container'],'Refresh preserves an unchecked canonical service and independent Docker selection');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    await openGroups();await service().check();await container().uncheck();
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Alias-normalised saved baseline survives an unsaved deselection and restoration');
    await page.goto(base+'?fixture=alias-stops');await settled();
    assert.deepEqual(await selected(),['systemd:test.service']);assert.equal(await unavailable().count(),0);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Initial saved alias is mapped without a false dirty state');
    await page.goto(base+'?fixture=alias-draft');await settled();
    assert.deepEqual(await selected(),['systemd:test.service']);assert.equal(await unavailable().count(),0);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false','A draft remains unsaved when multiple aliases map to one checkbox');
    stopTargetsMode='no-targets';await page.goto(base+'?fixture=protected-stops');await settled();
    assert.deepEqual(await selected(),['systemd:dbus-org.freedesktop.Avahi.service']);
    assert.match(await unavailable().textContent(),/Geschützte Systemdienste werden auch mit gespeichertem Häkchen nicht gestoppt/);
    assert.doesNotMatch(await unavailable().textContent(),/Aktuell nicht gefunden/);
    assert.equal(postCount,postsBefore,'Alias mapping and protected-selection explanations never save or execute anything');
    receipts.push('Saved and draft systemd aliases map to one canonical checkbox; old-list refresh preserves the dirty baseline and unchecked edits; Docker selection is unchanged; protected old choices are explained without claiming a live service state or posting changes');
    stopTargetsMode='literal-names';await page.goto(base+'?fixture=literal-stops');await settled();
    const literalValues=literalStopNames.map(name=>'systemd:'+name).sort();
    assert.deepEqual(await selected(),literalValues);assert.equal(await unavailable().count(),0);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    const serialized=()=>page.locator('#settings-save-form').evaluate(form=>new URLSearchParams(new FormData(form)).getAll('stop_targets').sort());
    assert.deepEqual(await serialized(),literalValues,'Browser form encoding preserves every literal backslash, leading punctuation and additional @');
    await panel.evaluate(node=>node.open=true);await openGroups();
    await list.locator('[name="stop_targets"]:checked').first().uncheck();
    const edited=await selected();assert.equal(edited.length,literalValues.length-1);await retry().click();await settled();
    assert.deepEqual(await selected(),edited);assert.deepEqual(await serialized(),edited);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    assert.equal(postCount,postsBefore);
    receipts.push('Actual CGI rendering, HTML attributes, browser alias mapping, URL-encoded form values and refresh preserve literal systemd backslashes, leading punctuation and extra @ without unescaping or implicit saving');
  } finally {
    stopTargetsMode='ok';stopTargetsRich=false;
    for(const held of heldStopResponses.splice(0))held.res.destroy();
    await page.close();
  }
}
async function checkRuntimeLogs(browser,base) {
  const oldFailSave=failSave;failSave=false;
  const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.goto(base);await configurationControls(page);
  const checkbox=page.locator('[name="include_runtime_logs"]'),label=page.locator('label:has([name="include_runtime_logs"])');
  assert.equal(await checkbox.isChecked(),false);assert.equal(await checkbox.evaluate(node=>node.form.id),'settings-save-form');
  assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
  const note=page.locator('label:has([name="include_runtime_logs"]) + p');
  assert.equal(await checkbox.getAttribute('aria-describedby'),'runtime-logs-note');
  assert.match(await note.textContent(),/Standardmässig ausgeschaltet.*Nur zur Fehlersuche.*Logdateien während des Backups.*abbrechen/);
  await page.addStyleTag({content:'p { font-size: 44px; font-weight: bold; letter-spacing: 3px; }'});
  for(const [view,width,height] of [['wide-desktop',1920,1080],['desktop',1440,1100],['mobile',390,844]]) {
    await page.setViewportSize({width,height});
    const typography=await note.evaluate(node=>{const style=getComputedStyle(node),rect=node.getBoundingClientRect();return {size:parseFloat(style.fontSize),weight:parseInt(style.fontWeight,10),spacing:style.letterSpacing,border:parseFloat(style.borderBottomWidth),left:rect.left,right:rect.right,height:rect.height,overflow:node.scrollWidth-node.clientWidth};});
    assert.equal(typography.size,13,view+' runtime note must not inherit LoxBerry wide typography: '+JSON.stringify(typography));
    assert.equal(typography.weight,400);assert.ok(['normal','0px'].includes(typography.spacing));assert.equal(typography.border,0);
    assert.ok(typography.left>=0&&typography.right<=width+1&&typography.overflow<=1,view+' runtime note stays in viewport');
    assert.ok(typography.height<=(view==='mobile'?80:40),view+' runtime note remains compact');
    const labelStyle=await label.evaluate(node=>({size:parseFloat(getComputedStyle(node).fontSize),border:parseFloat(getComputedStyle(node).borderBottomWidth)}));
    assert.equal(labelStyle.size,14);assert.equal(labelStyle.border,0,'Runtime opt-in is not a legacy wide separator');
    await label.locator('xpath=ancestor::fieldset[1]').screenshot({path:path.join(temp,'runtime-logs-'+view+'.png')});
  }
  await page.setViewportSize({width:1440,height:1100});
  assert.equal(await checkbox.isChecked(),false,'Layout checks must not enable diagnostic payload');
  const before=postCount,help=label.locator('.info-button'),bubble=label.locator('.info-bubble');
  await help.click();await bubble.waitFor({state:'visible'});
  for(const pattern of [/standardmässig/,/Verzeichnisse und Rechte/,/Installationsprotokolle/,/Logrotation/,/alle Sicherungsverfahren/])assert.match(await bubble.textContent(),pattern);
  assert.equal(await checkbox.isChecked(),false,'Opening help must not toggle the nested checkbox');
  assert.equal(postCount,before);await page.keyboard.press('Escape');
  const submit=async()=>{
    const response=page.waitForResponse(reply=>reply.request().method()==='POST'&&reply.url().includes('action=save-config'));
    await page.locator('#settings-change-popup button[type="submit"]').click();await response;
    await page.waitForFunction(()=>document.querySelector('#settings-change-popup').getAttribute('aria-hidden')==='true');
  };
  await checkbox.check();assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
  await submit();assert.deepEqual(runtimeSettingPosts.at(-1),{present:'1',included:'1'});
  await checkbox.uncheck();assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
  await submit();assert.deepEqual(runtimeSettingPosts.at(-1),{present:'1',included:null},'Unchecked checkbox still sends presence sentinel for backend false');
  await page.goto(base+'?fixture=runtime-enabled');await configurationControls(page);
  assert.equal(await checkbox.isChecked(),true);assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Saved runtime opt-in is a clean baseline');
  await page.close();
  const noScript=await browser.newPage({javaScriptEnabled:false});await noScript.goto(base);
  const serialized=()=>noScript.locator('#settings-save-form').evaluate(form=>{const data=new FormData(form);return {present:data.get('runtime_logs_present'),included:data.get('include_runtime_logs')};});
  assert.deepEqual(await serialized(),{present:'1',included:null});await noScript.locator('[name="include_runtime_logs"]').check();
  assert.deepEqual(await serialized(),{present:'1',included:'1'});await noScript.close();failSave=oldFailSave;
  receipts.push('Runtime-log policy defaults off with compact 13px desktop/mobile help unaffected by LoxBerry wide typography; opt-in and opt-out mark drafts and submit explicit presence, saved true renders cleanly, and no-JS serialization preserves both choices');
}
async function checkMaintenance(browser,base) {
  const maintenanceActionStart=postActions.length;
  const page=await browser.newPage({viewport:{width:1440,height:1100}});page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.goto(base);await visible(page,'#settings-save-form');await page.locator('#stop-targets-list [name="stop_targets_loaded"]').waitFor({state:'attached'});
  const panel=page.locator('#maintenance-settings-panel'),summary=panel.locator(':scope > summary');
  assert.equal(await summary.locator('.info-button[aria-describedby="help-maintenance-settings"]').count(),1,'Maintenance overview help is directly accessible in its summary');
  const maintenanceHelpTopics=[/Aufbewahr/,/Prüfsummen/,/Vergleichsbasis/,/zuerst|erste|angelegt/,/Restore/,/speichern/i,/Löschvorschau/];
  assert.equal(await panel.evaluate(node=>node.open),false,'Maintenance starts collapsed');
  assert.equal(await panel.evaluate(node=>node.parentElement.id),'options-permissions-settings');
  assert.equal(await panel.evaluate(node=>node.previousElementSibling.classList.contains('stop-target-panel')),true,'Maintenance is the direct next section after stopped services');
  assert.equal(await page.locator('form form').count(),0);
  const owners=await panel.locator('[name]').evaluateAll(nodes=>nodes.map(node=>({name:node.name,owner:node.form.id})));
  assert.deepEqual(owners.map(item=>item.name).sort(),maintenanceFields.slice().sort());
  assert.ok(owners.every(item=>item.owner==='maintenance-settings-form'));
  for(const id of ['maintenance-settings-form','maintenance-preview-form']) {
    assert.equal(await page.locator('#'+id).evaluate(node=>node.closest('#settings-save-form')),null,'Independent action forms are outside the main form');
    assert.equal(await panel.locator('button[form="'+id+'"]').evaluate(node=>node.form.id),id);
  }
  const mainBefore=await configurationControls(page),postsBefore=postCount;
  savedMaintenance=await page.evaluate(()=>Object.fromEntries(Array.from(document.getElementById('maintenance-settings-form').elements).filter(node=>node.name&&!['action','csrf_token'].includes(node.name)).map(node=>[node.name,node.type==='checkbox'?node.checked:node.type==='number'?Number(node.value):node.value])));
  for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
    await page.setViewportSize({width,height});await page.locator('#options-permissions-settings').screenshot({path:path.join(temp,'options-maintenance-'+view+'-closed.png')});
    await checkActionHelp(page,'maintenance-settings',view+'-closed',maintenanceHelpTopics,true);
    await summary.focus();await page.keyboard.press('Enter');assert.equal(await panel.evaluate(node=>node.open),true);
    await checkActionHelp(page,'maintenance-settings',view+'-open',maintenanceHelpTopics,true);
    const geometry=await panel.evaluate(node=>({left:node.getBoundingClientRect().left,right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth,gap:node.getBoundingClientRect().top-node.previousElementSibling.getBoundingClientRect().bottom,copy:Array.from(node.querySelectorAll(':scope > p,:scope > summary')).map(item=>({tag:item.tagName,size:parseFloat(getComputedStyle(item).fontSize),weight:parseInt(getComputedStyle(item).fontWeight,10),spacing:getComputedStyle(item).letterSpacing})),controls:Array.from(node.querySelectorAll('input,select,button')).filter(item=>item.getBoundingClientRect().width>0).map(item=>({right:item.getBoundingClientRect().right,size:parseFloat(getComputedStyle(item).fontSize)}))}));
    assert.ok(geometry.left>=0&&geometry.right<=width+1&&geometry.overflow<=1,view+' maintenance stays inside viewport '+JSON.stringify(geometry));
    assert.ok(geometry.gap>=0&&geometry.gap<=30,view+' related settings retain compact vertical spacing '+JSON.stringify(geometry));
    assert.ok(geometry.copy.every(item=>item.size===13&&item.weight===(item.tag==='SUMMARY'?700:400)&&['normal','0px'].includes(item.spacing)),view+' actual LoxBerry wide styling cannot enlarge maintenance text '+JSON.stringify(geometry));
    assert.ok(geometry.controls.every(item=>item.right<=width+1&&item.size<=16),view+' maintenance controls fit normally');
    await page.locator('#options-permissions-settings').screenshot({path:path.join(temp,'options-maintenance-'+view+'-open.png')});
    await summary.focus();await page.keyboard.press('Space');assert.equal(await panel.evaluate(node=>node.open),false);
  }
  assert.deepEqual(await configurationControls(page),mainBefore);assert.equal(postCount,postsBefore);
  assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Opening/closing maintenance never creates a draft');
  const noScript=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:844}});await noScript.goto(base);
  assert.equal(await noScript.locator('#maintenance-settings-panel').evaluate(node=>node.open),false);
  await noScript.locator('#maintenance-settings-panel > summary').focus();await noScript.keyboard.press('Enter');
  const serialized=await noScript.evaluate(()=>Object.fromEntries(['settings-save-form','maintenance-settings-form','maintenance-preview-form'].map(id=>[id,Array.from(new FormData(document.getElementById(id)).keys())])));
  for(const name of maintenanceFields)assert.equal(serialized['settings-save-form'].includes(name),false,'No-JS main FormData excludes '+name);
  assert.ok(maintenanceFields.filter(name=>name!=='integrity_enabled').every(name=>serialized['maintenance-settings-form'].includes(name)));
  assert.deepEqual(serialized['maintenance-preview-form'].sort(),['action','csrf_token']);
  for(const id of ['maintenance-settings-form','maintenance-preview-form'])assert.equal(await noScript.locator('button[form="'+id+'"]').evaluate(node=>node.form.id),id);
  await noScript.close();receipts.push('Maintenance sits directly after services within options, compact 13px desktop/mobile with keyboard disclosure; separate form owners and no-JS FormData prevent nested forms or accidental settings writes');
  receipts.push('Maintenance summary help explains retention, checksum baseline, restore limits and saved-only preview on desktop/mobile; closed/open disclosure, inputs, dirty state and requests remain unchanged');
  await page.setViewportSize({width:1440,height:1100});await summary.focus();await page.keyboard.press('Enter');
  const daily=page.locator('[name="keep_daily"]'),weekly=page.locator('[name="keep_weekly"]'),root=page.locator('#backup-root-input');
  const save=panel.locator('button[form="maintenance-settings-form"]'),preview=panel.locator('button[form="maintenance-preview-form"]'),globalSave=page.locator('#settings-change-popup button[type="submit"]');
  const clean=()=>page.waitForFunction(()=>document.querySelector('#settings-change-popup').getAttribute('aria-hidden')==='true');
  async function submitAndWait(button,action) {
    const response=page.waitForResponse(reply=>reply.request().method()==='POST'&&new URL(reply.url()).searchParams.get('action')===action);
    await button.click();await response;await page.waitForFunction(id=>document.getElementById(id).getAttribute('aria-busy')==='false',action==='maintenance-config'?'maintenance-settings-form':action==='maintenance-preview'?'maintenance-preview-form':'settings-save-form');
  }
  await daily.fill('13');await page.locator('[name="integrity_enabled"]').check();
  await preview.click();assert.equal(maintenancePreviews.length,0,'Unsaved maintenance cannot generate a misleading preview');
  await submitAndWait(save,'maintenance-config');await clean();assert.equal(savedMaintenance.keep_daily,13);assert.equal(savedMaintenance.integrity_enabled,true);
  assert.deepEqual(await configurationControls(page),mainBefore,'Direct maintenance save leaves main settings untouched');
  await root.fill('/fixture/main-draft');await weekly.fill('5');await submitAndWait(save,'maintenance-config');
  assert.equal(await root.inputValue(),'/fixture/main-draft');assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false','Direct maintenance save must not erase an independent main draft');
  await preview.click();assert.equal(maintenancePreviews.length,0,'Main drafts also block preview');await root.fill('/fixture/backup');await clean();
  failMaintenance=true;await daily.fill('14');await submitAndWait(save,'maintenance-config');assert.match(await page.locator('#action-feedback').textContent(),/Wartungsfehler.*nicht verworfen/);assert.equal(savedMaintenance.keep_daily,13);assert.equal(await daily.inputValue(),'14');
  failMaintenance=false;maintenanceDelay=350;
  const delayedRequest=page.waitForRequest(request=>request.method()==='POST'&&request.url().includes('action=maintenance-config'));
  await save.click();await delayedRequest;await daily.fill('15');await page.waitForFunction(()=>document.getElementById('maintenance-settings-form').getAttribute('aria-busy')==='false');
  assert.equal(savedMaintenance.keep_daily,14);assert.equal(await daily.inputValue(),'15');assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false','In-flight maintenance edits stay visibly unsaved');
  maintenanceDelay=0;await submitAndWait(save,'maintenance-config');await clean();
  receipts.push('Maintenance direct save serializes eight typed settings independently; failed and in-flight saves preserve drafts and never clear another form');
  await root.fill('/fixture/global');await daily.fill('16');let actionsBefore=postActions.length;
  await submitAndWait(globalSave,'maintenance-config');await clean();assert.deepEqual(postActions.slice(actionsBefore),['save-config','maintenance-config']);assert.equal(lastSavedPath,'/fixture/global');assert.equal(savedMaintenance.keep_daily,16);
  await root.fill('/fixture/global-failed');await daily.fill('17');failSave=true;actionsBefore=postActions.length;
  await submitAndWait(globalSave,'save-config');assert.deepEqual(postActions.slice(actionsBefore),['save-config'],'Main failure must not start maintenance save');assert.equal(await daily.inputValue(),'17');assert.equal(savedMaintenance.keep_daily,16);
  failSave=false;failMaintenance=true;actionsBefore=postActions.length;
  await submitAndWait(globalSave,'maintenance-config');assert.deepEqual(postActions.slice(actionsBefore),['save-config','maintenance-config']);assert.equal(lastSavedPath,'/fixture/global-failed');assert.equal(savedMaintenance.keep_daily,16);assert.equal(await daily.inputValue(),'17');
  assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false','Maintenance failure after a successful main save remains dirty');
  failMaintenance=false;await submitAndWait(save,'maintenance-config');await clean();
  assert.equal(lastSavedPath,'/fixture/global-failed');assert.equal(savedMaintenance.keep_daily,17);
  receipts.push('Global save submits main and maintenance as independent sequential actions; either failure preserves the remaining draft and direct retry cleans only its own form');
  await submitAndWait(preview,'maintenance-preview');assert.deepEqual(maintenancePreviews.at(-1),savedMaintenance);assert.match(await page.locator('#operation-result').textContent(),/saved-policy-17/);
  const previewCount=maintenancePreviews.length;tokenDelay=350;const pendingToken=page.waitForRequest(request=>request.url().includes('action=csrf-token'));
  await preview.click();await pendingToken;await daily.fill('18');await page.waitForFunction(()=>document.getElementById('maintenance-preview-form').getAttribute('aria-busy')==='false');tokenDelay=0;
  assert.equal(maintenancePreviews.length,previewCount,'A draft created during CSRF refresh also blocks saved-only preview');
  await daily.fill('17');await clean();await submitAndWait(preview,'maintenance-preview');assert.deepEqual(maintenancePreviews.at(-1),savedMaintenance);
  assert.equal(postActions.slice(maintenanceActionStart).includes('maintenance-run'),false,'Layout and preview tests never invoke a deletion');
  receipts.push('Maintenance preview submits only action/CSRF and uses persisted policy; drafts in either form or introduced during token refresh block it; no deletion invoked');
  await page.close();
}
async function sourceTypographyFailures(page){
  return page.locator('#source-selection-panel').evaluate(node=>Array.from(node.querySelectorAll('p,summary')).map(item=>{const style=getComputedStyle(item);return {tag:item.tagName,text:item.textContent.slice(0,90),size:parseFloat(style.fontSize),weight:parseInt(style.fontWeight,10),spacing:style.letterSpacing};}).filter(item=>item.size>(item.tag==='SUMMARY'?15:14)||item.weight>(item.tag==='SUMMARY'?700:400)||!['normal','0px'].includes(item.spacing)));
}
async function checkSourceHelp(page,viewportName){
  const legend=page.locator('#source-selection-legend'),button=legend.locator('.info-button'),bubble=legend.locator('.info-bubble');
  const selectionBefore=await page.locator('#source-selection-json').inputValue(),dirtyBefore=await page.locator('#settings-change-popup').getAttribute('aria-hidden'),postsBefore=postCount;
  assert.equal(await button.count(),1,'Data sources use the same single info button as the other setting groups');
  assert.equal(await button.getAttribute('type'),'button');
  assert.ok(await button.getAttribute('aria-label'),'Info button has an accessible name');
  assert.equal(await button.getAttribute('aria-describedby'),await bubble.getAttribute('id'),'Help text is associated with its trigger for assistive technology');
  const helpText=await bubble.textContent();
  for(const topic of ['Backup-Ziel','Metadaten-Profil','USB','Automount','speichern'])assert.ok(helpText.includes(topic),'Source help explains '+topic);
  await button.evaluate(node=>node.scrollIntoView({block:'center'}));
  await button.click();
  assert.equal(await button.getAttribute('aria-expanded'),'true');
  assert.equal(await bubble.getAttribute('role'),'tooltip');
  await visible(page,'#source-selection-legend .info-bubble');
  const geometry=await bubble.evaluate(node=>{const rect=node.getBoundingClientRect(),style=getComputedStyle(node);return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:window.innerWidth,height:window.innerHeight,client:node.clientHeight,scroll:node.scrollHeight,overflow:style.overflowY,whiteSpace:style.whiteSpace,fontSize:parseFloat(style.fontSize),weight:parseInt(style.fontWeight,10),spacing:style.letterSpacing};});
  assert.ok(geometry.left>=-1&&geometry.right<=geometry.width+1&&geometry.top>=-1&&geometry.bottom<=geometry.height+1,viewportName+': full help stays within viewport '+JSON.stringify(geometry));
  assert.ok(geometry.fontSize<=14&&geometry.weight<=400&&['normal','0px'].includes(geometry.spacing),viewportName+': tooltip is normal setting copy, not host-theme heading text '+JSON.stringify(geometry));
  assert.equal(geometry.whiteSpace,'pre-line','Paragraph breaks remain readable without interpreting HTML');
  if(geometry.scroll>geometry.client+1){
    await bubble.focus();await page.keyboard.press('Home');
    await page.waitForFunction(()=>document.querySelector('#source-selection-legend .info-bubble').scrollTop===0);
  }
  await page.screenshot({path:path.join(temp,'source-help-'+viewportName+'.png')});
  if(geometry.scroll>geometry.client+1){
    assert.ok(['auto','scroll'].includes(geometry.overflow),'Long help must be scrollable');
    await bubble.focus();await page.keyboard.press('End');
    await page.waitForFunction(()=>{const node=document.querySelector('#source-selection-legend .info-bubble');return node.scrollTop>=node.scrollHeight-node.clientHeight-2;});
    await page.screenshot({path:path.join(temp,'source-help-'+viewportName+'-scrolled.png')});
  }
  await page.keyboard.press('Escape');
  assert.equal(await button.getAttribute('aria-expanded'),'false');
  await page.mouse.move(1,1);await bubble.waitFor({state:'hidden'});
  await button.focus();await page.keyboard.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'),'true','Source help can be opened by keyboard');
  await page.keyboard.press('Escape');await page.mouse.move(1,1);await bubble.waitFor({state:'hidden'});
  assert.equal(await page.locator('#source-selection-json').inputValue(),selectionBefore,'Reading source help never changes selection');
  assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),dirtyBefore,'Reading source help never changes dirty state');
  assert.equal(postCount,postsBefore,'Reading source help never saves or starts a backup');
}
async function checkActionHelp(page,key,viewportName,expectedTopics=[],saveScreenshot=false){
  const id='help-'+key,bubble=page.locator('[id="'+id+'"]'),button=page.locator('.info-button[aria-describedby="'+id+'"]');
  assert.equal(await button.count(),1,'Actual CGI action has one contextual info button: '+key);
  assert.equal(await button.getAttribute('type'),'button');assert.ok(await button.getAttribute('aria-label'));
  assert.equal(await bubble.getAttribute('role'),'tooltip');assert.equal(await bubble.getAttribute('tabindex'),'0');
  const helpText=await bubble.textContent();assert.ok(helpText.length>=60,'Context help is explanatory: '+key);
  for(const topic of expectedTopics)assert.match(helpText,topic,key+' explains its scope and limits');
  const stateBefore=await page.evaluate(()=>Array.from(document.querySelectorAll('#settings-save-form [name],#maintenance-settings-form [name]')).map(node=>[node.name,node.value,node.checked||false]));
  const dirtyBefore=await page.locator('#settings-change-popup').getAttribute('aria-hidden'),postsBefore=postCount,reportsBefore=reportRequests;
  const detailsBefore=await button.evaluate(node=>{const details=node.closest('details');return details?details.open:null;});
  await button.evaluate(node=>node.scrollIntoView({block:'center'}));await button.click();
  assert.equal(await button.getAttribute('aria-expanded'),'true');
  assert.equal(await button.evaluate(node=>{const details=node.closest('details');return details?details.open:null;}),detailsBefore,'Info clicks must not toggle their details container: '+key);
  const bounds=await bubble.evaluate(node=>{const rect=node.getBoundingClientRect();return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:window.innerWidth,height:window.innerHeight};});
  assert.ok(bounds.left>=-1&&bounds.right<=bounds.width+1&&bounds.top>=-1&&bounds.bottom<=bounds.height+1,viewportName+' '+key+' tooltip stays in viewport '+JSON.stringify(bounds));
  if(saveScreenshot)await page.screenshot({path:path.join(temp,'action-help-'+key+'-'+viewportName+'.png')});
  // Reading/copying tooltip text inside a label or summary must not activate its
  // native checkbox/disclosure default action either.
  await bubble.click({position:{x:12,y:12}});
  assert.equal(await button.evaluate(node=>{const details=node.closest('details');return details?details.open:null;}),detailsBefore,'Clicking help text must not toggle its details container: '+key);
  await page.keyboard.press('Escape');await page.mouse.move(1,1);await bubble.waitFor({state:'hidden'});
  assert.equal(await button.getAttribute('aria-expanded'),'false');
  assert.equal(postCount,postsBefore,'Info button must not POST: '+key);assert.equal(reportRequests,reportsBefore,'Info button must not run a report: '+key);
  assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),dirtyBefore,'Reading help never changes dirty state: '+key);
  assert.deepEqual(await page.evaluate(()=>Array.from(document.querySelectorAll('#settings-save-form [name],#maintenance-settings-form [name]')).map(node=>[node.name,node.value,node.checked||false])),stateBefore,'Info inside labels must not toggle any settings: '+key);
}
async function checkCompactSettings(newPage,base) {
  for (const [width,height] of [[350,800],[1366,768]]) {
    const page=await newPage({viewport:{width,height}}), before=postCount;
    page.on('pageerror',error=>errors.push(error.message));
    try {
      await page.goto(base);
      const nav=page.locator('.section-shortcuts'), form=page.locator('#settings-save-form');
      await nav.locator('a[href="#backup-settings"]').click();
      await configurationControls(page);
      const picker=form.locator('.target-picker');
      await picker.locator(':scope > summary').press('Enter');
      await picker.locator('.target-picker-group > summary').first().press('Enter');
      const choices=picker.locator('.target-picker-group[open] .target-picker-actions').first();
      await choices.waitFor();
      assert.ok(await choices.evaluate(d=>d.scrollWidth<=d.clientWidth+2),'Target choices fit the available settings width');
      await page.goBack();
      await choices.waitFor({state:'hidden'});
      await page.goBack();
      await picker.locator('.target-picker-group').first().waitFor({state:'hidden'});
      const fields={target:'backup_root',mode:'backup_mode',schedule:'schedule_enabled',scripts:'include_runtime_logs',options:'root_permission_ack'};
      assert.equal(await form.locator('.hb-settings-group').count(),5);
      for (const [id,name] of Object.entries(fields)) {
        const group=form.locator('#hb-settings-'+id),summary=group.locator(':scope > summary');
        assert.ok(await summary.isVisible() && (await summary.innerText()).trim(),id+' summary');
        if (id!=='target') await summary.press('Enter');
        const control=group.locator('[name="'+name+'"]').first();
        assert.ok(await control.isVisible() && await control.isEnabled(),id+' control reachable');
        await control.focus();
        assert.ok(await control.evaluate(n=>n===document.activeElement && n.form.id==='settings-save-form'),id+' keyboard focus and owner');
        const box=await group.evaluate(n=>({left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right,overflow:n.scrollWidth-n.clientWidth}));
        assert.ok(box.left>=-1 && box.right<=width+1 && box.overflow<=2,width+'px '+id+' overflow '+JSON.stringify(box));
      }
      const mail=form.locator('.mail-detail');
      await mail.locator(':scope > summary').press('Enter');
      assert.ok(await mail.locator('.mail-event-grid').evaluate(grid=>grid.clientWidth>0 && grid.scrollWidth<=grid.clientWidth+2),'Mail choices fit at '+width);
      await page.goBack();
      await form.locator('.mail-detail:not([open])').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),width+'px all settings open');
      const root=form.locator('#backup-root-input'),logs=form.locator('[name="include_runtime_logs"]');
      await page.goBack();
      await form.locator('#hb-settings-options:not([open])').waitFor();
      assert.ok(await logs.isVisible(),'Back closes only Options, preserving Scripts');
      for(const mode of ['weekly','monthly']) {
        await form.locator('[name="schedule_mode"][value="'+mode+'"]').press('Space');
        for (const panel of await form.locator('[data-schedule-panel="'+mode+'"]').all()) {
          await panel.locator(':scope > summary').press('Enter');
          const grid=panel.locator('.day-grid,.choice-grid');
          await grid.waitFor();
          assert.ok(await grid.evaluate(n=>n.scrollWidth<=n.clientWidth+2),'Calendar fits at '+width+'px for '+mode);
        }
      }
      await root.fill('/fixture/draft-'+width);
      await logs.press('Space');
      assert.equal(await logs.isChecked(),true);
      const draft=await configurationControls(page),toggle=page.locator('#settings-change-toggle');
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      assert.match(await page.locator('#settings-change-list').innerText(),/Monatlich/);
      await page.goBack();
      await page.locator('#settings-change-toggle[aria-expanded="false"]').waitFor();
      assert.ok(await logs.isVisible() && await toggle.isVisible(),'Back closes only the change list');
      for (const compact of [false,true]) {
        await nav.locator('.hb-layout-switch').click();
        assert.equal(await form.locator('.hb-settings-group').count(),compact?5:0);
        assert.deepEqual(await configurationControls(page),draft,'All draft controls survive layout switch');
        assert.equal(await form.locator('[name="keep_daily"]').evaluate(n=>n.form.id),'maintenance-settings-form');
        assert.ok(await toggle.isVisible(),'Draft remains unsaved');
      }
      const ack=form.locator('[name="root_permission_ack"]');
      assert.equal(await ack.isVisible(),false);
      assert.equal(await ack.evaluate(n=>{n.checked=false;return n.reportValidity();}),false);
      assert.ok(await ack.isVisible(),'Invalid required input opens its closed parent');
      assert.equal(postCount,before,'Disclosure, validation and layout switches must not save');
      receipts.push('Settings '+width+'px: five keyboard-accessible groups, mail and calendar widths, nested Back, draft and form ownership across layouts, invalid input revealed');
    } finally {await page.close();}
  }
}
async function checkCompactOverview(newPage,base) {
  for (const width of [350,430,1440]) {
    const page=await newPage({viewport:{width,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    const postsBefore=postCount,reportsBefore=reportRequests;
    const app=page.locator('#hostbackup-app'),overview=app.locator('#operational-overview');
    const cards=overview.locator('#overview-values .overview-item');
    const value=label=>cards.filter({has:page.locator('.overview-label',{hasText:label})}).locator('.overview-value');
    const capacity=app.locator('.hb-capacity'),meter=capacity.locator('meter');
    const recent=app.locator('.hb-recent'),rows=recent.locator('button.hb-recent-row');
    const tab=name=>app.locator('.section-shortcuts').getByRole('link',{name,exact:true}).click();
    const gib=1024**3;
    const target={configured:true,readable:true,path:overviewTarget,available_mb:30*1024,
      total_bytes:100*gib,used_bytes:70*gib,free_bytes:30*gib};
    // Use real CGI row IDs, in a different order from the backup list. The
    // newest three are only a sample and must not be used as the total.
    const recentBackups=[backupFixture[1],backupFixture[0],backupFixture[2]].map((backup,i)=>({
      backup_id:backup.backup_id,finished_at:i===2?null:backup.finished_at,
      size_bytes:i===2?null:backup.size_bytes,mode:['full','snapshot',null][i],validation:backup.validation.status
    }));
    const validation={backup_id:'fixture-second',status:'warning',checked_at:'2026-09-14T01:02:03Z',finished_at:recentBackups[0].finished_at};
    const saved={active_task:null,tasks:[],target,next_run:{local:'15.09.2026 02:00'},
      last_success:recentBackups[0],backup_count:12,recent_backups:recentBackups,last_validation:validation,
      retention:{mode:'count',count:7,daily:7,weekly:4,monthly:0}};
    let response=saved;
    await page.route(url=>url.searchParams.get('action')==='task-overview',route=>
      route.fulfill(response?{json:response}:{status:503,json:{error:'Fixture overview unavailable'}}));
    const refresh=async next=>{
      response=next;
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    };
    const fits=async()=>{
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Dashboard fits at '+width+'px');
      assert.ok(await app.locator('.overview-item:visible,.hb-capacity:visible,.hb-recent-row:visible').evaluateAll(nodes=>
        nodes.every(node=>node.scrollWidth<=node.clientWidth+2)),'Dashboard content is not clipped at '+width+'px');
    };
    try {
      await page.goto(base);
      await meter.waitFor({state:'visible'});
      assert.deepEqual(await cards.locator('.overview-label').allTextContents(),
        ['Nächster Termin','Sicherungsstände','Letzte Abschlussprüfung','Aufbewahrung']);
      assert.match(await value('Nächster Termin').innerText(),/15\.09\.2026/);
      assert.match(await value('Sicherungsstände').innerText(),/\b12\b/);
      const check=cards.filter({hasText:'Letzte Abschlussprüfung'}),retention=value('Aufbewahrung');
      assert.match(await check.innerText(),/Mit Hinweisen/);
      assert.match(await check.innerText(),/14\.09\.2026/);
      assert.match(await retention.innerText(),/7 Stände/);
      assert.deepEqual(await meter.evaluate(m=>[m.min,m.max,m.value]),[0,100,70]);
      assert.match(await capacity.innerText(),/70\s*% belegt/);
      assert.match(await capacity.innerText(),/30 GiB frei/);
      assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(node=>node.dataset.backupId)),recentBackups.map(b=>b.backup_id));
      assert.match(await rows.nth(0).innerText(),/Mit Hinweisen/);
      assert.match(await rows.nth(1).innerText(),/3 GiB/);
      assert.match(await rows.nth(2).innerText(),/fixture-repository/,'A missing date falls back to the backup ID');
      assert.doesNotMatch(await rows.nth(2).innerText(),/null|undefined|0 B/);
      await fits();
      for (const [id,back] of [['fixture-second',true],['fixture-ok',false]]) {
        await recent.locator('button.hb-recent-row[data-backup-id="'+id+'"]').click();
        const dialog=app.locator('#backup-list-body tr:has([name="backup_id"][value="'+id+'"]) .hb-row-dialog');
        await dialog.waitFor({state:'visible'});
        if (back) await page.goBack();
        else await dialog.getByRole('button',{name:'Backup-Details schliessen'}).click();
        await dialog.waitFor({state:'hidden'});
        await overview.waitFor({state:'visible'});
        assert.equal(await app.locator('#backups').isVisible(),false,'One step returns directly to the overview');
      }
      await recent.getByRole('button',{name:'Alle anzeigen'}).click();
      await app.locator('#backups').waitFor({state:'visible'});
      await page.goBack();
      await overview.waitFor({state:'visible'});
      const layout=app.locator('.hb-layout-switch');
      await layout.click();
      assert.deepEqual(await cards.locator('.overview-label').evaluateAll(labels=>labels.map(node=>node.textContent.trim())),
        ['Letztes erfolgreiches Backup:','Nächster Termin:','Aktueller Vorgang:','Freier Speicher am Ziel:']);
      assert.equal(await recent.isVisible(),false);
      assert.equal(await capacity.isVisible(),false);
      await layout.click();
      await meter.waitFor({state:'visible'});
      assert.equal(await rows.count(),3);
      await tab('Einstellungen');
      const keep=app.locator('#settings-save-form [name="keep_backups"]');
      await keep.fill('19');
      await tab('Übersicht');
      await refresh({...saved,target:{...target,total_bytes:null},last_validation:{...validation,status:'ok',checked_at:null}});
      await check.filter({hasText:'Erfolgreich'}).waitFor();
      assert.match(await check.innerText(),/13\.09\.2026/);
      assert.match(await retention.innerText(),/7 Stände/,'The draft must not replace the saved retention');
      assert.equal(await keep.inputValue(),'19');
      assert.equal(await meter.isVisible(),false,'Missing total must not produce a percentage');
      await refresh({...saved,target:{...target,total_bytes:0},last_validation:{...validation,status:'error'},
        retention:{...saved.retention,mode:'gfs'}});
      await check.filter({hasText:'Fehlgeschlagen'}).waitFor();
      assert.match(await retention.innerText(),/7 täglich\s*·\s*4 wöchentlich\s*·\s*0 monatlich/);
      assert.equal(await meter.isVisible(),false,'A zero total is not 100% used');
      await fits();
      await refresh({...saved,backup_count:0,recent_backups:[],last_success:null,last_validation:null});
      await meter.waitFor({state:'visible'});
      assert.match(await value('Sicherungsstände').innerText(),/\b0\b/,'Readable empty targets have a known count');
      assert.equal(await rows.first().isVisible(),false);
      await refresh({...saved,target:{...target,readable:false},backup_count:null,recent_backups:[],last_validation:null,last_success:null});
      await meter.waitFor({state:'hidden'});
      assert.equal(await rows.first().isVisible(),false);
      assert.doesNotMatch(await value('Sicherungsstände').innerText(),/\b(?:0|12)\b/,'Unknown count is not zero');
      await refresh(saved);
      await meter.waitFor({state:'visible'});
      await refresh(null);
      await meter.waitFor({state:'hidden'});
      assert.equal(await rows.first().isVisible(),false);
      assert.doesNotMatch(await overview.innerText(),/70\s*% belegt|30 GiB frei|14\.09\.2026|7 Stände/,'503 clears stale dashboard values');
      await refresh(saved);
      await meter.waitFor({state:'visible'});
      assert.equal(await rows.count(),3);
      await refresh({...saved, target:{...target,used_bytes:100*gib,free_bytes:0},
        recent_backups:[{...recentBackups[0],backup_id:'fixture-removed'}]});
      const removed=recent.locator('[data-backup-id="fixture-removed"]');
      await removed.waitFor({state:'visible'});
      assert.equal(await meter.evaluate(m=>m.value),100);
      assert.match(await capacity.innerText(),/0 B frei/);
      await removed.click();
      await app.locator('#action-feedback').filter({hasText:'nicht mehr verfügbar'}).waitFor();
      assert.equal(await overview.isVisible(),true);
      assert.equal(await app.locator('.hb-row-dialog[open]').count(),0,'A stale shortcut must not open another backup');
      assert.equal(postCount,postsBefore,'Reading the dashboard and editing a draft never submit settings');
      assert.equal(reportRequests,reportsBefore,'Dashboard summaries must not request costly reports');
      receipts.push('Compact '+width+'px: capacity, saved retention vs draft, validation dates, recent backups and one-step Back/close, unavailable target and HTTP 503 recovery');
    } finally {await page.close();}
  }
}
async function checkCompactLive(newPage,base) {
  for(const width of [350,430,1440]) {
    const page=await newPage({viewport:{width,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    const app=page.locator('#hostbackup-app'),strip=app.locator('.hb-live-strip');
    const start=app.locator('.topbar-actions button[type="submit"]'),preview=app.locator('[data-load-action="backup-preview"]');
    const root=app.locator('#backup-root-input'),monitor=app.locator('#task-monitor-content');
    const tab=name=>app.locator('.section-shortcuts').getByRole('link',{name,exact:true}).click();
    const before=postActions.length;
    let state='idle',done=1;
    // Exercise the CGI form, CSRF refresh and fixture POST. Only the two read
    // endpoints are page-local so neither classic tests nor other pages see this task.
    page.on('request',request=>{
      if(request.method()==='POST'&&new URL(request.url()).searchParams.get('action')==='backup')state='running';
    });
    await page.route(url=>['task-overview','task-status'].includes(url.searchParams.get('action')),route=>{
      const url=new URL(route.request().url());
      if(state==='offline')return route.fulfill({status:503,json:{error:'Fixture status unavailable'}});
      if(url.searchParams.get('action')==='task-overview')return route.fulfill({json:{
        active_task:state==='running'||state==='stale'?task:null,tasks:state==='idle'?[]:[{task,state}],
        target:{configured:true,readable:true,path:overviewTarget,available_mb:20000}
      }});
      const now=100+done,phase=state==='finished'?'complete':'copying';
      const log='HOSTBACKUP_PROGRESS '+JSON.stringify({schema_version:1,kind:'backup',phase,metric:'repository_entries',done,total:4,updated_at:now})+'\n';
      return route.fulfill({json:{task:url.searchParams.get('task'),state,phase,now,mtime:now,size:Buffer.byteLength(log),content_b64:Buffer.from(log).toString('base64')}});
    });
    const refresh=async next=>{
      state=next;
      // Use the production resume handler without modifying polling intervals.
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    };
    const progress=async percent=>{
      await strip.locator('progress[value="'+percent+'"]').waitFor({state:'visible',timeout:8000});
      assert.equal(await app.locator('#backup-progress').getAttribute('value'),String(percent));
    };
    try {
      const initial=page.waitForResponse(r=>new URL(r.url()).searchParams.get('action')==='task-overview');
      await page.goto(base);await (await initial).finished();
      await app.locator('#operational-overview').waitFor({state:'visible'});
      assert.equal(await strip.isVisible(),false);
      const posted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).searchParams.get('action')==='backup');
      await app.locator('.hb-target-path').filter({hasText:overviewTarget}).waitFor();
      assert.equal(await app.locator('#overview-values .overview-item').count(),4);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Dashboard fits long paths at '+width);
      await start.click();assert.equal((await posted).ok(),true);
      await monitor.waitFor({state:'visible'});
      await progress(25);
      assert.equal(await start.isDisabled(),true,'Running task blocks duplicate starts');
      assert.equal(await preview.isDisabled(),true,'Running task blocks conflicting checks');
      await tab('Einstellungen');
      const draft=await root.inputValue()+'/draft';
      await root.fill(draft);
      await tab('Backups');
      await progress(25);
      await strip.getByRole('button',{name:/Live-Status/}).click();
      await monitor.waitFor({state:'visible'});
      await page.goBack();
      await app.locator('#backups').waitFor({state:'visible'});
      for(const [next,label] of [['offline','unavailable'],['stale','stale']]) {
        await refresh(next);
        await app.locator('.hb-live-strip[data-state="'+label+'"]').waitFor({state:'visible',timeout:8000});
        assert.equal(await strip.locator('progress').isVisible(),false,'No stale percentage during '+next);
        done++;await refresh('running');await progress(done*25);
        assert.equal(await app.locator('#backups').isVisible(),true,'Polling must not switch tabs');
        assert.equal(await start.isDisabled(),true);
      }
      await refresh('finished');
      await app.locator('#task-state.state-finished').waitFor({state:'attached',timeout:8000});
      await strip.waitFor({state:'hidden'});
      assert.equal(await monitor.isVisible(),false,'Completion must not reopen the log');
      await tab('Übersicht');
      assert.equal(await start.isEnabled(),true);
      assert.equal(await preview.isEnabled(),true);
      await start.click();
      await app.locator('#settings-save-form').waitFor({state:'visible'});
      assert.equal(await root.inputValue(),draft,'Task completion preserves unsaved input');
      assert.deepEqual(postActions.slice(before),['backup'],'Dirty settings prevent a second backup, no implicit save');
      receipts.push('Compact '+width+'px: backup POST opens live status, step progress, busy guard, tab Back, 503 and stale recovery, terminal state and draft protection');
    } finally {await page.close();}
  }
}
async function checkCompactNavigation(newPage,base) {
  for (const width of [350, 430, 820, 1024, 1366, 1440]) {
    const page=await newPage({viewport:{width,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    try {
      await page.goto(base);
      const app=page.locator('#hostbackup-app'), nav=app.locator('.section-shortcuts');
      await app.locator('#operational-overview').waitFor({state:'visible'});
      assert.equal(await app.locator('#backup-settings').isVisible(),false);
      assert.equal(await app.locator('#backups').isVisible(),false);
      await app.locator('.hb-live-strip').waitFor({state:'visible'});
      await nav.getByRole('link',{name:'Einstellungen',exact:true}).click();
      assert.equal(await app.locator('.hb-live-strip').isVisible(),true,'active task remains visible across tabs');
      await app.locator('#settings-save-form').waitFor({state:'visible'});
      const root=app.locator('#backup-root-input'), original=await root.inputValue();
      await root.fill(original+'/draft');
      await nav.getByRole('link',{name:'Backups',exact:true}).click();
      await app.locator('#backup-list-body tr .hb-backup-details').first().waitFor({state:'visible'});
      await page.goBack();
      assert.equal(await root.inputValue(),original+'/draft','unsaved draft survives browser back');
      assert.equal(await app.locator('.topbar-actions button[type="submit"]').isDisabled(),true,'Existing active task blocks duplicate starts');
      await root.fill(original);
      await nav.getByRole('link',{name:'Backups',exact:true}).click();
      const row=app.locator('#backup-list-body tr').filter({has:page.locator('form input[name="action"][value="verification-report"]')}).first();
      const details=row.locator('.hb-backup-details'), parent=details.locator('dialog.hb-row-dialog');
      const geometry=()=>row.evaluate(r=>Array.from(r.cells,c=>Math.round(c.getBoundingClientRect().width)));
      const columns=await geometry();
      assert.match(await row.locator('[data-label="Status"]').innerText(),/Abgeschlossen/);
      assert.match(await row.locator('[data-label="Fertiggestellt"]').innerText(),/13\.09\.2026/);
      const assertFits=async node=>assert.ok(await node.evaluate(d=>{
        const rect=d.getBoundingClientRect();
        return rect.left>=-1 && rect.right<=innerWidth+1 && d.scrollWidth<=d.clientWidth+2;
      }),'No clipping at '+width+'px');
      await assertFits(app);
      await assertFits(app.locator('#backups .import'));
      await assertFits(app.locator('#backups .backup-content'));
      const heading=await app.locator('#backups > h2').first().boundingBox();
      const strip=await app.locator('.hb-live-strip').boundingBox();
      assert.ok(heading && strip && heading.y>=strip.y+strip.height-1,'Heading below the live bar at '+width);
      await details.locator(':scope > summary').click();
      await parent.waitFor({state:'visible'});
      await assertFits(parent);
      const extra=details.locator('.backup-extra-actions');
      await extra.locator(':scope > summary').click();
      assert.equal(await extra.evaluate(e=>e.open),true);
      await assertFits(parent);
      await assertFits(extra.getByRole('button',{name:'Wiederherstellungsblatt',exact:true}));
      assert.deepEqual(await geometry(),columns,'Opening actions does not resize the table');
      await page.goBack();
      assert.equal(await extra.evaluate(e=>e.open),false);
      assert.equal(await details.evaluate(e=>e.open),true);
      await extra.locator(':scope > summary').click();
      await row.getByRole('button',{name:'Prüfbericht',exact:true}).click();
      const modal=app.locator('.hb-result-dialog');
      await modal.waitFor({state:'visible'});
      assert.equal(await modal.evaluate(e=>e.open),true);
      await assertFits(modal);
      assert.match(await modal.innerText(),/13\.09\.2026 · 12:00 UTC/);
      const technical=modal.locator('details').filter({hasText:'Technische Details'}).first();
      if(await technical.count()) {
        await technical.locator(':scope > summary').click();
        assert.equal(await technical.evaluate(e=>e.open),true);
        await page.goBack();
        assert.equal(await technical.evaluate(e=>e.open),false);
        assert.equal(await modal.evaluate(e=>e.open),true,'Back from technical detail must retain the report dialog');
      }
      await modal.getByRole('button',{name:'Ergebnis schliessen',exact:true}).click();
      await modal.waitFor({state:'hidden'});
      assert.equal(await details.evaluate(e=>e.open),true,'closing report retains parent');
      assert.equal(await extra.evaluate(e=>e.open),true);
      if(width===350 || width===1366) {
        verificationReadError=true;
        try {
          await row.getByRole('button',{name:'Prüfbericht',exact:true}).click();
          await parent.locator('#action-feedback.error').waitFor({state:'visible',timeout:6000});
          await parent.locator('[data-close-view="action-feedback"]').click();
          assert.ok(await parent.isVisible(),'A failed report stays in its parent');
        } finally {verificationReadError=false;}
        await page.keyboard.press('Escape');
        await extra.locator(':scope > summary').waitFor();
        await details.locator('.backup-extra-actions:not([open])').waitFor();
        assert.ok(await parent.isVisible(),'Escape closes the last disclosure only');
        await Promise.all([page.waitForURL(/browse_id=fixture-ok/),row.getByRole('button',{name:'Dateien',exact:true}).click()]);
        const files=app.locator('#backup-browser');
        await files.waitFor({state:'visible'});
        if (width===1366) {
          await Promise.all([page.waitForURL(url=>url.searchParams.get('path')==='etc'),files.getByRole('link',{name:'Öffnen'}).click()]);
          await files.locator('table').filter({hasText:'hostname'}).waitFor();
          await Promise.all([page.waitForURL(url=>url.searchParams.get('browse_id')==='fixture-ok'&&!url.searchParams.has('path')),
            files.locator('[data-close-view="backup-browser"]').click()]);
          await files.getByRole('link',{name:'Öffnen'}).waitFor();
        }
        await page.goBack();
        await app.locator('#backups').waitFor({state:'visible'});
        await details.waitFor({state:'visible'});
        await parent.waitFor({state:'visible'});
        assert.equal(await details.evaluate(e=>e.open),true,'native browse navigation Back restores selected backup disclosure');
        await Promise.all([page.waitForURL(/restore_id=fixture-ok/),parent.getByRole('button',{name:'Restore',exact:true}).click()]);
        await app.locator('#restore-panel').waitFor({state:'visible'});
        const volume=app.locator('.restore-start-form details').filter({has:page.locator('[name="restore_volume_map"]')});
        await volume.locator('summary').press('Enter');
        await assertFits(volume.locator('p.muted'));
        await page.goBack();
        await volume.locator('[name="restore_volume_map"]').waitFor({state:'hidden'});
        await app.locator('[data-restore-preview]').click();
        await app.locator('#restore-plan-output').filter({hasText:'Reine Restore-Vorschau'}).waitFor();
        await assertFits(app.locator('#restore-plan-output'));
        await page.goBack();
        await app.locator('#restore-plan-details:not([open])').waitFor();
        assert.ok(await app.locator('#restore-panel').isVisible(),'Back from preview keeps restore choices');
        await app.locator('[data-close-view="restore-panel"]').click();
        await parent.waitFor({state:'visible',timeout:8000});
        receipts.push('Compact '+width+'px: failed report inside dialog, Escape, files, restore preview Back, return to selected backup');
      }
      await parent.getByRole('button',{name:'Backup-Details schliessen'}).click();
      await parent.waitFor({state:'hidden'});
      assert.ok(await app.locator('#backups').isVisible(),'Close returns to the backup list');
      await nav.getByRole('link',{name:'Protokolle',exact:true}).click();
      await app.locator('#task-monitor').waitFor({state:'visible'});
      await page.goBack();
      await app.locator('#backups').waitFor({state:'visible'});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'compact page horizontally overflows at '+width);
      await nav.getByRole('button',{name:'Alle Bereiche anzeigen'}).click();
      assert.equal(await app.locator('#backup-settings').isVisible(),true);
      assert.equal(await app.locator('#task-monitor').isVisible(),true);
      await nav.getByRole('button',{name:'Kompakte Ansicht'}).click();
      assert.equal(await app.locator('#backup-settings').isVisible(),false);
      receipts.push('Compact '+width+'px: CGI controls, draft, tab Back, sticky heading clearance, stable table, nested dialogs, classic fallback, no horizontal overflow');
    } finally {await page.close();}
  }
}
(async()=>{
  let browser;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+server.address().port+'/';
    const launch={headless:true};if(process.env.HOSTBACKUP_BROWSER_EXECUTABLE)launch.executablePath=process.env.HOSTBACKUP_BROWSER_EXECUTABLE;
    browser=await chromium.launch(launch);
    // Existing regression cases exercise the supported all-sections view.
    // Compact navigation has its own tests using the same production CGI/backend fixtures.
    const newPage=browser.newPage.bind(browser);
    browser.newPage=async function(options){const page=await newPage(options);await page.addInitScript(()=>{try{sessionStorage.setItem('hostbackup-layout','classic');}catch{}});return page;};
    await checkCompactNavigation(newPage,base);
    await checkCompactSettings(newPage,base);
    await checkCompactLive(newPage,base);
    await checkCompactOverview(newPage,base);
    reportRequests=0;verificationGetRequests.length=0;
    if(process.env.HOSTBACKUP_BROWSER_FOCUS==='compact'){assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'passed',tests:receipts},null,2));return;}
    if(['panels','actions','stops','runtime','container-issues','watchdog','failure-acknowledgement','backup-progress','integrity-progress','integrity-report','report-deletion','list-experience','destinations'].includes(process.env.HOSTBACKUP_BROWSER_FOCUS)) {
      if(process.env.HOSTBACKUP_BROWSER_FOCUS==='actions'){await checkActionWiring(browser,base);const afterImport=await browser.newPage();await afterImport.close();}
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='destinations')await checkDestinationNavigation(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='stops')await checkStopTargets(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='list-experience')await checkListExperience(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='runtime')await checkRuntimeLogs(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='container-issues')await checkContainerIssues(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='failure-acknowledgement')await checkFailureAcknowledgement(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='backup-progress')await checkBackupProgress(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='integrity-progress')await checkIntegrityProgress(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='integrity-report')await checkIntegrityReport(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='report-deletion')await checkReportDeletion(browser,base);
      else if(process.env.HOSTBACKUP_BROWSER_FOCUS==='watchdog')await checkWatchdogPreflight(browser,base);
      else await checkResultPanels(browser,base);
      assert.deepEqual(errors,[]);
      const result={status:'passed',tests:receipts,artifacts:temp,renderer:'actual CGI with mocked backend; focused '+process.env.HOSTBACKUP_BROWSER_FOCUS,browser:await browser.version()};
      fs.writeFileSync(path.join(temp,'receipt.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));return;
    }
    const page=await browser.newPage({viewport:{width:1440,height:1100}});page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(base+'legacy-ui');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--hostbackup-legacy-css').trim()),'cached');
    await page.goto(base+'legacy-ui');
    assert.equal(assetRequests.filter(value=>value==='/assets/style.css').length,1,'The obsolete unversioned stylesheet really is cached');
    await page.goto(base);await visible(page,'#download-task-log');
    assert.equal(await page.locator('#portable-repository-panel').isVisible(),false,'Native profile hides portable-only setup');
    assert.equal(await page.locator('#portable-repository-panel').evaluate(node=>node.open),false,'Setup is initially collapsed');
    assert.equal(await page.locator('#backup-method-settings #portable-repository-panel').count(),1,'Setup is adjacent to storage method selection');
    assert.equal(await page.locator('#backup-type-settings #backup-extra-export [name="create_export_after_backup"]').count(),1,'Additional archive export belongs to backup type');
    assert.equal(await page.locator('form form').count(),0);
    for(const action of ['init','key-export','confirm-key']) {
      const id='repository-'+action+'-form';
      assert.equal(await page.locator('#settings-save-form form#'+id).count(),0,'Repository action form stays outside settings form');
      assert.equal(await page.locator('button[form="'+id+'"]').evaluate(node=>node.form.id),id);
      assert.equal(await page.locator('button[form="'+id+'"]').evaluate(node=>node.closest('fieldset').id),'backup-method-settings');
    }
    assert.equal(await page.locator('[name="recovery_key_saved"]').evaluate(node=>node.form.id),'repository-confirm-key-form');
    assert.equal(await page.evaluate(()=>new FormData(document.getElementById('settings-save-form')).has('recovery_key_saved')),false);
    assert.equal(await page.locator('[name="metadata_mode"]').count(),4,'Renaming adds no fifth profile');
    assert.equal(await page.locator('#metadata-advanced').evaluate(node=>node.open),false);
    assert.equal(await page.locator('[name="metadata_mode"]:visible').count(),2,'Only two normal choices');
    assert.equal(await page.locator('[name="metadata_mode"][value="native-strict"]').isChecked(),true);
    await page.locator('#metadata-advanced > summary').click();
    assert.equal(await page.locator('[name="metadata_mode"]:visible').count(),4);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Opening advanced settings does not change configuration');
    receipts.push('Two normal storage methods; advanced legacy profiles preserved and server-rendered selected profiles opened without JavaScript');
    const repositoryRow=page.locator('#backup-list-body tr:has([name="backup_id"][value="fixture-repository"])');
    await repositoryRow.waitFor();
    for(const action of ['start-export','download-export','delete-export']) assert.equal(await repositoryRow.locator('[name="action"][value="'+action+'"]').count(),0,'Repository row cannot invoke generic '+action);
    assert.equal(await repositoryRow.locator('[name="browse_id"],[name="restore_id"]').count(),0,'Repository row does not offer generic browse or online restore');
    assert.equal(await repositoryRow.locator('[name="action"][value="verify-backup"]').count(),1);
    assert.equal(await repositoryRow.locator('[name="action"][value="protect-backup"]').count(),1);
    assert.match(await repositoryRow.textContent(),/Restore nur offline.*leeren Linux-Zwischenspeicher/);
    assert.equal(await repositoryRow.locator('a[href$="docs/PORTABLE-REPOSITORY.md"]').count(),1);
    const methodPanel=page.locator('fieldset.schedule-card').filter({has:page.locator('[name="metadata_mode"][value="native-strict"]')});
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      await page.setViewportSize({width,height});
      const layout=await methodPanel.evaluate(node=>({right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth,cardWidths:Array.from(node.querySelectorAll('.metadata-modes > label')).map(item=>item.getBoundingClientRect().width),headings:Array.from(node.querySelectorAll('.metadata-profile-title strong,.metadata-advanced > summary')).map(item=>({size:parseFloat(getComputedStyle(item).fontSize),spacing:getComputedStyle(item).letterSpacing}))}));
      assert.ok(layout.right<=width+1&&layout.overflow<=1,view+' storage choices stay inside panel '+JSON.stringify(layout));
      assert.ok(layout.headings.every(item=>item.size<=16&&['normal','0px'].includes(item.spacing)),view+' storage choices retain normal typography');
      assert.ok(layout.cardWidths.every(width=>width>=220),view+' profile cards must not inherit narrow calendar columns '+JSON.stringify(layout));
      await methodPanel.screenshot({path:path.join(temp,'storage-methods-'+view+'.png')});
      const exportLayout=await page.locator('#backup-type-settings').evaluate(node=>({right:node.getBoundingClientRect().right,overflow:node.scrollWidth-node.clientWidth,labels:Array.from(node.querySelectorAll('label,p')).map(item=>({right:item.getBoundingClientRect().right,size:parseFloat(getComputedStyle(item).fontSize)}))}));
      assert.ok(exportLayout.right<=width+1&&exportLayout.overflow<=1&&exportLayout.labels.every(item=>item.right<=width+1&&item.size<=16),view+' backup type and additional export fit the viewport '+JSON.stringify(exportLayout));
      await page.locator('#backup-type-settings').screenshot({path:path.join(temp,'backup-type-export-'+view+'.png')});
    }
    await page.setViewportSize({width:1440,height:1100});
    const nativeControls=await configurationControls(page),initialPosts=postCount;
    await page.locator('[name="metadata_mode"][value="portable-archive"]').check();
    await visible(page,'#portable-repository-panel');
    assert.equal(await page.locator('#portable-repository-panel').evaluate(node=>node.open),false,'Choosing Portable does not expand setup automatically');
    for(const mode of ['fake-super','network-compatible','native-strict']) {
      await page.locator('[name="metadata_mode"][value="'+mode+'"]').check();
      assert.equal(await page.locator('#portable-repository-panel').isVisible(),false,'Other profiles hide portable setup: '+mode);
    }
    assert.deepEqual(await configurationControls(page),nativeControls,'Profile roundtrip never changes backup type, export, target or other settings');
    assert.equal(postCount,initialPosts,'Profile changes never initialize, save or back up');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    const noScript=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:844}});
    await noScript.goto(base);assert.equal(await noScript.locator('#portable-repository-panel').isVisible(),false);
    await noScript.goto(base+'?fixture=portable');assert.equal(await noScript.locator('#portable-repository-panel').isVisible(),true);
    assert.equal(await noScript.locator('#portable-repository-panel').evaluate(node=>node.open),false);
    await openRepositoryByKeyboard(noScript);
    assert.equal(await noScript.locator('button[form="repository-init-form"]').evaluate(node=>node.form.id),'repository-init-form');
    assert.equal(await noScript.locator('[name="recovery_key_saved"]').evaluate(node=>node.form.id),'repository-confirm-key-form');
    await noScript.close();
    receipts.push('Repository setup is inline under storage method, portable-only and initially collapsed; explicit form owners, backup-type export and no-JS visibility are correct');
    await page.goto(base+'?fixture=portable');await visible(page,'#download-task-log');
    await page.waitForFunction(()=>document.querySelector('#repository-status').textContent.includes('noch kein Repository'));
    assert.equal(await page.locator('#portable-repository-panel').evaluate(node=>node.open),false,'Saved Portable status loads while disclosure remains collapsed');
    await openRepositoryByKeyboard(page);
    assert.equal(repositoryPosts.length,0,'Reading status never initializes storage');
    assert.equal(await page.locator('button[form="repository-key-export-form"]').isEnabled(),false);
    await page.locator('#backup-root-input').fill('/fixture/not-yet-saved');
    await page.locator('button[form="repository-init-form"]').click();assert.equal(repositoryPosts.length,0,'Repository setup must not use a stale saved target while form is dirty');
    await page.locator('#backup-root-input').fill('/fixture/backup');
    const repositoryConfigBefore=await configurationControls(page);
    await page.locator('button[form="repository-init-form"]').click();
    await page.waitForFunction(()=>document.querySelector('button[form="repository-key-export-form"]').disabled===false);
    assert.deepEqual(repositoryPosts,['repository-init']);
    assert.equal(await page.locator('button[form="repository-confirm-key-form"]').isEnabled(),false,'Confirmation requires a key export first');
    const keyDownloadEvent=page.waitForEvent('download');await page.locator('button[form="repository-key-export-form"]').click();const keyDownload=await keyDownloadEvent;
    await keyDownload.saveAs(path.join(temp,'fixture-recovery-key.json'));
    assert.equal(fs.readFileSync(path.join(temp,'fixture-recovery-key.json'),'utf8'),recoveryFixture);
    assert.equal(keyDownload.suggestedFilename(),'loxberryhostbackup-recovery-key.json');
    await page.waitForFunction(()=>document.querySelector('button[form="repository-confirm-key-form"]').disabled===false);
    assert.equal(await page.locator('[name="recovery_key_saved"]').isChecked(),false,'Download does not silently acknowledge safe off-host storage');
    await page.locator('button[form="repository-confirm-key-form"]').click();assert.deepEqual(repositoryPosts,['repository-init','repository-key-export'],'Unchecked acknowledgement does not POST');
    await page.locator('[name="recovery_key_saved"]').check();
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','External acknowledgement never dirties settings');
    assert.equal(await page.evaluate(()=>new FormData(document.getElementById('settings-save-form')).has('recovery_key_saved')),false);
    assert.equal(await page.evaluate(()=>new FormData(document.getElementById('repository-confirm-key-form')).get('recovery_key_saved')),'1','Explicit form ownership includes the external checkbox only in the confirmation');
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]) {
      await page.setViewportSize({width,height});
      const setupLayout=await page.locator('#portable-repository-panel').evaluate(node=>({right:node.getBoundingClientRect().right,left:node.getBoundingClientRect().left,overflow:node.scrollWidth-node.clientWidth,controls:Array.from(node.querySelectorAll('button,label,p')).map(item=>({right:item.getBoundingClientRect().right,font:parseFloat(getComputedStyle(item).fontSize)}))}));
      assert.ok(setupLayout.left>=0&&setupLayout.right<=width+1&&setupLayout.overflow<=1&&setupLayout.controls.every(item=>item.right<=width+1&&item.font<=16),view+' inline setup remains compact and bounded '+JSON.stringify(setupLayout));
      await page.locator('#backup-method-settings').screenshot({path:path.join(temp,'portable-inline-setup-'+view+'.png')});
      await page.locator('#portable-repository-panel > summary').focus();await page.keyboard.press('Enter');
      assert.equal(await page.locator('#portable-repository-panel').evaluate(node=>node.open),false);
      await openRepositoryByKeyboard(page);
      assert.equal(await page.locator('[name="recovery_key_saved"]').isChecked(),true,'Disclosure toggles retain explicit acknowledgement');
    }
    const setupPostsBeforeSwitch=postCount;
    await page.locator('[name="metadata_mode"][value="native-strict"]').check();assert.equal(await page.locator('#portable-repository-panel').isVisible(),false);
    await page.locator('[name="metadata_mode"][value="portable-archive"]').check();await openRepositoryByKeyboard(page);
    assert.equal(await page.locator('[name="recovery_key_saved"]').isChecked(),true,'Profile visibility changes do not clear or submit acknowledgement');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    assert.equal(postCount,setupPostsBeforeSwitch);
    await page.locator('button[form="repository-confirm-key-form"]').focus();await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#repository-status').textContent.includes('Aufbewahrung der Wiederherstellungsdatei bestätigt'));
    assert.deepEqual(repositoryPosts,['repository-init','repository-key-export','repository-confirm-key']);
    assert.equal(await page.locator('button[form="repository-init-form"]').isEnabled(),false,'Existing repository is not reinitialized');
    assert.equal(await page.locator('button[form="repository-key-export-form"]').isEnabled(),true,'A recovery key can be downloaded again');
    assert.equal(await page.locator('button[form="repository-confirm-key-form"]').isEnabled(),false);
    assert.equal(await page.locator('body').textContent().then(text=>text.includes('FIXTURE-NOT-A-REAL-RECOVERY-KEY')),false,'Secret file contents never appear in DOM or status');
    assert.deepEqual(await configurationControls(page),repositoryConfigBefore,'Setup and download do not change profile, backup mode, target or configuration');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    await page.locator('#portable-repository-panel > summary').click();
    receipts.push('Repository setup requires saved settings and explicit POST; secret download remains out of DOM; off-host acknowledgement stays separate and no backup/config change occurs');
    receipts.push('Desktop/mobile inline repository disclosure supports keyboard; external form confirmation survives toggles without becoming a setting');
    await page.setViewportSize({width:1440,height:1100});await page.goto(base);await visible(page,'#download-task-log');
    await page.locator('#metadata-advanced > summary').click();
    await page.waitForFunction(()=>document.querySelector('#target-notice .inline-notice.warning'));
    const targetNotice=page.locator('#target-notice'),targetDraft='/fixture/unsaved-target',targetSourceBefore=await page.locator('#source-selection-json').inputValue(),targetPostsBefore=postCount;
    assert.equal(await targetNotice.getAttribute('role'),'status');assert.equal(await targetNotice.getAttribute('aria-live'),'polite');
    assert.equal(await targetNotice.getAttribute('aria-busy'),'false');
    assert.match(await targetNotice.textContent(),/Gespeicherte Einstellungen bleiben erhalten/);
    assert.equal(await targetNotice.locator('img').count(),0);assert.equal(await page.evaluate(()=>window.unsafeTargetError),undefined,'HTTP error HTML is never interpreted as a notice');
    await page.locator('#backup-root-input').fill(targetDraft);
    await visible(page,'#settings-change-popup');
    for(const [name,width,height] of [['desktop',1440,1100],['mobile',390,844]]){
      await page.setViewportSize({width,height});await targetNotice.evaluate(node=>node.scrollIntoView({block:'center'}));
      const layout=await targetNotice.locator('.inline-notice').evaluate(node=>{const rect=node.getBoundingClientRect(),style=getComputedStyle(node);return {size:parseFloat(style.fontSize),weight:parseInt(style.fontWeight,10),spacing:style.letterSpacing,left:rect.left,right:rect.right,height:rect.height,overflow:node.scrollWidth-node.clientWidth};});
      assert.ok(layout.size<=14&&layout.weight<=400&&['normal','0px'].includes(layout.spacing)&&layout.height<230&&layout.left>=0&&layout.right<=width+1&&layout.overflow<=1,name+' failed target notice stays compact under host-theme rules '+JSON.stringify(layout));
      await page.screenshot({path:path.join(temp,'target-notice-error-'+name+'.png')});
    }
    targetNoticeMode='pending';
    const retryCount=targetNoticeRequests;
    await targetNotice.locator('[data-target-notice-retry]').focus();await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#target-notice').getAttribute('aria-busy')==='true');
    assert.equal(await targetNotice.locator('[data-target-notice-retry]').isEnabled(),false,'Retry is disabled while its read-only request is running');
    await page.waitForFunction(()=>document.querySelector('#target-notice').getAttribute('aria-busy')==='false',{},{timeout:30000});
    assert.equal(targetNoticeRequests,retryCount+1,'Retry starts one read-only target request');
    assert.equal(await targetNotice.locator('.inline-notice.warning').count(),1,'Timeout keeps the same standard warning layout');
    assert.equal(await targetNotice.locator('[data-target-notice-retry]').isEnabled(),true,'Timed-out request can be retried');
    assert.equal(await page.locator('#backup-root-input').inputValue(),targetDraft);
    assert.equal(await page.locator('#source-selection-json').inputValue(),targetSourceBefore);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');
    targetNoticeMode='ok';await targetNotice.locator('[data-target-notice-retry]').click();
    await page.waitForFunction(()=>document.querySelector('#target-notice').textContent.includes('Fixture-Ziel verfügbar'));
    assert.equal(await targetNotice.locator('.warning').count(),0,'Successful retry replaces the failure notice');
    assert.equal(await targetNotice.locator('[data-target-notice-retry]').count(),0);
    assert.equal(await page.locator('#backup-root-input').inputValue(),targetDraft);assert.equal(postCount,targetPostsBefore,'Neither retry nor timeout saves settings or starts a backup');
    await page.locator('#backup-root-input').fill('/fixture/backup');
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    await page.setViewportSize({width:1440,height:1100});
    receipts.push('HTTP failure and real target-notice timeout keep compact desktop/mobile warning layout and preserve draft; keyboard retry recovers without POST or settings loss');
    const quickGuide=page.locator('.wizard-panel details'),guideSummary=quickGuide.locator('summary');
    const guidePosts=postCount,guideSources=await page.locator('#source-selection-json').inputValue();
    assert.equal(await quickGuide.evaluate(node=>node.open),false,'Quick guide remains collapsed initially');
    await guideSummary.focus();await page.keyboard.press('Enter');
    assert.equal(await quickGuide.evaluate(node=>node.open),true,'Quick guide opens by keyboard');
    assert.ok(await quickGuide.locator('li').count()>=9,'Quick guide covers setup through recovery');
    for(const [view,width,height] of [['desktop',1440,1100],['mobile',390,844]]){
      await page.setViewportSize({width,height});
      const guideLayout=await quickGuide.evaluate(node=>{const rect=node.getBoundingClientRect();return {right:rect.right,viewport:window.innerWidth,overflow:node.scrollWidth-node.clientWidth,items:Array.from(node.querySelectorAll('li')).map(item=>({size:parseFloat(getComputedStyle(item).fontSize),spacing:getComputedStyle(item).letterSpacing}))};});
      assert.ok(guideLayout.right<=width+1&&guideLayout.overflow<=1,view+' quick guide stays inside its panel '+JSON.stringify(guideLayout));
      assert.ok(guideLayout.items.every(item=>item.size<=16&&['normal','0px'].includes(item.spacing)),view+' quick guide retains normal typography');
      await quickGuide.screenshot({path:path.join(temp,'quick-guide-'+view+'.png')});
    }
    await page.setViewportSize({width:1440,height:1100});await guideSummary.focus();await page.keyboard.press('Space');
    assert.equal(await quickGuide.evaluate(node=>node.open),false,'Quick guide closes by keyboard');
    assert.equal(postCount,guidePosts,'Reading the quick guide never starts or saves anything');
    assert.equal(await page.locator('#source-selection-json').inputValue(),guideSources);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    receipts.push('Actual CGI quick guide is readable on desktop/mobile, keyboard-operable and cannot change settings or start actions');
    await page.locator('#source-selection-panel').evaluate(node=>node.open=true);
    await page.waitForFunction(()=>!document.querySelector('#source-policy').disabled);
    assert.deepEqual(await page.locator('#source-policy option').evaluateAll(options=>options.map(node=>({value:node.value,label:node.textContent}))),[
      {value:'local',label:'Lokale Laufwerke; Netzfreigaben einzeln (empfohlen)'},
      {value:'legacy',label:'Alle eingebundenen Laufwerke und Netzfreigaben'},
    ],'Scope labels are meaningful on a first install; persisted policy values remain unchanged');
    assert.equal(await page.locator('#source-policy').inputValue(),'legacy','Existing missing-key fixture remains legacy; help/labels do not migrate settings');
    assert.doesNotMatch(await page.locator('#source-selection-summary').textContent(),/bisherig/i);
    assert.doesNotMatch(await page.locator('#source-policy-note').textContent(),/Bisheriges Verhalten|Bisherige Grundregel|Bisheriger Umfang/i);
    await checkSourceHelp(page,'desktop');
    receipts.push('Data-source labels describe both policies explicitly; desktop info tooltip is accessible, bounded and cannot alter saved settings');
    const typographyFailures=await sourceTypographyFailures(page);
    if(typographyFailures.length) {
      await page.locator('#source-selection-panel').screenshot({path:path.join(temp,'source-typography-regression.png')});
      const reproduction={status:'failed',reason:'Source typography inherits global host theme',failures:typographyFailures,artifacts:temp};
      fs.writeFileSync(path.join(temp,'source-typography-reproduction.json'),JSON.stringify(reproduction,null,2));console.log(JSON.stringify(reproduction,null,2));
    }
    assert.deepEqual(typographyFailures,[],'Source copy must remain <=14px/normal weight and summaries <=15px/700, with normal letter spacing despite global host-theme rules');
    const paragraphStress=await page.addStyleTag({content:'p, summary {font-size:50px;font-weight:700;letter-spacing:4px;}'});
    assert.deepEqual(await sourceTypographyFailures(page),[],'Source typography also resists a separate late-loaded global element-rule stress case');
    await paragraphStress.evaluate(node=>node.remove());
    receipts.push('Source typography overrides real LoxBerry 4.0.0.15 wide-class inheritance and a separate late-loaded paragraph/summary stress case');
    const technicalDetails=page.locator('#source-technical-details'),technicalList=page.locator('#source-technical-list'),mainSources=page.locator('#source-volume-list');
    assert.equal(await technicalDetails.evaluate(node=>node.open),false,'Technical sources are closed initially');
    assert.ok(await technicalList.locator('.source-volume').count()>=80,'Fixture includes a realistic long system/Docker mount inventory');
    for(const requiredPath of ['/','/media/usb/data','/media/smb/nas','/media/smb/disconnected'])assert.equal(await mainSources.locator('[data-source-path="'+requiredPath+'"]').count(),1,'Important source must remain outside technical disclosure: '+requiredPath);
    assert.equal(await mainSources.locator('[data-source-path*="/overlay2/"]').count(),0,'Unmodified container mounts belong in the technical group');
    const compactSourceDesktop=await page.locator('#source-selection-panel').evaluate(node=>({height:node.getBoundingClientRect().height,mainHeight:node.querySelector('#source-volume-list').getBoundingClientRect().height}));
    assert.ok(compactSourceDesktop.height<900&&compactSourceDesktop.mainHeight<=422,JSON.stringify(compactSourceDesktop));
    const cleanSourceState=await page.locator('#source-selection-json').inputValue();
    await technicalDetails.locator('summary').focus();await page.keyboard.press('Enter');
    assert.equal(await technicalDetails.evaluate(node=>node.open),true);
    const technicalBounds=await technicalList.evaluate(node=>({height:node.getBoundingClientRect().height,scrollHeight:node.scrollHeight,overflow:getComputedStyle(node).overflowY}));
    assert.ok(technicalBounds.height<=322&&technicalBounds.scrollHeight>technicalBounds.height&&['auto','scroll'].includes(technicalBounds.overflow),JSON.stringify(technicalBounds));
    await page.locator('#source-selection-reload').click();await page.waitForFunction(()=>!document.querySelector('#source-selection-reload').disabled);
    assert.equal(await technicalDetails.evaluate(node=>node.open),true,'Inventory refresh must preserve the open technical disclosure');
    assert.equal(await page.locator('#source-selection-json').inputValue(),cleanSourceState,'Opening/refreshing technical rows must not edit configuration');
    const technicalPath=sourceVolumes.find(item=>item.fstype==='overlay').path;
    assert.equal(await technicalList.locator('[data-source-path="'+technicalPath+'"]').isChecked(),true);
    // A real click intentionally moves this row out of the technical group;
    // uncheck() would keep resolving the obsolete group-scoped locator.
    await technicalList.locator('[data-source-path="'+technicalPath+'"]').click();
    assert.equal(await mainSources.locator('[data-source-path="'+technicalPath+'"]').isChecked(),false,'A conscious technical override moves into the primary list');
    assert.equal(await technicalDetails.evaluate(node=>node.open),true,'Editing a technical source must preserve disclosure state');
    await mainSources.locator('[data-source-reset="'+technicalPath+'"]').click();
    assert.equal(await technicalList.locator('[data-source-path="'+technicalPath+'"]').isChecked(),true,'Reset restores the inherited selection and technical grouping');
    assert.equal(await page.locator('#source-selection-json').inputValue(),cleanSourceState);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    await technicalDetails.locator('summary').focus();await page.keyboard.press('Space');
    assert.equal(await technicalDetails.evaluate(node=>node.open),false);
    receipts.push('Large mount inventories stay compact; technical disclosure is keyboard-operable, bounded and state-preserving, while important and deliberately overridden sources remain primary');
    await page.locator('.overview-item .overview-value').first().waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--hostbackup-legacy-css').trim()),'');
    for(const assetUrl of Object.values(assetUrls))assert.ok(assetRequests.includes(assetUrl),'Fresh fingerprinted asset must be loaded: '+assetUrl);
    assert.equal(assetRequests.filter(value=>value==='/assets/style.css').length,1,'Updated CGI must not request the obsolete URL');
    receipts.push('Real CGI head fingerprints CSS/JS by content and bypasses a primed old stylesheet cache');
    const overviewCards=page.locator('#overview-values .overview-item');
    assert.equal(await overviewCards.count(),4);
    const desktopLayout=await page.locator('#overview-values').evaluate(node=>({display:getComputedStyle(node).display,columns:getComputedStyle(node).gridTemplateColumns.split(' ').length,cards:Array.from(node.children).map(card=>{const label=card.querySelector('.overview-label'),value=card.querySelector('.overview-value');return {gap:value.getBoundingClientRect().top-label.getBoundingClientRect().bottom,text:card.textContent,background:getComputedStyle(card).backgroundColor};})}));
    assert.equal(desktopLayout.display,'grid');assert.equal(desktopLayout.columns,4);
    assert.ok(desktopLayout.cards.every(card=>card.gap>=4.5),JSON.stringify(desktopLayout));
    assert.ok(desktopLayout.cards.every(card=>card.background==='rgb(255, 255, 255)'));
    assert.equal(desktopLayout.cards[0].text,'Letztes erfolgreiches Backup: '+overviewFinishedAt);
    assert.ok(desktopLayout.cards.some(card=>card.text==='Aktueller Vorgang: Backup'));
    assert.ok(desktopLayout.cards.some(card=>card.text==='Freier Speicher am Ziel: 19.53 GiB'));
    for(const id of ['operational-overview','task-monitor'])assert.equal(await page.locator('#'+id+' > .panel-content').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 255, 255)');
    const disclosure=page.locator('#overview-details'), summary=disclosure.locator('summary');
    assert.equal(await disclosure.evaluate(node=>node.open),false);
    assert.equal(await page.locator('[data-load-action="backup-preview"]').isVisible(),false);
    assert.ok((await page.locator('#operational-overview').boundingBox()).height<250,'Closed desktop overview stays compact');
    await page.locator('#operational-overview').screenshot({path:path.join(temp,'overview-desktop.png')});
    await summary.focus();await page.keyboard.press('Enter');
    await visible(page,'#overview-detail-values');
    assert.match(await page.locator('#overview-detail-values').textContent(),new RegExp(overviewBackupId));
    assert.ok((await page.locator('#overview-detail-values').textContent()).includes('Backup-Ziel: '+overviewTarget));
    assert.ok((await page.locator('#overview-detail-values').textContent()).includes('Vorgangsdatei: '+task));
    assert.equal(await page.locator('[data-load-action="backup-preview"]').isVisible(),true);
    await page.locator('#operational-overview').screenshot({path:path.join(temp,'overview-expanded.png')});
    overviewIssues=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await visible(page,'#overview-last-failure');await visible(page,'#recover-services-form');
    assert.equal(await disclosure.evaluate(node=>node.open),true,'Polling preserves the open disclosure');
    await summary.focus();await page.keyboard.press('Space');
    assert.equal(await disclosure.evaluate(node=>node.open),false);
    assert.match(await page.locator('#overview-last-failure').innerText(),/Letzter protokollierter Fehler: backup-old-failure.log/);
    assert.equal(await page.locator('#recover-services-form').isVisible(),true,'Recovery action must not be hidden in details');
    overviewMissingRecovery=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#recover-services-form').waitFor({state:'hidden'});
    assert.match(await page.locator('#overview-last-failure').innerText(),/Nicht wieder gestartet; im Log dokumentiert/);
    assert.match(await page.locator('#overview-last-failure').innerText(),/Diese veralteten Einträge blockieren keine weiteren Vorgänge/);
    overviewMissingRecovery=false;
    overviewIssues=false;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#overview-last-failure').waitFor({state:'hidden'});
    assert.equal(await disclosure.evaluate(node=>node.open),false,'Polling preserves the closed disclosure');
    assert.equal(reportRequests,0,'Opening details must not start expensive checks');
    await page.setViewportSize({width:900,height:1100});
    assert.equal(await page.locator('#overview-values').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length),2);
    await page.setViewportSize({width:1440,height:1100});
    await page.evaluate(()=>{for(const sheet of document.styleSheets)sheet.disabled=true;});
    assert.match(await overviewCards.first().innerText(),/Letztes erfolgreiches Backup: 2026-09-01T02:07:27/);
    await page.evaluate(()=>{for(const sheet of document.styleSheets)sheet.disabled=false;});
    receipts.push('Compact overview has four primary values, keyboard-accessible details and complete IDs/paths; polling preserves disclosure state');
    receipts.push('Last failure and pending service recovery remain visible with details closed; expanding never runs checks');
    assert.equal(await page.locator('#task-history').inputValue(),task);receipts.push('Running task discovered without URL');
    assert.equal(await page.locator('#backup-list-body .backup-extra-actions').count(),3,'Real CGI fixture includes two directory backups and one repository backup');
    const extraActions=page.locator(backupRow+' .backup-extra-actions');await extraActions.evaluate(node=>node.open=true);
    const actionTopics=[['inspect-backup',[/Manifest/,/keine Prüfsummen/]],['verify-backup',[/SHA-256/,/Vergleichsbasis/,/Restore-Test/]],['verification-report',[/keine neue Prüfung/,/JSON/]],['recovery-sheet',[/keinen Restore/,/Bootloader/]],['protect-backup',[/ausserhalb/,/Datenträger/]]];
    for(const [action,topics] of actionTopics){
      await checkActionHelp(page,action+'-fixture-ok','desktop',topics,action==='verify-backup');
      const submit=page.locator(backupRow+' form:has([name="action"][value="'+action+'"]) button[type="submit"]');
      assert.equal(await submit.isVisible(),true);assert.equal(await submit.isEnabled(),true,'Actual action remains enabled next to help: '+action);
      assert.equal(await page.locator('.info-button[aria-describedby="help-'+action+'-fixture-second"]').count(),1,'Second backup has independently associated contextual help: '+action);
    }
    assert.equal(await page.locator(backupRow+' .restore-test-record').evaluate(node=>node.open),false);
    await checkActionHelp(page,'record-restore-test-fixture-ok','desktop',[/kein Restore gestartet/,/persönliche/]);
    assert.equal(await page.locator(backupRow+' .restore-test-record').evaluate(node=>node.open),false,'Summary info does not open the restore-test form');
    const maintenance=page.locator('.maintenance-card');await maintenance.evaluate(node=>node.open=true);
    await checkActionHelp(page,'integrity-enabled','desktop',[/Standard: aus/,/Vergleichsbasis/]);await maintenance.evaluate(node=>node.open=false);
    await disclosure.evaluate(node=>node.open=true);await checkActionHelp(page,'backup-preview','desktop',[/gespeicherten Einstellungen/,/kein Backup/]);await disclosure.evaluate(node=>node.open=false);
    const helpIds=await page.locator('.info-bubble[id]').evaluateAll(nodes=>nodes.map(node=>node.id));assert.equal(new Set(helpIds).size,helpIds.length,'Context help IDs are unique across actual page and dynamically rendered backup rows');
    receipts.push('Actual CGI backup-action help and overview/maintenance help explain scope without POST, report requests, dirty changes or disclosure/label toggles; adjacent actions stay reachable');
    taskPhase='retention';
    await page.waitForFunction(()=>document.querySelector('#task-heartbeat').textContent.includes('Aufbewahrung prüfen und alte Backups bereinigen'));
    assert.match(await page.locator('#task-state').textContent(),/läuft/);
    receipts.push('Retention displays its own readable phase and remains running until backend completion');
    await page.locator('#source-selection-panel').evaluate(node=>node.open=true);
    await page.waitForFunction(()=>!document.querySelector('#source-policy').disabled);
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Loading data sources must not mark saved settings dirty');
    assert.equal(await page.locator('#source-policy').inputValue(),'legacy');
    const nasSource=page.locator('[data-source-path="/media/smb/nas"]'),usbSource=page.locator('[data-source-path="/media/usb/data"]');
    assert.equal(await nasSource.isChecked(),true);assert.equal(await usbSource.isChecked(),true);
    assert.equal(await page.locator('[data-source-path="/media/smb/disconnected"]').isChecked(),true);
    assert.equal(await page.locator('[data-source-path="/fixture/backup"]').isEnabled(),false);
    await page.locator('#source-policy').selectOption('local');await visible(page,'#settings-change-popup');
    assert.match(await page.locator('#settings-change-list').textContent(),/Lokale Laufwerke; Netzfreigaben einzeln/);
    assert.doesNotMatch(await page.locator('#source-selection-summary').textContent(),/bisherig/i);
    assert.doesNotMatch(await page.locator('#settings-change-list').textContent(),/Bisherige Grundregel|Bisheriges Verhalten/i);
    assert.equal(await nasSource.isChecked(),false);assert.equal(await usbSource.isChecked(),true,'Recommended policy must preserve local USB data');
    assert.equal(await page.locator('[data-source-path="/media/usb"]').isChecked(),false,'Autofs container remains excluded');assert.equal(await page.locator('[data-source-path="/media/usb/network"]').isChecked(),false,'Nested network sibling must not follow local USB');
    await page.locator('#source-policy').selectOption('legacy');assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true','Reverting policy restores the exact clean baseline');
    await nasSource.uncheck();await visible(page,'#settings-change-popup');
    assert.match(await page.locator('#settings-change-list').textContent(),/Alle eingebundenen Laufwerke und Netzfreigaben/);
    assert.doesNotMatch(await page.locator('#settings-change-list').textContent(),/Bisherige Grundregel|Bisheriges Verhalten/i);
    const sourceDraft=await page.locator('#source-selection-json').inputValue();
    await page.locator('#source-selection-reload').click();await page.waitForFunction(()=>!document.querySelector('#source-selection-reload').disabled);
    assert.equal(await page.locator('#source-selection-json').inputValue(),sourceDraft,'Reload must not replace draft with saved server selection');
    failSources=true;await page.locator('#source-selection-reload').click();await page.waitForFunction(()=>document.querySelector('#source-selection-notices').textContent.includes('nicht geladen'));
    assert.equal(await nasSource.isChecked(),false);assert.equal(await page.locator('#source-selection-json').inputValue(),sourceDraft);failSources=false;
    receipts.push('Source selection preserves legacy behavior, excludes networks only after explicit policy change, retains USB and unmounted overrides, and survives refresh failures');
    await page.locator('#source-selection-panel').screenshot({path:path.join(temp,'source-selection-desktop.png')});
    assert.equal(await page.locator('.source-volume > label').first().evaluate(node=>getComputedStyle(node).flexDirection),'row');
    await page.locator('[name="metadata_mode"][value="network-compatible"]').check();await visible(page,'#settings-change-popup');
    const postBefore=postCount;await page.locator('.topbar-actions button[type="submit"]').click();assert.equal(postCount,postBefore);assert.match(await page.locator('#action-feedback').textContent(),/Zuerst Änderungen speichern/);receipts.push('Dirty profile blocks backup until explicitly saved');
    await page.locator('#backup-root-input').fill('/fixture/edited');
    await page.locator('.stop-target-panel').evaluate(node=>node.open=true);await page.locator('[name="stop_targets"]').uncheck();
    await page.locator('#settings-change-toggle').click();assert.match(await page.locator('#settings-change-list').textContent(),/Zu stoppende Dienste/);
    await page.locator('#settings-change-popup button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Simulierter Speicherfehler'));
    assert.equal(await nasSource.isChecked(),false);assert.equal(lastSavedSources.overrides['/media/smb/nas'],false);assert.equal(lastSavedSources.overrides['/media/smb/disconnected'],true);assert.equal(lastSavedSources.policy,'legacy');
    assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/edited');assert.equal(await page.locator('[name="stop_targets"]').isChecked(),false);assert.equal(await page.locator('[name="metadata_mode"][value="network-compatible"]').isChecked(),true);receipts.push('Failed AJAX save preserves text/radio/asynchronously loaded checkbox edits');
    const htmlBefore=htmlCount;taskFinished=true;
    await page.locator('#task-log').evaluate(node=>{node.scrollTop=100;node.scrollLeft=120;node.dispatchEvent(new Event('scroll'));});
    const scrollBefore=await page.locator('#task-log').evaluate(node=>({top:node.scrollTop,left:node.scrollLeft,wrap:getComputedStyle(node).whiteSpace,width:node.clientWidth,scrollWidth:node.scrollWidth}));
    assert.equal(scrollBefore.wrap,'pre');assert.ok(scrollBefore.scrollWidth>scrollBefore.width);assert.ok(scrollBefore.left>0);
    await page.waitForFunction(()=>document.querySelector('#task-state').textContent.includes('abgeschlossen'),{},{timeout:15000});
    assert.equal(htmlCount,htmlBefore);assert.equal(await page.locator('#backup-root-input').inputValue(),'/fixture/edited');
    const scrollAfter=await page.locator('#task-log').evaluate(node=>({top:node.scrollTop,left:node.scrollLeft}));assert.equal(scrollAfter.top,scrollBefore.top);assert.equal(scrollAfter.left,scrollBefore.left);receipts.push('Task completion preserves draft and both log scroll axes; no navigation');
    failSave=false;const tokenBefore=tokenNumber;await page.locator('#settings-change-popup button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Einstellungen gespeichert'));
    assert.ok(tokenNumber>tokenBefore);assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');receipts.push('Every POST uses refreshed CSRF token; successful save establishes clean baseline');
    tokenDelay=350;saveDelay=500;await page.locator('#backup-root-input').fill('/fixture/B');
    await page.locator('#settings-change-popup button[type="submit"]').click();
    await page.locator('#backup-root-input').fill('/fixture/C');
    await page.waitForRequest(request=>request.method()==='POST'&&request.url().includes('save-config'));
    await page.locator('#backup-root-input').fill('/fixture/B');
    await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Währenddessen geänderte'));
    assert.equal(lastSavedPath,'/fixture/C');assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'false');receipts.push('Delayed CSRF / in-flight edits use exact submitted baseline, never false clean');
    tokenDelay=0;saveDelay=0;await page.locator('#settings-change-popup button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Einstellungen gespeichert'));
    repositoryState.key_confirmed=false;
    await page.locator('[name="metadata_mode"][value="portable-archive"]').check();
    await openRepositoryByKeyboard(page);
    await page.locator('#repository-status-refresh').click();await page.waitForFunction(()=>document.querySelector('#repository-status').textContent.includes('Jetzt ausserhalb'));
    const portablePosts=postCount;await page.locator('#settings-change-popup button[type="submit"]').click();assert.equal(postCount,portablePosts);assert.match(await page.locator('#action-feedback').textContent(),/bestätigte Aufbewahrung/);
    assert.equal(await page.locator('[name="backup_mode"][value="snapshot"]').isChecked(),true,'Blocked portable choice is not silently switched to full');
    repositoryState.key_confirmed=true;await page.locator('#repository-status-refresh').click();await page.waitForFunction(()=>document.querySelector('#repository-status').textContent.includes('Aufbewahrung der Wiederherstellungsdatei bestätigt'));
    await page.locator('[name="create_export_after_backup"]').check();await page.locator('#settings-change-popup button[type="submit"]').click();assert.equal(postCount,portablePosts);assert.match(await page.locator('#action-feedback').textContent(),/tar.gz-Export ausdrücklich deaktivieren/);
    assert.equal(await page.locator('[name="create_export_after_backup"]').isChecked(),true,'Incompatible export stays visible until user explicitly changes it');
    await page.locator('[name="create_export_after_backup"]').uncheck();
    await page.locator('#backup-root-input').fill('/fixture/unregistered-repository');await page.locator('#settings-change-popup button[type="submit"]').click();assert.equal(postCount,portablePosts);assert.match(await page.locator('#action-feedback').textContent(),/gespeicherten Backup-Ziel/);
    await page.locator('#backup-root-input').fill('/fixture/B');
    await page.locator('#portable-repository-panel > summary').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#portable-repository-panel').evaluate(node=>node.open),false);
    await page.locator('#settings-change-popup button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Einstellungen gespeichert'));assert.equal(postCount,portablePosts+1);
    assert.equal(await page.locator('[name="metadata_mode"][value="portable-archive"]').isChecked(),true);assert.equal(await page.locator('[name="backup_mode"][value="snapshot"]').isChecked(),true);
    await page.waitForFunction(()=>document.querySelector('#repository-status').textContent.includes('Aufbewahrung der Wiederherstellungsdatei bestätigt'));
    const previousKeep=await page.locator('[name="keep_backups"]').inputValue();await page.locator('[name="keep_backups"]').fill(String(Number(previousKeep)+1));
    const repeatedSave=page.waitForResponse(response=>response.request().method()==='POST'&&response.url().includes('action=save-config'));
    await page.locator('#settings-change-popup button[type="submit"]').click();await repeatedSave;await page.waitForFunction(()=>document.querySelector('#settings-change-popup').getAttribute('aria-hidden')==='true');assert.equal(postCount,portablePosts+2,'Ready portable settings save repeatedly without opening setup');
    assert.equal(await page.locator('#portable-repository-panel').evaluate(node=>node.open),false);
    await page.locator('[name="keep_backups"]').fill(previousKeep);
    receipts.push('Portable snapshot requires saved-target repository and confirmed key; export and target mismatches block without auto-switch; ready configuration saves');
    await page.locator('[name="metadata_mode"][value="network-compatible"]').check();
    const incompatiblePosts=postCount;
    await page.locator('[name="schedule_enabled"]').check();await page.locator('[name="schedule_mode"][value="weekly"]').check();await page.locator('[data-schedule-panel="weekly"]').evaluate(node=>node.open=true);await page.locator('[name="schedule_weekdays"][value="1"]').uncheck();await page.locator('#settings-change-popup button[type="submit"]').click();assert.equal(postCount,incompatiblePosts);assert.match(await page.locator('#action-feedback').textContent(),/Wochentag/);
    await page.locator('[name="schedule_enabled"]').uncheck();await page.locator('#settings-change-popup button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#action-feedback').textContent.includes('Einstellungen gespeichert'));receipts.push('Empty weekly schedule rejected before POST');
    failBackupMetadata=true;await page.locator('.topbar-actions button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('CIFS erzwingt feste Rechte'));
    assert.match(await page.locator('#operation-result').textContent(),/0:0 640/);assert.match(await page.locator('#operation-result').textContent(),/1000:1000 666/);assert.match(await page.locator('#operation-result').textContent(),/Offline/);
    assert.equal(await page.locator('#operation-result img').count(),0);assert.equal(await page.evaluate(()=>window.unsafeProbe),undefined);assert.equal(await page.locator('.preflight-confirm').count(),0);
    assert.equal(await page.locator('#operation-result .metadata-probe-check').first().evaluate(node=>node.open),true);failBackupMetadata=false;
    await page.locator('#operation-result').screenshot({path:path.join(temp,'metadata-diagnostics-desktop.png')});
    const profilePosts=postCount;await page.locator('[data-archive-profile-draft]').click();await visible(page,'#settings-change-popup');
    assert.equal(postCount,profilePosts,'Profile assistance must not save or start anything');
    assert.equal(await page.locator('[name="metadata_mode"][value="portable-archive"]').isChecked(),true);assert.equal(await page.locator('[name="backup_mode"][value="full"]').isChecked(),true);
    assert.match(await page.locator('#action-feedback').textContent(),/noch nicht gespeichert/);
    await page.locator('[name="metadata_mode"][value="network-compatible"]').check();await page.locator('[name="backup_mode"][value="snapshot"]').check();
    assert.equal(await page.locator('#settings-change-popup').getAttribute('aria-hidden'),'true');
    receipts.push('Blocked metadata preflight exposes exact failed check, expected/actual values, rsync error and profile advice safely without warning override');
    await page.locator(backupRow+' .backup-extra-actions').evaluate(node=>node.open=true);
    await page.locator(backupRow+' form:has([name="action"][value="verification-report"]) button[type="submit"]').click();await visible(page,'#verification-download');assert.match(await page.locator('#operation-result').textContent(),/Dateien stimmen/);
    const downloadEvent=page.waitForEvent('download');await page.locator('#verification-download').click();const downloaded=await downloadEvent;
    assert.equal(downloaded.suggestedFilename(),'fixture-ok-verification.json');await downloaded.saveAs(path.join(temp,'verification-report.json'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(temp,'verification-report.json'),'utf8')),verificationReport);receipts.push('Verification JSON report renders and downloads identical content');
    await page.locator(backupRow+' .restore-test-record').evaluate(node=>node.open=true);
    await page.locator(backupRow+' .restore-test-form [name="result"]').selectOption('passed');await page.locator(backupRow+' .restore-test-form [name="tested_at"]').fill('2026-09-12T10:30');await page.locator(backupRow+' .restore-test-form [name="note"]').fill('Rescue-Test in separater Testumgebung; eigene Beobachtung.');
    await page.locator(backupRow+' .restore-test-form button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('Persönlich dokumentierter Restore-Test: Erfolgreich'));
    assert.match(await page.locator('#operation-result').textContent(),/Vom Plugin nicht überprüft/);assert.match(await page.locator('#operation-result').textContent(),/Rescue-Test in separater/);assert.match(await page.locator('#operation-result').textContent(),/keine Restore-Freigaben/);
    await page.locator(backupRow+' .backup-extra-actions').evaluate(node=>node.open=true);
    await page.locator(backupRow+' form:has([name="action"][value="verification-report"]) button[type="submit"]').click();await visible(page,'#verification-download');assert.match(await page.locator('#operation-result').textContent(),/Persönlich dokumentierter Restore-Test: Erfolgreich/);receipts.push('External restore test recorded with UTC date and displayed only as manual evidence');
    await summary.click();await page.locator('[data-load-action="backup-preview"]').click();await page.waitForFunction(()=>document.querySelector('#operation-result').textContent.includes('vollständige Basiskopie'));
    assert.match(await page.locator('#operation-result .metadata-probe').textContent(),/CIFS erzwingt feste Rechte/);
    await summary.click();await page.locator('#operation-result').waitFor({state:'hidden'});assert.equal(await page.locator('#operation-result').isVisible(),false,'Closing details hides the complete loaded report');
    assert.equal(await page.locator('#operation-result-toggle').isVisible(),true,'Closed report remains explicitly reopenable');
    await page.screenshot({path:path.join(temp,'desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await checkSourceHelp(page,'mobile');
    receipts.push('Long data-source help stays within mobile viewport, supports keyboard scrolling and does not change selection or dirty state');
    await page.locator(backupRow+' .backup-extra-actions').evaluate(node=>node.open=true);
    await checkActionHelp(page,'verify-backup-fixture-ok','mobile',[/SHA-256/,/Restore-Test/],true);
    await checkActionHelp(page,'record-restore-test-fixture-ok','mobile',[/kein Restore gestartet/]);
    await page.locator('.maintenance-card').evaluate(node=>node.open=true);await checkActionHelp(page,'integrity-enabled','mobile');await page.locator('.maintenance-card').evaluate(node=>node.open=false);
    receipts.push('Real lazily rendered action tooltips stay in the mobile viewport without toggling forms, settings or disclosure state');
    assert.deepEqual(await sourceTypographyFailures(page),[],'Real mobile wide-class rules must not resize or space source copy');
    const compactSourceMobile=await page.locator('#source-selection-panel').evaluate(node=>({height:node.getBoundingClientRect().height,mainHeight:node.querySelector('#source-volume-list').getBoundingClientRect().height,technicalOpen:node.querySelector('#source-technical-details').open}));
    assert.ok(compactSourceMobile.height<1450&&compactSourceMobile.mainHeight<=422&&!compactSourceMobile.technicalOpen,JSON.stringify(compactSourceMobile));
    await page.locator('#source-selection-panel').screenshot({path:path.join(temp,'source-selection-mobile.png')});
    // Closed details may retain stale desktop layout boxes after resizing in
    // Chromium. Check rendered elements, then open and check the technical rows
    // too, so hidden layout caching cannot disguise actual mobile overflow.
    const sourceMobileOverflow=()=>page.locator('#source-selection-panel').evaluate(node=>{const right=node.getBoundingClientRect().right;return Array.from(node.querySelectorAll('select,label,strong,small')).filter(item=>item.checkVisibility()).map(item=>({tag:item.tagName,text:item.textContent.slice(0,90),right:item.getBoundingClientRect().right,panelRight:right})).filter(item=>item.right>right+1);});
    assert.deepEqual(await sourceMobileOverflow(),[], 'Visible source controls and descriptions stay inside their mobile panel');
    const mobileSourceState=await page.locator('#source-selection-json').inputValue(),mobileSourcePosts=postCount;
    await technicalDetails.locator('summary').focus();await page.keyboard.press('Enter');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await technicalDetails.evaluate(node=>node.open),true);
    assert.deepEqual(await sourceMobileOverflow(),[], 'Expanded technical source controls and descriptions stay inside their mobile panel');
    await page.locator('#source-selection-panel').screenshot({path:path.join(temp,'source-selection-mobile-expanded.png')});
    await technicalDetails.locator('summary').focus();await page.keyboard.press('Space');
    assert.equal(await technicalDetails.evaluate(node=>node.open),false);assert.equal(await page.locator('#source-selection-json').inputValue(),mobileSourceState);assert.equal(postCount,mobileSourcePosts);
    await page.locator('#operational-overview').scrollIntoViewIfNeeded();
    const mobileOverview=await page.locator('#overview-values').evaluate(node=>({columns:getComputedStyle(node).gridTemplateColumns.split(' ').length,cards:Array.from(node.children).map(card=>{const title=card.querySelector('.overview-label').getBoundingClientRect(),value=card.querySelector('.overview-value').getBoundingClientRect();return {gap:value.top-title.bottom,right:card.getBoundingClientRect().right};})}));
    assert.equal(mobileOverview.columns,1);assert.ok(mobileOverview.cards.every(card=>card.gap>=4.5&&card.right<=392),JSON.stringify(mobileOverview));
    await page.locator('#operational-overview').screenshot({path:path.join(temp,'overview-mobile.png')});
    await summary.click();
    assert.ok(await page.locator('#overview-detail-values').evaluate(node=>Array.from(node.children).every(child=>child.getBoundingClientRect().right<=392)));
    await page.locator('#operational-overview').screenshot({path:path.join(temp,'overview-mobile-expanded.png')});
    receipts.push('Responsive overview has four/two/one columns; expanded mobile details keep full long backup paths inside the viewport');
    await page.locator(backupRow+' .backup-extra-actions').evaluate(node=>node.open=true);
    const mobileActionButton=page.locator('.info-button[aria-describedby="help-inspect-backup-fixture-ok"]');
    await mobileActionButton.click();
    const tip=await page.locator('#help-inspect-backup-fixture-ok').boundingBox();assert.ok(tip.x>=0&&tip.x+tip.width<=392);
    assert.equal(await page.locator('#backup-list-body td').first().evaluate(node=>getComputedStyle(node,'::before').content),'"ID"');
    const overflow=await page.evaluate(()=>({width:window.innerWidth,scroll:document.documentElement.scrollWidth,nodes:Array.from(document.querySelectorAll('body *')).filter(node=>{const r=node.getBoundingClientRect();return r.right>window.innerWidth+2&&r.width>0&&getComputedStyle(node).position!=='absolute';}).slice(0,12).map(node=>({tag:node.tagName,id:node.id,cls:node.className,width:node.getBoundingClientRect().width,right:node.getBoundingClientRect().right}))}));
    assert.ok(overflow.scroll<=overflow.width+2,JSON.stringify(overflow));
    await page.screenshot({path:path.join(temp,'mobile.png'),fullPage:true});receipts.push('Mobile labels, delegated tooltip inside viewport and no page overflow');
    await page.keyboard.press('Escape');assert.equal(await mobileActionButton.getAttribute('aria-expanded'),'false');
    await page.close();
    await checkResultPanels(browser,base);
    await checkActionWiring(browser,base);
    await checkStopTargets(browser,base);
    await checkMaintenance(browser,base);
    await checkRuntimeLogs(browser,base);
    await checkContainerIssues(browser,base);
    await checkFailureAcknowledgement(browser,base);
    await checkBackupProgress(browser,base);
    await checkIntegrityProgress(browser,base);
    await checkIntegrityReport(browser,base);
    await checkReportDeletion(browser,base);
    await checkListExperience(browser,base);
    await checkDestinationNavigation(browser,base);
    await checkWatchdogPreflight(browser,base);
    await checkDockerPreflight(browser,base);
    assert.deepEqual(errors,[]);
    const result={status:'passed',tests:receipts,artifacts:temp,renderer:'actual CGI with mocked backend; read-only mount discovery',browser:await browser.version()};
    fs.writeFileSync(path.join(temp,'receipt.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
