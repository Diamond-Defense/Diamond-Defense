import {runnerOutcomesAt,runnerOutcomeCues} from './runner-outcomes.js';
import {reconcileOutcomeTiming} from './outcome-timing.js';
export {solutionTeachingEnd} from './readiness.js';
import {TEACHING_PLAYBACK_RATE,TIMING_PROFILE,suggestedThrowDuration,suggestedTransferDuration} from './timing.js';
export {TEACHING_PLAYBACK_RATE} from './timing.js';
import {BASES_NATIVE} from './field.js';
import {RUNNERS,hasCustomRunning,runningDestination,automaticRoute,movementPhase} from './running.js';
import { clone, upgradeBoard, validateBoard, POSITIONS, hitFielding } from './board.js';
import { hitStep, isAuthoredStep, movementStep, playSteps, throwStep } from './steps.js';
import { startCondition, throwLegs } from './segments.js';

export function measurePath(path) {
  const lengths=path.slice(1).map((p,i)=>Math.hypot(p.x-path[i].x,p.y-path[i].y));
  return {path,lengths,total:lengths.reduce((a,b)=>a+b,0)};
}
export function pointOnPath(path,progress,geometry=measurePath(path)) {
  if(progress>=1)return {...path.at(-1)};
  if(progress<=0)return {...path[0]};
  let remaining=Math.max(0,Math.min(1,progress))*geometry.total;
  if(!geometry.total)return {...path.at(-1)};
  for(let i=0;i<geometry.lengths.length;i++) {
    const length=geometry.lengths[i];
    if(remaining<=length){const t=length?remaining/length:0;return {x:path[i].x+(path[i+1].x-path[i].x)*t,y:path[i].y+(path[i+1].y-path[i].y)*t};}
    remaining-=length;
  }
  return {...path.at(-1)};
}
// Clip a route at the same distance-based progress used for its player token.
export function traveledPath(track,time){
  if(time<=track.start||!track.geometry.total)return [];
  const progress=track.duration?Math.min(1,(time-track.start)/track.duration):1;
  if(progress>=1)return track.path;
  let remaining=progress*track.geometry.total;const path=[track.path[0]];
  for(let i=0;i<track.geometry.lengths.length;i++){
    const length=track.geometry.lengths[i];
    if(remaining<=length){path.push(pointOnPath(track.path,progress,track.geometry));break;}
    path.push(track.path[i+1]);remaining-=length;
  }
  return path;
}
export function movementDuration(segment,coachBoard=true){
 if(coachBoard&&segment.durationMs!==undefined)return segment.durationMs;
 const geometry=measurePath(segment.path);
 return geometry.total?Math.max(500,Math.min(2400,geometry.total*1.5)):0;
}
const eventKey=start=>start.throwIndex?`${start.event}:${start.throwIndex}`:start.event;
export function hitFlightDuration(type, coachBoard = false) {
  const durations = coachBoard
    ? {ground_ball:650,line_drive:450,fly_ball:1000,pop_fly:1400}
    : {ground_ball:1400,line_drive:900,fly_ball:2300,pop_fly:3000};
  return durations[type] || 0;
}

