'use strict';
const assert=require('node:assert/strict');
const e=require('./lib/partner-reporting.cjs');
const google=require('./lib/search-console.cjs');
const fs=require('node:fs');
const c={id:'test',partner:'test',pages:['https://www.footballtalk.uk/'],start_date:'2025-01-01',end_date:'2025-01-30',active:true,is_test:false};
const original=fs.readFileSync;
fs.readFileSync=(p,...rest)=>String(p).endsWith('/config.js')?"SUPABASE_ANON_KEY: 'fixture'":original(p,...rest);
process.env.FT_REPORTING_TOKEN='fixture';
let fail=true,ready=false;
const saved=new Map();
global.fetch=async(url,{body})=>{
 const {op,args}=JSON.parse(body);
 let result=[];
 if(op==='campaigns')result=[c,{...c,id:'excluded',is_test:true}];
 if(op==='reports')result=Array.from(saved.values());
 if(op==='save'){
  assert.equal(args.campaign_id,'test');
  assert.ok(!saved.has(args.milestone));
  saved.set(args.milestone,args);result=true;
 }
 return {ok:true,json:async()=>result};
};
google.performance=async()=>{if(fail)throw Error('outage');return {rows:[]}};
google.inspect=async()=>({indexStatusResult:{verdict:'PASS'}});
google.complete=async()=>ready;
(async()=>{
 assert.equal((await e.run()).failed.length,1);
 assert.equal(saved.size,0);
 fail=false;
 assert.equal((await e.run()).written,6);
 assert.equal((await e.run()).written,0);
 ready=true;
 assert.equal((await e.run()).written,1);
 assert.equal((await e.run()).written,0);
 assert.equal(saved.size,7);
 assert.equal(saved.get('day-14').payload.google[0].indexing.verdict,'PASS');
 assert.equal(saved.get('day-14').payload.google[0].uk,null);
 console.log('Outage, retry, duplicate, reconciliation, indexing and missing-data tests passed');
})().catch(err=>{console.error(err);process.exitCode=1});