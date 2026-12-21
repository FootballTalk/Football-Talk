'use strict';
const scope='https://www.googleapis.com/auth/webmasters.readonly';
const tokenUrl='https://oauth2.googleapis.com/token';
const site=()=>process.env.GSC_SITE_URL||'sc-domain:footballtalk.uk';
async function json(url,options){
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw new Error('Google API HTTP '+r.status);
 return r.json();
}
async function accessToken(){
 const client_id=process.env.GSC_CLIENT_ID,client_secret=process.env.GSC_CLIENT_SECRET,refresh_token=process.env.GSC_REFRESH_TOKEN;
 if(!client_id||!client_secret||!refresh_token)throw new Error('Google OAuth credentials not configured');
 const result=await json(tokenUrl,{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',client_id,client_secret,refresh_token})});
 if(!result.access_token)throw new Error('Google token unavailable');
 return result.access_token;
}
let cached,expires=0;
async function call(url,body){
 if(!cached||Date.now()>expires){expires=Date.now()+2700000;cached=accessToken().catch(e=>{cached=null;throw e});}
 const token=await cached;
 return json(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
function validatePage(page){
 const u=new URL(page);
 if(u.protocol!=='https:'||!['footballtalk.uk','www.footballtalk.uk'].includes(u.hostname))throw new Error('Invalid Football Talk page');
 return u.href;
}
async function performance({startDate,endDate,page,ukOnly=false}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||startDate>endDate)throw new Error('Invalid date range');
 const filters=[];
 if(page)filters.push({dimension:'page',operator:'equals',expression:validatePage(page)});
 if(ukOnly)filters.push({dimension:'country',operator:'equals',expression:'gbr'});
 const result=await call('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(site())+'/searchAnalytics/query',{startDate,endDate,type:'web',dataState:'final',...(filters.length?{dimensionFilterGroups:[{filters}]}:{})});
 return {source:'Google Search Console',startDate,endDate,ukOnly,page:page||null,rows:result.rows||[],responseAggregationType:result.responseAggregationType||null};
}
async function inspect(page){
 const result=await call('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',{inspectionUrl:validatePage(page),siteUrl:site(),languageCode:'en-GB'});
 return result.inspectionResult;
}
async function complete(endDate){
 const startDate=new Date(Date.parse(endDate)-6*86400000).toISOString().slice(0,10);
 const through=new Date(Math.min(Date.now(),Date.parse(endDate)+7*86400000)).toISOString().slice(0,10);
 const q=await call('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(site())+'/searchAnalytics/query',{startDate,endDate:through,dimensions:['date'],dataState:'final',type:'web'});
 return !!q.rows?.some(row=>row.keys[0]>=endDate);
}
module.exports={performance,inspect,complete};
