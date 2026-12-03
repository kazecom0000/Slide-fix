import type { Format, JobResult } from './model';

export function fileNames(files: File[], format: Format, serial: boolean) {
  const used=new Set<string>();
  const ext=format==='jpeg'?'jpg':format;
  return files.map((file,i)=>{
    const base=serial?String(i+1).padStart(Math.max(3,String(files.length).length),'0'):
      (file.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim()||'slide');
    let name=base+'.'+ext,suffix=2;
    while(used.has(name.toLowerCase())) {
      name=base+'-'+suffix+'.'+ext;
      suffix++;
    }
    used.add(name.toLowerCase());
    return name;
  });
}
export function saveFile(blob:Blob,name:string){
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download=name;
  document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function makeZip(entries:{name:string;image:Blob}[],level:number,onProgress:(n:number)=>void) {
  const { default: JSZip }=await import('jszip');
  const zip=new JSZip();
  for(const {name,image} of entries) zip.file(name,image);
  return zip.generateAsync({type:'blob',compression:level===0?'STORE':'DEFLATE',compressionOptions:{level}},
    ({percent})=>onProgress(percent));
}
export async function makePdf(entries:JobResult[]) {
  const { jsPDF }=await import('jspdf');
  const orientation=(e:JobResult)=>e.width>=e.height?'landscape':'portrait';
  const pdf=new jsPDF({orientation:orientation(entries[0]),compress:true,format:'a4',unit:'mm'});
  for(const [i,e] of entries.entries()){
    if(i>0) pdf.addPage('a4',orientation(e));
    const w=pdf.internal.pageSize.getWidth(),h=pdf.internal.pageSize.getHeight();
    const k=Math.min((w-16)/e.width,(h-16)/e.height);
    const width=e.width*k,height=e.height*k;
    pdf.addImage(new Uint8Array(await e.image.arrayBuffer()),'JPEG',(w-width)/2,(h-height)/2,width,height,'page-'+i,'FAST');
  }
  return pdf.output('blob');
}

