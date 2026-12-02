import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {newBoard,clone,fromSituation,boardAnimation,validateBoard} from '../src/lib/plays/board.js';
import {BASES_NATIVE} from '../src/lib/plays/field.js';
import {compilePlay,frameAt} from '../src/lib/plays/animation.js';
import {syncSituationAnimation} from '../src/lib/plays/authoring.js';
import {exportBoardFile,importBoardFile} from '../src/lib/plays/board-transfer.js';
import {placeOutcomeLabel} from '../src/lib/plays/outcome-label.js';
import {OUTCOME_MARGIN} from '../src/lib/plays/outcome-timing.js';
function ground(result='first'){
 const b=newBoard();b.playbackPolicy='events-v1';b.defenders['1B']=clone(BASES_NATIVE.first);
 b.battedBall={type:'ground_ball',fielding:'ground',fielder:'SS',start:clone(BASES_NATIVE.home),destination:clone(b.defenders.SS),stepId:'contact'};
 b.steps=[{id:'contact',name:'Contact'},{id:'step-relay',name:'Relay'}];b.playSeq=['SS','1B'];b.throwSteps=['step-relay'];
 b.running={result:result==='out'?'out':'single',destinations:{batter:result}};return b;
}
function end(play,id){const t=play.tracks.filter(t=>t.id===id).at(-1);return t.start+t.duration;}
test('the recorded Phase 3 runner regression overlaps fielding and relay with the run to third',async()=>{
 const b=JSON.parse(await readFile(new URL('../docs/examples/phase3-safe-editing.board.json',import.meta.url),'utf8')).board;b.playbackPolicy='events-v1';
 const legacy=clone(b);delete legacy.playbackPolicy;
 const old=compilePlay(legacy,{coachBoard:true}),p=compilePlay(b,{coachBoard:true});
 assert.ok(old.throws[0].start>=end(old,'first'));assert.ok(p.throws[0].start<end(p,'first'));assert.ok(p.fieldingTime<end(p,'first'));
 assert.ok(p.tracks.find(t=>t.id==='SS').start<=p.contactTime);assert.deepEqual(p.board.movements,b.movements);
});
test('safe result accelerates a slow custom batter while preserving route geometry and input timings',()=>{
 const b=ground(),path=[BASES_NATIVE.home,BASES_NATIVE.first];b.movements.batter=[{path:clone(path),durationMs:12000,start:{event:'contact'},stepId:'contact'}];const before=JSON.stringify(b);
 const p=compilePlay(b,{coachBoard:true});assert.ok(end(p,'batter')<=p.throws[0].start+p.throws[0].duration-OUTCOME_MARGIN+1);assert.ok(p.timingAdjustments.length);assert.deepEqual(p.tracks.find(t=>t.id==='batter').path,path);assert.equal(JSON.stringify(b),before);assert.equal(p.board.movements.batter[0].durationMs,12000);
});
test('out result slows a fast custom batter until the receiver has the ball',()=>{
 const b=ground('out');b.movements.batter=[{path:[clone(BASES_NATIVE.home),clone(BASES_NATIVE.first)],durationMs:250,start:{event:'contact'},stepId:'contact'}];
 const p=compilePlay(b);assert.ok(end(p,'batter')>=p.throws[0].start+p.throws[0].duration+OUTCOME_MARGIN-1);assert.deepEqual(p.timingWarnings,[]);
});
test('flight timing can change when runner-speed bounds alone cannot satisfy a safe result',()=>{
 const b=ground();b.throwTimings=[{from:'SS',to:'1B',durationMs:50,transferMs:0}];b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],durationMs:250,start:{event:'ball_fielded'},stepId:'contact'}];
 const p=compilePlay(b);assert.ok(p.throws[0].duration>50);assert.ok(end(p,'batter')<=p.throws[0].start+p.throws[0].duration-OUTCOME_MARGIN+1);assert.equal(b.throwTimings[0].durationMs,50);
});
test('cutoff elsewhere is not treated as a throw to the runner destination',()=>{
 const b=ground();b.playSeq=['SS','LF'];b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],durationMs:10000,start:{event:'contact'},stepId:'contact'}];const p=compilePlay(b);const receipt=p.throws[0].start+p.throws[0].duration;assert.ok(end(p,'batter')>receipt);assert.ok(end(p,'batter')<=receipt+251);assert.equal(b.movements.batter[0].durationMs,10000);assert.deepEqual(p.timingWarnings,[]);
});
test('simultaneous runners and repeated throws are reconciled together',()=>{
 const b=ground();b.runners.first=clone(BASES_NATIVE.first);b.defenders['2B']=clone(BASES_NATIVE.second);b.playSeq=['SS','2B','1B','2B'];b.throwSteps=['step-relay','step-relay','step-relay'];b.running.destinations.first='out';
 b.movements.first=[{path:[BASES_NATIVE.first,BASES_NATIVE.second],durationMs:250,start:{event:'contact'},stepId:'contact'}];
 const p=compilePlay(b);const second=p.throws[0].start+p.throws[0].duration,first=p.throws[1].start+p.throws[1].duration;assert.ok(end(p,'first')>=second+OUTCOME_MARGIN-1);assert.ok(end(p,'batter')<=first-OUTCOME_MARGIN+1);assert.deepEqual(p.throws.map(l=>l.toId),['2B','1B','2B']);assert.deepEqual(p.timingWarnings,[]);
});
test('an impossible safe cue reports a conflict instead of silently claiming success',()=>{
 const b=ground();b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],durationMs:500,start:{event:'throw_received',throwIndex:1},stepId:'step-relay'}];const p=compilePlay(b);assert.match(p.timingWarnings.join(),/conflict/);assert.ok(p.tracks.every(t=>Number.isFinite(t.start)&&t.duration>=0));
});
test('out routes stopping short preserve geometry and finish their visible approach after receipt',()=>{
 const b=ground('out'),to={x:2050,y:1390};b.movements.batter=[{path:[BASES_NATIVE.home,to],durationMs:250,start:{event:'contact'},stepId:'contact'}];const p=compilePlay(b);assert.deepEqual(p.tracks.find(t=>t.id==='batter').path.at(-1),to);assert.deepEqual(p.timingWarnings,[]);assert.ok(p.timingAdjustments.length);assert.ok(end(p,'batter')>=p.throws[0].start+p.throws[0].duration+OUTCOME_MARGIN-1);
});
test('a catch triggers tag-up and a short Caught label; ground pickup uses Fielded',()=>{
 const b=ground('out');b.runners.third=clone(BASES_NATIVE.third);b.running.destinations.third='home';b.running.taggedUp={third:true};b.battedBall={...b.battedBall,type:'fly_ball',fielding:'caught',fielder:'CF',destination:clone(b.defenders.CF)};b.playSeq=['CF','C'];
 const p=compilePlay(b);assert.equal(frameAt(p,p.fieldingTime).fieldingLabel,'Caught');assert.ok(p.tracks.find(t=>t.id==='third').start>=p.fieldingTime);assert.equal(frameAt(compilePlay(ground()),1300).fieldingLabel,'Fielded');
});
test('explicit delivery works without contact, preserves the batter at home, and waits for catcher receipt',()=>{
 const b=newBoard();b.playbackPolicy='events-v1';b.delivery={durationMs:700,stepId:'step-pitch'};b.steps=[{id:'step-pitch',name:'Pitch'},{id:'step-throw',name:'Throw down'}];b.playSeq=['C','SS'];b.throwSteps=['step-throw'];b.runners.first=clone(BASES_NATIVE.first);b.running.destinations.first='second';b.defenders.SS=clone(BASES_NATIVE.second);b.movements.first=[{path:[BASES_NATIVE.first,BASES_NATIVE.second],start:{event:'pitch_started'},stepId:'step-pitch',durationMs:2000}];
 const p=compilePlay(b);assert.ok(p.throws[0].start>=p.pitchReceivedTime);assert.ok(end(p,'first')<=p.throws[0].start+p.throws[0].duration-OUTCOME_MARGIN+1);assert.deepEqual(frameAt(p,p.duration).positions.batter,BASES_NATIVE.home);assert.ok(!p.events.some(e=>e.type==='contact'));assert.deepEqual(frameAt(p,p.pitchReceivedTime).ball,p.board.defenders.C);assert.equal(p.board.battedBall,null);
});
test('pickoffs require returning possession to P before a subsequent pitch',()=>{
 const b=ground();b.steps.unshift({id:'step-pickoff',name:'Pickoff'});b.playSeq=['P','1B'];b.throwSteps=['step-pickoff'];assert.throws(()=>compilePlay(b),/Return the ball to P/);
});
test('modern Situation export, reopen and player compilation use the same full play',()=>{
 const b=ground();b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],start:{event:'contact'},durationMs:8000,stepId:'contact'}];
 const source={key:'shared-play',title:'Shared',starts:b.defenders,targets:Object.fromEntries(Object.entries(b.defenders).map(([id,p])=>[id,{...p,tol:65}])),outs:0,runnersOn:{},hit:b.battedBall.destination,hitType:'grounder',playSeq:b.playSeq,playSeq2:[],playOutcome:{result:'single',batterResult:'first',outsRecorded:0,reviewStatus:'ready'},runnerOutcomes:[],boardAnimation:boardAnimation(b)};
 const synced=syncSituationAnimation(source);assert.equal(synced.boardAnimation.playbackPolicy,'events-v1');const coach=compilePlay(fromSituation(synced,{coachBoard:true}),{coachBoard:true}),player=compilePlay(fromSituation(synced),{showHitFlight:true});assert.deepEqual(player.tracks,coach.tracks);assert.deepEqual(player.throws,coach.throws);assert.deepEqual(frameAt(player,player.duration),frameAt(coach,coach.duration));assert.equal(importBoardFile(exportBoardFile(b)).playbackPolicy,'events-v1');
});
test('legacy Boards keep their old timing until explicitly upgraded',()=>{
 const b=ground();delete b.playbackPolicy;const old=compilePlay(b);assert.equal(old.contactTime,0);assert.equal(old.throws[0].duration,700);assert.equal(old.modern,false);assert.equal(b.playbackPolicy,undefined);
});
test('label placement avoids all player chips and uses a fallback when no room remains',()=>{
 const positions={CF:{x:200,y:100},SS:{x:250,y:100},runner:{x:200,y:50}};
 const box=placeOutcomeLabel(positions,positions.CF,600,400);assert.ok(box);for(const p of Object.values(positions))assert.ok(!(p.x+30>box.x&&p.x-30<box.x+box.width&&p.y+30>box.y&&p.y-30<box.y+box.height));assert.equal(placeOutcomeLabel({P:{x:20,y:20}},{x:20,y:20},30,30),null);
});
test('unsupported playback profiles and malformed delivery metadata fail validation',()=>{
 const b=ground();b.playbackPolicy='future';assert.match(validateBoard(b).join(),/playback policy/);b.playbackPolicy='events-v1';b.delivery={durationMs:-1};assert.match(validateBoard(b).join(),/pitch duration/);
});
test('secondary assessment chains have an explicit possession boundary instead of an unexplained relay',()=>{
 const b=ground();b.playSeq2=['RF','2B'];b.throwSteps.push('step-relay');const p=compilePlay(b);assert.ok(p.throws[1].sequenceBoundary);assert.ok(p.throws[1].start>=p.throws[0].start+p.throws[0].duration+400);assert.equal(frameAt(p,p.throws[1].start).sequenceLabel,'Sequence 2');
});
test('a no-contact out can slow the runner while preserving the delivery and throw order',()=>{
 const b=newBoard();b.playbackPolicy='events-v1';b.delivery={durationMs:700,stepId:'step-pitch'};b.steps=[{id:'step-pitch',name:'Pitch'},{id:'step-throw',name:'Throw'}];b.playSeq=['C','SS'];b.throwSteps=['step-throw'];b.runners.first=clone(BASES_NATIVE.first);b.running.destinations.first='out';b.defenders.SS=clone(BASES_NATIVE.second);b.movements.first=[{path:[BASES_NATIVE.first,BASES_NATIVE.second],start:{event:'pitch_started'},durationMs:250,stepId:'step-pitch'}];const p=compilePlay(b);assert.ok(end(p,'first')>=p.throws[0].start+p.throws[0].duration+OUTCOME_MARGIN-1);assert.deepEqual(p.timingWarnings,[]);
});
test('partial positioning and opening previews derive from the full play without breaking step references',async()=>{
 const {positioningPlayback,openingPlayback}=await import('../src/lib/plays/animation.js');
 const b=ground();b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],durationMs:12000,start:{event:'contact'},stepId:'contact'}];const full=compilePlay(b),partial=positioningPlayback(full),opening=openingPlayback(full);
 assert.deepEqual(partial.tracks.find(t=>t.id==='batter'),full.tracks.find(t=>t.id==='batter'));assert.equal(partial.throws.length,0);assert.equal(frameAt(partial,partial.fieldingTime).fieldingLabel,'');assert.equal(full.throws.length,1);assert.equal(opening.contactTime,0);assert.equal(opening.tracks.length,0);assert.equal(frameAt(opening,opening.fieldingTime).fieldingLabel,'');assert.equal(frameAt(opening,opening.fieldingTime).ball.x,b.battedBall.destination.x);
});
test('shared validation rejects unresolved outcome conflicts rather than publishing a contradictory demonstration',async()=>{
 const {animationIssues}=await import('../src/lib/plays/authoring.js');const b=ground();b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],durationMs:500,start:{event:'throw_received',throwIndex:1},stepId:'step-relay'}];
 const situation={key:'conflict-play',title:'Conflict',starts:b.defenders,targets:Object.fromEntries(Object.entries(b.defenders).map(([id,p])=>[id,{...p,tol:65}])),outs:0,runnersOn:{},hit:b.battedBall.destination,hitType:'grounder',playSeq:b.playSeq,playSeq2:[],playOutcome:{result:'single',batterResult:'first',outsRecorded:0,reviewStatus:'ready'},runnerOutcomes:[],boardAnimation:boardAnimation(b)};
 assert.match(animationIssues(situation).map(i=>i.message).join(),/conflict/);
});

