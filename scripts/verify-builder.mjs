import {spawnSync} from 'node:child_process';
import {writeFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),phase=args[0]||'2',browser=args.includes('--browser');
if(!['1','2','3','4','5','6','7','all'].includes(phase)||args.slice(1).some(a=>a!=='--browser')){console.error('Usage: node scripts/verify-builder.mjs 1..7|all [--browser]');process.exit(2);}
if(process.env.BASE_URL){console.error('Refused: unset BASE_URL. Builder verification only uses the managed isolated local test server.');process.exit(2);}
if(!['1','2','3','4','5','6','all'].includes(phase)){console.error(`Phase ${phase}: NOT IMPLEMENTED. No completion claim or checks run.`);process.exit(2);}
const report={phase,date:new Date().toISOString(),checks:[],manualReview:'not run',pending:['Phase 7 coach acceptance and release checks']};
function run(name,cmd,argv){
 const result=spawnSync(cmd,argv,{cwd:root,stdio:'inherit',env:{...process.env,BASE_URL:''}});
 report.checks.push({name,status:result.status===0?'passed':'failed',exitCode:result.status,error:result.error?.message});
 return result.status===0;
}
console.log('Phase 1: specification available in docs/shared-builder-plan.md; coach review is recorded there, not inferred from tests.');
if(phase!=='1'){
 run('Reference fixtures',process.execPath,['--test','scripts/shared-builder.test.mjs']);
 run('Existing model baseline',process.execPath,['--test','scripts/coach-board.test.mjs','scripts/play-animation.test.mjs','scripts/board-running.test.mjs','scripts/board-pitch.test.mjs','scripts/board-refinements.test.mjs','scripts/situation-authoring.test.mjs','scripts/board-transfer.test.mjs','scripts/verify-builder.test.mjs']);
 if(['3','4','5','6','all'].includes(phase))run('Phase 3 edit preservation',process.execPath,['--test','scripts/builder-editing.test.mjs']);
 if(['4','5','6','all'].includes(phase))run('Phase 4 shared playback',process.execPath,['--test','scripts/builder-playback.test.mjs','scripts/builder-review-boards.test.mjs','scripts/builder-timing-stress.test.mjs','scripts/final-spacing.test.mjs','scripts/runner-outcomes.test.mjs']);
 if(['6','all'].includes(phase))run('Phase 6 expanded training',process.execPath,['--test','scripts/builder-training.test.mjs']);
 if(browser)run('Existing browser baseline','npx',['--no-install','playwright','test','tests/coach-board.spec.js','tests/board-refinements.spec.js','tests/board-transfer.spec.js','tests/situation-authoring.spec.js',...(['3','4','5','6','all'].includes(phase)?['tests/builder-editing.spec.js']:[]),...(['4','5','6','all'].includes(phase)?['tests/builder-playback.spec.js','tests/builder-review-boards.spec.js','tests/builder-timing-stress.spec.js','tests/final-spacing.spec.js','tests/runner-outcomes.spec.js']:[]),...(['5','6','all'].includes(phase)?['tests/builder-workflow.spec.js','tests/preview-interaction.spec.js']:[]),...(['6','all'].includes(phase)?['tests/builder-training.spec.js']:[])]);
 else report.checks.push({name:'Browser/API baseline',status:'not run',reason:'Explicit --browser required; starts local test server and resets .wrangler/test-state.'});
}
report.status=report.checks.some(c=>c.status==='failed')?'failed':phase==='all'?'incomplete':'completed available checks';
const dir=mkdtempSync(join(tmpdir(),'diamond-builder-verification-')),path=join(dir,'report.json');writeFileSync(path,JSON.stringify(report,null,2)+'\n');
console.log(`\nVerification: ${report.status}. Report: ${path}`);
console.log('Manual sign-off is separate. Pending capabilities are NOT verified by the baseline.');
process.exitCode=report.status==='failed'?1:report.status==='incomplete'?2:0;
