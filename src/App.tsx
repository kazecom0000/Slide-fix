import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowDown, ArrowUp, Camera, Check, ChevronDown, CircleAlert, Download, FileImage,
  FileText, GripVertical, Images, Layers, LockKeyhole, Moon, Plus,
  RotateCcw, ScanLine, Sparkles, Sun, Trash2, UploadCloud, X, Archive,
} from 'lucide-react';
import { Editor } from './Editor';
import { demoFile } from './demo';
import { fileNames, makePdf, makeZip, saveFile } from './export';
import { defaults, fullQuad, type Format, type JobResult, type Quad, type Settings } from './model';
import { queue } from './queue';

type Status = 'waiting'|'working'|'done'|'manual'|'error'|'cancelled';
type Item = {
  id:string; file:File; fingerprint:string; status:Status; checked:boolean; progress:number;
  quad:Quad; settings:Settings; original?:string; image?:string; baseline?:{quad:Quad;settings:Settings};
  message?:string; revision:number;
};
const labels:Record<Status,string>={
  waiting:'待機中',working:'補正中',done:'補正済み',manual:'範囲を確認',error:'読み込み・処理エラー',cancelled:'キャンセル済み',
};
const pending=(x:Item)=>x.status==='waiting'||x.status==='working';
const accepted=/\.(jpe?g|png|webp|avif|bmp|gif|heic|heif|tiff?)$/i;
const raster=/^image\/(jpeg|png|x-png|webp|avif|bmp|x-ms-bmp|gif|heic|heif|tiff)$/i;
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
const uid=()=>globalThis.crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16)).join('-');
async function fingerprint(file:File) {
  const input=await file.arrayBuffer();
  if(crypto.subtle) return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',input)),b=>b.toString(16).padStart(2,'0')).join('');
  // Exact equality is verified below for same-size files on non-secure origins.
  return String(input.byteLength);
}
async function sameFile(file:File,other:File) {
  if(file.size!==other.size) return false;
  for(let offset=0;offset<file.size;offset+=1024*1024) {
    const [a,b]=await Promise.all([file.slice(offset,offset+1024*1024).arrayBuffer(),other.slice(offset,offset+1024*1024).arrayBuffer()]);
    const right=new Uint8Array(b);
    if(!new Uint8Array(a).every((value,index)=>value===right[index])) return false;
  }
  return true;
}

