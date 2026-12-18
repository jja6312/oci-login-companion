import {handleEntryGet} from './db.js';
import {MS_ORIGINS,VERIFY_URL,appConfig,sharingToken} from './onedrive-model.js';
import {icon} from './icons.js';
const node=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
export async function openOneDrive(target,{connected=async()=>{}}={}){
 if(document.body.classList.contains('popup')){await chrome.tabs.create({url:chrome.runtime.getURL('options.html')+'?onedrive='+encodeURIComponent(target)});return;}
 if(document.querySelector('.onedrive-dialog'))return;
 const entry=await handleEntryGet(target),saved=entry.cloud;const dialog=node('dialog');dialog.className='onedrive-dialog';dialog.setAttribute('aria-labelledby','onedrive-title');
 const form=node('form'),head=node('div');head.className='dialog-heading';const title=node('h2','OneDrive '+(target==='cli'?'CLI':'팀')+' 파일');title.id='onedrive-title';const close=node('button');close.type='button';close.className='icon-button';close.setAttribute('aria-label','닫기');close.append(icon('X'));head.append(title,close);form.append(head);
 const body=node('div');body.className='dialog-scroll onedrive-body';const intro=node('p','기존 암호화 파일을 연결합니다. 최신 파일을 읽으며, 수정은 PC에서 진행합니다.');intro.className='muted';body.append(intro);
 const inputs=node('div');const field=(text,name,value='')=>{const label=node('label',text),input=node('input');input.name=name;input.value=value;input.autocomplete='off';input.spellcheck=false;input.required=name!=='link';input.maxLength=name==='link'?4096:80;label.append(input);inputs.append(label);return input;};
 const client=field('Microsoft 앱 Client ID','clientId',saved?.clientId||''),tenant=field('조직의 Tenant ID · 개인 계정은 consumers','tenant',saved?.tenant||''),link=field(saved?'다른 파일의 공유 링크 · 기존 파일이면 비워 두세요':'OneDrive 파일의 공유 링크','link');if(!saved)link.required=true;
 const setup=node('a','Microsoft 앱 등록 안내');setup.href='https://github.com/jja6312/oci-login-companion/blob/main/docs/ONEDRIVE.md';setup.target='_blank';setup.rel='noopener noreferrer';inputs.append(setup);body.append(inputs);
 const auth=node('section');auth.hidden=true;const explanation=node('p','아래 코드를 Microsoft 로그인 화면에 입력하고, 파일 접근 동의를 확인해 주세요.');auth.append(explanation);const code=node('strong');code.className='onedrive-code';code.setAttribute('aria-label','Microsoft 인증 코드');auth.append(code);
 const actions=node('div');actions.className='button-row';const copy=node('button','코드 복사'),open=node('button','Microsoft 로그인 열기');copy.type=open.type='button';copy.className=open.className='secondary';actions.append(copy,open);auth.append(actions);body.append(auth);
 const note=node('p','Microsoft 공유 링크 조회의 최소 권한은 Files.ReadWrite입니다. 이 연결은 파일 읽기만 수행하며 OCI 비밀번호와 금고 암호를 Microsoft 로그인에 보내지 않습니다.');note.className='muted';body.append(note);form.append(body);
 const status=node('p');status.className='error-text onedrive-status';status.setAttribute('role','status');form.append(status);const footer=node('footer');footer.className='dialog-footer';const cancel=node('button','취소'),submit=node('button','OneDrive 연결');cancel.type='button';cancel.className='secondary';submit.type='submit';submit.className='primary';footer.append(cancel,submit);form.append(footer);dialog.append(form);document.body.append(dialog);
 let busy=false,nonce=null,live=true,draft=null;
 const send=async(type,extra={})=>{const r=await chrome.runtime.sendMessage({type,...extra});if(!r?.ok){const e=new Error(r?.error||'OneDrive 연결을 완료하지 못했습니다.');e.code=r?.code;throw e;}return r;};
 const end=()=>{if(!live)return;live=false;if(nonce)send('ONEDRIVE_CANCEL',{nonce}).catch(()=>{});link.value='';code.textContent='';chrome.storage.onChanged.removeListener(onLock);dialog.close();dialog.remove();};
 const onLock=(changes,area)=>{if(area==='session'&&changes.vaultLockEpoch?.oldValue&&changes.vaultLockEpoch.newValue!==changes.vaultLockEpoch.oldValue)end();};chrome.storage.onChanged.addListener(onLock);
 close.onclick=cancel.onclick=end;dialog.addEventListener('cancel',e=>{e.preventDefault();end();});copy.onclick=()=>navigator.clipboard.writeText(code.textContent).then(()=>{status.textContent='코드를 복사했습니다.';}).catch(()=>{status.textContent='화면의 코드를 직접 입력해 주세요.';});open.onclick=()=>chrome.tabs.create({url:VERIFY_URL}).catch(()=>{status.textContent='주소창에서 microsoft.com/devicelogin을 열어 주세요.';});
 const connect=()=>send('ONEDRIVE_CONNECT',{target,config:draft,link:link.value.trim(),expectedKey:entry.key});
 form.onsubmit=e=>{
  e.preventDefault();if(busy)return;
  if(!nonce){try{draft=appConfig({clientId:client.value.trim(),tenant:tenant.value.trim()});if(link.value.trim())sharingToken(link.value.trim());}catch(e){status.textContent=e.message;return;}}
  // Permission request starts in the actual button gesture, before any await.
  const permission=nonce?Promise.resolve(true):chrome.permissions.request({origins:MS_ORIGINS});
  busy=true;submit.disabled=true;status.textContent='연결 확인 중…';
  (async()=>{try{
   if(!await permission)throw new Error('Microsoft 사이트 접근을 허용해야 OneDrive 파일을 연결할 수 있습니다.');
   if(!live)return;
   if(nonce){const r=await send('ONEDRIVE_POLL',{nonce});if(!live)return;if(r.pending){status.textContent='Microsoft 로그인을 완료한 뒤 다시 확인해 주세요. 확인 요청은 5초 이상 간격으로 처리합니다.';return;}nonce=null;await connect();}
   else{
    draft=appConfig({clientId:client.value.trim(),tenant:tenant.value.trim()});
    try{await connect();}catch(error){if(error.code!=='CLOUD_AUTH')throw error;const r=await send('ONEDRIVE_BEGIN',{config:draft});if(!live){send('ONEDRIVE_CANCEL',{nonce:r.nonce}).catch(()=>{});return;}nonce=r.nonce;code.textContent=r.code;inputs.hidden=true;auth.hidden=false;submit.textContent='인증 완료 후 연결';status.textContent='Microsoft에서 인증한 뒤 아래 버튼을 누르세요.';return;}
   }
   if(!live)return;end();await connected();
  }catch(error){if(live){status.textContent=error.message;if(['CLOUD_EXPIRED','CLOUD_AUTH_FAILED'].includes(error.code)){if(nonce)send('ONEDRIVE_CANCEL',{nonce}).catch(()=>{});nonce=null;inputs.hidden=false;auth.hidden=true;code.textContent='';submit.textContent='OneDrive 연결';}}}
  finally{busy=false;submit.disabled=false;}})();
 };
 dialog.showModal();client.focus();
}
export function oneDriveButton(label,target,options={}){const b=node('button',label);b.type='button';b.className='secondary';b.onclick=()=>openOneDrive(target,options).catch(e=>options.failed?.(e));return b;}
