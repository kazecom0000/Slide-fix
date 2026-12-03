import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ImageQueue } from '../src/queue.ts';

function setup(){
  const workers=[];
  const queue=new ImageQueue(()=>{
    const worker={
      messages:[],terminated:false,
      postMessage(message){this.messages.push(message);},
      terminate(){this.terminated=true;},
      emit(data){this.onmessage({data});},
    };
    workers.push(worker);
    return worker;
  },()=>'/opencv.mjs');
  return {queue,workers};
}
const tick=()=>new Promise(resolve=>queueMicrotask(resolve));
test('continues in order after a failed image and releases idle worker',async()=>{
  const {queue,workers}=setup();
  const progress=[];
  const first=queue.enqueue('a',{item:1},n=>progress.push(n));
  const failure=assert.rejects(first,/bad image/);
  const second=queue.enqueue('b',{item:2});
  assert.equal(workers[0].messages.length,1);
  workers[0].emit({type:'progress',value:30});
  workers[0].emit({type:'error',message:'bad image'});
  await failure;
  assert.deepEqual(progress,[30]);
  assert.equal(workers[0].messages[1].job.item,2);
  workers[0].emit({type:'result',result:{width:900}});
  assert.deepEqual(await second,{width:900});
  assert(workers[0].terminated);
});
test('cancels one active task without cancelling the remaining queue',async()=>{
  const {queue,workers}=setup();
  const first=queue.enqueue('a',{item:1});
  const failure=assert.rejects(first,{name:'AbortError'});
  const second=queue.enqueue('b',{item:2});
  queue.cancel('a');
  await failure;
  await tick();
  assert(workers[0].terminated);
  assert.equal(workers[1].messages[0].job.item,2);
  workers[1].emit({type:'result',result:{width:800}});
  assert.deepEqual(await second,{width:800});
});

