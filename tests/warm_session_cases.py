"""Entry has already claimed tenancy before a normal-window session picker."""
import json

async def run(ctx,page,worker,profile,work,choose,requests,baseline=False):
 checks=[];scenarios=[]
 def ok(s):checks.append(s);print('PASS',s,flush=True)
 cases=['new','recovery'] if baseline else ['new','recovery','match','ambiguous']
 for suffix in cases:
  choose('session-post-entry-'+suffix)
  for old in list(ctx.pages):
   if old!=page and old.url.startswith('https://'):await old.close()
  begin=len(requests)
  result=await page.evaluate('''async(p)=>{const s=await(await import('./lib/sources.js')).readSource(),w=await chrome.windows.getCurrent();return chrome.runtime.sendMessage({type:'START',windowId:w.id,incognito:w.incognito,vaultId:s.vaultId,sessionEpoch:s.sessionEpoch,profileId:p.id,expected:{tenancy:p.tenancy,username:p.username,identityDomain:p.identityDomain},mode:'login'});}''',profile)
  assert result['ok'],result;tid=result['tabId']
  for _ in range(75 if baseline else 220):
   state=await page.evaluate('(id)=>chrome.storage.session.get("status:"+id).then(v=>v["status:"+id])',tid)
   if state and not state['running']:break
   await page.wait_for_timeout(100)
  recent=requests[begin:]
  if baseline:
   job=await page.evaluate('(id)=>chrome.storage.session.get("job:"+id).then(v=>v["job:"+id])',tid)
   assert job and job['claims']['tenancy'] and job['applied']['tenancy']
   assert not any(job['claims'].get(s) for s in ['credentials','bypass'])
   tab=await page.evaluate('(id)=>chrome.tabs.get(id)',tid)
   expected='/v2/ui/changeTenant' if suffix=='new' else '/v2/ui/sessionPicker'
   assert expected in tab['url'],(job,tab)
   await page.evaluate('(id)=>chrome.runtime.sendMessage({type:"CANCEL",tabId:id})',tid)
   scenarios.append({'case':suffix,'stalledAfterInitialTenancy':True,'secretClaims':False})
   ok('public3.1.1 stalls at '+expected+' because entry already consumed the tenancy step')
   continue
  if state['step']!=('stopped' if suffix=='ambiguous' else 'complete'):
   probe=await worker.evaluate('''async(id)=>{const j=(await chrome.storage.session.get('job:'+id))['job:'+id],f=await chrome.webNavigation.getFrame({tabId:id,frameId:0});let page;try{page=(await chrome.scripting.executeScript({target:{tabId:id},func:()=>({path:location.pathname,engine:globalThis.OCILoginEngine?.version,running:globalThis.__ociCompanionRunning,tenancyField:!!document.querySelector('#tenant'),tenancyBlank:document.querySelector('#tenant')?.value==='',ready:document.readyState})}))[0].result;}catch(e){page={error:e.message};}return {job:j&&{documentId:j.documentId,tenancyClaim:j.tenancyClaim,claims:j.claims,applied:j.applied,tenancyReentered:j.tenancyReentered,activeIdentity:j.activeIdentity},frame:f&&{documentId:f.documentId,path:new URL(f.url).pathname},page};}''',tid)
   (work/'warm-session-failure-probe.json').write_text(json.dumps(probe,indent=2)+'\n')
  assert state['step']==('stopped' if suffix=='ambiguous' else 'complete'),state
  assert not any('fixture=other' in u or 'fixture=duplicate' in u for u in recent),recent
  applied=state['debug']['applied']
  if suffix in ['new','recovery']:
   assert all(s in applied for s in ['tenancy','credentials','bypass']),applied
   assert sum('/v2/ui/changeTenant' in u for u in recent)==1,recent
   assert sum('/credentials' in u for u in recent)==1,recent
   ok('normal post-entry '+suffix+' continues through one verified tenancy re-entry and exactly one credential/bypass flow')
  elif suffix=='match':
   assert 'sessionPick' in applied and not any('identity.oraclecloud.com' in u for u in recent)
   ok('normal post-entry matching session uses only the exact account and releases no login secrets')
  else:
   assert 'credentials' not in applied and 'bypass' not in applied
   ok('normal post-entry ambiguous sessions stop without choosing a customer or releasing credentials')
  scenarios.append({'case':suffix,'status':state['step'],'applied':applied,'normalWindow':True})
 report={'count':len(checks),'checks':checks,'scenarios':scenarios,'scope':'Actual shipped worker/content and encrypted synthetic vault in normal Linux browser. Selected tenancy entered first, then synthetic existing-session cards; Oracle hosts mapped to loopback TLS. No real customers/cookies or authentication.'}
 (work/('warm-session-baseline-report.json' if baseline else 'warm-session-report.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
 return report
