import {handleOneDrive,OneDriveError,installOneDriveService} from './lib/onedrive.js';
import {handleUpdate,installUpdateService} from './lib/update-service.js';
import {normalizeProfile,patternsFor,CONSOLE_ORIGIN,bindingKey,canLearnIdentity,isAutoIdentityOrigin,isBrokerOrigin,routingKind,isOAuthBridge,BROKER_ORIGIN,canEnterBroker,ENTRY_ORIGIN,ENTRY_PATH,ENTRY_PATTERN,canEnterEntry,sessionRecoveryURL,canReenterTenancy,tenancyLoginURL} from './lib/model.js';
import {authenticationText,sourceDifference,sourceReadFailure} from './lib/login-integrity.js';
import {readSource,readList,writeList,sourceRef,digest} from './lib/sources.js';
import {appendBulkProfiles} from './lib/bulk.js';
import {validateLaunchWindow} from './lib/windows.js';
import {trace,snapshot,diagnosticReport} from './lib/diagnostics.js';
import {REGIONAL_DOMAIN_PATTERNS,isRegionalDomainPage} from './lib/regions.js';
import {withVaultAccess,lockVaults,touchVaults,expireVaults} from './lib/vault-session.js';
const ready=Promise.all([chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})]);
const queues=new Map(),ttl=180000;
const sessionWait=5000,injectionWait=3000,pendingInjections=new Map();
const fileHoldURL=chrome.runtime.getURL('file-hold.html');
async function releaseFileHold(id){if(Number.isInteger(id))await chrome.tabs.remove(id).catch(()=>{});}
async function acquireFileHold(windowId){
 const tab=await chrome.tabs.create({windowId,url:fileHoldURL,active:false,pinned:true});
 try{await new Promise((resolve,reject)=>{
  let done=false;const end=error=>{if(done)return;done=true;clearTimeout(timer);chrome.tabs.onUpdated.removeListener(listener);error?reject(error):resolve();};
  const listener=(id,change)=>{if(id===tab.id&&change.status==='complete')end();};
  const timer=setTimeout(()=>end(new Error('팀 파일 연결을 유지하지 못했습니다. 확장을 다시 열어 주세요.')),7000);
  chrome.tabs.onUpdated.addListener(listener);chrome.tabs.get(tab.id).then(t=>{if(t.status==='complete')end();},()=>end(new Error('팀 파일 연결 탭이 닫혔습니다.')));
 });return tab.id;}catch(error){await releaseFileHold(tab.id);throw error;}
}
async function executeWithDeadline(args){let timer;try{return await Promise.race([chrome.scripting.executeScript(args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('injection timeout')),injectionWait);})]);}finally{clearTimeout(timer);}}
async function armSessionRecovery(id,j,url){if(sessionRecoveryURL(j,{url,documentId:j.documentId}))await chrome.alarms.create(`recover-session:${id}`,{when:Date.now()+sessionWait});}
async function recoverSession(id){
  const j=await getJob(id);if(!j)return;
  const tab=await chrome.tabs.get(id).catch(()=>null);
  if(!tab||tab.windowId!==j.windowId||!!tab.incognito!==!!j.incognito)return;
  const frame=await chrome.webNavigation.getFrame({tabId:id,frameId:0}).catch(()=>null);
  const url=sessionRecoveryURL(j,frame);if(!url||(tab.pendingUrl&&tab.pendingUrl!==frame.url))return;
  j.sessionRecoveryAttempted=true;trace(j,'session-recovery');await putJob(id,j);
  await status(id,'세션 선택이 지연되어 테넌시 로그인으로 이어가는 중입니다.','newLogin');
  // Recheck after asynchronous storage writes. A stale alarm must never take
  // over a different document the user opened in the meantime.
  const currentTab=await chrome.tabs.get(id).catch(()=>null);
  if(!currentTab||currentTab.windowId!==j.windowId||!!currentTab.incognito!==!!j.incognito||(currentTab.pendingUrl&&currentTab.pendingUrl!==frame.url))return;
  const current=await chrome.webNavigation.getFrame({tabId:id,frameId:0}).catch(()=>null);
  if(current?.documentId!==frame.documentId||current?.url!==frame.url)return;
  await chrome.tabs.update(id,{url});
}
class UserError extends Error{}
const isUI=s=>s.id===chrome.runtime.id&&['popup.html','options.html'].some(p=>s.url?.split(/[?#]/)[0]===chrome.runtime.getURL(p));
function queue(key,fn){const task=(queues.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{await ready;return fn();});queues.set(key,task);task.finally(()=>{if(queues.get(key)===task)queues.delete(key);}).catch(()=>{});return task;}
async function getJob(id){const key=`job:${id}`,j=(await chrome.storage.session.get(key))[key];if(j&&j.expiresAt<=Date.now()){await finish(id,'시간이 지났습니다. 다시 로그인해 주세요.','stopped','expired');return null;}if(j){try{await withVaultAccess(j.vaultId,j.sessionEpoch);}catch{await chrome.storage.session.remove([`job:${id}`,`status:${id}`]);return null;}}return j;}
async function putJob(id,j){await withVaultAccess(j.vaultId,j.sessionEpoch,()=>chrome.storage.session.set({[`job:${id}`]:j}));}
async function status(id,message,step='waiting',extra={}){const j=(await chrome.storage.session.get(`job:${id}`))[`job:${id}`];if(!j)return;await withVaultAccess(j.vaultId,j.sessionEpoch,()=>chrome.storage.session.set({[`status:${id}`]:{tabId:id,vaultId:j.vaultId,sessionEpoch:j.sessionEpoch,profileId:j.profile.id,tenancy:j.profile.tenancy,incognito:!!j.incognito,message,step,at:Date.now(),running:true,reason:'none',debug:snapshot(j),...extra}}));}
async function finish(id,message,step='stopped',reason='none'){
  const j=(await chrome.storage.session.get(`job:${id}`))[`job:${id}`];const prior=(await chrome.storage.session.get(`status:${id}`))[`status:${id}`];
  if(j)trace(j,step==='complete'?'complete':'stopped');
  await chrome.storage.session.remove(`job:${id}`);await chrome.alarms.clear(`expire:${id}`);await chrome.alarms.clear(`recover-session:${id}`);
  if(j)await withVaultAccess(j.vaultId,j.sessionEpoch,()=>chrome.storage.session.set({[`status:${id}`]:{tabId:id,vaultId:j.vaultId,sessionEpoch:j.sessionEpoch,profileId:j.profile.id,tenancy:j.profile.tenancy,incognito:!!j.incognito,message,step,at:Date.now(),running:false,reason,debug:snapshot(j)}})).catch(()=>{});else await chrome.storage.session.remove(`status:${id}`);
  await chrome.action.setBadgeText({tabId:id,text:''}).catch(()=>{});
}
async function register(){const p=await chrome.permissions.getAll();const matches=(p.origins||[]).filter(x=>/^https:\/\/[^*]+\/\*$/.test(x)).filter(x=>{const u=new URL(x);return (u.origin===ENTRY_ORIGIN||u.hostname==='cloud.oracle.com'||u.hostname.endsWith('.oraclecloud.com'))&&(!isBrokerOrigin(u.origin)||u.origin===BROKER_ORIGIN);}).map(x=>x.startsWith(ENTRY_ORIGIN+'/')?ENTRY_PATTERN:x);for(const pattern of REGIONAL_DOMAIN_PATTERNS){if(await chrome.permissions.contains({origins:[pattern]}))matches.push(pattern);}await chrome.scripting.unregisterContentScripts().catch(()=>{});if(matches.length)await chrome.scripting.registerContentScripts([{id:'oci-flow',matches:[...new Set(matches)],js:['engine.js','content.js'],runAt:'document_idle',allFrames:false,persistAcrossSessions:true}]);}
async function committed(d){
  if(d.frameId!==0||d.url==='about:blank'||d.url===chrome.runtime.getURL('launch.html'))return;
  const j=await getJob(d.tabId);if(!j)return;
  let origin;try{origin=new URL(d.url).origin;}catch{return;}
  trace(j,'navigate',{host:routingKind(origin),transition:d.transitionType,qualifiers:d.transitionQualifiers});await putJob(d.tabId,j);
  if(origin===CONSOLE_ORIGIN){j.activeOrigin=origin;j.documentId=d.documentId;await putJob(d.tabId,j);return;}
  if(origin===ENTRY_ORIGIN){if(!canEnterEntry(j,d)){await finish(d.tabId,'확인되지 않은 Oracle 페이지에서 중지했습니다.');return;}j.activeOrigin=origin;j.documentId=d.documentId;await putJob(d.tabId,j);return;}
  if(isBrokerOrigin(origin)){if(!canEnterBroker(j,d)){await finish(d.tabId,'확인되지 않은 세션 선택 이동에서 중지했습니다. 다시 로그인해 주세요.','stopped','navigation-rejected');return;}j.activeOrigin=origin;j.documentId=d.documentId;await putJob(d.tabId,j);await status(d.tabId,origin===BROKER_ORIGIN?'OCI 세션 선택 또는 새 로그인 화면을 확인하는 중입니다.':'OCI 인증 서버를 거쳐 이동하는 중입니다.','broker');await armSessionRecovery(d.tabId,j,d.url);return;}
  if(j.profile.identityOrigins.includes(origin)||j.activeIdentity===origin){j.activeIdentity=origin;j.activeOrigin=origin;j.documentId=d.documentId;await putJob(d.tabId,j);return;}
  if(canLearnIdentity(j,d)){j.activeIdentity=origin;j.activeOrigin=origin;j.documentId=d.documentId;j.learned=true;trace(j,'identity-ready');await putJob(d.tabId,j);await status(d.tabId,'OCI 인증 화면을 확인했습니다.','identity');return;}
  await finish(d.tabId,'확인되지 않은 인증 화면에서 중지했습니다. 메뉴의 진단 정보 복사를 사용해 주세요.','stopped',isAutoIdentityOrigin(origin)&&!j.tenancyVerified?'unverified-tenancy':'unsupported-origin');
}
async function inject(id,url,documentId){
  const j=await getJob(id);if(!j||!url||url==='about:blank')return;
  if(documentId&&j.documentId!==documentId)return;
  const origin=new URL(url).origin;
  if(isOAuthBridge(url))return;
  const regional=isBrokerOrigin(origin)&&origin!==BROKER_ORIGIN;
  if(regional&&(!isRegionalDomainPage(url)||!j.tenancyVerified))return;
  // Regional domain selection is an interactive UI. All other regional pages,
  // including OAuth auto-forward documents, remain navigation-only.
  if(!regional&&origin!==CONSOLE_ORIGIN&&origin!==BROKER_ORIGIN&&origin!==ENTRY_ORIGIN&&origin!==j.activeIdentity)return;
  if(origin===ENTRY_ORIGIN&&new URL(url).pathname!==ENTRY_PATH)return;
  const key=`${id}:${j.documentId}`;if(pendingInjections.has(key))return;
  trace(j,'injection-start');await putJob(id,j);
  // Chrome can leave an injection request pending while document-idle scripts
  // already wait for CONTEXT/APPLIED. Never hold their per-tab message queue.
  const request=executeWithDeadline({target:{tabId:id,...(j.documentId?{documentIds:[j.documentId]}:{})},files:['engine.js','content.js'],injectImmediately:true});
  pendingInjections.set(key,request);
  const settle=failed=>{if(pendingInjections.get(key)===request)pendingInjections.delete(key);return queue(id,async()=>{
    const current=await getJob(id);if(!current||current.expiresAt!==j.expiresAt)return;
    if(current.documentId!==j.documentId)return;
    if(!failed){trace(current,'injected');await putJob(id,current);return;}
    // A valid content handshake proves a working driver is already present;
    // a redundant injection timing out must not terminate that active driver.
    if(current.contentDocumentId===j.documentId)return;
    const frame=await chrome.webNavigation.getFrame({tabId:id,frameId:0}).catch(()=>null);
    // A self-submitting OAuth document can disappear while its script request
    // is queued. The next committed document gets its own readiness event.
    if(!frame||frame.documentId!==j.documentId){trace(current,'injection-stale');await putJob(id,current);return;}
    const granted=await chrome.permissions.contains({origins:[origin===ENTRY_ORIGIN?ENTRY_PATTERN:origin+'/*']}).catch(()=>false);
    if(!granted){await finish(id,'OCI 화면 접근 권한을 확인해 주세요.','stopped','access-denied');return;}
    const failures=current.injectionFailure?.documentId===j.documentId?current.injectionFailure.count+1:1;
    if(failures>=3){await finish(id,'OCI 입력 코드를 실행하지 못했습니다. 메뉴의 진단 정보 복사를 사용해 주세요.','stopped','injection-failed');return;}
    current.injectionFailure={documentId:j.documentId,count:failures};trace(current,'injection-retry');await putJob(id,current);
    setTimeout(()=>queue(id,()=>inject(id,frame.url,frame.documentId)).catch(()=>{}),250);
  });};
  request.then(()=>settle(false),()=>settle(true)).catch(()=>{});
}
async function start(m){
  let scope;
  try{scope=validateLaunchWindow(m,await chrome.windows.get(m.windowId));}catch{throw new UserError('로그인을 시작한 창을 찾지 못했습니다. 그 창에서 확장을 다시 열어 주세요.');}
  if(scope.incognito&&!await chrome.extension.isAllowedIncognitoAccess())throw new UserError('확장 관리 화면에서 시크릿 모드 사용을 먼저 허용해 주세요.');
  const source=await readSource();if(m.vaultId!==source.vaultId||m.sessionEpoch!==source.sessionEpoch)throw new UserError('금고 잠금 상태가 변경되었습니다. 다시 선택해 주세요.');const found=source.profiles.find(p=>p.id===m.profileId);
  if(!found)throw new UserError('계정이 변경되었습니다. 목록을 다시 읽어 주세요.');
  const profile=normalizeProfile(found);const sourceFingerprint=await digest(new TextEncoder().encode(authenticationText(profile)));
  if(!m.expected||['tenancy','username','identityDomain'].some(k=>m.expected[k]!==profile[k]))throw new UserError('선택한 계정이 변경되었습니다. 목록을 다시 읽고 선택해 주세요.');
  const bindings=(await chrome.storage.session.get('identityBindings')).identityBindings||{};
  const prior=bindings[bindingKey(profile)];
  if(prior?.origin&&isAutoIdentityOrigin(prior.origin))profile.identityOrigins=[...new Set([...profile.identityOrigins,prior.origin])];
  if(!await chrome.permissions.contains({origins:patternsFor(profile)}))throw new UserError('OCI 로그인 화면 접근을 먼저 허용해 주세요.');
  const fileHoldTabId=source.target==='file'&&!!source.handle&&!scope.incognito?await acquireFileHold(scope.windowId):null;
  try{
  let tab,activeIdentity=null,documentId=null;
  if(m.mode==='fill'){
    tab=(await chrome.tabs.query({active:true,windowId:scope.windowId}))[0];
    if(!tab||tab.incognito!==scope.incognito)throw new UserError('같은 창의 OCI 로그인 탭에서 다시 실행해 주세요.');
    const origin=tab?.url?new URL(tab.url).origin:'';
    if((isBrokerOrigin(origin)&&origin!==BROKER_ORIGIN)||(origin!==CONSOLE_ORIGIN&&!profile.identityOrigins.includes(origin)))throw new UserError('이 계정으로 확인한 OCI 로그인 탭에서 사용해 주세요. 먼저 자동 로그인을 한 번 실행할 수 있습니다.');
    if(origin!==CONSOLE_ORIGIN)activeIdentity=origin;
    documentId=(await chrome.webNavigation.getFrame({tabId:tab.id,frameId:0}))?.documentId;
  }else{
    // A spanning extension cannot load its own page in a private tab. The blank
    // placeholder stays in the caller's actual window and carries no secrets.
    tab=await chrome.tabs.create({windowId:scope.windowId,url:scope.incognito?'about:blank':chrome.runtime.getURL('launch.html'),active:true});
    if(tab.windowId!==scope.windowId||tab.incognito!==scope.incognito){await chrome.tabs.remove(tab.id);throw new UserError('같은 창에 로그인 탭을 열지 못했습니다. 다시 실행해 주세요.');}
    // tabs.create resolves before the first document finishes loading. Wait for
    // our own document before replacing it, so its initial navigation cannot
    // overwrite the OCI navigation in a newly attached browser target.
    await new Promise((resolve,reject)=>{
      let done=false;
      const end=error=>{if(done)return;done=true;clearTimeout(timer);chrome.tabs.onUpdated.removeListener(listener);error?reject(error):resolve();};
      const listener=(id,change)=>{if(id===tab.id&&change.status==='complete')end();};
      const timer=setTimeout(()=>end(new UserError('로그인 탭을 준비하지 못했습니다. 다시 실행해 주세요.')),10000);
      chrome.tabs.onUpdated.addListener(listener);
      chrome.tabs.get(tab.id).then(t=>{if(t.status==='complete')end();},()=>end(new UserError('로그인 탭이 닫혔습니다.')));
    });
  }
  // Bind the first navigation to the selected tenancy via Oracle's tenant URL.
  // Native account entry and exact existing-session selection remain fallbacks.
  const directTenancy=m.mode!=='fill';
  const j={profile,source:sourceRef(source),sourceFingerprint,vaultId:source.vaultId,sessionEpoch:source.sessionEpoch,fileHoldTabId,...scope,mode:m.mode==='fill'?'fill':'login',expiresAt:Date.now()+ttl,claims:{},applied:directTenancy?{tenancy:true}:{},directTenancy,tenancyVerified:directTenancy,activeOrigin:m.mode==='fill'?new URL(tab.url).origin:CONSOLE_ORIGIN,activeIdentity,documentId};
  trace(j,'start');
  await putJob(tab.id,j);await chrome.alarms.create(`expire:${tab.id}`,{when:j.expiresAt});await status(tab.id,'테넌시 로그인 화면을 여는 중입니다.');
  await chrome.action.setBadgeText({tabId:tab.id,text:'…'});await register();
  if(m.mode==='fill')await inject(tab.id,tab.url);else await chrome.tabs.update(tab.id,{url:tenancyLoginURL(profile.tenancy)});
  return {ok:true,tabId:tab.id};
  }catch(error){await releaseFileHold(fileHoldTabId);throw error;}
}
const stages=['sessionPick','newLogin','changeTenancy','tenancy','domainOpen','domainPick','domain','credentials','username','alternative','bypassChoice','bypass'];
const stageText={sessionPick:'일치하는 기존 OCI 세션 선택',newLogin:'다른 계정으로 새 로그인 시작',changeTenancy:'테넌시 선택 화면 열기',tenancy:'테넌시 입력',domainOpen:'Identity Domain 목록 열기',domainPick:'Identity Domain 항목 선택',domain:'Identity Domain 확인',credentials:'아이디·비밀번호 입력',username:'아이디 입력',alternative:'다른 인증 방식 선택',bypassChoice:'Bypass Code 방식 선택',bypass:'Bypass Code 입력'};
async function handle(m,s){
  if(s.id===chrome.runtime.id&&s.tab?.id&&s.url?.split(/[?#]/)[0]===fileHoldURL&&m.type==='FILE_HOLD_POLL'){
    const all=await chrome.storage.session.get(null);return {ok:true,busy:Object.entries(all).some(([k,j])=>k.startsWith('job:')&&j.fileHoldTabId===s.tab.id)};
  }
  if(isUI(s)){
    if(m.type==='VAULT_LOCK'){await lockVaults();return {ok:true};}
    if(m.type==='VAULT_TOUCH'){await touchVaults();return {ok:true};}
    if(m.type==='START')return start(m);
    if(m.type==='STATUS'){await expireVaults();const scope=validateLaunchWindow(m,await chrome.windows.get(m.windowId));const all=await chrome.storage.session.get(null);return {ok:true,items:Object.entries(all).filter(([k])=>k.startsWith('status:')).map(([,v])=>v).filter(v=>!!v.incognito===scope.incognito).sort((a,b)=>b.at-a.at).slice(0,12)};}
    if(m.type==='DIAGNOSTICS'){
      const scope=validateLaunchWindow(m,await chrome.windows.get(m.windowId));const all=await chrome.storage.session.get(null);const st=Object.entries(all).filter(([k])=>k.startsWith('status:')).map(([,v])=>v).filter(v=>v.profileId===m.profileId&&!!v.incognito===scope.incognito).sort((a,b)=>b.at-a.at)[0];
      const job=st&&all[`job:${st.tabId}`];return {ok:true,report:diagnosticReport(job?{...st,debug:snapshot(job)}:st,chrome.runtime.getManifest().version,scope.incognito)};
    }
    if(m.type==='BULK_ADD'){
      try{const base=await readSource();if(!base.writable)throw new Error('브라우저에서 팀 파일 쓰기를 허용해 주세요.');const ref=sourceRef(base);if(!m.source||m.source.target!==ref.target||(m.source.connection??null)!==ref.connection||m.source.vaultId!==base.vaultId||m.source.sessionEpoch!==base.sessionEpoch)throw new Error('저장 위치가 변경되었습니다. 일괄 등록을 다시 열어 주세요.');const next=appendBulkProfiles(base.profiles,m.profiles);await writeList(base,next);return {ok:true,count:m.profiles.length};}catch(e){throw new UserError(e.message);}
    }
    if(m.type==='CANCEL'){await finish(m.tabId,'자동 로그인을 중지했습니다.','stopped','cancelled');return {ok:true};}
    if(m.type==='REGISTER'){await register();return {ok:true};}
    return {ok:false};
  }
  if(s.id!==chrome.runtime.id||!s.tab?.id||s.frameId!==0)return {ok:false};
  const id=s.tab.id,j=await getJob(id);if(!j||!!s.tab.incognito!==!!j.incognito)return {ok:false};
  const origin=new URL(s.url).origin;
  const regional=isBrokerOrigin(origin)&&origin!==BROKER_ORIGIN;
  if(!regional&&isOAuthBridge(s.url))return {ok:false};
  if((origin===ENTRY_ORIGIN&&new URL(s.url).pathname!==ENTRY_PATH)||origin!==j.activeOrigin||(j.documentId&&s.documentId!==j.documentId))return {ok:false};
  if(regional&&!j.tenancyVerified)return {ok:false};
  if(regional){
    // MessageSender.url can retain the content script's original URL after
    // history.pushState. Confirm the live top-level document and path too.
    const frame=await chrome.webNavigation.getFrame({tabId:id,frameId:0}).catch(()=>null);
    if(!frame||frame.documentId!==s.documentId||!isRegionalDomainPage(frame.url)||new URL(frame.url).origin!==origin)return {ok:false};
  }
  const broker=origin===BROKER_ORIGIN;
  const identity=!regional&&((!broker&&origin===j.activeIdentity)||(broker&&j.tenancyVerified&&!!(j.sessionVerified||(j.applied.tenancy&&j.tenancyClaim))));
  // A regional broker never receives username/password/bypass data, even when
  // an imported profile lists that host as an identity origin.
  if(regional&&['CLAIM','APPLIED'].includes(m.type)&&!['domainOpen','domainPick','domain'].includes(m.stage))return {ok:false};
  if(m.type==='CONTEXT'){if(j.contentDocumentId!==s.documentId){j.contentDocumentId=s.documentId;trace(j,'content-ready');await putJob(id,j);}return {ok:true,context:{accountEntry:origin===ENTRY_ORIGIN,tenancy:j.profile.tenancy,identityDomain:j.profile.identityDomain,selectors:regional?Object.fromEntries(Object.entries(j.profile.selectors).filter(([k])=>['domain','submitDomain'].includes(k))):j.profile.selectors,identity,broker,domainOnly:regional,username:broker?j.profile.username:undefined,mode:j.mode,expiresAt:j.expiresAt,tenancyVerified:j.tenancyVerified,applied:Object.keys(j.applied)}};}
  if(m.type==='CLAIM'){
    // Re-read the encrypted source before releasing any stage fields. A team
    // password rotation, changed account or revoked file binding cancels this job.
    let failure='none';
    try{
      const fresh=await readList(j.source.target),p=fresh.profiles.find(p=>p.id===j.profile.id);
      failure=sourceDifference(j,fresh,p);
      if(failure==='none'&&await digest(new TextEncoder().encode(authenticationText(p)))!==j.sourceFingerprint)failure='authentication-changed';
    }catch(error){failure=sourceReadFailure(error);}
    if(failure!=='none'){
      j.sourceCheck=failure;await putJob(id,j);
      const reason=failure==='file-access-required'?'file-access-required':failure==='source-unreadable'?'source-unavailable':failure==='unlock-changed'?'unlock-changed':'vault-changed';
      const text=reason==='file-access-required'?'팀 파일 접근 권한이 끝났습니다. 팀 파일을 다시 연 뒤 로그인해 주세요.':reason==='source-unavailable'?'금고 파일을 다시 읽지 못했습니다. 파일 연결과 동기화 상태를 확인해 주세요.':reason==='unlock-changed'?'금고 잠금 상태가 변경되었습니다. 다시 잠금 해제해 주세요.':'금고의 인증 정보나 연결이 변경되어 중지했습니다. 최신 목록에서 다시 선택해 주세요.';
      await finish(id,text,'stopped',reason);return {ok:false};
    }
    const reentry=m.stage==='tenancy'&&j.claims.tenancy&&canReenterTenancy(j,await chrome.webNavigation.getFrame({tabId:id,frameId:0}).catch(()=>null));
    if(!stages.includes(m.stage)||(j.claims[m.stage]&&!reentry)||(['sessionPick','newLogin'].includes(m.stage)&&!broker)||(['credentials','username','alternative','bypassChoice','bypass'].includes(m.stage)&&!identity))return {ok:false};
    if(reentry)j.tenancyReentered=true;
    if(m.stage==='tenancy')j.tenancyClaim={origin,documentId:s.documentId};
    j.claims[m.stage]=true;trace(j,'claim',{stage:m.stage});await putJob(id,j);
    const fields={tenancy:{value:j.profile.tenancy},domain:{value:j.profile.identityDomain},credentials:{username:j.profile.username,password:j.profile.password},username:{value:j.profile.username},bypass:{value:j.profile.bypassCode}};
    await status(id,stageText[m.stage]+' 중',m.stage);return {ok:true,fields:fields[m.stage]||{}};
  }
  if(m.type==='APPLIED'){
    if(!j.claims[m.stage])return {ok:false};j.applied[m.stage]=true;
    trace(j,'applied',{stage:m.stage});
    if(m.stage==='tenancy'&&[CONSOLE_ORIGIN,ENTRY_ORIGIN,BROKER_ORIGIN].includes(origin))j.tenancyVerified=true;
    if(m.stage==='sessionPick'&&broker){j.sessionVerified=true;j.tenancyVerified=true;}
    await putJob(id,j);return {ok:true};
  }
  if(m.type==='ERROR'){await finish(id,'로그인 화면에서 오류나 모호한 입력란을 발견했습니다. 화면을 확인한 뒤 다시 시작해 주세요.','stopped','page-error');return {ok:true};}
  if(m.type==='COMPLETE'){
    if(origin!==CONSOLE_ORIGIN)return {ok:false};
    if(j.applied.credentials||j.sessionVerified){
      if(!j.incognito){const meta=await chrome.storage.session.get(['identityBindings','lastUsed']);const bindings=meta.identityBindings||{};const last=meta.lastUsed||{};
      if(j.activeIdentity&&(j.tenancyVerified||j.profile.identityOrigins.includes(j.activeIdentity)))bindings[bindingKey(j.profile)]={origin:j.activeIdentity,at:Date.now()};
      last[j.profile.id]=Date.now();await withVaultAccess(j.vaultId,j.sessionEpoch,()=>chrome.storage.session.set({identityBindings:bindings,lastUsed:last}));}
      await finish(id,j.sessionVerified&&!j.applied.credentials?'선택한 계정과 일치하는 기존 세션으로 콘솔 이동을 확인했습니다.':'콘솔 이동을 확인했습니다. 로그인된 계정은 콘솔에서 확인해 주세요.','complete');
    }else await finish(id,'이미 열려 있는 OCI 콘솔입니다. 계정을 확인하거나 로그아웃한 뒤 다시 시작해 주세요.','existing');
    return {ok:true};
  }
  return {ok:false};
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{if(isUI(s)&&['ONEDRIVE_BEGIN','ONEDRIVE_POLL','ONEDRIVE_CONNECT','ONEDRIVE_CANCEL'].includes(m?.type)){ready.then(()=>handleOneDrive(m)).then(reply,e=>reply({ok:false,error:e instanceof OneDriveError?e.message:'OneDrive 연결 설정을 확인해 주세요.',code:e instanceof OneDriveError?e.code:'CLOUD_ERROR'})).catch(()=>{});return true;}if(isUI(s)&&['UPDATE_STATUS','UPDATE_CHECK','UPDATE_DOWNLOAD','UPDATE_OPEN_INFO','UPDATE_AUTO'].includes(m?.type)){handleUpdate(m).then(reply,error=>reply({ok:false,error:error.message||'업데이트를 완료하지 못했습니다.'})).catch(()=>{});return true;}queue(s.tab?.id??'ui',()=>handle(m||{},s)).then(reply,e=>reply({ok:false,error:e instanceof UserError?e.message:'설정 파일과 OCI 접근 권한을 확인해 주세요.'})).catch(()=>{});return true;});
chrome.webNavigation.onCommitted.addListener(d=>queue(d.tabId,()=>committed(d)).catch(()=>{}));
chrome.webNavigation.onDOMContentLoaded.addListener(d=>{if(d.frameId===0)queue(d.tabId,()=>inject(d.tabId,d.url,d.documentId)).catch(()=>{});});
// Oracle's regional app can render the chooser with history.replaceState,
// retaining the OAuth document's original MessageSender.url and documentId.
chrome.webNavigation.onHistoryStateUpdated.addListener(d=>{if(d.frameId===0&&isRegionalDomainPage(d.url))queue(d.tabId,()=>inject(d.tabId,d.url,d.documentId)).catch(()=>{});});
chrome.tabs.onUpdated.addListener((id,c,t)=>{if(c.status==='complete')queue(id,()=>inject(id,t.url)).catch(()=>{});});
chrome.tabs.onRemoved.addListener(id=>queue(id,async()=>{await chrome.storage.session.remove([`job:${id}`,`status:${id}`]);await chrome.alarms.clear(`expire:${id}`);await chrome.alarms.clear(`recover-session:${id}`);}).catch(()=>{}));
chrome.storage.onChanged.addListener((changes,area)=>{if(area!=='session')return;for(const [key,value]of Object.entries(changes))if(key.startsWith('job:')&&value.oldValue?.fileHoldTabId&&!value.newValue)releaseFileHold(value.oldValue.fileHoldTabId).catch(()=>{});});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.get(null).then(all=>Promise.all(Object.entries(all).filter(([k,j])=>k.startsWith('job:')&&j.fileHoldTabId===id).map(([key])=>queue(Number(key.slice(4)),async()=>{const j=await getJob(Number(key.slice(4)));if(j?.fileHoldTabId===id)await finish(Number(key.slice(4)),'팀 파일 연결 탭이 닫혀 로그인을 중지했습니다. 다시 시작해 주세요.','stopped','file-access-required');})))).catch(()=>{}));
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='vault-expire'){expireVaults().catch(()=>{});return;}if(a.name.startsWith('expire:'))queue(Number(a.name.slice(7)),()=>finish(Number(a.name.slice(7)),'시간이 지났습니다. 다시 로그인해 주세요.')).catch(()=>{});else if(a.name.startsWith('recover-session:'))queue(Number(a.name.slice(16)),()=>recoverSession(Number(a.name.slice(16)))).catch(()=>{});});
chrome.permissions.onRemoved.addListener(()=>register().catch(()=>{}));
chrome.runtime.onInstalled.addListener(details=>ready.then(async()=>{await lockVaults();await chrome.storage.local.remove(['identityBindings','lastUsed']);if(details.reason==='update')await navigator.locks.request('oci-companion-onboarding',async()=>{const saved=await chrome.storage.local.get('onboarding');if(!Object.hasOwn(saved,'onboarding'))await chrome.storage.local.set({onboarding:{complete:true,version:1}});});await register();}).catch(()=>{}));
chrome.runtime.onStartup.addListener(()=>ready.then(async()=>{await lockVaults();await register();}).catch(()=>{}));
if(chrome.idle?.onStateChanged){try{chrome.idle.setDetectionInterval(300);chrome.idle.onStateChanged.addListener(state=>{if(state==='locked')lockVaults().catch(()=>{});});}catch{/* Unsupported browser/platform: vault activity expiry still applies. */}}

if(chrome.windows?.onRemoved)chrome.windows.onRemoved.addListener(()=>ready.then(async()=>{const windows=await chrome.windows.getAll();if(!windows.some(w=>w.type==='normal'))await lockVaults();}).catch(()=>{}));

installOneDriveService();
installUpdateService();
