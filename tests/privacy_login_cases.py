"""Focused normal/private login tests, independent of appearance/bulk UI timing."""
import json
from playwright.async_api import expect
from fixture_vault import seed_personal

async def run(ctx,page,worker,eid,profile,work,choose,launch_browser):
 checks=[];errors=[]
 def ok(s):checks.append(s);print('PASS',s,flush=True)
 settings=await ctx.new_page();await settings.goto('chrome://extensions/?id='+eid);await settings.locator('#allow-incognito').click()
 await ctx.close();ctx=await launch_browser();page=await ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));await page.goto('chrome-extension://'+eid+'/options.html')
 await page.locator('#bulk-open').wait_for();worker=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
 assert await page.evaluate('chrome.extension.isAllowedIncognitoAccess()')
 await seed_personal(page,[profile]);await page.evaluate("chrome.storage.local.set({settings:{mode:'local',fileKind:'picker'}})");await page.reload();await expect(page.locator('#detail-title')).to_have_text(profile['tenancy'])
 normal=await page.evaluate('async()=>{const w=await chrome.windows.getCurrent();return {windowId:w.id,incognito:w.incognito};}');assert normal['incognito'] is False
 async def start(scope):
  result=await page.evaluate('''async(x)=>{const s=await(await import('./lib/sources.js')).readSource();return chrome.runtime.sendMessage({type:'START',...x.scope,vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,profileId:x.p.id,expected:{tenancy:x.p.tenancy,username:x.p.username,identityDomain:x.p.identityDomain},mode:'login'});}''',{'scope':scope,'p':profile})
  assert result['ok'],result
  for _ in range(250):
   state=await page.evaluate('(id)=>chrome.storage.session.get("status:"+id).then(v=>v["status:"+id])',result['tabId'])
   if state and not state['running']:break
   await page.wait_for_timeout(100)
  assert state['step']=='complete',state
  tab=await page.evaluate('(id)=>chrome.tabs.get(id)',result['tabId']);assert tab['windowId']==scope['windowId'] and tab['incognito']==scope['incognito']
  return tab
 choose('entry-country-inert');regular_tab=await start(normal)
 ok('normal window fills tenancy through an inert country widget and completes password/bypass in the original regular window')
 choose('session-post-entry-new');await start(normal)
 ok('the same regular browser completes a second login through existing sessions and verified tenancy re-entry')
 await worker.evaluate('''async(id)=>await chrome.scripting.executeScript({target:{tabId:id},func:()=>{document.cookie='fixture-normal-only=normal; path=/; Secure';}})''',regular_tab['id'])
 metadata=await page.evaluate("chrome.storage.session.get(['identityBindings','lastUsed'])")
 private=await page.evaluate('chrome.windows.create({incognito:true,url:"about:blank",focused:false})');scope={'windowId':private['id'],'incognito':True}
 choose('normal');private_tab=await start(scope)
 ok('real private window also completes tenancy/password/bypass in its exact originating window')
 private_before=await worker.evaluate('''async(id)=>(await chrome.scripting.executeScript({target:{tabId:id},func:()=>{const before=document.cookie;document.cookie='fixture-private-only=private; path=/; Secure';return before;}}))[0].result''',private_tab['id'])
 normal_after=await worker.evaluate('''async(id)=>(await chrome.scripting.executeScript({target:{tabId:id},func:()=>document.cookie}))[0].result''',regular_tab['id'])
 assert 'fixture-normal-only' not in private_before and 'fixture-private-only' not in normal_after
 ok('actual regular and private OCI cookie jars remain separate')
 assert await page.evaluate("chrome.storage.session.get(['identityBindings','lastUsed'])")==metadata
 ok('private login leaves session identity bindings and last-used metadata unchanged')
 states=await page.evaluate('(scope)=>chrome.runtime.sendMessage({type:"STATUS",...scope})',normal)
 assert not any(s['tabId']==private_tab['id'] for s in states['items'])
 ok('normal-window status does not expose private login activity')
 # Use an actually absent ID: headless Brave may keep removed-window API
 # records alive, so its OS-window closure is not a valid negative premise.
 windows=await worker.evaluate('chrome.windows.getAll()');missing_scope={'windowId':2147483647,'incognito':True}
 assert not any(w['id']==missing_scope['windowId'] for w in windows)
 before=await page.evaluate('chrome.tabs.query({}).then(ts=>ts.map(t=>t.id))')
 missing=await page.evaluate('''async(x)=>{const s=await(await import('./lib/sources.js')).readSource();return chrome.runtime.sendMessage({type:'START',...x.scope,vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,profileId:x.p.id,expected:{tenancy:x.p.tenancy,username:x.p.username,identityDomain:x.p.identityDomain},mode:'login'});}''',{'scope':missing_scope,'p':profile})
 assert not missing['ok'],missing
 assert await page.evaluate('chrome.tabs.query({}).then(ts=>ts.map(t=>t.id))')==before
 ok('an absent private origin-window ID is rejected without opening a replacement tab or window')
 assert not errors,errors
 (work/'privacy-login-report.json').write_text(json.dumps({'count':len(checks),'checks':checks,'physicalWindowCloseVerified':False,'scope':'Real normal/private official Linux browser windows, native incognito setting in disposable profile, real WebCrypto/OPFS and cookie jars; OCI hosts mapped only to loopback TLS synthetic pages. No physical user PC or customer login.'},ensure_ascii=False,indent=2)+'\n')
 return ctx
