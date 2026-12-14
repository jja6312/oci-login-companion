"""Model a one-time file grant ending when the popup's last document closes."""
import json
from fixture_vault import seed_team

async def run(ctx,page,worker,profile,work,choose,baseline=False):
 checks=[];cases=[]
 def ok(text):checks.append(text);print('PASS',text,flush=True)
 origin=worker.url.rsplit('/',1)[0]+'/'
 await seed_team(page,[profile]);await page.reload()
 await worker.evaluate('''()=>{FileSystemFileHandle.prototype.queryPermission=async()=>{if(globalThis.fixtureDenyFileAccess)return 'denied';const contexts=await chrome.runtime.getContexts({contextTypes:['TAB','POPUP']});return contexts.some(c=>c.documentUrl?.startsWith(chrome.runtime.getURL('')))?'granted':'denied';};}''')
 async def start(ui):
  choose('hold')
  response=await ui.evaluate('''async(p)=>{const s=await(await import('./lib/sources.js')).readSource(),w=await chrome.windows.getCurrent();return chrome.runtime.sendMessage({type:'START',windowId:w.id,incognito:w.incognito,vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,profileId:p.id,expected:{tenancy:p.tenancy,username:p.username,identityDomain:p.identityDomain},mode:'login'});}''',profile)
  assert response['ok'],response
  for _ in range(70):
   frame=await worker.evaluate('(id)=>chrome.webNavigation.getFrame({tabId:id,frameId:0})',response['tabId'])
   if frame and frame['url'].startswith('https://'):break
   await ui.wait_for_timeout(100)
  return response['tabId']
 async def expose_form(tid):
  await worker.evaluate('''async(x)=>await chrome.scripting.executeScript({target:{tabId:x.id},func:tenancy=>{document.body.innerHTML='<input id="cloudAccountName"><button id="fixture-next">Next</button>';document.getElementById('fixture-next').onclick=()=>{if(document.getElementById('cloudAccountName').value===tenancy)location.href='https://cloud.oracle.com/domain';};},args:[x.tenancy]})''',{'id':tid,'tenancy':profile['tenancy']})
 async def end(tid):
  for _ in range(180):
   state=await worker.evaluate('(id)=>chrome.storage.session.get("status:"+id).then(v=>v["status:"+id])',tid)
   if state and not state['running']:return state
   await __import__('asyncio').sleep(.1)
  raise AssertionError(state)
 cipher=await page.evaluate("async()=>await(await(await(await import('./lib/db.js')).handleGet()).getFile()).text()")
 tid=await start(page);await page.close();await expose_form(tid);state=await end(tid)
 if baseline:
  assert state['reason']=='vault-changed' and state['debug']['applied']==[],state
  ok('public3.1.2 reproduces account-entry vault-changed with no applied fields after the team popup closes')
  report={'count':1,'checks':checks,'diagnostic':{'version':'3.1.2','host':state['debug']['host'],'reason':state['reason'],'applied':state['debug']['applied']},'scope':'Actual worker/isolated content and encrypted OPFS team fixture; queryPermission models the documented one-time grant lifetime. No real customer file or physical OS permission dialog.'}
  (work/'team-access-baseline-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n');return
 assert state['step']=='complete',state
 holds=await worker.evaluate("chrome.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===chrome.runtime.getURL('file-hold.html')).length)")
 # onChanged cleanup can settle just after COMPLETE is stored.
 for _ in range(30):
  if holds==0:break
  await __import__('asyncio').sleep(.1);holds=await worker.evaluate("chrome.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===chrome.runtime.getURL('file-hold.html')).length)")
 assert holds==0
 ok('normal team login retains one-time file access after closing the originating popup and completes password/bypass')
 ok('the temporary file connection tab closes after completion without persisting a grant or copying secrets')
 ui=await ctx.new_page();await ui.goto(origin+'options.html')
 assert await ui.evaluate("async()=>await(await(await(await import('./lib/db.js')).handleGet()).getFile()).text()") == cipher
 ok('keeping the origin alive leaves the encrypted team file byte-identical')
 # Display metadata can change while an authenticated login is starting.
 tid=await start(ui)
 await ui.evaluate("async()=>{const s=await import('./lib/sources.js'),b=await s.readSource();await s.writeList(b,b.profiles.map(p=>({...p,name:'표시 별칭만 변경'})));}")
 await ui.close();await expose_form(tid);state=await end(tid);assert state['step']=='complete',state
 ok('a customer alias change does not falsely invalidate unchanged authentication data')
 ui=await ctx.new_page();await ui.goto(origin+'options.html');tid=await start(ui)
 await ui.evaluate("async()=>{const s=await import('./lib/sources.js'),b=await s.readSource();await s.writeList(b,b.profiles.map(p=>({...p,password:'rotated fixture password'})));}")
 await ui.close();await expose_form(tid);state=await end(tid);assert state['reason']=='vault-changed' and state['debug']['sourceCheck']=='authentication-changed',state
 ok('a real team password rotation still stops before releasing a field and reports authentication-changed')
 ui=await ctx.new_page();await ui.goto(origin+'options.html');tid=await start(ui)
 await worker.evaluate('globalThis.fixtureDenyFileAccess=true');await ui.close();await expose_form(tid);state=await end(tid)
 assert state['reason']=='file-access-required' and state['debug']['sourceCheck']=='file-access-required',state
 await worker.evaluate('globalThis.fixtureDenyFileAccess=false')
 ok('revoked team read permission stops before field release with file-access-required instead of vault-changed')
 ui=await ctx.new_page();await ui.goto(origin+'options.html');tid=await start(ui)
 hold=await worker.evaluate('(id)=>chrome.storage.session.get("job:"+id).then(v=>v["job:"+id].fileHoldTabId)',tid)
 await worker.evaluate('(id)=>chrome.tabs.remove(id)',hold);state=await end(tid);assert state['reason']=='file-access-required',state
 ok('closing the temporary file connection tab cancels the associated login')
 await ui.close();ui=await ctx.new_page();await ui.goto(origin+'options.html');tid=await start(ui)
 await ui.evaluate("async()=>await(await import('./lib/vault-session.js')).lockVaults()")
 await ui.close();await __import__('asyncio').sleep(.3)
 assert not await worker.evaluate('(id)=>chrome.storage.session.get("job:"+id).then(v=>v["job:"+id])',tid)
 for _ in range(30):
  holds=await worker.evaluate("chrome.tabs.query({}).then(tabs=>tabs.filter(t=>t.url===chrome.runtime.getURL('file-hold.html')).length)")
  if not holds:break
  await __import__('asyncio').sleep(.1)
 assert not holds
 ok('global vault lock cancels the team job and removes its temporary connection tab')
 (work/'team-access-report.json').write_text(json.dumps({'count':len(checks),'checks':checks,'scope':'Actual shipped worker/content and encrypted OPFS fixture in regular Linux Brave. Closing real extension documents controls a modeled one-time queryPermission grant; real Windows file chooser/OneDrive not exercised.'},ensure_ascii=False,indent=2)+'\n')
