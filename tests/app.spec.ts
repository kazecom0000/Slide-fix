import { test, expect, type Page, type Download } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

async function photo(page:Page, mode:'bright'|'dim'|'plain') {
  const encoded = await page.evaluate(kind=>{
    const canvas=document.createElement('canvas');canvas.width=900;canvas.height=600;
    const c=canvas.getContext('2d')!;
    c.fillStyle=kind==='dim'?'#282b2d':'#475764';c.fillRect(0,0,900,600);
    if(kind==='plain') return canvas.toDataURL('image/png').split(',')[1];
    const draw=(points:number[][],color:string)=>{
      c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
      c.closePath();c.fillStyle=color;c.fill();
    };
    draw([[82,91],[816,50],[851,522],[130,548]],'#16181b');
    draw([[115,120],[790,74],[821,494],[157,520]],kind==='dim'?'#555c5a':'#f1f6ed');
    c.fillStyle=kind==='dim'?'#3b514b':'#176d55';
    for(let y=170;y<400;y+=46) c.fillRect(250,y,400-(y-170)*0.6,18);
    return canvas.toDataURL('image/png').split(',')[1];
  },mode);
  return {name:mode+'.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')};
}
async function download(page:Page,name:string):Promise<Download> {
  const action=page.waitForEvent('download');
  await page.getByRole('button',{name,exact:true}).click();
  return action;
}

test('detects the inner slide, skips exact duplicates and keeps processing after a bad file',async({page})=>{
  const external:string[]=[];
  page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith('http://localhost:4173/')) external.push(r.url());});
  await page.goto('/');
  const bright=await photo(page,'bright'),dim=await photo(page,'dim');
  await page.getByLabel('画像ファイル',{exact:true}).setInputFiles([
    bright,{...bright,name:'duplicate.png'},{name:'broken.png',mimeType:'image/png',buffer:Buffer.from('invalid')},dim,
  ]);
  await expect(page.getByTestId('image-row')).toHaveCount(3);
  await expect(page.getByTestId('image-row').nth(2)).toHaveAttribute('data-status','done');
  await expect(page.getByTestId('image-row').nth(1)).toHaveAttribute('data-status','error');
  await expect(page.getByText('重複する画像を 1 枚省きました。')).toBeVisible();
  const result=page.getByRole('img',{name:'補正後の画像'});
  await expect(result).toBeVisible();
  await result.evaluate(async (img:HTMLImageElement)=>{await img.decode();});
  const pixel=await result.evaluate((img:HTMLImageElement)=>{
    const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
    const c=canvas.getContext('2d')!;c.drawImage(img,0,0);
    return { w:canvas.width, h:canvas.height, red:c.getImageData(12,12,1,1).data[0] };
  });
  expect(pixel.w).toBeLessThan(850);
  expect(pixel.h).toBeLessThan(530);
  expect(pixel.red).toBeGreaterThan(170);
  expect(external).toEqual([]);
});

test('manually confirms an undetected slide, supports 4:3 and downloads a valid PNG',async({page})=>{
  await page.goto('/');
  await page.getByLabel('画像ファイル',{exact:true}).setInputFiles(await photo(page,'plain'));
  await expect(page.getByTestId('image-row')).toHaveAttribute('data-status','manual');
  await page.getByRole('button',{name:'左上の角'}).press('Shift+ArrowRight');
  await page.getByLabel('アスペクト比').selectOption('4:3');
  await page.getByRole('button',{name:'補正を適用'}).click();
  await expect(page.getByTestId('image-row')).toHaveAttribute('data-status','done');
  const result=await download(page,'表示中の画像を保存');
  const bytes=await readFile((await result.path())!);
  expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(bytes.readUInt32BE(16)/bytes.readUInt32BE(20)).toBeCloseTo(4/3,2);
});

test('reorders previews, exports a ZIP with real images and produces a multipage PDF',async({page})=>{
  await page.goto('/');
  await page.getByLabel('画像ファイル',{exact:true}).setInputFiles([await photo(page,'bright'),await photo(page,'dim')]);
  await expect(page.getByTestId('image-row').nth(1)).toHaveAttribute('data-status','done');
  await page.getByRole('button',{name:/dim.png.*補正済み/}).click();
  await page.getByRole('button',{name:'上へ',exact:true}).click();
  await expect(page.getByTestId('image-row').first()).toContainText('dim.png');
  const zip=await download(page,'ZIPで一括保存');
  const archive=await JSZip.loadAsync(await readFile((await zip.path())!));
  expect(Object.keys(archive.files)).toEqual(['dim.png','bright.png']);
  expect((await archive.file('dim.png')!.async('nodebuffer')).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  const pdf=await download(page,'PDFとして保存');
  const text=(await readFile((await pdf.path())!)).toString('latin1');
  expect(text).toMatch(/^%PDF-/);
  expect(text).toMatch(/\/Count 2\b/);
  expect(text.match(/\/Subtype \/Image/g)).toHaveLength(2);
});

