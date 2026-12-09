const fs = require('node:fs');
const path = require('node:path');

function siteConfig() {
  const text = fs.readFileSync(path.join(process.cwd(), 'config.js'), 'utf8');
  const url = text.match(/SUPABASE_URL:\s*'([^']+)'/)?.[1];
  const key = text.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/)?.[1];
  if (!url || !key) throw new Error('Missing site config');
  return { url, key };
}

function sbHeaders(cfg, extra = {}) {
  return { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, ...extra };
}

async function request(cfg, resource, options = {}) {
  const response = await fetch(`${cfg.url}/rest/v1/${resource}`, {
    ...options,
    headers: sbHeaders(cfg, options.headers),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Matchday updates storage returned HTTP ${response.status}`);
  return response.json();
}

function latestMatchdayUpdates(cfg) {
  const query = new URLSearchParams({
    select: 'update_key,match_date,competition,stage,lines,published_at',
    order: 'published_at.desc,update_key.asc',
    limit: '48',
  });
  return request(cfg, `matchday_updates?${query}`);
}

async function publishWebsiteUpdates(cfg, secret, batches, getContent) {
  const query = new URLSearchParams({
    select: 'update_key',
    update_key: `in.(${batches.map(batch => batch.key).join(',')})`,
  });
  const existing = new Set((await request(cfg, `matchday_updates?${query}`)).map(row => row.update_key));

  for (const batch of batches) {
    if (existing.has(batch.key)) continue;
    try {
      const content = await getContent(batch);
      if (!content) continue;
      const published = await request(cfg, 'rpc/ft_publish_matchday_update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_secret: secret,
          p_key: batch.key,
          p_match_date: batch.date,
          p_competition: batch.coverage.name,
          p_stage: batch.stage,
          p_lines: content.lines,
        }),
      });
      if (published) console.info('Website matchday update published', { key: batch.key });
    } catch (error) {
      console.error('Website matchday update failed', { key: batch.key, message: error.message });
    }
  }
}

module.exports = { siteConfig, sbHeaders, latestMatchdayUpdates, publishWebsiteUpdates };
