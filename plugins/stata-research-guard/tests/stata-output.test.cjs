"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {inspect}=require("../scripts/stata-excel.cjs");
const {snapshot,compare}=require("../scripts/stata-models.cjs");
const book=path.join(__dirname,"fixtures","output-check.xlsx");

test("raw names need a dictionary and exact header matches",()=>{
  assert.equal(inspect(book)[0].RawHeaders,null);
  assert.deepEqual(inspect(book,{variables:["income"]})[0].RawHeaders,[{cell:"A1",text:"income"}]);
  const [sheet]=inspect(book,{variables:["income","age"],headerRows:[1]});
  assert.deepEqual(sheet.RawHeaders,[{cell:"A1",text:"income"}]);
  assert.deepEqual([sheet.Checked,sheet.OtherFormats,sheet.Examples],[5,1,"A3, B3"]);
  assert.equal(sheet.Sheet,"A & B");
});
test("check only selected worksheet rows and respect requested headings",()=>{
  const options={variables:["income"],rowsBySheet:{"A & B":[1,999]}};
  const [sheet]=inspect(book,options);
  assert.equal(sheet.HeaderCheck,"partial");
  assert.deepEqual(sheet.UnverifiedHeaderRows,[999]);
  assert.deepEqual(inspect(book,{...options,allowHeaders:["income"]})[0].RawHeaders,[]);
  assert.throws(()=>inspect(book,{rowsBySheet:{unknown:[1]}}),/Unknown worksheet/);
  assert.throws(()=>inspect(book,{...options,headerRows:[1]}),/Choose/);
});
test("track saved names separately from table evidence",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"models-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const put=id=>fs.writeFileSync(path.join(dir,id+".ster"),"mock");
  put("base");put("old");
  const a=snapshot(dir);
  fs.unlinkSync(path.join(dir,"old.ster"));
  put("adj");
  const b=snapshot(dir);
  const c={sheet:"A & B",rows:[2],labels:{base:"Basic",adj:"Adjusted"},exact:true};
  assert.deepEqual(compare(a,b,book,c).missingSaved,["old"]);
  assert.deepEqual(compare(a,b,book,c).missingTable,["old"]);
  const clean=compare(a,b,book,{...c,drop:["old"],add:["adj"]});
  assert.deepEqual(clean.missingSaved,[]);
  assert.deepEqual(clean.missingTable,[]);
  assert.deepEqual(clean.added,["adj"]);
  assert.deepEqual(compare(a,b,book,{...c,add:["new"]}).missingSaved,["old","new"]);
  assert.deepEqual(compare(a,b,book,{...c,columns:["A"]}).missingTable,["old","adj"]);
  assert.equal(compare(a,b,book).missingTable,null);
  assert.deepEqual(compare(a,b,book,{drop:["base"]}).retainedAfterDrop,["base"]);
  assert.throws(()=>compare(a,b,book,{sheet:"Absent"}),/Unknown sheet/);
  assert.throws(()=>compare(a,b,book,{labels:{base:"old"}}),/Ambiguous/);
  assert.throws(()=>snapshot(dir,{"base.ster":["adj"]}),/duplicate/);
  assert.throws(()=>snapshot(dir,{"absent.ster":["test"]}),/Unknown/);
  assert.throws(()=>inspect(path.join(dir,"base.ster")),/Invalid/);
});

test("combined estimation files and paired table labels",()=>{
  const state={version:1,files:[{names:["x","y"]}]};
  const options={sheet:"A & B",keyColumns:["A","B"],exact:true,labels:{x:"Basic | Adjusted",y:"Basic | Other"}};
  const result=compare(state,state,book,options);
  assert.deepEqual(result.missingTable,["y"]);
  assert.equal(result.tableMatches.x[0].cell,"A2,B2");
});

test("Stata count receipts catch omissions inside a combined file",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"counts-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const receipt=path.join(dir,"counts.tsv");
  fs.writeFileSync(path.join(dir,"both.ster"),"mock");
  fs.writeFileSync(receipt,"both.ster\t2\r\n");
  const map={"both.ster":["m1","m2"]};
  assert.equal(snapshot(dir,map,receipt).countsChecked,true);
  assert.throws(()=>snapshot(dir,{},receipt),/differs/);
  fs.writeFileSync(receipt,"both.ster\t1\n");
  assert.throws(()=>snapshot(dir,map,receipt),/differs/);
});

test("exact coverage needs distinct trimmed labels and a readable selection", () => {
  const state = {version:1, files:[{names:["x","y"]}]};
  const config = {sheet:"A & B", rows:[2], labels:{x:" Basic ", y:"Adjusted"}, exact:true};
  assert.deepEqual(compare(state,state,book,config).missingTable,[]);
  assert.throws(()=>compare(state,state,book,{...config,labels:{x:" Basic ",y:"Basic"}}),/Ambiguous/);
  const unseen = compare(state,state,book,{...config,rows:[999]});
  assert.equal(unseen.missingTable, null);
  assert.deepEqual(unseen.unverified, ["x","y"]);
  for(const selection of [{rows:["2"]},{rows:[]},{columns:["A2"]},{columns:[]},{add:["x"],drop:["x"]}]){
    assert.throws(()=>compare(state,state,book,{...config,...selection}),/Invalid|conflict/);
  }
  assert.throws(()=>compare(state,{version:1,files:[{names:["x","x"]}]},book,config),/duplicate/);
});
