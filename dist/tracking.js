export function distance(a,b){
  return a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length;
}
// A role is assigned only when both the alternatives and competing detections
// are sufficiently far away. Never fill a missing role by elimination.
export function assign(people,profiles,previous){
  const costs=people.map(person=>profiles.map((samples,role)=>{
    if(!person.shirt || !samples.length) return Infinity;
    const appearance=Math.min(...samples.map(s=>distance(s,person.shirt)));
    const last=previous[role];
    const near=last && Math.hypot(last.x-person.x,last.y-person.y)<.08;
    return appearance+(near ? 0 : .035);
  }));
  return [0,1].map(role=>{
    const order=people.map((_,i)=>i).sort((a,b)=>costs[a][role]-costs[b][role]);
    const i=order[0], best=costs[i]?.[role];
    if(i===undefined || best>.16 || !Number.isFinite(best)) return null;
    if(costs[i][1-role]-best<.055 || (order.length>1 && costs[order[1]][role]-best<.055)) return null;
    return people[i];
  });
}
const sample=document.createElement('canvas');
sample.width=96;sample.height=64;
const ctx=sample.getContext('2d',{willReadFrequently:true});
export function describeFrame(video,faces){
  ctx.drawImage(video,0,0,96,64);
  const data=ctx.getImageData(0,0,96,64).data;
  const pixel=(x,y,c)=>data[(Math.floor(y)*96+Math.floor(x))*4+c]/255;
  const scene=[];
  for(let y=3;y<64;y+=8) for(let x=3;x<96;x+=8) for(let c=0;c<3;c++) scene.push(pixel(x,y,c));
  const people=faces.map(face=>{
    const xs=face.map(p=>p.x), ys=face.map(p=>p.y);
    const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
    const x=(l+r)/2,y=(t+b)/2,w=r-l,h=b-t, shirt=[];
    if(b+.55*h<1 && x-w*.35>0 && x+w*.35<1){
      for(const dx of [-.28,0,.28]) for(let c=0;c<3;c++){
        const values=[];
        for(const dy of [.25,.35,.45,.55]) values.push(pixel((x+dx*w)*96,(b+dy*h)*64,c));
        values.sort((a,b)=>a-b);shirt.push((values[1]+values[2])/2);
      }
    }
    return {face,x,y,w,h,shirt:shirt.length?shirt:null};
  });
  return {scene,people};
}
