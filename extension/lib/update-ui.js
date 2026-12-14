import {icon} from './icons.js';
import {UPDATE_API_ORIGINS,UPDATE_DOWNLOAD_ORIGINS,RELEASE_ROOT} from './updates.js';

export function bindUpdateUI(){
 const windowsPlatform=/Windows|Win32|Win64/i.test(navigator.userAgent+' '+navigator.platform);
 const trigger=document.createElement('button');trigger.id='updates-open';trigger.type='button';trigger.className='icon-button';trigger.title='업데이트';trigger.setAttribute('aria-label','업데이트 확인');trigger.setAttribute('aria-haspopup','dialog');trigger.replaceChildren(icon('Download'));
 document.getElementById('lock-vault').before(trigger);
 const panel=document.createElement('section');panel.id='update-panel';panel.className='update-panel';panel.popover='auto';panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','update-title');
 panel.innerHTML='<header><h2 id="update-title">업데이트</h2><button id="update-close" class="icon-button" aria-label="업데이트 닫기" type="button"></button></header><p id="update-versions" class="muted"></p><p id="update-status" role="status" aria-live="polite"></p><progress id="update-progress" max="100" hidden></progress><div class="update-actions"><button id="update-check" type="button">새 버전 확인</button><button id="update-download" class="primary" type="button" hidden>다운로드</button><button id="update-run" class="primary" type="button" hidden>설치 파일 실행</button><button id="update-downloads" type="button" hidden>다운로드 목록</button></div><p id="update-install-note" class="muted" hidden>설치 창에서 완료 안내를 확인한 뒤 아래 버튼을 누르세요.</p><button id="update-reload" class="primary" type="button" hidden>설치 완료 후 확장 새로고침</button><label class="update-auto"><input id="update-auto" type="checkbox">자동으로 새 버전 확인</label><p class="muted update-privacy">GitHub에서 버전과 설치 파일만 확인합니다. 계정·금고 정보는 보내지 않습니다.</p><a id="update-release" target="_blank" rel="noopener noreferrer">배포 페이지 열기</a>';
 document.body.append(panel);panel.querySelector('#update-close').replaceChildren(icon('X'));trigger.popoverTargetElement=panel;panel.querySelector('#update-close').popoverTargetElement=panel;panel.querySelector('#update-close').popoverTargetAction='hide';
 const notice=document.createElement('div');notice.id='update-notice';notice.className='update-notice';notice.hidden=true;const label=document.createElement('span'),action=document.createElement('button');action.type='button';action.className='text-button';action.textContent='업데이트';action.popoverTargetElement=panel;notice.append(label,action);document.querySelector('.quickbar').after(notice);
 const $=id=>panel.querySelector('#'+id);let state=null,running=false,executedId=null,polling=false,localError='';
 async function send(type,extra={}){const result=await chrome.runtime.sendMessage({type,...extra});if(!result?.ok)throw new Error(result?.error||'업데이트 작업을 완료하지 못했습니다.');return result;}
 function error(e){localError=e.message||'업데이트 작업을 완료하지 못했습니다.';$('update-status').textContent=localError;$('update-status').classList.add('error');}
 function render(next){
  state=next;const release=next.release,d=next.download,available=release?.available===true,active=next.busy||running,executed=d?.ready&&executedId===d.id;
  notice.hidden=!available;trigger.classList.toggle('update-available',available);trigger.setAttribute('aria-label',available?'새 버전 '+release.version+' 업데이트':'업데이트 확인');label.textContent=available?'새 버전 '+release.version+'을 사용할 수 있습니다.':'';
  $('update-versions').textContent='현재 '+next.current+(release?' · 최신 '+release.version:'');$('update-release').href=windowsPlatform?(release?.url||RELEASE_ROOT+'/latest'):RELEASE_ROOT;$('update-auto').checked=next.auto;
  let text=!next.permitted?'새 버전 확인을 위해 GitHub 접속을 허용해 주세요.':release?available?'새 버전으로 업데이트할 수 있습니다.':'최신 버전을 사용하고 있습니다.':'새 버전을 확인해 주세요.';
  if(next.busy)text=d?.phase==='fetching'?'설치 파일을 다운로드하고 확인하는 중입니다.':'최신 버전을 확인하는 중입니다.';
  if(d?.phase==='saving')text='설치 파일을 다운로드 폴더에 저장하는 중입니다.';
  if(d?.phase==='review')text='브라우저 다운로드 목록에서 파일 보관 확인이 필요합니다.';
  if(['missing','interrupted'].includes(d?.phase))text='설치 파일이 없거나 다운로드가 중단됐습니다. 다시 다운로드해 주세요.';
  if(d?.ready)text='다운로드가 완료됐습니다. 설치 파일을 실행하세요.';
  if(executed||d?.opened)text='설치 창의 안내를 따라 업데이트를 마무리하세요.';
  if(!windowsPlatform&&available)text='이 설치 도우미는 Windows용입니다. 배포 페이지에서 기기에 맞는 파일을 선택해 주세요.';
  $('update-status').textContent=localError||next.error||text;$('update-status').classList.toggle('error',!!(localError||next.error));
  $('update-check').disabled=active;$('update-download').hidden=!windowsPlatform||!available||!!d?.ready;$('update-download').disabled=active;$('update-download').textContent=d&&['missing','interrupted'].includes(d.phase)?'다시 다운로드':'다운로드';
  $('update-run').hidden=!windowsPlatform||!d?.ready||!available;$('update-run').disabled=active;$('update-downloads').hidden=!d?.id;$('update-install-note').hidden=!(executed||d?.opened);$('update-reload').hidden=!windowsPlatform||!(executed||d?.opened);
  const progress=$('update-progress');progress.hidden=!(next.busy&&d?.phase==='fetching');if(d?.bytes)progress.value=Math.min(100,Math.round(100*d.received/d.bytes));
 }
 async function load(){if(polling)return;polling=true;try{render((await send('UPDATE_STATUS')).state);}catch(e){error(e);}finally{polling=false;}}
 async function task(fn){if(running)return;running=true;localError='';if(state)render(state);try{const result=await fn();if(result?.state)render(result.state);}catch(e){error(e);}finally{running=false;await load();}}
 $('update-check').onclick=()=>{
  const permission=chrome.permissions.request({origins:UPDATE_API_ORIGINS});
  task(async()=>{if(!await permission)throw new Error('GitHub 접속을 허용해야 새 버전을 확인할 수 있습니다.');return send('UPDATE_CHECK');});
 };
 $('update-download').onclick=()=>{
  const permission=chrome.permissions.request({origins:[...UPDATE_API_ORIGINS,...UPDATE_DOWNLOAD_ORIGINS],permissions:['downloads']});
  task(async()=>{if(!await permission)throw new Error('다운로드 권한을 허용해 주세요.');return send('UPDATE_DOWNLOAD');});
 };
 $('update-run').onclick=()=>{
  const permission=chrome.permissions.request({permissions:['downloads','downloads.open']});
  task(async()=>{if(!await permission)throw new Error('브라우저 다운로드 목록에서 Install.cmd를 실행해 주세요.');const info=await send('UPDATE_OPEN_INFO');try{await new Promise((resolve,reject)=>chrome.downloads.open(info.id,()=>{const e=chrome.runtime.lastError;e?reject(new Error(e.message)):resolve();}));executedId=info.id;}catch{throw new Error('브라우저가 직접 실행을 허용하지 않습니다. 다운로드 목록에서 Install.cmd를 실행해 주세요.');}});
 };
 $('update-downloads').onclick=()=>chrome.tabs.create({url:'chrome://downloads/'}).catch(error);
 $('update-reload').onclick=()=>chrome.runtime.reload();
 $('update-auto').onchange=()=>task(()=>send('UPDATE_AUTO',{enabled:$('update-auto').checked}));
 panel.addEventListener('toggle',e=>{if(e.newState==='open')load();});
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.companionUpdate)load();});
 setInterval(()=>{if(panel.matches(':popover-open'))load();},1000);load();
}
