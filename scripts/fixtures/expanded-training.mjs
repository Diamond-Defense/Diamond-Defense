import {readFileSync} from 'node:fs';
import {importBoardFile} from '../../src/lib/plays/board-transfer.js';
import {toSituation} from '../../src/lib/plays/board.js';
export function stealBoard(out=false){
 const b=importBoardFile(readFileSync(new URL('../../docs/examples/phase4-review/06-adjustment-pitch-steal.board.json',import.meta.url),'utf8'));
 b.title=`Phase 6 — ${out?'Caught stealing':'Steal safe'}`;
 b.running.destinations.batter='hold';b.running.destinations.first=out?'out':'second';return b;
}
export function stealSituation(out=false){
 return toSituation(stealBoard(out),{playOutcome:{result:out?'caught_stealing':'stolen_base',batterResult:'at_bat',outsRecorded:out?1:0,reviewStatus:'ready'},runnerOutcomes:[{startingBase:'first',result:out?'out':'second',taggedUp:false,...(out?{outType:'tag',outOrder:1}:{})}]});
}
