import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {importBoardFile,exportBoardFile} from '../src/lib/plays/board-transfer.js';
import {compilePlay,frameAt} from '../src/lib/plays/animation.js';
import {BASES_NATIVE as B} from '../src/lib/plays/field.js';
import {OUTCOME_MARGIN} from '../src/lib/plays/outcome-timing.js';
const names=['01-routine-groundout','02-lead-runner-throw-to-first','03-double-play','04-outfield-cutoff','05-catch-tag-up','06-adjustment-pitch-steal'];
const end=(p,id)=>Math.max(...p.tracks.filter(t=>t.id===id).map(t=>t.start+t.duration));
for(const [index,name] of names.entries())test(`review Board ${index+1}: portable, consistent playback and scenario semantics`,async()=>{
 const text=await readFile(new URL(`../docs/examples/phase4-review/${name}.board.json`,import.meta.url),'utf8'),b=importBoardFile(text),before=JSON.stringify(b),p=compilePlay(b,{coachBoard:true});
 assert.deepEqual(importBoardFile(exportBoardFile(b)),b);assert.equal(JSON.stringify(b),before);assert.deepEqual(p.timingWarnings,[]);assert.equal(p.fieldingWarning,'');assert.ok(p.duration>0&&p.duration/.25<15000);
 const last=p.throws.at(-1),receipt=last.start+last.duration,final=frameAt(p,p.duration);
 if(index===0){assert.deepEqual(b.playSeq,['SS','1B']);assert.ok(end(p,'batter')>=receipt+OUTCOME_MARGIN-1);assert.deepEqual(final.positions.batter,B.first);}
 if(index===1){const at=frameAt(p,p.fieldingTime).positions.first,d=Math.hypot(at.x-B.second.x,at.y-B.second.y);assert.ok(d>1&&d<120);const runs=p.tracks.filter(t=>t.id==='first');assert.ok(runs[1].start>=last.start);assert.equal(runs[1].start,runs[0].start+runs[0].duration);assert.deepEqual(final.positions.first,B.third);}
 if(index===2){assert.deepEqual(b.playSeq,['SS','2B','1B']);assert.ok(end(p,'first')>=p.throws[0].start+p.throws[0].duration+OUTCOME_MARGIN-1);assert.ok(end(p,'batter')>=receipt+OUTCOME_MARGIN-1);}
 if(index===3){assert.deepEqual(b.playSeq,['RF','1B','3B']);assert.ok(end(p,'first')<=receipt-OUTCOME_MARGIN+1);assert.deepEqual(final.positions.first,B.third);assert.deepEqual(final.positions.batter,B.first);}
 if(index===4){assert.ok(p.caught);assert.equal(frameAt(p,p.fieldingTime).fieldingLabel,'Caught');assert.ok(p.tracks.find(t=>t.id==='third').start>=p.fieldingTime);assert.ok(end(p,'third')<=receipt-OUTCOME_MARGIN+1);assert.deepEqual(final.positions.third,B.home);}
 if(index===5){assert.equal(b.battedBall,null);assert.ok(p.pitchStart>=p.tracks.find(t=>t.id==='SS'&&t.index===0).start+p.tracks.find(t=>t.id==='SS'&&t.index===0).duration);assert.ok(last.start>=p.pitchReceivedTime);assert.deepEqual(final.positions.batter,B.home);assert.ok(!p.events.some(e=>e.type==='contact'||e.type==='ball_fielded'));assert.ok(end(p,'first')<=receipt-OUTCOME_MARGIN+1);}
});
