import {BASES_NATIVE} from './field.js';
import {runningDestination} from './running.js';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// Reveal authored outcomes at their demonstrated cue; never adjudicate a race or tag.
export function runnerOutcomeCues(play){
 if(play.timingWarnings?.length)return {};
 const results={};
 for(const id of Object.keys(play.board.runners)){
  const result=runningDestination(play.board,id);if(result==='hold')continue;
  if(id==='batter'&&result==='out'&&play.caught){results[id]={result:'out',time:play.fieldingTime};continue;}
  const tracks=play.tracks.filter(t=>t.id===id);if(!tracks.length)continue;
  const last=tracks.at(-1),end=last.path.at(-1);let cue=last.start+last.duration;
  if(result==='out'){
   const base=Object.values(BASES_NATIVE).filter(b=>distance(b,end)<=350).sort((a,b)=>distance(a,end)-distance(b,end))[0];
   if(base){const receipt=play.throws.find(t=>!t.beforeContact&&distance(t.to,base)<=200);if(receipt)cue=receipt.start+receipt.duration;}
  }else{const base=BASES_NATIVE[result];if(!base||distance(end,base)>100)continue;}
  results[id]={result:result==='out'?'out':'safe',time:cue};
 }
 return results;
}
export function runnerOutcomesAt(play,time){
 if(time<=0)return {};
 return Object.fromEntries(Object.entries(play.runnerOutcomeCues||runnerOutcomeCues(play)).filter(([,cue])=>time>=cue.time).map(([id,cue])=>[id,cue.result]));
}
export const runnerOutcomeLabel=result=>result==='safe'?'Safe':result==='out'?'Out':'';
// Canonical Lucide Check and X paths, shared by Svelte and the player DOM renderer.
export function runnerOutcomeSvg(result){
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-${result==='safe'?'check':'x'}" aria-hidden="true">${result==='safe'?'<path d="m20 6-11 11-5-5"/>':'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'}</svg>`;
}
export function renderRunnerOutcome(element,result){
 if(!element)return;
 let badge=element.querySelector('.runner-outcome-badge');const label=runnerOutcomeLabel(result);
 if(!label){badge?.remove();return;}
 if(badge?.dataset.result===result)return;
 badge?.remove();badge=document.createElement('span');badge.className='runner-outcome-badge';badge.dataset.result=result;badge.setAttribute('role','img');badge.setAttribute('aria-label',label);badge.title=label;badge.innerHTML=runnerOutcomeSvg(result);element.appendChild(badge);
}
