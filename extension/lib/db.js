function db() { return new Promise((resolve,reject)=>{
  const req = indexedDB.open('oci-companion-files',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('handles');
  req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(new Error('파일 연결 저장소를 열 수 없습니다.'));
}); }
export async function handleEntryGet(target='team'){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles'),s=t.objectStore('handles'),h=s.get(target),k=s.get(target+'-key'),p=s.get(target+'-provider'),c=s.get(target+'-cloud');t.oncomplete=()=>{d.close();resolve(p.result==='onedrive'&&c.result?{handle:null,key:c.result.key,provider:'onedrive',cloud:c.result}:{handle:h.result,key:k.result||'legacy',provider:'picker'});};t.onerror=()=>{d.close();reject(new Error('파일 연결을 읽을 수 없습니다.'));};});}
export async function handleGet(target='team'){return (await handleEntryGet(target)).handle;}
export async function handleSet(handle,target='team') {
  return navigator.locks.request('oci-companion-list-write',async()=>{const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles','readwrite'),s=t.objectStore('handles');s.put('picker',target+'-provider');if(handle){s.put(handle,target);s.put(crypto.randomUUID(),target+'-key');}else{s.delete(target);s.delete(target+'-key');}t.oncomplete=()=>{d.close();resolve();};t.onerror=()=>{d.close();reject(new Error('파일 연결을 저장할 수 없습니다.'));};});});
}

// Remote bindings contain public app/file identifiers and ciphertext only.
export async function cloudEntryGet(target='team'){
 const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles'),s=t.objectStore('handles'),r=s.get(target+'-cloud'),p=s.get(target+'-provider');t.oncomplete=()=>{d.close();resolve(p.result==='onedrive'?r.result||null:null);};t.onerror=()=>{d.close();reject(new Error('OneDrive 연결을 읽지 못했습니다.'));};});
}
export async function cloudEntrySet(target,record,expectedKey){
 const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles','readwrite'),s=t.objectStore('handles'),p=s.get(target+'-provider'),c=s.get(target+'-cloud'),k=s.get(target+'-key');let checked=0;
 const check=()=>{if(++checked!==3)return;const current=p.result==='onedrive'?c.result?.key:k.result||'legacy';if(current!==expectedKey){t.abort();return;}s.put(record,target+'-cloud');s.put('onedrive',target+'-provider');};p.onsuccess=c.onsuccess=k.onsuccess=check;
 t.oncomplete=()=>{d.close();resolve();};t.onabort=t.onerror=()=>{d.close();reject(new Error('금고 연결이 변경되었습니다. 다시 연결해 주세요.'));};});
}
export async function cloudCacheSet(target,key,cache){
 const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('handles','readwrite'),s=t.objectStore('handles'),r=s.get(target+'-cloud'),p=s.get(target+'-provider');let checked=0;const check=()=>{if(++checked!==2)return;if(p.result!=='onedrive'||r.result?.key!==key){t.abort();return;}s.put({...r.result,...cache},target+'-cloud');};r.onsuccess=p.onsuccess=check;t.oncomplete=()=>{d.close();resolve();};t.onabort=t.onerror=()=>{d.close();reject(new Error('금고 연결이 변경되었습니다. 다시 열어 주세요.'));};});
}
