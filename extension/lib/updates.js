export const UPDATE_API='https://api.github.com/repos/jja6312/oci-login-companion/releases/latest';
export const UPDATE_API_ORIGINS=['https://api.github.com/*'];
export const UPDATE_DOWNLOAD_ORIGINS=['https://github.com/*','https://release-assets.githubusercontent.com/*'];
export const RELEASE_ROOT='https://github.com/jja6312/oci-login-companion/releases';
export const MAX_INSTALLER_BYTES=2*1024*1024;
export const UPDATE_INTERVAL_MS=6*60*60*1000;
const versionRE=/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
export function compareVersions(a,b){if(!versionRE.test(a)||!versionRE.test(b))throw new Error('버전 정보를 확인하지 못했습니다.');const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0;}
export function validateRelease(value,current){
 if(!value||!versionRE.test(value.version)||!/^v\d+\.\d+\.\d+-r[1-9]\d{0,4}$/.test(value.tag)||!value.tag.startsWith('v'+value.version+'-r'))throw new Error('공식 업데이트 버전 형식이 아닙니다.');
 if(value.url!==RELEASE_ROOT+'/tag/'+value.tag||value.assetURL!==RELEASE_ROOT+'/download/'+value.tag+'/Install.cmd'||!Number.isInteger(value.bytes)||value.bytes<1||value.bytes>MAX_INSTALLER_BYTES||!(/^[a-f0-9]{64}$/).test(value.sha256))throw new Error('공식 설치 파일의 검증 정보가 올바르지 않습니다.');
 return {version:value.version,tag:value.tag,url:value.url,assetURL:value.assetURL,bytes:value.bytes,sha256:value.sha256,available:compareVersions(value.version,current)>0};
}
export function parseRelease(raw,current){
 if(raw?.draft!==false||raw.prerelease!==false||typeof raw.tag_name!=='string')throw new Error('정식 업데이트 정보를 찾지 못했습니다.');
 const match=/^v(\d+\.\d+\.\d+)-r[1-9]\d{0,4}$/.exec(raw.tag_name),assets=(Array.isArray(raw.assets)?raw.assets:[]).filter(a=>a.name==='Install.cmd'&&a.state==='uploaded');
 if(!match||assets.length!==1)throw new Error('정식 설치 파일을 찾지 못했습니다.');
 const a=assets[0];if(typeof a.digest!=='string'||!a.digest.startsWith('sha256:'))throw new Error('설치 파일의 SHA-256 검증 정보를 찾지 못했습니다.');
 return validateRelease({version:match[1],tag:raw.tag_name,url:raw.html_url,assetURL:a.browser_download_url,bytes:a.size,sha256:a.digest.slice(7)},current);
}
export function allowedAssetResponse(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['github.com','release-assets.githubusercontent.com'].includes(u.hostname);}catch{return false;}}
export async function installerHash(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export function dataDownloadURL(bytes){let raw='';for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));return 'data:application/octet-stream;base64,'+btoa(raw);}
export function decodeDownloadURL(url){const prefix='data:application/octet-stream;base64,';if(typeof url!=='string'||!url.startsWith(prefix)||url.length>prefix.length+Math.ceil(MAX_INSTALLER_BYTES/3)*4)throw new Error('이 확장에서 검증한 다운로드가 아닙니다.');return Uint8Array.from(atob(url.slice(prefix.length)),c=>c.charCodeAt(0));}