export function compilePlay(input, options={}) {
  const board=upgradeBoard(input),issues=validateBoard(board);
  if(issues.length)throw new Error(issues.join('\n'));
  const modern=board.playbackPolicy==='events-v1';
  if(options.coachBoard||modern)board.runners.batter ||= clone(BASES_NATIVE.home);
  const ballDuration=hitFlightDuration(board.battedBall?.type,options.coachBoard||modern||board.timingProfile===TIMING_PROFILE);
  const nodes=new Map(),tracks=[],legs=throwLegs(board);
  const coachBoard=!!options.coachBoard||modern;
  const hit=board.battedBall;
  const fielding=hit&&(coachBoard||options.showHitFlight&&hit.fielding==='ground')?hitFielding(hit):null;
  const groundPickupDelay=fielding==='ground'?(hit?.bounce?Math.max(150,hitBounceDuration(hit)+50):150):0;
  const authoredSteps=board.steps ? playSteps(board) : undefined;
  const order=new Map((authoredSteps || []).map((step,index)=>[step.id,index]));
  const hitOrder=order.get(hitStep(board));
  const movementOrder=(segment,index)=>order.get(movementStep(segment,index,authoredSteps || []));
  const legOrder=index=>order.get(throwStep(board,index,authoredSteps || []));
  const pitchOrder=order.get(board.delivery?.stepId);
  const hasDelivery=!!hit||modern&&!!board.delivery;
  const beforeContact=leg=>coachBoard&&legOrder(leg.index)!==undefined&&
    (hitOrder===undefined?(modern&&board.delivery?legOrder(leg.index)<(pitchOrder??0):!board.battedBall):legOrder(leg.index)<hitOrder);
  if(modern&&hasDelivery){const earlyThrows=legs.filter(beforeContact);if(earlyThrows.length&&earlyThrows.at(-1).to!=='P')throw new Error('Return the ball to P before starting the delivery.');}
  if(modern&&!hit&&board.delivery&&legs.find(leg=>!beforeContact(leg))?.from!=='C'&&legs.some(leg=>!beforeContact(leg)))throw new Error('The catcher receives the pitch; the next throw must start with C.');
  const firstHitThrow=legs.find(leg=>!beforeContact(leg));
  const startKey=id=>`step_start:${id}`;
  const endKey=id=>`step_end:${id}`;
  const early=coachBoard?Object.entries(board.movements).flatMap(([id,segments])=>segments.flatMap((segment,i)=>movementPhase(segments,i)==='pre_pitch'?[`movement:${id}:${i}`]:[])):[];
  for(const [index,step] of (authoredSteps || []).entries()){
    const anchor=step.timing==='pre_pitch'||step.id==='pre_pitch'||(hitOrder!==undefined?index<hitOrder:pitchOrder!==undefined&&index<pitchOrder)?'pre_pitch':!hit&&board.delivery?(index===pitchOrder?'pitch_started':'pitch_received'):'contact';
    nodes.set(startKey(step.id),{duration:0,deps:modern?[anchor]:isAuthoredStep(step.id)&&index?authoredSteps.slice(0,index).map(previous=>endKey(previous.id)):[]});
    nodes.set(endKey(step.id),{duration:0,deps:[startKey(step.id)]});
  }
  if(coachBoard){nodes.set('pre_pitch',{duration:0,deps:[]});nodes.set('pitch_started',{duration:0,deps:[...early,...(hasDelivery?legs.filter(beforeContact).map(leg=>`throw_received:${leg.index}`):[])]});}
  if(modern)nodes.set('pitch_received',{duration:hasDelivery?(board.delivery?.durationMs??500):0,deps:['pitch_started']});
  nodes.set('contact',{duration:modern?0:coachBoard&&board.battedBall?500:0,deps:modern?['pitch_received']:coachBoard?['pitch_started',...(hitOrder>0&&isAuthoredStep(authoredSteps[hitOrder].id)?[startKey(authoredSteps[hitOrder].id)]:[])]:[]});
  if(fielding){
    nodes.set('ball_flight',{duration:ballDuration,deps:['contact']});
    nodes.set('pickup_ready',{duration:groundPickupDelay,deps:['ball_flight']});
    nodes.set('ball_fielded',{duration:0,deps:['pickup_ready']});
  }
  else nodes.set('ball_fielded',{duration:ballDuration,deps:['contact']});
  if(hitOrder!==undefined)nodes.get(endKey(authoredSteps[hitOrder].id)).deps.push('ball_fielded');
  // The selected baseball event can delay an action within its authored step.
  // Legacy rows keep their original timing when they are shown beside new steps.
  for(const [id,segments] of Object.entries(board.movements)) for(let i=0;i<segments.length;i++) {
    const segment=segments[i],start=startCondition(segment,i),key=`movement:${id}:${i}`;
    const previous=i?`movement:${id}:${i-1}`:null;
    const stepIndex=movementOrder(segment,i),step=authoredSteps?.[stepIndex];
    const trigger=start.event==='step'
      ? (modern&&step?null:coachBoard&&hitOrder!==undefined&&stepIndex<hitOrder?'pre_pitch':'contact')
      : (!coachBoard&&['pre_pitch','pitch_started'].includes(start.event)?'contact':eventKey(start));
    const deps=[...(previous?[previous]:[]),...(start.event==='previous_movement'||!trigger?[]:[trigger]),...(step&&(modern||isAuthoredStep(step.id))&&!['pre_pitch','pitch_started'].includes(start.event)?[startKey(step.id)]:[])];
    const geometry=measurePath(segment.path);
    const duration=movementDuration(segment,coachBoard||board.timingProfile===TIMING_PROFILE);
    if(step)nodes.get(endKey(step.id)).deps.push(key);
    nodes.set(key,{duration,deps});tracks.push({key,id,index:i,path:segment.path,geometry,duration,condition:start});
  }
  let fielder=null,fieldingWarning='';
  if(fielding){
    const hit=board.battedBall.destination;
    const eligible=tracks.filter(track=>POSITIONS.includes(track.id)&&(['pre_pitch','pitch_started','contact'].includes(movementPhase(board.movements[track.id],track.index)) ||
      track.condition.event==='step' && (modern || hitOrder===undefined || movementOrder(board.movements[track.id][track.index],track.index)<=hitOrder)));
    const distance=position=>Math.hypot(position.x-hit.x,position.y-hit.y);
    const nearby=track=>distance(track.path.at(-1))<=100;
    const assigned=board.battedBall.fielder;
    let arrival;
    if(assigned){
      fielder=assigned;
      const candidates=eligible.filter(track=>track.id===fielder);
      arrival=candidates.find(nearby)||candidates.at(-1);
    }else{
      let closestDistance=Infinity;
      for(const id of POSITIONS){
        const routes=eligible.filter(track=>track.id===id);
        const candidates=routes.length?routes:[null];
        for(const track of candidates){
          const candidateDistance=distance(track?.path.at(-1)||board.defenders[id]);
          if(candidateDistance>=closestDistance)continue;
          closestDistance=candidateDistance;
          fielder=id;
          arrival=track;
        }
      }
    }
    if(arrival){
      nodes.get('ball_fielded').deps.push(arrival.key);
      const segments=board.movements[fielder];
      const order=movementOrder(segments[arrival.index],arrival.index);
      const atContact=movementPhase(segments,arrival.index)==='contact'||
        arrival.condition.event==='step'&&(hitOrder===undefined||order===hitOrder);
      if(groundPickupDelay&&atContact&&nearby(arrival)){
        nodes.get(arrival.key).finishAfter='pickup_ready';
      }
    }
    const position=arrival?.path.at(-1)||board.defenders[fielder];
    const warnings=[];
    if(!arrival&&(board.movements[fielder]||[]).length){
      warnings.push(`${fielder} needs a movement to the ball before it is fielded.`);
    }else if(distance(position)>100){
      warnings.push(arrival
        ? `${fielder}'s route ends away from the ball. Move its endpoint or the ball destination to match.`
        : `${fielder} starts away from the ball. Add a movement to its landing spot.`);
    }
    if(firstHitThrow&&firstHitThrow.from!==fielder){
      warnings.push(`The first throw starts with ${firstHitThrow.from}. Edit the throw or choose a different ball fielder.`);
    }
    fieldingWarning=warnings.join(' ');
  }
  // A throw waits for its participants' movements triggered by earlier events,
  // while movements triggered by that throw can run concurrently with its flight.
  function readyBefore(id,i,throwIndex) {
    const start=startCondition(board.movements[id][i],i);
    if(start.event==='previous_movement')return i>0&&readyBefore(id,i-1,throwIndex);
    return !start.throwIndex || start.throwIndex<throwIndex;
  }
  for(const leg of legs) {
    const stepIndex=legOrder(leg.index),step=authoredSteps?.[stepIndex];
    const deps=leg.index>1?[`throw_received:${leg.index-1}`]:[];
    if(!beforeContact(leg)&&(!coachBoard||leg.index===firstHitThrow?.index))deps.push('ball_fielded');
    if(step&&(modern||isAuthoredStep(step.id)))deps.push(startKey(step.id));
    for(const id of new Set([leg.from,leg.to])) (board.movements[id]||[]).forEach((segment,i)=>{
      const actionOrder=movementOrder(segment,i);
      const later=actionOrder!==undefined && stepIndex!==undefined && actionOrder>stepIndex;
      if(!later && readyBefore(id,i,leg.index))deps.push(`movement:${id}:${i}`);
    });
    // Pair-specific timings survive sequence edits without applying to a different throw.
    const timing=board.throwTimings?.find(timing=>timing.from===leg.from&&timing.to===leg.to);
    const automatic=modern||board.timingProfile===TIMING_PROFILE;
    const boundary=modern&&leg.stage&&legs[leg.index-2]?.stage!==leg.stage&&legs[leg.index-2]?.to!==leg.from;
    nodes.set(`throw_started:${leg.index}`,{duration:(timing?.transferMs??(automatic?suggestedTransferDuration(leg===firstHitThrow&&fielding==='ground'):0))+(boundary?400:0),deps});
    nodes.set(`throw_received:${leg.index}`,{duration:timing?.durationMs??(automatic?release=>distanceFlight(leg,release):(coachBoard?350:700)),deps:[`throw_started:${leg.index}`]});
    if(step)nodes.get(endKey(step.id)).deps.push(`throw_received:${leg.index}`);
  }
  const resolving=new Set(),ends=new Map(),begins=new Map();
  // Evaluate distance after prerequisite movements resolve. For a receiver moving
  // on this throw's release, solve flight time against their predicted arrival position.
  function releasePosition(id,time,leg,release){
    let position=board.defenders[id];
    const actorTracks=tracks.filter(track=>track.id===id);
    function predictedStart(track){
      if(begins.has(track.key))return begins.get(track.key);
      if(track.condition.event==='throw_started'&&track.condition.throwIndex===leg.index)return release;
      if(track.condition.event==='previous_movement'){
        const previous=actorTracks.find(candidate=>candidate.index===track.index-1);
        if(previous){const start=predictedStart(previous);if(start!==undefined)return start+previous.duration;}
      }
    }
    for(const track of actorTracks){
      const start=predictedStart(track),duration=ends.has(track.key)?ends.get(track.key)-start:track.duration;
      if(start!==undefined&&time>=start)position=pointOnPath(track.path,duration?(time-start)/duration:1,track.geometry);
    }
    return position;
  }
  function distanceFlight(leg,release){
    const from=releasePosition(leg.from,release,leg,release);
    let duration=suggestedThrowDuration(Math.hypot(from.x-board.defenders[leg.to].x,from.y-board.defenders[leg.to].y));
    for(let i=0;i<12;i++){
      const to=releasePosition(leg.to,release+duration,leg,release);
      const next=suggestedThrowDuration(Math.hypot(from.x-to.x,from.y-to.y));
      if(Math.abs(next-duration)<=1)return next;
      duration=(duration+next)/2;
    }
    return Math.round(duration);
  }
  function resolve(key) {
    if(ends.has(key))return ends.get(key);
    if(resolving.has(key))throw new Error('Movement start events create a circular dependency. Choose an earlier baseball event.');
    const node=nodes.get(key);if(!node)throw new Error(`Unavailable animation event: ${key}.`);
    resolving.add(key);const start=Math.max(0,...node.deps.map(resolve));
    const end=Math.max(start+(typeof node.duration==='function'?node.duration(start):node.duration),node.finishAfter?resolve(node.finishAfter):0);
    node.resolvedStart=start;node.resolvedEnd=end;
    begins.set(key,start);ends.set(key,end);resolving.delete(key);return end;
  }
  for(const key of nodes.keys())resolve(key);
  for(const track of tracks){
    track.start=begins.get(track.key);
    track.duration=ends.get(track.key)-track.start;
  }
  let fieldingTime=ends.get('ball_fielded');
  const catchTime=ends.get('contact')+ballDuration;
  const lateCatch=fielding==='caught'&&fieldingTime>catchTime;
  if(lateCatch)fieldingWarning=[fieldingWarning,`${fielder} reaches the spot after the ball lands. Start the route earlier or shorten its duration for a catch.`].filter(Boolean).join(' ');
  const positionsAt=time=>{
    const positions={...clone(board.defenders),...clone(board.runners)};
    for(const track of tracks)if(time>=track.start)positions[track.id]=pointOnPath(track.path,track.duration?(time-track.start)/track.duration:1,track.geometry);
    return positions;
  };
  const caught=fielding==='caught'&&!lateCatch&&!!fielder&&
    Math.hypot(positionsAt(catchTime)[fielder].x-board.battedBall.destination.x,
      positionsAt(catchTime)[fielder].y-board.battedBall.destination.y)<=100;
  // Resolve early movement first, then transition automatic runners at contact.
  // Generated routes are playback-only; never overwrite the coach's authored data.
  if(coachBoard&&(board.battedBall||modern&&board.delivery)){
    const contact=ends.get(board.battedBall?'contact':'pitch_started'),atContact=positionsAt(contact);
    for(const id of RUNNERS.filter(id=>board.runners[id]&&(board.battedBall?!hasCustomRunning(board,id):id!=='batter'&&!board.movements[id]?.length))){
      for(const track of tracks.filter(track=>track.id===id&&track.start+track.duration>contact)){
        track.path=track.start>=contact?[clone(atContact[id]),clone(atContact[id])]:traveledPath(track,contact);track.geometry=measurePath(track.path);
        if(track.start>=contact)track.start=contact;
        track.duration=Math.max(0,contact-track.start);ends.set(track.key,contact);
        if(modern)nodes.get(track.key).duration=track.duration;
      }
      const runningStart=board.running?.taggedUp?.[id]?Math.max(contact,fieldingTime):contact;
      const destination=runningDestination(board,id);
      const path=modern&&destination==='out'?[atContact[id],clone(BASES_NATIVE[id==='batter'?'first':{first:'second',second:'third',third:'home'}[id]])]:automaticRoute(id,atContact[id],destination);
      if(path.length<2)continue;
      const geometry=measurePath(path),key=`automatic:${id}`;
      let duration=Math.max(500,geometry.total*1.5);
      if(!modern&&board.running?.result==='double'&&destination!=='out'){
        const bag=path.at(-1);
        const arrival=legs.filter(leg=>!beforeContact(leg)).map(leg=>{
          const time=ends.get(`throw_received:${leg.index}`);
          const receiver=positionsAt(time)[leg.to];
          return Math.hypot(receiver.x-bag.x,receiver.y-bag.y)<=100?time:Infinity;
        });
        // Leave a visible lead at the bag without changing the authored throw.
        duration=Math.min(duration,Math.min(...arrival)-contact-75);
      }
      tracks.push({key,id,index:(board.movements[id]||[]).length,path,geometry,duration,start:runningStart,condition:{event:!board.battedBall?'pitch_started':runningStart>contact?'ball_fielded':'contact'},automatic:true});
      ends.set(key,runningStart+duration);
      if(modern)nodes.set(key,{duration,deps:[!board.battedBall?'pitch_started':runningStart>contact?'ball_fielded':'contact']});
    }
  }
  let timingAdjustments=[],timingWarnings=[];
  if(modern){
    const resolveAll=()=>{
      ends.clear();begins.clear();resolving.clear();for(const key of nodes.keys())resolve(key);
      for(const track of tracks){track.start=begins.get(track.key);track.duration=ends.get(track.key)-track.start;}
    };
    resolveAll();
    const result=reconcileOutcomeTiming({board,tracks,legs,nodes,resolveAll,positionsAt,beforeContact});
    timingAdjustments=result.adjustments;timingWarnings=result.warnings;fieldingTime=ends.get('ball_fielded');
  }
  const throws=legs.map(leg=>{
    const start=ends.get(`throw_started:${leg.index}`),end=ends.get(`throw_received:${leg.index}`);
    return {...leg,...(modern?{sequenceBoundary:!!(leg.stage&&legs[leg.index-2]?.stage!==leg.stage&&legs[leg.index-2]?.to!==leg.from)}:{}),beforeContact:beforeContact(leg),fromId:leg.from,toId:leg.to,
      from:positionsAt(start)[leg.from],to:positionsAt(end)[leg.to],start,duration:end-start};
  });
  const duration=Math.max(0,...ends.values());
  const rank={contact:0,ball_fielded:1,movement_complete:2,throw_received:3,throw_started:4,play_complete:5};
  let events=[{id:'initial',type:'initial',time:0},...Array.from(nodes.keys()).filter(key=>!key.startsWith('movement:')&&key!=='ball_flight'&&key!=='pickup_ready'&&!key.startsWith('step_')).map(key=>({id:key,type:key.split(':')[0],throwIndex:Number(key.split(':')[1])||undefined,time:ends.get(key)})),...tracks.map(track=>({id:`${track.key}:complete`,type:'movement_complete',actor:track.id,segmentIndex:track.index,time:track.start+track.duration})),{id:'play_complete',type:'play_complete',time:duration}];
  if(modern)events.push(...throws.filter(leg=>leg.sequenceBoundary).map(leg=>({id:`sequence_started:${leg.stage+1}`,type:'sequence_started',time:leg.start})));
  if(modern&&!hit)events=events.filter(event=>!['contact','ball_fielded'].includes(event.type));
  if(modern&&!hasDelivery)events=events.filter(event=>!['pitch_started','pitch_received'].includes(event.type));
  events.sort((a,b)=>a.time-b.time||(rank[a.type]??-1)-(rank[b.type]??-1));
  const contactTime=ends.get('contact'),pitchStart=coachBoard?ends.get('pitch_started'):0;
  const pitchFrom=coachBoard?positionsAt(pitchStart).P:null;
  const authoredTimeline=authoredSteps?.map(step=>{
    const members=tracks.filter(t=>t.automatic?hitStep(board)===step.id:movementStep(board.movements[t.id]?.[t.index]||{},t.index,authoredSteps)===step.id);
    const stepThrows=throws.filter(t=>throwStep(board,t.index,authoredSteps)===step.id);
    const starts=[...members.map(t=>t.start),...stepThrows.map(t=>t.start),...(hitStep(board)===step.id?[contactTime]:[])];
    return {...step,start:modern&&starts.length?Math.min(...starts):begins.get(startKey(step.id)),end:Math.max(ends.get(endKey(step.id)),...members.map(t=>t.start+t.duration))};
  });
  const play={version:2,modern,hasDelivery,pitchReceivedTime:ends.get('pitch_received'),timingAdjustments,timingWarnings,authoredTimeline,board,tracks,throws,ballDuration,fieldingTime,fielding,lateCatch,caught,fielder,fieldingWarning,contactTime,pitchStart,pitchFrom,coachBoard,showHitFlight:coachBoard||options.showHitFlight,duration,events,steps:authoredTimeline?.length?[...new Set([0,...authoredTimeline.map(step=>step.end).sort((a,b)=>a-b),duration])]:[...new Set(events.map(event=>event.time))]};
  play.runnerOutcomeCues=runnerOutcomeCues(play);return play;
}
// Project height on screen while keeping field coordinates and gameplay targets intact.
function hitPoint(hit, progress, caught) {
  const grounder=hit.type==='ground_ball';
  const ground=pointOnPath([hit.start,hit.destination],grounder?1-(1-progress)**1.35:progress);
  const arc={ground_ball:0,line_drive:36,fly_ball:145,pop_fly:245}[hit.type];
  const height=grounder
    ? Math.abs(Math.sin(Math.PI*3*progress))*24*(1-progress)
    : (progress===1?0:Math.sin(Math.PI*progress)**(hit.type==='pop_fly'?0.75:1)*arc);
  const gloveLift=caught?18*progress:0;
  return {ground,ball:{x:ground.x,y:ground.y-height-gloveLift},height:height+gloveLift};
}
export function sampleHitFlight(hit, progress, caught = false) {
  const position = hitPoint(hit, progress, caught);
  const lift = { ground_ball:.03, line_drive:.06, fly_ball:.25, pop_fly:.4 }[hit.type];
  const trailLength = { ground_ball:.3, line_drive:.24, fly_ball:.32, pop_fly:.38 }[hit.type];
  const tail = Math.max(0, progress - trailLength);
  return {
    ball: position.ball,
    ballShadow: position.height > 5 && ['fly_ball','pop_fly'].includes(hit.type) ? position.ground : null,
    hitTrail: Array.from({length:9}, (_,i) => hitPoint(hit, tail + (progress-tail)*i/8, caught).ball),
    scale: 1 + Math.sin(progress*Math.PI)*lift,
  };
}

