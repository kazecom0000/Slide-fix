import { useRef, useState } from 'react';
import { ScanLine, Minus, Plus, RotateCcw, Sparkles, SlidersHorizontal, Image as ImageIcon } from 'lucide-react';
import { clamp, validQuad, type Aspect, type Quad, type Settings } from './model';

type Props = {
  original?: string; image?: string; quad: Quad; settings: Settings; busy: boolean; confirmed: boolean;
  onApply: (quad:Quad,settings:Settings)=>void; onReset:()=>void; onDetect:()=>void;
};

export function Editor({original,image,quad,settings,busy,confirmed,onApply,onReset,onDetect}:Props) {
  const [mode,setMode]=useState<'edit'|'compare'|'after'>(original&&!confirmed?'edit':'compare');
  const [zoom,setZoom]=useState(100);
  const [draftQuad,setQuad]=useState(quad);
  const [draft,setDraft]=useState(settings);
  const overlay=useRef<HTMLDivElement>(null);
  const pointer=useRef<{id:number;index:number} | null>(null);
  const update=<K extends keyof Settings>(key:K,value:Settings[K])=>setDraft(s=>({...s,[key]:value}));
  function setPoint(index:number,x:number,y:number) {
    setQuad(q=>{
      const copy=[...q] as Quad;
      copy[index]={x:clamp(x,0,1),y:clamp(y,0,1)};
      return copy;
    });
  }
  const valid=validQuad(draftQuad);
  const dirty=JSON.stringify(draftQuad)!==JSON.stringify(quad)||JSON.stringify(draft)!==JSON.stringify(settings);
  const bounds=mode==='edit'&&original;
  return <>
    <div className="toolbar">
      <div className="segmented" aria-label="プレビュー表示">
        <button type="button" aria-pressed={mode==='compare'} onClick={()=>setMode('compare')}>比較</button>
        <button type="button" aria-pressed={mode==='edit'} onClick={()=>setMode('edit')}><ScanLine size={15}/> 範囲指定</button>
        <button type="button" aria-pressed={mode==='after'} onClick={()=>setMode('after')}>補正後</button>
      </div>
      <div className="zoom">
        <button className="icon" type="button" title="縮小" aria-label="縮小" onClick={()=>setZoom(n=>Math.max(50,n-25))}><Minus size={15}/></button>
        <button className="zoom-value" type="button" aria-label="拡大率を戻す" onClick={()=>setZoom(100)}>{zoom}%</button>
        <button className="icon" type="button" title="拡大" aria-label="拡大" onClick={()=>setZoom(n=>Math.min(300,n+25))}><Plus size={15}/></button>
      </div>
    </div>
    <div className={'workspace-preview '+(mode==='compare'?'compare':'')}>
      {mode!=='after' && <div className="preview-cell">
        <span className="preview-label">{mode==='edit'?'四隅を移動':'補正前'}</span>
        {original ? <div className="image-stage" style={{width:zoom+'%'}} ref={overlay}>
          <img src={original} draggable={false} alt="補正前の画像"/>
          {bounds && <>
            <svg className="quad-shape" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
              <polygon points={draftQuad.map(p=>p.x*1000+','+p.y*1000).join(' ')} className={valid?'':'invalid'}/>
            </svg>
            {draftQuad.map((p,i)=><button key={i} type="button" className="handle" style={{left:p.x*100+'%',top:p.y*100+'%'}}
              aria-label={['左上','右上','右下','左下'][i]+'の角'}
              onPointerDown={e=>{pointer.current={id:e.pointerId,index:i};e.currentTarget.setPointerCapture(e.pointerId);}}
              onPointerMove={e=>{
                if(pointer.current?.id!==e.pointerId || pointer.current.index!==i || !overlay.current) return;
                const rect=overlay.current.getBoundingClientRect();
                setPoint(i,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height);
              }}
              onLostPointerCapture={()=>{pointer.current=null;}}
              onKeyDown={e=>{
                const delta:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
                const move=delta[e.key];if(!move) return;
                e.preventDefault();
                const step=e.shiftKey?0.025:0.005;
                setPoint(i,p.x+move[0]*step,p.y+move[1]*step);
              }}
            />)}
          </>}
        </div>:<div className="image-placeholder"><ImageIcon size={24}/> 元画像のプレビュー</div>}
      </div>}
      {mode!=='edit' && <div className="preview-cell">
        <span className="preview-label after-label">補正後</span>
        {image ? <div className="image-stage" style={{width:zoom+'%'}}><img src={image} alt="補正後の画像" draggable={false}/></div>:
          <div className="image-placeholder"><ScanLine size={24}/> {busy?'画像を処理しています':'補正結果のプレビュー'}</div>}
      </div>}
    </div>
    <div className="adjust">
      <div className="adjust-heading"><h3><SlidersHorizontal size={16}/> 画像調整</h3>
        <button className="ghost" type="button" disabled={busy||!original} onClick={onReset}><RotateCcw size={15}/> リセット</button>
      </div>
      <fieldset disabled={busy||!original} className="adjust-grid">
        <label className="aspect">アスペクト比
          <select value={draft.aspect} onChange={e=>update('aspect',e.target.value as Aspect)}>
            <option value="auto">自動</option><option>16:9</option><option>4:3</option><option value="custom">自由指定</option>
          </select>
        </label>
        {draft.aspect==='custom' && <div className="ratio">
          <label>比率の幅<input type="number" min="1" max="100" value={draft.ratioW} onChange={e=>update('ratioW',e.target.valueAsNumber || 1)}/></label>
          <label>比率の高さ<input type="number" min="1" max="100" value={draft.ratioH} onChange={e=>update('ratioH',e.target.valueAsNumber || 1)}/></label>
        </div>}
        {([{key:'angle',label:'回転',min:-180,max:180,unit:'°'}, {key:'brightness',label:'明るさ',min:-50,max:50,unit:''},
          {key:'contrast',label:'コントラスト',min:-70,max:70,unit:''},{key:'sharpness',label:'鮮明度',min:0,max:100,unit:''}] as const).map(s=>
          <label key={s.key} className="slider"><span>{s.label}<output>{draft[s.key]}{s.unit}</output></span>
            <input type="range" aria-label={s.label} min={s.min} max={s.max} value={draft[s.key]} onChange={e=>update(s.key,e.target.valueAsNumber)}/>
          </label>)}
        <label className="check"><input type="checkbox" checked={draft.denoise} onChange={e=>update('denoise',e.target.checked)}/> ノイズを軽減</label>
      </fieldset>
      {!valid && <p className="warning" role="alert">四隅を交差しない位置に移動してください。</p>}
      <div className="adjust-actions">
        <button className="secondary" type="button" disabled={busy} onClick={onDetect}><Sparkles size={15}/> 自動検出</button>
        <button className="primary" type="button" disabled={busy||!original||!valid||(!dirty&&confirmed)} onClick={()=>{onApply(draftQuad,draft);setMode('compare');}}>補正を適用</button>
      </div>
    </div>
  </>;
}

