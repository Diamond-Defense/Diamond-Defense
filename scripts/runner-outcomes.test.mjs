import {test} from 'node:test';import assert from 'node:assert/strict';
import {stealBoard} from './fixtures/expanded-training.mjs';import {compilePlay,frameAt,createPlayback} from '../src/lib/plays/animation.js';
import {referenceBoard,referenceCases} from './fixtures/shared-builder.mjs';import {runnerOutcomeSvg} from '../src/lib/plays/runner-outcomes.js';
for(const out of [false,true])test(`authored ${out?'out':'safe'} badge resolves at its cue, persists and clears on replay without mutation`,()=>{
 const b=stealBoard(out),before=JSON.stringify(b),p=compilePlay(b),cue=p.runnerOutcomeCues.first;
 assert.equal(cue.result,out?'out':'safe');assert.deepEqual(frameAt(p,0).runnerOutcomes,{});assert.equal(frameAt(p,cue.time-1).runnerOutcomes.first,undefined);assert.equal(frameAt(p,cue.time).runnerOutcomes.first,cue.result);assert.equal(frameAt(p,p.duration).runnerOutcomes.first,cue.result);assert.equal(frameAt(p,p.duration).runnerOutcomes.batter,undefined);
 if(out)assert.equal(cue.time,p.throws[0].start+p.throws[0].duration);else assert.equal(cue.time,Math.max(...p.tracks.filter(t=>t.id==='first').map(t=>t.start+t.duration)));
 let f;const c=createPlayback(p,x=>f=x,()=>{},{reducedMotion:true});c.play();assert.equal(f.runnerOutcomes.first,cue.result);c.restart();assert.deepEqual(f.runnerOutcomes,{});assert.equal(JSON.stringify(b),before);
});
test('batter caught out resolves at catch; held actors and unresolved timing do not get misleading badges',()=>{
 const b=referenceBoard(referenceCases.find(s=>s.id==='R3'));const p=compilePlay(b,{coachBoard:true});assert.equal(p.runnerOutcomeCues.batter.time,p.fieldingTime);assert.equal(frameAt(p,p.fieldingTime).runnerOutcomes.batter,'out');
 const held=stealBoard();held.running.destinations.first='hold';assert.equal(compilePlay(held).runnerOutcomeCues.first,undefined);assert.match(runnerOutcomeSvg('safe'),/lucide-check/);assert.match(runnerOutcomeSvg('out'),/lucide-x/);
});

test('contradictory safe timing is flagged for review instead of receiving an outcome badge',async()=>{
 const {readFileSync}=await import('node:fs');const {importBoardFile}=await import('../src/lib/plays/board-transfer.js');const b=importBoardFile(readFileSync(new URL('../docs/examples/timing-stress/13-conflict-late-safe-start.board.json',import.meta.url),'utf8'));const p=compilePlay(b);assert.ok(p.timingWarnings.length);assert.deepEqual(p.runnerOutcomeCues,{});assert.deepEqual(frameAt(p,p.duration).runnerOutcomes,{});
});
