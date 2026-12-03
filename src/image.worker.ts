import { findSlide } from './detect';
import { clamp, fitSize, fullQuad, outputSize, validQuad, type Job, type JobResult, type WorkerMessage } from './model';

type CV = typeof import('@techstark/opencv-js');
type CvRuntime = CV & {onRuntimeInitialized?:()=>void};
const scope=self as unknown as DedicatedWorkerGlobalScope;
let runtime:Promise<{cv:CV}>|undefined;
function load(url:string){
  runtime??=(async()=>{
    const {default:engine}=await import(/* @vite-ignore */ url) as {default:CvRuntime|Promise<CvRuntime>};
    if(!engine) throw new Error('画像処理エンジンを読み込めませんでした。');
    const cv=engine instanceof Promise?await engine:engine;
    if(!cv.Mat) await new Promise<void>(resolve=>{cv.onRuntimeInitialized=resolve;});
    if(!cv?.Mat) throw new Error('画像処理エンジンを初期化できませんでした。');
    return {cv};
  })();
  return runtime;
}
function send(message:WorkerMessage){scope.postMessage(message);}
function progress(value:number){send({type:'progress',value});}
function canvas(width:number,height:number){
  const surface=new OffscreenCanvas(width,height);
  const ctx=surface.getContext('2d',{willReadFrequently:true});
  if(!ctx) throw new Error('画像処理用メモリを確保できませんでした。');
  return {surface,ctx};
}
function sampleSettings(pixels:Uint8Array,settings:Job['settings']){
  const bins=new Uint32Array(256);
  let count=0;
  for(let i=0;i<pixels.length;i+=28){
    bins[Math.round(0.2126*pixels[i]+0.7152*pixels[i+1]+0.0722*pixels[i+2])]++;
    count++;
  }
  function percentile(p:number){
    let acc=0;
    for(let i=0;i<bins.length;i++){acc+=bins[i];if(acc>=count*p)return i;}
    return 255;
  }
  const spread=percentile(0.97)-percentile(0.025),mid=percentile(0.5);
  return {...settings,brightness:Math.round(clamp((85-mid)*0.32,0,23)),
    contrast:Math.round(clamp((165-spread)*0.19,0,20))};
}
async function run(cv:CV,job:Job):Promise<JobResult>{
  progress(12);
  let bitmap:ImageBitmap;
  try{bitmap=await createImageBitmap(job.file,{imageOrientation:'from-image'});}
  catch{throw new Error('画像を読み込めませんでした。JPEG、PNG、WebPなどに変換して追加してください。');}
  try{
    if(bitmap.width<8||bitmap.height<8) throw new Error('画像が小さすぎます。');
    const input=fitSize(bitmap.width,bitmap.height,4096,12);
    const detection=fitSize(input.width,input.height,1040,1.1);
    let {settings}=job,quad=job.quad??fullQuad,found=true,confidence=0,original:Blob|undefined;
    if(job.operation==='detect'){
      const preview=canvas(detection.width,detection.height);
      preview.ctx.fillStyle='#fff';
      preview.ctx.fillRect(0,0,detection.width,detection.height);
      preview.ctx.drawImage(bitmap,0,0,detection.width,detection.height);
      progress(30);
      const result=findSlide(cv,preview.ctx.getImageData(0,0,detection.width,detection.height));
      quad=result.quad??fullQuad; found=!!result.quad; confidence=result.confidence;
      original=await preview.surface.convertToBlob({type:'image/jpeg',quality:0.89});
      preview.surface.width=1;preview.surface.height=1;
    }
    progress(54);
    if(!validQuad(quad)) throw new Error('四隅で交差しない範囲を指定してください。');
    const size=job.full?input:fitSize(input.width,input.height,1440,2);
    const source=canvas(size.width,size.height);
    source.ctx.fillStyle='#fff';
    source.ctx.fillRect(0,0,size.width,size.height);
    source.ctx.drawImage(bitmap,0,0,size.width,size.height);
    const inputMat=cv.matFromImageData(source.ctx.getImageData(0,0,size.width,size.height));
    source.surface.width=1;source.surface.height=1;
    const natural=outputSize(quad,input.width,input.height,settings);
    const {width,height}=job.full?natural:fitSize(natural.width,natural.height,1120,1.3);
    const warped=new cv.Mat(),rgb=new cv.Mat(),scratch=new cv.Mat();
    const a=cv.matFromArray(4,1,cv.CV_32FC2,quad.flatMap(p=>[p.x*(size.width-1),p.y*(size.height-1)]));
    const b=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,width-1,0,width-1,height-1,0,height-1]);
    const matrix=cv.getPerspectiveTransform(a,b);
    try{
      cv.warpPerspective(inputMat,warped,matrix,new cv.Size(width,height),cv.INTER_LINEAR,cv.BORDER_REPLICATE,new cv.Scalar());
      if(job.operation==='detect') settings=sampleSettings(warped.data,settings);
      cv.cvtColor(warped,rgb,cv.COLOR_RGBA2RGB);
      if(settings.denoise) cv.medianBlur(rgb,rgb,3);
      const contrast=1+settings.contrast/100;
      rgb.convertTo(rgb,-1,contrast,settings.brightness*1.65+128*(1-contrast));
      if(settings.sharpness>0){
        cv.GaussianBlur(rgb,scratch,new cv.Size(0,0),0.9,0,cv.BORDER_DEFAULT);
        const strength=settings.sharpness/100;
        cv.addWeighted(rgb,1+strength,scratch,-strength,0,rgb);
      }
      cv.cvtColor(rgb,warped,cv.COLOR_RGB2RGBA);
      const fixed=canvas(width,height);
      fixed.ctx.putImageData(new ImageData(new Uint8ClampedArray(warped.data),width,height),0,0);
      progress(82);
      let target=fixed.surface;
      if(settings.angle){
        const rad=settings.angle*Math.PI/180,cos=Math.abs(Math.cos(rad)),sin=Math.abs(Math.sin(rad));
        const tw=Math.ceil(width*cos+height*sin-1e-8),th=Math.ceil(width*sin+height*cos-1e-8);
        const scaled=fitSize(tw,th,4096,12);
        const rot=canvas(scaled.width,scaled.height);
        rot.ctx.fillStyle='#fff';
        rot.ctx.fillRect(0,0,scaled.width,scaled.height);
        rot.ctx.translate(scaled.width/2,scaled.height/2);
        rot.ctx.scale(scaled.width/tw,scaled.height/th);
        rot.ctx.rotate(rad);
        rot.ctx.drawImage(target,-width/2,-height/2);
        fixed.surface.width=1;fixed.surface.height=1;
        target=rot.surface;
      }
      const type='image/'+(job.format??'jpeg');
      const image=await target.convertToBlob({type,quality:job.quality??0.88});
      if(image.type!==type) throw new Error('このブラウザは選択した画像形式での保存に対応していません。');
      const result={image,original,quad,settings,width:target.width,height:target.height,found,confidence};
      target.width=1;target.height=1;
      return result;
    }finally{[inputMat,warped,rgb,scratch,a,b,matrix].forEach(mat=>mat.delete());}
  }finally{bitmap.close();}
}
scope.onmessage=async ({data}:{data:{engine:string;job:Job}})=>{
  try{
    progress(4);
    const {cv}=await load(data.engine);
    send({type:'result',result:await run(cv,data.job)});
  }catch(error){send({type:'error',message:error instanceof Error?error.message:String(error)});}
};

