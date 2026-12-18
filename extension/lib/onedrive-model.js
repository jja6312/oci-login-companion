export const MS_ORIGINS=['https://login.microsoftonline.com/*','https://graph.microsoft.com/*','https://*.sharepoint.com/*','https://*.1drv.com/*','https://onedrive.live.com/*'];
export const MS_SCOPE='https://graph.microsoft.com/Files.ReadWrite offline_access';
export const MS_LEASE=14*60*60*1000;
export const VERIFY_URL='https://microsoft.com/devicelogin';
export function appConfig(raw){
 const clientId=String(raw?.clientId||'').trim().toLowerCase(),tenant=String(raw?.tenant||'organizations').trim().toLowerCase();
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(clientId))throw new Error('Microsoft 앱의 Client ID를 확인해 주세요.');
 if(!['organizations','consumers','common'].includes(tenant)&&!(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/).test(tenant))throw new Error('조직 ID 또는 organizations/common/consumers를 입력해 주세요.');
 return {clientId,tenant};
}
export const authKey=config=>{const c=appConfig(config);return c.tenant+':'+c.clientId;};
export const authURL=(config,kind)=>{if(!['devicecode','token'].includes(kind))throw new Error('지원하지 않는 인증 요청입니다.');return 'https://login.microsoftonline.com/'+appConfig(config).tenant+'/oauth2/v2.0/'+kind;};
export function sharingToken(value){
 if(typeof value!=='string'||value.length>4096)throw new Error('OneDrive 파일의 공유 링크를 확인해 주세요.');
 let u;try{u=new URL(value.trim());}catch{throw new Error('OneDrive 공유 링크를 입력해 주세요.');}
 if(u.protocol!=='https:'||u.port||u.username||u.password||!(['1drv.ms','onedrive.live.com'].includes(u.hostname)||u.hostname.endsWith('.sharepoint.com')))throw new Error('Microsoft OneDrive 또는 SharePoint의 HTTPS 파일 링크만 연결할 수 있습니다.');
 const bytes=new TextEncoder().encode(u.href);let s='';for(const b of bytes)s+=String.fromCharCode(b);return 'u!'+btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function itemPath(binding){
 for(const value of [binding?.driveId,binding?.itemId])if(typeof value!=='string'||!value||value.length>512||/[\x00-\x20\x7f]/.test(value))throw new Error('OneDrive 파일 연결을 다시 확인해 주세요.');
 return '/drives/'+encodeURIComponent(binding.driveId)+'/items/'+encodeURIComponent(binding.itemId);
}
export function downloadAllowed(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&(u.hostname==='onedrive.live.com'||u.hostname.endsWith('.sharepoint.com')||u.hostname.endsWith('.1drv.com'));}catch{return false;}}
export function fileMetadata(raw,binding,max){
 const item=raw?.remoteItem||raw;
 if(!item?.file||item.folder||!Number.isSafeInteger(item.size)||item.size<1||item.size>max||typeof item.eTag!=='string'||!item.eTag||item.eTag.length>1024||/[\r\n]/.test(item.eTag))throw new Error('1 MiB 이하의 암호화 금고 파일을 선택해 주세요.');
 const result={driveId:item.parentReference?.driveId,itemId:item.id,label:typeof item.name==='string'?item.name.slice(0,255):'OneDrive 금고',etag:item.eTag,size:item.size,downloadURL:item['@microsoft.graph.downloadUrl']};itemPath(result);
 if(binding&&(result.driveId!==binding.driveId||result.itemId!==binding.itemId))throw new Error('OneDrive 파일 연결이 변경되었습니다. 다시 연결해 주세요.');
 return result;
}
