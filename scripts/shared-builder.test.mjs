import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateBoard,upgradeBoard} from '../src/lib/plays/board.js';
import {compilePlay,frameAt} from '../src/lib/plays/animation.js';
import {referenceCases,referenceBoard} from './fixtures/shared-builder.mjs';
for(const spec of referenceCases){
 if(spec.capability==='pending'){test(`${spec.id}: ${spec.name} — pending capability`,{skip:spec.reason},()=>{});continue;}
 test(`${spec.id}: validates, round-trips and compiles without mutating authored state`,()=>{
  const b=referenceBoard(spec),before=JSON.stringify(b);
  assert.deepEqual(validateBoard(b),[]);
  const reopened=upgradeBoard(JSON.parse(before));assert.deepEqual(reopened,b);
  const play=compilePlay(reopened,{coachBoard:true});assert.ok(Number.isFinite(play.duration));
  assert.equal(JSON.stringify(b),before);assert.deepEqual(reopened,b);
  assert.deepEqual(play.throws.map(t=>[t.fromId,t.toId]),spec.sequence.slice(1).map((to,i)=>[spec.sequence[i],to]));
  for(let i=1;i<play.throws.length;i++)assert.ok(play.throws[i].start>=play.throws[i-1].start+play.throws[i-1].duration);
  const final=frameAt(play,play.duration);frameAt(play,0);assert.deepEqual(frameAt(play,play.duration),final);
  for(const [actor,segments] of Object.entries(b.movements)){if(!play.tracks.some(t=>t.id===actor&&t.automatic))assert.deepEqual(final.positions[actor],segments.at(-1).path.at(-1));}
  for(const track of play.tracks)assert.ok(Number.isFinite(track.start)&&track.duration>=0);
  if(spec.id==='R3')assert.ok(play.tracks.find(t=>t.id==='third'&&t.automatic).start>=play.fieldingTime);
  if(spec.id==='R4')assert.ok(play.pitchStart>=play.tracks.find(t=>t.id==='SS').start+play.tracks.find(t=>t.id==='SS').duration);
  if(spec.id==='R5'){const early=play.tracks.find(t=>t.id==='first'&&!t.automatic);assert.equal(early.start,play.pitchStart);const auto=play.tracks.find(t=>t.id==='first'&&t.automatic);assert.ok(auto);}
  if(spec.id==='R7')assert.equal(b.battedBall,null);
 });
}
