"""OneDrive transport and shipped mobile UI with synthetic OAuth/Graph boundaries."""
import json,asyncio
from playwright.async_api import expect
from fixture_vault import PASSWORD,seed_personal
APP='11111111-2222-3333-4444-555555555555'
HOOK=r'''
globalThis.msMode='ok';globalThis.msRequests=[];globalThis.msFiles={};globalThis.msPending=false;
globalThis.fetch=async(url,options={})=>{
 const u=new URL(url);msRequests.push({host:u.hostname,path:u.pathname,method:options.method||'GET',credentials:options.credentials,referrer:options.referrerPolicy,redirect:options.redirect,authorization:!!options.headers?.Authorization});
 if(msMode==='offline')throw new TypeError('synthetic offline');
 if(u.hostname==='login.microsoftonline.com'){
  if(u.pathname.endsWith('/devicecode'))return new Response(JSON.stringify({device_code:'synthetic-device-private',user_code:'TEST-CODE',expires_in:900,interval:5}));
  if(globalThis.msHoldToken)await new Promise(r=>globalThis.msReleaseToken=r);if(msPending)return new Response(JSON.stringify({error:'authorization_pending'}),{status:400});
  return new Response(JSON.stringify({access_token:'synthetic-access-private-12345',refresh_token:'synthetic-refresh-private-12345',token_type:'Bearer',expires_in:3600}));
 }
 if(u.hostname==='graph.microsoft.com'){
  if(msMode==='throttled')return new Response('{}',{status:429,headers:{'Retry-After':'20'}});if(msMode==='denied')return new Response('{}',{status:403});
  let kind=u.pathname.includes('/items/cli')?'cli':'team';
  if(u.pathname.includes('/shares/')){const token=u.pathname.split('/shares/')[1].split('/')[0].slice(2);const link=atob(token.replaceAll('-','+').replaceAll('_','/'));kind=link.endsWith('/cli')?'cli':'team';}
  const f=msFiles[kind];if(!f)return new Response('{}',{status:404});
  return new Response(JSON.stringify({id:kind,name:kind+'.vault.json',file:{},parentReference:{driveId:'fixture-drive'},size:new TextEncoder().encode(f.text).length,eTag:f.etag,'@microsoft.graph.downloadUrl':msMode==='evil-download'?'https://evil.invalid/steal':'https://synthetic.sharepoint.com/download/'+kind+'?tempauth=synthetic-signed-private'}));
 }
 if(u.hostname==='synthetic.sharepoint.com'){const kind=u.pathname.split('/').at(-1);return new Response(msMode==='plaintext'?'{}':msFiles[kind].text);}
 throw new Error('Unexpected synthetic transport host');
};
chrome.runtime.onMessage.addListener((m,s,reply)=>{if(m.type!=='FIXTURE_MS_FETCH')return false;fetch(m.url,m.options).then(async r=>reply({status:r.status,text:await r.text()}),()=>reply({error:true}));return true;});
'''
async def run(ctx,a,w,eid,profile,work,choose):
 checks=[];errors=[];a.on('pageerror',lambda e:errors.append(str(e)))
 def ok(text):checks.append(text);print('PASS',text,flush=True)
 data=await a.evaluate('''async(x)=>{const c=await import('./lib/vault-crypto.js'),cli=await import('./lib/cli-model.js');const t=await c.createVault({schemaVersion:1,profiles:[x.profile]},x.password),v=await c.createVault(cli.defaultCatalog(),x.password);return {team:c.envelopeText(t.envelope),cli:c.envelopeText(v.envelope)};}''',{'profile':profile,'password':PASSWORD})
 await w.evaluate('(x)=>{msFiles={team:{text:x.team,etag:"t1"},cli:{text:x.cli,etag:"c1"}};}',data)
 await a.add_init_script("globalThis.fetch=async(url,o={})=>{const r=await chrome.runtime.sendMessage({type:'FIXTURE_MS_FETCH',url:String(url),options:{method:o.method,headers:o.headers,body:o.body,credentials:o.credentials,referrerPolicy:o.referrerPolicy,redirect:o.redirect}});if(r.error)throw new TypeError('synthetic offline');return new Response(r.text,{status:r.status});};window.showOpenFilePicker=undefined;window.showSaveFilePicker=undefined;Object.defineProperty(navigator,'userAgent',{get:()=> 'Mozilla/5.0 (Linux; Android 16) Brave Nightly'});")
 await ctx.route('https://graph.microsoft.com/**',lambda r:r.abort());await ctx.route('https://login.microsoftonline.com/**',lambda r:r.abort());await ctx.route('https://synthetic.sharepoint.com/**',lambda r:r.abort())
 await a.reload();await a.locator('#team-tab').click();await expect(a.locator('#team-onedrive')).to_be_visible();await a.locator('#team-onedrive').click();await expect(a.locator('.onedrive-dialog')).to_be_visible()
 await a.locator('.onedrive-dialog [name=clientId]').fill(APP);await a.locator('.onedrive-dialog [name=tenant]').fill('organizations');await a.locator('.onedrive-dialog [name=link]').fill('https://demo.sharepoint.com/team')
 await a.evaluate("()=>{const request=chrome.permissions.request.bind(chrome.permissions);window.msGestures=[];chrome.permissions.request=options=>{msGestures.push(navigator.userActivation.isActive);return request(options);};}")
 await a.locator('.onedrive-dialog button[type=submit]').click();await expect(a.locator('.onedrive-code')).to_have_text('TEST-CODE');assert all(await a.evaluate('msGestures'));ok('Android UI with no file picker starts Microsoft device authorization from a real permission gesture')
 await a.locator('.onedrive-dialog button[type=submit]').click();await expect(a.locator('.onedrive-dialog')).to_have_count(0);await expect(a.locator('#vault-title')).to_have_text('팀 금고 잠금 해제');ok('Microsoft sign-in binds the existing encrypted OneDrive file without any File System Access handle')
 await a.locator('#vault-password').fill(PASSWORD);await a.locator('#vault-form button[type=submit]').click();await expect(a.locator('#detail-title')).to_have_text(profile['tenancy']);await expect(a.locator('#edit')).to_be_disabled();ok('the shared vault opens with its own password and the mobile cloud source is explicitly read-only')
 local=await a.evaluate("chrome.storage.local.get(null)");binding=await a.evaluate("import('./lib/db.js').then(m=>m.cloudEntryGet('team'))");stored=json.dumps([local,binding]);assert all(s not in stored for s in [profile['password'],profile['bypassCode'],'synthetic-access-private','synthetic-refresh-private','synthetic-device-private','tempauth','https://demo.sharepoint.com/team']);assert binding['text'].startswith('{');ok('persistent storage contains ciphertext and identifiers, never OAuth tokens, device codes, sharing URLs or download capabilities')
 before=await w.evaluate('msRequests.length');await a.locator('#accounts-tab').click();await a.locator('#team-tab').click();await expect(a.locator('#detail-title')).to_have_text(profile['tenancy']);assert await w.evaluate('msRequests.length')>before;ok('clicking Personal and Team restores the same cloud binding and rereads OneDrive metadata')
 source=await a.evaluate("import('./lib/sources.js').then(m=>m.readSource()).then(s=>({revision:s.revision,connection:s.connection}))")
 # A PC-style edit creates a new authenticated envelope with the same key and vault ID.
 changed=await a.evaluate('''async()=>{const s=await import('./lib/sources.js'),c=await import('./lib/vault-crypto.js'),k=await import('./lib/vault-session.js'),b=await s.readSource(),session=await k.vaultSession(b.vaultId);return c.envelopeText(await c.sealVault(b.envelope,session.key,{...b.config,profiles:b.profiles.map(p=>({...p,name:'PC에서 변경한 별칭'}))}));}''')
 await w.evaluate('(text)=>{msFiles.team={text,etag:"t2"};}',changed);await a.locator('#refresh').click();await expect(a.locator('#detail-subtitle')).to_contain_text('PC에서 변경한 별칭');new=await a.evaluate("import('./lib/sources.js').then(m=>m.readSource()).then(s=>({revision:s.revision,connection:s.connection}))");assert source['connection']==new['connection'] and source['revision']!=new['revision'];ok('a PC-side update to the same OneDrive item refreshes the phone without reimport or changing the binding')
 choose('normal');reply=await a.evaluate('''async(p)=>{const s=await(await import('./lib/sources.js')).readSource(),x=await chrome.windows.getCurrent();return chrome.runtime.sendMessage({type:'START',vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,windowId:x.id,incognito:x.incognito,profileId:p.id,expected:{tenancy:p.tenancy,username:p.username,identityDomain:p.identityDomain},mode:'login'});}''',profile);assert reply['ok'],reply
 for _ in range(160):
  state=await w.evaluate('(id)=>chrome.storage.session.get("status:"+id).then(s=>s["status:"+id])',reply['tabId'])
  if state and not state['running']:break
  await asyncio.sleep(.1)
 assert state['step']=='complete',state;assert not await w.evaluate("chrome.tabs.query({}).then(t=>t.some(x=>x.url===chrome.runtime.getURL('file-hold.html')))");ok('actual worker/content completes tenancy, credentials and bypass through a OneDrive source without opening a file-hold tab')
 await w.evaluate("msMode='offline'");reply=await a.evaluate("import('./lib/sources.js').then(async m=>{try{await m.readSource();return {ok:true};}catch(e){return {ok:false,code:e.code};}})");assert not reply['ok'] and reply['code']=='CLOUD_NETWORK';await a.locator('#refresh').click();await expect(a.locator('#detail-content')).to_be_hidden();ok('a network failure blocks stale cached credentials and scrubs the visible account')
 await w.evaluate("msMode='ok'");await a.locator('#refresh').click();await expect(a.locator('#detail-title')).to_have_text(profile['tenancy'])
 # Expiring a short-lived access token refreshes only within the fixed in-memory lease.
 await w.evaluate("async()=>{const s=await chrome.storage.session.get('onedriveAuth');for(const a of Object.values(s.onedriveAuth))a.tokenExpiresAt=0;await chrome.storage.session.set(s);}");await a.evaluate("import('./lib/sources.js').then(m=>m.readSource())");assert await w.evaluate("msRequests.filter(x=>x.host==='login.microsoftonline.com'&&x.path.endsWith('/token')).length")>=2;ok('access tokens refresh in session memory while retaining the fixed Microsoft authorization deadline')
 await w.evaluate("msMode='throttled'");await a.evaluate("import('./lib/sources.js').then(m=>m.readSource()).catch(e=>e.code)");before=await w.evaluate('msRequests.length');assert await a.evaluate("import('./lib/sources.js').then(m=>m.readSource()).then(()=>false,e=>e.code==='CLOUD_BUSY')");assert await w.evaluate('msRequests.length')==before;await w.evaluate("msMode='ok';chrome.storage.session.remove('onedriveRetry')");ok('HTTP429 honors a shared session retry deadline instead of polling the server or using stale credentials')
 requests=await w.evaluate('msRequests');assert all(x['credentials']=='omit' and x['referrer']=='no-referrer' and x['redirect']=='error' for x in requests);assert all(x['method']=='GET' for x in requests if x['host']!='login.microsoftonline.com');assert all(not x['authorization'] for x in requests if x['host']=='synthetic.sharepoint.com');ok('file traffic is GET-only and never forwards Microsoft bearer tokens to a download host')
 # Connect CLI independently using the same Microsoft app, without touching account selection/ciphertext.
 before=await a.evaluate("chrome.storage.local.get(['settings','personalVault'])");await a.locator('#cli-tab').click();await a.locator('#cli-workspace').get_by_role('button',name='OneDrive에서 연결',exact=True).click();await a.locator('.onedrive-dialog [name=clientId]').fill(APP);await a.locator('.onedrive-dialog [name=tenant]').fill('organizations');await a.locator('.onedrive-dialog [name=link]').fill('https://demo.sharepoint.com/cli');await a.locator('.onedrive-dialog button[type=submit]').click();await expect(a.locator('#cli-vault-form')).to_be_visible();await a.locator('#cli-vault-form input[name=password]').fill(PASSWORD);await a.locator('#cli-vault-form button[type=submit]').click();await expect(a.locator('#cli-run-form')).to_be_visible();assert await a.evaluate("chrome.storage.local.get(['settings','personalVault'])")==before;ok('CLI connects its own OneDrive catalog without changing personal/team settings or ciphertext')
 await a.evaluate("navigator.clipboard.writeText=async text=>{window.copiedCloudBash=text;}");
 for item in await a.locator('#cli-run-form input[required]').all():await item.fill('synthetic')
 await a.locator('#cli-run-form button[type=submit]').click();await a.wait_for_function("()=>window.copiedCloudBash?.startsWith('# OCI Companion · Linux Bash')");ok('OneDrive CLI copy requests optional clipboard-write access in its click before the fresh network read')
 # A changed download URL cannot export the bearer token or bypass file validation.
 await w.evaluate("msMode='evil-download';msFiles.cli.etag='bad-link'")
 denied=await a.evaluate("import('./lib/sources.js').then(async m=>{try{await m.readList('cli');return false;}catch(e){return e.code==='CLOUD_DOWNLOAD';}})");assert denied
 assert not await w.evaluate("msRequests.some(x=>x.host==='evil.invalid')");await w.evaluate("msMode='plaintext';msFiles.cli.etag='plain'")
 denied=await a.evaluate("import('./lib/sources.js').then(async m=>{try{await m.readList('cli');return false;}catch(e){return true;}})");assert denied;await w.evaluate("msMode='ok';msFiles.cli.etag='c1'");ok('an unapproved download host and a plaintext replacement are rejected without overwriting the encrypted cache')
 old=await a.evaluate("import('./lib/db.js').then(m=>m.cloudEntryGet('team'))")
 rejected=await a.evaluate("(x)=>chrome.runtime.sendMessage({type:'ONEDRIVE_CONNECT',target:'team',config:{clientId:x.app,tenant:'organizations'},link:'https://demo.sharepoint.com/team',expectedKey:'stale-key'})",{'app':APP});assert not rejected['ok'];assert (await a.evaluate("import('./lib/db.js').then(m=>m.cloudEntryGet('team'))"))['key']==old['key'];ok('a stale connection dialog cannot replace a newer cloud binding')
 await a.evaluate("chrome.runtime.sendMessage({type:'REGISTER'})");matches=await w.evaluate('chrome.scripting.getRegisteredContentScripts().then(s=>s.flatMap(x=>x.matches))');assert not any('microsoft' in v or 'sharepoint' in v or '1drv' in v for v in matches);ok('Microsoft host grants never register OCI credential scripts on cloud storage pages')
 # Expiry prunes only the Microsoft authorization data; the original vault lease remains bounded independently.
 snapshot=await w.evaluate("chrome.storage.session.get(['onedriveAuth','vaultKeys'])");await w.evaluate("async()=>{const s=await chrome.storage.session.get('onedriveAuth');for(const a of Object.values(s.onedriveAuth))a.expiresAt=Date.now()-1;await chrome.storage.session.set(s);}")
 await a.evaluate("import('./lib/onedrive.js').then(m=>m.expireOneDrive())");expired=await w.evaluate("chrome.storage.session.get(['onedriveAuth','vaultKeys'])");assert not expired.get('onedriveAuth') and expired.get('vaultKeys')==snapshot.get('vaultKeys');await w.evaluate('(x)=>chrome.storage.session.set({onedriveAuth:x})',snapshot['onedriveAuth']);ok('the fixed Microsoft deadline removes expired tokens without extending or deleting independent vault leases')
 await a.set_viewport_size({'width':390,'height':844});await a.locator('[data-cli=file]').click();await a.get_by_role('button',name='OneDrive에서 연결',exact=True).last.click();await expect(a.locator('.onedrive-dialog')).to_be_visible();await a.screenshot(path=str(work/'onedrive-390.png'));await a.set_viewport_size({'width':1100,'height':780});await a.screenshot(path=str(work/'onedrive-desktop.png'));await a.set_viewport_size({'width':390,'height':844});assert not await a.evaluate('document.documentElement.scrollWidth>innerWidth');ok('the OneDrive connection form fits390px and remains available from the independent CLI file menu')
 await a.keyboard.press('Escape');await a.keyboard.press('Escape');await a.locator('#lock-vault').click();
 for _ in range(50):
  state=await w.evaluate("chrome.storage.session.get(['onedriveAuth','onedrivePending','vaultKeys'])")
  if not state.get('onedriveAuth') and not state.get('onedrivePending') and not state.get('vaultKeys'):break
  await asyncio.sleep(.05)
 assert not state.get('onedriveAuth') and not state.get('onedrivePending') and not state.get('vaultKeys');ok('global vault lock clears Microsoft access/refresh/device tokens and all vault keys')
 # A late device-flow response after manual lock cannot reinstall any token.
 begin=await a.evaluate("(app)=>chrome.runtime.sendMessage({type:'ONEDRIVE_BEGIN',config:{clientId:app,tenant:'organizations'}})",APP);assert begin['ok'];await w.evaluate('msHoldToken=true')
 await a.evaluate("(nonce)=>{window.lateMicrosoftPoll=chrome.runtime.sendMessage({type:'ONEDRIVE_POLL',nonce});}",begin['nonce'])
 for _ in range(50):
  if await w.evaluate('typeof msReleaseToken==="function"'):break
  await asyncio.sleep(.05)
 await a.evaluate("chrome.runtime.sendMessage({type:'VAULT_LOCK'})");await w.evaluate('msHoldToken=false;msReleaseToken()');late=await a.evaluate('window.lateMicrosoftPoll');assert not late['ok'];assert not (await w.evaluate("chrome.storage.session.get('onedriveAuth')")).get('onedriveAuth');ok('a Microsoft token response arriving after global lock cannot resurrect authorization')
 popup=await ctx.new_page();await popup.goto('chrome-extension://'+eid+'/popup.html');await popup.locator('#cli-workspace').get_by_role('button',name='OneDrive에서 연결',exact=True).wait_for()
 async with ctx.expect_page() as event:await popup.locator('#cli-workspace').get_by_role('button',name='OneDrive에서 연결',exact=True).click()
 full=await event.value;await full.wait_for_url('**/options.html*');await expect(full.locator('.onedrive-dialog h2')).to_have_text('OneDrive CLI 파일');await full.close();await popup.close();ok('a popup starts cloud setup in a persistent full-page options tab before Microsoft sign-in')
 assert not errors,errors;ok('cloud UI and source integration have no page errors')
 (work/'onedrive-report.json').write_text(json.dumps({'count':len(checks),'checks':checks,'scope':'Shipped Linux Brave worker/UI/crypto with Android UA and absent picker; Microsoft OAuth/Graph/download endpoints are synthetic worker fetch fixtures. OCI pages are loopback TLS. No real Microsoft account, tenant consent, OneDrive file or physical Android installation was accessed.'},ensure_ascii=False,indent=2)+'\n')
