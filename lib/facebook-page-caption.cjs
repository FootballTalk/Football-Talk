const SITE_URL = 'https://www.footballtalk.uk/';
const SPONSOR_URL = new URL('api/partner-click', SITE_URL).href;

function facebookPageCaption(caption) {
  const text = String(caption || '').trim();
  const urls = (text.match(/https?:\/\/[^\s<>"']+/gi) || []).map(link =>
    URL.parse(link.replace(/[.,!?;)\]]+$/, ''))
  ).filter(Boolean);
  const isSite = url => ['www.footballtalk.uk', 'footballtalk.uk'].includes(url.host);
  const isSponsor = url => isSite(url) && url.pathname === '/api/partner-click';

  return [
    text,
    urls.some(url => isSite(url) && !isSponsor(url)) ? '' : `Visit Football Talk: ${SITE_URL}`,
    urls.some(isSponsor) ? '' : `Proudly sponsored by 22 Law. Visit 22 Law: ${SPONSOR_URL}`,
  ].filter(Boolean).join('\n\n');
}

module.exports = { facebookPageCaption };