const landingBounces = {
  line_drive:{duration:100,distance:46,height:14},
  fly_ball:{duration:120,distance:27,height:26},
  pop_fly:{duration:105,distance:10,height:18},
};
function landingBounce(hit) {
  const type=typeof hit==='string'?hit:hit?.type;
  const fallback=landingBounces[type];
  if(!fallback)return null;
  return hit?.bounce ? {duration:hit.bounce.durationMs,distance:hit.bounce.distance,height:hit.bounce.height} : fallback;
}
export const hitBounceDuration = hit => landingBounce(hit)?.duration ?? 0;

export function sampleBattedBall(hit,elapsed,flightDuration,{caught=false,grounded=false}={}){
  const bounce=grounded?landingBounce(hit):null;
  const progress=Math.min(1,elapsed/(flightDuration||1));
  if(!bounce)return sampleHitFlight(hit,progress,caught);

  const distance=Math.hypot(hit.destination.x-hit.start.x,hit.destination.y-hit.start.y);
  const touchdown=pointOnPath([hit.start,hit.destination],1-Math.min(bounce.distance/(distance||1),.25));
  if(elapsed<flightDuration){
    const frame=sampleHitFlight({...hit,destination:touchdown},progress);
    if(hit.type==='line_drive')frame.ballShadow=pointOnPath([hit.start,touchdown],progress);
    return frame;
  }
  if(elapsed>=flightDuration+bounce.duration){
    return {ball:hit.destination,ballShadow:null,hitTrail:[],scale:1};
  }

  const hop=(elapsed-flightDuration)/bounce.duration;
  const ground=pointOnPath([touchdown,hit.destination],1-(1-hop)**1.5);
  const height=Math.sin(hop*Math.PI)*bounce.height;
  return {ball:{x:ground.x,y:ground.y-height},ballShadow:ground,hitTrail:[],scale:1+height/240};
}

