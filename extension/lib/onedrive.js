import {appConfig,authKey,authURL,sharingToken,itemPath,downloadAllowed,fileMetadata,MS_ORIGINS,MS_SCOPE,MS_LEASE,VERIFY_URL} from './onedrive-model.js';
import {cloudEntryGet,cloudEntrySet,cloudCacheSet,handleEntryGet} from './db.js';
import {inspectVaultText,MAX_VAULT_BYTES} from './vault-crypto.js';
import {lockEpoch,withLockEpoch} from './vault-session.js';
const AUTH='onedriveAuth',PENDING='onedrivePending',RETRY='onedriveRetry',GRAPH='https://graph.microsoft.com/v1.0';
const select='?$select=id,name,size,eTag,file,parentReference,@microsoft.graph.downloadUrl';
export class OneDriveError extends Error{constructor(code,message){super(message);this.name='OneDriveError';this.code=code;}}
const authError=()=>new OneDriveError('CLOUD_AUTH','Microsoft 로그인이 필요합니다. OneDrive 연결에서 다시 로그인해 주세요.');
async function epoch(){return (await chrome.storage.session.get('vaultLockEpoch')).vaultLockEpoch;}
async function sameEpoch(value){if(!value||await epoch()!==value)throw authError();}
async function permitted(){if(!await chrome.permissions.contains({origins:MS_ORIGINS}))throw new OneDriveError('CLOUD_PERMISSION','OneDrive 연결에 필요한 Microsoft 사이트 접근을 허용해 주세요.');}
async function body(response,limit){
 const reader=response.body?.getReader();if(!reader)throw new OneDriveError('CLOUD_READ','OneDrive 응답을 읽지 못했습니다.');let size=0,parts=[];
 while(true){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>limit){await reader.cancel();throw new OneDriveError('CLOUD_SIZE','금고 또는 Microsoft 응답이 너무 큽니다.');}parts.push(x.value);}
 const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
