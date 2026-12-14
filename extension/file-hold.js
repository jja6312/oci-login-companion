// Keep the extension origin alive while a normal-window one-time file grant
// is needed. No key, account, file content or path is copied into this page.
const openedAt=Date.now();let hadJob=false;
async function poll(){try{const state=await chrome.runtime.sendMessage({type:'FILE_HOLD_POLL'});if(state?.busy){hadJob=true;return;}if(hadJob||Date.now()-openedAt>15000){const tab=await chrome.tabs.getCurrent();if(tab?.id)await chrome.tabs.remove(tab.id);}}catch{/* The worker can restart; retry without extending any vault lease. */}}
setInterval(poll,2000);poll();
