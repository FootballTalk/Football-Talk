const SITE = 'https://www.footballtalk.uk/';
const COMPETITIONS = [
  { id: 39, name: 'Premier League', feedName: /^(?:English )?Premier League$/i, country: 'England', key: 'premier-league' },
  { id: 48, name: 'Carabao Cup', feedName: /^(?:EFL |Carabao )?League Cup$|^(?:Carabao|EFL) Cup$/i, country: 'England', key: 'carabao-cup' },
  { id: 45, name: 'FA Cup', feedName: /^(?:English )?FA Cup$/i, country: 'England', key: 'fa-cup' },
  { id: 2, name: 'Champions League', feedName: /^(?:UEFA )?Champions League$/i },
  { id: 3, name: 'Europa League', feedName: /^(?:UEFA )?Europa League$/i, key: 'europa-league' },
  { id: 848, name: 'Conference League', feedName: /^(?:UEFA )?(?:Europa )?Conference League$/i, key: 'conference-league' },
  { id: 525, name: 'Women’s Champions League', feedName: /^(?:UEFA )?(?:Women['’]s Champions League|Champions League Women)$/i, key: 'womens-champions-league' },
  { id: 44, name: 'Women’s Super League', feedName: /^(?:(?:FA|Barclays) )?(?:WSL|Women['’]s Super League)$/i, country: 'England', key: 'wsl' },
  { id: 699, name: 'WSL 2', feedName: /^(?:Barclays )?(?:WSL 2|Women['’]s Championship)$/i, country: 'England', key: 'wsl-2' },
  { id: 698, name: 'Women’s FA Cup', feedName: /^(?:FA Women['’]s Cup|Women['’]s FA Cup)$/i, country: 'England', key: 'womens-fa-cup' },
  { id: 697, name: 'Women’s League Cup', feedName: /^(?:WSL Cup|(?:FA )?Women['’]s League Cup|Women['’]s Super League Cup)$/i, country: 'England', key: 'womens-league-cup' },
  { id: 40, name: 'Championship', feedName: /^(?:EFL )?Championship$/i, country: 'England', key: 'championship' },
  { id: 41, name: 'League One', feedName: /^(?:EFL )?League (?:One|1)$/i, country: 'England', key: 'league-one' },
  { id: 42, name: 'League Two', feedName: /^(?:EFL )?League (?:Two|2)$/i, country: 'England', key: 'league-two' },
];
const ENGLAND_TEAMS = [
  { name: 'England men', key: 'england-men', apiFootballId: 10, fotmobId: 8491 },
  { name: 'England women', key: 'england-women', apiFootballId: 1721, fotmobId: 5811 },
];
const MINUTE = 60_000;
const PREVIEW_HOURS = 8;
const FINISHED = new Set(['FT', 'AET', 'PEN']);
const AFTER_HALF_TIME = new Set(['2H', 'ET', 'BT', 'P', ...FINISHED]);
const EXCLUDED = new Set(['CANC', 'PST', 'ABD', 'AWD', 'WO']);

const londonDay = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23',
});
const londonTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const matchDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long',
});

function matchDates(now) {
  const parts = Object.fromEntries(londonDay.formatToParts(now).map(({ type, value }) => [type, value]));
  const hour = Number(parts.hour);
  const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
  const dates = [day.toISOString().slice(0, 10)];
  // Check tomorrow once an early kick-off can be within the preview window.
  if (hour < 5 || hour >= 24 - PREVIEW_HOURS) {
    day.setUTCDate(day.getUTCDate() + (hour < 5 ? -1 : 1));
    dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

async function matchCentre(path) {
  const response = await fetch(new URL(path, SITE), {
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Match Centre HTTP ${response.status}`);
  return response.json();
}

function scored(home, away) {
  return Number.isInteger(home) && home >= 0 && Number.isInteger(away) && away >= 0;
}

function fixtureBatches(fixtures, now) {
  const matches = fixtures
    .filter(match => match.id && match.home && match.away && !EXCLUDED.has(match.status))
    .map(match => ({ ...match, kickoff: Date.parse(match.date) }))
    .filter(match => Number.isFinite(match.kickoff))
    .sort((a, b) => a.kickoff - b.kickoff);
  if (!matches.length) return [];

  const first = matches[0].kickoff;
  const last = matches.at(-1).kickoff;
  if (matches.every(match => FINISHED.has(match.status) && scored(match.homeGoals, match.awayGoals))
      && now >= last && now < last + 5 * 60 * MINUTE) {
    return [{ stage: 'full-time', matches }];
  }

  if (now >= first - PREVIEW_HOURS * 60 * MINUTE && now < first && matches.every(match => match.status === 'NS')) {
    return [{ stage: 'fixtures', matches }];
  }

  const slots = Map.groupBy(matches, match => match.kickoff);
  return [...slots].flatMap(([kickoff, games]) => {
    if (now < kickoff + 40 * MINUTE || now >= kickoff + 70 * MINUTE) return [];
    if (!games.some(match => match.status === 'HT')
        || !games.every(match => match.status === 'HT' || AFTER_HALF_TIME.has(match.status))) return [];
    return [{ stage: 'half-time', slot: String(kickoff / 1000), matches: games }];
  });
}

function firstHalfMoments(events) {
  return (events || []).flatMap(event => {
    const { type, detail, player } = event;
    const minute = event.minute ?? event.elapsed;
    if (!Number.isInteger(Number(minute)) || minute < 1 || minute > 45 || !player) return [];
    const clock = event.extra ? `${minute}+${event.extra}′` : `${minute}′`;
    if (/red card|second yellow/i.test(detail || '') && /^card$/i.test(type || '')) {
      return [{ time: Number(minute) + Number(event.extra || 0), text: `${player} sent off ${clock}` }];
    }
    if (/^goal$/i.test(type || '') && !/missed|disallowed|cancelled/i.test(detail || '')) {
      const note = /own goal/i.test(detail || '') ? ' (og)' : /penalty/i.test(detail || '') ? ' (pen)' : '';
      return [{ time: Number(minute) + Number(event.extra || 0), text: `${player} ${clock}${note}` }];
    }
    return [];
  }).sort((a, b) => a.time - b.time).map(moment => moment.text);
}

async function halfTimeLine(match) {
  const detail = await matchCentre(`api/match?id=${encodeURIComponent(match.id)}&eventsOnly=1`).catch(() => null);
  const home = detail?.fixture?.halftimeHome ?? match.halftimeHome
    ?? (match.status === 'HT' ? match.homeGoals : null);
  const away = detail?.fixture?.halftimeAway ?? match.halftimeAway
    ?? (match.status === 'HT' ? match.awayGoals : null);
  if (!scored(home, away)) return null;

  const moments = firstHalfMoments(detail?.events?.length ? detail.events : match.events);
  const score = `${match.home} ${home}–${away} ${match.away}`;
  return moments.length ? `${score}\n${moments.join(', ')}` : score;
}

function resultLine(match) {
  const score = `${match.home} ${match.homeGoals}–${match.awayGoals} ${match.away}`;
  if (match.status === 'PEN') {
    return scored(match.penaltyHome, match.penaltyAway)
      ? `${score} (${match.penaltyHome}–${match.penaltyAway} on penalties)`
      : `${score} (decided on penalties)`;
  }
  return match.status === 'AET' ? `${score} (after extra time)` : score;
}

async function formatPost(batch, date) {
  const labels = { fixtures: 'FIXTURES', 'half-time': 'HALF-TIME', 'full-time': 'FULL-TIME RESULTS' };
  const title = `⚽ ${batch.coverage.name.toUpperCase()} | ${labels[batch.stage]}`;
  const lines = batch.stage === 'half-time'
    ? await Promise.all(batch.matches.map(halfTimeLine))
    : batch.matches.map(match => batch.stage === 'fixtures'
      ? `${londonTime.format(match.kickoff)} UK · ${match.home} v ${match.away}`
      : resultLine(match));

  if (lines.some(line => line === null)) return null;
  const question = batch.stage === 'fixtures' ? 'Which game are you watching?'
    : batch.stage === 'half-time' ? 'What stood out in the first half?' : 'Which result surprised you most?';
  const day = matchDate.format(new Date(`${date}T12:00:00Z`));
  const predictionPreview = batch.stage === 'fixtures' && [39, 2].includes(batch.coverage.id);
  const facebookText = predictionPreview ? [
    '⚽ WHO YOU GOT?',
    `${batch.coverage.name} fixtures | ${day}`,
    lines.join('\n\n'),
    'Who wins? Drop your score predictions in the comments. Include the fixture with your prediction.',
    `${SITE}fixtures.html`,
    'FT91 | Football Talk',
  ].join('\n\n') : null;
  return {
    title,
    lines,
    facebookText,
    text: [title, day, lines.join('\n\n'), question, `${SITE}fixtures.html`, 'Football Talk | Where fans have their say.'].join('\n\n'),
  };
}

function coveredMatches(data) {
  const competitions = COMPETITIONS.map(coverage => ({
    coverage,
    fixtures: data.leagues.filter(group => (data.provider === 'FotMob' || Number(group.id) === coverage.id)
      && coverage.feedName.test(group.name)
      && (!coverage.country || group.country === coverage.country)).flatMap(group => group.fixtures),
  }));
  const allMatches = data.leagues.flatMap(group => group.fixtures);
  const teams = ENGLAND_TEAMS.map(coverage => {
    const teamId = data.provider === 'FotMob' ? coverage.fotmobId : coverage.apiFootballId;
    return {
      coverage,
      fixtures: allMatches.filter(match => Number(match.homeId) === teamId || Number(match.awayId) === teamId),
    };
  });
  return [...competitions, ...teams];
}

async function availableBatches(now = new Date()) {
  const dates = matchDates(now);
  const results = await Promise.allSettled(dates.map(async date => {
    const data = await matchCentre(`api/fixtures?date=${date}`);
    if (data.date !== date || !Array.isArray(data.leagues)) throw new Error('Invalid Match Centre fixture response');
    return coveredMatches(data).flatMap(({ coverage, fixtures }) =>
      fixtureBatches(fixtures, now.getTime()).map(batch => ({
        ...batch,
        date,
        coverage,
        // Champions League keeps its original keys so earlier posts still count.
        key: [date, coverage.key, batch.stage, batch.slot].filter(Boolean).join(':'),
      }))
    );
  }));
  return results.flatMap((result, index) => {
    if (result.status === 'fulfilled') return result.value;
    console.warn('Match Centre feed unavailable for Page updates', { date: dates[index], message: result.reason?.message });
    return [];
  });
}

module.exports = { availableBatches, coveredMatches, fixtureBatches, formatPost, matchDates };
