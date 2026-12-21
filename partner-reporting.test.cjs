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
