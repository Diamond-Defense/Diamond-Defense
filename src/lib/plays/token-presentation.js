import { IMG_W, IMG_H, BASES_NATIVE } from './field.js';

export const FIELDING_NUMBERS = {P:1,C:2,'1B':3,'2B':4,'3B':5,SS:6,LF:7,CF:8,RF:9};
export const MARKER_SIZES = {ball:40,runner:64,baseRunner:64,hit:40};
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));

// Match gameplay's field-relative sizing, independent of page layout.
export function tokenMetrics(width,height) {
  const scale = Math.min(width/IMG_W,height/IMG_H);
  const chip = clamp(Math.round(Math.min(width,height)*0.052),26,44);
  const ball = clamp(Math.round(MARKER_SIZES.ball*scale),8,26);
  return {
    width,height,chip, defender:Math.round(chip*0.9), defenderFont:clamp(Math.round(chip*0.4),11,16),
    runner:clamp(Math.round(MARKER_SIZES.runner*scale),25,62),
    runnerFont:clamp(Math.round(13*scale*1.05),11,18),
    ball, ballStitches:ball>=16,
  };
}

// Share a bag visually: defenders occupy its upper half, runners its lower half.
// Offsets are presentation-only and never change authored paths or scoring coordinates.
export function positionDefenderChip(point, metrics) {
  if(!point||!metrics.width||!metrics.height)return point;
  const nearest=Object.values(BASES_NATIVE).map(base=>({base,distance:Math.hypot(point.x-base.x,point.y-base.y)})).sort((a,b)=>a.distance-b.distance)[0];
  if(nearest.distance>=90)return point;
  return {...point,y:point.y-(metrics.defender/2+3)*IMG_H/metrics.height*(1-nearest.distance/90)};
}

// Display-only spacing as a runner approaches an occupied bag. Baseball coordinates,
// routes, and scoring remain unchanged; both playback views use the same offset.
// Keep the runner touching the lower half instead of pushing it around the defender.
export function positionRunnerChip(point, positions, metrics) {
  if (!point || !metrics.width || !metrics.height) return point;
  const sx=metrics.width/IMG_W, sy=metrics.height/IMG_H;
  const clearance=(metrics.defender+metrics.runner)/2+5;
  const bases=Object.entries(BASES_NATIVE).map(([name,base])=>({name,base,distance:Math.hypot(point.x-base.x,point.y-base.y)}));
  const nearest=bases.sort((a,b)=>a.distance-b.distance)[0];
  if(nearest.distance>=180)return point;
  const defenders=Object.keys(FIELDING_NUMBERS).map(id=>positionDefenderChip(positions[id],metrics)).filter(Boolean);
  const clear=p=>defenders.every(d=>Math.hypot((p.x-d.x)*sx,(p.y-d.y)*sy)>=clearance);
  if(clear(nearest.base))return point;
  const direction=[0,1];
  const length=Math.hypot(...direction);
  let display=nearest.base;
  for(let pixels=metrics.runner/2+3;pixels<=clearance*3;pixels+=4){
    display={x:nearest.base.x+direction[0]/length*pixels/sx,y:nearest.base.y+direction[1]/length*pixels/sy};
    if(clear(display))break;
  }
  const blend=1-nearest.distance/180;
  return {x:point.x+(display.x-nearest.base.x)*blend,y:point.y+(display.y-nearest.base.y)*blend};
}

// Arrange only colliding runner/defender pairs after playback. Never mutate model positions.
export function displayPlaybackPositions(positions,metrics,progress=0){
  const shown=Object.fromEntries(Object.entries(positions).map(([id,p])=>[id,{...p}]));
  if(progress<=0||!metrics.width||!metrics.height)return shown;
  const sx=metrics.width/IMG_W,sy=metrics.height/IMG_H,clearance=(metrics.defender+metrics.runner)/2+5;
  const defenders=new Set(),runners=new Set();
  for(const [runner,p] of Object.entries(positions).filter(([id])=>!FIELDING_NUMBERS[id])){
    if(!Object.values(BASES_NATIVE).some(base=>Math.hypot(p.x-base.x,p.y-base.y)<180))continue;
    for(const id of Object.keys(FIELDING_NUMBERS)){
      const d=positions[id];if(!d)continue;
      if(Math.hypot((p.x-d.x)*sx,(p.y-d.y)*sy)<clearance){defenders.add(id);runners.add(runner);}
    }
  }
  const blend=clamp(progress,0,1);
  for(const id of defenders){const p=positions[id],end=positionDefenderChip(p,metrics);shown[id]={x:p.x+(end.x-p.x)*blend,y:p.y+(end.y-p.y)*blend};}
  for(const id of runners){const p=positions[id],end=positionRunnerChip(p,positions,metrics);shown[id]={x:p.x+(end.x-p.x)*blend,y:p.y+(end.y-p.y)*blend};}
  return shown;
}

export function createOffenseNumbers() {
  const pool=Array.from({length:90},(_,i)=>i+10);
  return Object.fromEntries(['batter','first','second','third'].map(id=>[
    id,pool.splice(Math.floor(Math.random()*pool.length),1)[0],
  ]));
}

// Park the ball at the lower-left edge of each chip, clear of its relay badge.
export function positionThrownBall(frame, metrics) {
  const {ball,ballThrow}=frame;
  if(!ballThrow||!metrics.width||!metrics.height)return ball;
  const clearance=(metrics.defender+metrics.ball)/2+9;
  const offset=clearance*Math.SQRT1_2;
  let display=ball;
  if(ballThrow.from&&ballThrow.to&&Number.isFinite(frame.time)){
    const progress=Math.max(0,Math.min(1,(frame.time-ballThrow.start)/(ballThrow.duration||1)));
    if(progress===1)display=frame.positions?displayPlaybackPositions(frame.positions,metrics,frame.spacingProgress??1)[ballThrow.toId]||ball:(frame.spacingProgress===0?ball:positionDefenderChip(ball,metrics));
    else{
      const amount=frame.spacingProgress??1;
      const projected=frame.positions?displayPlaybackPositions(frame.positions,metrics,amount):null;
      const from=amount>0?(projected?.[ballThrow.fromId]||positionDefenderChip(ballThrow.from,metrics)):ballThrow.from,to=amount>0?(projected?.[ballThrow.toId]||positionDefenderChip(ballThrow.to,metrics)):ballThrow.to;
      display={x:ball.x+(from.x-ballThrow.from.x)*(1-progress)+(to.x-ballThrow.to.x)*progress,y:ball.y+(from.y-ballThrow.from.y)*(1-progress)+(to.y-ballThrow.to.y)*progress};
    }
  }
  return {x:display.x-offset*IMG_W/metrics.width,y:display.y+offset*IMG_H/metrics.height};
}

export function createSequenceBadge(label) {
  const badge=document.createElement('span');
  badge.className='seq-badge';
  badge.setAttribute('aria-hidden','true');
  badge.textContent=String(label);
  return badge;
}

export function renderRelayCue(tokens, frame, showOrder=false) {
  for(const [id,{el}] of tokens){
    if(!el)continue;
    el.classList.toggle('relay-highlight',!!frame?.relayHighlights.has(id));
    if(!showOrder)continue;
    const label=frame?.relayOrder[id]?.join(', ');
    const badge=el.querySelector('.relay-badge');
    if(!label)badge?.remove();
    else if(badge){
      if(badge.textContent!==label)badge.textContent=label;
    }else{
      const next=createSequenceBadge(label);
      next.classList.add('relay-badge');
      el.appendChild(next);
    }
  }
}

export {renderRunnerOutcome} from './runner-outcomes.js';
