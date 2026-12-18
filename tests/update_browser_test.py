"""Actual update UI/worker with controlled public-release and OS-download boundaries."""
import asyncio,json,os,shutil,tempfile
from pathlib import Path
from playwright.async_api import async_playwright,expect
from fixture_vault import seed_personal
from fixture_permissions import auth_permissions

R=Path(__file__).resolve().parents[1];W=R/'work'/os.environ.get('OCI_TEST_RELEASE','v3.2.0/updates');B='/home/codex/workspaces/oci-login-companion/work/v1.3.1/brave/brave'
P={'id':'update-fixture','tenancy':'private-tenant','name':'비공개 합성 고객','username':'private@example.invalid','password':'synthetic private password','bypassCode':'000019'}
checks=[]
def ok(s):checks.append(s);print('PASS',s,flush=True)
HOOK=r'''
import {automaticUpdate as fixtureAutomaticUpdate} from './lib/update-service.js';
globalThis.fixtureAuto=fixtureAutomaticUpdate;
globalThis.fixtureMode='success';globalThis.fixtureFetches=[];globalThis.fixtureDownloads=[];globalThis.fixtureNextId=10000;globalThis.fixtureNativeDownload=chrome.downloads.download.bind(chrome.downloads);globalThis.fixtureNativeSearch=chrome.downloads.search.bind(chrome.downloads);
const fixtureBytes=new TextEncoder().encode('@echo off\r\nrem synthetic updater fixture\r\nexit /b 0\r\n');
const fixtureSHA=async(bytes)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
globalThis.fetch=async(url,options)=>{
 fixtureFetches.push({url:String(url),credentials:options?.credentials,referrerPolicy:options?.referrerPolicy,method:options?.method||'GET'});
 if(fixtureMode==='offline')throw new TypeError('fixture offline');
 if(String(url).includes('api.github.com')){
  if(fixtureMode==='invalid-json')return new Response('invalid JSON');
  const version=fixtureMode==='older'?'1.0.0':'3.4.0',tag='v'+version+'-r99';
  const raw={draft:false,prerelease:fixtureMode==='prerelease',tag_name:tag,html_url:'https://github.com/jja6312/oci-login-companion/releases/tag/'+tag,assets:[{name:'Install.cmd',state:'uploaded',size:fixtureMode==='oversized'?9999999:fixtureBytes.length,digest:'sha256:'+(fixtureMode==='bad-hash'?'0'.repeat(64):await fixtureSHA(fixtureBytes)),browser_download_url:'https://github.com/jja6312/oci-login-companion/releases/download/'+tag+'/Install.cmd'}]};
  return new Response(JSON.stringify(raw),{headers:{'content-type':'application/json'}});
 }
 const bytes=fixtureMode==='corrupt-binary'?new TextEncoder().encode('altered'):fixtureBytes;
 const result=new Response(bytes);Object.defineProperty(result,'url',{value:'https://release-assets.githubusercontent.com/synthetic/installer'});return result;
};
chrome.downloads.download=async(options)=>{
 fixtureDownloads.push(options);const id=fixtureNextId++;
 globalThis.fixtureRecord={id,url:options.url,filename:'C:/Downloads/'+options.filename,byExtensionId:chrome.runtime.id,state:'complete',exists:true,danger:'safe',opened:false};return id;
};
chrome.downloads.search=async(query)=>globalThis.fixtureRecord?.id===query.id?[{...fixtureRecord}]:[];
'''

