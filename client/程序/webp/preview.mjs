// Local WebP previews for Windows machines without the WIC WebP extension.
// Uses the unmodified webp_codec.wasm from Microsoft Playwright 1.62.1.
// See LICENSE, NOTICE and libwebp-COPYING alongside the module.
import { existsSync,readFileSync,mkdirSync,writeFileSync,renameSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { blobId } from "../git-store.mjs";
let codec;
function moduleInstance() {
  if(codec) return codec;
  const file=readFileSync(new URL("webp_codec.wasm",import.meta.url));
  if(createHash("sha256").update(file).digest("hex")!=="164cd9583a3e4d081f767d3b41ff0a730443dc7535fcc5caff83561463384b79")
    throw Error("预览组件校验失败");
  const stop=()=>{throw Error("无法预览这张 WebP 图");};
  const grow=bytes=>{
    if(bytes<=0||bytes>128*1024*1024) return 0;
    const pages=Math.ceil((bytes-codec.f.buffer.byteLength)/65536);
    try {if(pages>0)codec.f.grow(pages);return 1;} catch{return 0;}
  };
  codec=new WebAssembly.Instance(new WebAssembly.Module(file),{a:{a:()=>0,b:grow,c:stop,d:()=>{},e:stop}}).exports;
  codec.g();
  return codec;
}
export function ensurePreview(pic,dir) {
  if(!/\.webp$/i.test(pic.target))return "";
  const folder=join(dir,"预览"),out=join(folder,pic.oid+".bgra");
  if(existsSync(out))return out;
  const original=readFileSync(pic.path);
  if (blobId(original)!==pic.oid)return "";
  const api=moduleInstance(),ptr=api.k(original.length+8);
  if(!ptr)throw Error("预览内存不足");
  let pixels;
  try{
    new Uint8Array(api.f.buffer,ptr+8,original.length).set(original);
    pixels=api.i(ptr+8,original.length,ptr,ptr+4);
    if(!pixels) throw Error("不支持该 WebP 预览");
    const [w,h]=new Uint32Array(api.f.buffer,ptr,2);
    if(!w||!h||w*h>31*1024*1024)throw Error("图片超出预览尺寸");
    const view=new Uint8Array(api.f.buffer,pixels,w*h*4),ratio=Math.min(1,512/Math.max(w,h));
    const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
    const b=Buffer.alloc(8+width*height*4);
    b.writeUInt32LE(width,0);b.writeUInt32LE(height,4);
    for(let y=0,k=8;y<height;y++) {
      const row=Math.floor((y+0.5)*h/height)*w;
      for(let x=0;x<width;x++) {
        const from=4*(row+Math.floor((x+0.5)*w/width));
        b[k++]=view[from+2];b[k++]=view[from+1];b[k++]=view[from];b[k++]=view[from+3];
      }
    }
    mkdirSync(folder,{recursive:true});
    writeFileSync(out+".new",b);renameSync(out+".new",out);
    return out;
  } finally {
    if(pixels)api.j(pixels);
    api.l(ptr);
  }
}
