// Coordinates are in the renderer's SVG space; unit is the number of SVG units per CSS pixel.
export function placeOutcomeLabel(positions,anchor,width,height,unit=1){
 const w=76*unit,h=26*unit,gap=10*unit,r=36*unit;
 const candidates=[{x:anchor.x+r,y:anchor.y-h/2},{x:anchor.x-w/2,y:anchor.y-r-h},{x:anchor.x-w-r,y:anchor.y-h/2},{x:anchor.x-w/2,y:anchor.y+r}];
 for(let row=0;row<3;row++)for(let col=0;col<7;col++)candidates.push({x:8*unit+col*(width-w-16*unit)/6,y:8*unit+row*(h+8*unit)});
 for(const p of candidates){
  if(p.x<4*unit||p.y<4*unit||p.x+w>width-4*unit||p.y+h>height-4*unit)continue;
  if(Object.values(positions).some(t=>t.x+r>p.x&&t.x-r<p.x+w&&t.y+r>p.y&&t.y-r<p.y+h))continue;
  return {...p,width:w,height:h};
 }
 return null;
}
