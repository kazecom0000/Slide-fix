import { area, clamp, distance, orderQuad, validQuad, type Point, type Quad } from './model';

type CV = typeof import('@techstark/opencv-js');
type Mat = InstanceType<CV['Mat']>;
type Line = { a: Point; b: Point; angle: number; position: number; length: number };

function intersect(left: Line, right: Line): Point | undefined {
  const {a,b} = left, {a:c,b:d} = right;
  const ux=b.x-a.x, uy=b.y-a.y, vx=d.x-c.x, vy=d.y-c.y;
  const det=ux*vy-uy*vx;
  if (Math.abs(det)<left.length*right.length*0.24) return;
  const t=((c.x-a.x)*vy-(c.y-a.y)*vx)/det;
  return {x:a.x+t*ux,y:a.y+t*uy};
}
function pairs(lines: Line[], span: number) {
  return lines.flatMap((a,i)=>lines.slice(i+1).filter(b=>
    Math.abs(a.position-b.position)>span*0.24 && Math.abs(a.angle-b.angle)<38
  ).map(b=>[a,b] as const));
}
export function findSlide(cv: CV, frame: ImageData) {
  const {width:w,height:h}=frame;
  const gray=new cv.Mat(), blur=new cv.Mat(), edge=new cv.Mat(), weak=new cv.Mat();
  const mask=new cv.Mat(), closed=new cv.Mat(), lines=new cv.Mat();
  const source=cv.matFromImageData(frame), kernel=cv.getStructuringElement(cv.MORPH_RECT,new cv.Size(5,5));
  const candidates: Quad[]=[];
  try {
    cv.cvtColor(source,gray,cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray,blur,new cv.Size(5,5),0,0,cv.BORDER_DEFAULT);
    cv.Canny(blur,edge,22,66);
    cv.Canny(blur,weak,7,28);
    cv.threshold(blur,mask,0,255,cv.THRESH_BINARY | cv.THRESH_OTSU);
    const collect=(input:Mat)=>{
      const contours=new cv.MatVector(), hierarchy=new cv.Mat(), approx=new cv.Mat();
      try {
        cv.morphologyEx(input,closed,cv.MORPH_CLOSE,kernel);
        cv.findContours(closed,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
        for(let i=0;i<contours.size();i++){
          const contour=contours.get(i);
          try {
            if(Math.abs(cv.contourArea(contour))<w*h*0.055) continue;
            const perimeter=cv.arcLength(contour,true);
            for(const tolerance of [0.012,0.022,0.038]){
              cv.approxPolyDP(contour,approx,tolerance*perimeter,true);
              if(approx.rows!==4 || !cv.isContourConvex(approx)) continue;
              const data=approx.data32S;
              candidates.push(orderQuad(Array.from({length:4},(_,j)=>({x:data[j*2],y:data[j*2+1]}))));
              break;
            }
          }finally{contour.delete();}
        }
      }finally{contours.delete();hierarchy.delete();approx.delete();}
    };
    collect(edge);collect(weak);collect(mask);
    cv.HoughLinesP(edge,lines,1,Math.PI/180,Math.round(Math.min(w,h)*0.06),Math.min(w,h)*0.22,Math.min(w,h)*0.09);
    const horizontal:Line[]=[],vertical:Line[]=[];
    for(let i=0;i<lines.rows;i++){
      const data=lines.data32S,k=i*4;
      let a={x:data[k],y:data[k+1]},b={x:data[k+2],y:data[k+3]};
      const flat=Math.abs(b.x-a.x)>=Math.abs(b.y-a.y);
      if(flat?a.x>b.x:a.y>b.y) [a,b]=[b,a];
      const slope=flat?(b.y-a.y)/(b.x-a.x):(b.x-a.x)/(b.y-a.y);
      const position=flat?a.y+(w/2-a.x)*slope:a.x+(h/2-a.y)*slope;
      (flat?horizontal:vertical).push({a,b,position,length:distance(a,b),angle:Math.atan(slope)*180/Math.PI});
    }
    const distinct=(found:Line[])=>{
      const selected:Line[]=[];
      for(const line of found.sort((a,b)=>b.length-a.length)){
        if(!selected.some(a=>Math.abs(a.position-line.position)<5 && Math.abs(a.angle-line.angle)<4)) selected.push(line);
        if(selected.length===10) break;
      }
      return selected;
    };
    for(const [a,b] of pairs(distinct(horizontal),h)) for(const [c,d] of pairs(distinct(vertical),w)){
      const points=[intersect(a,c),intersect(a,d),intersect(b,d),intersect(b,c)];
      if(points.every(p=>p && p.x>=0 && p.x<w && p.y>=0 && p.y<h)) candidates.push(orderQuad(points as Point[]));
    }

    // Favor consistent inner boundaries and penalize candidates on the photo frame.
    const data=blur.data,strong=edge.data,subtle=weak.data;
    const at=(x:number,y:number)=>Math.round(clamp(y,0,h-1))*w+Math.round(clamp(x,0,w-1));
    function score(q:Quad){
      const coverage=area(q)/(w*h);
      if(!validQuad(q)||coverage<0.075||coverage>0.985) return -1;
      const scores:number[]=[];
      let separation=0,inward=0,border=0,sidesAtFrame=0;
      const offset=Math.max(3,Math.min(w,h)*0.009);
      for(let i=0;i<4;i++){
        const a=q[i],b=q[(i+1)%4],length=distance(a,b);
        if(length<Math.min(w,h)*0.16) return -1;
        const vx=(a.y-b.y)/length,vy=(b.x-a.x)/length;
        let supportSum=0,onFrame=0;
        for(let j=1;j<=15;j++){
          const t=j/16,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
          if(x<4||x>w-5||y<4||y>h-5){border++;onFrame++;}
          const delta=data[at(x+vx*offset,y+vy*offset)]-data[at(x-vx*offset,y-vy*offset)];
          separation+=clamp(Math.abs(delta)/58,0,1);
          inward+=clamp(delta/70,-1,1);
          let support=0;
          for(let k=-3;k<=3;k++){
            const index=at(x+k*vx,y+k*vy);
            support=Math.max(support,strong[index]?1:subtle[index]?0.75:0);
          }
          supportSum+=support;
        }
        if(onFrame>11) sidesAtFrame++;
        scores.push(supportSum/15);
      }
      if(sidesAtFrame>=2) return -1;
      const measured=(distance(q[0],q[1])+distance(q[2],q[3]))/(distance(q[0],q[3])+distance(q[1],q[2]));
      const aspect=Math.max(...[16/9,4/3,16/10].map(r=>Math.exp(-2*Math.abs(Math.log(measured/r)))));
      const mean=scores.reduce((a,b)=>a+b,0)/4,min=Math.min(...scores);
      if(mean<0.27||min<0.13) return -1;
      return mean*0.27+min*0.15+separation/60*0.17+inward/60*0.16
        +Math.sqrt(coverage)*0.20+aspect*0.07-border/60*0.21;
    }
    let best:Quad|undefined,value=0.43;
    for(const q of candidates){
      const rank=score(q);
      if(rank>value){best=q;value=rank;}
    }
    return {quad:best?.map(p=>({x:p.x/(w-1),y:p.y/(h-1)})) as Quad|undefined,confidence:best?Math.min(1,value):0};
  }finally{[source,gray,blur,edge,weak,mask,closed,kernel,lines].forEach(mat=>mat.delete());}
}

