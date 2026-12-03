// The demonstration is an actual synthetic photograph sent through the same worker.
export async function demoFile() {
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=620;
  const ctx=canvas.getContext('2d')!;
  const wall=ctx.createLinearGradient(0,0,960,620);
  wall.addColorStop(0,'#495359');wall.addColorStop(1,'#20272b');
  ctx.fillStyle=wall;ctx.fillRect(0,0,960,620);
  const polygon=(points:number[][],color:string)=>{
    ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
  };
  polygon([[112,100],[850,56],[893,519],[154,550]],'#14191c');
  polygon([[140,122],[826,82],[863,492],[176,520]],'#edf0e8');
  ctx.save();
  ctx.transform(1,-0.055,0.085,1,174,148);
  ctx.fillStyle='#147965';ctx.fillRect(24,22,135,7);
  ctx.fillStyle='#193b36';ctx.font='bold 52px system-ui';ctx.fillText('Field Notes',24,94);
  ctx.fillStyle='#456960';ctx.font='20px system-ui';ctx.fillText('Planning an urban field study',26,135);
  ctx.fillStyle='#c3dcd3';ctx.fillRect(25,164,595,2);
  const bars=[['Observe',145],['Interview',245],['Analyze',197]] as const;
  for(const [i,[name,width]] of bars.entries()){
    ctx.fillStyle='#24443c';ctx.font='17px system-ui';ctx.fillText(name,28,209+i*46);
    ctx.fillStyle=['#3ca48a','#167660','#7cb6a4'][i];ctx.fillRect(150,193+i*46,width,20);
  }
  ctx.restore();
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('サンプルを作成できませんでした。')),'image/jpeg',0.94));
  return new File([blob],'slidefix-sample.jpg',{type:blob.type});
}

