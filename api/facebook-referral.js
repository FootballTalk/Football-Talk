'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
module.exports=async(req,res)=>{
res.setHeader('Cache-Control','no-store');
res.setHeader('X-Robots-Tag','noindex, nofollow');
if(!['GET','HEAD'].includes(req.method))return res.status(405).end();
const source=req.query?.source;
if(!['facebook-page','facebook-group'].includes(source))return res.status(400).send('Invalid source');
let target;
try{
const raw=req.query?.to;
if(typeof raw!=='string'||!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\'))throw Error();
target=new URL(raw,'https://www.footballtalk.uk');
if(target.origin!=='https://www.footballtalk.uk'||target.pathname.startsWith('/api/')||target.pathname==='/22law')throw Error();
}catch{return res.status(400).send('Invalid destination');}
target.searchParams.set('utm_source','facebook');
target.searchParams.set('utm_medium','social');
target.searchParams.set('utm_content',source);
const ua=String(req.headers['user-agent']||'');
if(req.method==='GET'&&ua&&!/bot|crawler|spider|facebookexternalhit|facebot|preview|headless/i.test(ua)&&!/prefetch|prerender/i.test(String(req.headers['sec-purpose']||req.headers.purpose||''))){
try{
const cfg=fs.readFileSync(path.join(process.cwd(),'config.js'),'utf8');
const url=(cfg.match(/SUPABASE_URL:\s*'([^']+)'/)||[])[1],key=(cfg.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/)||[])[1];
if(!url||!key)throw Error('Missing configuration');
const r=await fetch(url+'/rest/v1/poll_responses',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=minimal'},signal:AbortSignal.timeout(2500),body:JSON.stringify({poll_id:'facebook-referral:'+Date.now()+':'+crypto.randomBytes(5).toString('hex'),answer:JSON.stringify({source,test:req.query?.ft_test==='1'||target.searchParams.has('ft_test'),path:target.pathname,articleId:(target.searchParams.get('id')||'').slice(0,100),country:String(req.headers['x-vercel-ip-country']||'unknown').slice(0,8),createdAt:new Date().toISOString()})})});
if(!r.ok)throw Error('Storage HTTP '+r.status);
}catch(e){console.error('Referral storage failed',e.message);}
}
res.setHeader('Location',target.href);return res.status(302).end();
};