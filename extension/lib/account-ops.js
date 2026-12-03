import {normalizeConfig,normalizeProfile} from './model.js';
import {GRID_COLUMNS,gridProfile} from './grid.js';
import {appendBulkProfiles} from './bulk.js';

export function profileRows(profiles,folders){
 return profiles.map(p=>GRID_COLUMNS.map(([key])=>key==='folder'?(folders.find(f=>f.id===p.folderId)?.name||''):p[key]||''));
}
function checkedIds(profiles,ids){
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!profiles.some(p=>p.id===id)))throw new Error('선택한 계정이 변경되었습니다. 목록을 다시 확인해 주세요.');
 return new Set(ids);
}
export function editAccountRows(base,scopeIds,rows,rowIds,makeId=()=>crypto.randomUUID()){
 const scope=checkedIds(base.profiles,scopeIds),seen=new Set(),updated=new Map(),added=[];let changed=0;
 if(rows.length>300||rowIds.length>rows.length)throw new Error('표의 행 구성을 확인해 주세요.');
 let end=rows.length;while(end&&!rowIds[end-1]&&rows[end-1].every(v=>v===''))end--;
 for(let i=0;i<end;i++){
  const id=rowIds[i],old=id?base.profiles.find(p=>p.id===id):null;
  if(id&&(!scope.has(id)||seen.has(id)))throw new Error('표의 계정 ID를 확인해 주세요.');
  const value=gridProfile(rows[i],base.folders||[],id||makeId(),i);
  if(old){
   if(rows[i][2]===old.identityDomain)value.identityDomain=old.identityDomain;
   if(!Object.hasOwn(old,'folderId')&&!value.folderId)delete value.folderId;
   seen.add(id);const same=old.tenancy===value.tenancy&&old.username===value.username&&old.identityDomain===value.identityDomain;
   const p=normalizeProfile({...old,...value,selectors:old.selectors,identityOrigins:same?old.identityOrigins:[]});
   updated.set(id,p);if(JSON.stringify(p)!==JSON.stringify(old))changed++;
  }else added.push(value);
 }
 const removed=base.profiles.filter(p=>scope.has(p.id)&&!seen.has(p.id));
 const profiles=base.profiles.filter(p=>!scope.has(p.id)||seen.has(p.id)).map(p=>updated.get(p.id)||p);
 // Existing rows retain stable IDs and hidden metadata; rows outside this edit
 // scope never derive their identity from a label, tenancy or spreadsheet index.
 const config=normalizeConfig({...base,schemaVersion:2,profiles:added.length?appendBulkProfiles(profiles,added):profiles});
 return {config,added:added.length,changed,deleted:removed.length,removed,review:[...updated.values(),...added]};
}
export function deleteAccounts(config,ids){const chosen=checkedIds(config.profiles,ids);return normalizeConfig({...config,schemaVersion:2,profiles:config.profiles.filter(p=>!chosen.has(p.id))});}
export function deleteAccountFolder(config,id,deleteContents=false){
 if(!config.folders.some(f=>f.id===id))throw new Error('폴더가 변경되었습니다. 목록을 다시 확인해 주세요.');
 const profiles=deleteContents?config.profiles.filter(p=>p.folderId!==id):config.profiles.map(p=>p.folderId===id?{...p,folderId:null}:p);
 return normalizeConfig({...config,schemaVersion:2,folders:config.folders.filter(f=>f.id!==id),profiles});
}
