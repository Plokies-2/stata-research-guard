"use strict";
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {inspect}=require("./stata-excel.cjs");

// 저장 파일의 상대 경로가 기본 식별자다. 합본은 명시한 순서대로 관리한다.
function snapshot(dir, members={}, receipt){
  const counts=new Map();
  if(receipt){
    for(const line of fs.readFileSync(receipt,"utf8").replace(/^\uFEFF/,"").trimEnd().split(/\r?\n/)){
      const [file,n,...extra]=line.split("\t");
      if(!file||extra.length||!/^[1-9]\d*$/.test(n)||counts.has(file))throw Error("Invalid count receipt");
      counts.set(file,Number(n));
    }
  }
  const files=[], ids=new Set(), used=new Set();
  function scan(root){
    for(const entry of fs.readdirSync(root,{withFileTypes:true})){
      const full=path.join(root,entry.name);
      if(entry.isSymbolicLink()) throw Error("Unexpected link: "+full);
      if(entry.isDirectory()){scan(full);continue;}
      if(!entry.isFile() || !/\.ster$/i.test(entry.name)) continue;
      const file=path.relative(dir,full).split(path.sep).join("/");
      const data=fs.readFileSync(full);
      if(!data.length) throw Error("Empty .ster: "+file);
      const names=members[file]??[file.slice(0,-5)];
      if(!Array.isArray(names)||!names.length) throw Error("Missing names: "+file);
      if(receipt && counts.get(file)!==names.length) throw Error("Saved count differs from mapped names: "+file);
      for(const id of names){
        if(typeof id!=="string" || !id.trim() || ids.has(id)) throw Error("Invalid or duplicate model: "+id);
        ids.add(id);
      }
      used.add(file);
      files.push({file,names,sha256:crypto.createHash("sha256").update(data).digest("hex")});
    }
  }
  scan(dir);
  for(const file of Object.keys(members)) if(!used.has(file)) throw Error("Unknown file: "+file);
  if(receipt && counts.size!==files.length)throw Error("Stale count receipt");
  if(!files.length) throw Error("No .ster files");
  return {version:1,countsChecked:Boolean(receipt),files:files.sort((a,b)=>a.file.localeCompare(b.file))};
}
function compare(before,after,book,config={}){
  const names=s=>{
    if(s.version!==1 || !s.files?.length || s.files.some(f=>!Array.isArray(f.names)||!f.names.length)) throw Error("Invalid snapshot");
    const list=s.files.flatMap(f=>f.names), ids=new Set(list);
    if(ids.size!==list.length || list.some(id=>typeof id!=="string"||!id.trim())) throw Error("Invalid or duplicate model");
    return ids;
  };
  const old=names(before), now=names(after), drop=new Set(config.drop||[]);
  if(config.add?.some(id=>drop.has(id))) throw Error("Add and drop conflict");
  for(const id of drop) if(!old.has(id)) throw Error("Unknown removal: "+id);
  const expected=new Set([...old,...now,...(config.add||[])].filter(x=>!drop.has(x)));
  const labels=new Map(), hits=new Map();
  for(const id of [...expected,...drop]){
    const label=config.labels?.[id]??id;
    if(typeof label!=="string" || !label.trim() || labels.has(label.trim())) throw Error("Ambiguous label: "+label);
    labels.set(label.trim(),id);
  }
  for(const id of Object.keys(config.labels||{})) if(!expected.has(id)&&!drop.has(id)) throw Error("Unknown model: "+id);
  // 세로형 표에서는 한 행의 결과변수와 사양을 묶어 구별한다.
  const keys=config.keyColumns, grouped=new Map(), unreadTableCells=[], seenRows=new Set();
  if(config.rows && (!Array.isArray(config.rows)||!config.rows.length||!config.rows.every(n=>Number.isSafeInteger(n)&&n>=1))) throw Error("Invalid rows");
  const columns=keys||config.columns;
  if((keys&&config.columns) || (columns && (!Array.isArray(columns)||!columns.length||
      !columns.every(k=>typeof k==="string"&&/^[A-Z]+$/.test(k))||new Set(columns).size!==columns.length))) throw Error("Invalid columns or keyColumns");
  function record(text,Sheet,cell){
    if(!labels.has(text))return;
    const id=labels.get(text);
    if(!hits.has(id))hits.set(id,[]);
    hits.get(id).push({Sheet,cell});
  }
  const sheets=inspect(book,{visit:({Sheet,cell,text})=>{
    if(config.sheet && Sheet!==config.sheet) return;
    const [,col,row]=/^([A-Z]+)([1-9]\d*)$/.exec(cell)??[];
    if(!col) throw Error("Invalid cell address on "+Sheet);
    if(config.rows && !config.rows.includes(Number(row))) return;
    if(columns && !columns.includes(col)) return;
    if(text===undefined) return unreadTableCells.push({Sheet,cell});
    if(!keys){
      seenRows.add(Number(row));
      return record(text,Sheet,cell);
    }
    const k=JSON.stringify([Sheet,row]);
    if(!grouped.has(k))grouped.set(k,new Map());
    grouped.get(k).set(col,text);
  }});
  for(const [k,values] of grouped){
    const [Sheet,row]=JSON.parse(k);
    if(!keys.every(c=>values.has(c)))continue;
    seenRows.add(Number(row));
    record(keys.map(c=>values.get(c)).join(" | "),Sheet,keys.map(c=>c+row).join(","));
  }
  if(config.sheet&&!sheets.some(s=>s.Sheet===config.sheet)) throw Error("Unknown sheet");
  const confirmed=config.exact===true && config.sheet && (config.rows||columns) && !unreadTableCells.length &&
    seenRows.size>0 && (!config.rows||config.rows.every(row=>seenRows.has(row)));
  const absent=[...expected].filter(id=>!hits.has(id));
  return {
    countsChecked:before.countsChecked===true && after.countsChecked===true,
    added:[...now].filter(id=>!old.has(id)),
    missingSaved:[...expected].filter(id=>!now.has(id)),
    missingTable:confirmed?absent:null,
    unverified:[...expected].filter(id=>hits.has(id)?hits.get(id).length>1:!confirmed),
    ...(unreadTableCells.length && {unreadTableCells}),
    retainedAfterDrop:[...drop].filter(id=>now.has(id)||hits.has(id)),
    tableMatches:Object.fromEntries(hits)
  };
}
module.exports={snapshot,compare};
if(require.main===module){
  const [action,a,b,c,d]=process.argv.slice(2);
  const load=f=>f?JSON.parse(fs.readFileSync(f,"utf8").replace(/^\uFEFF/,"")):{};
  if(action==="snapshot"&&a&&b) fs.writeFileSync(b,JSON.stringify(snapshot(a,load(c).members,d),null,2)+"\n",{flag:"wx"});
  else if(action==="compare"&&a&&b&&c) console.log(JSON.stringify(compare(load(a),load(b),c,load(d)),null,2));
  else throw Error("snapshot DIR OUT.json [config.json [counts.tsv]] | compare BEFORE.json AFTER.json TABLE.xlsx [config.json]");
}
