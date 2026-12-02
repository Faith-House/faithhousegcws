import { fileURLToPath } from 'node:url';
import { runProcess } from '../workbench-files.mjs';
import { fail } from './store.mjs';
const script=fileURLToPath(new URL('./finance.py',import.meta.url));
export async function calculateDeal(input,{signal,python=process.env.JARVIS_PYTHON||'python'}={}) {
  const result=await runProcess(python,[script],{input:JSON.stringify(input),signal,timeoutMs:12000,maxOutput:350000});
  let parsed;try{parsed=JSON.parse(result.stdout);}catch{throw fail('The local Python calculator could not run. Check that Python 3 is installed.',503);}
  if(!parsed.ok)throw fail(parsed.error||'Deal inputs could not be calculated.');
  return parsed.result;
}