export function frameAt(play,time) {
  time=Math.max(0,Math.min(play.duration,time));
  const positions={...clone(play.board.defenders),...clone(play.board.runners)};
  for(const track of play.tracks)if(time>=track.start)positions[track.id]=pointOnPath(track.path,track.duration?(time-track.start)/track.duration:1,track.geometry);
  const hit=play.board.battedBall;
  const hitTime=Math.max(0,time-(play.contactTime||0));
  let ball=hit?pointOnPath([hit.start,hit.destination],play.ballDuration?hitTime/play.ballDuration:1):null;
  if(play.modern&&!hit){ball=play.hasDelivery?(time<play.pitchStart?positions.P:time<play.pitchReceivedTime?pointOnPath([play.pitchFrom,positions.C],(time-play.pitchStart)/(play.pitchReceivedTime-play.pitchStart)):positions.C):positions.P;}
  if(play.coachBoard&&hit&&time<play.contactTime){ball=time<play.pitchStart?null:pointOnPath([play.pitchFrom,hit.start],(time-play.pitchStart)/(play.contactTime-play.pitchStart));}
  let hitTrail=[], ballShadow=null, scale=1;
  const grounded=play.fielding==='ground', caught=play.caught;
  const bounceDuration=grounded?hitBounceDuration(hit):0;
  if(play.showHitFlight&&hit&&time>=play.contactTime&&hitTime<play.ballDuration+bounceDuration){
    ({ball,ballShadow,hitTrail,scale}=sampleBattedBall(hit,hitTime,play.ballDuration,{caught,grounded}));
  }else if(caught&&ball&&time>=play.fieldingTime){
    ball={x:hit.destination.x,y:hit.destination.y-18};
  }
  if(play.modern&&!play.openingOnly&&hit&&time>=play.fieldingTime&&play.fielder)ball=positions[play.fielder];
  const firstRelease=play.throws.find(leg=>!leg.beforeContact)?.start??Infinity;
  const fieldingLabel=!play.openingOnly&&!play.positioningOnly&&play.fielding&&time>=play.fieldingTime&&time<=play.fieldingTime+400&&time<firstRelease
    ? (caught?'Caught':'Fielded')
    : '';
  const relayOrder={};
  const relayHighlights=new Set();
  let previousReceiver=null, relayIndex=0, ballThrow=null;
  function mark(id){
    (relayOrder[id] ||= []).push(++relayIndex);
  }
  for(const leg of play.throws){
    if(time<leg.start)break;
    const receivedAt=leg.start+leg.duration;
    if(previousReceiver!==leg.fromId)mark(leg.fromId);
    if(time>=receivedAt){
      mark(leg.toId);
      previousReceiver=leg.toId;
      if(time<=receivedAt+120)relayHighlights.add(leg.toId);
    }
    if(time<receivedAt)relayHighlights.add(leg.fromId);
    const p=Math.min(1,(time-leg.start)/leg.duration),eased=play.coachBoard||play.board.timingProfile===TIMING_PROFILE?p:1-Math.pow(1-p,3);
    if(!leg.beforeContact||!hit||time<play.pitchStart){
      ballThrow=leg;
      // The ball stays with the receiver while they move before the next throw.
      ball=time>=receivedAt?positions[leg.toId]:pointOnPath([leg.from,leg.to],eased);
    }
  }
  const activeThrow=play.modern&&play.throws.find(leg=>time>=leg.start&&time<leg.start+leg.duration);
  const activeStep=activeThrow?throwStep(play.board,activeThrow.index,play.authoredTimeline):play.modern?play.authoredTimeline?.filter(step=>time>=step.start&&time<step.end).sort((a,b)=>b.start-a.start)[0]?.id||play.authoredTimeline?.findLast(step=>time>=step.start)?.id:play.authoredTimeline?.find(step=>time>=step.start&&time<step.end)?.id||play.authoredTimeline?.findLast(step=>time>=step.start)?.id;
  return {time,runnerOutcomes:runnerOutcomesAt(play,time),spacingProgress:0,activeStep,positions,ball,ballShadow,hitTrail,fieldingLabel,fieldingActor:fieldingLabel?play.fielder:null,...(play.modern?{sequenceLabel:play.throws.some(leg=>leg.sequenceBoundary&&time>=leg.start&&time<leg.start+400)?'Sequence 2':''}:{}),ballThrow,scale:ballThrow?1:scale,relayOrder,relayHighlights,events:play.events.filter(event=>event.time<=time)};
}
// Teaching views use a shared quarter-speed clock; authored event times stay unchanged.

