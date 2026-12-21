const {due,aggregate}=require('./lib/partner-reporting.cjs');
const assert=require('node:assert/strict');
const c={partner:'22law',pages:['https://www.footballtalk.uk/story?id=1'],start_date:'2026-03-25',end_date:'2026-04-07'};
assert.deepEqual(due(c,'2026-03-24'),[]);
assert.deepEqual(due(c,'2026-04-01'),[['launch',c.start_date],['day-7','2026-03-31']]);
assert.deepEqual(due(c,'2026-04-08').map(x=>x[0]),['launch','day-7','day-14','end-14']);
const event=(poll_id,x)=>({poll_id,answer:JSON.stringify(x)});
const ref=articleId=>event('facebook-referral:1',{path:'/story',articleId,source:'facebook-group',country:'GB'});
const click=partner=>event('partner-click:'+partner+':1',{partner,placement:'facebook-page'});
assert.deepEqual({...aggregate(c,[ref('1'),ref('2'),click('other'),click('22law'),{answer:'bad'}]).events},{'Partner clicks / facebook-page':{total:1,uk:0,international:0,unknownCountry:1},'Referrals to campaign pages / facebook-group':{total:1,uk:1,international:0,unknownCountry:0}});

const pilot={...c,start_date:'2026-01-01',end_date:'2026-01-30'};
assert.deepEqual(due(pilot,'2026-02-02').map(j=>j[0]),['launch','day-7','day-14','day-21','day-28','end-30','reconciled-2026-01-30']);

async function integration(){
 const e=require('./lib/partner-reporting.cjs'),handler=require('./api/partner-reports.js');
 const pass=require('crypto').randomUUID();
 process.env.GSC_SETUP_PASSWORD=pass;
 const rows=[],reports=[];
 e.rpc=async(op,args)=>{
   if(op==='campaigns')return rows;
   if(op==='register')rows.push({...args,is_test:false});
   if(op==='reports')return reports;
   return [];
 };
 const origin='https://www.footballtalk.uk';
 let cookie='';
 async function request(body){
   const res={headers:{},statusCode:200,setHeader(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},send(x){this.body=x},end(x){this.body=x},json(x){this.body=x},redirect(n){this.statusCode=n}};
   await handler({headers:{cookie,origin},method:body?'POST':'GET',body},res);
   return res;
 }
 assert.equal((await request({password:'bad'})).statusCode,403);
 cookie=(await request({password:pass})).headers['Set-Cookie'].split(';')[0];
 assert.match((await request()).body,/Register partner/);
 const form={action:'create',partner:'test',partner_name:'Example',id:'pilot',landing:c.pages[0],articles:'https://www.footballtalk.uk/news?id=2',start_date:pilot.start_date,end_date:pilot.end_date,active:'on'};
 assert.equal((await request(form)).statusCode,303);
 assert.equal((await request(form)).statusCode,400);
 assert.equal((await request({...form,action:'edit',articles:'https://example.org'})).statusCode,400);
 assert.match((await request({id:'pilot',action:'open'})).body,/facebook-group/);
 reports.push({milestone:'launch',campaign_id:'pilot',payload:{test:false,google:[],events:{},name:'<script>'}});
 assert.match((await request({id:'pilot',action:'download',m:'launch'})).body,/&lt;script&gt;/);
 console.log('Authentication, campaign forms, tracking links and download passed');
}
integration().catch(e=>{console.error(e);process.exitCode=1});
