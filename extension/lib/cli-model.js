import {folderId,normalizeFolders,validateFolderRefs} from './folders.js';
export const CLI_OPERATIONS=Object.freeze({'instance-state':'인스턴스 상태','instance-vnics':'인스턴스 VNIC','instance-volumes':'연결된 블록 볼륨','instance-list':'인스턴스 목록'});
const text=(v,label,max,required=false)=>{if(typeof v!=='string'||v.length>max||v.includes('\0')||(required&&!v.trim()))throw new Error(label+' 값을 확인해 주세요.');return v;};
const id=v=>{if(typeof v!=='string'||! /^[a-zA-Z0-9_-]{1,80}$/.test(v))throw new Error('CLI 항목 ID를 확인해 주세요.');return v;};
export function normalizeCommand(c){
 if(!c||!['builtin','custom'].includes(c.kind))throw new Error('CLI 명령 형식을 확인해 주세요.');
 const result={id:id(c.id),name:text(c.name,'명령 이름',120,true).trim(),folderId:folderId(c.folderId),revision:c.revision??1,kind:c.kind};
 if(!Number.isSafeInteger(result.revision)||result.revision<1)throw new Error('CLI 명령 버전을 확인해 주세요.');
 if(c.kind==='builtin'){if(!Object.hasOwn(CLI_OPERATIONS,c.operation))throw new Error('지원하지 않는 기본 명령입니다.');result.operation=c.operation;}
 else{
  if(!['none','compartment','instance'].includes(c.resolver))throw new Error('조회 범위를 확인해 주세요.');
  result.resolver=c.resolver;result.body=text(c.body,'Bash 본문',20000,true);
  if(!Array.isArray(c.inputs)||c.inputs.length>20)throw new Error('입력 항목은 최대 20개입니다.');
  result.inputs=c.inputs.map(i=>{if(!/^[a-z][a-z0-9_]{0,31}$/.test(i.key)||['compartment_path','instance_name','region','local_profile','constructor','prototype'].includes(i.key))throw new Error('입력 키는 영문 소문자로 시작하는 별도 이름을 사용하세요.');return {key:i.key,label:text(i.label,'입력 이름',100,true),required:i.required!==false,default:text(i.default??'','입력 기본값',2000)};});
  if(new Set(result.inputs.map(i=>i.key)).size!==result.inputs.length)throw new Error('입력 키가 중복됩니다.');
 }
 return result;
}
export function normalizeCatalog(raw){
 if(!raw||raw.kind!=='cli'||raw.schemaVersion!==1||!Array.isArray(raw.commands)||!Array.isArray(raw.macros)||raw.commands.length>300||raw.macros.length>100)throw new Error('OCI CLI 전용 파일을 선택해 주세요.');
 const folders=normalizeFolders(raw.folders,'cli'),commands=raw.commands.map(normalizeCommand);
 const macros=raw.macros.map(m=>{
  if(!Array.isArray(m.steps)||!m.steps.length||m.steps.length>30)throw new Error('매크로는 1~30개 명령으로 구성해 주세요.');
  return {id:id(m.id),name:text(m.name,'매크로 이름',120,true).trim(),folderId:folderId(m.folderId),steps:m.steps.map(s=>{if(!Number.isSafeInteger(s.revision)||s.revision<1)throw new Error('매크로 명령 버전을 확인해 주세요.');const snapshot=normalizeCommand(s.snapshot);if(snapshot.id!==s.commandId||snapshot.revision!==s.revision)throw new Error('매크로의 명령 스냅샷을 확인해 주세요.');return {commandId:id(s.commandId),revision:s.revision,snapshot};})};
 });
 if(new Set([...commands,...macros].map(c=>c.id)).size!==commands.length+macros.length)throw new Error('CLI 항목 ID가 중복됩니다.');
 validateFolderRefs([...commands,...macros],folders);
 // A missing/changed command is retained so its macro can be repaired, never silently replaced.
 const result={kind:'cli',schemaVersion:1,folders,commands,macros};if(new TextEncoder().encode(JSON.stringify(result)).length>524288)throw new Error('CLI 목록은 512 KiB 이하여야 합니다.');return result;
}
export function defaultCatalog(){const commands=Object.keys(CLI_OPERATIONS).map(operation=>({id:operation,name:CLI_OPERATIONS[operation],folderId:null,revision:1,kind:'builtin',operation}));return normalizeCatalog({kind:'cli',schemaVersion:1,folders:[],commands,macros:[{id:'instance-check',name:'인스턴스 점검',folderId:null,steps:commands.slice(0,3).map(c=>({commandId:c.id,revision:c.revision,snapshot:c}))}]});}
export function resolveCommands(catalog,item){
 if(item.steps)return item.steps.map(s=>{const command=catalog.commands.find(c=>c.id===s.commandId);if(!command||command.revision!==s.revision||JSON.stringify({...normalizeCommand(command),folderId:null})!==JSON.stringify({...normalizeCommand(s.snapshot),folderId:null}))throw new Error('매크로의 명령이 변경되었거나 삭제됐습니다. 편집에서 각 단계를 검토하고 다시 저장하세요.');return command;});
 return [normalizeCommand(item)];
}
export function commandInputs(commands){
 const resolver=commands.some(c=>c.kind==='builtin'?c.operation!=='instance-list':c.resolver==='instance')?'instance':commands.some(c=>c.kind==='builtin'||c.resolver==='compartment')?'compartment':'none';
 const inputs=resolver==='none'?[]:[{key:'compartment_path',label:'컴파트먼트 경로',required:true,default:'',placeholder:'운영/서비스 · 최상위는 /'}];
 if(resolver==='instance')inputs.push({key:'instance_name',label:'인스턴스 이름',required:true,default:''});
 for(const c of commands)for(const input of c.inputs||[]){const old=inputs.find(i=>i.key===input.key);if(old&&(old.label!==input.label||old.default!==input.default||old.required!==input.required))throw new Error('매크로의 입력 키 정의가 다릅니다: '+input.key);if(!old)inputs.push({...input});}
 return {resolver,inputs};
}
