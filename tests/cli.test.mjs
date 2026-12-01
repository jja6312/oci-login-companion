import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {defaultCatalog,normalizeCatalog,normalizeCommand,resolveCommands,commandInputs} from '../extension/lib/cli-model.js';
import {generateBash,bashQuote} from '../extension/lib/cli-bash.js';
import {normalizeConfig} from '../extension/lib/model.js';
import {parseTSV,pasteRectangle,gridProfiles} from '../extension/lib/grid.js';
import {folderGroups} from '../extension/lib/folders.js';
const catalog=defaultCatalog(),values={compartment_path:'Ops/Service',instance_name:'app'};
const p={id:'p',tenancy:'demo',name:'Demo',username:'u@example.invalid',password:' p ',bypassCode:'000123'};
const folders=[{id:'ops',name:'운영',defaults:{identityDomain:'OracleIdentityCloudService'}}];
test('v2 folders roundtrip with exact secrets; dangling folder IDs rejected',()=>{const c=normalizeConfig({schemaVersion:2,folders,profiles:[{...p,folderId:'ops'}]});assert.equal(c.profiles[0].password,' p ');assert.equal(c.profiles[0].bypassCode,'000123');assert.throws(()=>normalizeConfig({...c,folders:[]}));assert.throws(()=>normalizeConfig({...c,schemaVersion:99}));});
test('search expands only matched folders without modifying the saved expansion',()=>{const expanded=new Set([null,'ops']),groups=folderGroups([{...p,folderId:'ops'}],folders,'demo',expanded);assert.equal(groups[0].open,true);assert.equal(groups[1].open,false);assert.deepEqual([...expanded],[null,'ops']);});
test('spreadsheet parses rectangular Excel data with quoted tabs/newlines and preserves secret whitespace',()=>{assert.deepEqual(parseTSV('alias\t" a\tb "\t000123\r\n'),[['alias',' a\tb ','000123']]);assert.deepEqual(parseTSV('"a\nline"\t"a""quote"'),[['a\nline','a"quote']]);const rows=pasteRectangle([Array(7).fill('')],'Demo\tdemo\t\tu@example.invalid\t p \t000123\t운영\r\n',0,0),profile=gridProfiles(rows,folders,()=> 'p')[0];assert.equal(profile.identityDomain,'OracleIdentityCloudService');assert.equal(profile.password,' p ');assert.equal(profile.folderId,'ops');assert.equal(profile.bypassCode,'000123');});
test('spreadsheet rejects out of bounds, missing interior cells and unknown folders atomically',()=>{const rows=[Array(7).fill('')];assert.throws(()=>pasteRectangle(rows,'a\tb',0,6));assert.deepEqual(rows,[Array(7).fill('')]);assert.throws(()=>pasteRectangle(rows,'a',300,0));assert.throws(()=>parseTSV('"not closed'));assert.throws(()=>gridProfiles([['a','demo','','u','p','','']],folders),/1행/);assert.throws(()=>gridProfiles([['a','demo','','u','p','b','unknown']],folders),/G열/);});
test('CLI catalogs are separate typed payloads with bounded/custom input validation',()=>{assert.throws(()=>normalizeCatalog({schemaVersion:1,profiles:[]}));assert.throws(()=>normalizeCommand({id:'a',name:'x',kind:'custom',resolver:'none',body:'true',inputs:[{key:'HOME',label:'bad'}]}));assert.throws(()=>normalizeCommand({id:'a',name:'x',kind:'custom',resolver:'none',body:'true',inputs:[{key:'region',label:'bad'}]}));assert.equal(normalizeCatalog(catalog).commands.length,4);});
test('changed macro references stop until reviewed; shared input definitions must agree',()=>{const changed=structuredClone(catalog);changed.commands[0].revision++;assert.throws(()=>resolveCommands(changed,changed.macros[0]),/변경/);const sameCounter=structuredClone(catalog);sameCounter.commands[0].operation='instance-list';assert.throws(()=>resolveCommands(sameCounter,sameCounter.macros[0]),/변경/);const make=(id,label)=>normalizeCommand({id,name:id,kind:'custom',resolver:'none',body:'true',inputs:[{key:'value',label,required:true,default:''}]});assert.throws(()=>commandInputs([make('a','A'),make('b','B')]));});
test('default Bash has no profile/auth flag and safely quotes values without substituting input code',()=>{const script=generateBash(catalog,catalog.macros[0],values);assert(!script.includes('--profile'));assert(!script.includes('--auth'));assert(script.startsWith('# OCI Companion'));assert.equal((script.match(/^instance_id=\$\(cli_resolve_instance/gm)||[]).length,1);assert(script.includes('set -euo pipefail'));assert.equal(bashQuote("a'b"),"'a'\"'\"'b'");assert.throws(()=>generateBash(catalog,catalog.commands[0],{...values,compartment_path:'Ops//Service'}));});
const hasBash=process.platform!=='win32'&&spawnSync('bash',['-c','command -v jq && command -v python3']).status===0;
function execute(item,inputs={},scenario='normal'){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oci-cli-fixture-'));
 const fake=`#!/usr/bin/env python3
import os,sys,json
args=sys.argv[1:]
with open(os.environ['FIXTURE_LOG'],'a') as f: f.write(json.dumps(args)+'\\n')
case=os.environ.get('FIXTURE_CASE')
def arg(k): return args[args.index(k)+1] if k in args else ''
if case=='denied': sys.stderr.write('NotAuthorizedOrNotFound\\n');sys.exit(7)
if 'compartment' in args:
 name='Ops' if arg('--compartment-id').startswith('ocid1.tenancy.') else 'Service'
 data=[{'id':'ocid1.compartment.'+name,'name':name,'lifecycle-state':'ACTIVE'}]
 if case=='missing':data=[]
 if case=='duplicate-compartment':data=data*2
elif 'volume-attachment' in args:data=[]
elif 'list' in args:
 data=[{'id':'ocid1.instance.fixture','display-name':arg('--display-name'),'lifecycle-state':'STOPPED'}]
 if case=='duplicate-instance':data=data*2
elif 'get' in args:data={'id':'ocid1.instance.fixture','lifecycle-state':'STOPPED'}
else:data=[]
print(json.dumps({'data':data}))
`;
 fs.writeFileSync(path.join(dir,'oci'),fake,{mode:0o700});fs.writeFileSync(path.join(dir,'config'),'[DEFAULT]\ntenancy=ocid1.tenancy.fixture\n');
 const script=generateBash(catalog,item,{...values,...inputs});const checked=spawnSync('bash',['-n'],{input:script,encoding:'utf8'});assert.equal(checked.status,0,checked.stderr);
 const run=spawnSync('bash',[],{input:script,encoding:'utf8',env:{...process.env,PATH:dir+path.delimiter+process.env.PATH,OCI_CLI_CONFIG_FILE:path.join(dir,'config'),OCI_CLI_TENANCY:inputs.local_profile?'ocid1.tenancy.fixture':'',OCI_CLI_PROFILE:'DEFAULT',FIXTURE_LOG:path.join(dir,'log'),FIXTURE_CASE:scenario}});
 const calls=fs.existsSync(path.join(dir,'log'))?fs.readFileSync(path.join(dir,'log'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];fs.rmSync(dir,{recursive:true,force:true});return {...run,calls};
}
test('real Bash macro resolves full path and stopped instance exactly once, then runs all steps', {skip:!hasBash},()=>{const run=execute(catalog.macros[0]);assert.equal(run.status,0,run.stderr);assert.equal(run.calls.length,6);assert.equal(run.calls.filter(a=>a.includes('compartment')).length,2);assert.equal(run.calls.filter(a=>a.includes('--display-name')).length,1);assert(run.calls.filter(a=>a.includes('list')||a.includes('list-vnics')).every(a=>a.includes('--all')));assert(run.calls.every(a=>!a.includes('--profile')&&!a.includes('--auth')));});
test('real Bash fails closed for duplicate/missing/denied lookup and never starts commands', {skip:!hasBash},()=>{for(const scenario of ['duplicate-instance','duplicate-compartment','missing','denied']){const run=execute(catalog.macros[0],{},scenario);assert.notEqual(run.status,0,scenario);assert(!run.calls.some(a=>a.includes('get')||a.includes('list-vnics')||a.includes('volume-attachment')),scenario);}});
test('real Bash treats shell metacharacters as data and optional profile is one exact argument', {skip:!hasBash},()=>{const malicious="a'\"; $(printf BAD >&2) `printf BAD >&2`",run=execute(catalog.commands[0],{instance_name:malicious,local_profile:malicious,region:'ap-seoul-1'});assert.equal(run.status,0,run.stderr);assert(!run.stderr.includes('BAD'));const call=run.calls.find(a=>a.includes('--display-name'));assert.equal(call[call.indexOf('--display-name')+1],malicious);assert.equal(call[call.indexOf('--profile')+1],malicious);});
test('real Bash custom macro stops on command failure and accepts multiline input as one value', {skip:!hasBash},()=>{const command=normalizeCommand({id:'custom',name:'test',kind:'custom',resolver:'none',body:'printf \'%s\' "$cli_input_value"\nfalse\nprintf UNREACHABLE',inputs:[{key:'value',label:'value',required:true,default:''}]});const run=execute(command,{value:'line1\nline2'});assert.equal(run.status,1);assert.equal(run.stdout.includes('line1\nline2'),true);assert(!run.stdout.includes('UNREACHABLE'));assert.equal(run.calls.length,0);});
