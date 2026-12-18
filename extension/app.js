import {openOneDrive,oneDriveButton} from './lib/onedrive-ui.js';
import {bindUpdateUI} from './lib/update-ui.js';
import {profileRows,editAccountRows,deleteAccounts,deleteAccountFolder} from './lib/account-ops.js';
import {CliWorkspace} from './lib/cli-ui.js';
import {AccountGrid} from './lib/grid.js';
import {renderFolderList,fillFolderSelect,folderDialog} from './lib/folder-ui.js';
import {normalizeProfile,parseConfig,mergeProfiles,MAX_BYTES,patternsFor} from './lib/model.js';
import {settingsGet,personalGet,readSource,readList,writeList,writeConfig,configText,createTeamFile,sourceRef,secureSourceRef,validateTeamFile,provisionSource,unlockSource,changeVaultPassword,encryptedExport,decodeImport} from './lib/sources.js';
import {MAX_VAULT_BYTES,inspectVaultText} from './lib/vault-crypto.js';
import {withVaultAccess,lockVaults} from './lib/vault-session.js';
import {handleGet,handleSet,handleEntryGet} from './lib/db.js';
import {requestFileAccess} from './lib/file-access.js';
import {onboardingState,onboardingStep,finishOnboarding,finishCliOnboarding} from './lib/onboarding.js';
import {normalizeAppearance,applyAppearance,ACCENT_PRESETS,appearanceGet,appearancePatch,appearanceScope,prepareBackground} from './lib/appearance.js';
import {icon} from './lib/icons.js';
import {parseBulkColumns,appendBulkProfiles,columnRows} from './lib/bulk.js';
const $=id=>document.getElementById(id);
for(const el of document.querySelectorAll('[data-icon]'))el.replaceChildren(icon(el.dataset.icon));
for(const el of document.querySelectorAll('.wordmark,.version'))el.textContent='OCI Companion · '+chrome.runtime.getManifest().version;
bindUpdateUI();
let workspaceMode='accounts',workspaceTransition=0,workspaceSwitching=false,pendingFolders=[],folderExpansion=new Map();
let checkedAccounts=new Set(),checkedRevision=null,deletingAccounts=false;
let sourceSnapshot=null,editBase=null,deleteBase=null,pendingBase=null,draftHandle=null,savingAccount=false,storageApplying=false,sourceSwitching=false,loadVersion=0,sourceReading=0;
let profiles=[],filtered=[],selectedId=null,sourceSettings,sourceLabel='',editing=null,pending=null,launching=false,job=null;
let vaultBusy=false,vaultLocking=false,vaultPendingLocks=0,vaultGeneration=0,gateIdentity='',importText=null;
let appearance=normalizeAppearance(),themeScope='local',themeRefreshId=0,backgroundGeneration=0,backgroundBusy=false,revealed=new Set(),toastTimer,messageTimer;
let sourceError=null,accessEntry=null,accessBusy=false,automaticAccessTried=false,filePickerBlocked=false;
const selected=()=>profiles.find(p=>p.id===selectedId);
function toast(text){clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,2400);}
function message(text,error=false){clearTimeout(messageTimer);$('message').textContent=text;$('message').classList.toggle('error',error);$('message').hidden=!text;if(text)messageTimer=setTimeout(()=>$('message').hidden=true,7000);}
function settingsMessage(text,error=false){$('settings-message').textContent=text;$('settings-message').hidden=!text;$('settings-message').classList.toggle('error',error);}
function guard(fn,settings=false){return async(...args)=>{try{await fn(...args);}catch(e){if(e.name==='AbortError')return;(settings?settingsMessage:message)(e.message||'작업을 완료하지 못했습니다.',true);}};}
function resetSecrets(){revealed.clear();for(const b of document.querySelectorAll('[data-reveal]')){b.setAttribute('aria-pressed','false');b.replaceChildren(icon('Eye'));}}
function canEdit(){return !sourceSwitching&&!vaultBusy&&!sourceError&&!!sourceSnapshot&&sourceSnapshot.writable===true;}
function canRequestEdit(){return !sourceSwitching&&!vaultBusy&&!sourceError&&(canEdit()||!!(sourceSnapshot&&sourceSettings?.mode==='file'&&sourceSnapshot.transport!=='onedrive'));}
const isVaultGate=e=>['VAULT_LOCKED','VAULT_CREATE','VAULT_MIGRATE','VAULT_UNLOCK'].includes(e?.code);
function clearDetails(){for(const id of ['account-breadcrumb','delete-name','delete-scope','detail-title','detail-subtitle','username','password','bypassCode','detail-domain','detail-name','detail-source','job-status']){$(id).textContent='';$(id).removeAttribute('title');}}
function scrubSensitive({accountOnly=false}={}){
 vaultGeneration++;loadVersion++;checkedAccounts.clear();checkedRevision=null;profiles=[];filtered=[];selectedId=null;sourceSnapshot=null;job=null;editing=null;editBase=null;deleteBase=null;pending=null;pendingBase=null;pendingFolders=[];bulkGrid?.clear();bulkDraft=null;bulkSource=null;bulkEditBase=null;bulkEditIds=[];importText=null;
 resetSecrets();clearDetails();$('accounts').replaceChildren();$('p-folder').replaceChildren();$('bulk-folder-options').replaceChildren();if(!accountOnly)$('search').value='';$('more-menu').hidden=true;
 for(const id of ['account-form','bulk-form','vault-password-form'])$(id).reset();
 for(const id of ['vault-password','vault-confirm','import-password'])$(id).value='';$('bulk-rows').replaceChildren();$('import-preview').textContent='';$('import-file').value='';$('import-confirm').disabled=true;
 for(const id of ['edit-dialog','bulk-dialog','delete-dialog',...(!accountOnly||workspaceMode==='accounts'?['settings-dialog']:[])]){const d=$(id);d.returnValue='';if(d.open)d.close();}
 for(const d of document.querySelectorAll('.folder-dialog')){if(!accountOnly||d.dataset.sourceTarget!=='cli'){d.close();d.remove();}}
 $('account-selection').hidden=true;$('accounts-select-all').checked=false;$('accounts-select-all').indeterminate=false;$('delete-items').replaceChildren();$('detail-content').hidden=true;$('job').hidden=true;if(!accountOnly){$('message').hidden=true;$('toast').hidden=true;}
}
function vaultControls(){for(const id of ['vault-password','vault-confirm','vault-unlock'])$(id).disabled=vaultBusy||vaultLocking||vaultPendingLocks>0;}
function renderVaultGate(){
 vaultControls();const e=sourceError,show=isVaultGate(e)&&!vaultLocking;$('vault-form').hidden=!show;if(workspaceMode==='accounts')$('search').disabled=!!sourceError||!sourceSnapshot;
 $('lock-vault').disabled=false;
 if(!show){gateIdentity='';return;}
 const id=JSON.stringify([sourceSettings?.mode,e.target,e.code,e.revision,e.connection]);
 if(gateIdentity===id)return;gateIdentity=id;$('vault-form').reset();$('vault-error').textContent='';
 const setup=['VAULT_CREATE','VAULT_MIGRATE'].includes(e.code),team=(e.target||sourceSettings?.mode)==='file';
 $('vault-title').textContent=(team?'팀':'개인')+' 금고 '+(setup?(e.code==='VAULT_MIGRATE'?'암호화':'만들기'):'잠금 해제');
 $('vault-note').textContent=setup?(e.code==='VAULT_MIGRATE'?(team?'선택한 팀 파일을 암호화 형식으로 바꿉니다. 팀원 모두 2.0 이상으로 업데이트해야 합니다.':(sourceSettings?.mode==='file'?'팀 금고를 열기 전에 남아 있는 개인 목록부터 암호화합니다.':'기존 목록을 암호화한 뒤 검증하고, 기존 평문 저장값을 정리합니다.')):(team?'팀원과 사용할 금고 암호를 설정하세요. 암호는 파일과 별도로 공유해 주세요.':'이 브라우저의 개인 목록을 보호할 암호를 설정하세요.')):'이 금고의 암호를 입력하세요.';
 $('vault-password-label').textContent=setup?'새 금고 암호':'금고 암호';$('vault-password').minLength=setup?12:0;$('vault-confirm-label').hidden=!setup;$('vault-confirm').required=setup;
 $('vault-unlock').replaceChildren(document.createTextNode(setup?'암호화하여 저장':'잠금 해제'));const k=document.createElement('kbd');k.textContent='Enter';$('vault-unlock').append(k);
 $('vault-footnote').textContent=setup?'12자 이상으로 설정하세요. 분실한 암호는 복구할 수 없습니다.':'해제 후 14시간 유지 · 재시작·수동/기기 잠금 시 다시 인증';
 if(workspaceMode==='accounts'&&!document.querySelector('dialog[open]')&&!vaultBusy)$('vault-password').focus({preventScroll:true});
}
async function lockNow(){
 if(vaultLocking)return;vaultLocking=true;const locking=lockVaults();scrubSensitive();sourceError={code:'VAULT_LOCKED'};render();
 try{await locking;await load();}finally{vaultLocking=false;vaultControls();render();focusAfterSourceChange();}
}
$('lock-vault').onclick=guard(lockNow);$('settings-lock').onclick=guard(lockNow);
$('vault-form').onsubmit=async e=>{
 e.preventDefault();if(vaultBusy||vaultLocking||vaultPendingLocks||!isVaultGate(sourceError))return;const generation=vaultGeneration,target=sourceError.target||sourceSettings.mode,expected=sourceError,setup=['VAULT_CREATE','VAULT_MIGRATE'].includes(expected.code);
 if(setup&&$('vault-password').value!==$('vault-confirm').value){$('vault-error').textContent='금고 암호 확인이 일치하지 않습니다.';$('vault-confirm').focus();return;}
 vaultBusy=true;vaultControls();$('vault-error').textContent='';
 try{const access=setup&&target==='file'?restoreTeamAccess('readwrite',accessEntry):null;if(access&&!await access)throw new Error('팀 파일 쓰기를 허용해야 암호화할 수 있습니다.');const password=$('vault-password').value;if(setup)await provisionSource(target,password,expected,()=>generation===vaultGeneration);else await unlockSource(target,password,expected,()=>generation===vaultGeneration);if(generation!==vaultGeneration)return;gateIdentity='';await load();focusAfterSourceChange();}
 catch(error){if(generation===vaultGeneration)$('vault-error').textContent=error.message||'금고를 열지 못했습니다.';}
 finally{vaultBusy=false;vaultControls();$('vault-password').value='';$('vault-confirm').value='';if(sourceSnapshot){$('add').disabled=workspaceMode==='cli'?false:!canRequestEdit();$('lock-vault').disabled=false;render();}}
};
$('vault-password-form').onsubmit=async e=>{
 e.preventDefault();if(vaultBusy)return;
 if($('vault-new-password').value!==$('vault-new-confirm').value){settingsMessage('새 금고 암호 확인이 일치하지 않습니다.',true);return;}
 vaultBusy=true;$('vault-change-password').disabled=true;
 try{const access=sourceSettings.mode==='file'?restoreTeamAccess('readwrite',accessEntry):null;if(access&&!await access)throw new Error('팀 파일 쓰기를 허용해야 금고 암호를 변경할 수 있습니다.');await changeVaultPassword(sourceSettings.mode,$('vault-current-password').value,$('vault-new-password').value);scrubSensitive();await load();focusAfterSourceChange();toast('금고 암호를 변경했습니다');}
 catch(error){settingsMessage(error.message,true);}
 finally{vaultBusy=false;$('vault-change-password').disabled=false;$('vault-password-form').reset();}
};
document.addEventListener('keydown',e=>{if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyL'){e.preventDefault();if(!e.repeat)guard(lockNow)();}},true);
let lastActivity=0;
function activity(e){if(!e.isTrusted||vaultBusy||Date.now()-lastActivity<10000)return;lastActivity=Date.now();chrome.runtime.sendMessage({type:'VAULT_TOUCH'}).catch(()=>{});}
for(const type of ['pointerdown','keydown','wheel'])document.addEventListener(type,activity,{capture:true,passive:true});
async function restoreTeamAccess(mode='read',entry=accessEntry){
 if(entry?.provider==='onedrive'){if(mode==='read')return true;throw new Error('OneDrive 연결은 읽기 전용입니다. PC에서 원본을 수정해 주세요.');}if(!entry?.handle||accessBusy)return false;
 accessBusy=true;appearanceControls();$('restore-team').disabled=true;$('restore-team').textContent='접근 확인 중…';
 try{
  const granted=await requestFileAccess(entry.handle,mode);
  const current=await handleEntryGet();if(current.key!==entry.key)return false;
  return granted;
 }finally{accessBusy=false;appearanceControls();$('restore-team').disabled=false;$('restore-team').textContent='팀 파일 열기';}
}
async function ensureEditable(){
 if(sourceSwitching)return false;
 if(canEdit())return true;
 if(!sourceSnapshot)return false;
 const entry=accessEntry;const allowed=await restoreTeamAccess('readwrite',entry);await load();
 if(!allowed||!canEdit())throw new Error('편집하려면 브라우저에서 파일 쓰기를 허용해 주세요.');
 return true;
}
async function load({requestOnOpen=false}={}){
 if(workspaceMode!=='accounts')return;
 const version=++loadVersion;sourceReading++;
 try{
  let settings,source,error;
  try{
   settings=await settingsGet();accessEntry=await handleEntryGet();
   source=await readList(settings.mode,settings);
  }catch(e){
   error=e;
   // A toolbar click can provide activation to the popup. Never repeatedly
   // prompt from periodic/focus refresh, and never grant browser permissions ourselves.
   if(e.code==='TEAM_PERMISSION'&&requestOnOpen&&!automaticAccessTried){
    automaticAccessTried=true;
    if(navigator.userActivation?.isActive){
    if(await restoreTeamAccess('readwrite',accessEntry)){
     try{source=await readList(settings.mode,settings);error=null;}catch(next){error=next;}
    }
    }
   }
  }
  if(version!==loadVersion||workspaceMode!=='accounts')return;await useAppearance(appearanceScope(settings?.mode));if(version!==loadVersion||workspaceMode!=='accounts')return;if(error?.code?.startsWith('VAULT_')&&(profiles.length||sourceSnapshot||document.querySelector('#edit-dialog[open],#bulk-dialog[open]')))scrubSensitive();sourceSettings=settings;sourceError=error||null;sourceSnapshot=source||null;profiles=source?.profiles||[];sourceLabel=source?.label||accessEntry?.handle?.name||accessEntry?.cloud?.label||(settings?.mode==='file'?'팀 파일 연결 필요':'개인 저장소');message(error?.code==='TEAM_PERMISSION'||isVaultGate(error)?'':error?.message||'',!!error);
  $('source-label').textContent=settings?.mode==='file'?'팀 파일':'개인 저장소';$('source').title=sourceLabel+' · Alt+1 개인 · Alt+2 팀';
  $('add').disabled=workspaceMode==='cli'?false:!canRequestEdit();$('add').title=canRequestEdit()?'계정 추가 (Alt + N)':'팀 파일 접근을 허용해 주세요.';
  if(checkedAccounts.size&&checkedRevision!==accountRevision(sourceSnapshot)){if(!sourceSwitching&&sourceSnapshot)toast('목록이 변경되어 선택을 해제했습니다');checkedAccounts.clear();checkedRevision=null;}resetSecrets();render();await updateStatus();
 }finally{sourceReading--;}
}
function render(){
  appearanceControls();
  const listFocus=document.activeElement?.dataset?.checkId;
  const q=$('search').value.trim().toLocaleLowerCase();
  filtered=profiles.filter(p=>[p.tenancy,p.name,p.username].some(v=>v.toLocaleLowerCase().includes(q))).sort((a,b)=>{
    const score=p=>[p.tenancy,p.name].some(v=>v.toLocaleLowerCase()===q)?0:[p.tenancy,p.name].some(v=>v.toLocaleLowerCase().startsWith(q))?1:2;
    return score(a)-score(b)||a.tenancy.localeCompare(b.tenancy);
  });
  if(!filtered.some(p=>p.id===selectedId))selectedId=filtered[0]?.id||null;
  $('count').textContent=sourceError?'—':profiles.length;$('accounts').replaceChildren();
  if(!filtered.length&&!isVaultGate(sourceError)&&sourceError?.code!=='TEAM_PERMISSION'&&(profiles.length||(sourceSettings?.mode==='file'&&!sourceSnapshot))){const e=document.createElement('p');e.className='empty';e.textContent=profiles.length?'검색 결과가 없습니다.':sourceSettings?.mode==='file'?'설정에서 팀 파일을 연결해 주세요.':'계정을 추가하거나 설정 파일을 가져오세요.';$('accounts').append(e);}
  if(sourceSnapshot){
   const key=sourceSnapshot.target+sourceSnapshot.vaultId;if(!folderExpansion.has(key))folderExpansion.set(key,new Set([null,...sourceSnapshot.folders.map(f=>f.id)]));const expanded=folderExpansion.get(key);
   renderFolderList($('accounts'),filtered,sourceSnapshot.folders,q,expanded,selectedId,id=>{select(id);updateStatus();},id=>{if(!q){if(expanded.has(id))expanded.delete(id);else expanded.add(id);}render();},{account:true,checked:checkedAccounts,onCheck:checkAccount,onDeleteFolder:id=>openDelete([],id),dragContext:{...secureSourceRef(sourceSnapshot),revision:sourceSnapshot.revision},onMove:(id,folderId,context)=>guard(async()=>{if(!await ensureEditable())return;const base=await readSource(),ref={...secureSourceRef(base),revision:base.revision};if(Object.keys(context).some(k=>context[k]!==ref[k]))throw new Error('드래그 중 목록이 변경되었습니다. 다시 선택해 주세요.');await writeList(base,base.profiles.map(p=>p.id===id?{...p,folderId}:p));folderExpansion.get(base.target+base.vaultId)?.add(folderId);await load();toast('폴더로 이동했습니다');})()});
   if(listFocus)$('accounts').querySelector('[data-check-id="'+CSS.escape(listFocus)+'"]')?.focus({preventScroll:true});
   for(const row of $('accounts').querySelectorAll('.account-row'))row.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat){select(row.dataset.id);launch('login');}}};
  }
  if(sourceSnapshot&&profiles.length&&!filtered.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='검색 결과가 없습니다.';$('accounts').append(empty);}
  updateSelection();renderDetails();
}
function select(id){if(id!==selectedId){selectedId=id;resetSecrets();$('more-menu').hidden=true;$('more').setAttribute('aria-expanded','false');$('detail-content').querySelector('details').open=false;}for(const row of document.querySelectorAll('.account-row'))row.setAttribute('aria-selected',String(row.dataset.id===id));renderDetails();}
function renderDetails(){
  renderVaultGate();const p=selected();$('detail-content').hidden=!p;$('empty-detail').hidden=!!p;
  $('empty-add').hidden=!canRequestEdit();
  const recover=sourceSettings?.mode==='file'&&(sourceError?.code==='TEAM_PERMISSION'||sourceError?.code?.startsWith('CLOUD_')||sourceError?.code==='TEAM_NOT_CONNECTED'&&typeof window.showOpenFilePicker!=='function');$('team-access').hidden=!recover;$('team-file-label').textContent=recover?(accessEntry?.handle?.name||accessEntry?.cloud?.label||'팀 파일'):'';if(recover&&sourceError?.code!=='TEAM_PERMISSION'){$('restore-team').textContent='OneDrive 연결';$('team-access-note').textContent='파일 접근 API 없이 기존 공유 금고를 읽습니다.';}
  if(!p){clearDetails();return;}
  $('account-breadcrumb').textContent=(sourceSettings?.mode==='file'?'팀':'개인')+' / '+(sourceSnapshot?.folders.find(f=>f.id===p.folderId)?.name||'미분류');$('detail-title').textContent=p.tenancy;$('detail-title').title=p.tenancy;$('detail-subtitle').textContent=[p.name!==p.tenancy?p.name:'',p.identityDomain||'기본 도메인'].filter(Boolean).join(' · ');
  $('username').textContent=p.username;
  for(const key of ['password','bypassCode']){$(key).textContent=revealed.has(key)?p[key]:'••••••••••••';$(key).classList.toggle('masked',!revealed.has(key));}
  $('detail-domain').textContent=p.identityDomain||'지정하지 않음';$('detail-name').textContent=p.name;$('detail-source').textContent=sourceLabel;
  $('edit').disabled=!canRequestEdit();$('delete').hidden=!canRequestEdit();renderJob();
}
function renderJob(){const p=selected();const active=job?.profileId===p?.id?job:null;$('job').hidden=!active;$('job-status').textContent=active?.message||'';$('cancel').hidden=!active?.running;$('login').disabled=checkedAccounts.size>0||sourceSwitching||launching||!!active?.running;$('login-label').textContent=launching?'연결 중…':active?.running?'로그인 진행 중…':'로그인';}
async function windowScope(){const w=await chrome.windows.getCurrent();return {windowId:w.id,incognito:w.incognito};}
async function updateStatus(){if(workspaceMode!=='accounts')return;try{const r=await chrome.runtime.sendMessage({type:'STATUS',...await windowScope()});job=r.items?.find(x=>x.profileId===selectedId)||null;renderJob();}catch{/* popup can close while the worker wakes */}}
async function launch(mode){
  if(launching||sourceSwitching||checkedAccounts.size)return;const p=selected();if(!p)return;if(job?.profileId===p.id&&job.running)return;
  launching=true;renderJob();
  try{
    // Start both API calls during the original click/keypress gesture. Waiting
    // for a window lookup first can lose Chrome's permission-request gesture.
    const scopeTask=windowScope();const permissionTask=chrome.permissions.request({origins:patternsFor(p)});
    const scope=await scopeTask;
    if(!await permissionTask)throw new Error('OCI 화면 접근을 허용하면 자동 로그인을 사용할 수 있습니다.');
    const freshSource=await readSource(),fresh=freshSource.profiles.find(x=>x.id===p.id);
    if(!fresh||['tenancy','username','identityDomain'].some(k=>fresh[k]!==p[k])){await load();throw new Error('선택한 계정이 변경되었습니다. 다시 선택해 주세요.');}
    const r=await chrome.runtime.sendMessage({type:'START',vaultId:freshSource.vaultId,sessionEpoch:freshSource.sessionEpoch,profileId:p.id,expected:{tenancy:p.tenancy,username:p.username,identityDomain:p.identityDomain},mode,...scope});
    if(!r?.ok)throw new Error(r?.error||'로그인을 시작하지 못했습니다.');await updateStatus();
  }catch(e){message(e.message,true);}finally{launching=false;renderJob();}
}
$('search').oninput=()=>{if(workspaceMode==='cli'){cli.search($('search').value);return;}selectedId=null;checkedAccounts.clear();checkedRevision=null;resetSecrets();render();updateStatus();};
$('search').onkeydown=e=>{if(workspaceMode==='cli'){if(e.key==='Enter'){e.preventDefault();cli.focusInput();}return;}if(e.key==='Enter'){e.preventDefault();if(!e.repeat)launch('login');}else if(['ArrowDown','ArrowUp'].includes(e.key)&&filtered.length){e.preventDefault();const i=filtered.findIndex(p=>p.id===selectedId);select(filtered[(i+(e.key==='ArrowDown'?1:-1)+filtered.length)%filtered.length].id);document.getElementById('row-'+selectedId)?.scrollIntoView({block:'nearest'});updateStatus();}};
$('login').onclick=()=>launch('login');$('fill').onclick=()=>{$('more-menu').hidden=true;launch('fill');};
$('diagnostics').onclick=guard(async()=>{const p=selected();if(!p)return;const r=await chrome.runtime.sendMessage({type:'DIAGNOSTICS',profileId:p.id,...await windowScope()});if(!r?.ok)throw new Error('진단 정보를 읽지 못했습니다. 확장을 다시 열어 주세요.');await navigator.clipboard.writeText(JSON.stringify(r.report,null,2));$('more-menu').hidden=true;toast('진단 정보를 복사했습니다');});
$('cancel').onclick=guard(async()=>{if(job){await chrome.runtime.sendMessage({type:'CANCEL',tabId:job.tabId});await updateStatus();}});
function focusAfterSourceChange(){
 if(workspaceMode==='cli')return;
 if(document.querySelector('dialog[open]'))return;
 if(isVaultGate(sourceError))$('vault-password').focus({preventScroll:true});
 else if(sourceSnapshot&&!sourceError)$('search').focus({preventScroll:true});
 else if(sourceError?.code==='TEAM_PERMISSION')$('restore-team').focus({preventScroll:true});
}
async function switchSource(mode){
 if(workspaceSwitching||vaultBusy||sourceSwitching||accessBusy||launching||document.querySelector('dialog[open]'))return;
 if(workspaceMode==='cli')await showWorkspace('accounts');
 if(vaultBusy||sourceSwitching||accessBusy||launching||document.querySelector('dialog[open]')||!sourceSettings)return;
 if(mode==='file'&&(!accessEntry?.handle&&accessEntry?.provider!=='onedrive'||sourceSettings.fileKind==='native')){
  await openSettings('storage');document.querySelector('[name=mode][value=file]').checked=true;fileView();return;
 }
 sourceSwitching=true;appearanceControls();renderJob();$('add').disabled=true;$('source').disabled=true;$('refresh').disabled=true;resetSecrets();
 try{
  // Invoke native consent within the original click or shortcut. An existing grant
  // resolves without a prompt; the browser/user still controls new approval.
  const access=mode==='file'&&accessEntry?.provider!=='onedrive'?restoreTeamAccess('readwrite',accessEntry):null;
  if(access)await access;
  const settings=await settingsGet();
  await chrome.storage.local.set({settings:{...settings,mode}});
  selectedId=null;$('search').value='';await load();
 }finally{sourceSwitching=false;appearanceControls();$('add').disabled=workspaceMode==='cli'?false:!canRequestEdit();$('source').disabled=false;$('refresh').disabled=false;render();focusAfterSourceChange();}
}
document.addEventListener('keydown',e=>{
 if(e.isComposing||e.keyCode===229||document.querySelector('dialog[open]'))return;
 if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&['Digit1','Digit2'].includes(e.code)){
  e.preventDefault();e.stopPropagation();if(!e.repeat)guard(()=>switchSource(e.code==='Digit1'?'local':'file'))();return;
 }
 if(e.key!=='Enter'||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||$('team-access').hidden)return;
 const control=e.target.closest?.('button,a,input,select,textarea,[contenteditable]');
 if(control&&!['search','restore-team'].includes(control.id))return;
 e.preventDefault();e.stopPropagation();if(!e.repeat&&!accessBusy&&!sourceSwitching)$('restore-team').click();
},true);
$('restore-team').onclick=guard(async()=>{if(sourceError?.code?.startsWith('CLOUD_')||sourceError?.code==='TEAM_NOT_CONNECTED'&&!window.showOpenFilePicker){await teamCloud();return;}const entry=accessEntry;automaticAccessTried=true;const allowed=await restoreTeamAccess('readwrite',entry);await load();if(!allowed&&sourceError?.code==='TEAM_PERMISSION')$('team-access-note').textContent='브라우저 승인 창에서 접근을 허용해 주세요. 파일 연결은 그대로 유지됩니다.';else $('team-access-note').textContent='승인 창에서 “방문할 때마다 허용”을 선택하면 다음에도 자동으로 열립니다.';if(sourceSettings?.mode==='file')focusAfterSourceChange();});
$('choose-team').onclick=guard(()=>openSettings('storage'));
$('refresh').onclick=guard(()=>workspaceMode==='cli'?cli.load():load());
$('more').onclick=()=>{const open=$('more-menu').hidden;$('more-menu').hidden=!open;$('more').setAttribute('aria-expanded',String(open));};
document.addEventListener('click',e=>{if(!e.target.closest('.more-wrap')){$('more-menu').hidden=true;$('more').setAttribute('aria-expanded','false');}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){$('more-menu').hidden=true;$('more').setAttribute('aria-expanded','false');resetSecrets();renderDetails();}});
for(const b of document.querySelectorAll('[data-reveal]'))b.onclick=()=>{const k=b.dataset.reveal;if(revealed.has(k))revealed.delete(k);else revealed.add(k);b.setAttribute('aria-pressed',String(revealed.has(k)));b.replaceChildren(icon(revealed.has(k)?'EyeOff':'Eye'));renderDetails();};
for(const b of document.querySelectorAll('[data-copy]'))b.onclick=guard(async()=>{const p=selected();if(!p)return;await navigator.clipboard.writeText(p[b.dataset.copy]);toast('복사했습니다');});
async function openEdit(p){if(!await ensureEditable())return;const base=await readSource();if(!base.writable)throw new Error('팀 파일 편집 권한을 확인해 주세요.');if(p){p=base.profiles.find(x=>x.id===p.id);if(!p){await load();throw new Error('계정이 변경되었습니다. 다시 선택해 주세요.');}}editBase=base;editing=p||null;$('edit-title').textContent=p?'계정 편집':'계정 추가';$('account-form').reset();$('account-form').querySelector('[type=submit]').textContent=base.target==='file'?'팀 파일에 저장':'저장';for(const [id,value] of Object.entries({'p-name':p?.name===p?.tenancy?'':p?.name||'','p-tenancy':p?.tenancy||'','p-domain':p?.identityDomain??'Default','p-username':p?.username||'','p-password':p?.password||'','p-bypass':p?.bypassCode||'','p-selectors':p&&Object.keys(p.selectors).length?JSON.stringify(p.selectors,null,2):''}))$(id).value=value;$('edit-error').textContent='';$('show-secrets').checked=false;toggleSecrets();$('edit-dialog').querySelector('details').open=false;fillFolderSelect($('p-folder'),base.folders,p?.folderId||selected()?.folderId);if(!p)$('p-domain').value=base.folders.find(f=>f.id===$('p-folder').value)?.defaults.identityDomain||'Default';syncDomainChoice();$('edit-dialog').showModal();$('p-tenancy').focus();}
function closeEdit(){if(savingAccount)return;$('edit-dialog').close();$('account-form').reset();editing=null;editBase=null;}
function toggleSecrets(){for(const id of ['p-password','p-bypass'])$(id).type=$('show-secrets').checked?'text':'password';}
$('account-form').onsubmit=async e=>{e.preventDefault();if(savingAccount)return;savingAccount=true;const save=$('account-form').querySelector('[type=submit]');save.disabled=true;try{if(!editBase||(await settingsGet()).mode!==editBase.target)throw new Error('저장 위치가 변경되었습니다. 편집을 다시 열어 주세요.');let selectors;try{selectors=$('p-selectors').value.trim()?JSON.parse($('p-selectors').value):{};}catch{throw new Error('선택자 JSON 형식을 확인해 주세요.');}for(const value of Object.values(selectors||{}))if(typeof value==='string'&&value)document.querySelector(value);const targetSame=editing&&editing.tenancy===$('p-tenancy').value.trim()&&editing.username===$('p-username').value.trim()&&editing.identityDomain===$('p-domain').value.trim();const p=normalizeProfile({id:editing?.id||crypto.randomUUID(),name:$('p-name').value,tenancy:$('p-tenancy').value,identityDomain:$('p-domain').value,username:$('p-username').value,password:$('p-password').value,bypassCode:$('p-bypass').value,identityOrigins:targetSame?editing.identityOrigins:[],selectors,folderId:$('p-folder').value||null});const old=editBase.profiles;await writeList(editBase,editing?old.map(x=>x.id===editing.id?p:x):[...old,p]);selectedId=p.id;$('search').value='';savingAccount=false;closeEdit();await load();toast('계정을 저장했습니다');}catch(err){$('edit-error').textContent=err.message;}finally{savingAccount=false;save.disabled=false;}};
document.addEventListener('keydown',e=>{if(workspaceMode==='accounts'&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyN'){if(document.querySelector('dialog[open]'))return;e.preventDefault();if(!e.repeat)guard(()=>openEdit())();}},true);
$('add').onclick=guard(()=>workspaceMode==='cli'?cli.editCommand():openEdit());$('empty-add').onclick=guard(()=>openEdit());$('edit').onclick=guard(()=>openEdit(selected()));$('close-edit').onclick=closeEdit;$('cancel-edit').onclick=closeEdit;$('edit-dialog').addEventListener('cancel',e=>{e.preventDefault();closeEdit();});$('show-secrets').onchange=toggleSecrets;
function syncDomainChoice(){const v=$('p-domain').value;$('p-domain-choice').value=['Default','OracleIdentityCloudService'].includes(v)?v:'custom';$('p-domain').hidden=$('p-domain-choice').value!=='custom';$('p-domain').required=!$('p-domain').hidden;}
$('p-domain-choice').onchange=()=>{const custom=$('p-domain-choice').value==='custom';$('p-domain').hidden=!custom;$('p-domain').required=custom;if(!custom)$('p-domain').value=$('p-domain-choice').value;else{$('p-domain').value='';$('p-domain').focus();}};
$('p-folder').onchange=()=>{if(!editing){$('p-domain').value=editBase?.folders.find(f=>f.id===$('p-folder').value)?.defaults.identityDomain||'Default';syncDomainChoice();}};
function openFolders(movingId=null){return guard(async()=>{if(!await ensureEditable())return;const base=await readSource();folderDialog({base,save:writeConfig,onSaved:load,movingId});})();}
$('folders-open').onclick=()=>openFolders();$('move-account').onclick=()=>{$('more-menu').hidden=true;openFolders(selectedId);};
function accountRevision(base){return base?JSON.stringify([base.target,base.connection,base.vaultId,base.sessionEpoch,base.revision]):null;}
function checkAccount(id,checked){if(!sourceSnapshot)return;if(checked)checkedAccounts.add(id);else checkedAccounts.delete(id);checkedRevision=checkedAccounts.size?accountRevision(sourceSnapshot):null;updateSelection();renderJob();}
function updateSelection(){
 const count=checkedAccounts.size,available=workspaceMode==='accounts'&&!!sourceSnapshot&&!sourceError;
 $('account-selection').hidden=!count||!available;$('selection-count').textContent=count+'개 선택';$('accounts-select-all').disabled=!available||!filtered.length;
 $('accounts-select-all').checked=!!filtered.length&&filtered.every(p=>checkedAccounts.has(p.id));$('accounts-select-all').indeterminate=filtered.some(p=>checkedAccounts.has(p.id))&&!$('accounts-select-all').checked;
 for(const c of $('accounts').querySelectorAll('[data-check-id]'))c.checked=checkedAccounts.has(c.dataset.checkId);
 $('bulk-edit-open').disabled=!available||!profiles.length;$('selection-delete').disabled=!canRequestEdit();$('selection-edit').disabled=!canRequestEdit();
}
$('accounts-select-all').onchange=()=>{checkedAccounts=$('accounts-select-all').checked?new Set(filtered.map(p=>p.id)):new Set();checkedRevision=checkedAccounts.size?accountRevision(sourceSnapshot):null;updateSelection();renderJob();};
$('selection-clear').onclick=()=>{checkedAccounts.clear();checkedRevision=null;updateSelection();renderJob();};
$('selection-edit').onclick=guard(()=>openBulk('edit',[...checkedAccounts]));$('selection-delete').onclick=()=>openDelete([...checkedAccounts]);
$('accounts').addEventListener('keydown',e=>{if(e.isComposing||e.repeat||e.altKey)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();$('accounts-select-all').checked=true;$('accounts-select-all').dispatchEvent(new Event('change'));}else if(e.key==='Delete'&&checkedAccounts.size){e.preventDefault();openDelete([...checkedAccounts]);}});
async function accountBase(expected){const fresh=await readSource();if(!expected||accountRevision(fresh)!==accountRevision(expected))throw new Error('목록이나 저장 위치가 변경되었습니다. 편집을 다시 열어 주세요.');return fresh;}
let bulkDraft=null,bulkSaving=false,bulkSource=null,bulkEditBase=null,bulkEditIds=[],bulkDraftVersion=0;
const bulkGrid=new AccountGrid($('bulk-grid'),clearBulkReview);
$('bulk-grid').addEventListener('griderror',e=>$('bulk-error').textContent=e.detail);
function bulkRowSelection(){const count=bulkGrid.rowChecks.size;$('bulk-delete-rows').disabled=bulkSaving||!count;$('bulk-delete-rows').textContent=count?'선택 '+count+'행 삭제':'선택 행 삭제';}
$('bulk-grid').addEventListener('rowselection',bulkRowSelection);
function clearBulkReview(){bulkDraftVersion++;bulkDraft=null;$('bulk-review').hidden=true;$('bulk-rows').replaceChildren();$('bulk-save').disabled=true;$('bulk-save').textContent=bulkEditBase?'변경 저장':'일괄 등록';$('bulk-error').textContent='';$('bulk-delete-ack').checked=false;$('bulk-delete-ack-label').hidden=true;bulkRowSelection();}
function closeBulk(){if(bulkSaving)return;$('bulk-dialog').close();$('bulk-form').reset();bulkGrid.clear();bulkEditBase=null;bulkEditIds=[];bulkSource=null;clearBulkReview();}
function toggleBulkSecrets(){bulkGrid.setReveal($('bulk-show-secrets').checked);}
$('bulk-add-rows').onclick=()=>bulkGrid.addRows();$('bulk-delete-rows').onclick=()=>bulkGrid.removeChecked();
async function openBulk(mode='add',ids=null){
 const expected=sourceSnapshot,generation=vaultGeneration;if(!await ensureEditable())throw new Error('브라우저에서 팀 파일 쓰기를 허용해 주세요.');const base=mode==='edit'?await accountBase(expected):await readSource();if(generation!==vaultGeneration||workspaceMode!=='accounts')return;
 bulkSource=secureSourceRef(base);bulkEditBase=mode==='edit'?base:null;bulkEditIds=mode==='edit'?(ids||base.profiles.map(p=>p.id)):[];
 if(mode==='edit'&&(!bulkEditIds.length||bulkEditIds.some(id=>!base.profiles.some(p=>p.id===id))))throw new Error('편집할 계정을 선택해 주세요.');
 clearBulkReview();$('bulk-form').reset();bulkGrid.setReveal(false);if(mode==='edit'){const chosen=base.profiles.filter(p=>bulkEditIds.includes(p.id));bulkGrid.edit(profileRows(chosen,base.folders),chosen.map(p=>p.id),base.folders);}else bulkGrid.reset(base.folders);
 $('bulk-title').textContent=mode==='edit'?'기존 계정 표 편집':'엑셀에서 일괄 등록';$('bulk-delete-rows').hidden=mode!=='edit';$('bulk-edit-scope').textContent=mode==='edit'?bulkEditIds.length+'개 계정 · '+(base.target==='file'?'팀 파일 '+base.label:'개인 저장소'):'';
 $('bulk-review-note').textContent=mode==='edit'?'기존 계정의 변경과 행 삭제를 저장합니다. 비밀번호와 코드는 미리보기에 표시하지 않습니다.':'기존 계정에 추가합니다. 비밀번호와 코드는 미리보기에 표시하지 않습니다.';
 $('bulk-folder-options').replaceChildren(...base.folders.map(f=>new Option(f.name)));bulkRowSelection();$('bulk-dialog').showModal();bulkGrid.focus();
}
$('bulk-open').onclick=guard(()=>openBulk());$('bulk-edit-open').onclick=guard(()=>openBulk('edit'));
document.addEventListener('keydown',e=>{if(workspaceMode==='accounts'&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyE'&&!document.querySelector('dialog[open]')){e.preventDefault();if(!e.repeat)guard(()=>openBulk('edit'))();}},true);
$('bulk-preview').onclick=async()=>{const generation=vaultGeneration;clearBulkReview();const reviewVersion=bulkDraftVersion;try{
 let draft,review,summary;if(bulkEditBase){await accountBase(bulkEditBase);if(generation!==vaultGeneration||reviewVersion!==bulkDraftVersion||!$('bulk-dialog').open)return;draft=editAccountRows(bulkEditBase.config,bulkEditIds,bulkGrid.rows,bulkGrid.rowIds);review=draft.review;summary=`추가 ${draft.added}개 · 수정 ${draft.changed}개 · 삭제 ${draft.deleted}개`;}else{draft=bulkGrid.read();const current=await readSource();if(generation!==vaultGeneration||reviewVersion!==bulkDraftVersion||!$('bulk-dialog').open)return;if(Object.keys(bulkSource).some(k=>bulkSource[k]!==secureSourceRef(current)[k]))throw new Error('저장 위치가 변경되었습니다. 일괄 등록을 다시 열어 주세요.');appendBulkProfiles(current.profiles,draft);review=draft;summary=draft.length+'개 계정을 추가할 준비가 됐습니다.';}
 if(generation!==vaultGeneration||reviewVersion!==bulkDraftVersion||!$('bulk-dialog').open)return;
 for(const [i,p] of review.entries()){const tr=document.createElement('tr');for(const value of [i+1,p.tenancy,p.name===p.tenancy?'—':p.name,p.username,p.identityDomain]){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}$('bulk-rows').append(tr);}
 if(bulkEditBase&&draft.deleted){const note=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=5;cell.textContent='삭제: '+draft.removed.map(p=>p.name+' ('+p.tenancy+')').join(', ');note.append(cell);$('bulk-rows').append(note);}
 bulkDraft=draft;$('bulk-summary').textContent=summary;$('bulk-review').hidden=false;$('bulk-delete-ack-label').hidden=!bulkEditBase||!draft.deleted;$('bulk-save').disabled=!!(bulkEditBase&&(draft.deleted||!(draft.added+draft.changed)));$('bulk-save').textContent=bulkEditBase?'변경 저장':draft.length+'개 등록';
 }catch(e){if(generation===vaultGeneration&&reviewVersion===bulkDraftVersion)$('bulk-error').textContent=e.message;}};
$('bulk-delete-ack').onchange=()=>{$('bulk-save').disabled=!bulkDraft||!!(bulkEditBase&&bulkDraft.deleted&&!$('bulk-delete-ack').checked);};
$('bulk-form').onsubmit=async e=>{e.preventDefault();if(!bulkDraft||bulkSaving||$('bulk-save').disabled)return;const submitted=bulkDraft,base=bulkEditBase,generation=vaultGeneration;bulkSaving=true;$('bulk-preview').disabled=true;$('bulk-delete-rows').disabled=true;bulkGrid.setDisabled(true);$('bulk-save').disabled=true;try{
 let count,first;if(base){await accountBase(base);if(generation!==vaultGeneration)return;await writeConfig(base,submitted.config);count=submitted.added+submitted.changed+submitted.deleted;first=submitted.review[0]?.id;}else{const result=await chrome.runtime.sendMessage({type:'BULK_ADD',source:bulkSource,profiles:submitted});if(!result?.ok)throw new Error(result?.error||'일괄 등록하지 못했습니다.');count=result.count;first=submitted[0]?.id;}
 if(generation!==vaultGeneration)return;bulkSaving=false;closeBulk();checkedAccounts.clear();checkedRevision=null;selectedId=first;$('search').value='';await load();toast(base?'계정 변경을 저장했습니다':count+'개 계정을 등록했습니다');
 }catch(error){if(generation===vaultGeneration)$('bulk-error').textContent=error.message;}finally{bulkSaving=false;$('bulk-preview').disabled=false;bulkGrid.setDisabled(false);bulkRowSelection();if(generation===vaultGeneration&&$('bulk-dialog').open)$('bulk-save').disabled=!!(base&&submitted.deleted&&!$('bulk-delete-ack').checked);}};
$('close-bulk').onclick=closeBulk;$('cancel-bulk').onclick=closeBulk;$('bulk-dialog').addEventListener('cancel',e=>{e.preventDefault();closeBulk();});$('bulk-show-secrets').onchange=toggleBulkSecrets;
window.addEventListener('pagehide',()=>{bulkDraft=null;bulkGrid.clear();});
async function openDelete(ids,folderId=null){return guard(async()=>{
 const expected=sourceSnapshot,generation=vaultGeneration;if(!await ensureEditable())return;const base=await accountBase(expected);if(generation!==vaultGeneration||workspaceMode!=='accounts')return;
 const folder=folderId?base.folders.find(f=>f.id===folderId):null;if(folderId&&!folder)throw new Error('폴더가 변경되었습니다.');const chosen=folder?base.profiles.filter(p=>p.folderId===folder.id):base.profiles.filter(p=>ids.includes(p.id));if(!folder&&(!ids.length||chosen.length!==ids.length))throw new Error('선택한 계정을 다시 확인해 주세요.');
 deleteBase={...base,deletingIds:chosen.map(p=>p.id),deletingFolder:folder?.id};$('more-menu').hidden=true;$('delete-title').textContent=folder?'폴더를 삭제할까요?':'계정 '+chosen.length+'개를 삭제할까요?';$('delete-name').textContent=folder?folder.name:chosen.length===1?chosen[0].tenancy:chosen.length+'개 계정';$('delete-items').replaceChildren(...chosen.map(p=>{const li=document.createElement('li');li.textContent=p.name+' ('+p.tenancy+') · '+p.username+' · '+(p.identityDomain||'지정하지 않음');return li;}));$('delete-folder-options').hidden=!folder;document.querySelector('[name=folder-delete-mode][value=keep]').checked=true;$('delete-error').textContent='';$('delete-scope').textContent=base.target==='file'?'팀 파일 '+base.label+'에 저장합니다. 동기화 후 팀원에게도 반영됩니다.':'개인 저장소에 적용합니다.';$('delete-confirm').disabled=false;$('delete-dialog').returnValue='';$('delete-dialog').showModal();
 })();}
$('delete').onclick=()=>{const p=selected();if(p)openDelete([p.id]);};
$('delete-confirm').onclick=async e=>{e.preventDefault();const base=deleteBase,generation=vaultGeneration,withContents=document.querySelector('[name=folder-delete-mode]:checked').value==='contents';if(!base||deletingAccounts)return;deletingAccounts=true;for(const c of $('delete-dialog').querySelectorAll('button,input'))c.disabled=true;try{await accountBase(base);if(generation!==vaultGeneration)return;const config=base.deletingFolder?deleteAccountFolder(base.config,base.deletingFolder,withContents):deleteAccounts(base.config,base.deletingIds);await writeConfig(base,config);if(generation!==vaultGeneration)return;deleteBase=null;$('delete-dialog').close();checkedAccounts.clear();checkedRevision=null;await load();toast(base.deletingFolder?'폴더를 삭제했습니다':'계정을 삭제했습니다');}catch(error){if(generation===vaultGeneration)$('delete-error').textContent=error.message;}finally{deletingAccounts=false;for(const c of $('delete-dialog').querySelectorAll('button,input'))c.disabled=false;}};
$('delete-dialog').addEventListener('cancel',e=>{if(deletingAccounts)e.preventDefault();});
$('delete-dialog').addEventListener('close',()=>{deleteBase=null;$('delete-items').replaceChildren();$('delete-name').textContent='';});
function setSettingsTab(name){for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===name));for(const s of document.querySelectorAll('[data-panel]'))s.hidden=s.dataset.panel!==name;settingsMessage('');}
async function openSettings(tab='appearance'){
 if(sourceSwitching||vaultBusy)return;const isCli=workspaceMode==='cli',transition=workspaceTransition;
 for(const b of document.querySelectorAll('[data-tab]'))b.hidden=isCli?!['appearance','cli-file','cli-help'].includes(b.dataset.tab):['cli-file','cli-help'].includes(b.dataset.tab);
 $('settings-title').textContent=isCli?'CLI 설정':'설정';
 if(isCli){const entry=await handleEntryGet('cli');$('cli-settings-file').textContent=entry.handle?.name||'연결된 CLI 파일 없음';if(!['appearance','cli-file','cli-help'].includes(tab))tab='appearance';}
 else{await syncStorage();$('import-target').value=sourceSettings.mode;$('export-target').value=sourceSettings.mode;$('security-target').textContent='현재: '+(sourceSettings.mode==='file'?'팀 금고':'개인 금고');}
 if(transition!==workspaceTransition)return;setSettingsTab(tab);syncAppearance();$('settings-dialog').showModal();
}
$('settings').onclick=guard(()=>openSettings());$('source').onclick=guard(()=>openSettings('storage'));$('close-settings').onclick=()=>$('settings-dialog').close();for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>setSettingsTab(b.dataset.tab);
$('settings-dialog').addEventListener('close',()=>{pending=null;pendingBase=null;draftHandle=null;importText=null;backgroundGeneration++;backgroundBusy=false;$('background-file').value='';$('background-error').textContent='';syncAppearance();$('import-password').value='';$('vault-password-form').reset();$('allow-updates').checked=false;$('import-file').value='';$('import-confirm').disabled=true;$('import-recheck').disabled=true;$('import-preview').textContent='';$('export-ack').checked=false;$('export').disabled=true;});
function appearanceControls(){
 const busy=workspaceSwitching||sourceSwitching||accessBusy;$('settings').disabled=busy;
 for(const [id,active] of [['accounts-tab',workspaceMode==='accounts'&&sourceSettings?.mode!=='file'],['team-tab',workspaceMode==='accounts'&&sourceSettings?.mode==='file'],['cli-tab',workspaceMode==='cli']]){const b=$(id);b.disabled=busy;b.setAttribute('aria-pressed',String(active));}
 for(const b of document.querySelectorAll('.swatch'))b.disabled=busy;
}
async function useAppearance(scope){const read=++themeRefreshId;themeScope=appearanceScope(scope);const next=await appearanceGet(themeScope);if(read!==themeRefreshId||themeScope!==appearanceScope(scope))return;appearance=next;syncAppearance();}
function syncAppearance(){
 appearanceControls();applyAppearance(appearance);$('appearance-target').textContent=themeScope==='cli'?'CLI 테마':themeScope==='file'?'팀 파일 테마':'개인 저장소 테마';$('theme-context').textContent=themeScope==='cli'?'CLI 테마':themeScope==='file'?'팀 테마':'개인 테마';$('theme-mode').value=appearance.mode;$('theme-accent').value=appearance.accent;$('accent-value').textContent=appearance.accent.toUpperCase();
 for(const b of document.querySelectorAll('.swatch'))b.setAttribute('aria-pressed',String(b.dataset.color===appearance.accent));
 const photo=!!appearance.background;$('background-remove').disabled=!photo||backgroundBusy;$('background-pick').disabled=backgroundBusy;$('background-transparency').disabled=!photo||backgroundBusy;$('background-transparency').value=appearance.transparency;$('background-value').value=appearance.transparency+'%';$('background-preview').hidden=!photo;
 if(photo)$('background-preview').style.backgroundImage='url('+JSON.stringify(appearance.background)+')';else $('background-preview').style.removeProperty('background-image');
}
async function saveAppearance(patch,scope=themeScope){
 if(workspaceSwitching||sourceSwitching)return;
 try{const saved=await appearancePatch(scope,patch);if(scope===themeScope){themeRefreshId++;appearance=saved;syncAppearance();}}
 catch(e){appearance=await appearanceGet(themeScope);syncAppearance();throw new Error('화면 설정을 저장하지 못했습니다. 브라우저 저장 공간을 확인하고 다시 시도해 주세요.');}
}
for(const id of ['accent-presets','quick-presets'])for(const [i,color] of ACCENT_PRESETS.entries()){const b=document.createElement('button');b.type='button';b.className='swatch';b.dataset.color=color;b.style.setProperty('--swatch',color);b.setAttribute('aria-label',['퍼플','블루','민트','로즈','오렌지','그레이'][i]+' 테마색');b.onclick=guard(()=>saveAppearance({accent:color}),id==='accent-presets');$(id).append(b);}
$('theme-mode').onchange=guard(()=>saveAppearance({mode:$('theme-mode').value}),true);$('theme-accent').oninput=guard(()=>saveAppearance({accent:$('theme-accent').value}),true);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>applyAppearance(appearance));
$('background-pick').onclick=()=>{if(!backgroundBusy)$('background-file').click();};
$('background-file').onchange=async()=>{
 const file=$('background-file').files[0];$('background-file').value='';if(!file||backgroundBusy)return;
 const scope=themeScope,generation=++backgroundGeneration;backgroundBusy=true;$('background-error').textContent='';syncAppearance();
 try{const background=await prepareBackground(file);if(generation!==backgroundGeneration)return;await saveAppearance({background},scope);}
 catch(e){if(generation===backgroundGeneration)$('background-error').textContent=e.message;}
 finally{if(generation===backgroundGeneration){backgroundBusy=false;syncAppearance();}}
};
$('background-remove').onclick=guard(async()=>{await saveAppearance({background:null});$('background-error').textContent='';},true);
$('background-transparency').oninput=()=>{appearance={...appearance,transparency:Number($('background-transparency').value)};applyAppearance(appearance);$('background-value').value=appearance.transparency+'%';};
$('background-transparency').onchange=guard(()=>saveAppearance({transparency:Number($('background-transparency').value)}),true);

async function teamPicker(kind){
 try{
  const options={id:'oci-team',types:[{description:'OCI 팀 목록',accept:{'application/json':['.json']}}]};
  const result=kind==='open'?await window.showOpenFilePicker({...options,multiple:false}):await window.showSaveFilePicker({...options,suggestedName:'oci-team-accounts.json'});
  filePickerBlocked=false;fileAccessView();return result;
 }catch(e){
  if(['SecurityError','NotAllowedError'].includes(e.name)){
   filePickerBlocked=true;fileAccessView();$('setup-file-help').hidden=false;
   throw new Error('파일 선택이 차단되었거나 승인이 거부되었습니다. 브라우저 권한과 조직 정책을 확인해 주세요.');
  }
  throw e;
 }
}
function fileAccessView(){
 const open=typeof window.showOpenFilePicker==='function',save=typeof window.showSaveFilePicker==='function';
 $('file-access-help').hidden=/Android/i.test(navigator.userAgent)||open&&save&&!filePickerBlocked;$('pick-file').disabled=!open;$('create-team').disabled=!save;
}
async function syncStorage(){sourceSettings=await settingsGet();document.querySelector(`[name=mode][value="${sourceSettings.mode==='file'?'file':'local'}"]`).checked=true;draftHandle=sourceSettings.fileKind==='native'?null:await handleGet();const entry=await handleEntryGet();$('file-name').textContent=entry.provider==='onedrive'?(entry.cloud.label+' · OneDrive · 읽기 전용'):draftHandle?.name||'연결한 파일 없음';fileView();fileAccessView();}
function fileView(){const file=document.querySelector('[name=mode]:checked')?.value==='file';$('file-settings').hidden=!file;$('apply-storage').textContent=storageApplying?'적용 중…':file?(accessEntry?.provider==='onedrive'&&!draftHandle?'OneDrive 저장 위치 적용':'파일 접근 허용 및 저장 위치 적용'):'저장 위치 적용';const cloud=accessEntry?.provider==='onedrive'&&!draftHandle;$('file-write-note').textContent=cloud?'OneDrive 연결은 읽기 전용입니다. 원본 편집은 PC에서 진행합니다.':'편집·가져오기·일괄 등록을 연결된 파일에 저장합니다.';$('file-sync-note').textContent=cloud?'로그인 전에 OneDrive 원본을 다시 읽습니다. 연결이 끊기면 로그인을 중지합니다.':'목록을 열거나 로그인을 시작할 때 파일을 다시 읽습니다. 다른 팀원의 변경은 OneDrive 동기화가 완료된 뒤 반영됩니다.';}
for(const r of document.querySelectorAll('[name=mode]'))r.onchange=fileView;
$('pick-file').onclick=guard(async()=>{if(typeof window.showOpenFilePicker!=='function'){fileAccessView();throw new Error('아래 안내에 따라 브라우저 파일 접근을 켠 뒤 다시 시작해 주세요.');}const [h]=await teamPicker('open');await validateTeamFile(h);draftHandle=h;$('file-name').textContent=h.name;fileAccessView();settingsMessage('파일을 선택했습니다. 파일 접근 허용 및 저장 위치 적용을 눌러 주세요.');},true);
$('create-team').onclick=guard(async()=>{if(typeof window.showSaveFilePicker!=='function'){fileAccessView();throw new Error('브라우저 파일 접근을 켠 뒤 다시 시작해 주세요.');}const h=await teamPicker('save');await createTeamFile(h);draftHandle=h;$('file-name').textContent=h.name;fileAccessView();settingsMessage('빈 팀 파일을 만들었습니다. 파일 접근 허용 및 저장 위치 적용을 눌러 주세요.');},true);

$('open-file-access').onclick=guard(async()=>{await chrome.tabs.create({url:'chrome://flags/#file-system-access-api'});},true);
$('copy-file-access').onclick=guard(async()=>{await navigator.clipboard.writeText('brave://flags/#file-system-access-api');settingsMessage('설정 주소를 복사했습니다. 주소창에 붙여 넣어 주세요.');},true);
$('storage-form').onsubmit=guard(async e=>{
 e.preventDefault();if(storageApplying)return;
 const next={mode:document.querySelector('[name=mode]:checked').value,fileKind:'picker'},handle=draftHandle;
 storageApplying=true;for(const control of $('storage-form').querySelectorAll('button,input'))control.disabled=true;fileView();
 try{
  if(next.mode==='file'){
   if(!handle){const entry=await handleEntryGet();if(entry.provider==='onedrive'){next.fileKind='onedrive';await chrome.storage.local.set({settings:next});await load();$('settings-dialog').close();focusAfterSourceChange();return;}throw new Error('팀 JSON 파일을 먼저 선택해 주세요.');}
   if(!await requestFileAccess(handle,'readwrite'))throw new Error('파일 접근을 허용하지 않아 저장 위치를 적용하지 않았습니다.');
   if(!$('settings-dialog').open||draftHandle!==handle)throw new Error('저장 위치를 다시 확인해 주세요.');
   await validateTeamFile(handle);
   if(!$('settings-dialog').open||draftHandle!==handle)throw new Error('저장 위치를 다시 확인해 주세요.');
   await handleSet(handle);
  }
  await chrome.storage.local.set({settings:next});selectedId=null;await load();$('source-result').textContent='';
  if(sourceError&&!isVaultGate(sourceError)){settingsMessage(sourceError.message,true);return;}
  $('settings-dialog').close();focusAfterSourceChange();toast('저장 위치를 적용했습니다');
 }finally{storageApplying=false;for(const control of $('storage-form').querySelectorAll('button,input'))control.disabled=false;fileView();fileAccessView();}
},true);
$('check-source').onclick=guard(async()=>{const r=await readSource();$('source-result').textContent=`${r.profiles.length}개 계정 · ${new Date(r.readAt).toLocaleTimeString('ko-KR')} 읽음 · ${r.label}`;},true);
async function prepareImport(){pendingBase=null;$('import-confirm').disabled=true;$('import-recheck').disabled=!pending;if(!pending)return;let base=await readList($('import-target').value);if(!base.writable&&base.target==='file'){if(await restoreTeamAccess('readwrite',await handleEntryGet()))base=await readList('file');}if(!base.writable)throw new Error('브라우저에서 팀 파일 쓰기를 허용해 주세요.');pendingBase=base;$('import-preview').textContent=`${pending.length}개 계정 → ${base.target==='file'?'팀 파일':'개인 저장소'} (현재 ${base.profiles.length}개)`;$('import-confirm').disabled=false;}
async function readImport(){
 const generation=vaultGeneration,base=await readList($('import-target').value);if(!importText)return;
 try{const config=await decodeImport(importText,$('import-password').value);await withVaultAccess(base.vaultId,base.sessionEpoch);if(generation!==vaultGeneration)return;
 if(config.kind==='cli')throw new Error('CLI 전용 파일은 CLI 메뉴에서 연결해 주세요.');pendingFolders=config.folders||[];pending=config.profiles;await prepareImport();}finally{$('import-password').value='';}
}
$('import-file').onchange=guard(async()=>{pending=null;pendingBase=null;importText=null;$('import-password').value='';$('import-confirm').disabled=true;$('import-recheck').disabled=true;const f=$('import-file').files[0];if(!f)return;const generation=vaultGeneration;await readList($('import-target').value);if(f.size>MAX_VAULT_BYTES)throw new Error('금고 파일은 1 MiB 이하여야 합니다.');const text=await f.text();if(generation!==vaultGeneration)return;const parsed=inspectVaultText(text);importText=text;$('import-legacy-note').hidden=parsed.kind!=='legacy';$('import-password-label').hidden=parsed.kind!=='encrypted';$('import-read').hidden=parsed.kind!=='encrypted';if(parsed.kind==='encrypted'){$('import-preview').textContent='가져올 금고의 암호를 입력해 주세요.';$('import-password').focus();}else await readImport();},true);
$('import-read').onclick=guard(readImport,true);$('import-password').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat)guard(readImport,true)();}};
$('import-target').onchange=guard(async()=>{$('allow-updates').checked=false;await prepareImport();},true);$('import-recheck').onclick=guard(prepareImport,true);
$('import-confirm').onclick=guard(async()=>{if(!pending||!pendingBase)return;const base=pendingBase;if(base.target!==$('import-target').value)throw new Error('가져올 위치를 다시 확인해 주세요.');$('import-confirm').disabled=true;try{const result=mergeProfiles(base.profiles,pending,$('allow-updates').checked);const folders=[...base.folders];for(const f of pendingFolders){const old=folders.find(x=>x.id===f.id);if(old&&JSON.stringify(old)!==JSON.stringify(f))throw new Error('같은 ID의 폴더 설정이 다릅니다. 폴더를 확인해 주세요.');if(!old)folders.push(f);}await writeConfig(base,{schemaVersion:2,folders,profiles:result});pendingFolders=[];pending=null;pendingBase=null;importText=null;$('import-password').value='';$('import-password-label').hidden=true;$('import-read').hidden=true;$('import-legacy-note').hidden=true;$('import-file').value='';$('import-recheck').disabled=true;$('import-preview').textContent='가져오기를 완료했습니다.';await load();settingsMessage(`${base.target==='file'?'팀 파일':'개인 저장소'}에 ${result.length}개 계정이 있습니다.`);}catch(e){$('import-confirm').disabled=false;throw e;}},true);
function download(name,text){const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);}
$('export-ack').onchange=()=>$('export').disabled=!$('export-ack').checked;
$('export').onclick=guard(async()=>{if(!$('export-ack').checked)return;const target=$('export-target').value;download(`oci-${target==='file'?'team':'personal'}-${new Date().toLocaleDateString('en-CA')}.vault.json`,await encryptedExport(target));},true);
$('template').onclick=()=>download('oci-accounts.example.json',configText([{id:'replace-this-id',name:'서울 운영 계정',tenancy:'replace-tenancy',identityDomain:'Default',username:'replace-username',password:'REPLACE_PASSWORD',bypassCode:'REPLACE_ADMIN_BYPASS_CODE'}]));
let setupBusy=false,setupVersion=0;
function setupMessage(text=''){$('setup-error').textContent=text;}
function setupView(step){
 $('setup-choose').hidden=step!=='choose';$('setup-file').hidden=step!=='file';$('setup-back').hidden=step!=='file';$('setup-title').textContent=step==='file'?'팀 파일 연결':'시작할 작업 선택';
 const open=typeof window.showOpenFilePicker==='function',save=typeof window.showSaveFilePicker==='function';
 $('setup-open-file').disabled=!open||setupBusy;$('setup-new-file').disabled=!save||setupBusy;$('setup-file-help').hidden=/Android/i.test(navigator.userAgent)||open&&save&&!filePickerBlocked;
 if(!setupBusy)(step==='choose'?$('setup-local'):save?$('setup-new-file'):open?$('setup-open-file'):$('setup-back')).focus();
}
async function closeSetup(){
 if($('setup-dialog').open)$('setup-dialog').close();const ui=await chrome.storage.local.get('uiWorkspace');if(ui.uiWorkspace==='cli')await showWorkspace('cli');else{await load();focusAfterSourceChange();}
}
async function syncSetup(){
 const version=++setupVersion,s=await onboardingState();if(version!==setupVersion)return;if(s.complete){if($('setup-dialog').open&&!setupBusy)await closeSetup();return;}
 if(!$('setup-dialog').open)$('setup-dialog').showModal();setupView(s.step);
}
async function setupStep(step){setupMessage();const s=await onboardingStep(step);if(s.complete)await closeSetup();else setupView(s.step);}
async function setupAction(action){
 if(setupBusy)return;setupBusy=true;setupMessage();for(const b of document.querySelectorAll('#setup-dialog button'))b.disabled=true;
 try{await action();}
 catch(e){if(e.name!=='AbortError')setupMessage(e.message||'파일을 연결하지 못했습니다. 다시 선택해 주세요.');}
 finally{setupBusy=false;for(const b of document.querySelectorAll('#setup-dialog button'))b.disabled=false;await syncSetup();}
}
$('setup-cli').onclick=()=>setupAction(async()=>{await finishCliOnboarding();await closeSetup();});
$('setup-local').onclick=()=>setupAction(async()=>{await finishOnboarding('local');await closeSetup();});
$('setup-team').onclick=guard(()=>setupStep('file'));
$('setup-back').onclick=guard(()=>setupStep('choose'));
$('setup-dialog').addEventListener('cancel',e=>e.preventDefault());
$('setup-new-file').onclick=()=>setupAction(async()=>{
 const h=await teamPicker('save');
 await createTeamFile(h);await finishOnboarding('file',h);await closeSetup();
});
$('setup-open-file').onclick=()=>setupAction(async()=>{
 const [h]=await teamPicker('open');
 await validateTeamFile(h);
 await requestFileAccess(h,'readwrite');await finishOnboarding('file',h);await closeSetup();
});
$('setup-access-settings').onclick=guard(()=>chrome.tabs.create({url:'chrome://flags/#file-system-access-api'}));
$('setup-access-copy').onclick=guard(async()=>{await navigator.clipboard.writeText('brave://flags/#file-system-access-api');setupMessage('설정 주소를 복사했습니다. 주소창에 붙여 넣어 주세요.');});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==='local'&&changes.onboarding?.newValue?.complete)syncSetup();
 if(area==='local'&&(changes.appearance||changes.appearanceBySource)){const scope=themeScope,read=++themeRefreshId;appearanceGet(scope).then(next=>{if(scope===themeScope&&read===themeRefreshId){appearance=next;syncAppearance();}}).catch(()=>{});}
 if(area==='local'&&workspaceMode==='accounts'&&['personalVault','profiles','settings','teamChangedAt'].some(k=>changes[k])&&!vaultBusy&&!sourceSwitching&&!document.querySelector('dialog[open]'))load();
 const globalLock=area==='session'&&changes.vaultLease&&!changes.vaultLease.newValue,accountLock=area==='session'&&sourceSnapshot&&changes.vaultKeys&&!changes.vaultKeys.newValue?.[sourceSnapshot.vaultId];
 if(globalLock||accountLock){vaultPendingLocks++;scrubSensitive({accountOnly:!globalLock});vaultControls();load().catch(()=>{}).finally(()=>{vaultPendingLocks--;vaultControls();focusAfterSourceChange();});}
 else if(area==='session'&&workspaceMode==='accounts'&&changes.vaultKeys&&!vaultBusy&&!document.querySelector('dialog[open]'))load();
 if(area==='session'&&Object.keys(changes).some(k=>k.startsWith('status:')))updateStatus();
});
setInterval(()=>{if(!document.hidden)updateStatus();},1500);
function refreshTeam(){if(workspaceMode==='accounts'&&!document.hidden&&sourceSettings?.mode==='file'&&!vaultBusy&&!sourceReading&&!sourceSwitching&&!launching&&!document.querySelector('dialog[open]'))load();}
window.addEventListener('focus',refreshTeam);document.addEventListener('visibilitychange',refreshTeam);setInterval(refreshTeam,5000);
window.addEventListener('pagehide',scrubSensitive);
$('cli-workspace').addEventListener('cliscrub',()=>{if(workspaceMode==='cli')$('search').value='';});
const cli=new CliWorkspace($('cli-workspace'),{notify:(text,error)=>error?message(text,true):toast(text)});
async function showWorkspace(mode){
 if(document.querySelector('dialog[open]')||vaultBusy||sourceSwitching||workspaceSwitching||accessBusy||launching)return;
 if(mode==='cli'&&workspaceMode==='cli'&&cli.active){$('search').focus({preventScroll:true});return;}
 const transition=++workspaceTransition;workspaceSwitching=true;appearanceControls();loadVersion++;themeRefreshId++;workspaceMode=mode;document.documentElement.dataset.workspace=mode;
 $('account-workspace').hidden=mode==='cli';$('cli-workspace').hidden=mode!=='cli';$('accounts-tab').setAttribute('aria-pressed',String(mode==='accounts'));$('cli-tab').setAttribute('aria-pressed',String(mode==='cli'));$('bulk-open').hidden=mode==='cli';$('bulk-edit-open').hidden=mode==='cli';checkedAccounts.clear();checkedRevision=null;updateSelection();$('cli-new-macro').hidden=mode!=='cli';$('search').value='';$('search').placeholder=mode==='cli'?'명령 · 매크로 검색…':'테넌시 · 고객사명 검색…';$('search').setAttribute('aria-label',mode==='cli'?'명령 또는 매크로 검색':'테넌시 또는 고객사명 검색');$('add').setAttribute('aria-label',mode==='cli'?'명령 추가':'계정 추가');
 try{try{await chrome.storage.local.set({uiWorkspace:mode});}catch{if(transition===workspaceTransition)message('마지막 작업 화면을 저장하지 못했습니다. 현재 화면은 계속 사용할 수 있습니다.',true);}if(transition!==workspaceTransition)return;
 if(mode==='cli'){await useAppearance('cli');if(transition!==workspaceTransition)return;await cli.show();if(transition!==workspaceTransition)return;$('search').disabled=false;$('add').disabled=false;$('add').title='명령 추가 (Alt+N)';if(!cli.source)$('cli-workspace').querySelector('input[type=password]')?.focus();else $('search').focus();}
 else{cli.hide();await load();if(transition===workspaceTransition)focusAfterSourceChange();}
 }catch(e){if(transition===workspaceTransition)message(e.message||'화면을 열지 못했습니다.',true);}
 finally{if(transition===workspaceTransition){workspaceSwitching=false;appearanceControls();}}
}
$('cli-manage-file').onclick=()=>{$('settings-dialog').close();cli.fileDialog();};
$('accounts-tab').onclick=guard(()=>switchSource('local'));$('team-tab').onclick=guard(()=>switchSource('file'));$('cli-tab').onclick=()=>showWorkspace('cli');$('cli-new-macro').onclick=()=>cli.editMacro();
document.addEventListener('keydown',e=>{if(e.isComposing||e.repeat||e.ctrlKey||e.metaKey||e.shiftKey||!e.altKey)return;if(e.code==='Digit3'&&$('setup-dialog').open&&!setupBusy&&!$('setup-choose').hidden){e.preventDefault();$('setup-cli').click();return;}if(document.querySelector('dialog[open]'))return;if(e.code==='Digit3'){e.preventDefault();showWorkspace('cli');}else if(workspaceMode==='cli'&&e.code==='KeyC'){e.preventDefault();cli.copy();}else if(workspaceMode==='cli'&&e.code==='KeyN'){e.preventDefault();cli.editCommand();}},true);
const startup=await chrome.storage.local.get('uiWorkspace');if(startup.uiWorkspace==='cli')await showWorkspace('cli');else{await load({requestOnOpen:true});focusAfterSourceChange();}await syncSetup();

