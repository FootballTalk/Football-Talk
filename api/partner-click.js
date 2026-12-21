const fs=require('fs');
const path=require('path');
const crypto=require('crypto');

function siteConfig(){
  const text=fs.readFileSync(path.join(process.cwd(),'config.js'),'utf8');
  const url=(text.match(/SUPABASE_URL:\s*'([^']+)'/)||[])[1];
  const key=(text.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/)||[])[1];
  if(!url||!key)throw new Error('Missing site config');
  return{url,key};
}
function headers(c,e={}){return{apikey:c.key,Authorization:`Bearer ${c.key}`,...e};}
function clean(v,max=80){return String(v||'').trim().toLowerCase().replace(/[^a-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,max);}
function host(v){try{return new URL(String(v||'')).hostname.slice(0,120)}catch{return'unknown'}}

module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'||req.method==='HEAD'){
    const group=req.query?.source==='facebook-group';
    const placement=group?'facebook-group':'facebook-page';
    let partner='22law';
    let destination='https://www.22law.co.uk/?utm_source=footballtalk&utm_medium=facebook&utm_campaign=22law_featured&utm_content='+placement;
    if(req.query?.campaign){
      try{
        const {rpc,today}=require('../lib/partner-reporting.cjs');
        const c=(await rpc('campaigns')).find(r=>r.id===req.query.campaign&&!r.is_test&&r.active&&r.start_date<=today()&&today()<=r.end_date);
        if(!c?.outbound_url||!c.outbound_url.startsWith('https://'))return res.status(404).end();
        partner=c.partner;destination=c.outbound_url;
      }catch{return res.status(503).end()}
    }
    const ua=String(req.headers['user-agent']||'');
    const preview=/bot|crawler|spider|facebookexternalhit|facebot|preview|headless/i.test(ua);
    const prefetch=/prefetch|prerender/i.test(String(req.headers['sec-purpose']||req.headers.purpose||''));
    if(req.method==='GET'&&!preview&&!prefetch&&ua){
      try{
        const cfg=siteConfig(),now=new Date().toISOString();
        const r=await fetch(cfg.url+'/rest/v1/poll_responses',{method:'POST',headers:headers(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify({poll_id:'partner-click:'+partner+':'+Date.now()+':'+crypto.randomBytes(5).toString('hex'),answer:JSON.stringify({partner,campaign:req.query?.campaign,placement,test:req.query?.ft_test==='1',country:String(req.headers['x-vercel-ip-country']||'unknown').slice(0,8),destinationHost:host(destination),createdAt:now})})});
        if(!r.ok)throw new Error('Storage HTTP '+r.status);
      }catch(e){console.error('Facebook partner click storage failed',e);}
    }
    if(req.query?.ft_test==='1')return res.status(204).end();
    res.setHeader('Location',destination);return res.status(302).end();
  }
  if(req.method!=='POST')return res.status(405).json({ok:false,error:'Method not allowed'});
  try{
    if(/bot|crawler|spider|facebookexternalhit|headless|preview/i.test(req.headers['user-agent']||''))return res.status(204).end();
    const partner=clean(req.body?.partner,50);
    if(!partner)return res.status(400).json({ok:false,error:'Missing partner'});
    const placement=clean(req.body?.placement||'unspecified',80)||'unspecified';
    const destinationHost=host(req.body?.destination);
    const now=new Date().toISOString();
    const id=`partner-click:${partner}:${Date.now()}:${crypto.randomBytes(5).toString('hex')}`;
    const cfg=siteConfig();
    const r=await fetch(`${cfg.url}/rest/v1/poll_responses`,{
      method:'POST',
      headers:headers(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),
      body:JSON.stringify({poll_id:id,answer:JSON.stringify({partner,placement,destinationHost,createdAt:now,channel:'website',country:req.headers['x-vercel-ip-country']||'unknown',viewId:String(req.body?.viewId||'').slice(0,36),test:req.body?.test===true})})
    });
    if(!r.ok)throw new Error(`Storage HTTP ${r.status}`);
    return res.status(200).json({ok:true});
  }catch(e){
    console.error('Partner click storage failed',e);
    return res.status(502).json({ok:false,error:'Unable to record partner click'});
  }
};
