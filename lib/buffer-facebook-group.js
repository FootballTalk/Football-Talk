const START_AT = Date.parse('2026-12-07T23:33:00Z');
const FIVE_MINUTES = 5 * 60 * 1000;
const LOOKBACK = 30 * 60 * 1000;

const listQuery = `query FacebookCopies(
  $organizationId: OrganizationId!, $channelId: ChannelId!, $status: [PostStatus!]!,
  $start: DateTime!, $end: DateTime!, $after: String
) {
  posts(first: 50, after: $after, input: {
    organizationId: $organizationId,
    filter: {channelIds: [$channelId], status: $status, startDate: $start, endDate: $end},
    sort: [{field: dueAt, direction: desc}]
  }) {
    edges { node { id text dueAt sentAt status assets { __typename source } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const scheduleQuery = `mutation ScheduleFacebookGroupCopy($input: CreatePostInput!) {
  createPost(input: $input) {
    ... on PostActionSuccess { post { id dueAt status } }
    ... on MutationError { message }
  }
}`;

async function listPosts(gql, organizationId, channelId, status, start, end) {
  const posts = [];
  let after = null;
  do {
    const {data} = await gql(listQuery, {
      organizationId, channelId, status, start: new Date(start).toISOString(),
      end: new Date(end).toISOString(), after
    });
    if (!data?.posts?.pageInfo) throw new Error('Buffer returned no post list');
    posts.push(...data.posts.edges.map(({node}) => node));
    after = data.posts.pageInfo.hasNextPage ? data.posts.pageInfo.endCursor : null;
  } while (after);
  return posts;
}

function matchingCopy(page, group) {
  if (group.dueAt && Math.abs(Date.parse(group.dueAt) - Date.parse(page.sentAt)) > LOOKBACK) return false;
  const pageText = String(page.text || '').trim();
  if (pageText) return pageText === String(group.text || '').trim();
  return page.assets.length > 0 && page.assets.length === group.assets.length &&
    page.assets.every((asset, index) => asset.source && asset.source === group.assets[index].source);
}

function copyAsset(asset) {
  const kind = {ImageAsset: 'image', VideoAsset: 'video', DocumentAsset: 'document'}[asset.__typename];
  if (!kind || !/^https:\/\//i.test(asset.source || '')) {
    throw new Error('Buffer did not provide an attachment that can be copied to the Group');
  }
  return {[kind]: {url: asset.source}};
}

async function scheduleFacebookGroupCopies({gql, organizationId, pageId, groupId, alreadyCopied, rememberCopy}) {
  if (!organizationId || !pageId || !groupId || pageId === groupId) {
    return {skipped: 'Facebook Page and Group destinations must be configured'};
  }

  const now = Date.now();
  const start = Math.max(START_AT, now - LOOKBACK);
  const pagePosts = await listPosts(gql, organizationId, pageId, ['sent'], start, now);
  const uncopied = [];
  for (const post of pagePosts) {
    const sentAt = Date.parse(post.sentAt);
    // Give the publisher time to schedule a copy itself before filling the gap.
    if (sentAt >= start && sentAt <= now - 90000 && !(await alreadyCopied(post.id))) uncopied.push(post);
  }
  if (!uncopied.length) return {scheduled: 0, errors: []};

  const groupPosts = await listPosts(gql, organizationId, groupId, ['scheduled', 'sent', 'error'], start, now + LOOKBACK);
  let scheduled = 0;
  const errors = [];
  for (const post of uncopied.reverse()) {
    try {
      const matching = groupPosts.find(group => matchingCopy(post, group));
      if (matching?.status === 'error') throw new Error('Buffer reports a failed Group notification');
      if (matching) {
        await rememberCopy(post.id, matching);
        continue;
      }

      const assets = post.assets.map(copyAsset);
      const dueAt = new Date(Math.max(Date.parse(post.sentAt) + FIVE_MINUTES, Date.now() + 60000)).toISOString();
      const {data} = await gql(scheduleQuery, {
        input: {channelId: groupId, text: post.text, assets, dueAt, mode: 'customScheduled', schedulingType: 'notification'}
      });
      const result = data?.createPost;
      if (!result?.post?.id || !result.post.dueAt) {
        throw new Error(result?.message || 'Buffer did not confirm the Group schedule');
      }
      groupPosts.push({...result.post, text: post.text, assets: post.assets});
      await rememberCopy(post.id, result.post);
      scheduled++;
    } catch (error) {
      if (error.code === 'BUFFER_RATE_LIMIT' || error.code === 'BUFFER_QUOTA_LOW') throw error;
      errors.push({pagePostId: post.id, error: String(error.message || error)});
    }
  }
  return {scheduled, errors};
}

module.exports = {scheduleFacebookGroupCopies};
