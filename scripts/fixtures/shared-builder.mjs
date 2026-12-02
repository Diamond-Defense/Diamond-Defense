// Current-model examples plus semantic expectations; not new schema or production seed data.
import {newBoard,clone} from '../../src/lib/plays/board.js';
import {BASES_NATIVE} from '../../src/lib/plays/field.js';
export const referenceCases=[
 {id:'R1',name:'Groundout',capability:'existing',sequence:['SS','1B'],fielder:'SS',type:'ground_ball',batter:'out',runners:{},result:'groundout',outs:1},
 {id:'R2',name:'LF cutoff',capability:'existing',sequence:['LF','SS','2B'],fielder:'LF',type:'line_drive',batter:'first',runners:{},result:'single',outs:0},
 {id:'R3',name:'Catch and tag-up',capability:'existing',sequence:['CF','C'],fielder:'CF',type:'fly_ball',batter:'out',runners:{third:'home'},result:'sacrifice_fly',outs:1},
 {id:'R4',name:'Adjustment then groundout',capability:'board-only',sequence:['SS','1B'],fielder:'SS',type:'ground_ball',batter:'out',runners:{first:'second'},result:'groundout',outs:1},
 {id:'R5',name:'Break then RF cutoff',capability:'board-only',sequence:['RF','1B','3B'],fielder:'RF',type:'line_drive',batter:'first',runners:{first:'third'},result:'single',outs:0},
 {id:'R6',name:'No-contact steal',capability:'expanded',sequence:['C','SS'],batter:'at_bat',runners:{first:'second'},outs:0,reason:'Expanded training supported in Phase 6.'},
 {id:'R7',name:'Board pickoff/rundown',capability:'board-only',sequence:['P','1B','SS','1B'],runners:{first:'hold'}}
];
export function referenceBoard(spec){
 if(spec.capability==='pending')throw new Error(`${spec.id}: ${spec.reason}`);
 const b=newBoard();b.title=`Builder reference ${spec.id}: ${spec.name}`;b.playSeq=[...spec.sequence];
 for(const base of Object.keys(spec.runners))b.runners[base]=clone(BASES_NATIVE[base]);
 if(spec.fielder){
  const destination=clone(b.defenders[spec.fielder]);
  b.battedBall={type:spec.type,start:clone(BASES_NATIVE.home),destination,fielder:spec.fielder,fielding:spec.id==='R3'?'caught':'ground'};
  b.running={result:spec.batter==='out'?'out':'single',destinations:{batter:spec.batter,...spec.runners},...(spec.id==='R3'?{taggedUp:{third:true}}:{})};
 }
 if(spec.id==='R4')b.movements.SS=[{path:[clone(b.defenders.SS),{x:1250,y:900}],start:{event:'pre_pitch'}}];
 if(spec.id==='R5')b.movements.first=[{path:[clone(b.runners.first),{x:2050,y:1200}],start:{event:'pitch_started'}}];
 if(spec.id==='R6'){b.playbackPolicy='events-v1';b.delivery={durationMs:500,stepId:'step-pitch'};b.steps=[{id:'step-pitch',name:'Pitch'},{id:'step-throw',name:'Catcher throw'}];b.throwSteps=['step-throw'];b.running.destinations={batter:'hold',first:'second'};b.defenders.SS=clone(BASES_NATIVE.second);b.movements.first=[{path:[clone(BASES_NATIVE.first),clone(BASES_NATIVE.second)],stepId:'step-pitch',start:{event:'pitch_started'}}];}
 if(spec.id==='R7'){
  b.steps=[{id:'step-pickoff',name:'Pickoff'},{id:'step-rundown',name:'Rundown'}];b.throwSteps=['step-pickoff','step-rundown','step-rundown'];
  b.movements.first=[{path:[clone(b.runners.first),{x:2000,y:1150}],stepId:'step-pickoff',start:{event:'step'}},{path:[{x:2000,y:1150},clone(b.runners.first)],stepId:'step-rundown',start:{event:'throw_received',throwIndex:1}}];
 }
 return b;
}
