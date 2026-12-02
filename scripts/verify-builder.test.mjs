import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const runner=fileURLToPath(new URL('./verify-builder.mjs',import.meta.url));
function invoke(args,env={}){return spawnSync(process.execPath,[runner,...args],{encoding:'utf8',env:{...process.env,BASE_URL:'',...env}});}
test('builder verification rejects external or reused server targets before running checks',()=>{
 for(const BASE_URL of ['https://preview.diamonddefence.app','http://localhost:8788']){
  const r=invoke(['2','--browser'],{BASE_URL});assert.equal(r.status,2);assert.match(r.stderr,/Refused/);assert.doesNotMatch(r.stdout,/Creating isolated|Reference fixtures/);
 }
});
test('unimplemented phases and unknown flags cannot report successful verification',()=>{
 for(const args of [['7'],['2','--remote'],['0']]){const r=invoke(args);assert.equal(r.status,2);assert.doesNotMatch(r.stdout,/Verification: completed/);}
});
