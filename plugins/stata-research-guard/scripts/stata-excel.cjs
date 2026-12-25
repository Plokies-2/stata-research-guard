"use strict";
const fs = require("node:fs");
const zlib = require("node:zlib");
const path = require("node:path").posix;

// 압축을 디스크에 풀지 않고 필요한 OOXML 항목만 읽는다.
function parts(file, compareAll=false) {
  if(compareAll && fs.statSync(file).size>256*1024*1024) throw Error("Large workbook");
  const b = fs.readFileSync(file);
  let end = b.length - 22;
  while (end >= Math.max(0, b.length - 65557) &&
    (b.readUInt32LE(end) !== 0x06054b50 || end+22+b.readUInt16LE(end+20)!==b.length)) end--;
  if (end < Math.max(0,b.length-65557) || b.readUInt32LE(end+4)) throw Error("Invalid or multipart XLSX");
  const entries = new Map();
  let i = b.readUInt32LE(end+16), budget = 256*1024*1024;
  const count = b.readUInt16LE(end+10);
  if (count===65535) throw Error("ZIP64 unsupported");
  for(let k=0;k<count;k++){
    if(b.readUInt32LE(i)!==0x02014b50) throw Error("Invalid ZIP directory");
    const n=b.readUInt16LE(i+28), name=b.toString("utf8",i+46,i+46+n);
    if(entries.has(name)) throw Error("Duplicate part "+name);
    entries.set(name,i);
    i+=46+n+b.readUInt16LE(i+30)+b.readUInt16LE(i+32);
  }
  function read(name,optional=false){
    const j=entries.get(name);
    if(j===undefined){
      if(optional) return "";
      throw Error("Missing part "+name);
    }
    const h=b.readUInt32LE(j+42), how=b.readUInt16LE(j+10), size=b.readUInt32LE(j+24);
    if(b.readUInt32LE(h)!==0x04034b50 || b.readUInt16LE(j+8)&1 || ![0,8].includes(how)
       || size>67108864 || (budget-=size)<0) throw Error("Unsupported ZIP part "+name);
    const start=h+30+b.readUInt16LE(h+26)+b.readUInt16LE(h+28);
    const raw=b.subarray(start,start+b.readUInt32LE(j+20));
    const data=how===0?raw:zlib.inflateRawSync(raw,{maxOutputLength:size||1});
    if(data.length!==size || (zlib.crc32 && zlib.crc32(data)!==b.readUInt32LE(j+16))) throw Error("Damaged part "+name);
    if(compareAll) return data;
    const xml=data.toString("utf8");
    if(/<!DOCTYPE|<!ENTITY|\x00/.test(xml)) throw Error("Unsupported workbook XML");
    return xml.replace(/<!--[\s\S]*?-->/g,"").replace(/(<\/?)[\w.-]+:/g,"$1");
  }
  if(!compareAll) return read;
  if(!entries.has("xl/workbook.xml")) throw Error("Missing workbook");
  // Hash every part, including images and styles, without ZIP timestamps or compression.
  const hash=require("node:crypto").createHash("sha256");
  for(const name of [...entries.keys()].sort()){
    const data=read(name);
    hash.update(JSON.stringify([name,data.length])).update(data);
  }
  return hash.digest("hex");
}
function decode(s){
  return s.replace(/&(amp|lt|gt|quot|apos|#x[\da-fA-F]+|#\d+);/g,(_,k)=>
    k[0]==="#"?String.fromCodePoint(k[1]==="x"?parseInt(k.slice(2),16):Number(k.slice(1))):
    ({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"})[k]);
}
function* tags(xml,key) {
  const pat=new RegExp("<"+key+"(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</"+key+"\\s*>)","g");
  for(const m of xml.matchAll(pat)){
    const a=Object.fromEntries([...m[1].matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)]
      .map(x=>[x[1],decode(x[3]??x[4])]));
    yield [a,m[2]||""];
  }
}
const body=(xml,key)=>tags(xml,key).next().value?.[1]||"";
const stringValue=xml=>[...tags(xml,"t")].map(([,v])=>decode(v)).join("");
const hidden=entry=>entry.hidden==="1"||entry.hidden==="true";
function columnNumber(letters=""){
  let n=0;
  for(const ch of letters) n=n*26+ch.charCodeAt(0)-64;
  return n;
}
function inspect(Workbook,{variables=[],headerRows,rowsBySheet,allowHeaders=[],visit}={}){
  const read=parts(Workbook);
  const styles=read("xl/styles.xml",true);
  const formats={1:"0",2:"0.00",3:"#,##0",4:"#,##0.00",9:"0%",10:"0.00%"};
  for(const [f] of tags(styles,"numFmt")) formats[f.numFmtId]=f.formatCode;
  const codes=Array.from(tags(body(styles,"cellXfs"),"xf"), ([f])=>formats[f.numFmtId]);
  const strings=Array.from(tags(read("xl/sharedStrings.xml",true),"si"), ([,v])=>stringValue(v));
  const paths=new Map();
  for(const [rel] of tags(read("xl/_rels/workbook.xml.rels"),"Relationship")){
    if(rel.TargetMode!=="External") paths.set(rel.Id,path.normalize(rel.Target.replace(/^\/?(?:xl\/)?/,"xl/")));
  }
  const allowed=new Set(allowHeaders);
  const names=new Set(variables.filter(name=>!allowed.has(name))), result=[];
  const validRows=rows=>Array.isArray(rows)&&rows.length>0&&rows.every(n=>Number.isSafeInteger(n)&&n>=1);
  if(headerRows!==undefined&&!validRows(headerRows)) throw Error("Invalid header rows");
  if(rowsBySheet!==undefined&&(!rowsBySheet||typeof rowsBySheet!=="object"||Array.isArray(rowsBySheet)||
      !Object.values(rowsBySheet).every(validRows))) throw Error("Invalid per-sheet header rows");
  if(headerRows&&rowsBySheet) throw Error("Choose --rows or --rows-by-sheet");
  for(const [sheet] of tags(body(read("xl/workbook.xml"),"sheets"),"sheet")){
    const part=paths.get(sheet["r:id"]??sheet.id);
    if(!part) throw Error("Missing sheet relationship");
    if(!part.startsWith("xl/worksheets/")) continue;
    const Sheet=sheet.name, textExamples=[], examples=[], headers=[];
    const rows=new Set(rowsBySheet ? (Object.hasOwn(rowsBySheet,Sheet)?rowsBySheet[Sheet]:[]) : (headerRows ?? [1]));
    const checkHeaders=variables.length>0&&rows.size>0;
    const seenRows=new Set(), unreadHeaders=[];
    let TextZeroOrOne=0, Checked=0, OtherFormats=0, RoundedToZeroOrOne=0;
    const xml=read(part);
    if(!/<sheetData[\s/>]/.test(xml)) throw Error("Missing worksheet data");
    const sheetData=body(xml,"sheetData");
    const hiddenSheet=sheet.state==="hidden"||sheet.state==="veryHidden";
    const hiddenCols=Array.from(tags(body(xml,"cols"),"col"),([col])=>col).filter(hidden);
    // putexcel can leave a value under a merged heading. Only its top-left cell is visible.
    const merges=Array.from(tags(body(xml,"mergeCells"),"mergeCell"),([m])=>{
      const [,first,left,top,right,bottom]=/^(([A-Z]+)(\d+)):([A-Z]+)(\d+)$/.exec(m.ref)??[];
      if(!first)throw Error("Invalid merge range on "+Sheet);
      return {first,left:columnNumber(left),top:Number(top),right:columnNumber(right),bottom:Number(bottom)};
    }).sort((a,b)=>b.top-a.top);
    let active=[], mergeRow;
    for(const [line,cells] of tags(sheetData,"row")) for(const [c,v] of tags(cells,"c")){
      const raw=body(v,"v");
      const formula=/<f[\s/>]/.test(v);
      // Worksheet rows may omit r even when the cell has a complete address.
      const rowNumber=checkHeaders && Number(c.r?.match(/\d+$/)?.[0]);
      const header=checkHeaders&&rows.has(rowNumber);
      if(header) seenRows.add(rowNumber);
      const code=codes[c.s||0];
      const masked=hiddenSheet||hidden(line)||code===";;;";
      if(masked||hiddenCols.length||merges.length||active.length){
        const [,col,row]=/^([A-Z]+)(\d+)$/.exec(c.r)??[];
        const column=columnNumber(col);
        // Worksheet rows are ordered. Keep only ranges crossing the current row.
        if(row && mergeRow!==row){
          mergeRow=row;
          while(merges.length && merges.at(-1).top<=row) active.push(merges.pop());
          active=active.filter(m=>row<=m.bottom);
        }
        if(masked||hiddenCols.some(c=>column>=c.min&&column<=c.max)||
            active.some(m=>c.r!==m.first&&column>=m.left&&column<=m.right)){
          if(header)unreadHeaders.push(c.r);
          if(c.t||formula||!raw) visit?.({Sheet,cell:c.r});
          continue;
        }
      }
      if(c.t && c.t!=="n"){
        const text=(c.t==="s"&&/^\d+$/.test(raw)?strings[Number(raw)]:
          c.t==="inlineStr"?stringValue(v):c.t==="str"&&raw?decode(raw):undefined)?.trim();
        if(text){
          if(/^(?:[+−-]?[01]\.0+|\([01]\.0+\))\**$/.test(text)){
            TextZeroOrOne++;
            if(textExamples.length<6) textExamples.push(c.r);
          }
          if(header&&!formula&&names.has(text)) headers.push({cell:c.r,text});
        }
        // Formula caches may be stale. Preserve display flags but never rely on a cached label.
        if(text||formula||text===undefined) visit?.({Sheet,cell:c.r,text:formula?undefined:text});
        if(header&&(formula||text===undefined)) unreadHeaders.push(c.r);
        continue;
      }
      if(formula) visit?.({Sheet,cell:c.r});
      if(header&&(formula||raw.trim())) unreadHeaders.push(c.r);
      if(!raw.trim()) continue;
      // A trailing comma scales by 1,000. Interior commas only group digits.
      const m=/^[#0]+(?:,[#0]+)*(?:\.([0#]+))?(,{0,2})(%)?$/.exec(code);
      const value=Math.abs(Number(raw)), digits=m?.[1]?.length||0;
      if(!m || digits>15 || !Number.isFinite(value)){OtherFormats++;continue;}
      Checked++;
      // Compare half-unit boundaries directly. Multiplying 1.005 by 100 falls just below 100.5.
      const unit=1000**m[2].length, half=unit/(2*(m[3]?100:1)*10**digits);
      if((value!==0 && value<half && code.includes("0"))||(value!==unit && value>=unit-half && value<unit+half)){
        RoundedToZeroOrOne++;
        if(examples.length<6) examples.push(c.r);
      }
    }
    const missingRows=[...rows].filter(n=>!seenRows.has(n));
    result.push({Workbook,Sheet,Checked,OtherFormats,RoundedToZeroOrOne,Examples:examples.join(", "),
      TextZeroOrOne, TextExamples:textExamples.join(", "),
      RawHeaders:checkHeaders&&seenRows.size?headers:null,
      HeaderRows:[...rows], HeaderCheck:!checkHeaders||!seenRows.size?"unverified":missingRows.length||unreadHeaders.length?"partial":"checked",
      UnverifiedHeaderRows:checkHeaders?missingRows:[], UnreadHeaderCells:unreadHeaders});
  }
  if(!result.length) throw Error("No worksheets found");
  if(rowsBySheet) for(const name of Object.keys(rowsBySheet)){
    if(!result.some(s=>s.Sheet===name)) throw Error("Unknown worksheet: "+name);
  }
  return result;
}
module.exports={inspect, workbookDigest:file=>parts(file,true)};
if(require.main===module){
  const args=process.argv.slice(2), files=[], options={};
  for(const a of args){
    if(a.startsWith("--variables=")) options.variables=a.slice(12).split(",").map(s=>s.trim()).filter(Boolean);
    else if(a.startsWith("--allow-headers=")) options.allowHeaders=a.slice(16).split(",").map(s=>s.trim()).filter(Boolean);
    else if(a.startsWith("--rows=")) {
      options.headerRows=a.slice(7).split(",").map(Number);
      if(options.headerRows.some(n=>!Number.isInteger(n)||n<1)) throw Error("Invalid header rows");
    } else if(a.startsWith("--rows-by-sheet=")) options.rowsBySheet=JSON.parse(fs.readFileSync(a.slice(16),"utf8").replace(/^\uFEFF/,""));
    else files.push(a);
  }
  if(!files.length) throw Error("node stata-excel.cjs [--variables=x,y] [--rows=1,2 | --rows-by-sheet=rows.json] [--allow-headers=x] file.xlsx ...");
  console.log(JSON.stringify(files.flatMap(file=>inspect(file,options)),null,2));
}
