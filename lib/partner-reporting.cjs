'use strict';
const google=require('./search-console.cjs');
const day=86400000;
const date=t=>new Date(t).toISOString().slice(0,10);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date());
function due(c,now=today()){
  const start=Date.parse(c.start_date),length=(Date.parse(c.end_date)-start)/day+1;
  if(!Number.isInteger(length)||length<1)throw Error('dates');
  const elapsed=Math.min(length,(Date.parse(now)-start)/day);
  const jobs=[];
  for(let d=7;d<=elapsed;d+=7){
    jobs.push(['week-'+d/7,date(start+(d-1)*day)]);
    if(d===14)jobs.push(['index-day-14',date(start+13*day)]);
  }
  if(elapsed>=length)jobs.push(['final',c.end_date]);
  return jobs;
}
async function db(table,params={},body){
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY?.trim().replace(/^["']|["']$/g,'').trim();
  if(!key)throw Error('configuration');
  const headers={apikey:key,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=representation'};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  const response=await fetch('https://cwilgnubzfpmfvoldttm.supabase.co/rest/v1/'+table+'?'+new URLSearchParams(params),{
    method:body?'POST':'GET',headers,body:body&&JSON.stringify(body),signal:AbortSignal.timeout(8000)
  });
  if(response.status===401)throw Error('auth '+(key.startsWith('sb_secret_')?'secret':key.startsWith('eyJ')?'token':'invalid'));
  if(!response.ok)throw Error(table+' HTTP '+response.status);
  return response.json();
}
async function list(table,params){
  const rows=[];
  for(;;){
    const batch=await db(table,{...params,limit:250,offset:rows.length});
    if(!batch.length)return rows;
    rows.push(...batch);
  }
}
function identity(page){
  const u=new URL(page);
  if(!['www.footballtalk.uk','footballtalk.uk'].includes(u.host)||u.protocol!=='https:'||u.username||u.password)throw Error('page');
  return JSON.stringify([u.pathname,u.searchParams.get('id')||'']);
}
function aggregate(c,rows){
  const pages=new Set(c.pages.map(identity));
  const counts={};
  for(const row of rows){
    let a;
    try{a=JSON.parse(row.answer)}catch{continue}
    if(!a)continue;
    let metric;
    if(row.poll_id.startsWith('partner-click:'+c.partner+':')&&a.partner===c.partner){
      metric='Partner clicks / '+(['facebook-page','facebook-group'].includes(a.placement)?a.placement:'website');
    }else if(row.poll_id.startsWith('facebook-referral:')&&pages.has(JSON.stringify([a.path,a.articleId||'']))&&['facebook-page','facebook-group'].includes(a.source)){
      metric='Referrals to campaign pages / '+a.source;
    }else continue;
    const item=counts[metric]??={total:0,uk:0,unknownCountry:0};
    item.total++;
    if(['GB','UK'].includes(a.country))item.uk++;
    else if(!/^[A-Z]{2}$/.test(a.country||''))item.unknownCountry++;
  }
  return counts;
}
async function generate(c,milestone,endDate){
  const startDate=c.start_date;
  if(!Array.isArray(c.pages)||!c.pages.length)throw Error('pages');
  c.pages.forEach(identity);
  const until=date(Date.parse(endDate)+day);
  const rows=await list('partner_reporting_events',{order:'id.asc',created_at:'gte.'+startDate+' 00:00 Europe/London',and:'(created_at.lt."'+until+' 00:00 Europe/London")'});
  const results=[];
  for(const page of new Set(c.pages)){
    const dates={page,startDate,endDate};
    const [world,uk,review]=await Promise.all([
      google.performance(dates),google.performance({...dates,ukOnly:true}),
      ['index-day-14','final','smoke-v1'].includes(milestone)?google.inspect(page):null
    ]);
    if(milestone==='index-day-14'&&!review?.indexStatusResult)throw Error('inspection');
    results.push({page,worldwide:world.rows[0]||null,uk:uk.rows[0]||null,indexing:review?.indexStatusResult||null});
  }
  return {campaign_id:c.id,milestone,payload:{partner:c.partner,test:c.is_test,startDate,endDate,
    events:aggregate(c,rows),google:results,notes:'Cumulative. UK calendar dates for redirects. Google uses Pacific dates and finalised data only, which can lag. Null means unavailable. Indexing reflects inspection time. Redirects are events, not unique visitors or sales. Page traffic and partner-wide clicks are separate measures.'}};
}
const save=row=>db('partner_campaign_reports',{on_conflict:'campaign_id,milestone'},row);
async function smoke(){
  const [c]=await db('partner_campaigns',{id:'eq.internal-test',is_test:'eq.true',active:'eq.false'});
  if(!c)throw Error('test');
  const row=await generate(c,'smoke-v1',c.end_date);
  await save(row);
  const duplicate=await save(row);
  const check=await db('partner_campaign_reports',{campaign_id:'eq.internal-test',milestone:'eq.smoke-v1'});
  if(duplicate.length||check.length!==1||!check[0].payload.test)throw Error('storage');
  return {ok:true,duplicatePrevented:true};
}
async function run(){
  const campaigns=await list('partner_campaigns',{active:'eq.true',is_test:'eq.false',order:'id'});
  const existing=await list('partner_campaign_reports',{select:'campaign_id,milestone',order:'campaign_id,milestone'});
  const done=new Set(existing.map(r=>JSON.stringify([r.campaign_id,r.milestone])));
  const tasks=[],failed=[];
  let written=0;
  for(const c of campaigns){
    try{
      for(const [m,end] of due(c))if(!done.has(JSON.stringify([c.id,m])))tasks.push({c,m,end});
    }catch{failed.push(c.id)}
  }
  const start=Date.now();
  for(const {c,m,end} of tasks.sort((a,b)=>a.end.localeCompare(b.end))){
    if(Date.now()-start>32000)break;
    try{written+=(await save(await generate(c,m,end))).length}
    catch{failed.push([c.id,m])}
  }
  return {active:campaigns.length,pendingAtStart:tasks.length,written,failed};
}
module.exports={due,aggregate,run,smoke,list};
