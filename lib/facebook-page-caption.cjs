const SITE_URL = 'https://www.footballtalk.uk/';
const SPONSOR_URL = new URL('api/partner-click', SITE_URL).href;

function facebookPageCaption(caption) {
  const text = String(caption || '').trim().replace(/https?:\/\/[^\s<>"']+/gi, link => {
    const clean=link.replace(/[.,!?;)\]]+$/, '');
    const url=URL.parse(clean);
    if(url&&['www.footballtalk.uk','footballtalk.uk'].includes(url.host)&&url.pathname==='/api/partner-click'&&url.searchParams.has('campaign')){
      url.searchParams.set('source','facebook-page');return url.href+link.slice(clean.length);
    }
    if(url&&(['www.22law.co.uk','22law.co.uk'].includes(url.host)||(['www.footballtalk.uk','footballtalk.uk'].includes(url.host)&&['/api/partner-click','/22law'].includes(url.pathname))))return SPONSOR_URL+'?source=facebook-page'+link.slice(clean.length);
    if(!url||!['www.footballtalk.uk','footballtalk.uk'].includes(url.host)||url.pathname.startsWith('/api/')||url.pathname==='/22law')return link;
    return SITE_URL+'api/facebook-referral?source=facebook-page&to='+encodeURIComponent(url.pathname+url.search)+link.slice(clean.length);
  });
  const urls = (text.match(/https?:\/\/[^\s<>"']+/gi) || []).map(link =>
    URL.parse(link.replace(/[.,!?;)\]]+$/, ''))
  ).filter(Boolean);
  const isSite = url => ['www.footballtalk.uk', 'footballtalk.uk'].includes(url.host);
  const isSponsor = url => isSite(url) && url.pathname === '/api/partner-click' && !url.searchParams.has('campaign');

  return [
    text,
    urls.some(url => isSite(url) && url.pathname!=='/api/partner-click' && url.pathname!=="/22law") ? '' : `Visit Football Talk: ${SITE_URL}api/facebook-referral?source=facebook-page&to=%2F`,
    urls.some(isSponsor) ? '' : `Proudly sponsored by 22 Law. Visit 22 Law: ${SPONSOR_URL}`,
  ].filter(Boolean).join('\n\n');
}

module.exports = { facebookPageCaption };
