import {BASES_NATIVE} from '../src/lib/plays/field.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newBoard,clone,validateBoard,fromSituation} from '../src/lib/plays/board.js';
import {compilePlay} from '../src/lib/plays/animation.js';
import {planBoardEdit} from '../src/lib/plays/editing.js';
import {emptyHistory,recordHistory,stepHistory} from '../src/lib/plays/history.js';
import {situationDraft,situationPlayIssues} from '../src/lib/plays/authoring.js';
function fixture(){
 const b=newBoard();b.title='Safe editing';b.battedBall={type:'ground_ball',start:clone(b.runners.batter),destination:clone(b.defenders.SS),fielder:'SS'};
 b.steps=[{id:'contact',name:'Contact'},{id:'step-cover',name:'Cover'},{id:'step-relay',name:'Relay'}];
 b.battedBall.stepId='contact';b.playSeq=['SS','2B','1B'];b.throwSteps=['step-relay','step-relay'];
 const middle={x:1300,y:950},end={x:1400,y:1000};
 b.movements.SS=[{path:[clone(b.defenders.SS),middle],stepId:'contact',start:{event:'contact'}},{path:[middle,end],stepId:'step-cover',start:{event:'previous_movement'}}];
 b.movements.C=[{path:[clone(b.defenders.C),{x:1600,y:1800}],stepId:'step-relay',start:{event:'throw_received',throwIndex:2}}];
 return b;
}
test('throw deletion previews reconnects and repairs only explicitly selected cues without mutating input',()=>{
 const b=fixture(),before=JSON.stringify(b);
 const plan=planBoardEdit(b,{kind:'deleteThrow',index:1,repairCue:'step'});
 assert.equal(JSON.stringify(b),before);assert.deepEqual(plan.board.playSeq,['SS','1B']);
 assert.equal(plan.board.movements.C[0].start.throwIndex,1);
 assert.match(plan.effects.join(' '),/Reconnect 2B → 1B as SS → 1B/);
 const referenced=planBoardEdit(b,{kind:'deleteThrow',index:2,repairCue:'ball_fielded'});
 assert.deepEqual(referenced.board.movements.C[0].start,{event:'ball_fielded'});
 assert.match(referenced.effects.join(' '),/replace deleted throw 2 cue/);
});
test('throw deletion across primary/secondary sequences retains later references and blocks self throws',()=>{
 const b=fixture();b.playSeq2=['1B','C'];b.throwSteps.push('step-relay');b.movements.C[0].start.throwIndex=3;
 const plan=planBoardEdit(b,{kind:'deleteThrow',index:2});assert.equal(plan.board.movements.C[0].start.throwIndex,2);assert.deepEqual(plan.board.playSeq2,['1B','C']);
 b.playSeq=['SS','2B','SS'];assert.throws(()=>planBoardEdit(b,{kind:'deleteThrow',index:1}),/same defender/);
});
test('moving all step actions is explicit and leaves no missing step references',()=>{
 const b=fixture();const plan=planBoardEdit(b,{kind:'deleteStep',id:'step-cover',mode:'move',targetId:'contact'});
 assert.equal(plan.board.movements.SS.length,2);assert.equal(plan.board.movements.SS[1].stepId,'contact');assert.deepEqual(validateBoard(plan.board),[]);
 const hit=planBoardEdit(b,{kind:'deleteStep',id:'contact',mode:'move',targetId:'step-cover'});assert.equal(hit.board.battedBall.stepId,'step-cover');assert.equal(hit.board.movements.SS[0].stepId,'step-cover');
 assert.throws(()=>planBoardEdit(b,{kind:'deleteStep',id:'contact',mode:'delete'}),/still need this batted ball/);
});
test('deleting step actions removes only that step and freezes an orphaned target without losing notes',()=>{
 const b=fixture(),targets={SS:{x:1400,y:1000,tol:132,notes:'Cover',follow:'step',followStep:'step-cover'}};
 const plan=planBoardEdit(b,{kind:'deleteStep',id:'step-cover',mode:'delete'},targets);
 assert.equal(plan.board.movements.SS.length,1);assert.deepEqual(plan.board.playSeq,b.playSeq);
 assert.deepEqual(plan.targets.SS,{x:1400,y:1000,tol:132,notes:'Cover'});assert.deepEqual(targets.SS.follow,'step');
 assert.doesNotThrow(()=>compilePlay(plan.board,{coachBoard:true}));
});
test('delete movement reconnects later curves and first remaining previous movement cue',()=>{
 const b=fixture();b.movements.SS[1].path.splice(1,0,{x:1350,y:930});
 const plan=planBoardEdit(b,{kind:'deleteMovement',actor:'SS',index:0});
 assert.deepEqual(plan.board.movements.SS[0].path,[b.defenders.SS,{x:1350,y:930},{x:1400,y:1000}]);
 assert.deepEqual(plan.board.movements.SS[0].start,{event:'step'});
});
test('redrawing an earlier route preserves later geometry and explicitly reports linked target changes',()=>{
 const b=fixture(),path=[b.defenders.SS,{x:1250,y:900}];
 const plan=planBoardEdit(b,{kind:'replaceMovement',actor:'SS',index:0,replaces:true,segment:{...b.movements.SS[0],path}}, {SS:{x:1300,y:950,tol:80,notes:'Keep',follow:'step',followStep:'contact'}});
 assert.deepEqual(plan.board.movements.SS[1].path,[path[1],b.movements.SS[1].path.at(-1)]);
 assert.equal(plan.targets.SS.y,900);assert.equal(plan.targets.SS.tol,80);assert.match(plan.effects.join(' '),/Later SS routes/);
});
test('automatic running keeps early lead and selected destination, removal clears only that runner',()=>{
 const b=fixture();b.runners.first={x:2170,y:1304};b.running.destinations={first:'third'};
 b.movements.first=[{path:[b.runners.first,{x:2100,y:1250}],start:{event:'pre_pitch'}},{path:[{x:2100,y:1250},{x:1700,y:1000}],start:{event:'contact'}}];
 const plan=planBoardEdit(b,{kind:'automaticRunning',actor:'first'});assert.equal(plan.board.movements.first.length,1);assert.equal(plan.board.running.destinations.first,'third');
 const removed=planBoardEdit(b,{kind:'removeRunner',actor:'first'});assert.equal(removed.board.runners.first,undefined);assert.equal(removed.board.running.destinations.first,undefined);assert.deepEqual(removed.board.movements.SS,b.movements.SS);
});
test('accepted plans round-trip and undo/redo atomically without touching source identity or outcomes',()=>{
 const b=fixture(),before=JSON.stringify(b),plan=planBoardEdit(b,{kind:'deleteMovement',actor:'SS',index:1});
 let history=recordHistory(recordHistory(emptyHistory(),before),JSON.stringify(plan.board));history=stepHistory(history,-1);assert.equal(history.entries[history.index],before);history=stepHistory(history,1);assert.deepEqual(JSON.parse(history.entries[history.index]),plan.board);
 const source={key:'edit-preservation',revision:4,title:b.title,desc:'Context',category:'Grounders',difficulty:'foundational',primaryCategory:'base-coverage',outs:0,runnersOn:{},starts:b.defenders,targets:Object.fromEntries(Object.entries(b.defenders).map(([id,p])=>[id,{...p,tol:65,notes:'Keep'}])),hit:b.battedBall.destination,hitType:'grounder',playSeq:b.playSeq,playSeq2:[],playOutcome:{result:'groundout',batterResult:'out',outsRecorded:1,reviewStatus:'ready'},runnerOutcomes:[]};
 const draft=situationDraft(plan.board,source);assert.equal(draft.key,source.key);assert.equal(draft.revision,4);assert.deepEqual(draft.playOutcome,source.playOutcome);assert.deepEqual(draft.targets,source.targets);assert.deepEqual(situationPlayIssues(draft),[]);assert.deepEqual(fromSituation(draft).movements.SS,plan.board.movements.SS);
});
test('deleting a throw-bearing step remaps surviving throw cues exactly once',()=>{
 const b=fixture();b.throwSteps=['step-cover','step-relay'];b.movements.C[0].start={event:'throw_received',throwIndex:2};
 const plan=planBoardEdit(b,{kind:'deleteStep',id:'step-cover',mode:'delete',repairCue:'contact'});
 assert.deepEqual(plan.board.playSeq,['SS','1B']);assert.equal(plan.board.movements.C[0].start.throwIndex,1);assert.deepEqual(validateBoard(plan.board),[]);
});
test('throw replacement and endpoint changes disclose the affected sequence and reject dependent replacement',()=>{
 const b=fixture();assert.throws(()=>planBoardEdit(b,{kind:'replaceThrows',sequence:['LF','SS'],stepId:'contact'}),/movement cues/);
 const edited=planBoardEdit(b,{kind:'editThrow',index:1,endpoint:'to',value:'3B'});assert.deepEqual(edited.board.playSeq,['SS','3B','1B']);assert.match(edited.effects.join(' '),/Change throw 2: 2B → 1B becomes 3B → 1B/);
 delete b.movements.C;const plan=planBoardEdit(b,{kind:'replaceThrows',sequence:['LF','SS','2B'],stepId:'contact'});assert.deepEqual(plan.board.playSeq2,[]);assert.deepEqual(plan.board.throwSteps,['contact','contact']);
});
test('a new route on a generated legacy step gets explicit valid membership',()=>{
 const b=newBoard();b.battedBall={type:'ground_ball',start:b.runners.batter,destination:b.defenders.SS};
 const plan=planBoardEdit(b,{kind:'replaceMovement',actor:'SS',index:0,replaces:false,segment:{path:[b.defenders.SS,{x:1250,y:935}],stepId:'contact',start:{event:'contact'}}});
 assert.deepEqual(validateBoard(plan.board),[]);assert.equal(plan.board.steps[0].id,'contact');
});
test('manual review fixture imports without missing references and stays an independent private Board',async()=>{
 const {readFile}=await import('node:fs/promises');const {importBoardFile}=await import('../src/lib/plays/board-transfer.js');
 const b=importBoardFile(await readFile(new URL('../docs/examples/phase3-safe-editing.board.json',import.meta.url),'utf8'));
 assert.equal(b.sourceSituation,null);assert.deepEqual(b.playSeq,['SS','2B','1B']);assert.equal(b.movements.C[0].start.throwIndex,2);assert.equal(b.movements.first.length,2);assert.deepEqual(b.movements.first[1].path.slice(1),[BASES_NATIVE.second,BASES_NATIVE.third]);assert.deepEqual(b.runners.first,BASES_NATIVE.first);assert.equal(b.running.destinations.first,'third');assert.doesNotThrow(()=>compilePlay(b,{coachBoard:true}));
});
test('disabled scoring targets retain saved values but drop removed links',()=>{
 const b=fixture();const target={x:1100,y:700,tol:91,notes:'Disabled',enabled:false,follow:'step',followStep:'step-cover'};
 const plan=planBoardEdit(b,{kind:'deleteStep',id:'step-cover',mode:'delete'},{SS:target});
 assert.deepEqual(plan.targets.SS,{x:1100,y:700,tol:91,notes:'Disabled',enabled:false});assert.equal(target.followStep,'step-cover');
});
test('rejected edit leaves all authored data and target links untouched',()=>{
 const b=fixture(),before=JSON.stringify(b),targets={SS:{x:1400,y:1000,tol:65,follow:'step',followStep:'step-cover'}},saved=JSON.stringify(targets);
 assert.throws(()=>planBoardEdit(b,{kind:'deleteStep',id:'contact',mode:'delete'},targets),/still need/);assert.equal(JSON.stringify(b),before);assert.equal(JSON.stringify(targets),saved);
});
