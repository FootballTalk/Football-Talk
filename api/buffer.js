const { facebookPageCaption } = require('../lib/facebook-page-caption.cjs');
const crypto=require('crypto');
const { archiveFacebookStories } = require('../lib/facebook-news-archive.cjs');
const { storyPublicId } = require('../lib/story-public-id.cjs');
const {canonicalUrl,validStory,sameNewsStory,dedupeStories}=require('../lib/football-news.cjs');
const { availableBatches, formatPost } = require('../lib/match-page.js');
const { siteConfig, sbHeaders, publishWebsiteUpdates } = require('../lib/matchday-updates.js');

const BUFFER_ENDPOINT='https://api.buffer.com';
const PUBLISH_PREFIX='buffer-publish:';
const BACKOFF_PREFIX='buffer-backoff:';
const CHANNEL_CACHE_PREFIX='buffer-channels-v2:';
const SITE_URL='https://www.footballtalk.uk/';
const DEFAULT_SOCIAL_IMAGE=`${SITE_URL}api/social-card-image`;
const DEFAULT_BACKOFF_SECONDS=1800;
const MAX_BACKOFF_SECONDS=6*60*60;
const FACEBOOK_ROLLING_CAP=22;
const FACEBOOK_PRIORITY_CAP=28;
const FACEBOOK_COOLDOWN_MS=30*60*1000;
const FACEBOOK_TARGETS=['facebook'];
const CHANNEL_CACHE_MS=7*24*60*60*1000;
const QUOTA_RESERVE_RATIO=0.10;