async function request(url,options={},limit=65536){
 try{const response=await fetch(url,{...options,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});const text=await body(response,limit);return {status:response.status,ok:response.ok,text,retryAfter:response.headers.get('Retry-After')};}
 catch(e){if(e instanceof OneDriveError)throw e;throw new OneDriveError('CLOUD_NETWORK','OneDrive에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');}
}
function json(text){try{return JSON.parse(text);}catch{throw new OneDriveError('CLOUD_READ','Microsoft 응답을 확인하지 못했습니다. 다시 시도해 주세요.');}}
async function checkBackoff(config){const t=(await chrome.storage.session.get(RETRY))[RETRY]?.[authKey(config)];if(t>Date.now())throw new OneDriveError('CLOUD_BUSY','OneDrive 요청이 제한되었습니다. 잠시 후 다시 시도해 주세요.');}
async function backoff(config,response){const seconds=Math.max(5,Math.min(3600,Number(response.retryAfter)||10)),old=(await chrome.storage.session.get(RETRY))[RETRY]||{};await chrome.storage.session.set({[RETRY]:{...old,[authKey(config)]:Date.now()+seconds*1000}});throw new OneDriveError('CLOUD_BUSY','OneDrive 요청이 제한되었습니다. 잠시 후 다시 시도해 주세요.');}
async function tokenRequest(config,params){await checkBackoff(config);const r=await request(authURL(config,'token'),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.clientId,...params}).toString()});if(r.status===429)await backoff(config,r);return {response:r,data:json(r.text)};}
function validTokens(data){return data&&typeof data==='object'&&data.token_type?.toLowerCase()==='bearer'&&typeof data.access_token==='string'&&data.access_token.length>10&&data.access_token.length<32768&&typeof data.refresh_token==='string'&&data.refresh_token.length>10&&data.refresh_token.length<32768&&Number.isFinite(data.expires_in)&&data.expires_in>=60&&data.expires_in<=86400;}
async function saveAuth(config,data,lease,expected,nonce=null){
 if(!validTokens(data))throw authError();
 return withLockEpoch(expected,async()=>{if(nonce&&(await chrome.storage.session.get(PENDING))[PENDING]?.nonce!==nonce)throw authError();const saved=(await chrome.storage.session.get(AUTH))[AUTH]||{},key=authKey(config),now=Date.now();const next={...appConfig(config),access:data.access_token,refresh:data.refresh_token,tokenExpiresAt:now+data.expires_in*1000,expiresAt:lease,epoch:expected};await chrome.storage.session.set({[AUTH]:{...saved,[key]:next}});if(nonce){await chrome.storage.session.remove(PENDING);await chrome.alarms.clear('onedrive-device-expire');}await chrome.alarms.create('onedrive-auth-expire',{when:Math.min(...Object.values({...saved,[key]:next}).map(x=>x.expiresAt))});return next;});
}
async function authorized(config){
 await permitted();return navigator.locks.request('oci-onedrive-auth:'+authKey(config),async()=>{
  const all=(await chrome.storage.session.get(AUTH))[AUTH]||{},entry=all[authKey(config)];
  if(!entry||entry.expiresAt<=Date.now())throw authError();await sameEpoch(entry.epoch);
  if(entry.tokenExpiresAt>Date.now()+60000)return entry;
  const {response,data}=await tokenRequest(config,{grant_type:'refresh_token',refresh_token:entry.refresh,scope:MS_SCOPE});
  if(!data.refresh_token)data.refresh_token=entry.refresh;if(!response.ok||!validTokens(data))throw authError();return saveAuth(config,data,entry.expiresAt,entry.epoch);
 });
}
async function graph(path,config){
 await checkBackoff(config);const auth=await authorized(config),r=await request(GRAPH+path,{headers:{Authorization:'Bearer '+auth.access,Accept:'application/json'}});await sameEpoch(auth.epoch);
 if(r.status===401){await withLockEpoch(auth.epoch,async()=>{const all=(await chrome.storage.session.get(AUTH))[AUTH]||{};if(all[authKey(config)]?.access===auth.access){delete all[authKey(config)];await chrome.storage.session.set({[AUTH]:all});}});throw authError();}if(r.status===403)throw new OneDriveError('CLOUD_DENIED','이 Microsoft 계정의 파일 접근과 앱 동의 권한을 확인해 주세요.');
 if(r.status===429)await backoff(config,r);if(r.status===404)throw new OneDriveError('CLOUD_MISSING','OneDrive 파일을 찾지 못했습니다. 공유 권한과 파일 연결을 확인해 주세요.');
 if(!r.ok)throw new OneDriveError('CLOUD_READ',r.status===429?'OneDrive 요청이 많습니다. 잠시 후 다시 시도해 주세요.':'OneDrive에서 파일 정보를 읽지 못했습니다.');return json(r.text);
}
function encrypted(text){const p=inspectVaultText(text);if(p.kind!=='encrypted')throw new OneDriveError('CLOUD_ENCRYPTED','PC에서 암호화한 금고 파일만 OneDrive로 연결할 수 있습니다.');return p;}
async function fetchFile(binding,cache){
 const config=appConfig(binding),metadata=fileMetadata(await graph(itemPath(binding)+select,config),binding,MAX_VAULT_BYTES);let text;
 if(cache?.etag===metadata.etag&&typeof cache.text==='string'){text=cache.text;encrypted(text);}
 else{
  if(!downloadAllowed(metadata.downloadURL))throw new OneDriveError('CLOUD_DOWNLOAD','Microsoft의 파일 다운로드 주소를 확인하지 못했습니다.');
  const auth=await authorized(config),r=await request(metadata.downloadURL,{},MAX_VAULT_BYTES);await sameEpoch(auth.epoch);if(!r.ok)throw new OneDriveError('CLOUD_READ','OneDrive 금고 파일을 내려받지 못했습니다.');text=r.text;encrypted(text);
  const after=fileMetadata(await graph(itemPath(binding)+select,config),binding,MAX_VAULT_BYTES);if(after.etag!==metadata.etag)throw new OneDriveError('CLOUD_CHANGED','동기화 중 파일이 변경됐습니다. 최신 파일을 다시 읽어 주세요.');
 }
 return {text,etag:metadata.etag,label:metadata.label};
}
export async function readOneDrive(target){
 return navigator.locks.request('oci-onedrive-file:'+target,async()=>{
  const record=await cloudEntryGet(target);if(!record)throw new OneDriveError('CLOUD_NOT_CONNECTED','OneDrive 파일을 연결해 주세요.');
  const data=await fetchFile(record,record);if((await cloudEntryGet(target))?.key!==record.key)throw new OneDriveError('CLOUD_CHANGED','금고 연결이 변경되었습니다. 다시 열어 주세요.');if(data.text!==record.text||data.etag!==record.etag||data.label!==record.label)await cloudCacheSet(target,record.key,data);
  return {...encrypted(data.text),text:data.text,label:data.label,connection:JSON.stringify(['onedrive',record.key]),transport:'onedrive',writable:false};
 });
}
export async function beginAuth(raw){
 await permitted();const config=appConfig(raw),expected=await lockEpoch();
 const r=await request(authURL(config,'devicecode'),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.clientId,scope:MS_SCOPE}).toString()});const d=json(r.text);
 if(!r.ok)throw new OneDriveError('CLOUD_APP','Microsoft 앱 등록의 Client ID와 공개 클라이언트 흐름 설정을 확인해 주세요.');
 if(typeof d.device_code!=='string'||d.device_code.length>32768||!(/^[A-Z0-9-]{4,16}$/).test(d.user_code)||!Number.isFinite(d.expires_in)||d.expires_in<30||d.expires_in>1800)throw authError();
 const pending={...config,nonce:crypto.randomUUID(),epoch:expected,device:d.device_code,code:d.user_code,expiresAt:Date.now()+d.expires_in*1000,interval:Math.max(5,Math.min(60,d.interval||5)),nextPollAt:0};await withLockEpoch(expected,async()=>{await chrome.storage.session.set({[PENDING]:pending});await chrome.alarms.create('onedrive-device-expire',{when:pending.expiresAt});});return {nonce:pending.nonce,code:pending.code,verificationURL:VERIFY_URL,expiresAt:pending.expiresAt};
}
export async function pollAuth(nonce){
 return navigator.locks.request('oci-onedrive-device-poll',async()=>{
  const p=(await chrome.storage.session.get(PENDING))[PENDING];if(!p||p.nonce!==nonce||p.expiresAt<=Date.now())throw new OneDriveError('CLOUD_EXPIRED','Microsoft 인증 코드가 만료됐습니다. 로그인을 다시 시작해 주세요.');await sameEpoch(p.epoch);
  if(p.nextPollAt>Date.now())return {pending:true};p.nextPollAt=Date.now()+p.interval*1000;await withLockEpoch(p.epoch,()=>chrome.storage.session.set({[PENDING]:p}));
  const {response,data}=await tokenRequest(p,{grant_type:'urn:ietf:params:oauth:grant-type:device_code',device_code:p.device});await sameEpoch(p.epoch);
  const current=(await chrome.storage.session.get(PENDING))[PENDING];if(current?.nonce!==p.nonce)throw authError();
  if(data.error==='authorization_pending')return {pending:true};if(data.error==='slow_down'){await withLockEpoch(p.epoch,()=>chrome.storage.session.set({[PENDING]:{...p,interval:Math.min(60,p.interval+5),nextPollAt:Date.now()+(p.interval+5)*1000}}));return {pending:true};}
  if(!response.ok)throw new OneDriveError('CLOUD_AUTH_FAILED','Microsoft 인증이 완료되지 않았습니다. 동의 여부와 코드를 확인해 주세요.');
  await saveAuth(p,data,Date.now()+MS_LEASE,p.epoch,p.nonce);return {authenticated:true};
 });
}
export async function connectOneDrive(target,raw,link,expectedKey){
 if(!['team','cli'].includes(target))throw new Error('연결할 금고를 확인해 주세요.');const config=appConfig(raw),existing=await cloudEntryGet(target);let record;
 if(link){const item=fileMetadata(await graph('/shares/'+sharingToken(link)+'/driveItem',config),null,MAX_VAULT_BYTES);record={...config,driveId:item.driveId,itemId:item.itemId,key:crypto.randomUUID()};}
 else{if(!existing||authKey(existing)!==authKey(config))throw new OneDriveError('CLOUD_LINK','처음 연결할 OneDrive 파일의 공유 링크를 입력해 주세요.');record={...existing,...config};}
 const data=await fetchFile(record,null);await cloudEntrySet(target,{...record,...data},expectedKey);await chrome.storage.local.set({[target==='cli'?'cliChangedAt':'teamChangedAt']:Date.now()});return {label:data.label};
}
export async function handleOneDrive(m){
 if(m.type==='ONEDRIVE_BEGIN')return {ok:true,...await beginAuth(m.config)};
 if(m.type==='ONEDRIVE_POLL')return {ok:true,...await pollAuth(m.nonce)};
 if(m.type==='ONEDRIVE_CONNECT')return {ok:true,...await connectOneDrive(m.target,m.config,m.link,m.expectedKey)};
 if(m.type==='ONEDRIVE_CANCEL'){const p=(await chrome.storage.session.get(PENDING))[PENDING];if(p?.nonce===m.nonce)await withLockEpoch(p.epoch,async()=>{if((await chrome.storage.session.get(PENDING))[PENDING]?.nonce===m.nonce){await chrome.storage.session.remove(PENDING);await chrome.alarms.clear('onedrive-device-expire');}});return {ok:true};}
 return {ok:false};
}

export async function expireOneDrive(){const expected=await epoch();if(!expected)return;await withLockEpoch(expected,async()=>{const s=await chrome.storage.session.get([AUTH,PENDING]),auth=Object.fromEntries(Object.entries(s[AUTH]||{}).filter(([,v])=>v.epoch===expected&&v.expiresAt>Date.now()));if(Object.keys(auth).length){await chrome.storage.session.set({[AUTH]:auth});await chrome.alarms.create('onedrive-auth-expire',{when:Math.min(...Object.values(auth).map(v=>v.expiresAt))});}else{await chrome.storage.session.remove(AUTH);await chrome.alarms.clear('onedrive-auth-expire');}if(s[PENDING]&&(s[PENDING].epoch!==expected||s[PENDING].expiresAt<=Date.now())){await chrome.storage.session.remove(PENDING);await chrome.alarms.clear('onedrive-device-expire');}});}
export function installOneDriveService(){expireOneDrive().catch(()=>{});chrome.alarms.onAlarm.addListener(a=>{if(['onedrive-auth-expire','onedrive-device-expire'].includes(a.name))expireOneDrive().catch(()=>{});});}