test('initial reception label ends at release and never follows relay receivers',()=>{
 const b=ground();b.playSeq=['SS','2B','1B'];b.throwSteps=['step-relay','step-relay'];const p=compilePlay(b);
 const pickup=frameAt(p,p.fieldingTime);assert.equal(pickup.fieldingLabel,'Fielded');assert.equal(pickup.fieldingActor,'SS');
 for(const leg of p.throws){for(const time of [leg.start,leg.start+leg.duration])assert.equal(frameAt(p,time).fieldingLabel,'');}
});
test('the coach example holds at second until SS throws directly to first, then advances to third',async()=>{
 const b=JSON.parse(await readFile(new URL('../docs/examples/phase4-shared-playback.board.json',import.meta.url),'utf8')).board,before=clone(b),p=compilePlay(b);
 assert.deepEqual(b.playSeq,['SS','1B']);const leg=p.throws[0],routes=p.tracks.filter(t=>t.id==='first'),arrival=routes[1].start+routes[1].duration,departure=routes[2].start;
 assert.ok(arrival<leg.start);assert.equal(departure,leg.start);assert.deepEqual(frameAt(p,(arrival+departure)/2).positions.first,BASES_NATIVE.second);assert.deepEqual(frameAt(p,departure).positions.first,BASES_NATIVE.second);
 assert.ok(frameAt(p,departure+10).positions.first.x<BASES_NATIVE.second.x);assert.ok(end(p,'first')<=leg.start+leg.duration+251);assert.ok(end(p,'batter')>=leg.start+leg.duration+OUTCOME_MARGIN-1);assert.deepEqual(b,before);assert.equal(p.timingWarnings.length,0);
});
test('occupied second-base spacing keeps the runner on the infield side without changing its route coordinates',async()=>{
 const {positionRunnerChip,tokenMetrics}=await import('../src/lib/plays/token-presentation.js');const positions={'2B':clone(BASES_NATIVE.second)},metrics=tokenMetrics(1600,1066),before=clone(positions);
 for(const point of [BASES_NATIVE.second,{x:BASES_NATIVE.second.x+40,y:BASES_NATIVE.second.y+35},{x:BASES_NATIVE.second.x-40,y:BASES_NATIVE.second.y+35}]){const shown=positionRunnerChip(point,positions,metrics);assert.equal(shown.x,point.x);assert.ok(shown.y>=point.y);}
 assert.deepEqual(positions,before);
});

