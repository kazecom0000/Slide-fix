import type { Job, JobResult, WorkerMessage } from './model';

type Task = {
  key: string; job: Job; progress: (value:number)=>void;
  resolve: (result:JobResult)=>void; reject:(error:Error)=>void;
};

export class ImageQueue {
  private worker?: Worker;
  private active?: Task;
  private pending: Task[] = [];
  private timeout?: ReturnType<typeof setTimeout>;
  private startWorker:()=>Worker;
  private engineUrl:()=>string;
  constructor(startWorker:()=>Worker,engineUrl:()=>string) {
    this.startWorker=startWorker;
    this.engineUrl=engineUrl;
  }
  enqueue(key:string, job:Job, progress:Task['progress']=()=>{}) {
    this.cancel(key);
    return new Promise<JobResult>((resolve,reject)=>{
      this.pending.push({key,job,progress,resolve,reject});
      this.next();
    });
  }
  cancel(key?:string) {
    const aborted = new DOMException('キャンセルしました。','AbortError');
    this.pending = this.pending.filter(task=>{
      if(key!==undefined && task.key!==key) return true;
      task.reject(aborted);
      return false;
    });
    if(this.active && (key===undefined || this.active.key===key)) {
      this.stop();
      this.finish(aborted);
    }
  }
  private stop() {
    this.worker?.terminate();
    this.worker=undefined;
  }
  private finish(result: JobResult | Error) {
    const task=this.active;
    clearTimeout(this.timeout);
    this.active=undefined;
    if(result instanceof Error) task?.reject(result);
    else task?.resolve(result);
    if(!this.pending.length) this.stop();
    queueMicrotask(()=>this.next());
  }
  private next() {
    if(this.active || !this.pending.length) return;
    this.active=this.pending.shift()!;
    try {
      if(!this.worker) {
        const worker=this.startWorker();
        this.worker=worker;
        worker.onmessage=({data}:MessageEvent<WorkerMessage>)=>{
          if(this.worker!==worker) return;
          switch(data.type) {
            case 'progress': this.active?.progress(data.value); break;
            case 'result': this.finish(data.result); break;
            case 'error': this.finish(new Error(data.message)); break;
          }
        };
        worker.onerror=()=>{
          if(this.worker!==worker) return;
          this.stop();
          this.finish(new Error('画像処理を開始できません。最新のブラウザで開き直してください。'));
        };
      }
      this.timeout=setTimeout(()=>{
        this.stop();
        this.finish(new Error('処理時間の上限に達しました。画像のサイズを縮小して再試行してください。'));
      },90000);
      const engine=this.engineUrl();
      this.worker.postMessage({engine,job:this.active.job});
    } catch (error) {
      this.stop();
      this.finish(error instanceof Error?error:new Error(String(error)));
    }
  }
}
export const queue=new ImageQueue(
  ()=>new Worker(new URL('./image.worker.ts',import.meta.url),{type:'module'}),
  ()=>new URL(import.meta.env.BASE_URL+'opencv.mjs',document.baseURI).href,
);

