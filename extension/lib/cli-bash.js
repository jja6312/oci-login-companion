import {resolveCommands,commandInputs} from './cli-model.js';
import {CLI_RUNTIME} from './cli-runtime.js';
export function bashQuote(value){if(typeof value!=='string'||value.includes('\0')||value.length>2000)throw new Error('Bash 입력값을 확인해 주세요.');return "'"+value.replaceAll("'","'\"'\"'")+"'";}
export function generateBash(catalog,item,values){
 const commands=resolveCommands(catalog,item),{resolver,inputs}=commandInputs(commands);
 const lines=[];
 for(const input of inputs){const value=values[input.key]??input.default??'';if(input.required&&!value.trim())throw new Error(input.label+' 값을 입력해 주세요.');lines.push('cli_input_'+input.key+'='+bashQuote(value));}
 const region=values.region||'',profile=values.local_profile||'';
 lines.push('cli_local_profile='+bashQuote(profile));
 if(profile)lines.push('cli_opts+=(--profile '+bashQuote(profile)+')');
 if(region)lines.push('cli_opts+=(--region '+bashQuote(region)+')');
 if(resolver!=='none'){const path=values.compartment_path||'';if(path!=='/'&&(path.startsWith('/')||path.endsWith('/')||path.includes('//')||path.includes('\n')||path.split('/').some(p=>!p||p==='.'||p==='..')))throw new Error('컴파트먼트 경로는 운영/서비스 형식으로 입력하세요. 최상위는 / 입니다.');}
 const steps=[];
 if(resolver!=='none')steps.push('compartment_id=$(cli_resolve_compartment) || cli_fail "Compartment lookup failed."');
 if(resolver==='instance')steps.push('instance_id=$(cli_resolve_instance) || cli_fail "Instance lookup failed."');
 for(const [index,c] of commands.entries()){
  steps.push('printf \'\\n%s\\n\' '+bashQuote(`${index+1}. ${c.name}`));
  if(c.kind==='custom')steps.push('# Custom Bash: review this command before executing.\n'+c.body);
  else switch(c.operation){
   case 'instance-state':steps.push('oci_run compute instance get --instance-id "$instance_id"');break;
   case 'instance-vnics':steps.push('oci_run compute instance list-vnics --instance-id "$instance_id" --all');break;
   case 'instance-volumes':steps.push('oci_run compute volume-attachment list --instance-id "$instance_id" --all');break;
   case 'instance-list':steps.push('oci_run compute instance list --compartment-id "$compartment_id" --all');break;
  }
 }
 return CLI_RUNTIME.replace('# INPUTS',()=>lines.join('\n')).replace('# STEPS',()=>steps.join('\n'));
}
