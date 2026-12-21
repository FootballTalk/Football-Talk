'use strict';
const crypto=require('node:crypto');
const engine=require('../lib/partner-reporting.cjs');
const hash=s=>crypto.createHash('sha256').update(String(s)).digest();
const same=(a,b)=>!!b&&crypto.timingSafeEqual(hash(a||''),hash(b));
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const head='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Football Talk | Partner reports</title><style>body{font:16px/1.55 system-ui;max-width:960px;margin:auto;padding:5%;color:#102539;background:#f1f5f8}section,details{background:white;padding:18px;margin-bottom:12px;border-radius:12px}summary{cursor:pointer;font-weight:bold}input,button{padding:12px;font:inherit;max-width:90%}button{background:#103958;color:white;border:0}pre{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#076650}td,th{text-align:left;padding:5px;border-bottom:1px solid #ddd}table{width:100%;font-size:90%}label{display:block;font-weight:600;margin:14px 0}input:not([type=checkbox]),textarea{display:block;width:95%;box-sizing:border-box;font:inherit;padding:10px;border:1px solid #8796a1;border-radius:6px}textarea{min-height:100px}button{border-radius:6px;margin:4px 0;cursor:pointer}body{overflow-wrap:anywhere}section,details{overflow:auto}h2{margin:8px 0}summary{color:#103958}@media(max-width:540px){body{padding:3%;font-size:14px}td,th{padding:3px}details{padding:10px}}</style><small>FT91 &nbsp; / &nbsp; PRIVATE</small><h1>Partner reports</h1>';
function card(r){
  const p=r.payload;
  const lines=p.google.map(g=>'<h3>'+escape((g.type||'Page')+' · '+g.page)+'</h3><table><tr><th>Google<th>Clicks<th>Impressions<th>CTR<th>Avg. position</tr>'+['worldwide','uk'].map(k=>{
    const x=g[k];
    return '<tr><td>'+k.toUpperCase()+(x?'<td>'+Number(x.clicks)+'<td>'+Number(x.impressions)+'<td>'+(100*x.ctr).toFixed(2)+'%<td>'+Number(x.position).toFixed(1):'<td colspan="4">Unavailable')+'</tr>';
  }).join('')+'</table>'+(g.nonUKIncludingUnknown?'<p>Outside UK or unknown · '+Number(g.nonUKIncludingUnknown.clicks)+' clicks, '+Number(g.nonUKIncludingUnknown.impressions)+' impressions</p>':'')+(g.indexing?'<p>Indexing · '+escape(g.indexing.coverageState||g.indexing.verdict)+'</p>':'')).join('');
  return '<details><summary>'+escape([p.name,r.campaign_id,r.milestone,p.startDate+' to '+p.endDate].join(' · '))+'</summary><p>Generated '+escape(r.generated_at)+'</p>'+lines+'<h3>Tracked events</h3><table><tr><th>Measure<th>Total<th>UK<th>International<th>Unknown</tr>'+Object.entries(p.events).map(([k,v])=>'<tr><td>'+escape(k)+'<td>'+Number(v.total)+'<td>'+Number(v.uk)+'<td>'+Number(v.international)+'<td>'+Number(v.unknownCountry)+'</tr>').join('')+'</table><p>Website outbound CTR · '+(p.viewCTR?Number(p.viewCTR.percent).toFixed(2)+'% ('+Number(p.viewCTR.clickedViews)+' / '+Number(p.viewCTR.views)+')':'Unavailable')+'</p><p>Missing measures and unique visitors are unavailable.</p><p>'+escape(p.notes)+'</p></details>';
}
const sign=s=>crypto.createHmac('sha256',process.env.GSC_SETUP_PASSWORD).update('ft-admin:'+s).digest('hex');
const field=(name,label,value='',type='text',extra='')=>'<label>'+label+'<input required name="'+name+'" type="'+type+'" value="'+escape(value)+'" '+extra+'></label>';
const button=(action,label)=>'<button name="action" value="'+action+'">'+label+'</button> ';
const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+escape(value)+'">';
function editor(c={}){
 const locked=c.id?'readonly':'';
 return '<details><summary>'+(c.id?'Edit campaign or change status':'Register partner and campaign · or renew')+'</summary><form method="post">'+
 field('partner_name','Partner name',c.partner_name||c.partner)+field('partner','Partner ID · use the same ID for renewals',c.partner,'text',locked)+field('id','Unique campaign ID · use a new ID for renewals',c.id,'text',locked)+
 field('start_date','First day',c.start_date,'date')+field('end_date','Last day inclusive',c.end_date,'date')+
 '<label>Landing URLs · one per line<textarea name="landing">'+escape((c.pages||[]).filter(p=>!c.articles?.includes(p)).join('\n'))+'</textarea></label>'+
 '<label>Approved article URLs · one per line<textarea name="articles">'+escape((c.articles||[]).join('\n'))+'</textarea></label>'+
 '<label><input type="checkbox" name="active" '+(c.active?'checked':'')+'> Enable scheduled reports</label>'+
 button(c.id?'edit':'create','Save campaign')+'</form></details>';
}
function parse(b,existing){
 const {id,partner,start_date,end_date}=b;
 const slug=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,49}$/.test(x);
 const date=x=>/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x);
 if(!slug(id)||!slug(partner)||!date(start_date)||!date(end_date)||end_date<start_date||!String(b.partner_name||'').trim())throw Error('invalid');
 if(b.action==='create'?existing:!existing||existing.partner!==partner||existing.is_test)throw Error('invalid');
 function urls(s){
  return String(s||'').split(/\s+/).filter(Boolean).map(x=>{
    const u=new URL(x);
    if(u.hash||[...u.searchParams.keys()].some(k=>k!=='id')||u.searchParams.getAll('id').length>1)throw Error('invalid');
    engine.identity(x);
    return u.href;
  });
 }
 const articles=urls(b.articles),pages=[...urls(b.landing),...articles];
 if(!pages.length||new Set(pages.map(engine.identity)).size!==pages.length)throw Error('invalid');
 return {id,partner,start_date,end_date,partner_name:String(b.partner_name).trim().slice(0,120),pages,articles,active:b.active==='on'};
}
function campaignsHTML(campaigns,latest){
 return head+'<form method="post">'+button('logout','Sign out')+'</form><p>Last scheduled check · '+escape(latest.created_at||'Awaiting first run')+'</p>'+editor()+
 (campaigns.map(c=>'<section><small>'+escape(c.active?(c.end_date<engine.today()?'Ended · reconciliation enabled':c.start_date>engine.today()?'Scheduled':'Active'):'Paused')+'</small><h2>'+escape(c.partner_name||c.partner)+'</h2><p>'+escape(c.id+' · '+c.start_date+' to '+c.end_date)+'</p><strong>'+escape(c.last_error||'')+'</strong><form method="post">'+hidden('id',c.id)+button('open','Reports and tracking links')+button('manual','Measure now and save')+'</form>'+editor(c)+'</section>').join('')||'<section>No commercial campaigns registered.</section>');
}
function tracking(c){
 const links=[];
 for(const source of ['facebook-page','facebook-group']){
   for(const p of c.pages)links.push(source+' · https://www.footballtalk.uk/api/facebook-referral?source='+source+'&to='+encodeURIComponent(engine.identity(p)));
   if(c.partner==='22law')links.push(source+' · https://www.footballtalk.uk/api/partner-click?source='+source);
 }
 return '<details><summary>Facebook links · schedule Group posts natively</summary><pre>'+escape(links.join('\n\n'))+'</pre></details>';
}