export function App(){
  const [theme,setTheme]=useState(()=>localStorage.getItem('slidefix-theme')==='light'?'light':'dark');
  const [items,setItems]=useState<Item[]>([]);
  const live=useRef<Item[]>([]);
  const versions=useRef(new Map<string,symbol>());
  const ingestion=useRef(Promise.resolve());
  const [active,setActive]=useState<string>();
  const [over,setOver]=useState(false);
  const [notice,setNotice]=useState('');
  const [format,setFormat]=useState<Format>('png');
  const [quality,setQuality]=useState(88);
  const [zipLevel,setZipLevel]=useState(0);
  const [serial,setSerial]=useState(false);
  const [scope,setScope]=useState<'all'|'selected'>('all');
  const [saving,setSaving]=useState<string>();
  const [dragged,setDragged]=useState<string>();
  const [moving,setMoving]=useState<string>();
  const gesture=useRef<{id:string; x:number; y:number; moved:boolean; target:string}|null>(null);
  const browse=useRef<HTMLInputElement>(null), camera=useRef<HTMLInputElement>(null);
  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('slidefix-theme',theme);},[theme]);
  const selected=items.find(x=>x.id===active);
  const done=items.filter(x=>x.status==='done').length;
  const processing=items.filter(pending);
  const checked=items.filter(x=>x.checked);
  const ready=items.filter(x=>x.status==='done'&&(scope==='all'||x.checked));
  const percent=items.length?Math.round(items.reduce((sum,x)=>sum+(pending(x)?x.progress:100),0)/items.length):0;

  function change(fn:(rows:Item[])=>Item[]){
    const next=fn(live.current);
    live.current=next;setItems(next);
  }
  function patch(id:string,update:Partial<Item>){change(rows=>rows.map(x=>x.id===id?{...x,...update}:x));}

  async function process(item:Item, operation:'detect'|'render', quad=item.quad, settings=item.settings) {
    const token=Symbol(item.id);
    versions.current.set(item.id,token);
    const current=()=>versions.current.get(item.id)===token;
    patch(item.id,{status:'waiting',progress:0,message:undefined});
    try {
      const result=await queue.enqueue(item.id,{file:item.file,operation,quad,settings},value=>{
        if(current()) patch(item.id,{status:'working',progress:value});
      });
      if(!current()) return;
      const previous=live.current.find(x=>x.id===item.id);
      if(!previous) return;
      if(previous.image) URL.revokeObjectURL(previous.image);
      if(result.original&&previous.original) URL.revokeObjectURL(previous.original);
      patch(item.id,{status:result.found?'done':'manual',progress:100,quad:result.quad,settings:result.settings,
        image:URL.createObjectURL(result.image),original:result.original?URL.createObjectURL(result.original):previous.original,
        baseline:operation==='detect'?{quad:result.quad,settings:result.settings}:previous.baseline,revision:previous.revision+1,
        message:result.found?undefined:'スライドの輪郭を確認できませんでした。四隅を指定して補正できます。',
      });
    } catch(error) {
      if(current()) patch(item.id,{status:error instanceof Error&&error.name==='AbortError'?'cancelled':'error',message:reason(error)});
    } finally {
      if(current()) versions.current.delete(item.id);
    }
  }
  function ingest(files:File[]){
    ingestion.current=ingestion.current.then(async()=>{
      const batch:Item[]=[];
      let duplicate=0,rejected=0;
      for(const file of files){
        if(!file.size||!(accepted.test(file.name)||raster.test(file.type))||file.size>100*1024*1024){rejected++;continue;}
        const hash=await fingerprint(file);
        const matches=[...live.current,...batch].filter(x=>x.fingerprint===hash);
        let exists=false;
        for(const item of matches) if(crypto.subtle||await sameFile(file,item.file)){exists=true;break;}
        if(exists){duplicate++;continue;}
        batch.push({id:uid(),file,fingerprint:hash,status:'waiting',checked:false,progress:0,
          quad:fullQuad,settings:defaults,revision:0});
      }
      if(batch.length){
        change(rows=>[...rows,...batch]);
        setActive(id=>id??batch[0].id);
        for(const item of batch) void process(item,'detect');
      }
      setNotice([duplicate?`重複する画像を ${duplicate} 枚省きました。`:'',
        rejected?`${rejected} 件を追加できません。ファイル形式と上限（1枚100 MB）を確認してください。`:''].filter(Boolean).join(' '));
    }).catch(error=>setNotice(reason(error)));
  }
  function onInput(e:ChangeEvent<HTMLInputElement>){
    ingest(Array.from(e.target.files??[]));e.target.value='';
  }
  const fileDrag=(e:DragEvent)=>Array.from(e.dataTransfer.types).includes('Files');
  function remove(id:string) {
    const row=live.current.find(x=>x.id===id);
    versions.current.delete(id);queue.cancel(id);
    if(row?.image) URL.revokeObjectURL(row.image);
    if(row?.original) URL.revokeObjectURL(row.original);
    const at=live.current.findIndex(x=>x.id===id);
    change(rows=>rows.filter(x=>x.id!==id));
    setActive(x=>x===id?live.current[Math.min(at,live.current.length-1)]?.id:x);
  }
  function move(from:string,to:string){
    if(from===to) return;
    change(rows=>{
      const a=rows.findIndex(x=>x.id===from),b=rows.findIndex(x=>x.id===to);
      if(a<0||b<0) return rows;
      const result=[...rows];
      result.splice(b,0,...result.splice(a,1));
      return result;
    });
  }
  async function exportFiles(kind:'single'|'zip'|'pdf'){
    const rows=kind==='single'?(selected?.status==='done'?[selected]:[]):ready;
    if(!rows.length||saving) return;
    setNotice('');
    setSaving('書き出し準備中…');
    try{
      const ext=kind==='pdf'?'jpeg':format;
      const names=fileNames(rows.map(x=>x.file),ext,serial);
      if(kind==='single'&&serial&&selected){
        names[0]=fileNames(items.map(x=>x.file),ext,true)[items.indexOf(selected)];
      }
      const entries:JobResult[]=[];
      for(const [i,row] of rows.entries()){
        const result=await queue.enqueue('export:'+row.id,{file:row.file,operation:'render',quad:row.quad,
          settings:row.settings,full:true,format:ext,quality:quality/100},
          value=>setSaving(`書き出し中 ${i+1}/${rows.length} · ${value}%`));
        entries.push(result);
      }
      if(kind==='single') saveFile(entries[0].image,names[0]);
      if(kind==='zip') saveFile(await makeZip(entries.map((e,i)=>({name:names[i],image:e.image})),zipLevel,
        value=>setSaving(`ZIP を作成中 · ${Math.round(value)}%`)),'slides.zip');
      if(kind==='pdf'){
        setSaving('PDF を作成中…');saveFile(await makePdf(entries),'slides.pdf');
      }
    }catch(error){setNotice(reason(error));}
    finally{setSaving(undefined);}
  }
  return <>
    <header className="app-header">
      <div className="header-inner">
        <a className="brand" href="./" aria-label="SlideFix ホーム"><span className="brand-icon"><ScanLine size={22}/></span><span>Slide<span>Fix</span></span></a>
        <div className="header-actions"><span className="local"><LockKeyhole size={14}/> ブラウザ内で処理</span>
          <button type="button" className="icon theme" onClick={()=>setTheme(theme==='dark'?'light':'dark')}
            aria-label={theme==='dark'?'ライトモード':'ダークモード'} title={theme==='dark'?'ライトモード':'ダークモード'}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button>
        </div>
      </div>
    </header>
    <main onDragOver={e=>{if(fileDrag(e)){e.preventDefault();setOver(true);}}}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null)) setOver(false);}}
      onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();setOver(false);ingest(Array.from(e.dataTransfer.files));}}>
      <input ref={browse} type="file" aria-label="画像ファイル" accept="image/*,.heic,.heif" multiple hidden onChange={onInput}/>
      <input ref={camera} type="file" aria-label="カメラ画像" accept="image/*" capture="environment" hidden onChange={onInput}/>
      <div className="page-heading">
        <div><h1>スライド画像補正</h1><p>撮影したスライドの傾きや台形歪みを、一括で補正できます。</p></div>
        <div className="heading-actions">
          <button className="secondary" type="button" onClick={()=>camera.current?.click()}><Camera size={17}/> カメラ</button>
          <button className="primary" type="button" onClick={()=>browse.current?.click()}><Plus size={18}/> 画像を追加</button>
        </div>
      </div>
      {notice&&<div className="notice" role="status"><CircleAlert size={17}/><span>{notice}</span>
        <button type="button" className="icon" aria-label="通知を閉じる" onClick={()=>setNotice('')}><X size={16}/></button></div>}
      <div className="layout">
        <section className="panel library-panel" aria-labelledby="images-title">
          <div className="panel-head"><h2 id="images-title"><Layers size={18}/> 画像一覧</h2><span className="count">{items.length} 枚</span></div>
          {items.length>0 ? <>
            <div className="library-top">
              <label className="check"><input type="checkbox" checked={checked.length===items.length}
                onChange={e=>{const on=e.target.checked;change(rows=>rows.map(x=>({...x,checked:on})));}}/> すべて選択</label>
              {checked.length>0&&<button type="button" className="ghost" disabled={saving!==undefined}
                onClick={()=>checked.forEach(row=>void process(row,'detect'))}><RotateCcw size={14}/> 選択を再補正</button>}
            </div>
            <ol className="list">
              {items.map((item,i)=><li key={item.id} data-row={item.id} data-status={item.status} data-testid="image-row"
                className={(item.id===active?'active ':'')+(moving===item.id?'drop-target':'')}
                onDragOver={e=>{if(dragged){e.preventDefault();setMoving(item.id);}}}
                onDrop={e=>{if(dragged){e.preventDefault();move(dragged,item.id);setDragged(undefined);setMoving(undefined);}}}>
                <button type="button" className="grip icon" title="ドラッグで並べ替え" aria-label={`${item.file.name} の並べ替え`}
                  draggable onDragStart={e=>{e.dataTransfer.setData('text/plain',item.id);e.dataTransfer.effectAllowed='move';setDragged(item.id);}}
                  onDragEnd={()=>{setDragged(undefined);setMoving(undefined);}}
                  onPointerDown={e=>{if(e.pointerType==='mouse')return;gesture.current={id:item.id,x:e.clientX,y:e.clientY,moved:false,target:item.id};e.currentTarget.setPointerCapture(e.pointerId);}}
                  onPointerMove={e=>{
                    const g=gesture.current;if(!g)return;
                    if(!g.moved&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<8)return;
                    g.moved=true;
                    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-row]')?.dataset.row;
                    if(target){g.target=target;setMoving(target);}
                  }}
                  onPointerUp={()=>{const g=gesture.current;if(g?.moved) move(g.id,g.target);gesture.current=null;setMoving(undefined);}}
                  onPointerCancel={()=>{gesture.current=null;setMoving(undefined);}}
                  onKeyDown={e=>{
                    const target=items[i+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)];
                    if(target&&target.id!==item.id){e.preventDefault();move(item.id,target.id);}
                  }}><GripVertical size={15}/></button>
                <input type="checkbox" checked={item.checked} aria-label={item.file.name+' を選択'} onChange={e=>patch(item.id,{checked:e.target.checked})}/>
                <button className="list-photo" type="button" onClick={()=>setActive(item.id)} aria-current={item.id===active?'true':undefined} title={item.file.name}>
                  {item.image?<img src={item.image} alt=""/>:<span className="thumb"><FileImage size={17}/></span>}
                  <span className="row-info"><strong>{item.file.name}</strong><small className={'status '+item.status}>
                    {item.status==='done'?<Check size={12}/>:item.status==='error'||item.status==='manual'?<CircleAlert size={12}/>:null}
                    {labels[item.status]}{item.status==='working'?` ${item.progress}%`:''}
                  </small></span>
                </button>
                <button type="button" className="icon row-remove" aria-label={item.file.name+' を削除'} title="削除" onClick={()=>remove(item.id)}><Trash2 size={15}/></button>
              </li>)}
            </ol>
            {selected&&<div className="reorder">
              <button type="button" className="secondary" disabled={items[0]===selected} onClick={()=>move(selected.id,items[items.indexOf(selected)-1].id)}><ArrowUp size={14}/> 上へ</button>
              <button type="button" className="secondary" disabled={items.at(-1)===selected} onClick={()=>move(selected.id,items[items.indexOf(selected)+1].id)}><ArrowDown size={14}/> 下へ</button>
            </div>}
          </>:<div className="list-empty"><span><Images size={24}/></span><p>画像がありません</p><small>追加した画像がここに並びます。</small></div>}
          <div className="progress-box">
            <div><span>処理の進捗</span><strong>{done} / {items.length} 枚 補正済み</strong></div>
            <progress aria-label="一括処理の進捗" max="100" value={percent}/>
            {processing.length>0&&<button className="ghost" type="button" onClick={()=>queue.cancel()}><X size={14}/> 処理をキャンセル</button>}
          </div>
        </section>
        <section className={'panel edit-panel '+(over?'drag-over':'')} aria-labelledby="editor-title">
          <div className="panel-head"><h2 id="editor-title"><ScanLine size={18}/> プレビュー</h2>
            {selected&&<span className="filename" title={selected.file.name}>{selected.file.name}</span>}</div>
          {selected ? <>
            {selected.message&&<p className="inline-notice" role="status"><CircleAlert size={16}/>{selected.message}</p>}
            {pending(selected)&&<div className="image-progress"><progress aria-label="画像処理の進捗" max="100" value={selected.progress}/><button className="ghost" type="button" onClick={()=>queue.cancel(selected.id)}>キャンセル</button></div>}
            <Editor key={selected.id+':'+selected.revision} original={selected.original} image={selected.image}
              quad={selected.quad} settings={selected.settings} busy={pending(selected)||saving!==undefined}
              confirmed={selected.status==='done'}
              onApply={(quad,settings)=>void process(selected,'render',quad,settings)}
              onReset={()=>void process(selected,'render',selected.baseline?.quad??fullQuad,selected.baseline?.settings??defaults)}
              onDetect={()=>void process(selected,'detect',fullQuad,defaults)}/>
          </>:<div className="empty-edit">
            <div className="dropzone">
              <div className="upload-art" aria-hidden="true"><i/><i/><span><UploadCloud size={34} strokeWidth={1.65}/></span></div>
              <h3>画像をドラッグ＆ドロップ</h3>
              <p>複数枚を追加すると、自動で補正が始まります。</p>
              <button className="primary" type="button" onClick={()=>browse.current?.click()}><Plus size={17}/> ファイルを選択</button>
              <small>JPEG、PNG、WebP など · 1枚 100 MBまで</small>
            </div>
            <button className="ghost example" type="button" onClick={()=>void demoFile().then(file=>ingest([file])).catch(e=>setNotice(reason(e)))}><Sparkles size={16}/> サンプル画像で試す</button>
          </div>}
        </section>
        <section className="panel export-panel" aria-labelledby="export-title">
          <div className="panel-head"><h2 id="export-title"><Download size={18}/> 書き出し</h2></div>
          <div className="export-content">
            <label>対象<div className="select-wrap"><select value={scope} onChange={e=>setScope(e.target.value as typeof scope)}>
              <option value="all">処理済みの全画像</option><option value="selected">選択した画像のみ</option>
            </select><ChevronDown size={15}/></div></label>
            <fieldset><legend>画像形式</legend><div className="segmented formats">
              {(['png','jpeg','webp'] as const).map(f=><button type="button" key={f} aria-pressed={format===f} onClick={()=>setFormat(f)}>{f.toUpperCase()}</button>)}
            </div></fieldset>
            <label className="slider"><span>画像の画質<output>{quality}%</output></span>
              <input type="range" min="20" max="100" value={quality} onChange={e=>setQuality(e.target.valueAsNumber)}/>
              <small>JPEG・WebP・PDF に適用</small>
            </label>
            <label>ZIP 圧縮<div className="select-wrap"><select value={zipLevel} onChange={e=>setZipLevel(Number(e.target.value))}>
              <option value={0}>保存のみ</option><option value={3}>軽い圧縮</option><option value={6}>標準圧縮</option><option value={9}>最大圧縮</option>
            </select><ChevronDown size={15}/></div></label>
            <label className="check"><input type="checkbox" checked={serial} onChange={e=>setSerial(e.target.checked)}/> ファイル名を連番にする</label>
            <hr/>
            <button className="primary export-button" type="button" disabled={!ready.length||!!saving} onClick={()=>void exportFiles('zip')}><Archive size={17}/> ZIPで一括保存</button>
            <button className="secondary export-button" type="button" disabled={!ready.length||!!saving} onClick={()=>void exportFiles('pdf')}><FileText size={17}/> PDFとして保存</button>
            <button className="secondary export-button" type="button" disabled={selected?.status!=='done'||!!saving} onClick={()=>void exportFiles('single')}><FileImage size={17}/> 表示中の画像を保存</button>
            {saving?<p className="order-note" role="status">{saving}</p>:<p className="order-note">PDFは画像一覧の順番で出力されます。</p>}
          </div>
        </section>
      </div>
      <footer><LockKeyhole size={14}/> 画像は端末内で処理され、外部に送信されません。</footer>
    </main>
  </>;
}

