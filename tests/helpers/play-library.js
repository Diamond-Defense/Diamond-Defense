import {expect} from '@playwright/test';
export async function openLibraryPlay(page,type,id,title,action='edit'){
 const library=page.getByRole('dialog');
 if(!await library.isVisible())await page.getByRole('button',{name:'← Back to Library',exact:true}).click();
 await expect(library).toBeVisible();await library.getByLabel('Search',{exact:true}).fill(title);const contentType=library.getByLabel('Content type');
 if(!await contentType.isVisible())await library.getByRole('button',{name:/^Filters/}).click();
 await contentType.selectOption(type);
 const card=library.locator(`article[data-content-id="${id}"]`);
 await card.getByRole('button',{name:action==='edit'?'Edit':`Present ${title}`,exact:true}).click();
 await expect(library).toHaveCount(0);
 await selectStage(page,'Details');
}

export async function boardAction(page,name){
 const button=page.getByRole('button',{name,exact:true});
 if(!await button.isVisible())await page.getByLabel('More actions',{exact:true}).click();
 await button.click();
}

export async function selectStage(page,name){
 const labels={'Starting situation':'Starting setup','Play timeline':'Build the play'};
 let label=labels[name]||name;
 const nav=page.getByRole('navigation',{name:'Editor stages'});
 if(label==='Review' && await nav.getByRole('button',{name:/Review & publish$/}).count())label='Review & publish';
 const stage=nav.getByRole('button',{name:new RegExp(`^\\d+ ${label}$`)});
 await stage.click();
 await expect(stage).toHaveAttribute('aria-current','step');
}

export async function selectBoardStep(page,name){
 if(name==='Starting alignment')return selectStage(page,'Starting setup');
 await selectStage(page,'Build the play');
 const list=page.getByRole('region',{name:'Play steps'});
 if(!await list.isVisible())await page.getByRole('button',{name:'← All steps',exact:true}).click();
 await list.getByRole('button').filter({has:page.locator('span').getByText(name,{exact:true})}).click();
 await expect(page.getByRole('heading',{name,exact:true,level:2})).toBeVisible();
 for(const summary of await page.getByText(/^Defense · /).all())if(await summary.evaluate(el=>!el.parentElement.open))await summary.click();
}

export async function addBoardStep(page, preset='Blank step') {
  await selectStage(page,'Play timeline');
  if(!await page.getByRole('region',{name:'Play steps'}).isVisible())await page.getByRole('button',{name:'← All steps',exact:true}).click();
  await page.getByRole('button',{name:'+ Add Step',exact:true}).click();
  await page.getByRole('group',{name:'Step presets',exact:true}).getByRole('button',{name:preset,exact:true}).click();
}

export async function openRunnerAdvances(page) {
  await openBattedBall(page,{outcomes:true});
}

export async function addBoardThrow(page, from, to) {
  await page.getByRole('button',{name:'Add throw',exact:true}).click();
  if(from) await page.getByRole('button',{name:`${from} token`,exact:true}).click();
  await page.getByRole('button',{name:`${to} token`,exact:true}).click();
}


export async function openBattedBall(page,{outcomes=false}={}){
  await selectStage(page,'Build the play');
  const list=page.getByRole('region',{name:'Play steps'});
  if(!await list.isVisible())await page.getByRole('button',{name:'← All steps',exact:true}).click();
  const step=list.locator('[data-hit-step="true"]');
  await step.click();
  const ball=page.getByRole('button',{name:'Edit batted ball action',exact:true});
  if(await ball.getAttribute('aria-expanded')!=='true')await ball.click();
  if(outcomes){
    await ball.click();
    const running=page.getByRole('button',{name:'Edit play outcomes',exact:true});
    if(await running.getAttribute('aria-expanded')!=='true')await running.click();
  }
}

export async function openDefense(page,cue='At contact'){
  if(!await page.getByRole('region',{name:cue,exact:true}).count()){
    const options=page.getByLabel('Step options',{exact:true});await options.click();await page.getByLabel('Organize actions',{exact:true}).selectOption('cue');await options.click();
  }
  const summary=page.getByRole('region',{name:cue,exact:true}).getByText(/^Defense · /);
  if(await summary.evaluate(el=>!el.parentElement.open))await summary.click();
}

export async function applyReviewedEdit(page){
 const dialog=page.getByRole('dialog',{name:'Review edit',exact:true});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Apply edit',exact:true})).toBeEnabled();
 await dialog.getByRole('button',{name:'Apply edit',exact:true}).click();
 await expect(dialog).toHaveCount(0);
}
