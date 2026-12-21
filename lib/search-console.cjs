'use strict';
const crypto = require('node:crypto');
const scope='https://www.googleapis.com/auth/webmasters.readonly';
const tokenUrl='https://oauth2.googleapis.com/token';
const site=()=>process.env.GSC_SITE_URL||'sc-domain:footballtalk.uk';
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
async function json(url,options){
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw new Error('Google API HTTP '+r.status);
 return r.json();
}
async function accessToken(){
 const email=process.env.GSC_CLIENT_EMAIL,key=process.env.GSC_PRIVATE_KEY;
 if(!email||!key)throw new Error('Google Search Console credentials not configured');
 const now=Math.floor(Date.now()/1000);
 const unsigned=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:email,scope,aud:tokenUrl,iat:now,exp:now+3600});
 const assertion=unsigned+'.'+crypto.sign('RSA-SHA256',Buffer.from(unsigned),key.replace(/\\n/g,'\n')).toString('base64url');
 const result=await json(tokenUrl,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
 if(!result.access_token)throw new Error('Google token unavailable');
 return result.access_token;
}
async function call(url,body){
 const token=await accessToken();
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
module.exports={performance,inspect};
