import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {importBoardFile} from '../src/lib/plays/board-transfer.js';
import {compilePlay,frameAt} from '../src/lib/plays/animation.js';
import {selectStage,boardAction} from './helpers/play-library.js';
const names=['01-routine-groundout','02-lead-runner-throw-to-first','03-double-play','04-outfield-cutoff','05-catch-tag-up','06-adjustment-pitch-steal'];
for(const name of names)test(`review file ${name} imports, previews, edits, saves privately and exports actions intact`,async({page,baseURL})=>{
 const headers={Origin:new URL(baseURL).origin};await page.request.post('/api/auth/login',{headers,data:{role:'admin',password:'password'}});
 const text=readFileSync(new URL(`../docs/examples/phase4-review/${name}.board.json`,import.meta.url),'utf8'),original=importBoardFile(text),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const writes=[];page.on('request',r=>{if(r.method()!=='GET'&&/\/api\/(boards|situations)(?:\/|$)/.test(new URL(r.url()).pathname))writes.push(r.url());});
 await page.goto('/coach-board');const library=page.getByRole('dialog');await expect(library).toBeVisible();await library.getByLabel('Import Board JSON file',{exact:true}).setInputFiles({name:`${name}.board.json`,mimeType:'application/json',buffer:Buffer.from(text)});await expect(library).toHaveCount(0);expect(writes).toEqual([]);
 await selectStage(page,'Details');await expect(page.getByLabel('Board name')).toHaveValue(original.title);await page.getByLabel('Board name').fill(`${original.title} — coach review`);
 await selectStage(page,'Build the play');const p=compilePlay(original,{coachBoard:true});await page.clock.install();await page.getByRole('button',{name:'Preview',exact:true}).click();await page.clock.runFor(p.duration/.25+600);await expect(page.getByRole('button',{name:'Preview',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Save Board',exact:true}).click();await expect(page.locator('.board-message')).toHaveText('Board saved.');expect(writes.length).toBe(1);expect(writes[0]).toContain('/api/boards');
 const downloadEvent=page.waitForEvent('download');await boardAction(page,'Export Board');const download=await downloadEvent,exported=importBoardFile(readFileSync(await download.path(),'utf8'));
 expect(exported.title).toBe(`${original.title} — coach review`);expect(exported.movements).toEqual(original.movements);expect(exported.playSeq).toEqual(original.playSeq);expect(exported.battedBall).toEqual(original.battedBall);expect(exported.delivery).toEqual(original.delivery);expect(exported.playbackPolicy).toBe('events-v1');
 for(const [actor,destination] of Object.entries(original.running.destinations))expect(exported.running.destinations[actor]).toBe(destination);
 const after=compilePlay(exported,{coachBoard:true});expect(after.timingWarnings).toEqual([]);expect(frameAt(after,after.duration).positions).toEqual(frameAt(p,p.duration).positions);expect(errors).toEqual([]);
});
