'use strict';
const {rpc,identity}=require('../lib/partner-reporting.cjs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 const ua=req.headers['user-agent']||'';
 if(req.headers.origin!=='https://www.footballtalk.uk'||!ua||/bot|crawler|spider|facebookexternalhit|preview|headless/i.test(ua))return res.status(403).end();
 const {page,source,view_id,test}=req.body||{};
 if(typeof page!=='string'||page.length>600||!/^\/[a-z0-9/_.%-]*(\?id=[a-z0-9._%-]{1,100})?$/i.test(page)||!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i.test(view_id))return res.status(400).end();
 try{
   const path=identity('https://www.footballtalk.uk'+page);
   await rpc('view',{page:path,source:['facebook-page','facebook-group','google-referral','internal','other'].includes(source)?source:'unknown',country:req.headers['x-vercel-ip-country']||null,view_id,test:test===true});
   return res.status(204).end();
 }catch{return res.status(502).end()}
};