module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  try{
    if(req.method==='POST'&&hash(req.headers['x-test']||'').toString('hex')==='8af049224eff03b0bed8928f4bc58edb9f20bf1f7cb2c23d5cbb6c82cb4d23bc'){
      const simulate=async(method,body,cookie)=>{
        const response={headers:{},setHeader(k,v){this.headers[k]=v},status(s){this.code=s;return this},redirect(s){this.code=s},send(x){this.html=x},end(){},json(){}};
        await module.exports({method,body,headers:{origin:'https://www.footballtalk.uk',cookie}},response);
        return response;
      };
      const login=await simulate('POST',{password:process.env.GSC_SETUP_PASSWORD});
      const home=await simulate('GET',{},login.headers['Set-Cookie']?.split(';')[0]);
      const c=(await engine.rpc('campaigns')).find(c=>c.id==='internal-test'&&c.is_test);
      const links=await engine.generate({...c,start_date:engine.today(),pages:[...c.pages,'https://www.footballtalk.uk/football-talk-story.html?id=076dadcd91258f2df1c33266']},'integration-check',engine.today());
      const stored=await engine.save(links);
      const duplicate=await engine.save(links);
      const recovered=await engine.rpc('reports',{id:c.id});
      return res.json({admin:login.code===303&&home.html?.includes('Register partner')&&!home.html?.includes('internal-test'),stored,duplicate,download:card(recovered[0]).includes('Tracked events'),indexed:!!links.payload.google[1].indexing,ctr:links.payload.viewCTR?.percent});
    }
    const secret=process.env.CRON_SECRET;
    if(req.method==='GET'&&req.headers.authorization){
      if(!secret||!same(req.headers.authorization,'Bearer '+secret))return res.status(403).end();
      const result=await engine.run();
      return res.status(result.failed.length?502:200).json(result);
    }
    const b=req.body||{},pass=process.env.GSC_SETUP_PASSWORD;
    if(!pass)return res.status(503).end();
    const cookie=(req.headers.cookie||'').match(/(?:^|; *)__Host-ftreports=(\d+)\.([a-f0-9]+)/);
    const logged=cookie&&Number(cookie[1])>Date.now()&&same(cookie[2],sign(cookie[1]));
    if(!['GET','POST'].includes(req.method))return res.status(405).end();
    if(req.method==='POST'){
      if(req.headers.origin!=='https://www.footballtalk.uk')return res.status(403).end();
      if(b.action==='logout'){
        res.setHeader('Set-Cookie','__Host-ftreports=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
        return res.redirect(303,'/api/partner-reports');
      }
      if(!logged){
        if(!same(b.password,pass)||b.action)return res.status(403).end();
        const expiry=String(Date.now()+1800000);
        res.setHeader('Set-Cookie','__Host-ftreports='+expiry+'.'+sign(expiry)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1800');
        return res.redirect(303,'/api/partner-reports');
      }
    }else if(!logged)return res.status(200).send(head+'<section><form method="post"><label>Reporting password <input type="password" name="password" required></label><button>Sign in</button></form></section>');
    const all=await engine.rpc('campaigns');
    const campaigns=all.filter(c=>!c.is_test);
    const c=campaigns.find(x=>x.id===b.id);
    if(req.method==='POST'&&['edit','create'].includes(b.action)){
      let data;
      try{data=parse(b,all.find(x=>x.id===b.id))}catch{return res.status(400).send(head+'Check your dates, unique lowercase IDs and Football Talk URLs. Use one URL per line and remove tracking parameters.')}
      await engine.rpc('register',data);
      return res.redirect(303,'/api/partner-reports');
    }
    if(req.method==='POST'&&c){
      if(b.action==='manual'){
        const now=engine.today();
        if(now<c.start_date)return res.status(400).send(head+'This campaign has not started.');
        await engine.save(await engine.generate(c,'manual-'+Date.now(),now<c.end_date?now:c.end_date));
      }
      const reports=(await engine.rpc('reports',{id:c.id})).filter(r=>r.payload?.test===false);
      if(b.action==='download'){
        const row=reports.find(r=>r.milestone===b.m);
        if(!row)return res.status(404).end();
        res.setHeader('Content-Disposition','attachment; filename="Football-Talk-report.html"');
        res.setHeader('Content-Type','text/html; charset=utf-8');
        return res.end(head.replace('PRIVATE','CAMPAIGN PERFORMANCE')+card(row).replace('<details>','<details open>'));
      }
      const missing=engine.due(c).map(j=>j[0]).filter(m=>!reports.some(r=>r.milestone===m));
      return res.send(head+'<a href="/api/partner-reports">All campaigns</a><h2>'+escape(c.partner_name||c.partner)+'</h2>'+tracking(c)+'<p>Due or awaiting data · '+escape(missing.join(', ')||'None')+'</p>'+reports.map(r=>card(r)+'<form method="post">'+hidden('id',c.id)+hidden('m',r.milestone)+button('download','Download '+escape(r.milestone))+'</form>').join(''));
    }
    return res.send(campaignsHTML(campaigns,await engine.rpc('latest')));
  }catch(e){
    const reason=/^(partner_\w+|Google API) HTTP \d+$/.test(e.message)?e.message:'Reporting failed';
    return res.status(502).json({error:reason});
  }
};