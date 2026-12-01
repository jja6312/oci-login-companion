export const MAX_BACKGROUND_BYTES=1048576;
export const DEFAULT_APPEARANCE=Object.freeze({mode:'dark',accent:'#a477ff',background:null,transparency:75});
function background(value){
 if(typeof value!=='string'||value.length>Math.ceil(MAX_BACKGROUND_BYTES/3)*4+40)return null;
 const prefix=/^data:image\/(?:webp|png|jpeg);base64,/.exec(value);if(!prefix)return null;
 const data=value.slice(prefix[0].length);if(!data.length||data.length%4||! /^[A-Za-z0-9+/]+={0,2}$/.test(data))return null;
 const bytes=data.length/4*3-(data.endsWith('==')?2:data.endsWith('=')?1:0);return bytes<=MAX_BACKGROUND_BYTES?value:null;
}
export const DEFAULT_CLI_APPEARANCE=Object.freeze({...DEFAULT_APPEARANCE,accent:'#62ceb0'});
export const appearanceScope=value=>value==='cli'?'cli':value==='file'?'file':'local';
export const ACCENT_PRESETS=['#a477ff','#65a8ff','#62ceb0','#ed87ae','#eda86c','#b5becf'];
export function normalizeAppearance(raw){return {mode:['dark','light','system'].includes(raw?.mode)?raw.mode:'dark',accent:/^#[a-f\d]{6}$/i.test(raw?.accent||'')?raw.accent.toLowerCase():DEFAULT_APPEARANCE.accent,background:background(raw?.background),transparency:Number.isFinite(raw?.transparency)?Math.min(100,Math.max(0,Math.round(raw.transparency))):75};}
export function normalizeAppearanceStore(raw,legacy){return {...Object.fromEntries(['local','file'].map(k=>[k,normalizeAppearance(raw?.[k]??legacy)])),cli:normalizeAppearance(raw?.cli??DEFAULT_CLI_APPEARANCE)};}
export async function appearanceGet(scope){const s=await chrome.storage.local.get(['appearanceBySource','appearance']);return normalizeAppearanceStore(s.appearanceBySource,s.appearance)[appearanceScope(scope)];}
export async function appearancePatch(scope,patch){return navigator.locks.request('oci-companion-appearance-write',async()=>{
 const s=await chrome.storage.local.get(['appearanceBySource','appearance']),all=normalizeAppearanceStore(s.appearanceBySource,s.appearance),key=appearanceScope(scope);
 all[key]=normalizeAppearance({...all[key],...patch});await chrome.storage.local.set({appearanceBySource:all});return all[key];
});}
export async function prepareBackground(file){
 if(!file||file.size>10*1024*1024)throw new Error('10 MiB 이하의 JPG·PNG·WebP 사진을 선택해 주세요.');
 const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const jpeg=head[0]===255&&head[1]===216&&head[2]===255,png=[137,80,78,71,13,10,26,10].every((v,i)=>head[i]===v),webp=String.fromCharCode(...head.slice(0,4))==='RIFF'&&String.fromCharCode(...head.slice(8,12))==='WEBP';
 if(!jpeg&&!png&&!webp)throw new Error('JPG·PNG·WebP 사진만 사용할 수 있습니다.');
 let bitmap;try{bitmap=await createImageBitmap(file);}catch{throw new Error('사진을 읽지 못했습니다. 다른 파일을 선택해 주세요.');}
 try{
  if(bitmap.width*bitmap.height>40000000)throw new Error('사진 크기가 너무 큽니다. 4천만 화소 이하로 줄여 주세요.');
  const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('이 브라우저에서는 사진을 처리할 수 없습니다.');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/webp',.85);if(!background(data))throw new Error('사진을 더 작게 줄인 뒤 다시 선택해 주세요.');return data;
 }finally{bitmap.close();}
}

function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function hex(parts){return '#'+parts.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('');}
function luminance(c){return rgb(c).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);}
export function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
export function themeTokens(raw,systemDark=false){const p=normalizeAppearance(raw);const dark=p.mode==='dark'||(p.mode==='system'&&systemDark);const surface=dark?'#232235':'#ffffff';let ink=p.accent;const target=dark?[255,255,255]:[0,0,0];const start=rgb(ink);for(let i=1;contrast(ink,surface)<4.5&&i<=100;i++)ink=hex(start.map((v,k)=>v+(target[k]-v)*i/100));return {...p,dark,ink,muted:dark?'#a3a0b4':p.background?'#625d6f':'#706b7c',onAccent:contrast(p.accent,'#101018')>=contrast(p.accent,'#ffffff')?'#101018':'#ffffff'};}
export function applyAppearance(raw){const t=themeTokens(raw,matchMedia('(prefers-color-scheme: dark)').matches);const root=document.documentElement;root.dataset.theme=t.dark?'dark':'light';root.style.setProperty('--accent',t.accent);root.style.setProperty('--accent-ink',t.ink);root.style.setProperty('--on-accent',t.onAccent);root.style.setProperty('--muted',t.muted);root.dataset.wallpaper=String(!!t.background);const image=t.background?'url('+JSON.stringify(t.background)+')':'none';if(root.style.getPropertyValue('--wallpaper-image')!==image)root.style.setProperty('--wallpaper-image',image);root.style.setProperty('--wallpaper-opacity',String((100-t.transparency)/100));return t;}
