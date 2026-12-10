"""Synthetic Oracle RC63/ACS fixture. No vendor templates or customer data."""
import asyncio,json
from pathlib import Path
from playwright.async_api import expect

def fixture(case,profile,destination):
 body='''<style>body{font:16px system-ui;margin:40px;background:#f5f4f2}.rc63form{padding:30px;background:white;width:500px}input{display:block;width:90%;padding:12px;margin:20px 0}.rc63submit{padding:16px;background:#312d29;color:white;width:60px}.inActive{opacity:.5}.acs-wrapper{position:fixed;z-index:99;top:30px;left:30px;padding:24px;width:520px;background:white;box-shadow:0 8px 30px #0005}.acs-close{float:right}.acs-buttons{display:flex;gap:20px;margin:24px 0}</style><div class="rc63form"><label>Cloud Account Name<input id="cloudAccountName" value="remembered-unrelated-tenant"></label><div class="rc63submit inActive"><a id="cloudAccountButton" href="javascript:void(0)">Next</a></div></div>'''
 popup='''<section id="acs-wrapper" class="acs-wrapper show" role="dialog" data-trackas="active-country-select" aria-label="Country selector"><button class="acs-close" aria-label="close country selector">×</button><p id="continue-message">Would you like to visit an Oracle country site closer to you?</p><p id="stay-message"></p><div class="acs-buttons"><button id="choose-country">Visit Oracle Korea</button><button id="stay-here">No thanks, I'll stay here</button></div><a>See this page for a different country/region</a></section>'''
 if case=='entry-unknown-dialog':popup=popup.replace('id="acs-wrapper"','id="unrelated-dialog"').replace('class="acs-wrapper show"','class="other-dialog"').replace('data-trackas="active-country-select"','data-trackas="consent"')
 if case=='entry-duplicate-close':popup=popup.replace('<p id="continue-message">','<button class="acs-close" aria-label="close country selector">Other</button><p id="continue-message">')
 if case=='entry-country-missing-close':popup=popup.replace('<button class="acs-close" aria-label="close country selector">×</button>','')
 late=case=='entry-country-late';delayed_handler=case=='entry-handler-late';init_late=case in ['entry-init-late','entry-country-init','entry-init-hold'];has_popup=case not in ['entry-no-popup','entry-init-late','entry-init-hold','entry-remembered']
 script='''globalThis.entryStats={close:0,locale:0,submit:0,blocked:0,wrong:0,keyup:0,submitted:[]};let ready=INIT_READY;const input=document.getElementById('cloudAccountName'),next=document.getElementById('cloudAccountButton');document.cookie='fixture-original=untouched; path=/; Secure';localStorage.setItem('fixture-remembered','remembered-unrelated-tenant');
 function validate(){entryStats.keyup++;if(ready&&input.value)next.parentElement.classList.remove('inActive');}
 input.addEventListener('keyup',validate);if(ready)validate();
 function attach(){for(const b of document.querySelectorAll('.acs-close'))b.onclick=()=>{entryStats.close++;document.cookie='fixture-country-dismissed=true; path=/; Secure';b.closest('section').remove();};const locale=document.getElementById('choose-country');if(locale)locale.onclick=()=>entryStats.locale++;}
 function show(){document.body.insertAdjacentHTML('beforeend',POPUP);if(!DELAYED)attach();else setTimeout(attach,900);}
 if(HAS_POPUP){if(LATE)setTimeout(show,120);else show();}
 if(INIT_LATE&&!HOLD)setTimeout(()=>{input.value=localStorage.getItem('fixture-remembered');ready=true;validate();},1100);
 next.onclick=()=>{if(document.querySelector('section[role=dialog]')||!ready||next.parentElement.classList.contains('inActive')){entryStats.blocked++;return;}entryStats.submit++;entryStats.submitted.push(input.value);if(input.value!==TENANCY){entryStats.wrong++;return;}sessionStorage.setItem('entry-stats',JSON.stringify(entryStats));location.href=DEST;};
 '''.replace('INIT_READY',json.dumps(not init_late)).replace('INIT_LATE',json.dumps(init_late)).replace('HOLD',json.dumps(case=='entry-init-hold')).replace('HAS_POPUP',json.dumps(has_popup)).replace('POPUP',json.dumps(popup)).replace('DELAYED',json.dumps(delayed_handler)).replace('LATE',json.dumps(late)).replace('TENANCY',json.dumps(profile['tenancy'])).replace('DEST',json.dumps(destination))
 if case in ['entry-country-inert','entry-country-missing-close']:
  # Oracle's public cloudAccountClicked does not gate Next on ACS visibility.
  # Simulate a country widget whose native dismissal handler never attached.
  script=script.replace('if(!false)attach();else setTimeout(attach,900);','')
  script=script.replace("document.querySelector('section[role=dialog]')||",'')
 return '<!doctype html><html><meta charset="utf-8"><title>Synthetic Oracle account entry</title><body>'+body+'<script>'+script+'</script></body></html>'

