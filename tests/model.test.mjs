import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, fitSize, fullQuad, orderQuad, outputSize, validQuad } from '../src/model.ts';
import { fileNames } from '../src/export.ts';

test('orders a photographed quadrilateral and rejects a crossing',()=>{
  const expected=[{x:.12,y:.24},{x:.85,y:.08},{x:.90,y:.75},{x:.18,y:.84}];
  assert.deepEqual(orderQuad([expected[2],expected[0],expected[3],expected[1]]),expected);
  assert(validQuad(expected));
  assert.equal(validQuad([expected[0],expected[2],expected[1],expected[3]]),false);
  assert.equal(validQuad(expected.map(p=>({...p,y:0}))),false);
});
test('honors ratios and bounds the full-quality render',()=>{
  const result=outputSize(fullQuad,1600,900,{...defaults,aspect:'4:3'});
  assert.equal(result.width/result.height,4/3);
  const square=outputSize(fullQuad,1600,900,{...defaults,aspect:'custom',ratioW:1,ratioH:1});
  assert.equal(square.width,square.height);
  assert.deepEqual(outputSize(fullQuad,1600,900,defaults),{width:1600,height:900});
  assert.deepEqual(fitSize(8000,4500,4096,12),{width:4096,height:2304});
  const large=fitSize(6000,6000,4096,12);
  assert(large.width*large.height<=12e6+5000);
});
test('preserves names, disambiguates duplicates and supports serial numbering',()=>{
  const files=['授業.jpeg','授業.PNG','Slide.webp','slide.jpg'].map(name=>new File(['x'],name));
  assert.deepEqual(fileNames(files,'png',false),['授業.png','授業-2.png','Slide.png','slide-2.png']);
  assert.deepEqual(fileNames(files,'jpeg',true),['001.jpg','002.jpg','003.jpg','004.jpg']);
});

