import {MAX_BYTES,MAX_PROFILES,normalizeProfile} from './model.js';
export const GRID_COLUMNS=[['name','별칭'],['tenancy','테넌시'],['identityDomain','Domain'],['username','아이디'],['password','비밀번호'],['bypassCode','Bypass Code'],['folder','폴더']];
export function parseTSV(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_BYTES)throw new Error('붙여넣기는 512 KiB 이하여야 합니다.');
 const rows=[[]];let cell='',quoted=false,ended=false,closed=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];ended=false;
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(closed&&!['\t','\n','\r'].includes(c))throw new Error('따옴표 뒤의 셀 형식을 확인해 주세요. 엑셀 범위를 다시 복사하세요.');
  if(c==='"'&&cell===''){quoted=true;continue;}
  if(c==='\t'){rows.at(-1).push(cell);cell='';closed=false;continue;}
  if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;rows.at(-1).push(cell);rows.push([]);cell='';closed=false;ended=true;continue;}
  cell+=c;
 }
 if(quoted)throw new Error('닫히지 않은 따옴표가 있습니다. 엑셀 셀 범위를 다시 복사해 주세요.');
 if(ended)rows.pop();else rows.at(-1).push(cell);
 return rows;
}
export function pasteRectangle(rows,text,row,col){
 const cells=parseTSV(text),width=Math.max(...cells.map(r=>r.length));if(row+cells.length>MAX_PROFILES||col+width>GRID_COLUMNS.length)throw new Error('붙여넣을 범위가 표를 벗어납니다. 최대 300행·7열입니다.');
 if(cells.some(r=>r.length!==width))throw new Error('같은 열 수의 사각형 범위를 복사해 주세요.');
 const result=rows.map(r=>[...r]);while(result.length<row+cells.length)result.push(Array(7).fill(''));
 for(let r=0;r<cells.length;r++)for(let c=0;c<width;c++)result[row+r][col+c]=cells[r][c];return result;
}
export function gridProfile(row,folders,id,index=0){
  const data=Object.fromEntries(GRID_COLUMNS.map(([key],i)=>[key,row[i]||''])),folder=folders.find(f=>f.name===data.folder.trim());
  if(data.folder.trim()&&!folder)throw new Error(`${index+1}행 G열: 폴더 이름을 확인해 주세요.`);
  for(const [key,label] of [['tenancy','테넌시'],['username','아이디'],['password','비밀번호'],['bypassCode','Bypass Code']])if(!data[key].trim())throw new Error(`${index+1}행 ${label}: 필수 셀이 비어 있습니다.`);
  try{return normalizeProfile({...data,id,identityDomain:data.identityDomain.trim()||folder?.defaults.identityDomain||'Default',folderId:folder?.id||null});}catch(e){throw new Error(`${index+1}행: ${e.message}`);}
}
export function gridProfiles(rows,folders=[],makeId=()=>crypto.randomUUID()){
 let end=rows.length;while(end&&rows[end-1].every(v=>v===''))end--;if(!end)throw new Error('등록할 계정을 붙여넣어 주세요.');
 return rows.slice(0,end).map((row,index)=>gridProfile(row,folders,makeId(),index));
}
export class AccountGrid{
 constructor(host,onChange=()=>{}){this.host=host;this.onChange=onChange;this.rows=[];this.anchor=[0,0];this.end=[0,0];this.reveal=false;this.disabled=false;this.reset();}
 reset(folders=[]){this.disabled=false;this.folders=folders;this.rows=Array.from({length:12},()=>Array(7).fill(''));this.rowIds=[];this.rowChecks=new Set();this.editing=false;this.anchor=[0,0];this.end=[0,0];this.draw();}
 edit(rows,ids,folders=[]){this.reset(folders);this.editing=true;this.rows=rows.map(r=>[...r]);this.rowIds=[...ids];this.draw();}
 clear(){this.rows=[];this.rowIds=[];this.rowChecks=new Set();this.editing=false;this.host.replaceChildren();}
 removeChecked(){if(this.disabled||!this.rowChecks.size)return;this.rows=this.rows.filter((r,i)=>!this.rowChecks.has(i));this.rowIds=this.rowIds.filter((id,i)=>!this.rowChecks.has(i));this.rowChecks.clear();this.anchor=[0,0];this.end=[0,0];this.draw();this.onChange();}
 read(){return gridProfiles(this.rows,this.folders);}
 focus(r=0,c=0){this.host.querySelector(`[data-r="${r}"][data-c="${c}"] input:not([hidden]),[data-r="${r}"][data-c="${c}"] select`)?.focus();}
 setDisabled(value){this.disabled=value;for(const el of this.host.querySelectorAll('input,select,button'))el.disabled=value;}
 setReveal(value){this.reveal=value;for(const el of this.host.querySelectorAll('[data-secret]'))el.type=value?'text':'password';}
 selection(){const [a,b]=this.anchor,[x,y]=this.end;for(const td of this.host.querySelectorAll('td[data-r]'))td.setAttribute('aria-selected',String(+td.dataset.r>=Math.min(a,x)&&+td.dataset.r<=Math.max(a,x)&&+td.dataset.c>=Math.min(b,y)&&+td.dataset.c<=Math.max(b,y)));}
 draw(){
  this.host.replaceChildren();const table=document.createElement('table');table.className='account-grid'+(this.editing?' editing-grid':'');table.setAttribute('role','grid');table.setAttribute('aria-multiselectable','true');table.setAttribute('aria-label',this.editing?'기존 계정 편집 표':'계정 일괄 등록 표');const head=table.createTHead().insertRow();
  for(const label of ['행',...GRID_COLUMNS.map(([key,label],i)=>String.fromCharCode(65+i)+' · '+label)]){const th=document.createElement('th');th.scope='col';th.textContent=label;head.append(th);}
  const body=table.createTBody();
  if(this.editing){const all=document.createElement('input');all.type='checkbox';all.setAttribute('aria-label','표의 모든 행 선택');all.checked=!!this.rows.length&&this.rowChecks.size===this.rows.length;all.indeterminate=this.rowChecks.size>0&&!all.checked;all.onchange=()=>{this.rowChecks=all.checked?new Set(this.rows.map((_,i)=>i)):new Set();this.draw();this.host.dispatchEvent(new Event('rowselection'));};head.cells[0].replaceChildren(all);}
  this.rows.forEach((row,r)=>{const tr=body.insertRow(),index=document.createElement('th');index.scope='row';if(this.editing){const check=document.createElement('input');check.type='checkbox';check.checked=this.rowChecks.has(r);check.setAttribute('aria-label',`${r+1}행 선택`);check.onchange=()=>{if(check.checked)this.rowChecks.add(r);else this.rowChecks.delete(r);const all=head.querySelector('input');all.checked=!!this.rows.length&&this.rowChecks.size===this.rows.length;all.indeterminate=this.rowChecks.size>0&&!all.checked;this.host.dispatchEvent(new Event('rowselection'));};index.append(check,document.createTextNode(String(r+1)));}else index.textContent=String(r+1);tr.append(index);
   GRID_COLUMNS.forEach(([key,label],c)=>{const td=tr.insertCell();td.dataset.r=r;td.dataset.c=c;td.setAttribute('role','gridcell');const input=document.createElement('input');input.value=row[c];input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label',`${r+1}행 ${label}`);input.maxLength=key==='password'?2000:key==='bypassCode'?1000:320;
    if(['password','bypassCode'].includes(key)){input.dataset.secret='';input.type=this.reveal?'text':'password';}
    if(key==='identityDomain'){
     const select=document.createElement('select');select.setAttribute('aria-label',`${r+1}행 Domain 선택`);
     for(const [value,text] of [['','폴더 기본값'],['Default','Default'],['OracleIdentityCloudService','OracleIdentityCloudService'],['custom','직접 입력']])select.add(new Option(text,value));
     select.value=['','Default','OracleIdentityCloudService'].includes(row[c])?row[c]:'custom';input.hidden=select.value!=='custom';input.placeholder='직접 입력';select.onchange=()=>{input.hidden=select.value!=='custom';row[c]=select.value==='custom'?input.value:select.value;this.onChange();if(!input.hidden)input.focus();};td.append(select);
    }
    if(key==='folder'){input.setAttribute('list','bulk-folder-options');input.placeholder='미분류';}
    input.oninput=()=>{row[c]=input.value;this.onChange();};td.append(input);
    td.onpointerdown=e=>{if(this.disabled)return;if(e.shiftKey){e.preventDefault();this.end=[r,c];this.selection();return;}this.anchor=[r,c];this.end=[r,c];this.selection();};
    td.onpointerenter=e=>{if(e.buttons===1&&!this.disabled){this.end=[r,c];this.selection();}};
    td.onpaste=e=>{if(this.disabled)return;e.preventDefault();try{this.rows=pasteRectangle(this.rows,e.clipboardData.getData('text/plain'),r,c);while(this.rowIds.length<this.rows.length)this.rowIds.push(null);this.draw();this.focus(r,c);this.onChange();}catch(error){this.host.dispatchEvent(new CustomEvent('griderror',{detail:error.message}));}};
    td.oncopy=e=>{if(this.anchor[0]===this.end[0]&&this.anchor[1]===this.end[1])return;e.preventDefault();const selected=[];for(let a=Math.min(this.anchor[0],this.end[0]);a<=Math.max(this.anchor[0],this.end[0]);a++){const cells=[];for(let b=Math.min(this.anchor[1],this.end[1]);b<=Math.max(this.anchor[1],this.end[1]);b++){const v=this.rows[a][b];cells.push(/[\t\n\r"]/.test(v)?'"'+v.replaceAll('"','""')+'"':v);}selected.push(cells.join('\t'));}e.clipboardData.setData('text/plain',selected.join('\n'));};
    td.onkeydown=e=>{
     if(e.shiftKey&&e.key.startsWith('Arrow')){e.preventDefault();const d={ArrowDown:[1,0],ArrowUp:[-1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[e.key];this.end=[Math.max(0,Math.min(this.rows.length-1,this.end[0]+d[0])),Math.max(0,Math.min(6,this.end[1]+d[1]))];this.selection();return;}
     if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();this.anchor=[0,0];this.end=[this.rows.length-1,6];this.selection();return;}
     if((e.key==='Delete'||e.key==='Backspace')&&(this.anchor[0]!==this.end[0]||this.anchor[1]!==this.end[1])){e.preventDefault();for(let a=Math.min(this.anchor[0],this.end[0]);a<=Math.max(this.anchor[0],this.end[0]);a++)for(let b=Math.min(this.anchor[1],this.end[1]);b<=Math.max(this.anchor[1],this.end[1]);b++)this.rows[a][b]='';this.draw();this.focus(r,c);this.onChange();return;}
     if(e.key==='Enter'){e.preventDefault();this.focus(Math.min(this.rows.length-1,r+1),c);}
    };
   });
  });this.host.append(table);this.selection();
 }
 addRows(){if(this.disabled||this.rows.length>=300)return;const count=Math.min(10,300-this.rows.length);this.rows.push(...Array.from({length:count},()=>Array(7).fill('')));this.rowIds.push(...Array(count).fill(null));this.draw();this.onChange();}
}
