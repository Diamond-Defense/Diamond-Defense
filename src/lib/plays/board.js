import {TIMING_PROFILE} from './timing.js';
import { stepIssues } from './steps.js';
import { startCondition, reconcileSegments, MAX_SEGMENTS, throwLegs, distance } from './segments.js';
import { createOffenseNumbers } from './token-presentation.js';
import { DEFAULT_STARTS, BASES_NATIVE, IMG_W, IMG_H, DEFAULT_TOL } from './field.js';
export const POSITIONS = Object.keys(DEFAULT_STARTS);
export const BALL_TYPES = ['ground_ball', 'line_drive', 'fly_ball', 'pop_fly'];
export function hitFielding(hit){
  if(hit?.type==='ground_ball')return 'ground';
  return hit?.fielding ?? (['fly_ball','pop_fly'].includes(hit?.type)?'caught':'ground');
}
export const clone = value => JSON.parse(JSON.stringify(value));
export function newBoard() {
  return { version: 2, offenseNumbers: createOffenseNumbers(), title: 'Untitled Board', outs: 0, defenders: clone(DEFAULT_STARTS), runners: {batter:clone(BASES_NATIVE.home)}, running:{result:'single',destinations:{}}, movements: {}, battedBall: null, playSeq: [], playSeq2: [], animation: { version: 2 }, sourceSituation: null };
}
export function upgradeBoard(value) {
  if(!value || ![1,2].includes(value.version))throw new Error('Unsupported Board version.');
  const board=clone(value);
  const legacy=board.version===1;
  board.version=2;board.animation={version:2};board.offenseNumbers ||= createOffenseNumbers();
  board.playSeq2 ||= [];
  for(const [id,segments] of Object.entries(board.movements||{})) {
    for(let i=0;i<segments.length;i++)segments[i].start=startCondition(segments[i],i);
    if(legacy)reconcileSegments(board,id);
  }
  return board;
}
export function validateBoard(board) {
  const issues = [];
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= IMG_W && p.y >= 0 && p.y <= IMG_H;
  if (!board || ![1,2].includes(board.version)) return ['Unsupported Board version.'];
  if (typeof board.title !== 'string' || !board.title.trim() || board.title.length > 120) issues.push('Enter a Board name of 1–120 characters.');
  if (![0, 1, 2].includes(board.outs)) issues.push('Choose 0, 1, or 2 outs.');
  if (!POSITIONS.every(id => point(board.defenders?.[id]))) issues.push('Set valid starting positions for all nine defenders.');
  if (!record(board.runners) || Object.entries(board.runners).some(([id, p]) => !['batter', 'first', 'second', 'third'].includes(id) || !point(p))) issues.push('Invalid runner starting positions.');
  if(board.running){
    if(!['single','double','triple','home_run','out'].includes(board.running.result)||!record(board.running.destinations))issues.push('Choose valid automatic running settings.');
    else for(const [id,destination] of Object.entries(board.running.destinations)){
      const allowed={batter:board.delivery&&!board.battedBall?['hold']:['first','second','third','home','out'],first:['hold','second','third','home','out'],second:['hold','third','home','out'],third:['hold','home','out']};
      if(!allowed[id]?.includes(destination))issues.push(`Choose a valid destination for ${id}.`);
    }
  }
  if (!record(board.movements)) issues.push('Invalid movement data.');
  else for(const [id,segments] of Object.entries(board.movements)) {
    if(!(POSITIONS.includes(id)||board.runners?.[id]) || !Array.isArray(segments) || !segments.length || segments.length>MAX_SEGMENTS){issues.push(`Invalid movements for ${id}.`);continue;}
    for(let i=0;i<segments.length;i++) {
      const segment=segments[i],path=segment?.path;
      if(!Array.isArray(path)||path.length<2||path.length>512||!path.every(point)){issues.push(`Invalid path for ${id} movement ${i+1}.`);continue;}
      if(segment.durationMs!==undefined&&(!Number.isFinite(segment.durationMs)||segment.durationMs<250||segment.durationMs>30000))issues.push(`Choose a movement duration of 250–30000 ms for ${id} movement ${i+1}.`);
      const start=startCondition(segment,i);
      if(!['step','pre_pitch','pitch_started','pitch_received','contact','previous_movement','ball_fielded','throw_started','throw_received'].includes(start.event) || (start.event==='previous_movement'&&!i)) issues.push(`Choose a valid start event for ${id} movement ${i+1}.`);
      if(['throw_started','throw_received'].includes(start.event) && (!Number.isSafeInteger(start.throwIndex)||start.throwIndex<1||start.throwIndex>throwLegs(board).length)) issues.push(`${id} movement ${i+1} references an unavailable throw. Update its start event.`);
      const previous=i?segments[i-1]?.path?.at(-1):board.defenders?.[id]||board.runners?.[id];
      if(board.version===2&&point(previous)&&distance(path[0],previous)>0.01)issues.push(`${id} movement ${i+1} must start where the preceding movement ends.`);
    }
  }
  const pointCount=Object.values(board.movements||{}).reduce((sum,segments)=>sum+(Array.isArray(segments)?segments.reduce((n,segment)=>n+(segment?.path?.length||0),0):0),0);
  if(pointCount>20000)issues.push('Too many movement points. Re-record shorter routes.');
  if(board.playbackPolicy!==undefined&&board.playbackPolicy!=='events-v1')issues.push('Choose a supported playback policy.');
  if(board.delivery!==undefined&&(!board.delivery||!Number.isFinite(board.delivery.durationMs)||board.delivery.durationMs<250||board.delivery.durationMs>5000))issues.push('Choose a pitch duration of 250–5000 ms.');
  if(board.timingProfile!==undefined&&board.timingProfile!==TIMING_PROFILE)issues.push('Choose a supported timing profile.');
  if(board.throwTimings!==undefined){
    if(!Array.isArray(board.throwTimings)||board.throwTimings.length>30||board.throwTimings.some(timing=>
      !POSITIONS.includes(timing?.from)||!POSITIONS.includes(timing?.to)||timing.from===timing.to||
      !Number.isFinite(timing.durationMs)||timing.durationMs<50||timing.durationMs>5000||
      !Number.isFinite(timing.transferMs)||timing.transferMs<0||timing.transferMs>2000))issues.push('Choose valid throw flight and transfer timings.');
  }
  if (board.battedBall && (!BALL_TYPES.includes(board.battedBall.type) || !point(board.battedBall.start) || !point(board.battedBall.destination))) issues.push('Invalid batted ball.');
  if(board.battedBall?.bounce!==undefined){
    const bounce=board.battedBall.bounce;
    if(!bounce||!Number.isFinite(bounce.durationMs)||bounce.durationMs<100||bounce.durationMs>2000||!Number.isFinite(bounce.distance)||bounce.distance<1||bounce.distance>400||!Number.isFinite(bounce.height)||bounce.height<1||bounce.height>100)issues.push('Choose a valid landing bounce (100–2000 ms, distance 1–400, height 1–100).');
  }
  if(board.battedBall?.fielding!==undefined&&!['caught','ground'].includes(board.battedBall.fielding))issues.push('Choose a valid fielding outcome.');
  if(board.battedBall?.fielder!==undefined&&board.battedBall.fielder!==null&&!POSITIONS.includes(board.battedBall.fielder))issues.push('Choose a valid ball fielder.');
  for (const seq of [board.playSeq, board.playSeq2]) if (!Array.isArray(seq) || seq.length > 30 || !seq.every(id => POSITIONS.includes(id))) issues.push('Use defensive positions for throws.');
  return [...issues, ...stepIssues(board)];
}
export function fromSituation(situation, {coachBoard = false} = {}) {
  const b = newBoard();
  if(situation.boardAnimation?.playbackPolicy==='events-v1')coachBoard=true;
  const result=situation.playOutcome?.result;
  b.running={result:['single','double','triple','home_run','out'].includes(result)?result:'single',destinations:{}};
  if(situation.playOutcome?.batterResult)b.running.destinations.batter=situation.playOutcome.batterResult==='at_bat'?'hold':situation.playOutcome.batterResult;
  for(const outcome of situation.runnerOutcomes||[])b.running.destinations[outcome.startingBase]=outcome.result;
  b.title = situation.title; b.outs = situation.outs; b.sourceSituation = clone(situation);
  b.defenders = { ...b.defenders, ...clone(situation.starts || {}) };
  for (const base of ['first','second','third']) if (situation.runnersOn?.[base]) b.runners[base] = clone(BASES_NATIVE[base]);
  b.runners.batter = clone(BASES_NATIVE.home);
  for (const id of POSITIONS) {
    const end = situation.targets?.[id];
    const start = b.defenders[id];
    if (end && distance(start,end)>0.01) b.movements[id] = [{ path: [start, { x: end.x, y: end.y }] }];
  }
  const bases = ['home','first','second','third','home'];
  const batterDestination = situation.playOutcome?.batterResult || ['out','first','second','third','home'][situation.batterAdvance||0];
  const endIndex = batterDestination === 'home' ? 4 : bases.indexOf(batterDestination);
  if(batterDestination==='out')b.movements.batter=[{path:[clone(BASES_NATIVE.home),{x:BASES_NATIVE.home.x+(BASES_NATIVE.first.x-BASES_NATIVE.home.x)*0.8,y:BASES_NATIVE.home.y+(BASES_NATIVE.first.y-BASES_NATIVE.home.y)*0.8}]}];
  if (endIndex > 0) b.movements.batter = [{ path: bases.slice(0,endIndex+1).map(base=>clone(BASES_NATIVE[base])) }];
  for (const outcome of situation.runnerOutcomes || []) {
    const start = bases.indexOf(outcome.startingBase), end = outcome.result === 'home' ? 4 : bases.indexOf(outcome.result);
    if(outcome.result==='out'&&b.runners[outcome.startingBase]){const from=b.runners[outcome.startingBase],to=BASES_NATIVE[bases[start+1]],fraction={force:0.96,tag:0.68,catch:0.2}[outcome.outType]||0.76;b.movements[outcome.startingBase]=[{path:[clone(from),{x:from.x+(to.x-from.x)*fraction,y:from.y+(to.y-from.y)*fraction}]}];}
    if (end > start && b.runners[outcome.startingBase]) b.movements[outcome.startingBase] = [{path:bases.slice(start,end+1).map(base=>clone(BASES_NATIVE[base])),...(outcome.taggedUp?{start:{event:'ball_fielded'}}:{})}];
  }
  b.battedBall = situation.hit ? { type: { grounder:'ground_ball', line:'line_drive', popup:'pop_fly' }[situation.hitType] || 'ground_ball', start:clone(BASES_NATIVE.home), destination:clone(situation.hit) } : null;
  b.playSeq = clone(situation.playSeq || []); b.playSeq2 = clone(situation.playSeq2 || []);
  // Optional instructional metadata never replaces correctness targets.
  if ([1,2].includes(situation.boardAnimation?.version)) {
    b.movements = {...b.movements,...clone(situation.boardAnimation.movements)};
    b.battedBall = clone(situation.boardAnimation.battedBall);
    if (situation.boardAnimation.steps !== undefined) b.steps = clone(situation.boardAnimation.steps);
    if (situation.boardAnimation.playbackPolicy) b.playbackPolicy=situation.boardAnimation.playbackPolicy;
    if (situation.boardAnimation.delivery) b.delivery=clone(situation.boardAnimation.delivery);
    if (situation.boardAnimation.timingProfile !== undefined) b.timingProfile=situation.boardAnimation.timingProfile;
    if (situation.boardAnimation.throwTimings !== undefined) b.throwTimings=clone(situation.boardAnimation.throwTimings);
    if (situation.boardAnimation.throwSteps !== undefined) {
      b.throwSteps = clone(situation.boardAnimation.throwSteps);
    }
    if (coachBoard && situation.boardAnimation.running) {
      b.running = clone(situation.boardAnimation.running);
      for (const id of Object.keys(b.runners)) {
        if (!situation.boardAnimation.movements?.[id]) delete b.movements[id];
      }
    }
    if (coachBoard && situation.boardAnimation.runnerStarts) {
      for (const id of Object.keys(b.runners)) {
        if (situation.boardAnimation.runnerStarts[id]) b.runners[id] = clone(situation.boardAnimation.runnerStarts[id]);
      }
    }
  }
  if(b.playbackPolicy==='events-v1'&&situation.playOutcome){
    b.running.destinations.batter=situation.playOutcome.batterResult==='at_bat'?'hold':situation.playOutcome.batterResult;
    for(const runner of situation.runnerOutcomes||[])b.running.destinations[runner.startingBase]=runner.result;
  }
  // Derive explicit outcome flags without adding empty metadata or discarding
  // authored tag-up settings for runners without a structured outcome.
  const tagUps=Object.fromEntries((situation.runnerOutcomes||[]).filter(runner=>typeof runner.taggedUp==='boolean').map(runner=>[runner.startingBase,runner.taggedUp]));
  if(Object.keys(tagUps).length)b.running.taggedUp={...b.running.taggedUp,...tagUps};
  if(b.battedBall&&situation.hit)b.battedBall.destination=clone(situation.hit);
  const canonicalType={grounder:'ground_ball',line:'line_drive',popup:'pop_fly'}[situation.hitType];
  if(b.battedBall&&canonicalType&&({ground_ball:'grounder',line_drive:'line',fly_ball:'popup',pop_fly:'popup'}[b.battedBall.type]!==situation.hitType))b.battedBall.type=canonicalType;
  for(const id of Object.keys(b.movements)) {
    if(!b.defenders[id]&&!b.runners[id]){delete b.movements[id];continue;}
    reconcileSegments(b,id);
  }
  return upgradeBoard(b);
}
export function boardAnimation(board) {
  return clone({
    version: 2,
    movements: board.movements,
    battedBall: board.battedBall,
    runnerStarts: board.runners,
    running: board.running,
    steps: board.steps,
    throwSteps: board.throwSteps,
    ...(board.playbackPolicy && {playbackPolicy:board.playbackPolicy}),
    ...(board.delivery && {delivery:board.delivery}),
    ...(board.timingProfile !== undefined && {timingProfile:board.timingProfile}),
    ...(board.throwTimings !== undefined && {throwTimings:board.throwTimings})
  });
}
export function toSituation(board, metadata) {
  const issues = validateBoard(board);
  if (!board.battedBall&&!board.delivery) issues.push('Set the batted-ball destination or a no-contact pitch before saving as a Situation.');
  if (issues.length) throw new Error(issues.join('\n'));
  const targets = Object.fromEntries(POSITIONS.map(id => {
    const path = board.movements[id]?.at(-1)?.path;
    return [id, { ...(path?.at(-1) || board.defenders[id]), tol: board.sourceSituation?.targets?.[id]?.tol || DEFAULT_TOL, ...(path && {follow:'final'}) }];
  }));
  return { ...metadata, key: `board-${crypto.randomUUID()}`, title:board.title, desc:metadata.desc || '', category:metadata.category || 'Coach Board', difficulty:metadata.difficulty || 'foundational', primaryCategory:metadata.primaryCategory || 'base-coverage', relatedCategories:metadata.relatedCategories || [], outs:board.outs, runnersOn:Object.fromEntries(['first','second','third'].map(base=>[base,!!board.runners[base]])), starts:clone(board.defenders), targets, playKind:board.battedBall?'contact':'no_contact', hit:clone(board.battedBall?.destination||BASES_NATIVE.home), hitType:board.battedBall?{ground_ball:'grounder',line_drive:'line',fly_ball:'popup',pop_fly:'popup'}[board.battedBall.type]:'line', playSeq:clone(board.playSeq), playSeq2:clone(board.playSeq2), batterAdvance:{at_bat:0,out:0,first:1,second:2,third:3,home:4}[metadata.playOutcome.batterResult], boardAnimation:boardAnimation(board) };
}
// Smooth newly drawn routes without changing saved routes or their exact endpoints.
export function cleanPath(points) {
  if(points.length<3)return points.map(p=>({...p}));
  let path=[points[0]];
  for(const p of points.slice(1,-1))if(distance(p,path.at(-1))>=12)path.push(p);
  path.push(points.at(-1));
  // Two corner-cutting passes remove pointer zigzags while retaining broad curves.
  for(let pass=0;pass<2;pass++){
    const next=[path[0]];
    for(let i=0;i<path.length-1;i++){
      const a=path[i],b=path[i+1];
      next.push({x:a.x*.75+b.x*.25,y:a.y*.75+b.y*.25},{x:a.x*.25+b.x*.75,y:a.y*.25+b.y*.75});
    }
    next.push(path.at(-1));path=next;
  }
  if(path.length>512){const source=path;path=Array.from({length:512},(_,i)=>source[Math.round(i*(source.length-1)/511)]);}
  return path;
}