function parsePolicies(raw){const out=[];for(const m of String(raw||'').matchAll(/"([^"]+)"\s*;\s*r=(\d+)\s*;\s*t=(\d+)/gi))out.push({name:m[1],remaining:Number(m[2]),resetSeconds:Number(m[3])});return out;}
function rateInfo(r){const retry=Number(r.headers.get('retry-after'));const raw=r.headers.get('ratelimit')||'';const policies=parsePolicies(raw);return{raw:raw||null,policies,retryAfterSeconds:Number.isFinite(retry)&&retry>0?retry:DEFAULT_BACKOFF_SECONDS};}
function lowQuota(rate){const hit=(rate?.policies||[]).find(p=>{const q=Number((p.name.match(/^(\d+)-in-/)||[])[1]);return Number.isFinite(q)&&q>0&&p.remaining<=Math.max(2,Math.ceil(q*QUOTA_RESERVE_RATIO));});return hit||null;}
async function gql(query,variables={},checkReserve=true){const key=process.env.BUFFER_API_KEY;if(!key)throw new Error('BUFFER_API_KEY is not configured');const r=await fetch(BUFFER_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},body:JSON.stringify({query,variables}),cache:'no-store'});const rate=rateInfo(r),data=await r.json().catch(()=>({}));if(r.status===429){const e=new Error(`Buffer HTTP 429; retry after ${rate.retryAfterSeconds}s`);e.code='BUFFER_RATE_LIMIT';e.retryAfterSeconds=rate.retryAfterSeconds;e.rate=rate;throw e;}if(!r.ok)throw new Error(`Buffer HTTP ${r.status}`);if(data.errors?.length)throw new Error(data.errors.map(e=>e.message).join('; '));const low=checkReserve&&lowQuota(rate);if(low&&!data.data?.createPost?.post){const e=new Error(`Buffer quota reserve reached for ${low.name}`);e.code='BUFFER_QUOTA_LOW';e.retryAfterSeconds=Math.max(60,low.resetSeconds);e.rate=rate;throw e;}return{data:data.data,rateLimit:rate};}
async function rows(cfg,key){const r=await fetch(`${cfg.url}/rest/v1/poll_responses?select=poll_id,answer&poll_id=eq.${encodeURIComponent(key)}&limit=1`,{headers:sbHeaders(cfg),cache:'no-store'});if(!r.ok)throw new Error('Publishing ledger unavailable ('+r.status+')');return await r.json();}
async function cacheChannels(cfg,info){const id=`${CHANNEL_CACHE_PREFIX}${Date.now()}`;await fetch(`${cfg.url}/rest/v1/poll_responses`,{method:'POST',headers:sbHeaders(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify({poll_id:id,answer:JSON.stringify({createdAt:new Date().toISOString(),organization:info.organization,channels:info.channels})})});}
async function cachedChannels(cfg){const r=await fetch(`${cfg.url}/rest/v1/poll_responses?select=answer&poll_id=like.${encodeURIComponent(CHANNEL_CACHE_PREFIX+'*')}&limit=50`,{headers:sbHeaders(cfg),cache:'no-store'});if(!r.ok)return null;let best=null,bestTime=0;for(const row of await r.json()){try{const x=JSON.parse(row.answer),t=new Date(x.createdAt).getTime();if(t>bestTime){best=x;bestTime=t;}}catch{}}return best&&Date.now()-bestTime<CHANNEL_CACHE_MS?{organization:best.organization,channels:best.channels||[],cached:true}:null;}
async function connectionInfo(cfg){const cached=await cachedChannels(cfg);if(cached)return cached;const a=await gql(`query { account { organizations { id name } } }`);const o=a.data?.account?.organizations?.[0];if(!o)return{organization:null,channels:[]};const c=await gql(`query C($organizationId: OrganizationId!) { channels(input:{organizationId:$organizationId,filter:{isLocked:false}}) { id name displayName service isQueuePaused } }`,{organizationId:o.id});const info={organization:o,channels:c.data?.channels||[]};await cacheChannels(cfg,info);return info;}
function storyKey(i){return crypto.createHash('sha256').update(`${i.link||''}|${i.title||''}|${i.stage||''}`).digest('hex').slice(0,24);}function majorEnglandNews(i){if(i?.type!=='NEWS')return false;const text=`${i.title||''} ${i.description||i.summary||''}`.toLowerCase();return /\b(england|three lions)\b/.test(text)&&/\b(withdraw(?:s|n|al|als)?|pulled out|ruled out|squad update|called up|call-up)\b/.test(text);}function majorDisciplinaryNews(i){if(i?.type!=='NEWS')return false;const t=`${i.title||''} ${i.description||i.summary||''}`.toLowerCase();return /\b(manchester city|man city|premier league)\b/.test(t)&&/\b(found guilty|guilty of|charges? upheld|financial fair play ruling|verdict reached)\b/.test(t);}function priority(i){return(i.type==='TRANSFER'&&['OFFICIAL','ROMANO_CONFIRMED'].includes(i.stage))||majorEnglandNews(i)||majorDisciplinaryNews(i);}function eligible(i){return ['TRANSFER','NEWS'].includes(i?.type)&&validStory(i,Date.now(),86400000);}function clean(v){return String(v||'').replace(/\b(?:Fabrizio Romano|@FabrizioRomano)\b/gi,'').replace(/\s+/g,' ').trim();}function lead(i){if(i.type==='TRANSFER')return /GOSSIP|DEVELOPING|ITS_A_GO/.test(i.stage||'')?'TRANSFER REPORT':'REPORTED SIGNING';return /\b(opinion|analysis|why|how)\b/i.test(i.title)?'ANALYSIS':'FOOTBALL NEWS';}
function detail(i,m=220){const d=clean(i.description||i.summary||'');return d.length>m?d.slice(0,m-1)+'…':d}
function debate(i){return i.type==='TRANSFER'?'What would this mean for your club?':'What’s your verdict? Have your say below.'}
function storyUrl(i){return i?.link?SITE_URL+'football-talk-story.html?source='+encodeURIComponent(i.link):SITE_URL+'news.html'}
function facebookStoryUrl(item) {
  const id = storyPublicId(item.link);
  return id ? `${SITE_URL}football-talk-story.html?id=${id}` : `${SITE_URL}news.html`;
}

function facebookSourceCredit(items) {
  const names = [...new Set(items.map(item => String(item.source || item.publisher || '').trim()).filter(Boolean))];
  return names.length ? 'Sourced from ' + new Intl.ListFormat('en-GB').format(names) + '.' : '';
}

function fb(i, service='facebook') {
  return [
    lead(i), clean(i.title), 'Read on Football Talk: ' + facebookStoryUrl(i), debate(i),
    'FT91 | Football Talk — Where fans have their say.', 'Proudly sponsored by 22 Law.', service==='facebook'?'Visit 22 Law: https://www.footballtalk.uk/api/partner-click':'',
    facebookSourceCredit([i]),
  ].filter(Boolean).join('\n\n');
}

function facebookRoundup(items) {
  return [
    'FOOTBALL TALK | LATEST UPDATES',
    ...items.map(item => lead(item) + ' · ' + clean(item.title) + '\n' + facebookStoryUrl(item)),
    'Which story has caught your eye? Have your say below.',
    'FT91 | Football Talk — Where fans have their say.', 'Proudly sponsored by 22 Law.', 'Visit 22 Law: https://www.footballtalk.uk/api/partner-click',
    facebookSourceCredit(items),
  ].filter(Boolean).join('\n\n');
}
function ig(i){return`${lead(i)}\n\n${clean(i.title)}\n\n${detail(i)}\n\n💬 ${debate(i)}\n\nfootballtalk.uk\n\n#FootballTalk #WhereFansHaveTheirSay`;}function xt(i){const url=storyUrl(i),body=`${lead(i)}\n\n${clean(i.title)}\n\n${detail(i,60)}`;return`${body.slice(0,280-url.length-2)}\n\n${url}`;}function bluesky(i){const url=storyUrl(i),body=`${lead(i)}\n\n${clean(i.title)}\n\n${detail(i,90)}\n\n💬 ${debate(i)}`;return`${body.slice(0,300-url.length-2)}\n\n${url}`;}
function sourceImage(i){return [i.image,i.imageUrl,i.image_url,i.thumbnail].find(v=>/^https:\/\//i.test(String(v||'')))||'';}function image(i,s){const src=sourceImage(i);if(s==='instagram'){const stamp=crypto.createHash('sha1').update(`${i.link||''}|${i.title||''}|${src}`).digest('hex').slice(0,16);return`${SITE_URL}api/instagram-story/${stamp}?src=${encodeURIComponent(src)}&article=${encodeURIComponent(i.link||'')}`;}if(s==='facebook'||s==='twitter'){const use=src||DEFAULT_SOCIAL_IMAGE;const stamp=crypto.createHash('sha1').update(`${i.link||''}|${i.title||''}|${use}|${s}`).digest('hex').slice(0,12);return`${SITE_URL}api/facebook-story-image?src=${encodeURIComponent(use)}&article=${encodeURIComponent(i.link||'')}&story=${stamp}`;}return src||DEFAULT_SOCIAL_IMAGE;}
async function done(cfg,id,s){return(await rows(cfg,`${PUBLISH_PREFIX}${s}:${id}`)).length>0;}async function remember(cfg,id,i,p,s){await fetch(`${cfg.url}/rest/v1/poll_responses`,{method:'POST',headers:sbHeaders(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify({poll_id:`${PUBLISH_PREFIX}${s}:${id}`,answer:JSON.stringify({storyId:id,title:i.title,link:i.link||null,bufferPostId:p.id,channel:s,createdAt:new Date().toISOString()})})});}
async function recentPublishes(cfg,s){const prefix=`${PUBLISH_PREFIX}${s}:`;const r=await fetch(`${cfg.url}/rest/v1/poll_responses?select=poll_id,answer&poll_id=like.${encodeURIComponent(prefix+'*')}&created_at=gte.${encodeURIComponent(new Date(Date.now()-86400000).toISOString())}&order=created_at.desc&limit=200`,{headers:sbHeaders(cfg),cache:'no-store'});if(!r.ok)throw new Error('Publishing history unavailable ('+r.status+')');const cutoff=Date.now()-86400000;return(await r.json()).map(x=>{try{return JSON.parse(x.answer)}catch{return null}}).filter(x=>x&&new Date(x.createdAt).getTime()>=cutoff).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));}
function pageEvent(i) {
  const t = clean(i.title).toLowerCase();
  if (/\b(could|might|rumou?r|set to|expected to|in talks|poised to|on verge|if they|prediction|buildup|build-up)\b/.test(t)) return '';
  if (i.stage === 'OFFICIAL' && i.type === 'TRANSFER') return 'transfer';
  if (majorEnglandNews(i) || majorDisciplinaryNews(i)) return 'ruling';
  if (/\b(sacks?|sacked|appoints?|appointed|resigns?|resigned|steps down|parts company|part ways)\b/.test(t)) return 'management';
  if (/\b(relegated|promoted|seal promotion|secure promotion|win promotion)\b/.test(t)) return 'league';
  if (/\b(win|wins|won|clinch|clinches|seal|seals|lift|lifts|crowned|retain|retains)\b.{0,65}\b(title|championship|champions|cup|league|trophy)\b/.test(t)) return 'trophy';
  if (/\b(overturned|rescinded|deducted|points deduction|appeal upheld)\b/.test(t)) return 'decision';
  return '';
}
function postCount(recent){return new Set(recent.map(p=>p.bufferPostId||p.storyId)).size}
function pageGate(recent,i){const count=postCount(recent),urgent=!!pageEvent(i);if(recent.some(p=>sameNewsStory(i,{title:p.title,link:p.link})))return {allow:false,reason:'duplicate or related report',count};if(count>=(urgent?FACEBOOK_PRIORITY_CAP:FACEBOOK_ROLLING_CAP))return {allow:false,reason:'facebook daily posting cap',count};if(!urgent&&recent[0]&&Date.now()-new Date(recent[0].createdAt).getTime()<FACEBOOK_COOLDOWN_MS)return {allow:false,reason:'facebook routine roundup cooldown',count};return {allow:true,count}}
async function facebookGate(cfg,i,s='facebook'){return pageGate(await recentPublishes(cfg,s),i)}
async function getBackoff(cfg){const r=await fetch(`${cfg.url}/rest/v1/poll_responses?select=answer&poll_id=like.${encodeURIComponent(BACKOFF_PREFIX+'*')}&order=poll_id.desc&limit=100`,{headers:sbHeaders(cfg),cache:'no-store'});if(!r.ok)return{active:false};const now=Date.now(),maxUntil=now+MAX_BACKOFF_SECONDS*1000;let latest=0,untilIso=null,ignored=0;for(const row of await r.json()){try{const x=JSON.parse(row.answer),t=new Date(x.until).getTime();if(Number.isFinite(t)&&t>maxUntil){ignored++;continue;}if(Number.isFinite(t)&&t>latest){latest=t;untilIso=x.until;}}catch{}}if(ignored)console.warn('Ignored abnormal multi-day Buffer backoff records',{ignored,maxBackoffSeconds:MAX_BACKOFF_SECONDS});return latest>now?{active:true,until:untilIso,retryAfterSeconds:Math.ceil((latest-now)/1000)}:{active:false};}
async function setBackoff(cfg,seconds,reason='rate-limit'){const requested=Math.max(60,Number(seconds)||DEFAULT_BACKOFF_SECONDS),applied=Math.min(requested,MAX_BACKOFF_SECONDS);const until=new Date(Date.now()+applied*1000).toISOString();const pollId=`${BACKOFF_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2,8)}`;await fetch(`${cfg.url}/rest/v1/poll_responses`,{method:'POST',headers:sbHeaders(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify({poll_id:pollId,answer:JSON.stringify({until,reason,requestedSeconds:requested,appliedSeconds:applied})})});return{active:true,until,reason,requestedSeconds:requested,appliedSeconds:applied};}
async function stories(){const jobs=['api/news','api/romano'].map(x=>fetch(`${SITE_URL}${x}`,{cache:'no-store'}).then(r=>r.ok?r.json():Promise.reject(new Error(x))));const settled=await Promise.allSettled(jobs),items=settled.filter(x=>x.status==='fulfilled').flatMap(x=>x.value.items||[]);return dedupeStories(items.filter(eligible)).sort((a,b)=>Number(priority(b))-Number(priority(a))||new Date(b.publishedAt||0)-new Date(a.publishedAt||0));}function channel(info,s){const matches=(info.channels||[]).filter(c=>{const service=String(c.service||'').toLowerCase(),serviceMatch=s==='twitter'?(service==='twitter'||service==='x'):service===(s==='facebook_group'?'facebook':s);if(!serviceMatch)return false;const label=`${c.name||''} ${c.displayName||''}`;return (s==='facebook'||s==='facebook_group')?/football\s*talk/i.test(label):true;});if(s!=='facebook'&&s!=='facebook_group')return matches[0];if(s==='facebook_group'){const groupId=String(process.env.BUFFER_FACEBOOK_GROUP_CHANNEL_ID||'').trim();return groupId?matches.find(c=>String(c.id)===groupId)||null:null;}const configured=String(process.env.BUFFER_FACEBOOK_PAGE_CHANNEL_ID||'').trim();if(configured)return matches.find(c=>String(c.id)===configured)||null;const page=matches.filter(c=>/facebook_page|facebook-page|facebookpage|\bpage\b/i.test(String(c.type||'')+' '+String(c.channelType||'')));if(page.length===1)return page[0];if(matches.length>1){console.error('Ambiguous Facebook channels: set BUFFER_FACEBOOK_PAGE_CHANNEL_ID to the Facebook Page channel ID',{count:matches.length,ids:matches.map(c=>c.id)});return null;}return matches[0];}
async function postText(channelId, text, checkReserve = true) {
  const query = `mutation P($channelId: ChannelId!, $text: String) {
    createPost(input: {text: $text, channelId: $channelId, schedulingType: automatic,
      mode: shareNow, saveToDraft: false, assets: [], metadata: {facebook: {type: post}}}) {
      ... on PostActionSuccess { post { id text dueAt } }
      ... on MutationError { message }
    }
  }`;
  const response = await gql(query, { channelId, text: facebookPageCaption(text) }, checkReserve);
  const result = response.data?.createPost;
  if (result?.post?.id) return result.post;
  const error = new Error(result?.message || 'Buffer did not confirm the text post');
  if (result?.message) error.code = 'BUFFER_POST_REJECTED';
  throw error;
}

async function recordMatchPost(cfg, secret, key, action, bufferId = null) {
  const response = await fetch(`${cfg.url}/rest/v1/rpc/ft_champions_league_page_post`, {
    method: 'POST',
    headers: sbHeaders(cfg, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_secret: secret, p_key: key, p_action: action, p_buffer_id: bufferId }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Match post record ${action} failed (HTTP ${response.status})`);
  return (await response.json()) === true;
}

async function publishFacebookMatchUpdates(cfg, secret, batches, getContent) {
  if ((await getBackoff(cfg)).active) return;

  const target = channel(await connectionInfo(cfg), 'facebook');
  if (!target || target.isQueuePaused) {
    console.warn('Match Page publishing skipped: Facebook Page unavailable or paused');
    return;
  }

  for (const batch of batches) {
    if (!(await recordMatchPost(cfg, secret, batch.key, 'claim'))) continue;
    let requested = false;
    try {
      const content = await getContent(batch);
      if (!content) {
        await recordMatchPost(cfg, secret, batch.key, 'release');
        console.info('Match Page update waiting for verified scores', { key: batch.key });
        continue;
      }
      requested = true;
      // Preserve a successful post ID even when Buffer reports a low quota with it.
      const post = await postText(target.id, content.facebookText || content.text, false);
      if (!(await recordMatchPost(cfg, secret, batch.key, 'posted', post.id))) {
        throw new Error('Buffer accepted the match update but the post record could not be confirmed');
      }
      console.info('Match Page update submitted to Buffer', { key: batch.key, postId: post.id });
    } catch (error) {
      if (!requested || ['BUFFER_POST_REJECTED', 'BUFFER_RATE_LIMIT'].includes(error.code)) {
        await recordMatchPost(cfg, secret, batch.key, 'release');
      }
      // Keep the claim when Buffer may have accepted the request despite a transport error.
      if (['BUFFER_RATE_LIMIT', 'BUFFER_QUOTA_LOW'].includes(error.code)) throw error;
      console.error('Match Page update failed', { key: batch.key, message: String(error.message || error) });
    }
  }
}

async function publishMatchUpdates(cfg, secret) {
  const batches = await availableBatches();
  if (!batches.length) return;
  const content = new Map();
  function getContent(batch) {
    if (!content.has(batch.key)) content.set(batch.key, formatPost(batch, batch.date));
    return content.get(batch.key);
  }
  const [website, facebook] = await Promise.allSettled([
    publishWebsiteUpdates(cfg, secret, batches, getContent),
    publishFacebookMatchUpdates(cfg, secret, batches, getContent),
  ]);
  if (website.status === 'rejected') console.error('Website matchday updates failed', website.reason.message);
  if (facebook.status === 'rejected') throw facebook.reason;
}

async function post(ch,text,s,img){const meta=s==='instagram'?',metadata:{instagram:{type:post,shouldShareToFeed:true}}':s==='facebook'?',metadata:{facebook:{type:post}}':'';const q=`mutation P($channelId: ChannelId!,$text: String,$image: String!) { createPost(input:{text:$text,channelId:$channelId,schedulingType:automatic,mode:shareNow,saveToDraft:false,assets:[{image:{url:$image}}]${meta}}) { ... on PostActionSuccess { post { id text dueAt } } ... on MutationError { message } } }`;const r=await gql(q,{channelId:ch,text:s==='facebook'?facebookPageCaption(text):text,image:img}),p=r.data?.createPost;if(!p?.post)throw new Error(p?.message||`Buffer did not create ${s} post`);return p.post;}async function instagramImageReady(url){try{const r=await fetch(url,{cache:'no-store',headers:{'User-Agent':'FootballTalk Instagram Preflight/1.0'}});return r.ok&&/^image\//i.test(String(r.headers.get('content-type')||''))&&r.headers.get('x-ft-instagram-image-mode')!=='missing-story-image';}catch{return false;}}
async function findCandidate(cfg,priorityOnly=false,services=[...FACEBOOK_TARGETS,'twitter']){for(const i of await stories()){if(!eligible(i)||(priorityOnly&&!priority(i)&&!pageEvent(i)))continue;const id=storyKey(i),pending=[],skipped=[];for(const s of services){if(priorityOnly&&!priority(i)&&s!=='facebook')continue;if(await done(cfg,id,s))continue;if(FACEBOOK_TARGETS.includes(s)){const gate=await facebookGate(cfg,i,s);if(!gate.allow){skipped.push({service:s,reason:gate.reason,count:gate.count});continue;}}pending.push(s);}if(pending.length)return{i,id,pending,skipped};}return null;}
async function run(){const cfg=siteConfig(),hold=await getBackoff(cfg);if(hold.active){console.info('Buffer publish skipped: backoff active',hold);return{ok:true,published:false,reason:'Buffer rate-limit backoff active',backoff:hold};}const priorityOnly=new Date().getUTCMinutes()%25!==0;const candidate=await findCandidate(cfg,priorityOnly,['twitter']);if(!candidate){console.info('Buffer publish skipped: no fresh unpublished selected story');return{ok:true,published:false,reason:'No fresh unpublished selected story'};}let info;try{info=await connectionInfo(cfg);}catch(e){if(e.code==='BUFFER_RATE_LIMIT'||e.code==='BUFFER_QUOTA_LOW')return{ok:true,published:false,reason:e.code==='BUFFER_QUOTA_LOW'?'Buffer quota reserve active':'Buffer rate limited',backoff:await setBackoff(cfg,e.retryAfterSeconds,e.code)};throw e;}const targets={facebook:channel(info,'facebook'),facebook_group:channel(info,'facebook_group'),twitter:channel(info,'twitter')};const pending=candidate.pending.filter(s=>targets[s]);if(!pending.length)return{ok:true,published:false,reason:'No available Buffer channel for selected story',title:candidate.i.title};const posts=[],errors=[];for(const s of pending){try{const img=image(candidate.i,s==='facebook_group'?'facebook':s);if(s==='instagram'&&!(await instagramImageReady(img)))throw new Error('Instagram skipped: no valid story-specific image');const p=await post(targets[s].id,FACEBOOK_TARGETS.includes(s)?fb(candidate.i,s):s==='instagram'?ig(candidate.i):xt(candidate.i),s==='facebook_group'?'facebook':s,img);await remember(cfg,candidate.id,candidate.i,p,s);posts.push({service:s,postId:p.id});}catch(e){console.error('Buffer channel submission failed',{service:s,title:candidate.i.title,error:String(e.message||e)});if(FACEBOOK_TARGETS.includes(s)&&e.code!=='BUFFER_RATE_LIMIT'&&e.code!=='BUFFER_QUOTA_LOW'){try{const fallback=await postText(targets[s].id,fb(candidate.i,s));await remember(cfg,candidate.id,candidate.i,fallback,s);posts.push({service:s,postId:fallback.id,format:'text-only-fallback'});console.info('Facebook Buffer text-only fallback submitted',{postId:fallback.id,title:candidate.i.title});continue;}catch(fallbackError){console.error('Facebook Buffer fallback failed',{title:candidate.i.title,error:String(fallbackError.message||fallbackError)});}}errors.push({service:s,error:String(e.message||e)});if(e.code==='BUFFER_RATE_LIMIT'||e.code==='BUFFER_QUOTA_LOW'){await setBackoff(cfg,e.retryAfterSeconds,e.code);break;}}}return{ok:true,published:posts.length>0,title:candidate.i.title,priority:priority(candidate.i),posts,skipped:candidate.skipped,errors,backoff:await getBackoff(cfg)};}


let pageInFlight=null;
async function pageBatchState(cfg){const r=await fetch(cfg.url+'/rest/v1/poll_responses?select=poll_id,answer&poll_id=like.buffer-page-batch%3A*&created_at=gte.'+encodeURIComponent(new Date(Date.now()-86400000).toISOString())+'&order=created_at.desc&limit=200',{headers:sbHeaders(cfg),cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Page batch history unavailable');const rows=await r.json();if(rows.length===200)throw Error('Page batch history requires review');return rows.map(row=>{try{return JSON.parse(row.answer)}catch{return null}}).filter(Boolean)}
async function pageBatchRecord(cfg,id,state){const r=await fetch(cfg.url+'/rest/v1/poll_responses',{method:'POST',headers:sbHeaders(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify({poll_id:'buffer-page-batch:'+id,answer:JSON.stringify({...state,id,createdAt:new Date().toISOString()})}),signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Page batch receipt write failed')}
function pageStoryKey(i){return crypto.createHash('sha256').update(canonicalUrl(i.link)||clean(i.title).toLowerCase()).digest('hex').slice(0,24)}
async function pageBatch(secret){
 const cfg=siteConfig();if((await getBackoff(cfg)).active)return {published:false,reason:'Buffer backoff active'};
 const recent=await recentPublishes(cfg,'facebook'),states=await pageBatchState(cfg),all=await stories();
 const latest=new Map();for(const state of states)if(!latest.has(state.id))latest.set(state.id,state);
 const held=[...latest.values()].filter(x=>x.status!=='rejected');
 const picks=[],ids=new Set(recent.map(p=>p.storyId));
 const urgent=all.filter(pageEvent),routine=all.filter(i=>!pageEvent(i)).sort((a,b)=>new Date(a.publishedAt)-new Date(b.publishedAt));
 for(const i of [...urgent,...routine]){
  const key=pageStoryKey(i);
  if(!eligible(i)||!storyPublicId(i.link)||ids.has(key)||ids.has(storyKey(i))||!pageGate(recent,i).allow||picks.some(p=>sameNewsStory(i,p))||held.some(b=>(b.items||[]).some(p=>p.key===key||sameNewsStory(i,p))))continue;
  picks.push(i);if(pageEvent(i)||picks.length===5)break;
 }
 if(!picks.length)return {published:false,reason:'No new football reports, or roundup cooldown active'};
 const target=channel(await connectionInfo(cfg),'facebook');if(!target||target.isQueuePaused)return {published:false,reason:'Football Talk Page unavailable or paused'};
 const id=crypto.createHash('sha256').update(picks.map(pageStoryKey).join('|')+'|'+Math.floor(Date.now()/300000)).digest('hex').slice(0,24);
 const items=picks.map(i=>({key:pageStoryKey(i),title:i.title,link:i.link}));
 await archiveFacebookStories(cfg,secret,picks);
 await pageBatchRecord(cfg,id,{status:'pending',items});
 const text=picks.length===1?fb(picks[0]):facebookRoundup(picks);
 let p;
 try{p=await postText(target.id,text)}catch(e){
  if(['BUFFER_POST_REJECTED','BUFFER_RATE_LIMIT','BUFFER_QUOTA_LOW'].includes(e.code)||/HTTP 4\d\d/.test(e.message))await pageBatchRecord(cfg,id,{status:'rejected',items,error:String(e.message).slice(0,160)});
  if(e.code==='BUFFER_RATE_LIMIT'||e.code==='BUFFER_QUOTA_LOW')await setBackoff(cfg,e.retryAfterSeconds,e.code);
  throw e;
 }
 await pageBatchRecord(cfg,id,{status:'submitted',items,bufferPostId:p.id});
 const records=picks.map(i=>({poll_id:PUBLISH_PREFIX+'facebook:'+pageStoryKey(i),answer:JSON.stringify({storyId:pageStoryKey(i),title:i.title,link:i.link,bufferPostId:p.id,channel:'facebook',createdAt:new Date().toISOString()})}));
 const r=await fetch(cfg.url+'/rest/v1/poll_responses',{method:'POST',headers:sbHeaders(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify(records),signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error('Page submitted; ledger write failed. Batch held for delivery review.');
 console.info('Football news Page roundup submitted',{postId:p.id,storyCount:picks.length});
 return {published:true,postId:p.id,storyCount:picks.length,titles:picks.map(i=>i.title),delivery:'submitted to Buffer'};
}
async function publishPageBatch(secret){if(pageInFlight)return {published:false,reason:'Page publishing already running'};pageInFlight=pageBatch(secret);try{return await pageInFlight}finally{pageInFlight=null}}
async function tiktokPhoto(){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());const t=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 if(!['09','13','19'].includes(t.hour)||Number(t.minute)>=15)return {skipped:'Outside TikTok window'};
 const cfg=siteConfig(),slot='tiktok-photo-slot:'+t.year+t.month+t.day+':'+t.hour;
 if((await rows(cfg,slot)).length)return {skipped:'Slot already reserved'};
 if((await getBackoff(cfg)).active)return {skipped:'Buffer backoff'};
 const info=await connectionInfo(cfg),target=channel(info,'tiktok');if(!target||String(target.id)!=='6b05ec0b8541f09ecb8fbd33'||target.isQueuePaused)return {skipped:'TikTok channel unavailable'};
 for(const i of await stories()){
  if(!eligible(i)||i.type!=='NEWS'||!i.source||String(i.title).length>180)continue;
  const id=storyKey(i);if(await done(cfg,id,'tiktok'))continue;
  const imageUrl=SITE_URL+'api/tiktok-news-image?title='+encodeURIComponent(clean(i.title))+'&branding=footballtalk-v2';
  const pre=await fetch(imageUrl,{cache:'no-store'});if(!pre.ok||!/^image\/jpeg/i.test(pre.headers.get('content-type')||''))continue;
  const reserve=await fetch(cfg.url+'/rest/v1/poll_responses',{method:'POST',headers:sbHeaders(cfg,{'Content-Type':'application/json',Prefer:'return=minimal'}),body:JSON.stringify({poll_id:slot,answer:JSON.stringify({storyId:id,status:'reserved',createdAt:new Date().toISOString()})})});if(!reserve.ok)throw new Error('TikTok slot reservation failed');
  const p=await post(target.id,clean(i.title)+'\n\nSourced by Football Talk\n\nWhat is your verdict? Have your say below.\nFootballTalk.uk\n#FootballTalk #FootballNews #WhereFansHaveTheirSay','tiktok',imageUrl);
  await remember(cfg,id,i,p,'tiktok');return {submitted:true,postId:p.id};
 }
 return {skipped:'No eligible fresh news'};
}


module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 const secret=process.env.CRON_SECRET,authorised=!!secret&&req.headers.authorization==='Bearer '+secret;
 const cron=authorised&&(req.method==='POST'||String(req.headers['user-agent']||'').toLowerCase().includes('vercel-cron'));
 if(req.method!=='GET'&&!cron)return res.status(403).json({error:'Authenticated publishing request required'});
 try{
  if(cron){if(process.env.VERCEL_ENV==='production'){try{await publishMatchUpdates(siteConfig(),secret)}catch(e){if(['BUFFER_RATE_LIMIT','BUFFER_QUOTA_LOW'].includes(e.code))await setBackoff(siteConfig(),e.retryAfterSeconds,e.code);console.error('Match Page update failed',String(e.message||e))}}let facebook,tiktok,result;try{facebook=await publishPageBatch(secret)}catch(e){facebook={published:false,error:String(e.message||e)};console.error('Page batch failed',facebook)}try{tiktok=await tiktokPhoto()}catch(e){tiktok={error:String(e.message||e)}}try{result=await run()}catch(e){result={ok:false,error:String(e.message||e)}}return res.status(200).json({...result,facebook,tiktok})}
  const cfg=siteConfig(),hold=await getBackoff(cfg),recent={};
  for(const service of [...FACEBOOK_TARGETS,'twitter']){const records=await recentPublishes(cfg,service);recent[service]={submittedLast24h:postCount(records),storiesMirroredLast24h:records.length,latest:records.slice(0,5).map(x=>({title:x.title,createdAt:x.createdAt,bufferPostId:x.bufferPostId}))}}
  const cached=await cachedChannels(cfg),channelStatus={};for(const service of [...FACEBOOK_TARGETS,'twitter','instagram','tiktok']){const target=cached?channel(cached,service):null;channelStatus[service]={known:!!cached,connected:!!target,paused:target?!!target.isQueuePaused:null,label:target?(target.displayName||target.name):null}}
  const candidate=await findCandidate(cfg,false);return res.status(200).json({ok:true,mode:'diagnostic-safe',publishing:'Routine and major football reports; Page roundups of up to 5 stories with a 30-minute routine cooldown',backoff:hold,recent,channelStatus,nextCandidate:candidate?{title:candidate.i.title,pending:candidate.pending,skipped:candidate.skipped}:null,note:'Read-only diagnostic; submission receipts are not independently verified delivery.'})
 }catch(e){return res.status(502).json({ok:false,error:'Buffer connection unavailable',detail:String(e.message||e)})}
};