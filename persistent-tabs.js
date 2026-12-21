(() => {
  const MAIN_LINKS = [
    ['Meet the Founder', 'meet-the-founder.html'],
    ['Home', './'],
    ['Match Centre', 'match-centre.html'],
    ['Tables & Stats', 'tables-stats.html'],
    ['In the News', 'news.html'],
    ['Grassroots', '/grassroots/?v=20261221ogs'],
    ['Weekend Recap', 'weekend-recap.html'],
    ['Ref Watch', 'ref-watch.html'],
    ['Shop', 'shop.html'],
    ['More', 'more.html']
  ];

  function currentKey() {
    const path = (location.pathname.split('/').pop() || '').toLowerCase();
    const params = new URLSearchParams(location.search);
    const view = (params.get('view') || '').toLowerCase();
    if (!path || path === 'index.html') return './';
    if (path === 'section.html' && view === 'transfers') return 'news.html';
    if (path === 'football-talk-story.html' || path === 'transfer-story.html' || path === 'football-talk-archive.html' || /^football-talk-(analysis|opinion)-/.test(path) || path === 'fan-voice.html') return 'news.html';
    if (path === 'section.html' && view === 'stats') return 'tables-stats.html';
    if (path === 'section.html' && ['latest', 'debate'].includes(view)) return 'news.html';
    if (path === 'section.html' && view === 'matchday') return 'match-centre.html';
    if (['match.html', 'match-centre.html', 'fixtures.html', 'results.html', 'lineups.html', 'cups.html', 'european.html'].includes(path)) return 'match-centre.html';
    if (['tables.html', 'tables-stats.html', 'top-scorers.html'].includes(path) || location.pathname.includes('/api/stats-zone') || location.pathname.includes('/api/top-scorers')) return 'tables-stats.html';
    if (path === 'business-directory.html') return 'more.html';
    if (path === 'football-talk-club.html') return 'more.html';
    if (['members.html', 'account.html'].includes(path) || path.startsWith('members-')) return 'more.html';
    if (['more.html', 'super-six.html', 'quiz.html', 'tv-guide.html', 'advertise.html', 'social-channels.html', 'directory.html', 'highlights.html'].includes(path)) return 'more.html';
    return path || 'index.html';
  }

  function addTools(womensTabs, key) {
    const existing = document.querySelector('.section-tools');
    if (existing) existing.remove();
    const match = key === 'match-centre.html';
    const stats = key === 'tables-stats.html';
    if (!match && !stats) return;
    const bar = document.createElement('nav');
    bar.className = 'section-tools';
    bar.setAttribute('aria-label', match ? 'Match Centre tools' : 'Tables and stats tools');
    const label = document.createElement('span');
    label.className = 'section-tools-label';
    label.textContent = match ? 'MATCH HUB' : 'STATS HUB';
    bar.appendChild(label);
    const items = match
      ? [['TODAY', 'match-centre.html'], ['Fixtures & Results', 'fixtures.html'], ['Lineups', 'lineups.html'], ['Domestic Cups', 'cups.html'], ['Europe', 'european.html'], ['Predictions', 'members.html']]
      : [['Tables', 'tables.html'], ['Stats Zone', '/api/stats-zone'], ['Top Scorers', '/api/stats-zone?main=leaders&stat=goals'], ['Form & Results', '/api/stats-zone?main=form']];
    const path = (location.pathname.split('/').pop() || '').toLowerCase();
    const params = new URLSearchParams(location.search);
    const main = params.get('main') || '';
    const stat = params.get('stat') || '';
    items.forEach(([text, href]) => {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = text;
      const target = (href.split('?')[0].split('/').pop() || '').toLowerCase();
      const active = match
        ? path === target || (path === 'match.html' && text === 'TODAY')
        : text === 'Tables'
          ? path === 'tables.html'
          : text === 'Form & Results'
            ? main === 'form'
            : text === 'Top Scorers'
              ? main === 'leaders' && stat === 'goals'
              : location.pathname.includes('/api/stats-zone') && !main && !stat;
      if (active) { link.classList.add('context-active'); link.setAttribute('aria-current', 'page'); }
      bar.appendChild(link);
    });
    womensTabs.insertAdjacentElement('afterend', bar);
  }

  function addStyles() {
    if (document.getElementById('ft-persistent-tabs-style')) return;
    const style = document.createElement('style');
    style.id = 'ft-persistent-tabs-style';
    style.textContent = `
      .ft-persistent-tabs{position:sticky!important;top:var(--ft-tabs-top,76px)!important;z-index:175!important;display:grid!important;grid-template-columns:repeat(${MAIN_LINKS.length},minmax(0,1fr))!important;padding:0 10px!important;background:#0b0b0e!important;border-bottom:1px solid #2b2b31!important}
      .ft-persistent-tabs a{position:relative!important;display:flex!important;align-items:center!important;justify-content:center!important;color:#fff!important;padding:14px 8px 16px!important;font-size:12px!important;font-weight:900!important;text-decoration:none!important;white-space:nowrap!important}
      .ft-persistent-tabs a.active-tab{background:#f7c600!important;color:#111!important;border-radius:6px 6px 0 0;box-shadow:inset 0 -4px 0 #111!important}
      .ft-persistent-tabs a.active-tab:after{content:'';position:absolute;left:10px;right:10px;bottom:0;height:5px;background:#f7c600}
      .section-tools{display:flex!important;gap:8px!important;overflow-x:auto!important;padding:9px 12px!important;background:#fff!important;border-bottom:1px solid #d7d7db!important;position:sticky!important;top:calc(var(--ft-tabs-top,76px) + 47px)!important;z-index:173!important}
      .section-tools a{flex:0 0 auto!important;padding:9px 13px!important;border-radius:999px!important;background:#111!important;color:#fff!important;font-size:12px!important;font-weight:900!important;text-decoration:none!important;white-space:nowrap!important}
      .section-tools a.context-active{background:#f7c600!important;color:#111!important}
      .section-tools-label{display:flex!important;align-items:center!important;font-size:11px!important;font-weight:1000!important;letter-spacing:.08em!important}
      @media(max-width:900px){
        .ft-persistent-tabs{grid-template-columns:none!important;grid-auto-flow:column!important;grid-auto-columns:max-content!important;justify-content:start!important;overflow-x:auto!important;padding:0 8px!important}
        .ft-persistent-tabs a{min-width:92px!important;padding:11px 12px 13px!important;font-size:11px!important}
        .section-tools{top:calc(var(--ft-tabs-top,66px) + 37px)!important;padding:8px 10px!important}
      }
    `;
    document.head.appendChild(style);
  }

  function build() {
    const header = document.querySelector('.site-header,.section-page-brand,header.top,.top');
    if (!header) return;
    let mainTabs = document.querySelector('.quick-nav,.ft-persistent-tabs');
    if (!mainTabs) {
      mainTabs = document.createElement('nav');
      mainTabs.className = 'ft-persistent-tabs';
      header.insertAdjacentElement('afterend', mainTabs);
    }
    mainTabs.className = 'ft-persistent-tabs';
    mainTabs.setAttribute('aria-label', 'Football Talk main sections');
    mainTabs.replaceChildren();
    const mainKey = currentKey();
    MAIN_LINKS.forEach(([label, href]) => {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = label;
      if (href.toLowerCase() === mainKey.toLowerCase()) {
        link.classList.add('active-tab');
        link.setAttribute('aria-current', 'page');
      }
      mainTabs.appendChild(link);
    });

    document.querySelectorAll('.ft-womens-tabs').forEach(el => el.remove());
    addStyles();
    const setOffset = () => document.documentElement.style.setProperty('--ft-tabs-top', `${Math.ceil(header.getBoundingClientRect().height)}px`);
    setOffset();
    window.addEventListener('resize', setOffset, { passive: true });
    addTools(mainTabs, mainKey);
    const selected = mainTabs.querySelector('[aria-current="page"]');
    if (selected && mainTabs.scrollWidth > mainTabs.clientWidth) {
      const tab = selected.getBoundingClientRect(), bar = mainTabs.getBoundingClientRect();
      if (tab.left < bar.left || tab.right > bar.right) mainTabs.scrollLeft += tab.left - bar.left - 10;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build, { once: true });
  else build();
})();
