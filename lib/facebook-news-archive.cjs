const { sbHeaders } = require('./matchday-updates.js');
const { storyPublicId } = require('./story-public-id.cjs');

async function archiveFacebookStories(cfg, secret, items) {
  const records = items.map(item => ({
    id: storyPublicId(item.link),
    story: {
      link: item.link,
      title: item.title,
      description: item.description || item.summary || '',
      source: item.source || item.publisher || '',
      image: item.image || '',
      publishedAt: item.publishedAt,
    },
  }));
  const response = await fetch(cfg.url + '/rest/v1/rpc/ft_archive_facebook_news', {
    method: 'POST',
    headers: sbHeaders(cfg, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ p_secret: secret, p_stories: records }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok || await response.json() !== records.length) {
    throw new Error('Football Talk stories could not be saved before the Facebook post');
  }
}

async function readArchivedFacebookStory(cfg, id) {
  const query = new URLSearchParams({ select: 'story', id: 'eq.' + id });
  const response = await fetch(cfg.url + '/rest/v1/facebook_news_stories?' + query, {
    headers: sbHeaders(cfg),
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) throw new Error('Football Talk story archive unavailable');
  const rows = await response.json();
  return rows[0]?.story;
}

module.exports = { archiveFacebookStories, readArchivedFacebookStory };
