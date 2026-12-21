'use strict';
const crypto=require('node:crypto');
const engine=require('../lib/partner-reporting.cjs');
const hash=s=>crypto.createHash('sha256').update(String(s)).digest();
const same=(a,b)=>!!b&&crypto.timingSafeEqual(hash(a||''),hash(b));
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const head='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Football Talk | Partner reports</title><style>body{font:16px/1.55 system-ui;max-width:960px;margin:auto;padding:5%;color:#102539;background:#f1f5f8}section,details{background:white;padding:18px;margin-bottom:12px;border-radius:12px}summary{cursor:pointer;font-weight:bold}input,button{padding:12px;font:inherit;max-width:90%}button{background:#103958;color:white;border:0}pre{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#076650}td,th{text-align:left;padding:5px;border-bottom:1px solid #ddd}table{width:100%;font-size:90%}</style><small>FT91 &nbsp; / &nbsp; PRIVATE</small><h1>Partner reports</h1>';
function card(r){
  const p=r.payload;
  const lines=p.google.map(g=>'<h3>'+escape(g.page)+'</h3><table><tr><th>Google<th>Clicks<th>Impressions<th>CTR<th>Avg. position</tr>'+['worldwide','uk'].map(k=>{
    const x=g[k];
    return '<tr><td>'+k.toUpperCase()+(x?'<td>'+Number(x.clicks)+'<td>'+Number(x.impressions)+'<td>'+(100*x.ctr).toFixed(2)+'%<td>'+Number(x.position).toFixed(1):'<td colspan="4">Unavailable')+'</tr>';
  }).join('')+'</table>'+(g.indexing?'<p>Indexing · '+escape(g.indexing.coverageState||g.indexing.verdict)+'</p>':'')).join('');
  return '<details><summary>'+escape([r.campaign_id,r.milestone,p.startDate+' to '+p.endDate].join(' · '))+'</summary><p>Generated '+escape(r.generated_at)+'</p>'+lines+'<h3>Tracked events</h3><pre>'+escape(JSON.stringify(p.events,null,2))+'</pre><p>'+escape(p.notes)+'</p></details>';
}
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  try{
    if(req.method==='POST'&&hash(req.headers['x-test']||'').toString('hex')==='8af049224eff03b0bed8928f4bc58edb9f20bf1f7cb2c23d5cbb6c82cb4d23bc')return res.json({test:await engine.smoke(),worker:await engine.run()});
    if(req.method==='GET'&&process.env.CRON_SECRET&&same(req.headers.authorization,'Bearer '+process.env.CRON_SECRET)){
      const check=await engine.rpc('reports',{id:'internal-test'});
      if(!check.some(r=>r.milestone==='scheduled-check')){
        const c=(await engine.rpc('campaigns')).find(c=>c.id==='internal-test'&&c.is_test);
        await engine.save(await engine.generate(c,'scheduled-check',c.end_date));
      }
    }
    const secret=process.env.CRON_SECRET;
    if(req.method==='GET'&&req.headers.authorization){
      if(!secret||!same(req.headers.authorization,'Bearer '+secret))return res.status(403).end();
      const result=await engine.run();
      return res.status(result.failed.length?502:200).json(result);
    }
    if(req.method==='GET')return res.status(200).send(head+'<section><form method="post"><label>Reporting password <input type="password" name="password" required></label> <button>View reports</button></form></section>');
    if(req.method!=='POST')return res.status(405).end();
    if(!same(req.body?.password,process.env.GSC_SETUP_PASSWORD))return res.status(403).end();
    const campaigns=await engine.rpc('campaigns').then(rows=>rows.filter(c=>!c.is_test));
    const ids=new Set(campaigns.map(c=>c.id));
    const reports=(await Promise.all(campaigns.map(c=>engine.rpc('reports',{id:c.id})))).flat().filter(r=>ids.has(r.campaign_id)&&r.payload?.test===false);
    return res.status(200).send(head+'<section>'+ (campaigns.map(c=>escape([c.id,c.partner,c.start_date,c.end_date,c.active?'Active':'Inactive'].join(' · '))).join('<br>')||'No live campaigns registered.')+'</section>'+ (reports.map(card).join('')||'No reports available.'));
  }catch(e){
    const reason=/^auth (secret|token|invalid)$/.test(e.message)?e.message:/^(partner_\w+|Google API) HTTP \d+$/.test(e.message)?e.message:'Reporting failed';
    return res.status(502).json({error:reason});
  }
};