import {normalizeProfile} from './model.js';

// Compare authentication inputs, not labels/folders or JSON property order.
// Learned origins belong to the running job and never alter this snapshot.
export function authenticationText(raw){
 const p=normalizeProfile(raw);
 return JSON.stringify({id:p.id,tenancy:p.tenancy,identityDomain:p.identityDomain,username:p.username,password:p.password,bypassCode:p.bypassCode,identityOrigins:[...p.identityOrigins].sort(),selectors:Object.fromEntries(Object.entries(p.selectors).sort(([a],[b])=>a.localeCompare(b)))});
}
export function sourceDifference(job,fresh,profile){
 if(!profile)return 'profile-missing';
 if(fresh.vaultId!==job.vaultId)return 'vault-replaced';
 if(fresh.sessionEpoch!==job.sessionEpoch)return 'unlock-changed';
 if(fresh.target!==job.source.target||(fresh.connection??null)!==(job.source.connection??null))return 'binding-changed';
 return 'none';
}
export function sourceReadFailure(error){
 if(error?.code==='TEAM_PERMISSION')return 'file-access-required';
 if(['VAULT_LOCKED','VAULT_UNLOCK'].includes(error?.code))return 'unlock-changed';
 return 'source-unreadable';
}
