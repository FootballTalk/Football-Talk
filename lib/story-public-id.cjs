const { createHash } = require('node:crypto');
const { canonicalUrl } = require('./football-news.cjs');

function storyPublicId(url) {
  const canonical = canonicalUrl(url);
  return canonical ? createHash('sha256').update(canonical).digest('hex').slice(0, 24) : '';
}

module.exports = { storyPublicId };
