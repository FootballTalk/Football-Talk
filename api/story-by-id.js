const { siteConfig } = require('../lib/matchday-updates.js');
const { readArchivedFacebookStory } = require('../lib/facebook-news-archive.cjs');
const { storyPublicId } = require('../lib/story-public-id.cjs');
const site = 'https://www.footballtalk.uk';

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const id = req.query?.id;
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid story ID' });
  }

  let archiveAvailable = true;
  try {
    const story = await readArchivedFacebookStory(siteConfig(), id);
    if (story) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=300');
      return res.status(200).json({ story });
    }
  } catch {
    archiveAvailable = false;
  }

  const feeds = await Promise.allSettled(['/api/news', '/api/romano'].map(async path => {
    const response = await fetch(site + path, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) throw new Error('Story feed unavailable');
    const data = await response.json();
    return Array.isArray(data.items) ? data.items : [];
  }));

  for (const feed of feeds) {
    if (feed.status !== 'fulfilled') continue;
    const story = feed.value.find(item => storyPublicId(item.link) === id);
    if (story) {
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      return res.status(200).json({ story });
    }
  }

  return archiveAvailable && feeds.every(feed => feed.status === 'fulfilled')
    ? res.status(404).json({ error: 'Story no longer in the feed' })
    : res.status(503).json({ error: 'Story feed temporarily unavailable' });
};