async function teamCloud(){return openOneDrive('team',{connected:async()=>{await chrome.storage.local.set({settings:{mode:'file',fileKind:'onedrive'},onboarding:{complete:true,version:1}});if($('settings-dialog').open)$('settings-dialog').close();if($('setup-dialog').open)$('setup-dialog').close();await load();focusAfterSourceChange();}});}
for(const [id,parent] of [['team-onedrive','file-settings'],['setup-onedrive','setup-file']]){const button=oneDriveButton('OneDrive에서 연결','team',{connected:async()=>{await chrome.storage.local.set({settings:{mode:'file',fileKind:'onedrive'},onboarding:{complete:true,version:1}});if($('settings-dialog').open)$('settings-dialog').close();if($('setup-dialog').open)$('setup-dialog').close();await load();focusAfterSourceChange();},failed:e=>message(e.message,true)});button.id=id;if(/Android/i.test(navigator.userAgent))button.className='primary';$(parent).prepend(button);}

const cloudLaunch=new URL(location.href).searchParams.get('onedrive');if(['team','cli'].includes(cloudLaunch)){history.replaceState({},'',location.pathname);if(cloudLaunch==='team')await teamCloud();else{await showWorkspace('cli');await openOneDrive('cli',{connected:async()=>{await finishCliOnboarding();cli.scrub();await cli.load({focus:true});}});}}
