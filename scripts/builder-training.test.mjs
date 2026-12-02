import {test} from 'node:test';import assert from 'node:assert/strict';
import {stealBoard,stealSituation} from './fixtures/expanded-training.mjs';
import {fromSituation,validateBoard} from '../src/lib/plays/board.js';
import {situationPlayIssues,situationDraft,trainingPlayIssues} from '../src/lib/plays/authoring.js';
import {compilePlay,frameAt,openingPlayback} from '../src/lib/plays/animation.js';
import {BASES_NATIVE} from '../src/lib/plays/field.js';
for(const out of [false,true])test(`no-contact ${out?'out':'safe'} preserves pitch, cues, at-bat and outcome timing`,()=>{
 const s=stealSituation(out),before=JSON.stringify(s),b=fromSituation(s),p=compilePlay(b);assert.deepEqual(situationPlayIssues(s),[]);assert.deepEqual(validateBoard(b),[]);
 assert.equal(s.playOutcome.batterResult,'at_bat');assert.equal(b.battedBall,null);assert.deepEqual(b.delivery,s.boardAnimation.delivery);assert.deepEqual(situationDraft(b,s).runnerOutcomes,s.runnerOutcomes);
 assert.ok(!p.events.some(e=>e.type==='contact'||e.type==='ball_fielded'));assert.ok(p.throws[0].start>=p.pitchReceivedTime);assert.deepEqual(p.timingWarnings,[]);
 const runner=p.tracks.filter(t=>t.id==='first').at(-1),receipt=p.throws[0].start+p.throws[0].duration;
 assert.ok(out?runner.start+runner.duration>receipt:runner.start+runner.duration<receipt);assert.deepEqual(frameAt(p,p.duration).positions.batter,BASES_NATIVE.home);assert.equal(JSON.stringify(s),before);
});
test('opening shows pitch and runner context without revealing defensive solution or relay answers',()=>{
 const p=compilePlay(fromSituation(stealSituation())),opening=openingPlayback(p);assert.equal(opening.throws.length,0);assert.ok(opening.tracks.every(t=>t.id==='first'));assert.ok(opening.duration>=p.pitchReceivedTime);assert.equal(frameAt(opening,opening.duration).fieldingLabel,'');assert.deepEqual(frameAt(opening,opening.duration).positions.SS,p.board.defenders.SS);
});
test('pickoff remains Board-only while pre-pitch movement is publishable',()=>{
 const b=stealBoard();b.steps.unshift({id:'step-pick',name:'Pickoff'});b.playSeq=['P','1B','P','C','SS'];b.throwSteps=['step-pick','step-pick','step-pick','step-throws'];assert.match(trainingPlayIssues(b).join(),/Board-only/);assert.deepEqual(validateBoard(b),[]);
});
test('no-contact publication rejects fabricated contact and batter movement',()=>{
 const s=stealSituation();s.boardAnimation.battedBall={type:'ground_ball',start:BASES_NATIVE.home,destination:BASES_NATIVE.second};assert.match(situationPlayIssues(s).map(i=>i.message).join(),/no-contact Situation/);
 const b=stealBoard();b.movements.batter=[{path:[BASES_NATIVE.home,BASES_NATIVE.first],start:{event:'pitch_started'},stepId:b.delivery.stepId}];assert.match(trainingPlayIssues(b).join(),/batter must remain/);
});
test('positioning-only no-contact training needs no invented throw or scoring checkpoint',()=>{
 const s=stealSituation();s.playSeq=[];s.boardAnimation.throwSteps=[];assert.deepEqual(situationPlayIssues(s),[]);const p=compilePlay(fromSituation(s));assert.equal(p.throws.length,0);assert.equal(p.board.battedBall,null);
});

test('no-contact automatic advancement starts on pitch delivery without inventing a batter route',()=>{
 const b=stealBoard();delete b.movements.first;const p=compilePlay(b),t=p.tracks.find(t=>t.id==='first'&&t.automatic);assert.ok(t);assert.equal(t.start,p.pitchStart);assert.deepEqual(t.path.at(-1),BASES_NATIVE.second);assert.ok(!p.tracks.some(t=>t.id==='batter'));
});

test('pitch step moves preserve the delivery reference; removing dependencies requires explicit repair',async()=>{
 const {planBoardEdit}=await import('../src/lib/plays/editing.js');const b=stealBoard();
 const moved=planBoardEdit(b,{kind:'deleteStep',id:b.delivery.stepId,mode:'move',targetId:'step-throws'});assert.equal(moved.board.delivery.stepId,'step-throws');assert.deepEqual(validateBoard(moved.board),[]);
 assert.throws(()=>planBoardEdit(b,{kind:'deleteStep',id:b.delivery.stepId,mode:'delete'}),/still need this pitch/);assert.equal(b.delivery.stepId,'step-pitch');
});
test('outcome schema expansion preserves current and historical rows and foreign keys',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const {readFileSync}=await import('node:fs');const db=new DatabaseSync(':memory:');
 db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE situations(key TEXT PRIMARY KEY,title TEXT,category TEXT,payload_json TEXT);CREATE TABLE situation_versions(situation_key TEXT,revision INTEGER,title TEXT,category TEXT,payload_json TEXT,PRIMARY KEY(situation_key,revision));`);
 const payload=JSON.stringify({hitType:'line',batterAdvance:1,runnersOn:{first:true}});db.prepare('INSERT INTO situations VALUES (?,?,?,?)').run('old','Old','Singles',payload);db.prepare('INSERT INTO situation_versions VALUES (?,?,?,?,?)').run('old',1,'Old','Singles',payload);
 db.exec(readFileSync(new URL('../migrations/0019_structured_situation_outcomes.sql',import.meta.url),'utf8'));
 const tables=['situation_play_outcomes','situation_runner_outcomes','situation_version_play_outcomes','situation_version_runner_outcomes'];const before=tables.map(t=>db.prepare(`SELECT * FROM ${t}`).all());db.exec(readFileSync(new URL('../migrations/0053_no_contact_training_outcomes.sql',import.meta.url),'utf8'));assert.deepEqual(tables.map(t=>db.prepare(`SELECT * FROM ${t}`).all()),before);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 db.exec("UPDATE situation_play_outcomes SET play_result='stolen_base',batter_result='at_bat'");assert.throws(()=>db.exec("UPDATE situation_play_outcomes SET batter_result='invented'"));db.exec("DELETE FROM situations WHERE key='old'");assert.equal(db.prepare('SELECT COUNT(*) AS n FROM situation_runner_outcomes').get().n,0);db.close();
});

test('consecutive secondary throwing remains optional in no-contact training',()=>{
 const s=stealSituation();s.playSeq2=['SS','2B','C'];s.boardAnimation.throwSteps.push('step-throws','step-throws');assert.deepEqual(situationPlayIssues(s),[]);const p=compilePlay(fromSituation(s));assert.deepEqual(p.throws.map(t=>[t.fromId,t.toId]),[['C','SS'],['SS','2B'],['2B','C']]);assert.ok(p.throws[1].start>=p.throws[0].start+p.throws[0].duration);assert.deepEqual(situationDraft(fromSituation(s),s).playSeq2,s.playSeq2);
});