test('base sharing keeps the bag between chip edges at supported scales without changing baseball coordinates',async()=>{
 const {positionDefenderChip,positionRunnerChip,tokenMetrics}=await import('../src/lib/plays/token-presentation.js');
 for(const width of [1000,1600,2400])for(const base of Object.values(BASES_NATIVE)){
  const metrics=tokenMetrics(width,width*2133/3200),before=clone(base),d=positionDefenderChip(base,metrics),r=positionRunnerChip(base,{'2B':base},metrics),sy=metrics.height/2133;
  assert.ok(d.y<base.y);assert.ok(r.y>base.y);assert.ok((r.y-d.y)*sy>=(metrics.runner+metrics.defender)/2+5);assert.ok((r.y-base.y)*sy-metrics.runner/2<=7);assert.ok((base.y-d.y)*sy-metrics.defender/2<=7);assert.deepEqual(base,before);
 }
});
test('fluid sample has one SS approach ending at the pickup and only a brief hold at second',async()=>{
 const b=JSON.parse(await readFile(new URL('../docs/examples/phase4-shared-playback.board.json',import.meta.url),'utf8')).board,p=compilePlay(b),ss=p.tracks.find(t=>t.id==='SS'),run=p.tracks.filter(t=>t.id==='first');
 assert.deepEqual(ss.path.at(-1),b.battedBall.destination);assert.equal(p.fieldingTime,ss.start+ss.duration);assert.ok(Math.hypot(ss.path[0].x-ss.path.at(-1).x,ss.path[0].y-ss.path.at(-1).y)>150);assert.ok(run[2].start-(run[1].start+run[1].duration)<=150);assert.ok(p.duration<=2400);assert.equal(p.tracks.filter(t=>t.id==='SS').length,1);
});

test('throw display stays straight between shifted chips and parks beside the upper-half receiver',async()=>{
 const {positionDefenderChip,positionThrownBall,tokenMetrics}=await import('../src/lib/plays/token-presentation.js');const m=tokenMetrics(1600,1066),from={x:1400,y:1000},to=BASES_NATIVE.first,leg={from,to,start:100,duration:300};
 const sample=t=>positionThrownBall({time:100+300*t,ballThrow:leg,ball:{x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t}},m),a=sample(0),b=sample(1);
 for(const t of [.25,.5,.75]){const p=sample(t);assert.ok(Math.abs(p.x-a.x-(b.x-a.x)*t)<1e-8);assert.ok(Math.abs(p.y-a.y-(b.y-a.y)*t)<1e-8);}
 const receiver=positionDefenderChip(to,m),gap=Math.hypot((b.x-receiver.x)*m.width/3200,(b.y-receiver.y)*m.height/2133)-(m.defender+m.ball)/2;assert.ok(gap>=8);assert.ok(b.x<receiver.x);assert.ok(b.y>receiver.y);
});
