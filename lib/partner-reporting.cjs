'use strict';
const google=require('./search-console.cjs');
const day=86400000;
const date=t=>new Date(t).toISOString().slice(0,10);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date());
function due(c,now=today()){
 const start=Date.parse(c.start_date),length=(Date.parse(c.end_date)-start)/day+1;
 if(!Number.isInteger(length)||length<1)throw Error('dates');
 const elapsed=(Date.parse(now)-start)/day;
 if(elapsed<0)return [];
 const jobs=[['launch',c.start_date]];
 for(let d=7;d<=Math.min(elapsed,length);d+=7)jobs.push(['day-'+d,date(start+(d-1)*day)]);
 if(elapsed>=length)jobs.push(['end-'+length,c.end_date]);
 if(elapsed>=length+2)jobs.push(['reconciled-'+c.end_date,c.end_date]);
 return jobs;
}
const fs=require('node:fs'),path=require('node:path');
async function rpc(op,args={}){
 const proof=process.env.FT_REPORTING_TOKEN;
 if(!proof)throw Error('configuration');
 const cfg=fs.readFileSync(path.join(process.cwd(),'config.js'),'utf8');
 const key=cfg.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/)?.[1];
 if(!key)throw Error('site configuration');
 const res=await fetch('https://cwilgnubzfpmfvoldttm.supabase.co/rest/v1/rpc/ft_reporting',{
   method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
   body:JSON.stringify({op,args,proof}),signal:AbortSignal.timeout(9000)
 });
 if(!res.ok)throw Error('partner_gateway HTTP '+res.status);
 return res.json();
}
async function list(op,args){
 const rows=[];
 for(;;){
  const batch=await rpc(op,{...args,offset:rows.length});
  rows.push(...batch);
  if(batch.length<500)return rows;
 }
}
function identity(page){
  const u=new URL(page);
  if(!['www.footballtalk.uk','footballtalk.uk'].includes(u.host)||u.protocol!=='https:'||u.username||u.password)throw Error('page');
  if(u.pathname.startsWith('/api/')||u.pathname==='/'&&u.searchParams.has('password'))throw Error('page');
 return u.pathname+(u.searchParams.has('id')?'?id='+encodeURIComponent(u.searchParams.get('id')):'');
}
function aggregate(c,rows,views=[]){
 const pages=new Set(c.pages.map(identity)),clicked=new Set(),ids=new Set(views.map(v=>v.view_id));
 const events=Object.create(null);
 function count(metric,country){
   const item=events[metric]??={total:0,uk:0,international:0,unknownCountry:0};
   item.total++;
   if(['GB','UK'].includes(country))item.uk++;
   else if(/^[A-Z]{2}$/.test(country||'')&&!['XX','ZZ'].includes(country))item.international++;
   else item.unknownCountry++;
 }
 for(const v of views){
   count('Page views',v.country);count('Views via '+v.source,v.country);count('Views · '+v.page,v.country);
 }
 for(const row of rows){
   let a;
   try{a=JSON.parse(row.answer)}catch{continue}
   if(!a||!!a.test!==!!c.is_test)continue;
   if(row.poll_id.startsWith('partner-click:'+c.partner+':')&&a.partner===c.partner){
     const placement=a.channel==='website'?'website':['facebook-page','facebook-group'].includes(a.placement)?a.placement:'website';
     count('Partner clicks / '+placement,a.country);
     if(placement==='website'&&ids.has(a.viewId))clicked.add(a.viewId);
   }else if(row.poll_id.startsWith('facebook-referral:')&&['facebook-page','facebook-group'].includes(a.source)){
     const key=a.path+(a.articleId?'?id='+encodeURIComponent(a.articleId):'');
     if(pages.has(key))count('Referrals to campaign pages / '+a.source,a.country);
   }
 }
 return {events,viewCTR:views.length?{clickedViews:clicked.size,views:views.length,percent:100*clicked.size/views.length}:null};
}
async function generate(c,milestone,endDate){
 const startDate=c.start_date;
 if(!Array.isArray(c.pages)||!c.pages.length)throw Error('pages');
 const pages=c.pages.map(identity);
 const args={startDate,endDate,pages,partner:c.partner,cutoff:10429,test:c.is_test};
 const [rows,views]=await Promise.all([list('events',args),list('views',args)]);
 const results=[];
 const inspect=milestone==='day-14'||!milestone.startsWith('day-');
 for(let i=0;i<c.pages.length;i+=3){
   results.push(...await Promise.all(c.pages.slice(i,i+3).map(async page=>{
     const dates={page,startDate,endDate};
     const [world,uk,review]=await Promise.all([
       google.performance(dates),google.performance({...dates,ukOnly:true}),
       inspect?google.inspect(page):null
     ]);
     if(inspect&&!review?.indexStatusResult)throw Error('inspection');
     const w=world.rows[0]||null,u=uk.rows[0]||null;
     return {page,type:c.articles?.includes(page)?'Article':'Landing page',worldwide:w,uk:u,
       nonUKIncludingUnknown:w&&u?{clicks:w.clicks-u.clicks,impressions:w.impressions-u.impressions}:null,
       indexing:review?.indexStatusResult||null};
   })));
 }
 return {campaign_id:c.id,milestone,payload:{partner:c.partner,name:c.partner_name||c.partner,test:c.is_test,startDate,endDate,
   ...aggregate(c,rows,views),google:results,notes:'Campaign to date. Events use UK dates. Google uses Pacific dates and finalised search data, which can lag. Missing rows are unavailable. Index status is at inspection. Redirect clicks, browser page views and Google clicks are separate, not unique visitors or sales. Website CTR counts measured views with a matched partner click divided by measured views. Outbound events cover this partner across the site and social channels. Tracking begins 21 December 2026 after installation. Earlier events excluded to avoid test contamination.'}};
}
const save=row=>rpc('save',row);
async function smoke(){
 const c=(await rpc('campaigns')).find(c=>c.id==='internal-test'&&c.is_test&&!c.active);
 if(!c)throw Error('test');
 const row=await generate(c,'smoke-v2',c.end_date);
 await save(row);
 const duplicate=await save(row);
 const check=(await rpc('reports',{id:c.id})).filter(r=>r.milestone===row.milestone);
 if(duplicate||check.length!==1||!check[0].payload.test)throw Error('storage');
 return {ok:true,duplicatePrevented:true};
}
async function run(){
 const campaigns=(await rpc('campaigns')).filter(c=>c.active&&!c.is_test);
 const result={active:campaigns.length,written:0,failed:[],waiting:[]};
 const start=Date.now();
 for(const c of campaigns){
   if(Date.now()-start>32000)break;
   let current='read';
   try{
     const done=new Set((await rpc('reports',{id:c.id})).map(r=>r.milestone));
     for(const [m,end] of due(c)){
       if(done.has(m))continue;
       if(Date.now()-start>32000)break;
       current=m;
       if(m.startsWith('reconciled')&&!await google.complete(end)){result.waiting.push(c.id);continue}
       if(await save(await generate(c,m,end)))result.written++;
     }
     await rpc('health',{id:c.id});
   }catch{
     result.failed.push([c.id,current]);
     await rpc('health',{id:c.id,error:'Retry pending · '+current}).catch(()=>{});
   }
 }
 await rpc('tick',result);
 return result;
}
module.exports={due,aggregate,run,smoke,list,rpc,generate,save,identity,today};