async def run(ctx,page,worker,profile,work,choose,baseline=False):
 checks=[];out=[]
 def ok(s):checks.append(s);print('PASS',s,flush=True)
 async def status(tid):return await page.evaluate('(id)=>chrome.storage.session.get("status:"+id).then(x=>x["status:"+id])',tid)
 async def start(case):
  choose(case)
  for old in list(ctx.pages):
   if old!=page and old.url.startswith('https://'):await old.close()
  return await page.evaluate('''async(p)=>{const s=await(await import('./lib/sources.js')).readSource(),w=await chrome.windows.getCurrent();return chrome.runtime.sendMessage({type:'START',windowId:w.id,incognito:w.incognito,vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,profileId:p.id,expected:{tenancy:p.tenancy,username:p.username,identityDomain:p.identityDomain},mode:'login'});}''',profile)
 cases=['entry-country'] if baseline else ['entry-country','entry-init-late','entry-country-init','entry-remembered','entry-no-popup','entry-country-late','entry-handler-late']
 for case in cases:
  r=await start(case);assert r['ok'],r;tid=r['tabId'];st=None
  for _ in range(50 if baseline else 160):
   st=await status(tid)
   if st and not st['running']:break
   await page.wait_for_timeout(100)
  tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid);target=next(x for x in ctx.pages if x.url==tab['url'])
  if baseline:
   assert tab['url']=='https://www.oracle.com/cloud/sign-in.html' and await target.locator('#acs-wrapper').is_visible();stats=await target.evaluate('entryStats');assert stats['close']==0 and stats['blocked']>=1;out.append({'case':case,'status':st['step'],'stats':stats,'baselineStallReproduced':True});ok('previous3.0.2 stalls at the country prompt after a blocked Next click');break
  assert st['step']=='complete',{'case':case,'status':st,'url':tab['url']}
  # Same tab retains its entry-origin sessionStorage across the synthetic route.
  await target.goto('https://www.oracle.com/fixture-readback');stats=await target.evaluate('JSON.parse(sessionStorage.getItem("entry-stats"))');assert await target.evaluate("document.cookie.includes('fixture-original=untouched')&&localStorage.getItem('fixture-remembered')==='remembered-unrelated-tenant'")
  assert stats and stats['submit']==1 and stats['wrong']==stats['locale']==stats['blocked']==0 and stats['submitted']==[profile['tenancy']],stats
  if case in ['entry-country','entry-country-init','entry-country-late','entry-handler-late']:assert stats['close']==1,stats
  else:assert stats['close']==0,stats
  out.append({'case':case,'step':st['step'],'normalWindow':not tab['incognito'],'stats':{k:v for k,v in stats.items() if k!='submitted'}});ok(case+' completes tenancy/domain/password/bypass with one correct Next and no locale change')
 if not baseline:
  r=await start('entry-duplicate-close');tid=r['tabId']
  for _ in range(80):
   st=await status(tid)
   if st and not st['running']:break
   await page.wait_for_timeout(100)
  assert st['step']=='stopped';tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid);target=next(x for x in ctx.pages if x.url==tab['url']);assert await target.evaluate('entryStats.close===0&&entryStats.submit===0');ok('ambiguous country close buttons stop before tenancy submission')
  r=await start('entry-unknown-dialog');tid=r['tabId'];await page.wait_for_timeout(1800);tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid);target=next(x for x in ctx.pages if x.url==tab['url']);assert await target.evaluate('entryStats.close===0&&entryStats.submit===0');await page.evaluate('(id)=>chrome.runtime.sendMessage({type:"CANCEL",tabId:id})',tid);ok('unrelated consent dialog is never dismissed and no credentials are submitted')
  # Probe the shipped engine in the actual isolated world; no job/secret claims.
  r=await start('entry-unknown-dialog');tid=r['tabId'];await page.wait_for_timeout(900);await page.evaluate('(id)=>chrome.runtime.sendMessage({type:"CANCEL",tabId:id})',tid);tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid);target=next(x for x in ctx.pages if x.url==tab['url']);await target.evaluate("()=>{const d=document.querySelector('section');d.id='acs-wrapper';d.className='acs-wrapper';d.dataset.trackas='active-country-select';}")
  for patch,label in [({'mode':'fill'},'fill-only'),({'identity':True},'identity'),({'broker':True},'broker'),({'accountEntry':False},'non-entry context')]:
   result=await worker.evaluate('''async(x)=>(await chrome.scripting.executeScript({target:{tabId:x.id},func:patch=>OCILoginEngine.prepare({accountEntry:true,identity:false,broker:false,mode:'login',...patch}),args:[x.patch]}))[0].result''',{'id':tid,'patch':patch});assert result is False;assert await target.evaluate('entryStats.close===0');ok(label+' cannot trigger country dismissal')
  await target.goto('https://cloud.oracle.com/done');await worker.evaluate('''async(id)=>{await chrome.scripting.executeScript({target:{tabId:id},files:['engine.js']});}''',tid);await target.evaluate("document.body.innerHTML='<section id=acs-wrapper class=acs-wrapper role=dialog data-trackas=active-country-select><button class=acs-close aria-label=\"close country selector\" onclick=\"window.wrongClose=true\">Close</button></section>'")
  result=await worker.evaluate('''async(id)=>(await chrome.scripting.executeScript({target:{tabId:id},func:()=>OCILoginEngine.prepare({accountEntry:true,identity:false,broker:false,mode:'login'})}))[0].result''',tid);assert result is False and not await target.evaluate('window.wrongClose===true');ok('even a forged entry context cannot dismiss dialogs on a console origin')
  ok('original cookies and remembered localStorage survive every country-dismissal flow')
  r=await start('entry-init-hold');tid=r['tabId'];await page.wait_for_timeout(650);await page.evaluate("async()=>await(await import('./lib/vault-session.js')).lockVaults()");await page.wait_for_timeout(650);tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid);target=next(x for x in ctx.pages if x.url==tab['url']);assert await target.evaluate('entryStats.submit===0');assert not await page.evaluate('(id)=>chrome.storage.session.get("job:"+id)',tid);ok('locking the vault during entry initialization cancels the pending submit and removes the login job')
 report={'count':len(checks),'checks':checks,'scenarios':out,'scope':'Real shipped worker/isolated engine/content and encrypted synthetic vault, normal Linux Chromium with public OCI hosts mapped to loopback TLS; native Oracle page structure/async readiness recreated; no customer authentication or real Oracle network'}
 (work/('entry-baseline-report.json' if baseline else 'entry-report.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n');return report

async def run_first(ctx,page,worker,profile,work,choose,baseline=False):
 checks=[];scenarios=[]
 def ok(s):checks.append(s);print('PASS',s,flush=True)
 async def start(case):
  choose(case)
  for old in list(ctx.pages):
   if old!=page and old.url.startswith('https://'):await old.close()
  r=await page.evaluate('''async(p)=>{const s=await(await import('./lib/sources.js')).readSource(),w=await chrome.windows.getCurrent();return chrome.runtime.sendMessage({type:'START',windowId:w.id,incognito:w.incognito,vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,profileId:p.id,expected:{tenancy:p.tenancy,username:p.username,identityDomain:p.identityDomain},mode:'login'});}''',profile)
  assert r['ok'],r;tid=r['tabId']
  for _ in range(80):
   tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid)
   target=next((p for p in ctx.pages if p.url==tab.get('url') and p.url.startswith('https://www.oracle.com/cloud/sign-in.html')),None)
   if target and await target.locator('#cloudAccountName').count():return tid,target
   await page.wait_for_timeout(100)
  raise AssertionError('Entry did not load')
 for case in ['entry-country-inert','entry-country-missing-close']:
  tid,target=await start(case)
  if baseline:
   await page.wait_for_timeout(1500)
   assert await target.locator('#cloudAccountName').input_value()!=profile['tenancy']
   job=await page.evaluate('(id)=>chrome.storage.session.get("job:"+id).then(v=>v["job:"+id])',tid)
   assert job and not job['claims'] and not job['applied']
   await page.evaluate('(id)=>chrome.runtime.sendMessage({type:"CANCEL",tabId:id})',tid)
   scenarios.append({'case':case,'selectedTenancyNotEntered':True,'noStageClaimed':True})
   ok(case+' reproduces first-field stall in3.1.1 while the optional country widget has no working close handler')
   continue
  await expect(target.locator('#cloudAccountName')).to_have_value(profile['tenancy'],timeout=2000)
  for _ in range(180):
   state=await page.evaluate('(id)=>chrome.storage.session.get("status:"+id).then(v=>v["status:"+id])',tid)
   if state and not state['running']:break
   await page.wait_for_timeout(100)
  assert state['step']=='complete',state
  await target.goto('https://www.oracle.com/fixture-readback')
  stats=await target.evaluate('JSON.parse(sessionStorage.getItem("entry-stats"))')
  assert stats['submit']==1 and stats['wrong']==stats['locale']==stats['blocked']==0
  assert await target.evaluate("document.cookie.includes('fixture-original=untouched')&&localStorage.getItem('fixture-remembered')==='remembered-unrelated-tenant'")
  scenarios.append({'case':case,'normalWindow':True,'inputFilledBeforeCountryRetryDeadline':True,'submit':stats['submit'],'countrySelection':stats['locale']})
  ok(case+' fills the first field immediately and completes one native Next without changing country, cookies or remembered storage')
 if not baseline:
  tid,target=await start('entry-country-inert')
  await expect(target.locator('#cloudAccountName')).to_have_value(profile['tenancy'],timeout=2000)
  await page.evaluate("async()=>await(await import('./lib/vault-session.js')).lockVaults()")
  await page.wait_for_timeout(4000)
  assert await target.evaluate('entryStats.submit===0&&entryStats.locale===0')
  assert not await page.evaluate('(id)=>chrome.storage.session.get("job:"+id)',tid)
  ok('locking during bounded country handling cancels the pending Next and removes all job secrets')
 report={'count':len(checks),'checks':checks,'scenarios':scenarios,'scope':'Actual shipped extension and encrypted synthetic vault in normal Linux browser; official hosts mapped to loopback TLS; country close handlers intentionally absent, native-style Next independent of ACS. No customer login or user-PC root-cause confirmation.'}
 (work/('first-entry-baseline-report.json' if baseline else 'first-entry-report.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
 return report
