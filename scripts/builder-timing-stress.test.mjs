import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {importBoardFile,exportBoardFile} from '../src/lib/plays/board-transfer.js';import {compilePlay,frameAt} from '../src/lib/plays/animation.js';import {BASES_NATIVE as B} from '../src/lib/plays/field.js';
const root=new URL('../docs/examples/timing-stress/',import.meta.url),manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
for(const [i,item] of manifest.entries())test(`timing stress ${i+7}: ${item.expectedConflict?'expected conflict':'valid automatic defaults'}`,async()=>{
 const b=importBoardFile(await readFile(new URL(item.file,root),'utf8')),before=JSON.stringify(b),p=compilePlay(b,{coachBoard:true});assert.equal(JSON.stringify(b),before);assert.deepEqual(importBoardFile(exportBoardFile(b)),b);assert.equal(p.fieldingWarning,'');assert.ok(p.tracks.every(t=>Number.isFinite(t.duration)&&t.duration>=0));
 assert.ok(Object.values(b.movements).flat().every(m=>!Object.hasOwn(m,'durationMs')),'all travel durations must use current defaults');
 if(item.expectedConflict){assert.deepEqual(p.timingWarnings,item.warnings);if(i===6){b.movements.batter[0].start={event:'contact'};b.movements.batter[0].stepId='contact';}else b.movements.batter[0].path[1]={...B.first};assert.deepEqual(compilePlay(b,{coachBoard:true}).timingWarnings,[]);return;}
 assert.deepEqual(p.timingWarnings,[]);assert.ok(p.duration/.25<15000);for(const actor of Object.keys(b.movements)){const ts=p.tracks.filter(t=>t.id===actor);for(let n=1;n<ts.length;n++){assert.ok(ts[n].start>=ts[n-1].start+ts[n-1].duration);assert.deepEqual(ts[n].path[0],ts[n-1].path.at(-1));}}
 const f=frameAt(p,p.duration);
 if(i===0)assert.ok(p.tracks.find(t=>t.id==='RF').geometry.total>450);
 if(i===1){assert.equal(p.tracks.filter(t=>t.id==='SS').length,3);assert.deepEqual(f.positions.SS,b.battedBall.destination);}
 if(i===2){for(const actor of ['batter','first','second'])assert.ok(p.tracks.some(t=>t.id===actor));assert.deepEqual(f.positions.batter,B.second);assert.deepEqual(f.positions.first,B.third);assert.deepEqual(f.positions.second,B.home);}
 if(i===3){const ts=p.tracks.filter(t=>t.id==='2B');assert.equal(ts.length,3);assert.ok(ts[1].start>=p.throws[0].start);}
 if(i===4)assert.deepEqual(p.throws.map(t=>t.toId),['2B','1B','2B']);
 if(i===5){assert.ok(p.caught);for(const actor of ['second','third'])assert.ok(p.tracks.find(t=>t.id===actor).start>=p.fieldingTime);}
});

test('Timing 09 automatic two-base runners maintain a common pace after the batter safe correction',async()=>{
 const b=importBoardFile(await readFile(new URL('09-simultaneous-runners.board.json',root),'utf8')),before=JSON.stringify(b),p=compilePlay(b,{coachBoard:true});const runners=['batter','first','second'].map(id=>p.tracks.find(t=>t.id===id));const pace=runners[0].duration/runners[0].geometry.total;
 for(const t of runners){assert.ok(t.automatic);assert.equal(t.start,p.contactTime);assert.ok(Math.abs(t.duration/t.geometry.total-pace)<1e-8);}
 assert.ok(Math.max(...runners.map(t=>t.start+t.duration))-Math.min(...runners.map(t=>t.start+t.duration))<50);assert.deepEqual(p.timingWarnings,[]);assert.equal(JSON.stringify(b),before);
 const receipt=p.throws.at(-1).start+p.throws.at(-1).duration;assert.ok(runners[0].start+runners[0].duration<=receipt-124);
});
