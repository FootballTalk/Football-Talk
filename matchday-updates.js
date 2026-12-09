(() => {
  const section = document.querySelector('[data-matchday-updates]');
  if (!section) return;

  const list = section.querySelector('[data-matchday-list]');
  const status = section.querySelector('[data-matchday-status]');
  const compact = section.dataset.matchdayUpdates === 'links';
  const stages = { fixtures: 'Fixtures', 'half-time': 'Half-time', 'full-time': 'Full-time results' };
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short',
  });
  let previous;
  let loading = false;
  let initialAnchor = !compact && location.hash.slice(1);

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function updateId(update) {
    return `matchday-${update.update_key.replaceAll(':', '-')}`;
  }

  function updateDate(update) {
    return dateFormat.format(new Date(`${update.match_date}T12:00:00Z`));
  }

  function headline(update) {
    return `${update.competition} · ${stages[update.stage]}`;
  }

  function newsLink(update) {
    const item = element('li', 'ft-matchday-link');
    const link = element('a', '', headline(update));
    link.href = `/match-centre.html#${updateId(update)}`;
    const date = element('time', 'ft-matchday-date', updateDate(update));
    date.dateTime = update.match_date;
    item.append(link, date);
    return item;
  }

  function matchdayCard(update, open) {
    const card = element('details', 'ft-matchday-card');
    card.id = updateId(update);
    card.open = open;
    const header = element('summary', '');
    const badge = element('span', 'ft-matchday-stage', stages[update.stage]);
    badge.dataset.stage = update.stage;
    const date = element('time', 'ft-matchday-date', updateDate(update));
    date.dateTime = update.match_date;
    header.append(badge, element('strong', 'ft-matchday-competition', update.competition), date);
    const scores = element('ul', 'ft-matchday-scores');
    for (const line of update.lines) {
      const [score, ...moments] = String(line).split('\n');
      const item = element('li', '');
      item.append(element('strong', '', score));
      if (moments.length) item.append(element('span', 'ft-matchday-moments', moments.join(' ')));
      scores.append(item);
    }
    card.append(header, scores);
    return card;
  }

  function render(updates) {
    const signature = JSON.stringify(updates);
    if (signature === previous) return;
    const firstRender = previous === undefined;
    previous = signature;
    const open = new Set([...list.querySelectorAll('details[open]')].map(node => node.id));
    if (updates[0] && (firstRender || !document.getElementById(updateId(updates[0])))) {
      open.add(updateId(updates[0]));
    }
    if (initialAnchor) open.add(initialAnchor);

    const items = compact
      ? updates.slice(0, 3).map(newsLink)
      : updates.map(update => matchdayCard(update, open.has(updateId(update))));
    list.replaceChildren(...items);
    status.hidden = updates.length > 0 || compact;
    status.textContent = 'No matchday updates in the last two days.';
    if (initialAnchor) {
      document.getElementById(initialAnchor)?.scrollIntoView({ block: 'start' });
      initialAnchor = '';
    }
  }

  async function load() {
    if (loading || document.visibilityState === 'hidden') return;
    loading = true;
    try {
      const response = await fetch('/api/matchday-updates', { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error('Matchday updates unavailable');
      const data = await response.json();
      render(data.updates.filter(update => Object.hasOwn(stages, update.stage)));
    } catch {
      if (previous === undefined) {
        status.hidden = false;
        status.textContent = 'Matchday updates are temporarily unavailable.';
      }
    } finally {
      loading = false;
    }
  }

  load();
  setInterval(load, 60_000);
  document.addEventListener('visibilitychange', load);
})();
