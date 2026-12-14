import {UPDATE_API,UPDATE_API_ORIGINS,UPDATE_DOWNLOAD_ORIGINS,RELEASE_ROOT,MAX_INSTALLER_BYTES,UPDATE_INTERVAL_MS,compareVersions,parseRelease,validateRelease,allowedAssetResponse,installerHash,dataDownloadURL,decodeDownloadURL} from './updates.js';
export const UPDATE_STATE='companionUpdate';
let busy=false;
const current=()=>chrome.runtime.getManifest().version;
const can=permissions=>chrome.permissions.contains(permissions).catch(()=>false);
async function saved(){return (await chrome.storage.local.get(UPDATE_STATE))[UPDATE_STATE]||{};}
async function patch(change){const next={...await saved(),...change};await chrome.storage.local.set({[UPDATE_STATE]:next});return next;}
async function timedFetch(url,accept){return fetch(url,{headers:{Accept:accept},credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(30000)});}
async function refreshDownload(state){
 const d=state.download;if(!d?.id||!await can({permissions:['downloads']}))return state;
 let items;try{items=await chrome.downloads.search({id:d.id});}catch{return {...state,download:{...d,phase:'missing',ready:false}};}const [item]=items;if(!item)return {...state,download:{...d,phase:'missing',ready:false}};
 const safe=['safe','accepted','allowlistedByPolicy','deepScannedSafe'].includes(item.danger);
 return {...state,download:{...d,phase:!item.exists&&item.state==='complete'?'missing':item.state==='interrupted'?'interrupted':!safe?'review':item.state==='complete'?'complete':'saving',opened:item.opened===true,ready:item.exists===true&&item.state==='complete'&&safe}};
}
export async function updateStatus(){
 let state=await refreshDownload(await saved());let release=null;try{release=validateRelease(state.release,current());}catch{}
 if(state.download){const d=state.download;try{if(!release?.available||d.version!==release.version||d.sha256!==release.sha256||d.tag!==release.tag||d.bytes!==release.bytes||compareVersions(d.version,current())<=0)state={...state,download:null};}catch{state={...state,download:null};}}
 const permitted=await can({origins:UPDATE_API_ORIGINS});
 return {current:current(),release,permitted,auto:state.auto!==false,busy,checkedAt:state.checkedAt||null,error:state.error||'',download:state.download||null};
}
export async function checkUpdate(){
 if(busy)return updateStatus();busy=true;
 try{if(!await can({origins:UPDATE_API_ORIGINS}))throw new Error('업데이트 확인을 위한 GitHub 접속을 허용해 주세요.');await patch({error:''});const response=await timedFetch(UPDATE_API,'application/vnd.github+json');if(!response.ok)throw new Error(response.status===403||response.status===429?'GitHub 확인 요청이 많습니다. 잠시 후 다시 시도해 주세요.':'최신 버전 정보를 불러오지 못했습니다.');const text=await response.text();if(text.length>262144)throw new Error('업데이트 응답이 너무 큽니다.');const release=parseRelease(JSON.parse(text),current());const old=(await saved()).download;const download=old&&release.available&&old.version===release.version&&old.sha256===release.sha256&&old.tag===release.tag&&old.bytes===release.bytes?old:null;await patch({release,download,checkedAt:Date.now(),error:''});}
 catch(error){await patch({error:['AbortError','TimeoutError'].includes(error.name)?'업데이트 확인 시간이 초과되었습니다. 다시 시도해 주세요.':error instanceof TypeError?'인터넷 연결을 확인한 뒤 다시 시도해 주세요.':error instanceof SyntaxError?'버전 정보를 읽지 못했습니다. 다시 시도해 주세요.':error.message||'인터넷 연결을 확인한 뒤 다시 시도해 주세요.'});}
 finally{busy=false;}return updateStatus();
}
export async function downloadUpdate(){
 if(busy)return updateStatus();busy=true;
 try{
  if(!await can({origins:[...UPDATE_API_ORIGINS,...UPDATE_DOWNLOAD_ORIGINS],permissions:['downloads']}))throw new Error('설치 파일 다운로드 권한을 허용해 주세요.');
  const release=validateRelease((await saved()).release,current());if(!release.available)throw new Error('이미 최신 버전입니다.');
  const startedAt=Date.now();await patch({error:'',download:{version:release.version,tag:release.tag,sha256:release.sha256,bytes:release.bytes,received:0,phase:'fetching',startedAt}});
  const response=await timedFetch(release.assetURL,'application/octet-stream');if(!response.ok||!allowedAssetResponse(response.url))throw new Error('공식 설치 파일을 다운로드하지 못했습니다.');
  const reader=response.body?.getReader();if(!reader)throw new Error('설치 파일을 읽지 못했습니다.');let count=0,chunks=[],last=0;
  while(true){const part=await reader.read();if(part.done)break;count+=part.value.byteLength;if(count>release.bytes||count>MAX_INSTALLER_BYTES){await reader.cancel();throw new Error('설치 파일 크기가 검증 정보와 다릅니다.');}chunks.push(part.value);if(Date.now()-last>250){last=Date.now();const state=await saved();await patch({download:{...state.download,received:count}});}}
  const bytes=new Uint8Array(count);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}chunks=[];
  if(count!==release.bytes||await installerHash(bytes)!==release.sha256)throw new Error('설치 파일 검증에 실패했습니다. 파일을 실행하지 않습니다.');
  const id=await chrome.downloads.download({url:dataDownloadURL(bytes),filename:'OCI Companion/'+release.tag+'/Install.cmd',conflictAction:'uniquify',saveAs:false});
  await patch({download:{version:release.version,tag:release.tag,sha256:release.sha256,bytes:release.bytes,received:count,id,phase:'saving',startedAt,verified:true},error:''});
 }catch(error){await patch({download:null,error:['AbortError','TimeoutError'].includes(error.name)?'설치 파일 다운로드 시간이 초과되었습니다.':error.message||'설치 파일을 다운로드하지 못했습니다.'});}
 finally{busy=false;}return updateStatus();
}
export async function updateOpenInfo(){
 const state=await updateStatus(),d=state.download;if(!d?.ready||!d.verified||!state.release?.available||d.version!==state.release.version||d.sha256!==state.release.sha256)throw new Error('다운로드 완료와 브라우저의 파일 보관 확인이 필요합니다.');
 const [item]=await chrome.downloads.search({id:d.id});
 if(item?.byExtensionId!==chrome.runtime.id||!item.filename.replaceAll('\\','/').includes('/OCI Companion/'+d.tag+'/')||!(/\/Install(?: \(\d+\))?\.cmd$/).test(item.filename.replaceAll('\\','/'))||await installerHash(decodeDownloadURL(item.url))!==d.sha256)throw new Error('이 확장에서 검증한 설치 파일을 확인하지 못했습니다.');
 return {id:d.id,version:d.version};
}
export async function handleUpdate(message){
 if(message.type==='UPDATE_STATUS')return {ok:true,state:await updateStatus()};
 if(message.type==='UPDATE_CHECK')return {ok:true,state:await checkUpdate()};
 if(message.type==='UPDATE_DOWNLOAD')return {ok:true,state:await downloadUpdate()};
 if(message.type==='UPDATE_OPEN_INFO')return {ok:true,...await updateOpenInfo()};
 if(message.type==='UPDATE_AUTO'){await patch({auto:message.enabled===true});return {ok:true,state:await updateStatus()};}
 return {ok:false};
}
export async function automaticUpdate(){
 const state=await saved();if(busy||state.auto===false||Date.now()-(state.checkedAt||0)<UPDATE_INTERVAL_MS||!await can({origins:UPDATE_API_ORIGINS}))return;
 if(!(await chrome.windows.getAll()).some(w=>!w.incognito))return;
 await checkUpdate();
}
export function installUpdateService(){
 chrome.alarms.create('companion-update-check',{periodInMinutes:360}).catch(()=>{});
 chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='companion-update-check')automaticUpdate().catch(()=>{});});
 chrome.downloads?.onChanged?.addListener(delta=>{saved().then(state=>{if(state.download?.id===delta.id)return refreshDownload(state).then(next=>patch({download:next.download}));}).catch(()=>{});});
 chrome.permissions.onAdded.addListener(()=>automaticUpdate().catch(()=>{}));
 automaticUpdate().catch(()=>{});
}
