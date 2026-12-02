<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import {runnerOutcomeSvg,runnerOutcomeLabel} from '$lib/plays/runner-outcomes.js';
  import {openingPlayback} from '$lib/plays/animation.js';
  import {trainingPlayIssues} from '$lib/plays/authoring.js';
  import {planBoardEdit} from '$lib/plays/editing.js';
  import {emptyHistory,recordHistory,stepHistory} from '$lib/plays/history.js';
  import {importBoardFile,exportBoardFile,boardFileName} from '$lib/plays/board-transfer.js';
  import { TEACHING_CATEGORIES, SITUATION_DIFFICULTIES } from '$lib/domain/situation-metadata';
  import { validateSituationOutcomes, recommendedSituationOutcomes, suggestedOutfieldPlan } from '$lib/domain/situation-outcomes';
  import { inferBallLocation, suggestSituationName, normalizeAudience } from '$lib/domain/situation-identity';
  import AppNavigation from '$lib/components/AppNavigation.svelte';
  import SituationSummary from '$lib/components/SituationSummary.svelte';
  import PlayLibrary from '$lib/components/PlayLibrary.svelte';
  import { copyLibraryPlay } from '$lib/plays/library.js';
  let libraryOpen=$state(false), libraryReturnToMain=$state(false);
  function closeLibrary(){libraryOpen=false;if(!presenting&&(!hasEditor||libraryReturnToMain)){leaving=true;window.location.assign('/');return;}requestAnimationFrame(()=>document.getElementById(presenting?'presentationLibrary':'browseLibrary')?.focus());}
  function browseLibrary(){
    if (data.designScope) {
      if (!allowReplace()) return;
      leaving = true;
      window.location.assign('/workspace/design?' + new URLSearchParams({ type: data.designScope.type, id: data.designScope.id }));
      return;
    }
    playback?.pause();libraryReturnToMain=false;libraryOpen=true;
  }
  import { asset } from '$app/paths';
  import { paintHitVisuals } from '$lib/plays/hit-visuals.js';
  import fieldImage from '$lib/assets/diamond-defense-soft-field.png';
  import { FIELDING_NUMBERS, tokenMetrics, createOffenseNumbers, displayPlaybackPositions, positionThrownBall } from '$lib/plays/token-presentation.js';
  import { BASES_NATIVE, IMG_W, IMG_H } from '$lib/plays/field.js';
  import { newBoard, clone, POSITIONS, BALL_TYPES, hitFielding, cleanPath, fromSituation, toSituation, upgradeBoard } from '$lib/plays/board.js';
  import {RUN_RESULTS,hasCustomRunning,runningDestination,useAutomaticRunning} from '$lib/plays/running.js';
  import { MAX_STEPS, playSteps, hitStep, isAuthoredStep, movementStep, stepMovementIndex, stepPositions, throwStep } from '$lib/plays/steps.js';
  import { throwLegs, MAX_SEGMENTS, segmentStart, reconcileSegments, eventOptions, conditionValue, parseCondition } from '$lib/plays/segments.js';
  import { consolidateSituationRelay, situationDraft, situationPlayIssues, writeHandoff, readHandoff, clearHandoff } from '$lib/plays/authoring.js';
  import { presentationStatus } from '$lib/plays/presentation.js';
  import {newDesignerBoard,applyMissingGroundDefaults,designerBaselineWarnings} from '$lib/plays/designer-defaults.js';
  import {TIMING_PROFILE,THROW_DISTANCE_TABLE,NORMAL_SECOND,suggestedTransferDuration} from '$lib/plays/timing.js';
  import {groundFieldingSuggestion,applyGroundFieldingSuggestion,timingReview,createTimingBaseline,compareTimingBaseline} from '$lib/plays/timing-review.js';
  import { compilePlay, hitFlightDuration, frameAt, traveledPath, createPlayback, TEACHING_PLAYBACK_RATE, movementDuration } from '$lib/plays/animation.js';
  let hitOverlay = $state();
  const presentationCorners=$derived.by(()=>{
    const width=metrics.width||800,height=metrics.height||width*IMG_H/IMG_W;
    const inset=Math.max(8,Math.min(16,width*.012));
    const summaryWidth=Math.min(280,width*.24),controlsWidth=Math.min(260,width*.24);
    // Conservative lower-corner boundary: y/H = .43 + 1.12*(x/W - .03).
    // Its top-right (or mirrored top-left) is the closest rectangle point to play.
    const clearHeight=cornerWidth=>Math.max(0,Math.floor(height-inset-(.43+1.12*((inset+cornerWidth)/width-.03))*height-16));
    return {inset,summaryWidth,controlsWidth,summaryHeight:clearHeight(summaryWidth),controlsHeight:clearHeight(controlsWidth)};
  });
  $effect(() => { if (hitOverlay) paintHitVisuals(hitOverlay, frame, board.battedBall?.type); });
  let {data} = $props();
  let hasEditor=$state(false);
  let board=$state(newDesignerBoard()), ballType=$state('ground_ball');
  let newHitResult=$state('');
  let stepId=$state(null), stepBall=$state(false), stepThrowFrom=$state(null), selectingThrow=$state(false);
  const steps=$derived(playSteps(board));
  const currentStep=$derived(steps.find(step=>step.id===stepId));
  const editingStep=$derived(!!currentStep);
  const alignment=$derived(!currentStep);
  let frame=$state(null), running=$state(false), message=$state(''), busy=$state(false);
  let boardId=$state(''), revision=$state(0);
  let field, tools, layout, playback;
  let moreMenu=$state(null);
  let publishNotice=$state(''),publishNoticeTimer;
  function showPublishNotice(text){clearTimeout(publishNoticeTimer);publishNotice=text;publishNoticeTimer=setTimeout(()=>publishNotice='',5000);}
  onDestroy(()=>clearTimeout(publishNoticeTimer));
  let movementEditor=$state(null), throwEditor=$state(null), ballEditor=$state(false), outcomesOpen=$state(false);
  let drag=$state(null), ballDrag=$state(null);
  let presentationControlsOpen=$state(false);
  function togglePresentationControls(){playback?.pause();presentationControlsOpen=!presentationControlsOpen;if(!presentationControlsOpen)requestAnimationFrame(()=>document.querySelector('.presentation-controls-toggle')?.focus());}
  let presenting=$state(false), presentationWidth=$state(800), presentationPlay=$state(null);
  let presentationOrigin=$state('board'), presentationReturn, previousOverflow='';
  let focusPlayers=$state([]), showTargets=$state(false), showMovementPaths=$state(false);
  const movementPaths=$derived.by(()=>{
    if(!presenting&&editingStep&&!savingSituation&&!frame){
      const routes=Object.entries(board.movements).flatMap(([id,segments])=>segments.flatMap((segment,index)=>
        movementStep(segment,index,steps)===stepId ? [{id,index,path:segment.path}] : []
      )).filter(route=>!focusPlayers.length||focusPlayers.includes(route.id));
      if(drag){const index=routes.findIndex(route=>route.id===drag.id&&route.index===drag.index);const active={id:drag.id,index:drag.index,path:cleanPath(drag.path)};if(index>=0)routes[index]=active;else routes.push(active);}
      return routes.filter(route=>route.path.length>1);
    }
    if(!showMovementPaths||!frame?.time)return [];try{const play=presenting?presentationPlay:compilePlay(board,{coachBoard:true});return play.tracks.filter(track=>POSITIONS.includes(track.id)&&(!focusPlayers.length||focusPlayers.includes(track.id))).map(track=>({id:track.id,index:track.index,path:traveledPath(track,frame.time)})).filter(route=>route.path.length>1);}catch{return [];}});
  const finalTargets=$derived.by(()=>{if(!showTargets)return [];try{const play=presenting?presentationPlay:compilePlay(board,{coachBoard:true});const final=frameAt(play,play.duration);return POSITIONS.filter(id=>!focusPlayers.length||focusPlayers.includes(id)).map(id=>[id,final.positions[id]]);}catch{return [];}});
  const teachingStatus=$derived(presentationStatus(presentationPlay,frame));
  function enterPresentation(origin='board'){
    try{
      presentationPlay=compilePlay(board,{coachBoard:true});
      presentationReturn={savingSituation};presentationOrigin=origin;
      stop();playback=createPlayback(presentationPlay,value=>frame=value,value=>running=value,{finalSpacing:true,rate:TEACHING_PLAYBACK_RATE,reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches});
      playback.setSpeed(Number(speed));playback.restart();presentationControlsOpen=false;presenting=true;
      previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
      requestAnimationFrame(()=>document.getElementById('presentationLibrary')?.focus());
      return true;
    }catch(e){message=e.message;return false;}
  }
  function exitPresentation(destination='editor'){
    stop();presenting=false;document.body.style.overflow=previousOverflow;
    savingSituation=presentationReturn?.savingSituation||false;
    if(destination==='library'){libraryReturnToMain=presentationOrigin==='library';libraryOpen=true;return;}
    if(presentationOrigin==='details'){
      selectEditorPanel('timeline');
      requestAnimationFrame(()=>document.querySelector('nav[aria-label="Editor tools"] button[aria-current="page"]')?.focus());
    }else requestAnimationFrame(()=>document.getElementById('presentBoard')?.focus());
  }
  function teach(action){if(presenting&&presentationControlsOpen)return;if(action==='toggle'){if(running)playback.pause();else playback.play();}else if(action==='previous')playback.step(-1);else if(action==='next')playback.step(1);else playback.restart();}



  const editorPanels=$derived([
    {id:'details',label:'Details',icon:'details'},
    {id:'setup',label:'Starting setup',icon:'setup'},
    {id:'timeline',label:'Build the play',icon:'timeline'},
    ...(trainingMode?[{id:'challenge',label:'Player challenge',icon:'challenge'}]:[]),
    {id:'review',label:trainingMode?'Review & publish':'Review',icon:'review'}
  ]);
  let timelineListOpen=$state(true), rememberedStep=$state(null);
  const stageIndex=$derived(editorPanels.findIndex(panel=>panel.id===editorPanel));
  let editorPanel=$state('timeline'), trainingDetails=$state(null), targetPosition=$state('P'), scoringOpen=$state(false);
  const trainingMode=$derived(linkedSituation!==null);
  const hasThrows=$derived(board.playSeq.length>0||board.playSeq2.length>0);
  function selectEditorPanel(panel){
    scoringOpen=false;
    editorPanel=panel;
    savingSituation=panel==='review';
    if(tools)tools.scrollTop=0;
    const resume=panel==='timeline'&&steps.some(step=>step.id===rememberedStep)?rememberedStep:null;
    selectStep(resume,pickupPreviewActive);
    timelineListOpen=!resume;
    if(panel==='challenge')scoringOpen=true;
  }
  function playerPreview(solution){
    try {
      stop();
      const draft=draftSituation();
      const preview=fromSituation(draft);
      if(!preview.battedBall&&!preview.delivery)throw new Error('Add contact or a pitch before previewing.');
      const full=compilePlay(preview,{showHitFlight:true});
      const play=solution?full:openingPlayback(full);
      const rate=solution||!preview.battedBall?TEACHING_PLAYBACK_RATE:play.ballDuration/(hitFlightDuration(preview.battedBall.type,true)/TEACHING_PLAYBACK_RATE);
      playback=createPlayback(play,value=>frame=value,value=>running=value,{finalSpacing:true,rate,reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches});
      playback.play();
    }catch(error){message=error.message;}
  }

  let savingSituation=$state(false), linkedSituation=$state(null), situationBaseline=$state(null), rationale=$state('');
  let cleanSnapshot=$state(''), pendingSituation=$state(false), leaving=false;
  function editorSnapshot(){return JSON.stringify({board,result,batterResult,outsRecorded,runnerResults,taggedUp,outDetails,confirmed,rationale,trainingDetails});}
  let history=$state(emptyHistory()),historyText=$state(false);
  $effect(()=>{
    if(!hasEditor||busy||drag||historyText)return;
    const next=recordHistory(history,editorSnapshot());if(next!==history)history=next;
  });
  function restoreSnapshot(snapshot){
    renameDraft=null;
    redrawArmed=false;
    stop();const value=JSON.parse(snapshot);board=value.board;result=value.result;batterResult=value.batterResult;
    outsRecorded=value.outsRecorded;runnerResults=value.runnerResults;taggedUp=value.taggedUp;outDetails=value.outDetails;confirmed=value.confirmed;rationale=value.rationale;trainingDetails=value.trainingDetails??null;
    ballType=board.battedBall?.type||'ground_ball';
    if(!playSteps(board).some(step=>step.id===stepId))stepId=null;
    if(movementEditor&&!board.movements[movementEditor.id]?.[movementEditor.index])movementEditor=null;
    if(throwEditor&&!throwLegs(board).some(leg=>leg.index===throwEditor))throwEditor=null;
    if(hitStep(board)!==stepId)ballEditor=false;
    stepBall=false;
    selectingThrow=false;
  }
  function undoEdit(direction){
    if(busy||drag||presenting)return;
    history=recordHistory(history,editorSnapshot());const next=stepHistory(history,direction);
    if(next===history)return;history=next;restoreSnapshot(history.entries[history.index]);message=direction<0?'Edit undone.':'Edit restored.';
  }
  function textEditing(event,active){if(event.target.matches('input:not([type]),input[type=text],textarea'))historyText=active;}
  const dirty=$derived(pendingSituation||!!cleanSnapshot&&editorSnapshot()!==cleanSnapshot);
  function allowReplace(){return !hasEditor||!dirty||window.confirm('Discard unsaved edits and open another Board or Situation?');}
  function newPlay(){
    if(!allowReplace())return false;
    libraryReturnToMain=false;hasEditor=true;
    restoreBoard({board:newDesignerBoard(),id:'',revision:0});
    selectEditorPanel('details');
    message='New Board. Name it, set the starting setup, then build the play.';
    return true;
  }
  function restoreSituation(situation, baseline=situation, reason='', panel='timeline'){
    suggestionKind='current';suggestionsOpen=false;
    linkedSituation=clone(situation);
    situationBaseline=clone(baseline);
    pendingSituation=!situation.revision||JSON.stringify(situation)!==JSON.stringify(baseline);
    rationale=reason;
    hydrate(consolidateSituationRelay(fromSituation(situation,{coachBoard:true})));
    boardId='';revision=0;
    const {desc,primaryCategory,difficulty,relatedCategories,targets,audience,seqNote,suggestedDivisions}=situation;
    trainingDetails=clone({desc,primaryCategory,difficulty,relatedCategories,targets,audience:audience||{},seqNote:seqNote||'',suggestedDivisions:suggestedDivisions||[]});
    syncPlayOutcome();
    if(!situation.revision)board.playbackPolicy='events-v1';
    selectEditorPanel(panel);
    cleanSnapshot=editorSnapshot();
    message='Situation loaded for editing.';
  }
  const reviewIssues=$derived.by(()=>{
    if(!trainingMode||!savingSituation)return [];
    const draft=draftSituation();
    const issues=situationPlayIssues(draft).map(issue=>issue.message);
    if(board.playbackPolicy==='events-v1')issues.push(...(fieldingSummary?.timingWarnings||[]));
    if(!draft.title.trim())issues.push('Add a situation name.');
    try{normalizeAudience(draft.audience);}catch(error){issues.push(error.message);}
    issues.push(...validateSituationOutcomes(draft,draft.playOutcome,draft.runnerOutcomes));
    issues.push(...trainingPlayIssues(board));
    return issues;
  });
  let relatedRecords=$state([]);
  let relatedLoadError=$state('');
  $effect(()=>{
    if(!trainingMode||editorPanel!=='review')return;
    let active=true;
    const scope = data.designScope;
    const related = scope
      ? request('/api/design?' + new URLSearchParams({ type: scope.type, id: scope.id })).then(result => result.entries.filter(entry => result.ownKeys.includes(entry.key)))
      : request('/api/situations');
    related.then(records=>{
      if(active){relatedRecords=records;relatedLoadError='';}
    }).catch(()=>{
      if(active)relatedLoadError='Similar situations could not be loaded.';
    });
    return ()=>{active=false;};
  });
  const relatedSituations=$derived.by(()=>{
    if(!trainingMode||editorPanel!=='review')return [];
    const draft=draftSituation();
    return relatedRecords.filter(item=>item.key!==draft.key&&item.active!==false&&(draft.variationSourceKey
      ? item.key===draft.variationSourceKey||item.variationSourceKey===draft.variationSourceKey
      : item.hitType===draft.hitType&&item.outs===draft.outs&&['first','second','third'].every(base=>!!item.runnersOn?.[base]===!!draft.runnersOn?.[base])
        && (item.ballLocation&&draft.ballLocation?item.ballLocation===draft.ballLocation:item.hit?.x===draft.hit?.x&&item.hit?.y===draft.hit?.y)));
  });
  function openRelatedSituation(item,createVariation=false){
    if(!allowReplace())return;
    if(createVariation){
      const copy=copyLibraryPlay('situation',item,item.title,`variation-${crypto.randomUUID()}`);
      copy.variationSourceKey=item.variationSourceKey||item.key;
      copy.variationTagged=true;
      restoreSituation(copy,null);
    }else restoreSituation(item);
  }
  let suggestionKind=$state('current');
  let suggestionsOpen=$state(false);
  const outfieldPlan=$derived.by(()=>board.battedBall?suggestedOutfieldPlan(draftSituation(),suggestionKind,inferBallLocation(board.battedBall.destination)):null);
  const originalSuggestionRoutes=$derived(linkedSituation?fromSituation(linkedSituation,{coachBoard:true}).movements:{});
  function protectedSuggestionRoute(id){
    if(!hasCustomRunning(board,id))return false;
    // Legacy projections generate straight base routes. They are not authored routes.
    return !linkedSituation||!!linkedSituation.boardAnimation?.movements?.[id]||JSON.stringify(board.movements[id])!==JSON.stringify(originalSuggestionRoutes[id]);
  }
  function applyOutfieldSuggestions(){
    if(!outfieldPlan)return;
    edit();
    const plan=outfieldPlan.outcomes;
    for(const id of ['batter','first','second','third'])if(!protectedSuggestionRoute(id))useAutomaticRunning(board,id);
    result=plan.playOutcome.result;
    if(!protectedSuggestionRoute('batter')){
      batterResult=plan.playOutcome.batterResult;
      outDetails.batter={type:plan.playOutcome.batterOutType,order:plan.playOutcome.batterOutOrder};
    }
    outsRecorded=plan.playOutcome.outsRecorded;
    for(const runner of plan.runnerOutcomes){
      if(protectedSuggestionRoute(runner.startingBase))continue;
      runnerResults[runner.startingBase]=runner.result;
      taggedUp[runner.startingBase]=runner.taggedUp;
      outDetails[runner.startingBase]={type:runner.outType,order:runner.outOrder};
    }
    if(suggestionKind!=='current'&&board.battedBall){
      board.battedBall.fielding=suggestionKind==='caught'?'caught':'ground';
    }
    confirmed=false;updateRunningOutcomes();
    message='Suggested outcomes applied to the draft. Custom running routes and their outcomes were preserved. Review before saving; defensive routes and throws were not replaced.';
  }
  function applyRecommendedOutcomes(){
    const defaults=recommendedSituationOutcomes(draftSituation(),caughtInAir&&result==='double_play'?catchResult:result);
    if(caughtInAir&&result==='double_play'){
      const runner=defaults.runnerOutcomes[0];
      Object.assign(runner,{result:'out',outType:'other',outOrder:2});
      defaults.playOutcome.outsRecorded=2;
    }
    confirmed=false;
    trainingDetails.category=result==='single'?'Singles':
      ['double','triple','home_run','ground_rule_double'].includes(result)?'Extra-base hits':'General';
    batterResult=defaults.playOutcome.batterResult;
    outsRecorded=defaults.playOutcome.outsRecorded;
    outDetails.batter={type:defaults.playOutcome.batterOutType,order:defaults.playOutcome.batterOutOrder};
    for(const runner of defaults.runnerOutcomes){
      runnerResults[runner.startingBase]=runner.result;
      taggedUp[runner.startingBase]=runner.taggedUp;
      outDetails[runner.startingBase]={type:runner.outType,order:runner.outOrder};
    }
    if(caughtInAir)updateRunningOutcomes();
  }
  const caughtInAir=$derived(!!board.battedBall&&hitFielding(board.battedBall)==='caught');
  const catchResult=$derived(board.battedBall?.type==='line_drive'?'caught_line':'caught_fly');
  const playResults=$derived.by(()=>{
    if(board.delivery&&!board.battedBall)return ['pitch','stolen_base','caught_stealing'];
    const hasRunners=['first','second','third'].some(base=>board.runners[base]);
    const canRecordTwoOuts=board.outs<2;
    if(caughtInAir)return [
      catchResult,
      ...(canRecordTwoOuts&&hasRunners?['sacrifice_fly','double_play']:[])
    ];
    const canBunt=board.battedBall?.type==='ground_ball'&&canRecordTwoOuts&&hasRunners;
    return [
      'single','double','triple','home_run','ground_rule_double','groundout',
      ...(canBunt?['sacrifice_bunt']:[]),
      ...(canBunt&&board.runners.third?['squeeze_bunt']:[]),
      ...(hasRunners?['fielders_choice']:[]),
      ...(hasRunners&&canRecordTwoOuts?['double_play']:[]),
      'error','other'
    ];
  });

  function syncPlayOutcome(){
    if(!trainingMode||!board.battedBall)return;
    if(!playResults.includes(result)){
      result=caughtInAir?catchResult:'single';
      applyRecommendedOutcomes();
      if(!caughtInAir)updateRunningOutcomes();
    }else if(caughtInAir&&(batterResult!=='out'||outDetails.batter.type!=='catch'||outsRecorded<1||outsRecorded>3-board.outs)){
      applyRecommendedOutcomes();
    }
  }
  function changePlayResult(value){
    confirmed=false;
    result=value;
    if(caughtInAir)applyRecommendedOutcomes();
    updateRunningOutcomes();
  }
  function changeHitField(key,value){
    const wasCaught=caughtInAir;
    edit();
    board.battedBall[key]=value;
    if(board.battedBall.type==='ground_ball'&&board.battedBall.fielding==='caught'){
      board.battedBall.fielding='ground';
    }
    if(wasCaught&&!caughtInAir)board=applyMissingGroundDefaults(board);
    if(trainingMode&&wasCaught&&!caughtInAir&&result==='double_play'){
      applyRecommendedOutcomes();
      updateRunningOutcomes();
    }
    syncPlayOutcome();
  }
  function updateRunningOutcomes(){
    board.running={result:RUN_RESULTS.includes(result)?result:batterResult==='out'?'out':'single',taggedUp:{...taggedUp},destinations:{
      batter:batterResult==='at_bat'?'hold':batterResult,
      ...Object.fromEntries(['first','second','third'].filter(base=>board.runners[base]).map(base=>[base,runnerResults[base]||'hold'])),
    }};
  }
  const relayTemplates=[
    ['LF','SS','2B','C'],['CF','SS','3B'],['RF','1B'],['SS','2B','1B']
  ];
  function applyRelayTemplate(value){
    if(!value)return;
    const contact=hitStep(board);
    if(!contact)return;
    askEdit({kind:'replaceThrows',sequence:value.split(','),stepId:contact},'Relay template applied.');
  }
  const canReplaceThrows=$derived(!Object.values(board.movements).flat().some(segment=>segment.start?.throwIndex));
  const reviewWarnings=$derived.by(()=>{
    if(!trainingDetails)return [];
    const warnings=[];
    for(const id of POSITIONS){
      if(resolvedTargets[id]?.enabled!==false&&!String(resolvedTargets[id]?.notes||resolvedTargets[id]?.note||'').trim())warnings.push(`${id}: add a coaching note.`);
    }
    for(let i=0;i<POSITIONS.length;i++){
      for(let j=i+1;j<POSITIONS.length;j++){
        const a=resolvedTargets[POSITIONS[i]],b=resolvedTargets[POSITIONS[j]];
        if(a&&b&&a.enabled!==false&&b.enabled!==false&&Math.hypot(a.x-b.x,a.y-b.y)<35)warnings.push(`${POSITIONS[i]} and ${POSITIONS[j]} scoring targets overlap. Confirm this is intentional.`);
      }
    }
    return warnings;
  });
  function openPlayerPreview(){
    try{
      if(!board.battedBall&&!board.delivery)throw new Error('Add contact or a pitch before previewing.');
      const draft=draftSituation();
      writeHandoff(sessionStorage,data.userId,'player-preview',draft,situationBaseline,rationale);
      leaving=true;
      window.location.assign('/');
    }catch(error){message=error.message;}
  }
  function linkedMovementIndex(id,target){
    const route=board.movements[id]||[];
    if(target.follow==='final')return route.length-1;
    if(target.follow==='step'&&target.followStep)return route.findIndex((segment,index)=>movementStep(segment,index,steps)===target.followStep);
    return -1;
  }
  function resolvedTarget(id,target){
    if(target.enabled===false)return {...target};
    const index=linkedMovementIndex(id,target);
    const live=drag?.id===id&&drag.position&&(drag.index===index||target.follow==='final'&&drag.index>index);
    const endpoint=live?drag.position:board.movements[id]?.[index]?.path.at(-1);
    return endpoint?{...target,x:endpoint.x,y:endpoint.y}:{...target};
  }
  const resolvedTargets=$derived.by(()=>Object.fromEntries(
    Object.entries(trainingDetails?.targets||{}).map(([id,target])=>[id,resolvedTarget(id,target)])
  ));
  function setTargetLink(id,mode,step){
    const target=trainingDetails.targets[id];
    const next=resolvedTarget(id,target);
    delete next.followStep;
    if(mode==='saved')delete next.follow;
    else next.follow=mode;
    if(mode==='step')next.followStep=step;
    trainingDetails.targets[id]=resolvedTarget(id,next);
  }
  function toggleTarget(id,enabled){
    const target=trainingDetails.targets[id];
    trainingDetails.targets[id]={...resolvedTarget(id,target),enabled};
    if(enabled&&board.movements[id]?.length)setTargetLink(id,'final');
  }
  function draftSituation(){
    const draft={...situationDraft(board,linkedSituation),...outcomeMetadata()};
    return trainingMode ? {...draft,...trainingDetails,ballLocation:inferBallLocation(draft.hit),targets:resolvedTargets,relatedCategories:(trainingDetails.relatedCategories||[]).filter(id=>id!==trainingDetails.primaryCategory)} : draft;
  }

  const suggestedName=$derived(trainingMode&&board.battedBall?suggestSituationName(draftSituation()):'');

  function navigateFromPresentation(event){if(!allowReplace()){event.preventDefault();return;}playback?.pause();leaving=true;}


  let metrics=$state(tokenMetrics(800,800*IMG_H/IMG_W));
  let throwSequence=$state('playSeq'), speed=$state(1);
  let coachingPreferencesReady=$state(false);
  const coachingPreferencesKey=$derived(`diq-coach-preferences:v1:${data.userId}`);
  function resetCoachingPreferences(){
    speed=1;
    focusPlayers=[];
    showTargets=false;
    showMovementPaths=false;
    playback?.setSpeed(1);
  }
  function restoreCoachingPreferences(){
    try{
      const preferences=JSON.parse(sessionStorage.getItem(coachingPreferencesKey)||'null');
      if(preferences&&typeof preferences==='object'){
        if([0.5,1,2].includes(preferences.speed))speed=preferences.speed;
        if(Array.isArray(preferences.focusPlayers))focusPlayers=[...new Set(preferences.focusPlayers.filter(id=>POSITIONS.includes(id)))];
        if(typeof preferences.showTargets==='boolean')showTargets=preferences.showTargets;
        if(typeof preferences.showMovementPaths==='boolean')showMovementPaths=preferences.showMovementPaths;
      }
    }catch{/* Keep default preferences when browser storage is unavailable or invalid. */}
    coachingPreferencesReady=true;
  }
  $effect(()=>{
    if(!coachingPreferencesReady)return;
    const preferences={speed:Number(speed),focusPlayers:[...focusPlayers],showTargets,showMovementPaths};
    try{sessionStorage.setItem(coachingPreferencesKey,JSON.stringify(preferences));}catch{/* Coaching remains available without browser storage. */}
  });
  let confirmed=$state(false), result=$state('single'), batterResult=$state('first'), outsRecorded=$state(0), runnerResults=$state({}), taggedUp=$state({}), outDetails=$state({batter:{},first:{},second:{},third:{}});
  const outTypes=[['force','Force'],['tag','Tag'],['catch','Catch'],['batter_first','Batter retired before first'],['other','Other']];
  let recordingMovement=$state(false), redrawArmed=$state(false);
  const redraw=$derived(redrawArmed?movementEditor:null);
  const fieldMode=$derived(pickupPreviewActive?{text:'Suggested pickup preview — draft unchanged',cancel:'Stop preview'}:presenting||frame?null:redraw?{text:`Redrawing ${redraw.id} route`,cancel:'Cancel redraw'}:stepBall?{text:board.battedBall||newHitResult?'Placing batted ball — choose its destination on the field':'Placing batted ball — choose a hit result in the sidebar',cancel:'Cancel placement'}:selectingThrow?{text:stepThrowFrom?`Selecting receiver for ${stepThrowFrom} — choose a fielder`:'Selecting thrower — choose a fielder',cancel:'Cancel throw'}:recordingMovement?{text:'Recording movement — drag a fielder or runner',cancel:'Cancel movement'}:ballEditor?{text:'Editing ball destination — drag the ball to move it',cancel:'Done'}:null);
  function cancelFieldMode(){
    if(pickupPreviewActive){stopPickupPreview();return;}
    if(redraw){cancel();redrawArmed=false;return;}
    if(recordingMovement){cancel();recordingMovement=false;return;}
    if(selectingThrow){selectingThrow=false;stepThrowFrom=null;return;}
    stepBall=false;ballEditor=false;newHitResult='';
  }

  const positions=$derived.by(()=>{
    if(frame)return frame.positions;
    const starts={...board.defenders,...board.runners};
    if(editingStep&&!savingSituation){
      const positions=stepPositions(board,stepId,steps);
      if(redraw)positions[redraw.id]=segmentStart(board,redraw.id,redraw.index);
      if(drag?.position)positions[drag.id]=drag.position;
      return positions;
    }
    return starts;
  });
  const displayPositions=$derived(displayPlaybackPositions(positions,metrics,frame?.spacingProgress||0));
  const beforePitchStep=$derived(currentStep?.timing==='pre_pitch'||stepId==='pre_pitch');
  const canAddHit=$derived(!board.delivery&&!board.battedBall&&!beforePitchStep&&!stepThrows.length);
  const actionInProgress=$derived(recordingMovement||stepBall||selectingThrow||ballEditor||!!movementEditor||throwEditor!==null||!!drag);
  const canThrowAfterHit=$derived.by(()=>{
    const hit=hitStep(board,steps)||board.delivery?.stepId;
    return !!hit&&steps.findIndex(step=>step.id===stepId)>=steps.findIndex(step=>step.id===hit);
  });
  const runnersOnBase=$derived(['first','second','third'].some(base=>board.runners[base]));
  const stepThrows=$derived(throwLegs(board).filter(leg=>throwStep(board,leg.index,steps)===stepId));
  const inspectedThrow=$derived(!presenting&&!frame&&editorPanel==='timeline'&&!ballEditor&&!movementEditor&&!selectingThrow
    ? stepThrows.find(leg=>leg.index===throwEditor) ?? (stepThrows.length===1?stepThrows[0]:null) : null);
  let stepPreview=$state(false);
  const stepMovements=$derived(Object.entries(board.movements).flatMap(([id,segments])=>
    segments.flatMap((segment,index)=>movementStep(segment,index,steps)===stepId?[{id,index}]:[])));
  function timelineSummary(id){
    const parts=[];
    if(board.battedBall&&hitStep(board)===id)parts.push('Batted ball');
    if(board.delivery?.stepId===id)parts.push('Pitch · batter at bat');
    let defense=0,offense=0;
    for(const [actor,segments] of Object.entries(board.movements))for(const [index,segment] of segments.entries()){
      if(movementStep(segment,index,steps)===id){if(POSITIONS.includes(actor))defense++;else offense++;}
    }
    if(defense)parts.push(`${defense} defensive ${defense===1?'movement':'movements'}`);
    if(offense)parts.push(`${offense} batter/runner ${offense===1?'movement':'movements'}`);
    const chains=[];
    for(const leg of throwLegs(board).filter(leg=>throwStep(board,leg.index,steps)===id)){
      const chain=chains[chains.length-1];
      if(chain&&chain[chain.length-1]===leg.from)chain.push(leg.to);else chains.push([leg.from,leg.to]);
    }
    parts.push(...chains.map(chain=>chain.join(' → ')));
    return parts.join(' · ')||'No actions yet';
  }
  const actionGroups=$derived.by(()=>{
    const groups=new Map();
    function add(cue,action){
      if(!groups.has(cue))groups.set(cue,[]);
      groups.get(cue).push({...action,cue});
    }
    const hitId=hitStep(board,steps);
    const hitIndex=steps.findIndex(step=>step.id===hitId);
    const legs=throwLegs(board);
    const firstAfterHit=hitId&&legs.find(leg=>{
      const index=steps.findIndex(step=>step.id===throwStep(board,leg.index,steps));
      return index>=hitIndex;
    });
    if(hitId===stepId)add('contact',{kind:'hit'});
    for(const action of stepMovements){
      const cue=conditionValue(board.movements[action.id][action.index],action.index);
      add(cue==='step'&&hitId===stepId?'contact':cue,{...action,kind:'move'});
    }
    for(const leg of stepThrows){
      const previous=legs[leg.index-2];
      const cue=!canThrowAfterHit&&!previous&&leg.from==='P'?'pre_pitch':!canThrowAfterHit&&!previous?'step':leg.index===firstAfterHit?.index||!previous
        ? 'ball_fielded':`throw_received:${previous.index}`;
      add(cue,{kind:'throw',leg});
    }
    const options=['step',...eventOptions(board,1).map(option=>option.value)];
    return [...groups].sort(([a],[b])=>options.indexOf(a)-options.indexOf(b));
  });
  let groupActionsBy=$state('task');
  const taskSections=$derived.by(()=>{
    const actions=actionGroups.flatMap(([,items])=>items);
    return [
      {id:'ball',label:'Ball and outcome',actions:actions.filter(a=>a.kind==='hit')},
      {id:'defense',label:`Defense · ${actions.filter(a=>a.kind==='move'&&POSITIONS.includes(a.id)).length} movements`,actions:actions.filter(a=>a.kind==='move'&&POSITIONS.includes(a.id))},
      {id:'offense',label:'Batter & runner movements',actions:actions.filter(a=>a.kind==='move'&&!POSITIONS.includes(a.id))},
      {id:'throws',label:'Throws',actions:actions.filter(a=>a.kind==='throw')}
    ].filter(section=>section.actions.length);
  });
  const selectedStepIndex=$derived(steps.findIndex(step=>step.id===stepId));
  const activeActionTitle=$derived(movementEditor?`${movementEditor.id} · Movement ${movementEditor.index+1}`:ballEditor?'Batted ball':outcomesOpen?'Play outcomes':throwEditor!==null?'Throw settings':'');
  function actionIsOpen(action){return action.kind==='hit'?ballEditor||outcomesOpen:action.kind==='move'?movementEditor?.id===action.id&&movementEditor.index===action.index:throwEditor===action.leg.index;}
  function resolvedMovementSeconds(id,index){const track=fieldingSummary?.tracks.find(t=>t.id===id&&t.index===index&&!t.automatic);return track?Number((track.duration/NORMAL_SECOND).toFixed(1)):null;}
  function cueLabel(cue){
    if(cue==='step')return 'At step start';
    if(cue==='ball_fielded')return fieldingSummary?.fielder?`After ${fieldingSummary.fielder} ${fieldingSummary.caught?'catches':'fields'} the ball`:'After the ball is fielded';
    return eventOptions(board,1).find(option=>option.value===cue)?.label.replace(' (optional)','')||cue;
  }
  const ball=$derived(frame?.ball || board.battedBall?.destination);
  // Render the shared frame directly across delivery, contact, hit and throws.
  // A contact offset would jump forward and freeze until the flight caught up.
  const stepBallPosition=$derived.by(()=>{
    if(!currentStep)return board.delivery&&!board.battedBall?board.defenders.P:null;
    if(!editingStep)return ball;
    if(ballEditor&&hitStep(board)===stepId)return ballDrag?.position||ball;
    const index=steps.findIndex(step=>step.id===stepId);
    const hitIndex=steps.findIndex(step=>step.id===hitStep(board,steps));
    const latest=throwLegs(board).filter(leg=>{
      const order=steps.findIndex(step=>step.id===throwStep(board,leg.index,steps));
      return order>=0&&order<=index;
    }).at(-1);
    return latest?positions[latest.to]:hitIndex>=0&&hitIndex<=index?ball:board.delivery&&!board.battedBall?positions.P:null;
  });
  const visibleBall=$derived((presenting||frame)
    ? (frame?.time>0?positionThrownBall(frame,metrics):null)
    : stepBallPosition);
  async function request(url,options) {
    const response=await fetch(url,options);const value=await response.json();
    if(!response.ok) throw new Error(value.error || value.message || 'Request failed.');return value;
  }
  let pickupPreviewActive=$state(false);
  function stopPickupPreview(){stop();message='Suggested pickup preview stopped. The draft is unchanged.';}
  function stop(){pickupPreviewActive=false;playback?.dispose();playback=null;running=false;frame=null;stepPreview=false;}
  function edit(){stop();confirmed=false;}
  function resetActionEditors(preservePickupPreview=false){
    addStepOpen=false;
    recordingMovement=false;
    redrawArmed=false;
    ballDrag=null;
    renameDraft=null;
    if(!preservePickupPreview||!pickupPreviewActive)stop();
    movementEditor=null;
    throwEditor=null;
    ballEditor=false;
    outcomesOpen=false;
    stepBall=false;
    selectingThrow=false;
    stepThrowFrom=null;
  }
  const suggestedStepNames=['Before the pitch','Pitch','Contact','Field the ball','Cover and back up','Cutoff and relay','Throw to a base','Pickoff'];
  let renameDraft=$state(null), renameInput=$state(null), renameButton=$state(null);
  function selectStep(id,preservePickupPreview=false){
    resetActionEditors(preservePickupPreview);
    stepId=id;
    if(id){rememberedStep=id;timelineListOpen=false;}
    if(tools)tools.scrollTop=0;
    if(!id)scoringOpen=false;
  }
  function showStepList(){resetActionEditors();rememberedStep=null;timelineListOpen=true;}
  let addStepOpen=$state(false);
  const canAddBeforePitch=$derived(!steps.some(step=>step.timing==='pre_pitch'||step.id==='pre_pitch'));
  function addStep(beforePitch=false,name=null){
    addStepOpen=false;
    const id=`step-${crypto.randomUUID()}`;
    const step=beforePitch?{id,name:'Before the pitch',timing:'pre_pitch'}:{id,name:name||`Step ${steps.length+2}`};
    board.steps=beforePitch?[step,...steps]:[...steps,step];
    selectStep(id);
  }
  function addPitch(){
    if(board.battedBall){message='This play already has contact. Keep its contact sequence or create a new no-contact play.';return;}
    edit();
    if(!currentStep||timelineListOpen)addStep(false,'Pitch');
    board.playbackPolicy='events-v1';board.delivery={durationMs:500,stepId};
    board.running.destinations.batter='hold';result='pitch';batterResult='at_bat';outsRecorded=0;confirmed=false;
    for(const id of ['first','second','third'].filter(id=>board.runners[id])){board.running.destinations[id]||='hold';runnerResults[id]=board.running.destinations[id];}
    message='Pitch added. The batter remains at bat. Add runner movements on pitch start and throws after receipt.';
  }
  function beginMovement(){
    resetActionEditors();
    recordingMovement=true;
  }
  async function beginRename(){
    stop();
    renameDraft=currentStep.name;
    await tick();
    renameInput?.focus();
    renameInput?.select();
  }
  async function finishRename(save){
    const name=renameDraft?.trim();
    if(save&&!name)return;
    if(save&&name!==currentStep.name)board.steps=steps.map(step=>step.id===stepId?{...step,name}:step);
    renameDraft=null;
    await tick();
    renameButton?.focus();
  }
  let pendingEdit=$state(null),editDialog=$state(null),editMode=$state('move'),editTarget=$state(''),editCue=$state('step');
  const editProposal=$derived.by(()=>{
    if(!pendingEdit)return null;
    try{return {plan:planBoardEdit(board,{...pendingEdit.operation,...(pendingEdit.operation.kind==='deleteStep'?{mode:editMode,targetId:editTarget}:{}),repairCue:editCue},trainingDetails?.targets||{})};}
    catch(error){return {error:error.message};}
  });
  $effect(()=>{if(pendingEdit&&editDialog&&!editDialog.open)editDialog.showModal();});
  function askEdit(operation,success){
    stop();
    editMode=operation.mode||'move';editTarget=operation.targetId||'';editCue=operation.repairCue||'step';
    try{
      const plan=planBoardEdit(board,operation,trainingDetails?.targets||{});
      if(!plan.needsReview){applyEditPlan(plan,success);return;}
    }catch{/* Keep the draft unchanged and explain the conflict in the review. */}
    pendingEdit={operation,success};
  }
  function applyEditPlan(plan,success){
    history=recordHistory(history,editorSnapshot());
    edit();board=plan.board;
    if(trainingDetails)trainingDetails.targets=plan.targets;
    const operation=plan.operation;
    if(operation.kind==='deleteMovement')movementEditor=null;
    if(operation.kind==='deleteThrow')throwEditor=null;
    if(operation.kind==='deleteStep'){
      if(!steps.length){result='single';batterResult='first';outsRecorded=0;taggedUp={};runnerResults=Object.fromEntries(['first','second','third'].filter(id=>board.runners[id]).map(id=>[id,runningDestination(board,id)]));outDetails={batter:{},first:{},second:{},third:{}};throwSequence='playSeq';ballType='ground_ball';}
      selectStep(steps.at(-1)?.id||null);
    }
    if(operation.kind==='removeRunner'){
      delete runnerResults[operation.actor];delete taggedUp[operation.actor];delete outDetails[operation.actor];syncPlayOutcome();
    }
    redrawArmed=false;
    pendingEdit=null;
    message=success+(plan.effects.length?' '+plan.effects.join(' '):'');
    history=recordHistory(history,editorSnapshot());
  }
  function acceptEdit(){if(editProposal?.plan)applyEditPlan(editProposal.plan,pendingEdit.success);}
  function cancelEdit(){pendingEdit=null;message='Edit cancelled. Draft unchanged.';}
  function deleteStep(){
    const others=steps.filter(step=>step.id!==stepId);
    askEdit({kind:'deleteStep',id:stepId,mode:others.length?'move':'delete',targetId:others.at(-1)?.id||''},'Step removed.');
  }
  function beginThrow(pickoff=false){
    stop();
    selectingThrow=!selectingThrow;
    stepBall=false;
    ballEditor=false;
    movementEditor=null;
    throwEditor=null;
    if(pickoff)throwSequence='playSeq';
    else {
      const hitIndex=steps.findIndex(step=>step.id===hitStep(board,steps));
      const primary=throwLegs(board).filter(leg=>!leg.stage);
      if(primary.length&&primary.every(leg=>{
        const index=steps.findIndex(step=>step.id===throwStep(board,leg.index,steps));
        return index>=0&&index<hitIndex;
      }))throwSequence='playSeq2';
    }
    stepThrowFrom=board[throwSequence].at(-1)||(pickoff?'P':null);
  }
  function cleanMovement(segment,straighten){
    edit();
    segment.path=straighten?[segment.path[0],segment.path.at(-1)]:cleanPath(segment.path);
  }
  function chooseThrowFielder(id){
    if(!stepThrowFrom){stepThrowFrom=id;return;}
    if(stepThrowFrom===id)return;
    const sequence=board[throwSequence];
    const offset=throwSequence==='playSeq'?0:Math.max(0,board.playSeq.length-1);
    const insertAt=offset+Math.max(0,sequence.length-1);
    const lastThrow=sequence.length>1?throwStep(board,insertAt,steps):null;
    const nextThrow=throwSequence==='playSeq'&&board.playSeq2.length>1?throwStep(board,insertAt+1,steps):null;
    const selectedOrder=steps.findIndex(step=>step.id===stepId);
    if((lastThrow&&steps.findIndex(step=>step.id===lastThrow)>selectedOrder)||(nextThrow&&steps.findIndex(step=>step.id===nextThrow)<selectedOrder)){
      message='Choose a step that follows the order of the throw sequence.';
      return;
    }
    if(sequence.length&&sequence.at(-1)!==stepThrowFrom){
      message=`The next throw starts with ${sequence.at(-1)}.`;
      stepThrowFrom=sequence.at(-1);
      return;
    }
    if(sequence.length>=30){message='A sequence can contain up to 30 positions.';return;}
    const legs=throwLegs(board);
    const links=legs.map(leg=>throwStep(board,leg.index,steps));
    links.splice(insertAt,0,stepId);
    edit();
    board.steps=[...steps];
    board[throwSequence]=sequence.length?[...sequence,id]:[stepThrowFrom,id];
    board.throwSteps=links;
    shiftThrowEvents(insertAt+1,1);
    selectingThrow=false;
    stepThrowFrom=null;
  }
  function shiftThrowEvents(index,amount){
    for(const segments of Object.values(board.movements)){
      for(const segment of segments){
        if(segment.start?.throwIndex>=index)segment.start={...segment.start,throwIndex:segment.start.throwIndex+amount};
      }
    }
  }
  function toggleActionEditor(kind,index=null){
    const wasOpen=kind==='ball'?ballEditor:kind==='outcomes'?outcomesOpen:throwEditor===index;
    resetActionEditors();
    redrawArmed=false;
    if(!wasOpen){if(kind==='ball')ballEditor=true;else if(kind==='outcomes')outcomesOpen=true;else throwEditor=index;}
  }
  function openStepMovement(id,index,toggle=true){
    stop();
    redrawArmed=false;
    stepBall=false;
    selectingThrow=false;
    outcomesOpen=false;
    movementEditor=toggle&&movementEditor?.id===id&&movementEditor.index===index?null:{id,index};
    ballEditor=false;
    throwEditor=null;
  }
  function editThrow(leg,endpoint,value){askEdit({kind:'editThrow',index:leg.index,endpoint,value},'Throw updated.');}
  function deleteThrow(leg){askEdit({kind:'deleteThrow',index:leg.index,repairCue:'step'},'Throw deleted.');}
  function hydrate(value){
    savingSituation=false;
    resetActionEditors();
    rememberedStep=null;groupActionsBy='task';
    stepId=null;
    board=upgradeBoard(value);
    board.runners.batter ||= clone(BASES_NATIVE.home);
    board.offenseNumbers ||= createOffenseNumbers();
    throwSequence='playSeq';
    ballType=board.battedBall?.type||'ground_ball';
    const initial=board.situationMetadata||board.sourceSituation;
    const outcome=initial?.playOutcome;
    confirmed=outcome?.reviewStatus==='ready';
    result=outcome?.result||(board.delivery&&!board.battedBall?'pitch':null)||(board.running?.result==='out'?'groundout':board.running?.result||'single');
    batterResult=outcome?.batterResult||(board.delivery&&!board.battedBall?'at_bat':runningDestination(board,'batter'));
    outsRecorded=outcome?.outsRecorded??0;
    runnerResults={};taggedUp={};
    outDetails={batter:{type:outcome?.batterOutType,order:outcome?.batterOutOrder},first:{},second:{},third:{}};
    for(const base of ['first','second','third'].filter(base=>board.runners[base])){
      const runner=initial?.runnerOutcomes?.find(r=>r.startingBase===base);
      runnerResults[base]=runner?.result||runningDestination(board,base);
      taggedUp[base]=runner?.taggedUp??false;
      outDetails[base]={type:runner?.outType,order:runner?.outOrder};
    }
    history=emptyHistory();historyText=false;
  }
  onMount(()=>{
    restoreCoachingPreferences();
    hasEditor=!data.startInLibrary;
    const observer=new ResizeObserver(([entry])=>metrics=tokenMetrics(entry.contentRect.width,entry.contentRect.height));
    observer.observe(field);
    const layoutObserver=new ResizeObserver(([entry])=>presentationWidth=Math.max(0,Math.min(entry.contentRect.width,entry.contentRect.height*IMG_W/IMG_H)));layoutObserver.observe(layout);
    const presentationTransfer=readHandoff(sessionStorage,data.userId,'present');
    const reviewTransfer=readHandoff(sessionStorage,data.userId,'training-review');
    const outcomeTransfer=readHandoff(sessionStorage,data.userId,'training-outcomes');
    const newTransfer=readHandoff(sessionStorage,data.userId,'training-new');
    const transfer=data.designDraft ? null : reviewTransfer||outcomeTransfer||newTransfer||readHandoff(sessionStorage,data.userId,'training')||presentationTransfer||readHandoff(sessionStorage,data.userId,'board');
    if (data.designScope && !transfer) {
      const starts = newBoard().defenders;
      const scopedDraft = data.initialSituation || {
        key: `situation-${crypto.randomUUID()}`, title: 'New situation', desc: '', category: 'Singles',
        difficulty: 'foundational', primaryCategory: 'base-coverage', relatedCategories: [],
        starts, targets: Object.fromEntries(POSITIONS.map(id => [id, { ...starts[id], tol: 68 }])),
        outs: 0, runnersOn: {}, hit: { x: 1600, y: 700 }, hitType: 'line', playSeq: [], playSeq2: [],
        batterAdvance: 1, playOutcome: { result: 'single', batterResult: 'first', outsRecorded: 0, reviewStatus: 'needs_review' },
        runnerOutcomes: [],
      };
      restoreSituation(scopedDraft, data.initialSituation);
    }
    if(transfer){
      hasEditor=true;
      restoreSituation(transfer.situation,transfer.baseline,transfer.rationale,reviewTransfer?'review':'timeline');
      if((outcomeTransfer||newTransfer)&&hitStep(board)){
        selectStep(hitStep(board));
        outcomesOpen=!!outcomeTransfer;
      }
      clearHandoff(sessionStorage);
    }
    if(new URL(window.location.href).searchParams.get('import')==='1'){
      const raw=sessionStorage.getItem('diq-library-import');
      sessionStorage.removeItem('diq-library-import');
      if(raw)try{
        const imported=JSON.parse(raw);
        if(imported.userId===data.userId&&Date.now()-imported.createdAt<5*60*1000){
          restoreBoard({board:imported.board,id:'',revision:0});pendingSituation=true;
          message='Board imported as a new draft. Review its name and play, then Save Board.';
        }
      }catch{message='Unable to restore the imported Board. Please import it again.';}
    }
    const entry=new URL(window.location.href).searchParams;
    if(['board','situation'].includes(entry.get('libraryType'))&&entry.get('libraryId')&&['edit','present','duplicate'].includes(entry.get('libraryAction'))){
      busy=true;
      void libraryAction({type:entry.get('libraryType'),id:entry.get('libraryId')},entry.get('libraryAction'),entry.get('copyName'))
        .catch(error=>message=error.message).finally(()=>{busy=false;});
    }
    if(data.designScope&&!data.initialSituation&&!transfer||!data.designScope&&!transfer&&!entry.has('libraryType')&&entry.get('import')!=='1')selectEditorPanel('details');
    cleanSnapshot=editorSnapshot();
    if(presentationTransfer)enterPresentation('details');
    else if(!transfer&&data.startInLibrary)libraryOpen=true;
    const dismissFocus=event=>{for(const picker of document.querySelectorAll('.focus-picker[open],.board-more[open]'))if(!picker.contains(event.target))picker.removeAttribute('open');};
    document.addEventListener('pointerdown',dismissFocus);
    const shortcuts=event=>{
      if(!presenting&&!libraryOpen&&!busy&&!drag&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.target.closest('input,select,textarea,[contenteditable]')){
        if(event.key.toLowerCase()==='z'||event.ctrlKey&&event.key.toLowerCase()==='y'){event.preventDefault();undoEdit(event.shiftKey||event.key.toLowerCase()==='y'?1:-1);return;}
      }
      if(event.key==='Escape'){const picker=document.querySelector('.focus-picker[open],.board-more[open]');if(picker){event.preventDefault();picker.removeAttribute('open');picker.querySelector('summary')?.focus();return;}}
      if(!presenting||event.altKey||event.ctrlKey||event.metaKey)return;
      if(event.key==='Escape'){event.preventDefault();if(presentationControlsOpen){presentationControlsOpen=false;requestAnimationFrame(()=>document.querySelector('.presentation-controls-toggle')?.focus());}else exitPresentation(presentationOrigin==='library'?'library':'editor');return;}
      if(event.target.closest('input,select,textarea')||(event.key===' '&&event.target.closest('button')))return;
      const action={ArrowLeft:'previous',ArrowRight:'next',' ':'toggle',r:'restart',R:'restart'}[event.key];if(action){event.preventDefault();teach(action);}
    };
    window.addEventListener('keydown',shortcuts);
    const beforeUnload=event=>{if(dirty&&!leaving){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',beforeUnload);
    return ()=>{document.removeEventListener('pointerdown',dismissFocus);observer.disconnect();layoutObserver.disconnect();window.removeEventListener('keydown',shortcuts);window.removeEventListener('beforeunload',beforeUnload);if(presenting)document.body.style.overflow=previousOverflow;};
  });
  onDestroy(()=>playback?.dispose());
  function point(event){const r=field.getBoundingClientRect();return {x:Math.max(0,Math.min(IMG_W,(event.clientX-r.left)/r.width*IMG_W)),y:Math.max(0,Math.min(IMG_H,(event.clientY-r.top)/r.height*IMG_H))};}
  function down(event,id){
    if(busy||savingSituation||presenting||frame)return;
    if(!['timeline','setup'].includes(editorPanel)&&!stepBall)return;
    if(redraw&&redraw.id!==id)return;
    if(trainingMode&&!POSITIONS.includes(id)&&!stepBall&&redraw?.id!==id)return;
    if(editingStep&&selectingThrow&&POSITIONS.includes(id)){event.preventDefault();chooseThrowFielder(id);return;}
    if(stepBall){
      event.preventDefault();
      destination(event);
      return;
    }
    if(selectingThrow)return;
    if(!alignment&&!recordingMovement&&!redraw){selectTokenAction(id);return;}
    const segments=board.movements[id]||[];
    const index=redraw?.index??(editingStep?stepMovementIndex(segments,stepId,steps):0);
    if(editingStep&&segments.length>=MAX_SEGMENTS&&(!segments[index]||movementStep(segments[index],index,steps)!==stepId)){
      message='This token has reached its movement limit.';
      return;
    }
    const before=editorSnapshot();history=recordHistory(history,before);event.preventDefault();stop();
    const start=clone(alignment?board.defenders[id]||board.runners[id]:segmentStart(board,id,index));
    drag={before,id,index,pointer:event.pointerId,pointerStart:point(event),moved:false,path:[start]};event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event){if(!drag||event.pointerId!==drag.pointer)return;const p=point(event);
    if(!drag.moved&&Math.hypot(p.x-drag.pointerStart.x,p.y-drag.pointerStart.y)<12)return;
    drag.moved=true;
    if(alignment){if(board.defenders[drag.id])board.defenders[drag.id]=p;else board.runners[drag.id]=p;}
    else {const last=drag.path.at(-1);if(Math.hypot(p.x-last.x,p.y-last.y)>=8&&drag.path.length<4000)drag.path.push(p);drag.position=p;}
  }
  function up(event){if(!drag||event.pointerId!==drag.pointer)return;
    const endpoint=point(event);
    if(!drag.moved&&Math.hypot(endpoint.x-drag.pointerStart.x,endpoint.y-drag.pointerStart.y)<12){
      const id=drag.id;
      drag=null;
      frame=null;
      if(!redraw)selectTokenAction(id);
      return;
    }
    const active=drag,wasRedraw=!!redraw;
    let operation;
    if(!alignment){
      active.path.push(endpoint);
      const segments=board.movements[active.id]||[],existing=segments[active.index];
      const replaces=!!existing&&movementStep(existing,active.index,steps)===stepId;
      const segment={...(replaces?clone(existing):{}),path:cleanPath(active.path),stepId,start:replaces&&existing.start?existing.start:beforePitchStep?{event:'pre_pitch'}:isAuthoredStep(stepId)?{event:'step'}:parseCondition(stepId==='previous_movement'&&!active.index?'contact':stepId)};
      operation={kind:'replaceMovement',actor:active.id,index:active.index,replaces,segment};
    }else{
      const original=JSON.parse(active.before).board;
      const start=board.defenders[active.id]||board.runners[active.id];
      Object.assign(start,original.defenders[active.id]||original.runners[active.id]);
      operation={kind:'alignment',actor:active.id,point:endpoint};
    }
    drag=null;frame=null;
    askEdit(operation,wasRedraw?'Route redrawn.':alignment?'Starting position updated.':'Movement recorded.');
  }
  function cancel(){if(!drag)return;restoreSnapshot(drag.before);drag=null;frame=null;}
  function startBallDrag(event){
    if(frame||!ballEditor||event.button!==0||ballDrag)return;
    event.preventDefault();
    stop();
    const origin=point(event);
    const position=clone(board.battedBall.destination);
    ballDrag={pointer:event.pointerId,origin,position,offset:{x:position.x-origin.x,y:position.y-origin.y}};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveBallDrag(event){
    if(ballDrag?.pointer!==event.pointerId)return;
    const cursor=point(event);
    ballDrag.position={
      x:Math.max(0,Math.min(IMG_W,cursor.x+ballDrag.offset.x)),
      y:Math.max(0,Math.min(IMG_H,cursor.y+ballDrag.offset.y))
    };
  }
  function finishBallDrag(event){
    if(ballDrag?.pointer!==event.pointerId)return;
    moveBallDrag(event);
    const {position}=ballDrag;
    ballDrag=null;
    if(position.x===board.battedBall.destination.x&&position.y===board.battedBall.destination.y)return;
    edit();
    board.battedBall.destination=clone(position);
  }
  function cancelBallDrag(event){
    if(ballDrag?.pointer===event.pointerId)ballDrag=null;
  }
  function destination(event){
    if(busy||presenting||savingSituation||frame)return;
    if(!stepBall)return;
    const existing=board.battedBall;
    if(!existing&&!RUN_RESULTS.includes(newHitResult))return;
    if(existing||trainingMode)edit();
    else changeRunningResult(newHitResult);
    if(!steps.some(step=>step.id===stepId)){
      const lastPreContact=steps.reduce((last,step,index)=>step.timing==='pre_pitch'||['pre_pitch','pitch_started'].includes(step.id)||throwLegs(board).some(leg=>throwStep(board,leg.index,steps)===step.id)?index:last,-1);
      board.steps=[...steps.slice(0,lastPreContact+1),{id:'contact',name:'Contact'},...steps.slice(lastPreContact+1)];
      stepId='contact';
    }else board.steps=[...steps];
    board.battedBall={...existing,type:ballType,start:clone(BASES_NATIVE.home),destination:point(event),stepId};
    if(!existing)board=applyMissingGroundDefaults(board);
    syncPlayOutcome();
    ballEditor=true;
    stepBall=false;
  }
  function runner(base,enabled){if(!enabled){askEdit({kind:'removeRunner',actor:base},'Runner removed.');return;}edit();if(enabled)board.runners[base]=clone(BASES_NATIVE[base==='batter'?'home':base]);else{delete board.runners[base];delete board.movements[base];}runnerResults[base]=runningDestination(board,base);syncPlayOutcome();}
  function tokenClick(event,id){
    if(frame)return;
    if(!busy&&!presenting&&editorPanel==='challenge'&&POSITIONS.includes(id)){targetPosition=id;scoringOpen=true;return;}
    if(busy||presenting||editorPanel!=='timeline'||event.detail!==0||redraw)return;
    if(editingStep&&selectingThrow&&POSITIONS.includes(id))chooseThrowFielder(id);
    else selectTokenAction(id);
  }
  async function selectTokenAction(id){
    const action=stepMovements.find(action=>action.id===id);
    if(!action)return;
    openStepMovement(action.id,action.index,false);
    await tick();
    if(movementEditor?.id!==id)return;
    const group=tools?.querySelector('details.action-category .step-actions .action-open')?.closest('details.action-category');
    if(group)group.open=true;
  }
  function previewStep(){
    if(stepPreview&&running){playback.pause();return;}
    if(stepPreview){playback.play();return;}
    stop();
    try{
      const play=compilePlay(board,{coachBoard:true});
      const ranges=[];
      const authored=play.authoredTimeline?.find(step=>step.id===stepId);
      if(authored&&isAuthoredStep(stepId))ranges.push(authored);
      if(hitStep(board,steps)===stepId)ranges.push({start:play.contactTime,end:play.fieldingTime});
      for(const track of play.tracks){
        if(stepMovements.some(action=>action.id===track.id&&action.index===track.index)||
          track.automatic&&hitStep(board,steps)===stepId)ranges.push({start:track.start,end:track.start+track.duration});
      }
      for(const leg of play.throws){
        if(stepThrows.some(action=>action.index===leg.index))ranges.push({start:leg.start,end:leg.start+leg.duration});
      }
      const startTime=Math.min(...ranges.map(range=>range.start));
      const endTime=Math.max(...ranges.map(range=>range.end));
      if(!(endTime>startTime)){message='Record an action with movement before previewing this step.';return;}
      resetActionEditors();
      stepPreview=true;
      playback=createPlayback(play,value=>frame={...value,activeStep:stepId},value=>running=value,{
        startTime,endTime,rate:TEACHING_PLAYBACK_RATE,
        reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches
      });
      playback.setSpeed(Number(speed));
      playback.play();
    }catch(error){message=error.message;}
  }
  function changeRunningResult(value){
    edit();board.running={result:value,destinations:{}};
    result=value==='out'?'groundout':value;batterResult=runningDestination(board,'batter');
    for(const id of ['first','second','third'].filter(id=>board.runners[id]))runnerResults[id]=runningDestination(board,id);
    if(Object.keys(board.runners).some(id=>hasCustomRunning(board,id)))message='Running result updated. Custom routes were kept; use automatic running to replace them.';
  }
  function changeRunningDestination(id,value){
    edit();board.running ||= {result:'single',destinations:{}};board.running.destinations[id]=value;
    if(id==='batter')batterResult=board.delivery&&!board.battedBall?'at_bat':value;else runnerResults[id]=value;
  }
  function deleteMovement(actor,index){askEdit({kind:'deleteMovement',actor,index},'Movement deleted.');}
  function changeTiming(segment,value){edit();if(value==='automatic')delete segment.durationMs;else segment.durationMs=Math.max(250,movementDuration(segment));}
  function changeDuration(segment,event){
    if(!event.currentTarget.reportValidity())return;
    const duration=Math.round(Number(event.currentTarget.value)*1000*TEACHING_PLAYBACK_RATE);
    if(duration<250||duration>30000)return;edit();segment.durationMs=duration;
  }
  let reviewView=$state('coach'),showPickupSuggestion=$state(false),baselineName=$state(''),loadedBaseline=$state(null),baselineError=$state('');
  const baselineWarnings=$derived(designerBaselineWarnings(board));
  function applySharedBaselineDefaults(){edit();board=applyMissingGroundDefaults(board);board.timingProfile=TIMING_PROFILE;message='Shared timing defaults applied. Authored throw overrides, bounce settings and existing routes were preserved. Preview before saving.';}
  const pickupSuggestion=$derived(groundFieldingSuggestion(board));
  const timingReport=$derived.by(()=>{try{return timingReview(board,{coachBoard:reviewView==='coach'});}catch{return null;}});
  const timingComparison=$derived.by(()=>{try{return loadedBaseline&&timingReport?compareTimingBaseline(loadedBaseline,timingReport):null;}catch{return null;}});
  function previewPickupSuggestion(){
    if(!pickupSuggestion)return;
    try{
      stop();const preview=applyGroundFieldingSuggestion(board,pickupSuggestion);
      const play=compilePlay(preview,{coachBoard:true});
      playback=createPlayback(play,value=>frame=value,value=>running=value,{finalSpacing:true,rate:TEACHING_PLAYBACK_RATE,endTime:play.fieldingTime,reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches});
      pickupPreviewActive=true;
      playback.setSpeed(Number(speed));playback.play();
      message='Previewing the suggested ground pickup. The draft has not changed; use Stop preview to return.';
    }catch(error){message=error.message;}
  }
  function applyPickupSuggestion(){
    const suggestion=pickupSuggestion;if(!suggestion)return;
    edit();board=applyGroundFieldingSuggestion(board,suggestion);showPickupSuggestion=false;
    message=suggestion.existing?'Suggested fielder and bounce applied. Existing routes were preserved; preview the approach before saving.':'Suggested fielder, ground travel and approach applied to the draft. Preview before saving.';
  }
  function timingFor(leg){return board.throwTimings?.find(item=>item.from===leg.from&&item.to===leg.to);}
  function defaultTransfer(leg){return (board.playbackPolicy==='events-v1'||board.timingProfile===TIMING_PROFILE)?suggestedTransferDuration(leg.index===1&&board.battedBall&&hitFielding(board.battedBall)==='ground'):0;}
  function setThrowTiming(leg,field,value){
    const seconds=Number(value);if(!Number.isFinite(seconds))return;
    const bounds=field==='durationMs'?[.2,20]:[0,8];if(seconds<bounds[0]||seconds>bounds[1])return;
    const current=fieldingSummary?.throws.find(item=>item.index===leg.index);
    const timing=timingFor(leg)||{from:leg.from,to:leg.to,durationMs:current?.duration||220,transferMs:defaultTransfer(leg)};
    edit();board.throwTimings=[...(board.throwTimings||[]).filter(item=>item.from!==leg.from||item.to!==leg.to),{...timing,[field]:Math.round(seconds*NORMAL_SECOND)}];
  }
  function clearThrowTiming(leg){edit();board.throwTimings=(board.throwTimings||[]).filter(item=>item.from!==leg.from||item.to!==leg.to);}
  function downloadTimingBaseline(){
    try{
      const baseline=createTimingBaseline(board,baselineName||board.title);
      const url=URL.createObjectURL(new Blob([JSON.stringify(baseline,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='situation-timing-baseline.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),0);
    }catch(error){baselineError=error.message;}
  }
  async function loadTimingBaseline(event){
    const file=event.currentTarget.files?.[0];if(!file)return;
    try{if(file.size>1000000)throw new Error('Choose a baseline smaller than 1 MB.');const baseline=JSON.parse(await file.text());compareTimingBaseline(baseline,timingReport);loadedBaseline=baseline;baselineError='';}
    catch(error){loadedBaseline=null;baselineError=error.message;}finally{event.currentTarget.value='';}
  }
  const fieldingSummary=$derived.by(()=>{try{return compilePlay(board,{coachBoard:true});}catch{return null;}});
  function controls(){if(stepPreview||pickupPreviewActive)stop();if(!playback){const play=compilePlay(board,{coachBoard:true});playback=createPlayback(play,value=>frame=value,value=>running=value,{finalSpacing:true,rate:TEACHING_PLAYBACK_RATE,reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches});frame=frameAt(play,0);playback.setSpeed(Number(speed));}return playback;}
  function playbackAction(action){try{const controller=controls();controller[action]();}catch(e){message=e.message;}}
  const boardReviewIssue=$derived(editorPanel==='review'&&!trainingMode?previewIssues():'');
  function previewIssues(){try{compilePlay(board,{coachBoard:true});return '';}catch(e){return e.message;}}
  async function save(){busy=true;try{const issues=previewIssues();if(issues)throw new Error(issues);board.situationMetadata=outcomeMetadata();const value=await request('/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:boardId||undefined,revision,board})});boardId=value.id;revision=value.revision;if(!linkedSituation){pendingSituation=false;cleanSnapshot=editorSnapshot();}if(history.index>=0)history.entries[history.index]=editorSnapshot();message='Board saved.';}catch(e){message=e.message;}finally{busy=false;}}
  function outcomeMetadata(){
    const original=linkedSituation||board.sourceSituation||board.situationMetadata||{};
    const runnerOutcomes=['first','second','third'].filter(base=>board.runners[base]).map(base=>{
      const previous=original.runnerOutcomes?.find(r=>r.startingBase===base)||{};
      const value=runnerResults[base]||'hold';
      const outcome={...previous,startingBase:base,result:value,taggedUp:!!taggedUp[base]};
      delete outcome.outType;delete outcome.outOrder;
      if(value==='out'){outcome.outType=outDetails[base].type||'other';if(outDetails[base].order)outcome.outOrder=outDetails[base].order;}
      return outcome;
    });
    const playOutcome={...original.playOutcome,result,batterResult,outsRecorded:Number(outsRecorded),reviewStatus:confirmed?'ready':'needs_review'};
    delete playOutcome.batterOutType;delete playOutcome.batterOutOrder;
    if(batterResult==='out'){playOutcome.batterOutType=outDetails.batter.type||'other';if(outDetails.batter.order)playOutcome.batterOutOrder=outDetails.batter.order;}
    return {playOutcome,runnerOutcomes,batterAdvance:{at_bat:0,out:0,first:1,second:2,third:3,home:4}[batterResult]};
  }
  function convertBoard(){
    try{
      const trainingIssues=trainingPlayIssues(board);if(trainingIssues.length)throw new Error(trainingIssues.join(' '));
      if(!board.battedBall&&!board.delivery)throw new Error('Add contact or a pitch before converting.');
      const situation=toSituation(board,outcomeMetadata());
      restoreSituation(situation,null);
      message='Training draft opened. Review its scoring targets and outcomes before publishing.';
    }catch(error){message=error.message;}
  }
  async function publish(){busy=true;try{
    if(!board.battedBall&&!board.delivery) throw new Error('Add contact or a pitch before submitting.');
    if(!confirmed) throw new Error('Confirm the play and runner outcomes before submitting.');
    const trainingIssues=trainingPlayIssues(board);if(trainingIssues.length)throw new Error(trainingIssues.join(' '));
    const issues=previewIssues();if(issues)throw new Error(issues);
    const situation=draftSituation();
    if(reviewIssues.length)throw new Error(reviewIssues.join(' '));
    if (data.designDraft) {
      const {intent,key,revision:sourceRevision} = data.designDraft;
      await request('/api/design', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        action:intent === 'propose' ? 'change_proposal' : 'create_variation',
        type:data.designScope.type,id:data.designScope.id,sourceKey:key,sourceRevision,situation,
      })});
      pendingSituation=false;
      cleanSnapshot=editorSnapshot();
      window.location.assign('/workspace/design?' + new URLSearchParams({type:data.designScope.type,id:data.designScope.id,
        ...(intent === 'propose' ? {view:'submissions'} : {})}));
      return;
    }
    let value;
    if(data.canPublish){
      const creating=!Number.isInteger(Number(situation.revision))||Number(situation.revision)<1;
      if(!data.designScope&&data.role==='coach'&&!creating){
        const usage=await request(`/api/situations/${encodeURIComponent(situation.key)}/usage`);
        if(!window.confirm(`Publish changes to the shared Situation? Team Situation Libraries using it: ${(usage.teams||[]).map(t=>t.name).join(', ')||'None'}.`))return;
      }
      if (data.designScope) {
        value = await request('/api/design', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'publish', type: data.designScope.type, id: data.designScope.id, revision: situation.revision, situation }) });
      } else {
        value=await request(creating?'/api/situations':`/api/situations/${encodeURIComponent(situation.key)}`,{method:creating?'POST':'PUT',headers:{'Content-Type':'application/json',...(creating?{}:{'If-Match':String(situation.revision)})},body:JSON.stringify(situation)});
      }
      linkedSituation=clone(value.record);situationBaseline=clone(value.record);board.sourceSituation=clone(value.record);pendingSituation=false;cleanSnapshot=editorSnapshot();
      history=emptyHistory();message=creating?'Situation published.':'Situation changes published.';showPublishNotice(message);
    }
  }catch(e){message=e.message;}finally{busy=false;}}
  function openSituationAfterSubmission(){
    restoreSituation(situationBaseline||linkedSituation,situationBaseline);
    pendingSituation=false;cleanSnapshot=editorSnapshot();
  }
  function restoreBoard(item){
    suggestionKind='current';suggestionsOpen=false;
    trainingDetails=null;linkedSituation=null;situationBaseline=null;pendingSituation=false;rationale='';
    hydrate(item.board);
    boardId=item.id;revision=item.revision;
    selectEditorPanel('timeline');
    cleanSnapshot=editorSnapshot();message='Board loaded.';
  }
  function importBoard(text){
    const imported=importBoardFile(text);if(!allowReplace())return false;
    if(presenting)exitPresentation();
    hasEditor=true;libraryReturnToMain=false;
    restoreBoard({board:imported,id:'',revision:0});pendingSituation=true;
    message='Board imported as a new draft. Review its name and play, then Save Board.';return true;
  }
  function moreAction(action){if(moreMenu)moreMenu.open=false;action();}
  function boardCopy(){
    const name=window.prompt('Name for the new Board copy',`${board.title.slice(0,110)} copy`);if(!name?.trim())return;if(name.trim().length>120){message='Enter a Board name of 1–120 characters.';return;}
    const copy=clone(board);copy.title=name.trim();copy.sourceSituation=null;copy.situationMetadata=outcomeMetadata();
    restoreBoard({board:copy,id:'',revision:0});pendingSituation=true;
    message='Independent Board copy opened. Save Board when ready.';
  }
  function exportBoard(){
    try{
      const text=exportBoardFile({...board,situationMetadata:outcomeMetadata()});
      const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download=boardFileName(board.title);link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);message='Board exported.';
    }catch(error){message=error.message;}
  }
  async function libraryAction(item,action,name){
    if(action==='new')return newPlay();
    if(!allowReplace())return false;
    const record=await request(`/api/play-library/${item.type}/${encodeURIComponent(item.id)}`);
    hasEditor=true;libraryReturnToMain=action==='present';
    if(action==='duplicate'){
      const copy=copyLibraryPlay(item.type,item.type==='board'?record.board:record,name,`copy-${crypto.randomUUID()}`);
      if(item.type==='board'){restoreBoard({board:copy,id:'',revision:0});pendingSituation=true;}
      else restoreSituation(copy,null);
      message='Independent copy opened. Save or publish this draft when ready.';
      return true;
    }
    if(item.type==='board')restoreBoard(record);
    else restoreSituation(record);
    if(action==='present'&&!enterPresentation('library'))throw new Error(message);
    return true;
  }

  async function deleteBoard(){
    if(!window.confirm(`Delete Board “${board.title}”? This cannot be undone.`))return;
    busy=true;
    try{
      await request(`/api/play-library/board/${encodeURIComponent(boardId)}`,{method:'DELETE',headers:{'If-Match':String(revision)}});
      hydrate(newDesignerBoard());
      boardId='';
      revision=0;
      pendingSituation=false;
      cleanSnapshot=editorSnapshot();
      hasEditor=false;
      libraryOpen=true;
    }catch(error){
      message=error.message;
    }finally{
      busy=false;
    }
  }
  async function archiveSituation(){
    busy=true;try{
      const usage=await request(`/api/situations/${encodeURIComponent(linkedSituation.key)}/usage`);
      if(!window.confirm(`Archive Situation “${linkedSituation.title}”? Team Situation Libraries using it: ${(usage.teams||[]).map(team=>team.name).join(', ')||'None'}. Existing history is retained; the open draft will remain available.`))return;
      await request(`/api/situations/${encodeURIComponent(linkedSituation.key)}`,{method:'DELETE',headers:{'If-Match':String(linkedSituation.revision)}});
      const copy=copyLibraryPlay('situation',draftSituation(),board.title,`copy-${crypto.randomUUID()}`);linkedSituation=copy;situationBaseline=null;board.sourceSituation=clone(copy);pendingSituation=true;message='Situation archived. The open draft can be published as a new Situation.';
    }catch(e){message=e.message;}finally{busy=false;}
  }

</script>

<svelte:head><title>Coach Board — Diamond Defence</title></svelte:head>
{#snippet editorNameField()}
        <label>{trainingMode?'Situation name':'Board name'} <input disabled={busy} maxlength="120" bind:value={board.title} /></label>
        {#if suggestedName&&suggestedName!==board.title}
          <div class="name-suggestion">
            <p>Suggested name — {suggestedName}</p>
            <button disabled={busy} onclick={()=>board.title=suggestedName}>Use suggested name</button>
          </div>
        {/if}
{/snippet}
{#snippet fieldingControls()}
                <label>Fielding method <select value={hitFielding(board.battedBall)} onchange={e=>changeHitField('fielding',e.currentTarget.value)}>
                  {#if board.battedBall.type!=='ground_ball'}<option value="caught">Caught in the air</option>{/if}
                  <option value="ground">Fielded on the ground</option>
                </select></label>
                {#if board.battedBall.fielding===undefined}<button onclick={()=>changeHitField('fielding',hitFielding(board.battedBall))}>Confirm fielding method</button><p>This older play uses a default fielding method. Confirm it to clear the library review flag.</p>{/if}
                <label>Ball fielder <select value={board.battedBall.fielder||''} onchange={e=>{edit();if(e.currentTarget.value)board.battedBall.fielder=e.currentTarget.value;else delete board.battedBall.fielder;}}><option value="">Nearest fielder</option>{#each POSITIONS as id}<option value={id}>{id}</option>{/each}</select></label>
                {#if baselineWarnings.length||pickupSuggestion}
                <details class="action-category fielding-suggestions"><summary>Fielding suggestions{baselineWarnings.length?` · ${baselineWarnings.length} to review`:''}</summary>
                {#if baselineWarnings.length}<ul aria-label="Ground pickup and relay suggestions">{#each baselineWarnings as warning}<li>{warning}</li>{/each}</ul>{/if}
                {#if pickupSuggestion}
                  <div class="pickup-suggestion">
                    <p><strong>{pickupSuggestion.assigned?'Assigned':'Suggested'} ground pickup: {pickupSuggestion.fielder}</strong></p>
                    <p>{pickupSuggestion.bounce?'Landing and a low forward bounce lead into the pickup point.':'The ground ball rolls into the pickup point.'} {pickupSuggestion.existing?'Existing fielder routes will be preserved.':'Adds an approach after ground travel settles.'}</p>
                    <div class="button-row"><button aria-pressed={showPickupSuggestion} onclick={()=>showPickupSuggestion=!showPickupSuggestion}>{showPickupSuggestion?'Hide points':'Show landing / pickup'}</button><button onclick={previewPickupSuggestion}>Preview suggested pickup</button><button onclick={stopPickupPreview}>Stop preview</button><button onclick={applyPickupSuggestion}>Apply ground pickup suggestion</button></div>
                  </div>
                {/if}
                </details>
                {/if}
{/snippet}
{#snippet timingBaselineControls()}
 <div class="playback-policy"><p>{board.playbackPolicy==='events-v1'?'Shared event playback: movements overlap; coach-selected outcomes guide automatic timing.':'This saved play retains its legacy step timing.'}</p>{#if board.playbackPolicy!=='events-v1'}<button onclick={()=>{edit();board.playbackPolicy='events-v1';message='Shared event playback enabled. Preview before saving; routes and outcomes are unchanged.';}}>Use shared event playback</button>{/if}</div>
 {#if board.playbackPolicy==='events-v1'&&fieldingSummary?.timingAdjustments?.length}<details><summary>Automatic timing corrections</summary><p>Playback uses these corrections; your drawn routes and saved timing preferences stay unchanged.</p><ul>{#each fieldingSummary.timingAdjustments as adjustment}<li>{adjustment}</li>{/each}</ul></details>{/if}
 <details class="timing-review"><summary>Timing baseline · provisional</summary>
  <p>Normal teaching playback seconds, measured from contact. Keep #1 as a reference while reviewing #2 and a longer outfield play.</p>
  <label>Throw timing defaults <select value={board.timingProfile||'existing'} onchange={e=>{edit();if(e.currentTarget.value===TIMING_PROFILE)board.timingProfile=TIMING_PROFILE;else delete board.timingProfile;}}><option value="existing">Existing timing</option><option value={TIMING_PROFILE}>Distance suggestions v1 (provisional)</option></select></label>
  <p>{board.playbackPolicy==='events-v1'?'Authored timing is a starting preference. Automatic corrections can adjust it to demonstrate the selected outcomes.':'Authored throw overrides take priority.'}</p>
  <button onclick={applySharedBaselineDefaults}>Apply missing baseline defaults</button>
  {#if baselineWarnings.length}<ul aria-label="Animation baseline suggestions">{#each baselineWarnings as warning}<li>{warning}</li>{/each}</ul>{/if}
  <label>Timing viewpoint <select bind:value={reviewView}><option value="coach">Coach Board</option><option value="main">Play</option></select></label>
  <details><summary>Suggested throw distance table</summary><table><thead><tr><th>Distance (field units)</th><th>Flight (seconds)</th></tr></thead><tbody>{#each THROW_DISTANCE_TABLE as row}<tr><td>{row.distance} · {row.label}</td><td>{row.seconds.toFixed(1)}</td></tr>{/each}</tbody></table><p>Times interpolate smoothly between distances. Ground pickup gather: 0.36 s; relay transfer: 0.28 s. These are teaching defaults, not measured baseball standards.</p></details>
  {#if timingReport}
   <table><caption>{timingReport.view} event timing</caption><thead><tr><th>Event</th><th>Seconds</th>{#if timingComparison}<th>Change</th>{/if}</tr></thead><tbody>{#each timingComparison||timingReport.rows as row}<tr><td>{row.event} {row.details}</td><td>{row.seconds.toFixed(2)}</td>{#if timingComparison}<td>{row.delta===null?'New':`${row.delta>0?'+':''}${row.delta.toFixed(2)} s`}</td>{/if}</tr>{/each}</tbody></table>
   {#if timingReport.readiness?.length}<table><caption>Ready before responsibility becomes relevant</caption><thead><tr><th>Player / responsibility</th><th>Arrival</th><th>Needed by</th><th>Status</th></tr></thead><tbody>{#each timingReport.readiness as check}<tr><td>{check.actor} · {check.duty}</td><td>{check.arrivalSeconds.toFixed(2)} s</td><td>{check.dueSeconds.toFixed(2)} s</td><td>{check.status}</td></tr>{/each}</tbody></table><p>Suggested coaching checkpoints inferred from routes. These do not change scoring or make the relay wait for backups.</p>{/if}
   <table><caption>Throw legs</caption><thead><tr><th>Leg</th><th>Distance</th><th>Flight</th><th>Wait before release</th></tr></thead><tbody>{#each timingReport.throws as leg}<tr><td>{leg.from} → {leg.to}<small>{leg.source}</small></td><td>{leg.distance}</td><td>{leg.flightSeconds.toFixed(2)} s</td><td>{leg.transferSeconds.toFixed(2)} s</td></tr>{/each}</tbody></table>
   {#if timingReport.separation.length}<table><caption>Ball-to-fielder separation (field units)</caption><thead><tr><th>Moment</th><th>Separation</th></tr></thead><tbody>{#each timingReport.separation as sample}<tr><td>{sample.label}</td><td>{sample.distance}{sample.distance<timingReport.clearance?' · Review overlap':''}</td></tr>{/each}</tbody></table><p>Overlap is a visual review cue, not a failed play. Check landing and bounce in playback.</p>{/if}
   {#if timingReport.warning}<p role="note">{timingReport.warning}</p>{/if}
   <label>Baseline name <input bind:value={baselineName} placeholder="S01 · ground pickup v1" maxlength="120" /></label>
   <button onclick={downloadTimingBaseline}>Download timing baseline</button>
   <label>Compare saved baseline <input type="file" accept=".json,application/json" onchange={loadTimingBaseline} /></label>
   {#if loadedBaseline}<p>Comparing with {loadedBaseline.name}</p><button onclick={()=>loadedBaseline=null}>Clear timing comparison</button>{/if}
  {/if}
  {#if baselineError}<p role="alert">{baselineError}</p>{/if}
 </details>
{/snippet}
{#snippet runningControls()}
      {#if !board.delivery||board.battedBall}<label>Hit result <select value={board.running?.result||'single'} onchange={e=>changeRunningResult(e.currentTarget.value)}>{#each RUN_RESULTS as value}<option value={value}>{value.replaceAll('_',' ')}</option>{/each}</select></label>{/if}
      {#each ['batter','first','second','third'].filter(id=>board.runners[id]) as id}
        <label>{id==='batter'?'Batter destination':`Runner on ${id} destination`} <select id={`advance-${id}`} disabled={hasCustomRunning(board,id)} value={runningDestination(board,id)} onchange={e=>changeRunningDestination(id,e.currentTarget.value)}>{#each (id==='batter'?(board.delivery&&!board.battedBall?['hold']:['first','second','third','home','out']):id==='first'?['hold','second','third','home','out']:id==='second'?['hold','third','home','out']:['hold','home','out']) as destination}<option value={destination}>{destination}</option>{/each}</select></label>
        {#if hasCustomRunning(board,id)}<p>{id}: Custom route</p><button onclick={()=>askEdit({kind:'automaticRunning',actor:id},'Automatic running enabled.')}>Use automatic running for {id}</button>{/if}
      {/each}
{/snippet}
{#snippet outcomeAction()}
  <li class:action-open={outcomesOpen}>
    <button aria-expanded={outcomesOpen} aria-label="Edit play outcomes" onclick={()=>toggleActionEditor('outcomes')}>
      <span><strong>Play outcomes</strong><small>{Object.keys(board.runners).map(id=>`${id==='batter'?'Batter':`Runner ${id}`} → ${runningDestination(board,id)}`).join(' · ')}</small></span>
      <span class="action-edit">{outcomesOpen?'Done':'Edit'}</span>
    </button>
    {#if outcomesOpen}
      <div class="board-controls inline-fields">
        {#if trainingMode}{@render outcomes()}{:else}{@render runningControls()}{/if}
      </div>
    {/if}
  </li>
{/snippet}
{#snippet recordedAction(action)}
  {#if action.kind==='hit'}
    <li class:action-open={ballEditor}>
      <button aria-expanded={ballEditor} onclick={()=>toggleActionEditor('ball')} aria-label="Edit batted ball action"><span><strong>Batted ball</strong><small>{board.battedBall.type.replaceAll('_',' ')} · {(trainingMode?result:board.running?.result||'single').replaceAll('_',' ')}</small></span><span class="action-edit">{ballEditor?'Done':'Edit'}</span></button>
      {#if ballEditor}
        <div class="board-controls inline-fields">
          {#if !stepBall}<label>Batted-ball type <select bind:value={ballType} onchange={e=>changeHitField('type',e.currentTarget.value)}>{#each BALL_TYPES as type}<option value={type}>{type.replaceAll('_',' ')}</option>{/each}</select></label>{/if}
          {@render fieldingControls()}
          {#if fieldingSummary?.fielder}<p>{fieldingSummary.fielder} {fieldingSummary.caught?'catches':'fields'} the ball after {((fieldingSummary.fieldingTime-fieldingSummary.contactTime)/(1000*TEACHING_PLAYBACK_RATE)).toFixed(1)} seconds from contact at Normal speed.</p>{/if}
          {#if fieldingSummary?.fieldingWarning}<p role="note">{fieldingSummary.fieldingWarning}</p>{/if}

        </div>
      {/if}
    </li>
  {:else if action.kind==='move'}
    {@const segment=board.movements[action.id][action.index]}
    {@const expanded=movementEditor?.id===action.id&&movementEditor.index===action.index}
    <li class:action-open={expanded}>
      <button aria-expanded={expanded} onclick={()=>openStepMovement(action.id,action.index)} aria-label={`${action.id} · Movement ${action.index+1}`}><span><strong>{action.id} · Movement {action.index+1}</strong><small>{cueLabel(action.cue)} · {segment.durationMs===undefined?'Automatic':'Custom duration'}</small></span><span class="action-edit">{expanded?'Done':'Edit'}</span></button>
      {#if expanded}
        <div class="board-controls inline-fields">
              <label>Start movement <select aria-label="Start movement" value={conditionValue(segment,action.index)} onchange={e=>{edit();board.steps=[...steps];segment.stepId=stepId;segment.start=parseCondition(e.currentTarget.value);}}>
                {#if isAuthoredStep(stepId)}<option value="step">At the start of this step</option>{/if}
                {#each eventOptions(board,action.index) as option}<option value={option.value}>{option.label}</option>{/each}
              </select></label>
          <p class="duration-summary"><strong>{segment.durationMs===undefined?'Automatic duration':'Custom duration'}</strong>{resolvedMovementSeconds(action.id,action.index)!==null?` · ${resolvedMovementSeconds(action.id,action.index)} s in preview`:''}<small>Playback keeps the selected start cue and adjusts pace to show the chosen outcome.</small></p>
          <details class="action-category">
            <summary>Timing options</summary>
            <div class="board-controls">
              <label>Movement timing <select aria-label="Movement timing" value={segment.durationMs===undefined?'automatic':'custom'} onchange={e=>changeTiming(segment,e.currentTarget.value)}><option value="automatic">Automatic</option><option value="custom">Custom duration</option></select></label>
              {#if segment.durationMs!==undefined}<label>Duration at Normal speed (seconds) <input type="number" min="1" max="120" step="0.1" value={segment.durationMs/(1000*TEACHING_PLAYBACK_RATE)} onchange={e=>changeDuration(segment,e)} /></label>{/if}
            </div>
          </details>
          <button aria-pressed={!!redraw} onclick={()=>{stop();redrawArmed=!redrawArmed;}}>{redraw?'Cancel redraw':'Redraw route'}</button>
          <div class="button-row">
            <button disabled={segment.path.length<3} onclick={()=>cleanMovement(segment,true)}>Straighten path</button>
            <button disabled={segment.path.length<3} onclick={()=>cleanMovement(segment,false)}>Smooth curve</button>
          </div>
          {#if trainingMode&&POSITIONS.includes(action.id)}
            <details class="training-scoring-tools">
              <summary>Scoring settings</summary>
              <div class="board-controls">
                {@render targetToggle(action.id)}
                {#if trainingDetails.targets[action.id].enabled!==false}{@render targetControls(action.id,stepId)}{/if}
              </div>
            </details>
  {/if}
          <button onclick={()=>deleteMovement(action.id,action.index)}>Delete Movement</button>
        </div>
      {/if}
    </li>
  {:else}
    {@const leg=action.leg}
    {@const key=leg.stage?'playSeq2':'playSeq'}
    {@const vertex=leg.index-(leg.stage?Math.max(0,board.playSeq.length-1):0)}
    <li class:action-open={throwEditor===leg.index}>
      <button aria-expanded={throwEditor===leg.index} onclick={()=>toggleActionEditor('throw',leg.index)} aria-label={`${leg.from} → ${leg.to}`}><span><strong>{!canThrowAfterHit&&leg.from==='P'?'Pickoff':'Throw'}</strong><small>{leg.from} → {leg.to}</small></span><span class="action-edit">{throwEditor===leg.index?'Done':'Edit'}</span></button>
      {#if throwEditor===leg.index}
          {@const timing=timingFor(leg)}
          {@const compiled=fieldingSummary?.throws.find(item=>item.index===leg.index)}
        <div class="board-controls inline-fields">
          <label>Thrower <select value={leg.from} onchange={e=>{editThrow(leg,'from',e.currentTarget.value);e.currentTarget.value=leg.from;}}>{#each POSITIONS as id}<option value={id} disabled={id===leg.to||id===board[key][vertex-2]}>{id}</option>{/each}</select></label>
          <label>Receiver <select value={leg.to} onchange={e=>{editThrow(leg,'to',e.currentTarget.value);e.currentTarget.value=leg.to;}}>{#each POSITIONS as id}<option value={id} disabled={id===leg.from||id===board[key][vertex+1]}>{id}</option>{/each}</select></label>
          <details class="action-category"><summary>Timing options</summary><div class="board-controls">
          <p>Timing at Normal teaching playback. {timing?'Authored override':(board.playbackPolicy==='events-v1'||board.timingProfile===TIMING_PROFILE)?'Distance suggestion':'Existing default'}.</p>
          <label>Throw flight (seconds) <input type="number" min="0.2" max="20" step="0.05" value={(timing?.durationMs||compiled?.duration||220)/NORMAL_SECOND} onchange={e=>setThrowTiming(leg,'durationMs',e.currentTarget.value)} /></label>
          <label>Gather / transfer (seconds) <input type="number" min="0" max="8" step="0.05" value={(timing?.transferMs??defaultTransfer(leg))/NORMAL_SECOND} onchange={e=>setThrowTiming(leg,'transferMs',e.currentTarget.value)} /></label>
          {#if timing}<button onclick={()=>clearThrowTiming(leg)}>Use default throw timing</button>{/if}
          </div></details>
          <button onclick={()=>deleteThrow(leg)}>Delete throw</button>
        </div>
      {/if}
    </li>
  {/if}
{/snippet}
{#snippet targetToggle(id)}
  {@const target=trainingDetails.targets[id]}
  <label><input type="checkbox" checked={target.enabled!==false} onchange={event=>toggleTarget(id,event.currentTarget.checked)} /> Enable scoring target</label>
{/snippet}
{#snippet targetControls(id,movementId=undefined)}
  {@const target=trainingDetails.targets[id]}
    <label>Target center <select value={target.follow||'saved'} onchange={event=>setTargetLink(id,event.currentTarget.value,movementId||target.followStep)}>
      {#if !target.follow}<option value="saved" disabled>Saved position</option>{/if}
      <option value="final" disabled={!board.movements[id]?.length}>Follow final movement</option>
      {#if movementId}<option value="step">Use this endpoint</option>
      {:else if target.follow==='step'}<option value="step">Follow selected movement</option>{/if}
    </select></label>
    {#if movementId&&target.follow==='step'&&target.followStep!==movementId}
      <button onclick={()=>setTargetLink(id,'step',movementId)}>Use this endpoint</button>
    {/if}
    <label>Target tolerance slider <input type="range" min="5" max="400" step="1" bind:value={target.tol} /></label>
    <label>Target tolerance <input type="number" min="5" max="400" step="1" bind:value={target.tol} /></label>
    <label>Position notes <textarea value={target.notes??target.note??''} oninput={event=>{
      target.notes=event.currentTarget.value;
      delete target.note;
    }}></textarea></label>
{/snippet}
{#snippet outControls(actor,label)}
  <label>{label} out type <select bind:value={outDetails[actor].type} onchange={()=>confirmed=false}>
    <option value={undefined}>Other (default)</option>
    {#each outTypes as [value,text]}<option {value}>{text}</option>{/each}
  </select></label>
  <label>{label} out order <select bind:value={outDetails[actor].order} onchange={()=>confirmed=false}>
    <option value={undefined}>Unspecified</option>
    {#each [1,2,3] as value}<option {value}>{value}</option>{/each}
  </select></label>
{/snippet}
{#snippet outcomes()}
    <label>Play result <select value={result} onchange={e=>changePlayResult(e.currentTarget.value)}>{#each playResults as value}<option value={value}>{value.replaceAll('_',' ')}</option>{/each}</select></label>
    {#if board.battedBall}<button aria-expanded={suggestionsOpen} onclick={()=>suggestionsOpen=!suggestionsOpen}>Review suggested outcomes</button>{/if}
    {#if suggestionsOpen&&outfieldPlan}
      <section class="outfield-suggestions" aria-label="Suggested outfield outcomes">
        <label>Teaching setup <select bind:value={suggestionKind}>
          <option value="current">Use selected play result</option>
          <option value="routine">Routine single</option>
          <option value="past">Ball past the outfielder</option>
          <option value="caught" disabled={board.battedBall?.type==='ground_ball'}>Caught ball</option>
        </select></label>
        <p>Suggested result: <strong>{outfieldPlan.outcomes.playOutcome.result.replaceAll('_',' ')}</strong></p>
        <table><caption>Proposed runner destinations</caption><thead><tr><th>Runner</th><th>Destination</th></tr></thead><tbody>
          <tr><th>Batter</th><td>{protectedSuggestionRoute('batter')?'Keep custom route':outfieldPlan.outcomes.playOutcome.batterResult}</td></tr>
          {#each outfieldPlan.outcomes.runnerOutcomes as runner}<tr><th>Runner on {runner.startingBase}</th><td>{protectedSuggestionRoute(runner.startingBase)?'Keep custom route':runner.result}{runner.taggedUp&&!protectedSuggestionRoute(runner.startingBase)?' (tag up)':''}</td></tr>{/each}
        </tbody></table>
        <p>Defensive target: <strong>{outfieldPlan.target}</strong></p>
        <p>{outfieldPlan.note}</p>
        <p>These are teaching suggestions. Runner speed, outfield arms, and the developing play may change the decision. Defensive routes and throws stay as authored.</p>
        <button disabled={protectedSuggestionRoute('batter')||['first','second','third'].some(base=>board.runners[base]&&protectedSuggestionRoute(base)&&outfieldPlan.outcomes.playOutcome.result!==result)} onclick={applyOutfieldSuggestions}>Apply suggested outcomes</button>
        {#if protectedSuggestionRoute('batter')||['first','second','third'].some(base=>board.runners[base]&&protectedSuggestionRoute(base)&&outfieldPlan.outcomes.playOutcome.result!==result)}<p>Keep the current result for custom routes, or switch those routes to automatic running before applying a different result.</p>{/if}
      </section>
    {/if}
    <label>Batter result <select bind:value={batterResult} disabled={caughtInAir} onchange={()=>{confirmed=false;updateRunningOutcomes();}}>{#each (board.delivery&&!board.battedBall?['at_bat']:caughtInAir?['out']:['out','first','second','third','home']) as value}<option value={value}>{value==='at_bat'?'Remains at bat':value}</option>{/each}</select></label>
    {#if batterResult==='out'&&!caughtInAir}{@render outControls('batter','Batter')}{/if}
    <label>Outs recorded <select bind:value={outsRecorded} onchange={()=>confirmed=false}>{#each (caughtInAir?[1,2,3].slice(0,3-board.outs):[0,1,2,3]) as value}<option value={value}>{value}</option>{/each}</select></label>
    {#each ['first','second','third'].filter(base=>board.runners[base]) as base}
      <label>Runner on {base}<select value={runnerResults[base]} onchange={e=>{runnerResults[base]=e.currentTarget.value;confirmed=false;updateRunningOutcomes();}}>
        {#each ['hold',...['second','third'].slice(['first','second','third'].indexOf(base)),'home','out'] as value}<option {value}>{value}</option>{/each}
      </select></label>
      {#if runnerResults[base]==='out'}{@render outControls(base,`Runner on ${base}`)}{/if}
      <label><input type="checkbox" bind:checked={taggedUp[base]} onchange={()=>confirmed=false} /> Runner on {base} tagged up</label>
    {/each}
{/snippet}
{#snippet presentationPlayback()}
  <div class="presentation-corner-playback" role="group" aria-label="Presentation playback">
    <p id="playback-controls-help" class="playback-controls-help" role="status">{presentationControlsOpen ? 'Close controls to play' : ''}</p>
    <button class="presentation-quick-play" disabled={presentationControlsOpen} aria-describedby={presentationControlsOpen?'playback-controls-help':undefined} aria-label={running?'Pause presentation':'Play presentation'} title={running?'Pause':'Play'} onclick={()=>teach('toggle')}><svg viewBox="0 0 24 24" aria-hidden="true">{#if running}<path d="M9 5H5v14h4zM19 5h-4v14h4z"/>{:else}<path d="m8 5 11 7-11 7z"/>{/if}</svg><span>{running?'Pause':'Play'}</span></button>
    <button class="presentation-quick-replay" disabled={presentationControlsOpen} aria-describedby={presentationControlsOpen?'playback-controls-help':undefined} aria-label="Replay presentation" title="Replay" onclick={()=>teach('restart')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.6 6.4M3 4v7h7"/></svg><span>Replay</span></button>
  </div>
{/snippet}
{#snippet teachingTools(compact=false)}
  <div class="teaching-tools" role="group" aria-label="Teaching views">
    <details class="focus-picker"><summary>Focus: {focusPlayers.length?focusPlayers.join(', '):'All Players'}</summary><div class="focus-options" role="group" aria-label="Focus positions"><button onclick={()=>focusPlayers=[]}>All Players</button>{#each POSITIONS as id}<label><input type="checkbox" value={id} bind:group={focusPlayers} />{id}</label>{/each}</div></details>
    {#if compact}<label class="teaching-speed">Speed <select bind:value={speed} onchange={()=>playback.setSpeed(Number(speed))}><option value={0.5}>Slow · 0.5×</option><option value={1}>Normal · 1×</option><option value={2}>Fast · 2×</option></select></label>{/if}
    <label><input type="checkbox" bind:checked={showTargets} /> Show Targets</label>
    <label><input type="checkbox" bind:checked={showMovementPaths} /> Show Movement Paths</label>
  </div>
{/snippet}
<section id="screenSizeGate" class="screen-size-gate" aria-labelledby="screenSizeGateTitle">
  <div class="screen-size-gate-card">
    <span class="eyebrow">Larger screen required</span>
    <h1 id="screenSizeGateTitle">Open Diamond Defence on a tablet or computer</h1>
    <p>Please use a tablet or computer in landscape mode so the field, player tokens, and coaching notes are easy to see and use.</p>
    <p class="screen-size-gate-hint">Rotate a tablet to landscape, maximize the browser window, or continue on a larger device.</p>
  </div>
</section>
<div class:editor-shell-active={hasEditor&&!presenting}>
{#if hasEditor&&!presenting}
  <div class="editor-app-header"><AppNavigation user={data.navigationUser} active={data.designScope||trainingMode?'design':'board'} onnavigate={navigateFromPresentation} onboard={()=>{if(!allowReplace())return;playback?.pause();leaving=true;window.location.assign('/?boardLibrary=1');}} /></div>
{/if}
<main hidden={!hasEditor} class="board-workspace" class:presentation={presenting} class:controls-collapsed={presenting&&!presentationControlsOpen}>
  {#if presenting}
    <div class="presentation-app-header"><AppNavigation user={data.navigationUser} onboard={()=>exitPresentation('library')} onnavigate={navigateFromPresentation}/></div>
  {/if}
  <div class="board-layout" bind:this={layout}>

  <div class="field-workspace" class:has-field-mode={!!fieldMode} inert={busy}>
  {#if !presenting}
  <header class="board-header">
    <div class="board-identity"><h1>{linkedSituation?.displayCode?linkedSituation.displayCode+' · ':''}{board.title?.trim()||'New situation'}</h1><span>{data.designScope?`${data.designScope.name}${data.designScope.type==='global'?'':' Library'}`:trainingMode?'Situation Library':'Board Library'}</span></div>
      <section class="board-controls board-save" aria-label="Board details">
        {#if dirty||(!boardId&&!linkedSituation)||publishNotice}<p class="save-status" role="status">{dirty?'Unsaved changes':!boardId&&!linkedSituation?'New Board · Not saved':publishNotice}</p>{/if}
        <div class="save-actions"><button id="browseLibrary" class="board-return" onclick={browseLibrary}>← Back to Library</button><button class="save-board" class:review-open={trainingMode && editorPanel==='review'} disabled={busy} onclick={()=>trainingMode?selectEditorPanel('review'):save()}>{linkedSituation?'Review changes':'Save Board'}</button>
          <details class="board-more" bind:this={moreMenu}><summary aria-label="More actions">⋯</summary><div class="more-options">
            <button onclick={()=>moreAction(exportBoard)}>Export Board</button>
            {#if linkedSituation}<button onclick={()=>moreAction(boardCopy)}>Save Board Copy</button>{:else if data.canPublish&&editorPanel!=='review'}<button onclick={()=>moreAction(()=>selectEditorPanel('review'))}>Create Situation</button>{/if}
            {#if boardId}<button onclick={()=>moreAction(deleteBoard)}>Delete Board</button>{/if}
            {#if linkedSituation?.revision&&data.role==='admin'}<button onclick={()=>moreAction(archiveSituation)}>Archive Situation</button>{/if}
          </div></details>
        </div>
      </section>
  </header>
  {/if}
  {#if !presenting&&board.playbackPolicy==='events-v1'&&fieldingSummary?.timingWarnings?.length}
    <div class="field-mode-banner" role="alert">{fieldingSummary.timingWarnings.join(' ')}</div>
  {/if}
  {#if !presenting&&!savingSituation&&editorPanel==='timeline'}
  <section class="board-controls playback-controls" aria-label="Playback controls">
    <div class="preview-main"><button onclick={()=>running&&!stepPreview?playback.pause():playbackAction('play')}>{running&&!stepPreview?'Pause':'Preview'}</button><button onclick={()=>playbackAction('restart')}>Replay</button><button id="presentBoard" onclick={()=>enterPresentation()}>Present</button></div>
    {#if editingStep&&(stepMovements.length||stepThrows.length||hitStep(board)===stepId)}
      <button onclick={previewStep}>{stepPreview&&running?'Pause step':'Preview this step'}</button>
    {/if}
    <label>Speed <select bind:value={speed} onchange={()=>playback?.setSpeed(Number(speed))}>{#each [0.5,1,2] as value}<option value={value}>{value}×</option>{/each}</select></label>
    <details class="preview-options"><summary>Preview options</summary><div class="button-row"><button onclick={()=>{try{controls().step(-1);}catch(e){message=e.message;}}}>Previous Step</button><button onclick={()=>{try{controls().step(1);}catch(e){message=e.message;}}}>Next Step</button></div>{@render teachingTools()}</details>
  </section>

  {/if}
  {#if fieldMode&&!presenting}
    <div class="field-mode-banner" role="status"><span>{fieldMode.text}</span><button onclick={cancelFieldMode}>{fieldMode.cancel}</button></div>
  {/if}
  <div class="board-field" class:previewing={!!frame} class:placing-point={stepBall} style:width={presenting?`${presentationWidth}px`:undefined} style:--corner-inset={`${presentationCorners.inset}px`} style:--corner-summary-width={`${presentationCorners.summaryWidth}px`} style:--corner-summary-height={`${presentationCorners.summaryHeight}px`} style:--corner-controls-width={`${presentationCorners.controlsWidth}px`} style:--corner-controls-height={`${presentationCorners.controlsHeight}px`} bind:this={field} role="group" aria-label="Baseball play field">
    <img src={fieldImage} alt="Baseball field" draggable="false" />
  {#if presenting}
    <div class="presentation-field-toolbar">
      <span class="presentation-mode-label">Coach Board</span>
      <div class="presentation-field-actions">
        <button id="presentationLibrary" onclick={()=>exitPresentation('library')}>Situation Library</button>

        <button class="presentation-controls-toggle" aria-label={presentationControlsOpen?'Hide presentation controls':'Show presentation controls'} title={presentationControlsOpen?'Hide controls':'Show controls'} aria-expanded={presentationControlsOpen} aria-controls="presentationControlsPanel" onclick={togglePresentationControls}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6"/></svg></button>
      </div>
      <aside id="presentationControlsPanel" hidden={!presentationControlsOpen} class="presentation-controls" aria-label="Coach controls">
        <div class="presentation-controls-heading"><h2>Coach controls</h2><button aria-label="Close coach controls" onclick={togglePresentationControls}>×</button></div>
        <div class="presentation-panel-content">
          <p role="status" aria-live="polite" class="presentation-status">{teachingStatus}</p>
          {@render teachingTools(true)}
          <button class="coaching-preferences-reset" onclick={resetCoachingPreferences}>Reset coaching preferences</button>
          {#if trainingMode&&trainingDetails.desc?.trim()}<details class="presentation-notes"><summary>Situation notes</summary><p>{trainingDetails.desc}</p></details>{/if}
          {#if presentationOrigin!=='library'}<button class="presentation-edit-return" onclick={()=>exitPresentation()}>Back to Designer</button>{/if}
        </div>
      </aside>
    </div>
  {/if}
    {#if presenting}
      <section class="presentation-corner-summary" aria-label="Current situation details">
        {#if trainingMode&&board.battedBall}<SituationSummary record={draftSituation()} showCategory={false} />{:else}<h2>{board.title}</h2>{/if}
      </section>
      {@render presentationPlayback()}

    {/if}
    <button class="field-surface" aria-label="Set batted-ball destination" tabindex={presenting||frame||(!stepBall||(!board.battedBall&&!newHitResult))?-1:0} aria-disabled={presenting||!!frame||(!stepBall||(!board.battedBall&&!newHitResult))} onclick={destination}></button>
    <svg class="board-throws" viewBox={`0 0 ${IMG_W} ${IMG_H}`} aria-hidden="true" bind:this={hitOverlay}></svg>
    <svg class="board-throws" viewBox={`0 0 ${IMG_W} ${IMG_H}`} aria-hidden="true">
      {#if movementPaths.length}{#each movementPaths as route (`${route.id}-${route.index}`)}<path class="board-movement-path" class:route-selected={movementEditor?.id===route.id&&movementEditor.index===route.index} data-position={route.id} d={route.path.map((p,i)=>`${i?'L':'M'} ${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--field-movement-path)" stroke-width="8" stroke-dasharray="1 20" stroke-linecap="round" style="filter:drop-shadow(0 1px 2px #071722)" opacity="0.85" />{/each}{/if}
    </svg>
    {#if trainingMode&&(movementEditor||recordingMovement&&drag||editorPanel==='challenge'&&scoringOpen)&&!frame&&!presenting}
      {#each Object.entries(resolvedTargets).filter(([id,target])=>target.enabled!==false&&(id===movementEditor?.id||id===drag?.id||scoringOpen)) as [id,target]}
        <span class="ghost-target training-scoring-target" style:left={`${target.x/IMG_W*100}%`} style:top={`${target.y/IMG_H*100}%`} style:width={`${target.tol*2/IMG_W*100}%`} title={`${id} scoring target`}>{id}</span>
      {/each}
    {/if}
    {#each finalTargets as [id,p] (id)}<span class="ghost-target" style:left={`${p.x/IMG_W*100}%`} style:top={`${p.y/IMG_H*100}%`} style:width={`${metrics.defender}px`} style:height={`${metrics.defender}px`} style:font-size={`${metrics.defenderFont}px`} aria-label={`${id} final target`}>{id}</span>{/each}
    {#each Object.entries(displayPositions) as [id,p] (id)}<button class:active-redraw={!presenting&&!frame&&redraw?.id===id} class:board-runner={!POSITIONS.includes(id)} class:movement-ready={(recordingMovement||redraw?.id===id)&&!presenting&&!frame} class={`board-token ${POSITIONS.includes(id)?'chip '+(['P','C'].includes(id)?'Battery':['LF','CF','RF'].includes(id)?'Outfield':'Infield'):'baseRunner'}`} class:chosen={!presenting&&(movementEditor?.id===id||selectingThrow&&stepThrowFrom===id)} class:relay-highlight={frame?.relayHighlights.has(id)||inspectedThrow?.from===id||inspectedThrow?.to===id} class:teaching-focus={focusPlayers.includes(id)} class:teaching-secondary={!!focusPlayers.length&&POSITIONS.includes(id)&&!focusPlayers.includes(id)} data-fielding-number={FIELDING_NUMBERS[id]} style:width={`${POSITIONS.includes(id)?metrics.defender:metrics.runner}px`} style:height={`${POSITIONS.includes(id)?metrics.defender:metrics.runner}px`} style:font-size={`${metrics.defenderFont}px`} style:left={`${p.x/IMG_W*100}%`} style:top={`${p.y/IMG_H*100}%`} aria-label={`${id} token`} tabindex={presenting||frame?-1:0} aria-disabled={presenting||!!frame} onpointerdown={e=>down(e,id)} onpointermove={move} onpointerup={up} onpointercancel={cancel} onclick={e=>tokenClick(e,id)}>{#if POSITIONS.includes(id)}{id}{#if frame?.relayOrder[id]}<span class="seq-badge" aria-hidden="true">{frame.relayOrder[id].join(', ')}</span>{/if}{:else}<span class="rlabel" style:font-size={`${metrics.runnerFont}px`}>{board.offenseNumbers[id]}</span>{#if frame?.runnerOutcomes?.[id]}<span class="runner-outcome-badge" data-result={frame.runnerOutcomes[id]} role="img" aria-label={runnerOutcomeLabel(frame.runnerOutcomes[id])} title={runnerOutcomeLabel(frame.runnerOutcomes[id])}>{@html runnerOutcomeSvg(frame.runnerOutcomes[id])}</span>{/if}{/if}</button>{/each}
    {#if showPickupSuggestion&&pickupSuggestion&&!frame&&!presenting}
      <span class="pickup-preview" style:left={`${pickupSuggestion.landing.x/IMG_W*100}%`} style:top={`${pickupSuggestion.landing.y/IMG_H*100}%`}>Landing</span>
      <span class="pickup-preview" style:left={`${pickupSuggestion.pickup.x/IMG_W*100}%`} style:top={`${pickupSuggestion.pickup.y/IMG_H*100}%`}>{pickupSuggestion.fielder} pickup</span>
    {/if}
    {#if inspectedThrow&&!frame}
      <span class="fielding-label">{inspectedThrow.from} → {inspectedThrow.to}</span>
    {/if}
    {#if visibleBall}
      {@const left=`${visibleBall.x/IMG_W*100}%`}
      {@const top=`${visibleBall.y/IMG_H*100}%`}
      {#if !presenting&&!frame&&!savingSituation&&editorPanel==='timeline'&&hitStep(board)===stepId&&!selectingThrow&&!stepBall&&!recordingMovement&&!redraw}
        <button class="ball-edit-target" class:ball-drag-ready={ballEditor} aria-label={ballEditor?'Drag batted ball':'Edit batted ball'} style:left style:top
          style:width={`${Math.max(28,metrics.ball)}px`} style:height={`${Math.max(28,metrics.ball)}px`}
          onpointerdown={startBallDrag} onpointermove={moveBallDrag} onpointerup={finishBallDrag}
          onpointercancel={cancelBallDrag} onlostpointercapture={cancelBallDrag}
          onclick={()=>{resetActionEditors();redrawArmed=false;ballEditor=true;}}></button>
      {/if}
      <span class="ball board-ball" class:is-thrown={!!frame?.ballThrow} class:has-stitches={metrics.ballStitches} style:left style:top style:scale={frame?.scale||1}
        style:width={`${metrics.ball}px`} style:height={`${metrics.ball}px`}
        aria-label="Baseball"></span>
    {/if}
  </div>
  </div>
    <aside inert={busy} hidden={presenting} class="card board-tools" aria-label="Coach Board tools" onfocusin={e=>textEditing(e,true)} onfocusout={e=>textEditing(e,false)}>

      <div class="editor-sidebar-heading"><h2>{trainingMode?'Situation editor':'Board editor'}</h2>
      </div>
      <nav class="editor-guide-nav" aria-label="Editor stages">
      {#each editorPanels as panel,index (panel.id)}
        <button aria-current={editorPanel===panel.id?'step':undefined} onclick={()=>selectEditorPanel(panel.id)}><span class="guide-stage-number">{index+1}</span><span>{panel.label}</span></button>
      {/each}
      </nav>
      <div class="editor-section-heading"><h3>{editorPanels.find(panel=>panel.id===editorPanel)?.label}</h3>
        <div class="edit-history" role="group" aria-label="Edit history"><button aria-label="Undo" title="Undo (Cmd/Ctrl+Z)" disabled={busy||!!drag||history.index<=0&&(!historyText||history.entries[history.index]===editorSnapshot())} onclick={()=>undoEdit(-1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button><button aria-label="Redo" title="Redo (Cmd/Ctrl+Shift+Z)" disabled={busy||!!drag||history.index>=history.entries.length-1||historyText&&history.entries[history.index]!==editorSnapshot()} onclick={()=>undoEdit(1)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg></button></div></div>
  {#if editorPanel==='timeline'&&!timelineListOpen&&currentStep}
    <section class="pinned-play-context" aria-label="Current play step">
      <div class="step-switcher"><button class="editor-all-steps" onclick={showStepList}>← All steps</button><span>Step {selectedStepIndex+1} of {steps.length}</span></div>
      <label class="step-picker">Play step <select aria-label="Play step" value={stepId} onchange={e=>selectStep(e.currentTarget.value)}>{#each steps as step}<option value={step.id}>{step.name}</option>{/each}</select></label>
      <div class="selected-step-context"><h2>{currentStep.name}</h2><small>{timelineSummary(currentStep.id)}</small></div>
      {#if activeActionTitle}<div class="active-action-context"><strong>Editing: {activeActionTitle}</strong><button onclick={()=>resetActionEditors()}>Done editing action</button></div>{/if}
    </section>
  {/if}
  <div class="editor-panel-content" bind:this={tools}>
  {#if editorPanel==='details'}<p class="workflow-hint">Name the {trainingMode?'situation':'Board'}, then set the starting positions and runners.</p>{:else if editorPanel==='setup'}<p class="workflow-hint">Set the starting picture before adding the play. Movement routes are edited in Build the play.</p>{/if}
  {#if editorPanel==='timeline'&&timelineListOpen}
  <section class="steps-sidebar" aria-label="Play steps">
    <p class="workflow-hint">Choose a step to edit its ball, movements and throws. Actions can overlap across steps.</p>
    {#if !steps.length}<div class="builder-empty-state"><strong>Start with the ball in play</strong><p>Create Contact, place the batted ball, then add movements and throws.</p><button onclick={()=>addStep(false,'Contact')}>Start with contact</button><button onclick={addPitch}>Start with a pitch (no contact)</button><small>Optional pre-pitch adjustments are available under Add Step.</small></div>{/if}
    <ol>

      {#each steps as step (step.id)}
        <li><button data-hit-step={hitStep(board)===step.id?'true':undefined} aria-current={(frame?.activeStep||stepId)===step.id?'step':undefined} onclick={()=>selectStep(step.id)}><span>{step.name}</span><small>{timelineSummary(step.id)}</small></button></li>
      {/each}
    </ol>
    <button class="add-step" disabled={steps.length>=MAX_STEPS} aria-expanded={addStepOpen}
      aria-controls={addStepOpen?'add-step-choices':undefined} onclick={()=>addStepOpen=!addStepOpen}>+ Add Step</button>
    {#if addStepOpen}
      <div id="add-step-choices" class="step-choices" role="group" aria-label="Step presets">
        <button onclick={()=>addStep()}>Blank step</button>
        {#if canAddBeforePitch}<button onclick={()=>addStep(true)}>Before the pitch</button>{/if}
      </div>
    {/if}
  </section>
  {/if}

  {#if editorPanel==='details'&&trainingMode}
    <section class="board-controls mode-controls" aria-label="Situation details">
      {@render editorNameField()}
      <label>Variant name <input bind:value={trainingDetails.audience.staffVariant} /></label>
      <label>Player context <textarea bind:value={trainingDetails.desc}></textarea></label>
      <label>Primary teaching category <select bind:value={trainingDetails.primaryCategory}>{#each TEACHING_CATEGORIES as category}<option value={category.id}>{category.label}</option>{/each}</select></label>
      <label>Difficulty <select bind:value={trainingDetails.difficulty}>{#each SITUATION_DIFFICULTIES as difficulty}<option value={difficulty.id}>{difficulty.label}</option>{/each}</select></label>
      <details class="categories-divisions">
        <summary>Categories &amp; divisions<small>{(trainingDetails.relatedCategories||[]).filter(id=>id!==trainingDetails.primaryCategory).length} related categories · {trainingDetails.suggestedDivisions?.length?trainingDetails.suggestedDivisions.length+' divisions selected':'No divisions selected'}</small></summary>
        <div class="categories-divisions-columns">
        <fieldset><legend>Related categories</legend>
        {#each TEACHING_CATEGORIES.filter(category=>category.id!==trainingDetails.primaryCategory) as category}
          <label><input type="checkbox" checked={trainingDetails.relatedCategories?.includes(category.id)} onchange={event=>{
            const categories=trainingDetails.relatedCategories||[];
            trainingDetails.relatedCategories=event.currentTarget.checked?[...categories,category.id]:categories.filter(id=>id!==category.id);
          }} />{category.label}</label>
        {/each}
        </fieldset>
        <fieldset><legend>Suggested divisions</legend>
        {#each Array.from({length:10},(_,index)=>index+9) as age}
          <label><input type="checkbox" value={age} bind:group={trainingDetails.suggestedDivisions} />{age}U</label>
        {/each}
        </fieldset>
        </div>
      </details>
    </section>
  {:else if editorPanel==='details'}
    <section class="board-controls mode-controls" aria-label="Board details">{@render editorNameField()}<p>Private Board</p></section>
  {:else if editorPanel==='challenge'&&trainingMode}
    <section class="board-controls mode-controls" aria-label="Player challenge"><p>Select a defender on the field or choose a fielder below to review its target.</p>
    <details class="training-scoring-tools">
      <summary>Expected throws</summary>
      <div class="board-controls">
        <p>Expected throw order — {[board.playSeq,board.playSeq2].filter(sequence=>sequence.length).map(sequence=>sequence.join(' → ')).join(' · ')||'Positioning only'}</p>
        {#if hasThrows}<button onclick={()=>{const step=throwStep(board,1);selectEditorPanel('timeline');selectStep(step);throwEditor=1;}}>Edit recorded throws</button>{/if}
      <label>Relay template <select disabled={!board.battedBall||!canReplaceThrows} value="" onchange={event=>{
        applyRelayTemplate(event.currentTarget.value);
        event.currentTarget.value='';
      }}>
        <option value="">Choose a relay</option>
        {#each relayTemplates as sequence}<option value={sequence.join(',')}>{sequence.join(' → ')}</option>{/each}
      </select></label>
      {#if !canReplaceThrows}<p>Change the movement timing linked to throws before replacing the sequence.</p>{/if}
      {#if hasThrows}
        <button disabled={!canReplaceThrows} onclick={()=>askEdit({kind:'replaceThrows',sequence:[],stepId:hitStep(board)},'Throw sequences cleared.')}>Clear throw sequences</button>
        <p>{[board.playSeq,board.playSeq2].filter(sequence=>sequence.length).map(sequence=>sequence.join(' → ')).join(' · ')}</p>
      {:else}<p>This situation currently scores positioning only.</p>{/if}
      <label>Throw sequence note <textarea bind:value={trainingDetails.seqNote}></textarea></label>
      {#if !board.battedBall&&!board.delivery}<p>Set contact or a pitch before adding throws.</p>{/if}
      </div>
    </details>
    <details class="training-scoring-tools" bind:open={scoringOpen}>
      <summary>Scoring targets</summary>
      <div class="board-controls">
        <label>Fielder <select bind:value={targetPosition}>{#each POSITIONS as id}<option value={id}>{id}</option>{/each}</select></label>
        {@render targetToggle(targetPosition)}
        {#if trainingDetails.targets[targetPosition].enabled!==false}{@render targetControls(targetPosition)}{/if}
      </div>
    </details>

    </section>
  {:else if editorPanel==='review'&&trainingMode}
  <section class="conversion" id="situation-conversion" aria-label="Review Situation changes"><div class="conversion-heading"><h2>Review Situation Changes</h2><button onclick={()=>selectEditorPanel('timeline')}>Back to play timeline</button></div>
    <p>Preview as player to test the opening play, positioning checks and Watch Solution with this unpublished draft.</p>
    {#if board.battedBall||board.delivery}<details class="library-card-preview"><summary>Library card preview</summary><SituationSummary record={draftSituation()} /></details>{/if}
    {@render timingBaselineControls()}
    {#if reviewIssues.length}<ul aria-label="Review issues">{#each reviewIssues as issue}<li>{issue}</li>{/each}</ul>{/if}
    {#if reviewWarnings.length}<details><summary>Coaching suggestions ({reviewWarnings.length})</summary><ul>{#each reviewWarnings as warning}<li>{warning}</li>{/each}</ul></details>{/if}
    {#if relatedLoadError}<p role="status">{relatedLoadError}</p>{/if}
    {#if relatedSituations.length}
      <details><summary>{linkedSituation.variationSourceKey?'Related variations':'Similar situations'} ({relatedSituations.length})</summary>
        <ul>{#each relatedSituations as item (item.key)}
          <li>
            <span>{item.displayCode||''} {item.title}</span>
            <div class="button-row">
              <button onclick={()=>openRelatedSituation(item)}>{data.canPublish?'Edit existing':'Propose changes'}</button>
              {#if !linkedSituation.variationSourceKey}<button onclick={()=>openRelatedSituation(item,true)}>Create variation</button>{/if}
            </div>
          </li>
        {/each}</ul>
      </details>
    {/if}
    <div class="button-row"><button onclick={openPlayerPreview}>Preview as player</button><button onclick={()=>playerPreview(false)}>{board.delivery&&!board.battedBall?'Preview pitch and runners':'Preview opening hit'}</button><button onclick={()=>playerPreview(true)}>Preview solution</button><button onclick={stop}>Stop preview</button></div>
    <div class="board-controls">
    <label><input type="checkbox" bind:checked={confirmed} /> I confirm these play and runner outcomes</label>{#if data.canPublish}<button class="publish-situation" disabled={busy || !confirmed} onclick={publish}>{data.designDraft?.intent === 'propose' ? 'Submit proposed update' : data.designDraft?.intent === 'variation' ? 'Publish variation' : 'Publish Situation'}</button>{:else}<a data-sveltekit-reload href="/workspace/design">Open Design</a>{/if}</div>
  </section>
  {:else if editorPanel==='review'}
    <section class="board-controls mode-controls" aria-label="Board review">
      {@render timingBaselineControls()}
      {#if boardReviewIssue}<p role="alert">{boardReviewIssue}</p>{/if}
      <div class="button-row"><button onclick={()=>running?playback.pause():playbackAction('play')}>{running?'Pause':'Preview'}</button><button id="presentBoard" onclick={()=>enterPresentation()}>Present</button></div>
      {#if data.canPublish}<button onclick={convertBoard}>Create training draft</button>{/if}
    </section>
  {:else}

  {#if editorPanel==='setup'||!timelineListOpen}
  <section class="board-controls mode-controls" aria-label="Selected step controls">
    {#if alignment}
      <p>Drag fielders to set their starting positions.</p>
      <button onclick={()=>{if(Object.keys(board.movements).some(id=>POSITIONS.includes(id))&&!window.confirm('Reset defender starts and reconnect existing routes to the new alignment? Remaining curves are preserved.'))return;edit();board.defenders=clone(newBoard().defenders);for(const id of POSITIONS)reconcileSegments(board,id);message='Starting positions reset. Existing routes reconnected; preview before saving.';}}>Reset starting positions</button><label>Outs <select value={board.outs} onchange={e=>{edit();board.outs=Number(e.currentTarget.value);syncPlayOutcome();}}>{#each [0,1,2] as n}<option value={n}>{n}</option>{/each}</select></label>
      <fieldset class="starting-runners">
        <legend>Runners on base</legend>
        {#each ['first','second','third'] as base}<label><input type="checkbox" checked={!!board.runners[base]} onchange={e=>{runner(base,e.currentTarget.checked);e.currentTarget.checked=!!board.runners[base];}} /> {base}</label>{/each}
      </fieldset>
    {:else if editingStep}
      {#key currentStep.id}
      <div class="step-heading">
        {#if renameDraft===null}
          <button class="rename-step" bind:this={renameButton} onclick={beginRename}>Rename</button>
        {:else}
          <form class="step-rename-form" onsubmit={event=>{event.preventDefault();finishRename(true);}}>
            <label>Step name <input bind:this={renameInput} bind:value={renameDraft} maxlength="80" required
              onkeydown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finishRename(false);}}} /></label>
            <label>Suggested names
              <select value={suggestedStepNames.includes(renameDraft)?renameDraft:''}
                onchange={event=>{if(event.currentTarget.value)renameDraft=event.currentTarget.value;}}>
                <option value="" disabled>Choose a suggestion</option>
                {#each (trainingMode ? suggestedStepNames.filter(name=>name!=='Pickoff') : suggestedStepNames) as name}<option value={name}>{name}</option>{/each}
              </select>
            </label>
            <div class="button-row">
              <button type="submit" disabled={!renameDraft.trim()}>Apply name</button>
              <button type="button" onclick={()=>finishRename(false)}>Cancel</button>
            </div>
          </form>
        {/if}
        {#if renameDraft===null}
        <details class="step-options board-more">
          <summary aria-label="Step options">⋯</summary>
          <div class="more-options">
            <button onclick={deleteStep}>Delete Step</button>
            <label>Organize actions <select aria-label="Organize actions" bind:value={groupActionsBy}><option value="task">By task</option><option value="cue">By start cue</option></select></label>
          </div>
        </details>
        {/if}
      </div>
      {/key}
      {#if board.delivery?.stepId===stepId}<section class="board-controls" aria-label="Pitch action"><strong>Pitch · batter remains at bat</strong><label>Pitch duration at Normal speed (seconds) <input type="number" min="1" max="20" step="0.2" value={board.delivery.durationMs/NORMAL_SECOND} onchange={e=>{edit();board.delivery.durationMs=Number(e.currentTarget.value)*NORMAL_SECOND;}} /></label><ul class="step-actions">{@render outcomeAction()}</ul></section>{/if}
      {#if recordingMovement}
        <button onclick={()=>recordingMovement=false}>Done moving</button>
      {/if}
      {#if !actionInProgress}
      {#if !board.battedBall&&!board.delivery&&!beforePitchStep}<button onclick={addPitch}>Add no-contact pitch</button>{/if}
      <h3 class="step-section-label">Add to this step</h3>
      <div class="button-row">
        <button onclick={beginMovement}>Add movement</button>
        {#if !trainingMode&&!canThrowAfterHit&&runnersOnBase}<button onclick={()=>beginThrow(true)}>Add pickoff throw</button>{/if}
        {#if canAddHit}<button aria-pressed={stepBall} onclick={()=>{stop();stepBall=!stepBall;newHitResult='';selectingThrow=false;ballEditor=false;movementEditor=null;throwEditor=null;}}>Set batted ball</button>{/if}
        {#if canThrowAfterHit}<button aria-pressed={selectingThrow} onclick={()=>beginThrow()}>Add throw</button>{/if}
      </div>
      {/if}
      {#if stepBall}
        <button onclick={()=>stepBall=false}>Cancel ball placement</button>
        <label>Batted-ball type <select bind:value={ballType}>{#each BALL_TYPES as type}<option value={type}>{type.replaceAll('_',' ')}</option>{/each}</select></label>
        {#if !board.battedBall}
          <label>Hit result <select required bind:value={newHitResult}>
            <option value="" disabled>Choose a result</option>
            {#each RUN_RESULTS as value}<option value={value}>{value.replaceAll('_',' ')}</option>{/each}
          </select></label>
          {#if newHitResult}
            <p class="runner-suggestions">
              {['batter','first','second','third'].filter(id=>board.runners[id]&&!hasCustomRunning(board,id)).map(id=>
                `${id==='batter'?'Batter':`Runner on ${id}`} → ${runningDestination({running:{result:newHitResult}},id)}`).join(' · ')}
            </p>
          {/if}
        {/if}
      {:else if selectingThrow}
        {#if canThrowAfterHit}<label>Throw sequence <select bind:value={throwSequence} onchange={()=>stepThrowFrom=board[throwSequence].at(-1)||null}><option value="playSeq">Primary</option><option value="playSeq2">Secondary</option></select></label>{/if}
        <p>{stepThrowFrom?`Choose the receiver for ${stepThrowFrom}'s throw.`:'Choose the throwing fielder.'}</p>
        <button onclick={()=>selectingThrow=false}>{canThrowAfterHit?'Cancel throw':'Cancel pickoff'}</button>
      {/if}
      {#if stepMovements.length||stepThrows.length||hitStep(board)===stepId}
      <h3 class="step-section-label">Recorded actions</h3>
      <div class="action-groups">
        {#if groupActionsBy==='task'}
          {#each taskSections as section (section.id)}
            <details class="action-category task-section" open={section.id==='ball'||section.id==='throws'||section.actions.some(actionIsOpen)}>
              <summary>{section.label}</summary>
              <ul class="step-actions">{#each section.actions as action}{@render recordedAction(action)}{#if action.kind==='hit'}{@render outcomeAction()}{/if}{/each}</ul>
            </details>
          {/each}
        {:else}
        {#each actionGroups as [cue,actions] (cue)}
          {@const hit=actions.find(action=>action.kind==='hit')}
          {@const defense=actions.filter(action=>action.kind==='move'&&POSITIONS.includes(action.id))}
          {@const offense=actions.filter(action=>action.kind==='move'&&!POSITIONS.includes(action.id))}
          {@const throws=actions.filter(action=>action.kind==='throw')}
          <section class="action-group" aria-label={cueLabel(cue)}>
            <h4>{cueLabel(cue)}</h4>
            {#if hit||throws.length}
              <ul class="step-actions">
                {#if hit}{@render recordedAction(hit)}{@render outcomeAction()}{/if}
                {#each throws as action (action.leg.index)}{@render recordedAction(action)}{/each}
              </ul>
            {/if}
            {#if defense.length}
              <details class="action-category" open={defense.some(action=>action.id===movementEditor?.id&&action.index===movementEditor.index)}>
                <summary>Defense · {defense.length} {defense.length===1?'movement':'movements'}</summary>
                <ul class="step-actions">
                  {#each defense as action (`${action.id}:${action.index}`)}{@render recordedAction(action)}{/each}
                </ul>
              </details>
            {/if}
            {#if offense.length}
              <details class="action-category" open={offense.some(action=>action.id===movementEditor?.id&&action.index===movementEditor.index)}>
                <summary>Batter &amp; runner movements</summary>
                <ul class="step-actions">
                  {#each offense as action (`${action.id}:${action.index}`)}{@render recordedAction(action)}{/each}
                </ul>
              </details>
            {/if}
          </section>
        {/each}
        {/if}
      </div>
      {:else if !actionInProgress}
        <p class="workflow-hint">This step has no actions yet. Choose an action above, then follow the instruction over the field.</p>
      {/if}

    {/if}
  </section>

  {/if}
  {/if}
  <p role="status" class="board-message">{message}</p>
  </div>
      <footer class="editor-guide-footer">
        {#if editorPanel==='timeline'&&!timelineListOpen}<button onclick={showStepList}>Back to steps</button>{:else}<button disabled={stageIndex<=0} onclick={()=>selectEditorPanel(editorPanels[stageIndex-1].id)}>Back</button>{/if}
        {#if editorPanel==='timeline'&&!timelineListOpen&&selectedStepIndex<steps.length-1}<button class="guide-next" aria-label="Next play step" onclick={()=>selectStep(steps[selectedStepIndex+1].id)}>Next: {steps[selectedStepIndex+1].name}</button>{:else if stageIndex<editorPanels.length-1}<button class="guide-next" onclick={()=>selectEditorPanel(editorPanels[stageIndex+1].id)}>Next: {editorPanels[stageIndex+1].label}</button>{/if}
      </footer>
    </aside>
  </div>

</main>
</div>
{#if pendingEdit}
<dialog class="edit-review" bind:this={editDialog} aria-labelledby="edit-review-title" oncancel={event=>{event.preventDefault();cancelEdit();}}>
  <h2 id="edit-review-title">Review edit</h2>
  <p>The draft stays unchanged until you apply this edit. You can undo the complete change afterward.</p>
  {#if pendingEdit.operation.kind==='deleteStep'&&steps.length>1}
    <label>Step actions <select bind:value={editMode}><option value="move">Move all actions to another step</option><option value="delete">Delete this step and its actions</option></select></label>
    {#if editMode==='move'}<label>Destination step <select bind:value={editTarget}>{#each steps.filter(step=>step.id!==pendingEdit.operation.id) as step}<option value={step.id}>{step.name}</option>{/each}</select></label>{/if}
  {/if}
  {#if ['deleteThrow','deleteStep'].includes(pendingEdit.operation.kind)}
    <label>Movements tied to deleted throws <select bind:value={editCue}><option value="step">Use their step start</option><option value="contact">Use contact</option><option value="ball_fielded">Use ball fielded</option></select></label>
  {/if}
  {#if editProposal?.error}<p role="alert">{editProposal.error}</p>{:else if editProposal?.plan}<ul>{#each editProposal.plan.effects as effect}<li>{effect}</li>{/each}</ul>{/if}
  <div class="button-row"><button onclick={cancelEdit}>Cancel edit</button><button disabled={!editProposal?.plan} onclick={acceptEdit}>Apply edit</button></div>
</dialog>
{/if}
{#if libraryOpen}<PlayLibrary stateKey={`${data.userId}:management`} onnewSituation={()=>{if(!allowReplace())return false;leaving=true;return true;}} onclose={closeLibrary} onaction={libraryAction} onimport={importBoard} />{/if}
<style>
 .edit-review{width:min(520px,calc(100vw - 48px));max-height:80vh;overflow:auto;padding:24px;border:1px solid var(--border-emphasis);border-radius:12px;background:var(--surface);color:var(--text-primary);}
 .edit-review::backdrop{background:rgb(0 0 0 / 45%)}
 .edit-review label{display:flex;flex-direction:column;gap:6px;margin:12px 0}.edit-review li{margin:8px 0}.edit-review .button-row{justify-content:flex-end;margin-top:20px}

 .board-identity{display:flex;align-items:center;gap:12px;flex:1;min-width:0;flex-wrap:wrap;}
 .board-identity span{font-size:12px;color:var(--text-secondary);}
 .board-header .board-save{margin-left:auto;gap:12px;flex:none;}
 .board-header .save-status{white-space:nowrap;}
 .board-header .board-return{font-size:13px;min-height:36px;padding:6px 10px;background:var(--surface);}
 .editor-shell-active .board-header{margin-bottom:12px;padding:0;background:transparent;box-shadow:none;flex-wrap:wrap;}
 .editor-shell-active .board-header h1{font-size:18px;}
 .editor-shell-active .board-field{border:0;border-radius:0;background:transparent;box-shadow:none;}
 .categories-divisions{width:100%;}
 .categories-divisions>summary{cursor:pointer;padding:10px 0;font-weight:650;}
 .categories-divisions>summary small{display:block;font-size:12px;font-weight:400;color:var(--text-secondary);margin-top:4px;}
 .categories-divisions-columns{display:grid;grid-template-columns:minmax(0,2fr) minmax(90px,1fr);gap:16px;padding:8px 0;}
 .categories-divisions-columns fieldset{min-width:0;border:0;padding:0;margin:0;}
 .categories-divisions-columns legend{font-weight:650;font-size:13px;margin-bottom:8px;}
 .categories-divisions-columns label{display:flex;flex-wrap:nowrap;align-items:start;gap:6px;min-height:28px;font-size:13px;line-height:1.4;}
 .categories-divisions-columns input{flex:none;margin-top:2px;}

 .pickup-suggestion{padding:10px;border:1px solid var(--border);border-radius:var(--radius-control);display:grid;gap:8px}
 .pickup-preview{position:absolute;transform:translate(-50%,-100%);z-index:12;background:var(--surface-raised);border:2px dashed var(--border-emphasis);padding:4px 6px;border-radius:6px;color:var(--text-primary);font-size:12px;pointer-events:none}
 .timing-review{min-width:0;overflow-x:auto}.timing-review table{width:100%;border-collapse:collapse;font-size:12px;margin:10px 0}.timing-review caption{text-align:left;font-weight:700}.timing-review th,.timing-review td{text-align:left;padding:6px;border-bottom:1px solid var(--border)}.timing-review small{display:block}.timing-review>p{margin:10px 0}

 .outfield-suggestions{display:grid;gap:10px;border-left:3px solid var(--border-emphasis);padding:12px;min-width:0}
 .outfield-suggestions table{width:100%;border-collapse:collapse;font-size:13px}.outfield-suggestions th,.outfield-suggestions td{text-align:left;padding:6px;border-bottom:1px solid var(--border)}.outfield-suggestions caption{text-align:left;font-weight:600;margin-bottom:6px}

  .action-category{margin-top:8px}.action-category>summary{cursor:pointer;padding:8px 0;font-weight:700}.action-category>summary:focus-visible{outline-offset:2px}
  .training-scoring-tools{margin-top:12px}.training-scoring-tools>summary{cursor:pointer;font-weight:700}
  .training-authoring-stages{display:flex;flex-wrap:wrap;gap:6px}
  .ghost-target.training-scoring-target{aspect-ratio:1;border:2px solid #83ed83;background:rgba(46,170,70,.2);box-shadow:0 0 0 1px #163820}
  .focus-picker{position:relative}.focus-picker summary{cursor:pointer;min-height:40px;padding:8px 12px;box-sizing:border-box;border:1px solid var(--border-emphasis);border-radius:var(--radius-control)}.focus-options{position:absolute;bottom:100%;left:0;z-index:10;background:var(--surface);border:1px solid var(--border-emphasis);border-radius:var(--radius-control);padding:12px;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;min-width:240px}.focus-options button{grid-column:1/-1}.focus-options label{min-height:36px}
  .teaching-tools{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:8px 0}.teaching-tools label{display:flex;align-items:center;gap:6px}
  .board-token.teaching-focus{outline:3px solid #65ddff;outline-offset:4px;box-shadow:0 0 0 8px #082740;z-index:5}.board-token.teaching-secondary{opacity:0.65}
  .ghost-target{position:absolute;transform:translate(-50%,-50%);border:2px dashed var(--accent-primary);border-radius:50%;color:var(--baseball-line);background:rgba(7,23,34,.55);display:flex;align-items:center;justify-content:center;box-sizing:border-box;pointer-events:none;font-weight:700}

  .board-workspace{padding:16px;max-width:1800px;margin:auto}
  .editor-shell-active{height:100dvh;display:flex;flex-direction:column;overflow:hidden;}
  .editor-app-header{flex:none;position:sticky;top:0;z-index:50;}
  .editor-shell-active .board-workspace{flex:1;min-height:0;width:100%;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;}
  .editor-shell-active .board-header{flex:none;}
  .editor-shell-active .board-layout{flex:1;min-height:0;overflow:hidden;align-items:stretch;}
  .editor-shell-active .board-tools{position:relative;top:0;height:100%;max-height:100%;min-height:0;}
  .editor-shell-active .field-workspace{position:relative;top:0;min-height:0;container-type:size;align-content:start;}
  .editor-shell-active .board-field{max-width:min(100%,calc((100cqh - 126px)*1.50023));justify-self:center;}

  .board-header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px}
  .board-brand{display:flex;align-items:center;gap:12px}
  .board-header h1{margin:0;font-size:22px}.board-header p{margin:4px 0;color:var(--text-secondary)}
  .board-return{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 14px;border:1px solid var(--border-emphasis);border-radius:var(--radius-control);background:var(--surface-raised);color:var(--text-primary);font-weight:700;text-decoration:none;white-space:nowrap;box-sizing:border-box}
  .board-return:hover{background:var(--surface-hover)}
  .board-layout{display:grid;grid-template-columns:minmax(0,1fr) clamp(380px,38vw,420px);gap:16px;align-items:start}
  .board-tools{grid-column:2;grid-row:1;position:sticky;top:16px;height:calc(100dvh - 32px);max-height:calc(100dvh - 32px);box-sizing:border-box;overflow:hidden;padding:14px;display:flex;flex-direction:column;gap:12px;min-width:0}
  .editor-panel-content{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;display:grid;align-content:start;gap:14px;padding:2px 2px 8px}
  .board-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .board-controls label{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .mode-controls>label:not(:has(input[type=checkbox])),.conversion label{width:100%;display:grid;gap:6px}
  .board-controls input:not([type=checkbox]),.board-controls select{width:100%;min-width:0;min-height:44px;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border-emphasis);border-radius:var(--radius-control);background:var(--surface);color:var(--text-primary)}
  .board-controls button{min-height:44px}
  .save-actions>.save-board:not(.review-open),.preview-main>button:first-child,.conversion .publish-situation{background:var(--accent-primary);border-color:var(--accent-primary);color:var(--text-on-accent)}
  .conversion .publish-situation:hover:not(:disabled){background:var(--accent-primary-hover);border-color:var(--accent-primary-hover)}
  .board-save{position:relative;z-index:14;background:var(--surface);padding:0;display:flex;flex-wrap:nowrap;justify-content:space-between;gap:10px}
  .board-save .save-status{width:auto;flex:1;min-width:0}
  .board-save .save-actions{width:auto;flex:0 0 auto}
  .board-save .save-actions button,.board-more summary{min-height:36px;padding:6px 10px;font-size:13px}

  .name-suggestion{display:grid;justify-items:start;gap:4px;width:100%}
  .name-suggestion p{font-size:12px;color:var(--text-muted);margin:0;overflow-wrap:anywhere}
  .save-status{font-size:12px;color:var(--text-muted);width:100%;margin:0}.save-actions{display:flex;gap:8px;width:100%;align-items:stretch}.save-actions>.save-board{flex:1;min-width:0}
  .board-more{position:relative}.board-more summary{list-style:none;cursor:pointer;min-height:44px;display:flex;align-items:center;padding:0 12px;border:1px solid var(--border);border-radius:var(--radius-control);font-weight:700}.board-more summary::-webkit-details-marker{display:none}.more-options{position:absolute;right:0;top:calc(100% + 6px);z-index:30;width:220px;max-width:calc(100vw - 48px);display:grid;gap:6px;padding:8px;background:var(--surface-raised);border:1px solid var(--border);border-radius:var(--radius-control);box-shadow:var(--shadow-raised)}.more-options button{text-align:left}
  .editing-toolbar{display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--border);padding-top:10px;font-weight:700}.edit-history{display:flex;gap:6px}.edit-history button{width:36px;min-height:36px;font-size:22px;padding:0}
  .preview-main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;width:100%}.preview-options{width:100%}.preview-options>summary{cursor:pointer;min-height:40px;align-content:center;color:var(--text-secondary)}.preview-options .teaching-tools{justify-content:flex-start}.preview-options .button-row{margin-top:8px}
  .board-controls p{margin:0;color:var(--text-secondary)}
  .playback-controls{border-top:1px solid var(--border);padding-top:12px}
  .playback-controls>label{width:100%}.playback-controls select{width:auto}
  .conversion{border-top:1px solid var(--border);padding-top:14px}
  .conversion .board-controls{margin-top:12px}
  .situation-mode{width:100%;min-height:44px}
  .conversion-heading{display:grid;gap:8px}.conversion-heading h2{margin:0;font-size:18px}.conversion-heading button{min-height:44px}
  .conversion p{color:var(--text-secondary)}.conversion label:has(input[type=checkbox]){display:flex}
  .throw-positions{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;width:100%}
  .throw-order{display:flex;flex-wrap:wrap;gap:6px;min-height:44px;align-items:center;padding:10px;background:var(--app-background);border-radius:var(--radius-control);width:100%;box-sizing:border-box}
  .button-row{display:flex;gap:8px;width:100%}.button-row button{flex:1}
  .field-workspace{grid-column:1;grid-row:1;position:sticky;top:8px;min-width:0;display:grid;gap:8px}
  .field-workspace .playback-controls{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-control);padding:6px 8px}
  .field-workspace .preview-main{width:auto;grid-template-columns:repeat(3,auto)}
  .field-workspace .playback-controls>label{width:auto}
  .field-workspace .preview-options{width:auto}
  .editing-toolbar{gap:8px}
  .step-options[open]{z-index:2}
  .step-options .more-options{width:180px}
  .step-heading{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%}
  .rename-step{flex:none}
  .step-rename-form{display:grid;gap:8px;width:100%;min-width:0}
  .step-rename-form label{display:grid}
  .starting-runners{display:flex;flex-wrap:wrap;gap:12px;border:0;margin:0;padding:0}
  .starting-runners legend{margin-bottom:4px}
  .add-step{border-style:dashed}
  .steps-sidebar{display:grid;gap:8px}
  .step-choices{display:grid;gap:6px;padding:8px;border:1px solid var(--border);border-radius:var(--radius-control);background:var(--surface-raised)}
  .step-choices button{text-align:left}
  .steps-sidebar ol{display:grid;gap:4px;margin:0;padding-left:26px}
  .steps-sidebar li button{width:100%;text-align:left}
  .steps-sidebar button{min-height:40px}
  .steps-sidebar button[aria-current=step]{border-color:var(--selection-border);background:var(--selection-background);color:var(--selection-text)}
  .runner-suggestions{width:100%}
  .step-section-label{font-size:13px;margin:8px 0 0;width:100%;color:var(--text-secondary)}
  .step-actions>li{width:100%;min-width:0}
  .step-actions>li>button{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left}
  .step-actions small{display:block;color:var(--text-secondary);margin-top:3px}
  .action-edit{color:var(--accent-text)}
  .action-groups,.action-group{width:100%;min-width:0}
  .action-groups{display:grid;gap:12px}
  .action-group{border-inline-start:2px solid var(--border);padding-inline-start:10px;box-sizing:border-box}
  .action-group h4{font-size:13px;color:var(--text-secondary);margin:0 0 6px}
  .board-movement-path.route-selected{stroke:var(--accent-primary);stroke-width:12;opacity:1}
  .step-actions button{min-height:36px;padding:6px 9px}
  .step-actions>li.action-open{border:1px solid var(--border);border-radius:var(--radius-control);background:var(--surface-raised);box-sizing:border-box}
  .step-actions>li.action-open>button{border:0;border-radius:var(--radius-control) var(--radius-control) 0 0;background:transparent}
  .inline-fields{padding:8px;border-top:1px solid var(--border)}
  .inline-fields>label:not(:has(input[type=checkbox])){width:100%;display:grid}
  .step-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0;padding:0;list-style:none;width:100%}
  .ball-edit-target{position:absolute;transform:translate(-50%,-50%);z-index:5;border-radius:50%;min-width:0;min-height:0;padding:0;cursor:pointer}
  .ball-edit-target.ball-drag-ready{cursor:grab;touch-action:none;z-index:12}
  .ball-edit-target.ball-drag-ready:active{cursor:grabbing}
  .ball-edit-target:is(:hover,:active,:focus){transform:translate(-50%,-50%)}
  .ball-edit-target,.ball-edit-target:is(:hover,:active,:focus){background:transparent;border:0;box-shadow:none;outline:none}
  .ball-edit-target:focus-visible + .board-ball{outline:2px solid var(--text-primary);outline-offset:2px}
  .board-field{position:relative;width:100%;aspect-ratio:3200/2133;overflow:hidden;border-radius:12px;border:1px solid var(--border)}
  .board-field img{width:100%;height:100%;display:block}
  .field-surface{position:absolute;inset:0;width:100%;height:100%;background:transparent;border:0;border-radius:0}
  .board-token{position:absolute;transform:translate(-50%,-50%) scale(var(--fielder-scale,1));padding:0;min-width:0;min-height:0;border-radius:50%;touch-action:none;z-index:6}
  .board-token.movement-ready{cursor:grab;outline:2px solid var(--accent-primary)}
  .board-token:hover:not(:disabled),.board-token:active:not(:disabled){transform:translate(-50%,-50%) scale(var(--fielder-scale,1))}
  .board-field.previewing .board-token,.board-field.previewing .board-ball,.board-field.previewing .field-surface{cursor:default}.board-field.previewing .runner-outcome-badge{cursor:help}
  .board-field .board-token{pointer-events:auto}.board-field.placing-point .board-token{pointer-events:none}.board-runner{z-index:9}.chosen{outline:2px solid white}
  .fielding-label{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:11;padding:5px 10px;border-radius:var(--radius-control);background:var(--surface-raised);color:var(--text-primary);pointer-events:none}
  .board-ball{pointer-events:none;cursor:default}
  .board-throws{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2}
  .board-message{white-space:pre-line;margin:0;min-height:24px}
  .board-tools[hidden],.board-workspace[hidden]{display:none}
  .presentation-navigation{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
  .presentation{position:fixed;inset:0;z-index:1000;max-width:none;width:100%;height:100dvh;box-sizing:border-box;background:var(--app-background);display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);gap:12px;padding:0 12px 12px;overflow:hidden}
  .presentation.controls-collapsed{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);overflow:hidden}
  .presentation-controls[hidden]{display:none}
  .presentation-field-actions{display:flex;align-items:center;gap:8px;min-width:0}
  .presentation-field-actions>button:first-child{min-width:0}
  .presentation-corner-playback .presentation-quick-play{background:var(--accent-primary);color:var(--text-on-accent);border-color:var(--accent-primary)}
  .presentation-corner-playback .presentation-quick-play:hover{background:var(--accent-primary-hover)}
  .presentation-field-actions .presentation-controls-toggle{width:40px;height:40px;padding:9px;flex:none}
  .presentation-field-actions svg,.presentation-corner-playback svg{width:20px;height:20px;display:block;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  .presentation-quick-play svg{fill:currentColor}
  @media(pointer:coarse){.presentation-field-actions .presentation-controls-toggle{width:44px;height:44px}}
  .presentation-app-header{grid-column:1/-1;min-width:0;margin:0 -12px}
  .presentation-field-toolbar{position:absolute;top:0;right:0;z-index:20;display:flex;flex-direction:column;align-items:flex-end;gap:6px;max-width:100%;padding:4px;background:var(--app-background);border-radius:8px;box-sizing:border-box}
  .presentation-mode-label{font-size:13px;color:var(--text-secondary)}
  .presentation-mode-label::before{content:'';display:inline-block;width:6px;height:6px;margin-right:8px;background:var(--success);border-radius:50%}
  .presentation-field-toolbar button{min-height:40px;padding:8px 12px;font-size:14px;border:1px solid var(--border-emphasis);border-radius:var(--radius-control);background:var(--surface);color:var(--text-primary);font-weight:650;white-space:normal}
  .presentation .board-header{grid-column:1/-1;margin:0;border:0}.presentation .board-identity{min-width:0}.presentation .board-header h1{overflow-wrap:anywhere}.presentation .board-header h1{font-size:clamp(18px,2vw,28px)}.presentation .board-header p{font-size:12px}
  .presentation .board-layout{position:relative;grid-column:1;grid-row:2;min-width:0;height:100%;display:flex;align-items:center;justify-content:center;min-height:0;overflow:hidden}
  .presentation .field-workspace{position:static;display:contents}
  .presentation .board-field{position:relative;top:auto;max-width:100%;max-height:100%;flex:none;border:0;border-radius:0;box-shadow:none}
  .presentation .board-token{cursor:default}.presentation .field-surface{cursor:default}
  .presentation-corner-summary{position:absolute;left:var(--corner-inset);bottom:var(--corner-inset);z-index:18;width:var(--corner-summary-width);max-height:var(--corner-summary-height);box-sizing:border-box;padding:10px;border:1px solid var(--border);border-radius:var(--radius-control);background:var(--surface);overflow:auto;overscroll-behavior:contain}
  .presentation-corner-summary h2{margin:0;font-size:16px;overflow-wrap:anywhere}
  .presentation-corner-summary :global(.library-card-content){gap:5px}
  .presentation-corner-summary :global(.library-card-meta){font-size:11px}
  .presentation-corner-summary :global(.library-card-title){font-size:16px!important;line-height:1.3!important}
  .presentation-corner-summary :global(.library-card-details){font-size:11px;gap:3px 8px}
  .presentation-corner-summary :global(.library-card-details svg){width:13px;height:13px}
  .presentation-corner-summary :global(.library-card-state){padding:6px 0 0!important;gap:4px}
  .presentation-corner-summary :global(.playbook-state-group){gap:3px}
  .presentation-corner-summary :global(.training-base-map),.presentation-corner-summary :global(.training-out-map){height:26px;min-height:26px}
  .presentation-corner-summary :global(.library-card-state-caption){font-size:11px}
  .presentation-corner-playback{position:absolute;right:var(--corner-inset);bottom:var(--corner-inset);z-index:21;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;width:var(--corner-controls-width);max-width:var(--corner-controls-width)}
  .presentation-corner-playback button{display:flex;align-items:center;justify-content:center;gap:8px;width:auto;max-width:100%;height:48px;min-height:48px;flex:1 1 100px;padding:10px 12px;font-size:14px;font-weight:650;white-space:nowrap;border:1px solid var(--border-emphasis);border-radius:var(--radius-control);background:var(--surface);color:var(--text-primary)}
  .presentation-controls{position:absolute;right:4px;top:calc(100% + 8px);bottom:auto;z-index:22;display:flex;flex-direction:column;min-width:0;min-height:0;width:var(--corner-controls-width);height:auto;max-height:none;margin:0;border:1px solid var(--border);border-radius:var(--radius-control);background:var(--surface);overflow:visible}
  .playback-controls-help{position:absolute;bottom:calc(100% + 8px);right:0;margin:0;max-width:100%;padding:6px 10px;border-radius:6px;background:var(--surface);color:var(--text-primary);font-size:13px;line-height:1.4;text-align:right}
  .playback-controls-help:empty{display:none}
  .presentation-corner-playback button:disabled{opacity:.45;cursor:not-allowed}
  .presentation-controls-heading{display:flex;justify-content:space-between;align-items:center;gap:8px;flex:none;padding:6px 10px;border-bottom:1px solid var(--border)}
  .presentation-controls-heading h2{font-size:14px;margin:0}
  .presentation-controls-heading button{width:32px;height:32px;min-height:32px;padding:2px;font-size:22px}
  .presentation-controls .presentation-edit-return{margin-top:10px;min-height:36px;font-size:12px}
  .presentation-panel-content{flex:0 0 auto;min-height:0;padding:10px;overflow:visible}
  .presentation-notes{margin-top:12px;font-size:14px}
  .presentation-notes summary{cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;box-sizing:border-box;font-weight:700;border:1px solid var(--border-emphasis);border-radius:var(--radius-control);background:var(--surface-raised);list-style:none}
  .presentation-notes summary::-webkit-details-marker{display:none}
  .presentation-notes summary::after{content:'';width:7px;height:7px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);flex:none}
  .presentation-notes[open] summary::after{transform:rotate(225deg)}
  .presentation-notes summary:hover{background:var(--selection-background)}
  .presentation-notes p{white-space:pre-line;overflow-wrap:anywhere;line-height:1.5;margin:8px 0}
  .presentation-teaching{margin-top:12px}
  .presentation-status{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
  .presentation .teaching-tools{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:8px;padding:0}
  .presentation .teaching-tools>label{min-height:36px;font-size:13px;margin:0}
  .presentation .teaching-tools>label:not(.teaching-speed){grid-column:1/-1}
  .presentation .focus-picker{width:100%;min-width:0}
  .presentation .focus-picker summary{font-size:13px;padding:10px 12px;line-height:20px;overflow-wrap:anywhere}
  .presentation .focus-options{padding:8px;gap:6px;box-sizing:border-box;width:100%}
  .presentation .focus-options label{display:flex;align-items:center;gap:6px;min-width:0;min-height:36px;padding:4px;margin:0;font-size:13px;white-space:nowrap;box-sizing:border-box}
  .presentation .focus-options button{min-height:36px;padding:6px 8px;font-size:13px}
  .presentation .teaching-tools input[type=checkbox]{width:16px;height:16px;min-width:16px;min-height:16px;padding:0;margin:0;flex:0 0 16px}
  .coaching-preferences-reset{width:100%;min-height:36px;padding:8px 10px;font-size:13px;border:1px solid var(--border-emphasis);border-radius:var(--radius-control);background:var(--surface);color:var(--text-primary)}
  .presentation .teaching-speed{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:12px;font-size:13px}
  .presentation .teaching-speed select{min-height:36px;width:140px;max-width:65%;padding:6px 8px;background:var(--surface);color:var(--text-primary);border:1px solid var(--border-emphasis);border-radius:var(--radius-control)}
  .presentation .focus-options{position:static;min-width:0;margin-top:6px;grid-template-columns:repeat(3,minmax(0,1fr))}
  .presentation .board-return{min-height:44px;font-size:16px;font-weight:700;white-space:normal}

  @media(max-width:620px){.presentation .board-header{gap:8px}.presentation .board-return{font-size:14px}.presentation{padding:0 8px 8px}.presentation-app-header{margin:0 -8px}}
  @media(min-width:1100px){.board-layout{grid-template-columns:minmax(0,1fr) clamp(420px,32vw,460px)}.board-field{max-width:calc((100dvh - 166px)*1.50023);justify-self:center}}
  @media(max-width:899px){.board-layout{grid-template-columns:minmax(0,1fr)}.board-tools,.field-workspace{grid-column:1;max-height:none}.field-workspace{grid-row:1;position:relative;top:auto}.board-tools{position:relative;top:auto;grid-row:2;height:calc(100dvh - 32px);max-height:calc(100dvh - 32px)}.board-save{position:static}.playback-controls{position:static}.board-workspace{padding:8px}.board-header p{font-size:12px}.board-header h1{font-size:20px}}
  @media(max-width:700px){
    .presentation{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);overflow:hidden}
  }


  /* One left workspace sidebar, with a stable field and no second inspector. */
  .editor-shell-active .board-workspace{max-width:none;padding:0;}
  .editor-shell-active .board-layout{grid-template-columns:340px minmax(0,1fr);gap:0;align-items:stretch;}
  .editor-shell-active .board-tools{grid-column:1;grid-row:1;border:0;border-right:1px solid var(--border);border-radius:0;box-shadow:none;padding:18px 16px;gap:12px;}
  .editor-shell-active .field-workspace{grid-column:2;grid-row:1;padding:18px 20px;box-sizing:border-box;gap:10px;}
  .editor-shell-active .board-field{max-width:min(100%,calc((100cqh - 170px)*1.50023));}
  .editor-sidebar-heading{display:grid;gap:12px;flex:none;}
  .editor-sidebar-heading h2{font-size:18px;margin:0;}
  .editor-guide-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;flex:none;}
  .editor-guide-nav button{display:flex;gap:10px;align-items:center;text-align:left;border:0;border-left:3px solid transparent;background:transparent;color:var(--text-secondary);border-radius:4px;padding:8px 10px;min-height:36px;font-size:13px;}
  .editor-guide-nav button[aria-current=step]{border-left-color:var(--selection-border);background:var(--selection-background);color:var(--selection-text);font-weight:700;}
  .guide-stage-number{font-size:12px;min-width:16px;}
  .editor-section-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--border);padding-top:10px;flex:none;}
  .editor-section-heading h3{font-size:14px;margin:0;}
  .editor-section-heading .edit-history button{width:30px;min-height:30px;display:inline-flex;align-items:center;justify-content:center;padding:5px;}
  .editor-guide-footer{display:flex;justify-content:space-between;gap:8px;border-top:1px solid var(--border);padding-top:12px;flex:none;}
  .editor-guide-footer button{font-size:12px;min-height:36px;padding:6px 10px;}
  .editor-guide-footer .guide-next{background:var(--accent-primary);color:var(--text-on-accent);border-color:var(--accent-primary);}
  .editor-all-steps{justify-self:start;font-size:13px;}
  .editor-panel-content>.steps-sidebar{max-height:none;overflow:visible;}
  .editor-shell-active .board-header{align-items:flex-start;gap:12px;margin:0;}
  .editor-shell-active .board-header .board-save{background:transparent;}
  .editor-shell-active .board-header .board-identity{display:grid;gap:4px;}
  @media(max-width:1100px){.editor-shell-active .board-layout{grid-template-columns:310px minmax(0,1fr);}.editor-shell-active .field-workspace{padding:14px;}}

  .field-mode-banner{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 12px;background:var(--selection-background);border:1px solid var(--selection-border);border-radius:var(--radius-control);color:var(--text-primary);font-size:13px;}
  .field-mode-banner button{min-height:36px;padding:6px 10px;white-space:nowrap;background:var(--surface);border-color:var(--border-emphasis);}
  .editor-shell-active .has-field-mode .board-field{max-width:min(100%,calc((100cqh - 230px)*1.50023));}
  .board-token.active-redraw{outline:3px solid var(--accent-primary);outline-offset:5px;box-shadow:0 0 0 8px var(--surface);z-index:8;}

  .steps-sidebar li button{display:grid;gap:4px;}
  .steps-sidebar li button small,.selected-step-context small{display:block;font-size:12px;font-weight:400;line-height:1.45;color:var(--text-secondary);overflow-wrap:anywhere;}
  .selected-step-context{display:grid;gap:3px;}
  .selected-step-context h2{font-size:15px;line-height:1.4;margin:0 0 4px;}
  .pinned-play-context{flex:none;display:grid;gap:7px;padding-bottom:10px;border-bottom:1px solid var(--border);}
  .step-switcher{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--text-secondary);}
  .step-switcher button{min-height:32px;padding:5px 8px;font-size:12px;}
  .step-picker{display:grid;gap:4px;font-size:12px;color:var(--text-secondary);}
  .step-picker select{width:100%;min-width:0;min-height:34px;}
  .active-action-context{display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--selection-background);border-radius:4px;padding:7px;font-size:12px;}
  .active-action-context button{min-height:32px;padding:4px 7px;font-size:12px;}
  .workflow-hint,.builder-empty-state p,.duration-summary{font-size:13px;line-height:1.5;color:var(--text-secondary);margin:0;}
  .builder-empty-state{display:grid;gap:9px;padding:12px;border:1px solid var(--border);border-radius:8px;}
  .builder-empty-state small,.duration-summary small{display:block;font-size:12px;line-height:1.45;color:var(--text-secondary);}
  .task-section{padding:9px 0;}
  @media(max-width:1023px),(orientation:portrait){:global(body:has(#screenSizeGate) .shared-library-browser),:global(body:has(#screenSizeGate) .edit-review){display:none!important;}}
  .field-mode-banner[role=alert]{background:#fff3df;border-color:#a45b0b;color:#623600;}
  @media(max-height:700px){.pinned-play-context{gap:4px;}.pinned-play-context .selected-step-context small{display:none;}.editor-sidebar-heading h2{font-size:16px;}.editor-guide-nav button{padding:5px 7px;min-height:32px;}}
</style>
