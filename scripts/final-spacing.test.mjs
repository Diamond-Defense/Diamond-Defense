import {test} from 'node:test';import assert from 'node:assert/strict';
import {compilePlay,frameAt,createPlayback,openingPlayback} from '../src/lib/plays/animation.js';
import {displayPlaybackPositions,tokenMetrics} from '../src/lib/plays/token-presentation.js';
import {stealBoard} from './fixtures/expanded-training.mjs';
const metrics=tokenMetrics(1600,1066);
test('raw token positions persist through full play and hold, then only overlapping chips separate',()=>{
 const b=stealBoard(),before=JSON.stringify(b),p=compilePlay(b);let now=0,next,frame,done=0;
 const c=createPlayback(p,f=>frame=f,()=>{},{finalSpacing:true,now:()=>now,requestFrame:fn=>{next=fn;return 1;},cancelFrame:()=>next=null,onComplete:()=>done++});
 c.play();for(const time of [100,p.duration-1,p.duration,p.duration+249]){now=time;next(now);assert.equal(frame.spacingProgress,0);assert.deepEqual(displayPlaybackPositions(frame.positions,metrics,frame.spacingProgress),frameAt(p,Math.min(time,p.duration)).positions);assert.equal(done,0);}
 now=p.duration+350;next(now);assert.ok(frame.spacingProgress>0&&frame.spacingProgress<1);now=p.duration+450;next(now);assert.equal(done,1);const raw=frame.positions,shown=displayPlaybackPositions(raw,metrics,frame.spacingProgress);assert.ok(shown.SS.y<raw.SS.y);assert.ok(shown.first.y>raw.first.y);assert.deepEqual(shown.LF,raw.LF);assert.equal(JSON.stringify(b),before);
 c.restart();assert.equal(frame.time,0);assert.equal(frame.spacingProgress,0);assert.deepEqual(frame.positions,frameAt(p,0).positions);c.dispose();
});
test('pausing midway, stepping and replaying do not leave final offsets on running chips',()=>{
 const p=compilePlay(stealBoard());let now=0,next,f;const c=createPlayback(p,x=>f=x,()=>{},{finalSpacing:true,now:()=>now,requestFrame:fn=>{next=fn;return 1;},cancelFrame:()=>next=null});c.play();now=500;next(now);c.pause();assert.equal(f.spacingProgress,0);c.seek(p.duration);assert.equal(f.spacingProgress,1);c.restart();assert.equal(f.spacingProgress,0);c.play();assert.equal(f.time,0);c.dispose();
});
test('reduced motion gets the final diagram immediately; opening previews never space chips',()=>{
 const p=compilePlay(stealBoard());let f;createPlayback(p,x=>f=x,()=>{},{finalSpacing:true,reducedMotion:true}).play();assert.equal(f.spacingProgress,1);createPlayback(openingPlayback(p),x=>f=x,()=>{},{finalSpacing:true,reducedMotion:true}).play();assert.equal(f.spacingProgress,0);
});
