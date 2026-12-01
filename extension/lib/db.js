function db() { return new Promise((resolve,reject)=>{
  const req = indexedDB.open('oci-companion-files',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('handles');
  req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(new Error('파일 연결 저장소를 열 수 없습니다.'));
}); }
export async function handleEntryGet(target='team'){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles'),s=t.objectStore('handles'),h=s.get(target),k=s.get(target+'-key');t.oncomplete=()=>{d.close();resolve({handle:h.result,key:k.result||'legacy'});};t.onerror=()=>{d.close();reject(new Error('파일 연결을 읽을 수 없습니다.'));};});}
export async function handleGet(target='team'){return (await handleEntryGet(target)).handle;}
export async function handleSet(handle,target='team') {
  return navigator.locks.request('oci-companion-list-write',async()=>{const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles','readwrite'),s=t.objectStore('handles');if(handle){s.put(handle,target);s.put(crypto.randomUUID(),target+'-key');}else{s.delete(target);s.delete(target+'-key');}t.oncomplete=()=>{d.close();resolve();};t.onerror=()=>{d.close();reject(new Error('파일 연결을 저장할 수 없습니다.'));};});});
}
