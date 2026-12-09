const { siteConfig, latestMatchdayUpdates } = require('../lib/matchday-updates.js');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const updates = await latestMatchdayUpdates(siteConfig());
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=30');
    return res.status(200).json({ updates });
  } catch (error) {
    console.error('Unable to load matchday updates', error.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Matchday updates are temporarily unavailable' });
  }
};
