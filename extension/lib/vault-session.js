// Keys and the fixed, per-vault deadline exist only in browser session memory.
import {VaultError,unbase64} from './vault-crypto.js';
export const VAULT_TIMEOUT_MS=14*60*60*1000;
export const SESSION_KEYS=['vaultKeys','vaultLease','vaultLockEpoch'];
const mutex='oci-companion-vault-session';
const locked=()=>new VaultError('VAULT_LOCKED','금고가 잠겼습니다. 다시 잠금 해제해 주세요.');
async function state(){const s=await chrome.storage.session.get(SESSION_KEYS);if(!s.vaultLockEpoch){s.vaultLockEpoch=crypto.randomUUID();await chrome.storage.session.set({vaultLockEpoch:s.vaultLockEpoch});}return s;}
async function notify(jobs){for(const tabId of jobs){chrome.tabs.sendMessage(tabId,{type:'VAULT_LOCKED'},{frameId:0}).catch(()=>{});chrome.action.setBadgeText({tabId,text:''}).catch(()=>{});}}
async function schedule(keys){const deadlines=Object.values(keys).map(k=>k.expiresAt);const lease=deadlines.length?{expiresAt:Math.min(...deadlines)}:null;await chrome.storage.session.set({vaultKeys:keys,vaultLease:lease});if(lease)await chrome.alarms.create('vault-expire',{when:lease.expiresAt});else await chrome.alarms.clear('vault-expire');}
async function clearWithin(){const all=await chrome.storage.session.get(null),jobs=Object.keys(all).filter(k=>k.startsWith('job:')).map(k=>Number(k.slice(4)));await chrome.storage.session.set({vaultLease:null,vaultLockEpoch:crypto.randomUUID()});await chrome.storage.session.remove(['onedriveAuth','onedrivePending','onedriveRetry','vaultKeys','identityBindings','lastUsed',...Object.keys(all).filter(k=>k.startsWith('job:')||k.startsWith('status:'))]);await chrome.alarms.clear('vault-expire');await chrome.alarms.clear('onedrive-auth-expire');await chrome.alarms.clear('onedrive-device-expire');await notify(jobs);}
async function live(s){
 const keys={...s.vaultKeys},expired=new Set(Object.entries(keys).filter(([,k])=>!Number.isFinite(k.expiresAt)||k.expiresAt<=Date.now()).map(([id])=>id));
 if(expired.size){
  for(const id of expired)delete keys[id];
  const all=await chrome.storage.session.get(null),jobs=Object.entries(all).filter(([k,v])=>k.startsWith('job:')&&expired.has(v.vaultId||v.source?.vaultId||v.sourceRef?.vaultId)).map(([k])=>Number(k.slice(4)));
  const statuses=Object.entries(all).filter(([k,v])=>k.startsWith('status:')&&(!v.vaultId||expired.has(v.vaultId))).map(([k])=>k);
  await chrome.storage.session.remove(['identityBindings','lastUsed',...statuses,...jobs.flatMap(id=>['job:'+id,'status:'+id])]);await schedule(keys);await notify(jobs);
 }
 return {...s,vaultKeys:keys};
}
export function lockVaults(){return navigator.locks.request(mutex,clearWithin);}
export function lockEpoch(){return navigator.locks.request(mutex,async()=>(await live(await state())).vaultLockEpoch);}
export function vaultSession(id){return navigator.locks.request(mutex,async()=>(await live(await state())).vaultKeys?.[id]||null);}
export function installVaultSession(id,key,expectedLockEpoch){return navigator.locks.request(mutex,async()=>{unbase64(key,32);const s=await live(await state());if(s.vaultLockEpoch!==expectedLockEpoch)throw locked();const unlockedAt=Date.now();const entry={key,epoch:crypto.randomUUID(),unlockedAt,expiresAt:unlockedAt+VAULT_TIMEOUT_MS};await schedule({...s.vaultKeys,[id]:entry});return entry.epoch;});}
export function withLockEpoch(expected,fn){return navigator.locks.request(mutex,async()=>{if((await state()).vaultLockEpoch!==expected)throw locked();return fn();});}
export function withVaultAccess(id,epoch,fn=()=>true){return navigator.locks.request(mutex,async()=>{const s=await live(await state());if(!s.vaultKeys?.[id]||s.vaultKeys[id].epoch!==epoch)throw locked();return fn();});}
// Activity checks expiry; it never extends an authenticated deadline.
export function touchVaults(){return navigator.locks.request(mutex,async()=>Object.keys((await live(await state())).vaultKeys).length>0);}
export function expireVaults(){return navigator.locks.request(mutex,async()=>{await live(await state());});}
