import {readFileSync} from 'node:fs';
import {test,expect} from '@playwright/test';
import {newBoard,clone,toSituation} from '../src/lib/plays/board.js';
import {BASES_NATIVE} from '../src/lib/plays/field.js';
import {compilePlay,frameAt} from '../src/lib/plays/animation.js';
import {openLibraryPlay,selectStage,selectBoardStep} from './helpers/play-library.js';
async function load(page,baseURL,{caught=false,legacy=false}={}){
 const headers={Origin:new URL(baseURL).origin};await page.request.post('/api/auth/login',{headers,data:{role:'admin',password:'password'}});
 const b=newBoard();b.title=`Phase4 ${Date.now()}`;if(!legacy)b.playbackPolicy='events-v1';
 const fielder=caught?'CF':'SS';b.battedBall={type:caught?'fly_ball':'ground_ball',fielding:caught?'caught':'ground',fielder,start:clone(BASES_NATIVE.home),destination:clone(b.defenders[fielder]),stepId:'contact'};
 b.steps=[{id:'contact',name:'Contact'},{id:'step-relay',name:'Relay'}];b.playSeq=caught?['CF','C']:['SS','1B'];b.throwSteps=['step-relay'];b.defenders['1B']=clone(BASES_NATIVE.first);
 b.running={result:caught?'out':'single',destinations:{batter:caught?'out':'first'}};
 if(!caught)b.movements.batter=[{path:[clone(BASES_NATIVE.home),clone(BASES_NATIVE.first)],durationMs:10000,start:{event:'contact'},stepId:'contact'}];
 const r=await page.request.post('/api/boards',{headers,data:{board:b}});expect(r.status(),await r.text()).toBe(201);const record=await r.json();await page.goto('/coach-board?edit=1');await openLibraryPlay(page,'board',record.id,b.title);return {board:b,record};
}
for(const caught of [false,true])test(`short ${caught?'Caught':'Fielded'} label avoids chips in builder and presentation`,async({page,baseURL})=>{
 const {board}=await load(page,baseURL,{caught});await selectStage(page,'Build the play');const p=compilePlay(board,{coachBoard:true});await page.clock.install();await page.getByRole('button',{name:'Preview',exact:true}).click();await page.clock.runFor(p.fieldingTime/.25+32);await page.getByRole('button',{name:'Pause',exact:true}).click();
 const label=page.locator('.board-fielding-outcome');await expect(label).toHaveText(caught?'Caught':'Fielded');
 const box=await label.boundingBox();for(const token of await page.locator('.board-token').all()){const chip=await token.boundingBox();expect(box.x+box.width<=chip.x||chip.x+chip.width<=box.x||box.y+box.height<=chip.y||chip.y+chip.height<=box.y).toBe(true);}
 await page.getByRole('button',{name:'Present',exact:true}).click();await page.getByRole('button',{name:'Play presentation',exact:true}).click();await page.clock.runFor(p.fieldingTime/.25+32);await page.getByRole('button',{name:'Pause presentation',exact:true}).click();await expect(page.locator('.board-fielding-outcome')).toHaveText(caught?'Caught':'Fielded');
});
test('automatic timing is runtime-only and survives save/reopen without rewriting custom durations',async({page,baseURL})=>{
 const {board,record}=await load(page,baseURL);await selectBoardStep(page,'Contact');await page.getByText('Batter & runner movements',{exact:true}).click();await page.getByRole('button',{name:'batter · Movement 1',exact:true}).click();await page.getByText('Timing options',{exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Duration at Normal speed (seconds)',exact:true})).toHaveValue('40');
 await page.getByRole('button',{name:'Save Board',exact:true}).click();await expect(page.locator('.board-message')).toHaveText('Board saved.');const stored=(await (await page.request.get('/api/boards')).json()).find(r=>r.id===record.id);expect(stored.board.movements.batter).toEqual(board.movements.batter);expect(stored.board.playbackPolicy).toBe('events-v1');
 await page.reload();await openLibraryPlay(page,'board',record.id,board.title);await selectStage(page,'Review');await expect(page.getByText(/^Shared event playback:/)).toBeVisible();
});
test('legacy playback upgrades explicitly and undo restores the old policy',async({page,baseURL})=>{
 const {board,record}=await load(page,baseURL,{legacy:true});await selectStage(page,'Review');await expect(page.getByText('This saved play retains its legacy step timing.')).toBeVisible();await page.getByRole('button',{name:'Use shared event playback',exact:true}).click();await expect(page.getByText(/^Shared event playback:/)).toBeVisible();await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(page.getByText('This saved play retains its legacy step timing.')).toBeVisible();
 await page.getByRole('button',{name:'Save Board',exact:true}).click();await expect(page.locator('.board-message')).toHaveText('Board saved.');const stored=(await (await page.request.get('/api/boards')).json()).find(r=>r.id===record.id);expect(stored.board.playbackPolicy).toBeUndefined();expect(stored.board.movements).toEqual(board.movements);
});
test('private no-contact delivery metadata saves and reloads without fabricating a batted ball',async({request,baseURL})=>{
 const headers={Origin:new URL(baseURL).origin};await request.post('/api/auth/login',{headers,data:{role:'admin',password:'password'}});const b=newBoard();b.title=`Delivery ${Date.now()}`;b.playbackPolicy='events-v1';b.delivery={durationMs:700,stepId:'step-pitch'};b.steps=[{id:'step-pitch',name:'Pitch'},{id:'step-throw',name:'Throw'}];b.playSeq=['C','SS'];b.throwSteps=['step-throw'];
 const r=await request.post('/api/boards',{headers,data:{board:b}});expect(r.status(),await r.text()).toBe(201);const saved=await r.json();const reopened=(await (await request.get('/api/boards')).json()).find(r=>r.id===saved.id);expect(reopened.board.delivery).toEqual(b.delivery);expect(reopened.board.battedBall).toBeNull();const p=compilePlay(reopened.board);expect(p.throws[0].start).toBeGreaterThanOrEqual(p.pitchReceivedTime);
});

test('player positioning hides fielding outcomes across resize and returns the unpublished draft intact',async({page,baseURL})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const {board}=await load(page,baseURL);const headers={Origin:new URL(baseURL).origin};
 const situation=toSituation(board,{desc:'Shared playback check',category:'Grounders',difficulty:'foundational',primaryCategory:'base-coverage',playOutcome:{result:'single',batterResult:'first',outsRecorded:0,reviewStatus:'ready'},runnerOutcomes:[]});
 situation.title=`Shared training ${Date.now()}`;situation.targets.LF.x-=180;
 const r=await page.request.post('/api/situations',{headers,data:situation});expect(r.status(),await r.text()).toBe(201);const {record}=await r.json();
 await openLibraryPlay(page,'situation',record.key,record.title);await selectStage(page,'Review');await page.getByRole('button',{name:'Preview as player',exact:true}).click();await page.waitForURL('**/');await page.waitForFunction(()=>!!window.__DIQ_READY__);await page.evaluate(()=>window.__DIQ_READY__);await expect(page.locator('body')).toHaveClass(/situation-player-preview/);await page.evaluate(()=>window.__DIQ_READY__);await expect(page.locator('#startBtn')).toBeVisible();await expect(page.locator('#startBtn')).toBeEnabled();await page.clock.install();await page.locator('#startBtn').click();await page.clock.runFor(3200);

 await expect(page.locator('.board-fielding-outcome,.fielding-outcome-status')).toHaveCount(0);await page.setViewportSize({width:1200,height:850});await page.clock.runFor(64);await expect(page.locator('.board-fielding-outcome,.fielding-outcome-status')).toHaveCount(0);
 for(let i=0;i<3;i++){if(await page.locator('#watchSolutionBtn').isVisible())break;await page.locator('#checkBtn').click();}
 await expect(page.locator('#watchSolutionBtn')).toBeVisible();await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#watchSolutionBtn').press('Enter');await expect(page.locator('#wrap')).toHaveAttribute('data-solution-state','ready');await expect(page.locator('.board-fielding-outcome,.fielding-outcome-status')).toHaveCount(0);
 await page.getByRole('button',{name:'Return to editor',exact:true}).click();await expect(page.getByRole('heading',{level:1})).toContainText(record.title);expect((await (await page.request.get('/api/situations')).json()).find(s=>s.key===record.key)).toEqual(record);expect(errors).toEqual([]);
});

test('coach example waits at second on the infield side until SS releases the throw to first',async({page,baseURL})=>{
 const headers={Origin:new URL(baseURL).origin};await page.request.post('/api/auth/login',{headers,data:{role:'admin',password:'password'}});
 const b=JSON.parse(readFileSync(new URL('../docs/examples/phase4-shared-playback.board.json',import.meta.url))).board;b.title+=` ${Date.now()}`;const r=await page.request.post('/api/boards',{headers,data:{board:b}});expect(r.status(),await r.text()).toBe(201);const saved=await r.json();
 await page.goto('/coach-board?edit=1');await openLibraryPlay(page,'board',saved.id,b.title);await selectStage(page,'Build the play');const p=compilePlay(b),leg=p.throws[0];await page.clock.install();await page.getByRole('button',{name:'Preview',exact:true}).click();const arrival=p.tracks.filter(t=>t.id==='first')[1];await page.clock.runFor(((arrival.start+arrival.duration+leg.start)/2)/.25);await page.getByRole('button',{name:'Pause',exact:true}).click();
 const runner=page.getByRole('button',{name:'first token',exact:true}),bag=page.getByRole('button',{name:'2B token',exact:true});const held=await runner.boundingBox(),defender=await bag.boundingBox();expect(held.y+held.height/2).toBeGreaterThan(defender.y+defender.height/2);expect(Math.abs(held.x+held.width/2-defender.x-defender.width/2)).toBeLessThan(2);const surface=await page.locator('.field-surface').boundingBox(),baseY=surface.y+BASES_NATIVE.second.y/2133*surface.height;const model=frameAt(p,(arrival.start+arrival.duration+leg.start)/2);for(const [box,id] of [[held,'first'],[defender,'2B']]){expect(Math.abs(box.x+box.width/2-(surface.x+model.positions[id].x/3200*surface.width))).toBeLessThan(2);expect(Math.abs(box.y+box.height/2-(surface.y+model.positions[id].y/2133*surface.height))).toBeLessThan(2);}
 await page.getByRole('button',{name:'Replay',exact:true}).click();await page.getByRole('button',{name:'Preview',exact:true}).click();await page.clock.runFor((leg.start+150)/.25);await page.getByRole('button',{name:'Pause',exact:true}).click();const advancing=await runner.boundingBox();expect(advancing.x).toBeLessThan(held.x);await expect(page.locator('.board-fielding-outcome')).toHaveCount(0);await page.getByRole('button',{name:'Replay',exact:true}).click();await page.getByRole('button',{name:'Preview',exact:true}).click();await page.clock.runFor(p.duration/.25+32);const ball=await page.locator('.board-ball').boundingBox(),receiver=await page.getByRole('button',{name:'1B token',exact:true}).boundingBox();expect(ball.x+ball.width/2).toBeLessThan(receiver.x+receiver.width/2);expect(ball.y+ball.height/2).toBeGreaterThan(receiver.y+receiver.height/2);expect(Math.hypot(ball.x+ball.width/2-receiver.x-receiver.width/2,ball.y+ball.height/2-receiver.y-receiver.height/2)-(ball.width+receiver.width)/2).toBeGreaterThan(4);
});
