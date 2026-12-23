import {chromium} from "playwright";

const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const headers=new Set(["EDUCATION","TECHNICAL SKILLS","EXPERIENCE","PROJECTS","ACHIEVEMENTS","LANGUAGES","AVAILABILITY"]);
export function printable(text:string,resume:boolean){
  const lines=text.trim().split(/\r?\n/);
  let section="";
  const body=lines.map((line,i)=>{
    const value=escape(line);
    if(!resume)return "<div>"+(value||"<br>")+"</div>";
    if(headers.has(line)){section=line;return "<h2>"+value+"</h2>"}
    if(!line)return "";
    if(!i)return "<h1>"+value+"</h1>";
    const title=(section==="EXPERIENCE" && /From |Until /.test(line))||
      (section==="PROJECTS" && (lines[i-1]===section||lines[i-1]?.startsWith("• ")))||lines[i-1]==="EDUCATION";
    return '<div class="'+(line.startsWith("• ")?"bullet":title?"title":"")+'">'+value+"</div>";
  }).join("");
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\'"><style>'+
    '@page{size:A4;margin:15mm 17mm}body{margin:0;font:11pt/1.4 Arial,sans-serif;color:#202b39;overflow-wrap:anywhere}'+
    'h1{font-size:23pt;margin:0 0 4pt;letter-spacing:-.6pt}h2{color:#17496c;font-size:12pt;letter-spacing:.4pt;border-bottom:1px solid #b3c6d5;padding-bottom:3pt;margin:12pt 0 5pt}'+
    'h1,h2,.title{break-after:avoid}.title{font-weight:bold;margin-top:4pt}.bullet{padding-left:12pt;text-indent:-12pt}div{overflow-wrap:anywhere;white-space:pre-wrap;break-inside:avoid;orphans:3;widows:3}'+
    (resume?"":"body{font-size:11.5pt;line-height:1.6}")+"</style>"+body;
}
export class PdfBusy extends Error {}

export class PdfQueue {
  private active=false;
  private readonly waiting=new Set<()=>void>();
  constructor(private readonly timeoutMs=20000){}

  async run<T>(render:()=>Promise<T>):Promise<T>{
    if(this.active){
      if(this.waiting.size>=4)throw new PdfBusy();
      await new Promise<void>((resolve,reject)=>{
        const start=()=>{clearTimeout(timer);resolve()};
        const timer=setTimeout(()=>{
          this.waiting.delete(start);
          reject(new PdfBusy());
        },this.timeoutMs);
        this.waiting.add(start);
      });
    }
    this.active=true;
    try{return await render()}
    finally{
      const next=this.waiting.values().next().value;
      if(next){this.waiting.delete(next);next()}
      else this.active=false;
    }
  }
}

const queue=new PdfQueue();
export function renderPdf(text:string,resume:boolean){
  return queue.run(async()=>{
    const browser=await chromium.launch({timeout:15000});
    try{
      const page=await browser.newPage({javaScriptEnabled:false,offline:true});
      await page.route("**/*",route=>route.abort());
      await page.setContent(printable(text,resume),{timeout:10000});
      return await page.pdf({format:"A4",preferCSSPageSize:true,tagged:true});
    }finally{await browser.close()}
  });
}