export function createPlayback(play,onFrame,onState=()=>{},options={}) {
  const rate=Number.isFinite(options.rate)&&options.rate>0?options.rate:1;
  const start=options.startTime??0;
  const end=options.endTime??play.duration;
  let time=start,running=false,raf=null,previous=0,speed=1,spacingProgress=0,settledAt=null;
  const settle=!!options.finalSpacing&&!play.openingOnly&&!play.positioningOnly&&end>=play.duration;
  const clock=options.now||(()=>performance.now());
  const request=options.requestFrame||(fn=>requestAnimationFrame(fn));
  const cancel=options.cancelFrame||(id=>cancelAnimationFrame(id));
  const render=()=>onFrame({...frameAt(play,time),spacingProgress});
  function pause(){running=false;if(raf!==null)cancel(raf);raf=null;onState(false);}
  function finish(){pause();options.onComplete?.();}
  function tick(now){if(!running)return;
    if(settledAt!==null){const elapsed=now-settledAt;const t=Math.max(0,Math.min(1,(elapsed-250)/200));spacingProgress=t*t*(3-2*t);render();if(t<1)raf=request(tick);else finish();return;}
    time=Math.min(end,time+Math.max(0,now-previous)*speed*rate);previous=now;render();if(time<end)raf=request(tick);else if(settle){settledAt=now;raf=request(tick);}else finish();}
  return {
    play(){if(running)return;if(time>=end){time=start;spacingProgress=0;settledAt=null;}if(options.reducedMotion){time=end;spacingProgress=settle?1:0;render();finish();return;}running=true;previous=clock();render();onState(true);raf=request(tick);},
    pause,restart(){pause();time=start;spacingProgress=0;settledAt=null;render();},
    seek(value){pause();time=Math.max(start,Math.min(end,value));settledAt=null;spacingProgress=settle&&time===end?1:0;render();},
    step(direction){const candidates=play.steps.filter(t=>direction>0?t>time:t<time);this.seek(direction>0?(candidates[0]??end):(candidates.at(-1)??start));},
    setSpeed(value){if(Number.isFinite(value)&&value>0)speed=value;},dispose:pause,
  };
}

