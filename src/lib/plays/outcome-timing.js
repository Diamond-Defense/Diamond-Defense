import {BASES_NATIVE} from './field.js';
import {runningDestination} from './running.js';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const OUTCOME_MARGIN=125; // Half a second at normal teaching speed.
const baseOrder=['home','first','second','third','home'];
// Arrival is measured along the authored route, never by changing its geometry.
function arrivalProgress(track,base,out){
 let traveled=0,best=null;
 for(let i=0;i<track.path.length-1;i++){
  const a=track.path[i],b=track.path[i+1],length=distance(a,b),square=length*length;
  const t=square?Math.max(0,Math.min(1,((base.x-a.x)*(b.x-a.x)+(base.y-a.y)*(b.y-a.y))/square)):0;
  const d=distance({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},base);
  if(d<=35){const progress=track.geometry.total?(traveled+t*length)/track.geometry.total:0;if(!best||progress<best.progress)best={progress};}
  traveled+=length;
 }
 if(best)return best.progress;
 // An out route may deliberately stop short: keep its visible approach ending after receipt.
 const gap=distance(track.path.at(-1),base);
 if(out&&gap<=350&&track.geometry.total)return 1;
 return null;
}
export function reconcileOutcomeTiming({board,tracks,legs,nodes,resolveAll,positionsAt,beforeContact}){
 const adjustments=[],warnings=[];
 const warn=text=>{if(!warnings.includes(text))warnings.push(text);};
 const seen=new Set();
 function candidates(){
  const checks=[];
  for(const actor of Object.keys(board.runners)){
   const result=runningDestination(board,actor);if(result==='hold'||actor==='batter'&&board.battedBall?.fielding==='caught')continue;
   const route=tracks.filter(t=>t.id===actor&&t.condition.event!=='pre_pitch'&&(!board.battedBall||t.condition.event!=='pitch_started'));if(!route.length)continue;
   let baseName=result;
   if(result==='out'){
    const start=actor==='batter'?0:baseOrder.indexOf(actor),end=route.at(-1).path.at(-1);
    baseName=baseOrder.slice(actor==='batter'?1:start).reduce((best,name)=>!best||distance(end,BASES_NATIVE[name])<distance(end,BASES_NATIVE[best])?name:best,null);
   }
   const base=BASES_NATIVE[baseName];if(!base)continue;
   // Only throws received at this actor's destination count, never a cutoff elsewhere.
   const relevant=legs.filter(l=>!beforeContact(l)).map(l=>({leg:l,receipt:nodes.get(`throw_received:${l.index}`).resolvedEnd})).filter(x=>distance(positionsAt(x.receipt)[x.leg.to],base)<=200).sort((a,b)=>a.receipt-b.receipt);
   if(!relevant.length)continue;
   let chosen;
   for(const track of route){const progress=arrivalProgress(track,base,result==='out');if(progress!==null){chosen={track,progress};break;}}
   if(!chosen){warn(`${actor}: the custom route does not reach ${baseName}. Adjust its endpoint to demonstrate the selected outcome.`);continue;}
   checks.push({actor,result,baseName,...chosen,...relevant[0]});
  }
  return checks;
 }
 // Uncontested advances should finish close to the last main throw, rather than
 // leave the defense waiting. Relevant-base races still use the outcome solver.
 if(board.battedBall){
  const main=legs.filter(l=>!beforeContact(l)&&l.stage===0);
  if(main.length){
   const finish=Math.max(...main.map(l=>nodes.get(`throw_received:${l.index}`).resolvedEnd))+250;
   for(const actor of Object.keys(board.runners)){
    const result=runningDestination(board,actor),base=BASES_NATIVE[result];
    if(!base||result==='hold'||result==='out')continue;
    if(main.some(l=>distance(positionsAt(nodes.get(`throw_received:${l.index}`).resolvedEnd)[l.to],base)<=200))continue;
    const route=tracks.filter(t=>t.id===actor&&!['pre_pitch','pitch_started'].includes(t.condition.event));
    // Throw-triggered later actions retain their explicit sequencing.
    if(!route.length||route.some(t=>['throw_started','throw_received'].includes(t.condition.event)))continue;
    const last=route.at(-1);if(arrivalProgress(last,base,false)===null)continue;
    const total=route.reduce((sum,t)=>sum+t.duration,0),available=finish-route[0].start;
    if(available<=0||last.start+last.duration<=finish)continue;
    const ratio=Math.min(1,available/total);
    for(const track of route){const minimum=Math.max(250,Math.min(30000,track.geometry.total*.75));nodes.get(track.key).duration=Math.min(track.duration,Math.max(minimum,track.duration*ratio));}
    seen.add(`${actor} uncontested advance pace`);
   }
   resolveAll();
  }
 }
 for(let pass=0;pass<16;pass++){
  const checks=candidates();let changed=false;
  for(const check of checks){
   const {track,progress,result,receipt,leg,actor}=check;
   const arrival=track.start+track.duration*progress;
   const satisfied=result==='out'?arrival>=receipt+OUTCOME_MARGIN:arrival<=receipt-OUTCOME_MARGIN;
   if(satisfied)continue;
   const wanted=(receipt+(result==='out'?OUTCOME_MARGIN:-OUTCOME_MARGIN)-track.start)/(progress||1);
   const minimum=Math.max(250,Math.min(30000,track.geometry.total*.75));
   const duration=Math.max(minimum,Math.min(30000,wanted));
   const node=nodes.get(track.key);
   if(Math.abs(duration-track.duration)>0.5){node.duration=duration;changed=true;seen.add(`${actor} movement speed`);}
   else if(result!=='out'){
    const flight=nodes.get(`throw_received:${leg.index}`),current=flight.resolvedEnd-flight.resolvedStart;
    const wantedFlight=Math.min(5000,current+arrival+OUTCOME_MARGIN-receipt);
    if(wantedFlight>current+0.5){flight.duration=wantedFlight;changed=true;seen.add(`throw ${leg.index} flight`);}
    else{
     const release=nodes.get(`throw_started:${leg.index}`),transfer=release.resolvedEnd-release.resolvedStart;
     const wantedTransfer=Math.min(2000,transfer+arrival+OUTCOME_MARGIN-receipt);
     if(wantedTransfer>transfer+0.5){release.duration=wantedTransfer;changed=true;seen.add(`throw ${leg.index} gather`);}
    }
   }else{
    const flight=nodes.get(`throw_received:${leg.index}`),current=flight.resolvedEnd-flight.resolvedStart;
    const wantedFlight=Math.max(50,current-(receipt+OUTCOME_MARGIN-arrival));
    if(wantedFlight<current-0.5){flight.duration=wantedFlight;changed=true;seen.add(`throw ${leg.index} flight`);}
   }
  }
  if(!changed)break;
  resolveAll();
 }
 // A safe/out correction can accelerate one automatic runner while peers keep
 // a visibly slower default. Match pace for simultaneous automatic advances of
 // the same base count; only accelerate, never delay an actor or alter cues.
 const groups=new Map();
 for(const track of tracks.filter(t=>t.automatic&&t.geometry.total>0)){
  const result=runningDestination(board,track.id),from=track.id==='batter'?0:baseOrder.indexOf(track.id),to=result==='home'?4:baseOrder.indexOf(result);
  if(to<=from||result==='out'||result==='hold')continue;
  const key=`${track.condition.event}:${track.start}:${to-from}`,group=groups.get(key)||[];group.push(track);groups.set(key,group);
 }
 let paced=false;
 for(const group of groups.values()){
  if(group.length<2)continue;
  const pace=Math.min(...group.map(t=>t.duration/t.geometry.total));
  for(const track of group){
   const minimum=Math.max(250,Math.min(30000,track.geometry.total*.75)),duration=Math.min(track.duration,Math.max(minimum,track.geometry.total*pace));
   if(track.duration-duration>.5){nodes.get(track.key).duration=duration;paced=true;seen.add(`${track.id} automatic running pace`);}
  }
 }
 if(paced)resolveAll();
 warnings.length=0;
 for(const c of candidates()){
  const arrival=c.track.start+c.track.duration*c.progress;
  const valid=c.result==='out'?arrival>=c.receipt+OUTCOME_MARGIN-1:arrival<=c.receipt-OUTCOME_MARGIN+1;
  if(!valid)warn(`${c.actor}: movement cues conflict with the selected ${c.result==='out'?'out':'safe'} result at ${c.baseName}. Review its start cue or the throw sequence.`);
 }
 for(const item of seen)adjustments.push(`Automatically adjusted ${item} to demonstrate the selected outcome.`);
 return {adjustments,warnings};
}
