import {FIELDING_NUMBERS,positionDefenderChip,positionRunnerChip,tokenMetrics} from './token-presentation.js';
import {placeOutcomeLabel} from './outcome-label.js';
const svgNamespace = 'http://www.w3.org/2000/svg';
const identity = point => point;

export function paintHitVisuals(svg, frame, type, project = identity) {
  paintOutcomeLabel(svg,frame,project);
  let trail = svg.querySelector('.board-hit-path');
  let shadow = svg.querySelector('.board-ball-shadow');
  if (!frame?.hitTrail?.length) {
    trail?.remove();
  } else {
    if (!trail) {
      trail = document.createElementNS(svgNamespace, 'g');
      trail.setAttribute('class', 'board-hit-path');
      svg.append(trail);
    }
    for (let index = 1; index < frame.hitTrail.length; index++) {
      let segment = trail.children[index - 1];
      if (!segment) {
        segment = document.createElementNS(svgNamespace, 'path');
        trail.append(segment);
      }
      const from = project(frame.hitTrail[index - 1]);
      const to = project(frame.hitTrail[index]);
      segment.setAttribute('d', `M ${from.x} ${from.y} L ${to.x} ${to.y}`);
      segment.setAttribute('opacity', String(index * .085));
      segment.setAttribute('visibility', type === 'ground_ball' && index % 2 === 0 ? 'hidden' : 'visible');
    }
    trail.style.strokeWidth = String(project({x:type === 'line_drive' ? 5 : 8,y:0}).x - project({x:0,y:0}).x);
  }

  if (!frame?.ballShadow) {
    shadow?.remove();
    return;
  }
  if (!shadow) {
    shadow = document.createElementNS(svgNamespace, 'ellipse');
    shadow.setAttribute('class', 'board-ball-shadow');
    svg.prepend(shadow);
  }
  const center = project(frame.ballShadow);
  const origin = project({x:0,y:0});
  const radius = project({x:24,y:10});
  for (const [name,value] of Object.entries({cx:center.x,cy:center.y,rx:radius.x-origin.x,ry:radius.y-origin.y})) {
    shadow.setAttribute(name,String(value));
  }
}

function paintOutcomeLabel(svg,frame,project){
 let group=svg.querySelector('.board-fielding-outcome');
 let fallback=svg.parentElement.querySelector('.fielding-outcome-status');
 const label=frame?.fieldingLabel||frame?.sequenceLabel;
 if(!label){group?.remove();fallback?.remove();return;}
 const width=svg.viewBox.baseVal.width||svg.clientWidth,height=svg.viewBox.baseVal.height||svg.clientHeight;
 const unit=width/(svg.clientWidth||width);
 const metrics=tokenMetrics(svg.clientWidth||width,svg.clientHeight||height);
 const positions=Object.fromEntries(Object.entries(frame.positions||{}).map(([id,p])=>[id,project(FIELDING_NUMBERS[id]?positionDefenderChip(p,metrics):positionRunnerChip(p,frame.positions,metrics))]));
 const container=svg.closest('.board-field,#wrap'),origin=svg.getBoundingClientRect();
 if(container)for(const [index,chip] of [...container.querySelectorAll('.board-token,.chip,.baseRunner,.runner,.movingRunner')].entries()){
  const rect=chip.getBoundingClientRect();if(rect.width&&rect.height)positions[`display-${index}`]={x:(rect.x+rect.width/2-origin.x)*unit,y:(rect.y+rect.height/2-origin.y)*unit};
 }
 const anchor=project(frame.fieldingActor&&frame.positions?.[frame.fieldingActor]||frame.ball||{x:0,y:0}),box=placeOutcomeLabel(positions,anchor,width,height,unit);
 if(!box){
  group?.remove();
  if(!fallback){fallback=document.createElement('span');fallback.className='fielding-outcome-status';fallback.setAttribute('role','status');Object.assign(fallback.style,{position:'absolute',top:'-28px',left:'8px',background:'#fffdf4',color:'#202020',padding:'3px 8px',borderRadius:'4px',pointerEvents:'none'});svg.parentElement.append(fallback);}
  if(fallback.textContent!==label)fallback.textContent=label;return;
 }
 fallback?.remove();
 if(!group){group=document.createElementNS(svgNamespace,'g');group.setAttribute('class','board-fielding-outcome');group.setAttribute('role','status');group.style.pointerEvents='none';group.append(document.createElementNS(svgNamespace,'rect'),document.createElementNS(svgNamespace,'text'));svg.append(group);}
 group.setAttribute('transform',`translate(${box.x} ${box.y})`);
 const rect=group.children[0],text=group.children[1];
 for(const [key,value] of Object.entries({width:box.width,height:box.height,rx:5*unit,fill:'#fffdf4',stroke:'#202020','stroke-width':unit}))rect.setAttribute(key,String(value));
 for(const [key,value] of Object.entries({x:box.width/2,y:box.height/2,'text-anchor':'middle','dominant-baseline':'central','font-family':'system-ui,sans-serif','font-size':14*unit,'font-weight':700,fill:'#202020'}))text.setAttribute(key,String(value));
 if(text.textContent!==label)text.textContent=label;
}