// Explicit partial teaching views preserve timing from a compiled full play instead of recompiling a different play.
export function positioningPlayback(play){
 if(!play.modern)return play;
 const steps=playSteps(play.board);
 const limits={};
 for(const [actor,segments] of Object.entries(play.board.movements)){
  const at=segments.findIndex((segment,index)=>['throw_started','throw_received'].includes(startCondition(segment,index).event));
  limits[actor]=at<0?segments.length:at;
 }
 const tracks=play.tracks.filter(t=>t.automatic||t.index<(limits[t.id]||0));
 const duration=Math.max(play.fieldingTime,...tracks.map(t=>t.start+t.duration));
 const keys=new Set(tracks.map(t=>t.key));
 const events=play.events.filter(e=>e.time<=duration&&!['throw_started','throw_received','sequence_started','play_complete'].includes(e.type)&&(!e.actor||keys.has(`movement:${e.actor}:${e.segmentIndex}`)));
 events.push({id:'play_complete',type:'play_complete',time:duration});
 return {...play,positioningOnly:true,tracks,throws:[],duration,events,authoredTimeline:undefined,steps:[...new Set([0,play.contactTime,play.fieldingTime,duration])],board:{...play.board,playSeq:[],playSeq2:[],throwSteps:undefined}};
}
export function openingPlayback(play){
 if(!play.board.battedBall&&play.board.delivery){
   const tracks=play.tracks.filter(track=>!POSITIONS.includes(track.id));
   const duration=Math.max(play.pitchReceivedTime,...tracks.map(track=>track.start+track.duration))+400;
   return {...play,openingOnly:true,tracks,throws:[],duration,authoredTimeline:undefined,events:play.events.filter(e=>!['ball_fielded','contact','throw_started','throw_received'].includes(e.type)&&e.time<=duration),steps:[0,play.pitchStart,play.pitchReceivedTime,duration],board:{...play.board,playSeq:[],playSeq2:[],throwSteps:undefined}};
 }

 const fieldingTime=play.ballDuration+(play.fielding==='ground'?hitBounceDuration(play.board.battedBall):0),duration=fieldingTime+400;
 return {...play,openingOnly:true,tracks:[],throws:[],contactTime:0,pitchStart:0,pitchReceivedTime:0,hasDelivery:false,fieldingTime,duration,authoredTimeline:undefined,board:{...play.board,playSeq:[],playSeq2:[],throwSteps:undefined},events:[{id:'initial',type:'initial',time:0},{id:'contact',type:'contact',time:0},{id:'ball_fielded',type:'ball_fielded',time:fieldingTime},{id:'play_complete',type:'play_complete',time:duration}],steps:[0,fieldingTime,duration]};
}
