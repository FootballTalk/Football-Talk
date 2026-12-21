'use strict';
const crypto=require('node:crypto');
const redirect_uri='https://www.footballtalk.uk/api/google-search-console/callback';
const hash=s=>crypto.createHash('sha256').update(s).digest('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'");
 const client_id=process.env.GSC_CLIENT_ID,client_secret=process.env.GSC_CLIENT_SECRET,setup=process.env.GSC_SETUP_PASSWORD;
 if(process.env.GSC_REFRESH_TOKEN)return res.status(200).send('Google reporting setup closed');
 if(!client_id||!client_secret||!setup)return res.status(503).send('OAuth setup not enabled');
 if(req.method==='POST'){
 const body=typeof req.body==='string'?Object.fromEntries(new URLSearchParams(req.body)):req.body||{};
 if(!equal(hash(String(body.password||'')),hash(setup)))return res.status(403).send('Access denied');
 const verifier=crypto.randomBytes(48).toString('base64url'),state=crypto.randomBytes(32).toString('base64url');
 res.setHeader('Set-Cookie','__Host-gsc='+state+'.'+verifier+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600');
 const q=new URLSearchParams({client_id,redirect_uri,response_type:'code',scope:'https://www.googleapis.com/auth/webmasters.readonly',access_type:'offline',prompt:'consent',state,code_challenge:hash(verifier),code_challenge_method:'S256'});
 return res.redirect(303,'https://accounts.google.com/o/oauth2/v2/auth?'+q);
 }
 if(req.method!=='GET')return res.status(405).end();
 if(!req.query.code&&!req.query.error)return res.status(200).send('<!doctype html><meta name="viewport" content="width=device-width"><h1>Football Talk reporting setup</h1><form method="post"><label>Setup password <input type="password" name="password" required></label><button>Connect Google</button></form>');
 const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-gsc='));
 const [state,verifier]=(cookie||'').slice(11).split('.');
 res.setHeader('Set-Cookie','__Host-gsc=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
 if(!verifier||!equal(state,req.query.state)||typeof req.query.code!=='string')return res.status(400).send('Authorisation cancelled or expired. Restart setup.');
 try{
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id,client_secret,redirect_uri,code:req.query.code,code_verifier:verifier,grant_type:'authorization_code'}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)return res.status(502).send('Google token exchange failed');
 const t=await r.json();
 if(!t.refresh_token)return res.status(502).send('Google did not return a refresh token');
 const escaped=t.refresh_token.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 return res.status(200).send('<!doctype html><h1>Google authorised</h1><p>Copy this token directly into the sensitive production Vercel variable GSC_REFRESH_TOKEN. Never share it in chat. Disable GSC_SETUP_PASSWORD after setup.</p><textarea readonly rows="5" cols="60">'+escaped+'</textarea>');
 }catch{return res.status(502).send('Google connection failed');}
};
