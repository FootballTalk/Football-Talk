'use strict';
const crypto=require('node:crypto');
const {performance,inspect}=require('../../lib/search-console.cjs');
const hash=x=>crypto.createHash('sha256').update(x).digest();
module.exports=async(req,res)=>{
res.setHeader('Cache-Control','no-store');res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'");
if(req.method==='GET')return res.status(200).send('<!doctype html><h1>Football Talk Google reporting</h1><form method="post"><input type="password" name="password" required><label>Optional article URL for indexing review <input name="page" type="url"></label><button>Retrieve report</button><button name="campaignTest" value="1">Run campaign report test</button></form>');
if(req.method!=='POST')return res.status(405).end();
const body=typeof req.body==='string'?Object.fromEntries(new URLSearchParams(req.body)):req.body||{};
const secret=process.env.GSC_SETUP_PASSWORD;
if(!secret||!crypto.timingSafeEqual(hash(String(body.password||'')),hash(secret)))return res.status(403).send('Access denied');
const end=new Date(Date.now()-4*86400000),start=new Date(end.getTime()-89*86400000);
const dates={startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10)};
try{if(body.campaignTest==='1'){const page='https://www.footballtalk.uk/';const secret=process.env.CRON_SECRET;if(!secret)throw new Error('Server authentication unavailable');const run=async payload=>{const r=await fetch('https://www.footballtalk.uk/api/google-search-console/campaign',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error('Campaign endpoint HTTP '+r.status);return r.json();};const [report,indexing]=await Promise.all([run({page,...dates}),run({page,review:true})]);return res.status(200).json({test:'campaign endpoint',report,indexing});}if(body.page){const indexing=await inspect(String(body.page));return res.status(200).json({page:body.page,indexing});}const [worldwide,uk]=await Promise.all([performance(dates),performance({...dates,ukOnly:true})]);return res.status(200).json({worldwide,uk});}catch(e){return res.status(502).json({error:e.message});}
};