const ID=/^[a-zA-Z0-9_-]{1,80}$/;
export function folderId(value){if(value==null||value==='')return null;if(typeof value!=='string'||!ID.test(value))throw new Error('폴더 ID를 확인해 주세요.');return value;}
export function normalizeFolders(raw=[],kind='accounts'){
 if(!Array.isArray(raw)||raw.length>100)throw new Error('폴더는 최대 100개까지 만들 수 있습니다.');
 const folders=raw.map(f=>{
  const id=folderId(f?.id);if(!id||typeof f.name!=='string'||!f.name.trim()||f.name.length>100||f.name.includes('\0'))throw new Error('폴더 이름과 ID를 확인해 주세요.');
  const d=f.defaults||{},defaults={};
  for(const key of kind==='cli'?['region','compartmentPath']:['identityDomain']){const v=d[key];if(v!==undefined){if(typeof v!=='string'||v.length>(key==='compartmentPath'?1000:150)||v.includes('\0'))throw new Error('폴더 기본값을 확인해 주세요.');defaults[key]=v.trim();}}
  return {id,name:f.name.trim(),defaults};
 });
 if(new Set(folders.map(f=>f.id)).size!==folders.length||new Set(folders.map(f=>f.name)).size!==folders.length)throw new Error('폴더 이름 또는 ID가 중복됩니다.');return folders;
}
export function validateFolderRefs(items,folders){const ids=new Set(folders.map(f=>f.id));for(const item of items)if(item.folderId&&!ids.has(item.folderId))throw new Error('목록에 없는 폴더를 참조하고 있습니다.');}
export function folderGroups(items,folders,query='',expanded=new Set()){
 const q=query.trim().toLocaleLowerCase(),matches=item=>!q||[item.name,item.tenancy,item.username].filter(Boolean).some(v=>v.toLocaleLowerCase().includes(q));
 return [...folders,{id:null,name:'미분류',defaults:{}}].map(folder=>{const all=items.filter(p=>(p.folderId||null)===folder.id),matched=all.filter(matches);return {folder,items:q?matched:all,count:all.length,open:q?matched.length>0:expanded.has(folder.id)};});
}
