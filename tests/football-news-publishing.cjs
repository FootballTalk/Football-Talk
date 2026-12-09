'use strict';
async function testSuite(helper,bufferSource,newsSource,crypto){
 const passed=[];const assert=(ok,msg)=>{if(!ok)throw Error(msg);passed.push(msg)};
 let now=Date.parse('2026-12-09T20:00:00Z');
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
 const article=(n)=>({title:'Club '+n+' training and injury update',link:'https://www.bbc.co.uk/sport/football/story-'+n,publishedAt:new Clock(now-3600000-n*60000).toISOString(),type:'NEWS',source:'BBC Sport',relevance:0});
 assert(helper.validStory(article(1),now),'Routine football accepted');
 assert(!helper.validStory({...article(1),publishedAt:new Clock(now+60000).toISOString()},now),'Future publication rejected');
 assert(!helper.validStory({...article(1),link:'https://www.bbc.co.uk/programmes/comedy',title:'New comedy programme'},now),'Unrelated BBC programme rejected');
 assert(!helper.validStory({...article(1),publishedAt:'invalid'},now),'Invalid date rejected');
 assert(helper.sameNewsStory(article(1),{...article(1),link:article(1).link+'?utm_source=fb'}),'Tracking URLs deduplicated');
 assert(!helper.sameNewsStory({title:'Arsenal beat Chelsea 1-0',link:'https://a.com/a'},{title:'Arsenal beat Chelsea 2-0',link:'https://a.com/b'}),'Different scores preserved');
 function harness(count=7,mode='ok'){
  let ledger=[],posts=0;const items=Array.from({length:count},(_,n)=>article(n+1));
  const response=(data,ok=true,status=200)=>({ok,status,headers:{get:()=>null},json:async()=>data,text:async()=>data});
  const fetch=async(url,options={})=>{
   if(url==='https://api.buffer.com'){posts++;if(mode==='uncertain')throw Error('Network connection closed');return response({data:{createPost:{post:{id:'post-'+posts}}}})}
   if(url.includes('/api/news'))return response({items});if(url.includes('/api/romano'))return response({items:[]});
   if(options.method==='POST'){const rows=JSON.parse(options.body);ledger.push(...(Array.isArray(rows)?rows:[rows]));return response(null)}
   const decoded=decodeURIComponent(url);
   if(decoded.includes('buffer-backoff:'))return response([]);
   if(decoded.includes('buffer-channels-v2:'))return response([{answer:JSON.stringify({createdAt:new Clock().toISOString(),channels:[{id:'PAGE',name:'Football Talk',service:'facebook',type:'page',isQueuePaused:false}]})}]);
   if(mode==='ledger-down')return response(null,false,503);
   const prefix=decoded.includes('buffer-page-batch:')?'buffer-page-batch:':'buffer-publish:facebook:';
   return response(ledger.filter(r=>r.poll_id.startsWith(prefix)).slice().reverse());
  };
  const match={siteConfig:()=>({url:'https://db.test',key:'key'}),sbHeaders:()=>({}),publishWebsiteUpdates:async()=>{}};
  const req=name=>name==='crypto'?crypto:name.includes('football-news')?helper:name.includes('matchday-updates')?match:{availableBatches:async()=>[],formatPost:async()=>null};
  const m={exports:{}};
  const api=new Function('require','module','process','fetch','Date','AbortSignal','console',bufferSource+'\nreturn {publishPageBatch,pageGate,eligible};')(req,m,{env:{BUFFER_API_KEY:'test',BUFFER_FACEBOOK_PAGE_CHANNEL_ID:'PAGE'}},fetch,Clock,{timeout:()=>null},{info(){},warn(){},error(){}});
  return {api,posts:()=>posts,ledger:()=>ledger};
 }
 let h=harness();let r=await h.api.publishPageBatch();
 assert(r.published&&r.storyCount===5&&h.posts()===1,'Five routine reports submitted in one Page post');
 assert(h.ledger().filter(r=>r.poll_id.startsWith('buffer-publish:')).length===5,'Each report has a publishing receipt');
 await h.api.publishPageBatch();assert(h.posts()===1,'Cooldown prevents repeated posting');
 now+=31*60000;r=await h.api.publishPageBatch();assert(r.storyCount===2&&h.posts()===2,'Remaining routine stories publish after cooldown');
 h=harness(5);await Promise.all([h.api.publishPageBatch(),h.api.publishPageBatch()]);assert(h.posts()===1,'Concurrent calls in one instance publish once');
 h=harness(5,'uncertain');try{await h.api.publishPageBatch()}catch{}now+=31*60000;await h.api.publishPageBatch();assert(h.posts()===1,'Uncertain submission is held instead of blindly retried');
 h=harness(5,'ledger-down');try{await h.api.publishPageBatch()}catch{}assert(h.posts()===0,'Unavailable history blocks publishing safely');
 const xml='<rss><channel>'+Array.from({length:75},(_,n)=>{const i=article(n);return '<item><title>'+i.title+'</title><link>'+i.link+'</link><pubDate>'+i.publishedAt+'</pubDate></item>'}).join('')+'<item><title>New comedy programme</title><link>https://www.bbc.co.uk/programmes/comedy</link><pubDate>'+new Clock().toISOString()+'</pubDate></item></channel></rss>';
 const m={exports:{}};new Function('require','module','fetch','Date','AbortSignal',newsSource)(()=>helper,m,async()=>({ok:true,text:async()=>xml}),Clock,{timeout:()=>null});
 let payload;await m.exports({query:{}},{setHeader(){},status(){return this},json(v){payload=v}});
 assert(payload.items.length===75,'News includes more than 60 valid stories and removes unrelated items');
 return passed;
}
const fs=require('node:fs');const path=require('node:path');const root=path.join(__dirname,'..');
testSuite(require('../lib/football-news.cjs'),fs.readFileSync(path.join(root,'api/buffer.js'),'utf8'),fs.readFileSync(path.join(root,'api/news.js'),'utf8'),require('node:crypto')).then(checks=>console.log('Passed '+checks.length+' football news checks')).catch(error=>{console.error(error);process.exitCode=1});
