import test from 'node:test';
import assert from 'node:assert/strict';
import {VAULT_TIMEOUT_MS,lockEpoch,installVaultSession,vaultSession,touchVaults,expireVaults,lockVaults,withVaultAccess} from '../extension/lib/vault-session.js';

test('per-vault fourteen-hour deadlines never slide and expiry removes only that vault/jobs; manual lock cancels late unlock',async()=>{
 const data={},alarms={},notified=[];let queue=Promise.resolve();
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request:(_name,fn)=>{const next=queue.then(fn);queue=next.catch(()=>{});return next;}}}});
 globalThis.chrome={storage:{session:{get:async keys=>structuredClone(keys===null?data:Object.fromEntries((Array.isArray(keys)?keys:[keys]).filter(k=>k in data).map(k=>[k,data[k]]))),set:async values=>Object.assign(data,structuredClone(values)),remove:async keys=>{for(const k of Array.isArray(keys)?keys:[keys])delete data[k];}}},alarms:{create:async(n,a)=>alarms[n]=a,clear:async n=>delete alarms[n]},tabs:{sendMessage:async id=>notified.push(id)},action:{setBadgeText:async()=>{}}};
 const real=Date.now;let now=1000000;Date.now=()=>now;
 try{
  assert.equal(VAULT_TIMEOUT_MS,50400000);const key=btoa('x'.repeat(32)),epoch=await lockEpoch();await installVaultSession('a',key,epoch);const a=await vaultSession('a');now+=3600000;await touchVaults();assert.equal((await vaultSession('a')).expiresAt,a.expiresAt);await installVaultSession('b',key,epoch);const b=await vaultSession('b');assert.equal(b.expiresAt-a.expiresAt,3600000);
  data['job:1']={vaultId:'a'};data['status:1']={vaultId:'a'};data['status:3']={vaultId:'a',running:false};data['job:2']={vaultId:'b'};data['status:2']={vaultId:'b'};now=a.expiresAt+1;await expireVaults();assert.equal(await vaultSession('a'),null);assert.equal((await vaultSession('b')).epoch,b.epoch);assert(!data['job:1']);assert(!data['status:3']);assert(data['status:2']);assert(data['job:2']);assert.deepEqual(notified,[1]);assert.equal(alarms['vault-expire'].when,b.expiresAt);await assert.rejects(withVaultAccess('a',a.epoch));
  const pending=await lockEpoch();await lockVaults();assert(!data.vaultKeys);assert(!data['job:2']);await assert.rejects(installVaultSession('c',key,pending));assert.equal(await vaultSession('b'),null);
 }finally{Date.now=real;}
});