async def main():
 W.mkdir(parents=True,exist_ok=True);shots=W/'screenshots';shots.mkdir(exist_ok=True);errors=[]
 with tempfile.TemporaryDirectory(dir=W) as td:
  td=Path(td);ext=td/'extension';shutil.copytree(R/'extension',ext)
  m=json.loads((ext/'manifest.json').read_text());m['host_permissions']=auth_permissions(ext)+['https://api.github.com/*','https://github.com/*','https://release-assets.githubusercontent.com/*'];m['permissions']+=['downloads','downloads.open'];m.pop('optional_permissions',None);(ext/'manifest.json').write_text(json.dumps(m))
  code=(ext/'worker.js').read_text();assert 'installUpdateService();' in code;(ext/'worker.js').write_text(HOOK+code.replace('installUpdateService();','// Automatic timing is exercised explicitly by this controlled fixture.'))
  async with async_playwright() as p:
   c=await p.chromium.launch_persistent_context(str(td/'profile'),executable_path=B,headless=True,viewport={'width':780,'height':580},args=['--no-sandbox','--disable-extensions-except='+str(ext),'--load-extension='+str(ext)])
   await c.route('https://**/*',lambda r:r.abort());w=c.service_workers[0] if c.service_workers else await c.wait_for_event('serviceworker');eid=w.url.split('/')[2]
   a=await c.new_page();a.on('pageerror',lambda e:errors.append(str(e)));await a.add_init_script("Object.defineProperty(navigator,'platform',{get:()=> 'Win32'});")
   await a.goto('chrome-extension://'+eid+'/popup.html');await a.wait_for_timeout(200);await a.evaluate("chrome.storage.local.set({onboarding:{complete:true,version:1},settings:{mode:'local',fileKind:'picker'},companionUpdate:{auto:false}})");await seed_personal(a,[P]);await a.reload();await expect(a.locator('#detail-title')).to_have_text(P['tenancy']);cipher=await a.evaluate("chrome.storage.local.get('personalVault')")
   await a.evaluate("()=>{window.updateGestures=[];const request=chrome.permissions.request.bind(chrome.permissions);chrome.permissions.request=options=>{updateGestures.push({options,active:navigator.userActivation.isActive});return window.denyUpdatePermission?Promise.resolve(false):request(options);};window.updateOpens=[];chrome.downloads.open=(id,callback)=>{updateOpens.push({id,active:navigator.userActivation.isActive});callback();};chrome.runtime.reload=()=>window.reloadRequested=true;}")
   await a.locator('#updates-open').click();await expect(a.locator('#update-panel')).to_be_visible();await a.evaluate('window.denyUpdatePermission=true');await a.locator('#update-check').click();await expect(a.locator('#update-status')).to_contain_text('허용');await a.wait_for_timeout(1100);await expect(a.locator('#update-status')).to_contain_text('허용');ok('update permission denial stays visible and retryable without touching a vault')
   await a.evaluate('window.denyUpdatePermission=false');await a.locator('#update-check').click();await expect(a.locator('#update-download')).to_be_visible();await expect(a.locator('#update-notice')).to_contain_text('3.4.0');await expect(a.locator('#update-versions')).to_contain_text('3.4.0');await a.screenshot(path=str(shots/'01-update-available.png'));ok('a newer official stable release appears in the main notice and compact update panel')
   assert all(x['active'] for x in await a.evaluate('window.updateGestures'));ok('network and download permission requests originate from actual trusted clicks')
   await a.locator('#update-download').click();await expect(a.locator('#update-run')).to_be_visible();await expect(a.locator('#update-status')).to_contain_text('완료');assert await w.evaluate('fixtureDownloads.length')==1;assert await w.evaluate("fixtureDownloads[0].filename==='OCI Companion/v3.4.0-r99/Install.cmd'&&fixtureDownloads[0].url.startsWith('data:application/octet-stream;base64,')")
   await a.screenshot(path=str(shots/'02-update-downloaded.png'));ok('verified installer bytes are passed to the Downloads API with a fixed versioned filename')
   await a.locator('#update-run').click();await expect(a.locator('#update-reload')).to_be_visible();opens=await a.evaluate('window.updateOpens');assert len(opens)==1 and opens[0]['active'];assert not await a.evaluate('window.reloadRequested===true');await a.locator('#update-reload').click();assert await a.evaluate('window.reloadRequested');ok('explicit installer execution preserves the click gesture and reload requires its own installation-complete action')
   assert await a.evaluate("chrome.storage.local.get('personalVault')")==cipher;ok('version checks, download and execution controls leave the encrypted personal vault byte-identical')
   await a.locator('#update-close').click();await a.locator('#lock-vault').click();await expect(a.locator('#vault-form')).to_be_visible();await a.locator('#vault-password').fill('입력 유지 검사');await a.locator('#vault-password').focus();await w.evaluate("chrome.storage.local.set({companionUpdate:{auto:false,checkedAt:0}})");await a.wait_for_timeout(1100);await expect(a.locator('#vault-password')).to_have_value('입력 유지 검사');await expect(a.locator('#vault-password')).to_be_focused();ok('background update-state changes preserve a locked-vault password draft and keyboard focus')
   await a.locator('#updates-open').click();await a.locator('#update-check').click();await expect(a.locator('#update-download')).to_be_visible();await a.locator('#update-download').click();await expect(a.locator('#update-run')).to_be_visible();ok('checking and downloading updates works while all account vaults are locked')
   for mode,label in [('bad-hash','검증'),('corrupt-binary','검증')]:
    await w.evaluate('(mode)=>{fixtureMode=mode;}',mode);await a.locator('#update-check').click();before=await w.evaluate('fixtureDownloads.length');await a.locator('#update-download').click();await expect(a.locator('#update-status')).to_contain_text(label);assert await w.evaluate('fixtureDownloads.length')==before;await expect(a.locator('#update-run')).to_be_hidden()
   ok('wrong metadata digests and altered binary bytes never reach the download or execution boundary')
   for mode in ['prerelease','oversized','invalid-json']:
    await w.evaluate('(mode)=>{fixtureMode=mode;}',mode);await a.locator('#update-check').click();await expect(a.locator('#update-status')).to_have_class(__import__('re').compile('error'))
   ok('prereleases, oversized assets and invalid JSON remain recoverable errors')
   await w.evaluate("fixtureMode='offline'");await a.locator('#update-check').click();await expect(a.locator('#update-status')).to_have_class(__import__('re').compile('error'));await w.evaluate("fixtureMode='older'");await a.locator('#update-check').click();await expect(a.locator('#update-download')).to_be_hidden();await expect(a.locator('#update-notice')).to_be_hidden();ok('offline checks retain the UI and older versions cannot offer a downgrade')
   await w.evaluate("fixtureMode='success'");await a.locator('#update-check').click();await a.locator('#update-download').click();await expect(a.locator('#update-run')).to_be_visible();await w.evaluate("fixtureRecord.danger='uncommon'");await a.wait_for_timeout(1100);await expect(a.locator('#update-run')).to_be_hidden();await expect(a.locator('#update-status')).to_contain_text('보관');await expect(a.locator('#update-downloads')).to_be_visible();ok('browser download warnings require native review and are never accepted automatically')
   await w.evaluate("fixtureRecord.danger='safe';fixtureRecord.byExtensionId='another-extension'");reply=await a.evaluate("chrome.runtime.sendMessage({type:'UPDATE_OPEN_INFO'})");assert reply['ok'] is False;await w.evaluate("fixtureRecord.byExtensionId=chrome.runtime.id;fixtureRecord.filename='C:/Downloads/another.cmd'");reply=await a.evaluate("chrome.runtime.sendMessage({type:'UPDATE_OPEN_INFO'})");assert reply['ok'] is False;ok('execution refuses a different extension download or a substituted file path')
   await a.evaluate("chrome.runtime.sendMessage({type:'REGISTER'})");matches=await w.evaluate('chrome.scripting.getRegisteredContentScripts().then(s=>s.flatMap(x=>x.matches))');assert not any('github' in p for p in matches);ok('granting update hosts never registers OCI credential scripts on GitHub')
   fetches=await w.evaluate('fixtureFetches');assert all(x['credentials']=='omit' and x['referrerPolicy']=='no-referrer' and x['method']=='GET' for x in fetches);assert not any(v in json.dumps(fetches) for v in [P['tenancy'],P['username'],P['password'],P['bypassCode']]);ok('all update traffic is fixed public GET traffic without vault values, cookies or referrers')
   await w.evaluate("chrome.storage.local.set({companionUpdate:{auto:false,checkedAt:0}})");before=await w.evaluate('fixtureFetches.length');await w.evaluate('fixtureAuto()');assert await w.evaluate('fixtureFetches.length')==before
   await w.evaluate("chrome.storage.local.set({companionUpdate:{auto:true,checkedAt:0}})");await w.evaluate('fixtureAuto()');assert await w.evaluate('fixtureFetches.length')==before+1;await w.evaluate('fixtureAuto()');assert await w.evaluate('fixtureFetches.length')==before+1;ok('automatic checks honor the user setting and the six-hour interval')
   await a.set_viewport_size({'width':390,'height':844});await a.evaluate("document.body.className='options'");await a.screenshot(path=str(shots/'03-update-390.png'));assert not await a.evaluate('document.documentElement.scrollWidth>innerWidth');box=await a.locator('#update-panel').bounding_box();assert box['x']>=0 and box['x']+box['width']<=390;ok('the update notice, actions and nonmodal panel fit780px popup and390px options')
   await a.locator('#update-close').click();await a.locator('#cli-tab').click();await expect(a.locator('#cli-workspace')).to_be_visible();await a.locator('#updates-open').click();await expect(a.locator('#update-panel')).to_be_visible();await expect(a.locator('#theme-context')).to_have_text('CLI 테마');ok('the same updater is available in the independent CLI workspace without unlocking an account')
   mobile=await c.new_page();await mobile.goto('chrome-extension://'+eid+'/options.html');await mobile.locator('#updates-open').click();await expect(mobile.locator('#update-download')).to_be_hidden();await expect(mobile.locator('#update-run')).to_be_hidden();await expect(mobile.locator('#update-status')).to_contain_text('Windows');await mobile.close();ok('non-Windows platforms keep the release link and do not offer a Windows executable')
   await a.locator('#update-close').click();await a.locator('#updates-open').click();await a.evaluate("import('./lib/appearance.js').then(m=>m.applyAppearance({mode:'light',accent:'#62ceb0'}))");await a.locator('#update-panel').screenshot(path=str(shots/'04-update-light.png'))
   # Exercise the real browser download transport with harmless text, never a CMD or OS process.
   native_dir=td/'native-downloads';native_dir.mkdir();cdp=await c.new_cdp_session(a);await cdp.send('Browser.setDownloadBehavior',{'behavior':'allow','downloadPath':str(native_dir)})
   native_id=await w.evaluate("fixtureNativeDownload({url:'data:text/plain;base64,c3ludGhldGljIHRyYW5zcG9ydCBvbmx5Cg==',filename:'OCI Companion/transport-check.txt',saveAs:false})")
   for _ in range(50):
    items=await w.evaluate('(id)=>fixtureNativeSearch({id})',native_id)
    if items and items[0]['state']=='complete':break
    await a.wait_for_timeout(100)
   item=items[0];assert item['state']=='complete' and item['byExtensionId']==eid,item
   native_path=Path(item['filename']);assert native_path.resolve().is_relative_to(native_dir.resolve());assert native_path.read_bytes()==b'synthetic transport only\n';ok('real Brave Downloads API saves byte-identical harmless text to the isolated test directory; no OS executable is launched')
   assert not errors,errors;ok('update UI and worker fixtures have no page errors')
   await c.close()
 (W/'update-browser-report.json').write_text(json.dumps({'count':len(checks),'checks':checks,'scope':'Actual shipped UI and worker in disposable Linux Brave, Windows UI platform emulated. Release fetch and native Downloads/execution/reload boundaries are controlled fixtures. No OS executable launched, physical Windows approval or Android installation verified.'},ensure_ascii=False,indent=2)+'\n');print('CHECKS',len(checks))

if __name__=='__main__':asyncio.run(main())
