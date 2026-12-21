'use strict';
const crypto=require('node:crypto');
const {performance,inspect}=require('../../lib/search-console.cjs');
const hash=x=>crypto.createHash('sha256').update(x).digest();
module.exports=async(req,res)=>{
res.setHeader('Cache-Control','no-store');
res.setHeader('X-Robots-Tag','noindex, nofollow');
if(req.method!=='POST')return res.status(405).end();
const secret=process.env.CRON_SECRET;
if(!secret||!crypto.timingSafeEqual(hash(String(req.headers.authorization||'')),hash('Bearer '+secret)))return res.status(403).end();
const {page,startDate,endDate,review}=req.body||{};
if(typeof page!=='string'||!page)return res.status(400).json({error:'Article URL required'});
try{
if(review===true)return res.status(200).json({page,indexing:await inspect(page)});
const dates={page,startDate,endDate};
const [worldwide,uk]=await Promise.all([performance(dates),performance({...dates,ukOnly:true})]);
return res.status(200).json({worldwide,uk});
}catch(e){return res.status(502).json({error:e.message});}
};