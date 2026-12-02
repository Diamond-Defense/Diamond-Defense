import {test,expect} from '@playwright/test';
import {newBoard,clone} from '../src/lib/plays/board.js';
import {openLibraryPlay,selectBoardStep,applyReviewedEdit,selectStage,openBattedBall} from './helpers/play-library.js';
async function load(page,baseURL,{runner=false}={}){
 const headers={Origin:new URL(baseURL).origin};await page.request.post('/api/auth/login',{headers,data:{role:'admin',password:'password'}});
 const board=newBoard();board.title=`Phase3 ${Date.now()}`;
 board.battedBall={type:'ground_ball',start:clone(board.runners.batter),destination:clone(board.defenders.SS),fielder:'SS',stepId:'contact'};
 board.steps=[{id:'contact',name:'Contact'},{id:'step-cover',name:'Cover'},{id:'step-relay',name:'Relay'}];board.playSeq=['SS','2B','1B'];board.throwSteps=['step-relay','step-relay'];
 board.movements.SS=[{path:[clone(board.defenders.SS),{x:1250,y:935}],stepId:'step-cover',start:{event:'step'}}];
 board.movements.C=[{path:[clone(board.defenders.C),{x:1600,y:1800}],stepId:'step-relay',start:{event:'throw_received',throwIndex:2}}];
 if(runner){
  board.runners.first={x:2170,y:1304};board.running.destinations.first='third';
  board.steps.unshift({id:'pre_pitch',name:'Before the pitch'});
  board.movements.first=[{path:[clone(board.runners.first),{x:2100,y:1250}],stepId:'pre_pitch',start:{event:'pre_pitch'}},{path:[{x:2100,y:1250},{x:1700,y:1000}],stepId:'contact',start:{event:'contact'}}];
 }
 const r=await page.request.post('/api/boards',{headers,data:{board}});expect(r.status(),await r.text()).toBe(201);const record=await r.json();
 await page.goto('/coach-board?edit=1');await openLibraryPlay(page,'board',record.id,board.title);
 return {board:await saved(page,record.id),record};
}
async function saved(page,id){await page.getByRole('button',{name:'Save Board',exact:true}).click();await expect(page.locator('.board-message')).toHaveText('Board saved.');return (await (await page.request.get('/api/boards')).json()).find(r=>r.id===id).board;}
async function deleteCurrentStep(page){await page.getByLabel('Step options',{exact:true}).click();await page.getByRole('button',{name:'Delete Step',exact:true}).click();}
test('step removal can be cancelled, explicitly move all actions, and undo/redo after reopening',async({page,baseURL})=>{
 const {board,record}=await load(page,baseURL);await selectBoardStep(page,'Cover');await deleteCurrentStep(page);
 const dialog=page.getByRole('dialog',{name:'Review edit'});await expect(dialog.getByLabel('Step actions')).toHaveValue('move');
 await dialog.getByRole('button',{name:'Cancel edit'}).click();expect(await saved(page,record.id)).toEqual(board);
 await selectBoardStep(page,'Cover');await deleteCurrentStep(page);await dialog.getByLabel('Destination step').selectOption('contact');await applyReviewedEdit(page);
 let next=await saved(page,record.id);expect(next.steps.map(s=>s.id)).not.toContain('step-cover');expect(next.movements.SS[0].stepId).toBe('contact');expect(next.playSeq).toEqual(board.playSeq);
 await page.getByRole('button',{name:'Undo',exact:true}).click();expect(await saved(page,record.id)).toEqual(board);
 await page.getByRole('button',{name:'Redo',exact:true}).click();next=await saved(page,record.id);expect(next.movements.SS[0].stepId).toBe('contact');
 await page.reload();await openLibraryPlay(page,'board',record.id,board.title);await selectBoardStep(page,'Contact');await expect(page.getByRole('button',{name:'SS · Movement 1',exact:true})).toBeVisible();
});
test('throw deletion explains cue repairs, cancellation preserves values, and accepted repairs survive storage',async({page,baseURL})=>{
 const {board,record}=await load(page,baseURL);await selectBoardStep(page,'Relay');await page.getByRole('button',{name:'2B → 1B',exact:true}).click();await page.getByRole('button',{name:'Delete throw',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Review edit'});await expect(dialog).toContainText('C movement 1');
 await dialog.getByLabel('Movements tied to deleted throws').selectOption('ball_fielded');await expect(dialog).toContainText('C movement 1');
 await dialog.getByRole('button',{name:'Cancel edit'}).click();expect(await saved(page,record.id)).toEqual(board);
 await selectBoardStep(page,'Relay');await page.getByRole('button',{name:'2B → 1B',exact:true}).click();await page.getByRole('button',{name:'Delete throw',exact:true}).click();await dialog.getByLabel('Movements tied to deleted throws').selectOption('ball_fielded');await applyReviewedEdit(page);
 const next=await saved(page,record.id);expect(next.playSeq).toEqual(['SS','2B']);expect(next.movements.C[0].start).toEqual({event:'ball_fielded'});expect(next.movements.SS).toEqual(board.movements.SS);
 await page.getByRole('button',{name:'Undo',exact:true}).click();expect(await saved(page,record.id)).toEqual(board);
});
test('deleting the hit is blocked while other steps need it; deleting a cover step removes only its actions',async({page,baseURL})=>{
 const {board,record}=await load(page,baseURL);await selectBoardStep(page,'Contact');await deleteCurrentStep(page);
 const dialog=page.getByRole('dialog',{name:'Review edit'});await dialog.getByLabel('Step actions').selectOption('delete');await expect(dialog.getByRole('alert')).toContainText('still need this batted ball');await expect(dialog.getByRole('button',{name:'Apply edit'})).toBeDisabled();await dialog.getByRole('button',{name:'Cancel edit'}).click();
 expect(await saved(page,record.id)).toEqual(board);
 await selectBoardStep(page,'Cover');await deleteCurrentStep(page);await dialog.getByLabel('Step actions').selectOption('delete');await applyReviewedEdit(page);
 const next=await saved(page,record.id);expect(next.movements.SS).toBeUndefined();expect(next.movements.C).toEqual(board.movements.C);expect(next.battedBall).toEqual(board.battedBall);expect(next.playSeq).toEqual(board.playSeq);
});

test('automatic running and runner removal explain route loss and can be cancelled or undone',async({page,baseURL})=>{
 const {board,record}=await load(page,baseURL,{runner:true});
 await openBattedBall(page,{outcomes:true});await page.getByRole('button',{name:'Use automatic running for first',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Review edit'});await expect(dialog).toContainText('Keep pre-pitch/during-pitch routes');
 await dialog.getByRole('button',{name:'Cancel edit'}).click();expect(await saved(page,record.id)).toEqual(board);
 await openBattedBall(page,{outcomes:true});await page.getByRole('button',{name:'Use automatic running for first',exact:true}).click();await applyReviewedEdit(page);
 let next=await saved(page,record.id);expect(next.movements.first).toEqual([board.movements.first[0]]);expect(next.running.destinations.first).toBe('third');
 await page.getByRole('button',{name:'Undo',exact:true}).click();expect(await saved(page,record.id)).toEqual(board);
 await selectStage(page,'Starting setup');await page.getByRole('checkbox',{name:'first',exact:true}).click();await expect(dialog).toContainText('its routes and running settings');await dialog.getByRole('button',{name:'Cancel edit'}).click();await expect(page.getByRole('checkbox',{name:'first',exact:true})).toBeChecked();expect(await saved(page,record.id)).toEqual(board);
 await page.getByRole('checkbox',{name:'first',exact:true}).click();await applyReviewedEdit(page);next=await saved(page,record.id);expect(next.runners.first).toBeUndefined();expect(next.movements.first).toBeUndefined();expect(next.running.destinations.first).toBeUndefined();expect(next.movements.SS).toEqual(board.movements.SS);
 await page.getByRole('button',{name:'Undo',exact:true}).click();expect(await saved(page,record.id)).toEqual(board);
});
