// Preview edits on a clone. Applying the returned plan is the caller's single undoable transaction.
import {clone,validateBoard} from './board.js';
import {compilePlay} from './animation.js';
import {playSteps,movementStep,throwStep,hitStep} from './steps.js';
import {reconcileSegments,throwLegs} from './segments.js';
import {useAutomaticRunning} from './running.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const actorName=id=>({batter:'Batter',first:'Runner from first',second:'Runner from second',third:'Runner from third'}[id]||id);
function targetPoint(board,id,target){
 const route=board.movements[id]||[];
 const index=target.follow==='final'?route.length-1:target.follow==='step'?route.findIndex((s,i)=>movementStep(s,i,playSteps(board))===target.followStep):-1;
 return {index,point:index>=0?route[index].path.at(-1):{x:target.x,y:target.y}};
}
export function planBoardEdit(source,operation,targets={}){
 const board=clone(source),nextTargets=clone(targets),effects=[];
 const steps=playSteps(source),legs=throwLegs(source);
 const add=text=>{if(!effects.includes(text))effects.push(text);};
 function freezeSteps(){
  board.steps=clone(steps);
  for(const [id,segments] of Object.entries(board.movements))segments.forEach((s,i)=>{
   const step=movementStep(source.movements[id][i],i,steps);if(step)s.stepId=step;
  });
  if(board.battedBall)board.battedBall.stepId=hitStep(source,steps);
  board.throwSteps=legs.map(leg=>throwStep(source,leg.index,steps));
 }
 function removeThrows(indices){
  const removed=new Set(indices);
  if(!removed.size)return;
  const oldLinks=[...board.throwSteps];
  for(const leg of [...legs].reverse().filter(leg=>removed.has(leg.index))){
   const key=leg.stage?'playSeq2':'playSeq';
   const offset=leg.stage?Math.max(0,source.playSeq.length-1):0;
   board[key].splice(leg.index-offset,1);
   if(board[key].length===1)board[key]=[];
  }
  for(const key of ['playSeq','playSeq2'])if(board[key].some((id,i)=>i&&id===board[key][i-1]))throw new Error('This deletion would create a throw back to the same defender. Delete the following return throw first, or move the step’s actions instead.');
  const retained=legs.filter(leg=>!removed.has(leg.index));
  board.throwSteps=retained.map(leg=>oldLinks[leg.index-1]);
  const mapping=new Map(retained.map((leg,i)=>[leg.index,i+1]));
  const newLegs=throwLegs(board);
  retained.forEach((leg,i)=>{if(leg.from!==newLegs[i].from)add(`Reconnect ${leg.from} → ${leg.to} as ${newLegs[i].from} → ${newLegs[i].to}.`);});
  for(const [actor,segments] of Object.entries(board.movements))for(const [i,segment] of segments.entries()){
   const old=segment.start?.throwIndex;
   if(!old)continue;
   if(removed.has(old)){
    const cue=operation.repairCue||'step';
    if(!['step','contact','ball_fielded'].includes(cue))throw new Error('Choose a supported replacement movement cue.');
    segment.start={event:cue==='step'&&!segment.stepId?'contact':cue};
    add(`${actorName(actor)} movement ${i+1}: replace deleted throw ${old} cue with ${segment.start.event.replaceAll('_',' ')}.`);
   }else segment.start={...segment.start,throwIndex:mapping.get(old)};
  }
 }
 function reconnect(id){
  const segments=board.movements[id];if(!segments?.length){delete board.movements[id];return;}
  if(segments[0].start?.event==='previous_movement'){
   segments[0].start={event:segments[0].stepId?'step':'contact'};
   add(`${actorName(id)} first remaining movement starts at ${segments[0].stepId?'its step':'contact'} instead of the deleted previous movement.`);
  }
  const before=clone(segments);reconcileSegments(board,id);
  if(!same(before,segments))add(`Reconnect ${actorName(id)} remaining route starts; keep the rest of each drawn path.`);
 }
 switch(operation.kind){
  case 'deleteMovement':{
   const route=board.movements[operation.actor];if(!route?.[operation.index])throw new Error('Movement no longer exists.');
   route.splice(operation.index,1);reconnect(operation.actor);
   add(`Delete ${actorName(operation.actor)} movement ${operation.index+1}.`);break;
  }
  case 'editThrow':{
   const leg=legs.find(l=>l.index===operation.index);if(!leg)throw new Error('Throw no longer exists.');
   const key=leg.stage?'playSeq2':'playSeq',offset=leg.stage?Math.max(0,source.playSeq.length-1):0;
   board[key][leg.index-offset-(operation.endpoint==='from'?1:0)]=operation.value;
   if(board[key].some((id,i)=>i&&id===board[key][i-1]))throw new Error('A throw must go to a different defender.');
   const next=throwLegs(board);legs.forEach((old,i)=>{if(old.from!==next[i].from||old.to!==next[i].to)add(`Change throw ${old.index}: ${old.from} → ${old.to} becomes ${next[i].from} → ${next[i].to}. Movements tied to this throw keep their cue.`);});
   break;
  }
  case 'replaceThrows':{
   if(Object.values(board.movements).flat().some(s=>s.start?.throwIndex))throw new Error('Change movement cues tied to throws before replacing the sequences.');
   freezeSteps();board.playSeq=clone(operation.sequence);board.playSeq2=[];
   board.throwSteps=board.playSeq.slice(1).map(()=>operation.stepId);
   add('Replace the primary throws and clear the secondary sequence. Existing movement paths remain unchanged.');break;
  }
  case 'deleteThrow':
   if(!legs.some(l=>l.index===operation.index))throw new Error('Throw no longer exists.');
   freezeSteps();removeThrows([operation.index]);add(`Delete throw ${operation.index}.`);break;
  case 'deleteStep':{
   if(!steps.some(s=>s.id===operation.id))throw new Error('Step no longer exists.');
   const moving=operation.mode==='move';
   if(moving&&(!operation.targetId||operation.targetId===operation.id||!steps.some(s=>s.id===operation.targetId)))throw new Error('Choose another step to receive these actions.');
   freezeSteps();
   if(moving){
    for(const segments of Object.values(board.movements))for(const s of segments)if(s.stepId===operation.id)s.stepId=operation.targetId;
    if(board.battedBall?.stepId===operation.id)board.battedBall.stepId=operation.targetId;
    if(board.delivery?.stepId===operation.id)board.delivery.stepId=operation.targetId;
    board.throwSteps=board.throwSteps.map(id=>id===operation.id?operation.targetId:id);
    for(const target of Object.values(nextTargets))if(target.follow==='step'&&target.followStep===operation.id)target.followStep=operation.targetId;
    add(`Move all actions to “${steps.find(s=>s.id===operation.targetId).name}”; review their timing in that step.`);
   }else{
    for(const [id,segments] of Object.entries(board.movements)){
     board.movements[id]=segments.filter(s=>s.stepId!==operation.id);reconnect(id);
    }
    const removingHit=board.battedBall?.stepId===operation.id;
    const removingPitch=board.delivery?.stepId===operation.id;
    // Use original references before changing step membership.
    const removed=legs.filter(l=>throwStep(source,l.index,steps)===operation.id).map(l=>l.index);
    removeThrows(removed);
    if(removingPitch){
     if(throwLegs(board).length||Object.values(board.movements).flat().some(s=>['pitch_started','pitch_received'].includes(s.start?.event)))throw new Error('Other actions still need this pitch. Move the actions to another step, or remove dependent throws and pitch cues first.');
     delete board.delivery;delete board.running?.destinations?.batter;
    }
    if(removingHit){
     board.battedBall=null;
     if(throwLegs(board).length||Object.values(board.movements).flat().some(s=>s.start?.event==='ball_fielded'))throw new Error('Other actions still need this batted ball. Move the actions to another step, or remove dependent throws and fielding cues first.');
    }
    add('Delete this step and its recorded actions; do not move its hit or throws elsewhere.');
   }
   board.steps=board.steps.filter(s=>s.id!==operation.id);
   if(!board.steps.length){delete board.delivery;board.movements={};board.battedBall=null;board.playSeq=[];board.playSeq2=[];delete board.throwSteps;board.running={result:'single',destinations:{}};}
   break;
  }
  case 'automaticRunning':{
   if(!board.runners[operation.actor])throw new Error('Runner no longer exists.');
   useAutomaticRunning(board,operation.actor);
   add(`Replace ${actorName(operation.actor)} custom running after the pitch with automatic running. Keep pre-pitch/during-pitch routes and the selected destination.`);break;
  }
  case 'removeRunner':{
   delete board.runners[operation.actor];delete board.movements[operation.actor];
   if(board.running?.destinations)delete board.running.destinations[operation.actor];
   if(board.running?.taggedUp)delete board.running.taggedUp[operation.actor];
   add(`Remove ${actorName(operation.actor)}, its routes and running settings.`);break;
  }
  case 'replaceMovement':{
   freezeSteps();
   const {actor,index,segment}=operation;
   const route=board.movements[actor]||[];
   route.splice(index,operation.replaces?1:0,clone(segment));board.movements[actor]=route;reconnect(actor);
   if(index<route.length-1)add(`Later ${actorName(actor)} routes reconnect to this endpoint. Their remaining curves are preserved.`);
   if(nextTargets[actor]?.enabled!==false&&nextTargets[actor]&&!nextTargets[actor].follow)nextTargets[actor].follow='final';
   break;
  }
  case 'alignment':{
   const point=board.defenders[operation.actor]||board.runners[operation.actor];if(!point)throw new Error('Player no longer exists.');
   Object.assign(point,operation.point);reconnect(operation.actor);break;
  }
  default:throw new Error('Unsupported edit.');
 }
 for(const [id,target] of Object.entries(nextTargets)){
  if(target.enabled===false){
   if(target.follow&&targetPoint(board,id,target).index<0){delete target.follow;delete target.followStep;add(`${id} disabled scoring target keeps its saved coordinates and drops the removed movement link.`);}
   continue;
  }
  const before=targetPoint(source,id,targets[id]),after=targetPoint(board,id,target);
  if(target.follow&&after.index<0){Object.assign(target,before.point);delete target.follow;delete target.followStep;add(`${id} scoring target keeps its saved coordinates because its linked movement was removed.`);}
  else if(target.follow){Object.assign(target,after.point);if(!same(before.point,after.point))add(`${id} scoring target follows the remaining linked route endpoint. Tolerance and notes stay unchanged.`);}
 }
 const issues=validateBoard(board);if(issues.length)throw new Error(issues.join(' '));
 try{compilePlay(board,{coachBoard:true});}catch(error){throw new Error(`This edit cannot be played safely: ${error.message} Choose a different destination step or movement cue.`);}
 return {board,targets:nextTargets,effects,operation:clone(operation),needsReview:effects.length>0};
}
