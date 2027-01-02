(() => {
  // Premier League, verified 2 January 2027:
  // https://www.premierleague.com/en/news/4508636/january-2027-transfer-window-all-you-need-to-know/
  const OPENS = Date.parse('2027-01-01T00:00:00Z');
  const DEADLINE = Date.parse('2027-02-01T23:00:00Z');
  const HIDE_AFTER = DEADLINE + 24 * 60 * 60 * 1000;
  if (window.__FT_TRANSFER_COUNTDOWN__ || Date.now() < OPENS || Date.now() >= HIDE_AFTER) return;
  window.__FT_TRANSFER_COUNTDOWN__ = true;

  function mount() {
    if (document.getElementById('ft-transfer-countdown')) return;
    const bar = document.createElement('section');
    bar.id = 'ft-transfer-countdown';
    bar.setAttribute('aria-label', 'January transfer window countdown');
    bar.innerHTML = `
      <div class="ft-transfer-ticker-inner">
        <div class="ft-transfer-ticker-heading">
          <strong><span class="ft-transfer-live-dot" aria-hidden="true"></span>JANUARY TRANSFER WINDOW</strong>
          <span class="ft-transfer-deadline">Premier League deadline · <time datetime="2027-02-01T23:00:00Z">1 Feb, 11pm GMT</time></span>
        </div>
        <div class="ft-transfer-clock" role="timer" aria-live="off" aria-label="Time remaining until the transfer deadline">
          <span><b data-transfer-unit="days">00</b><small>DAYS</small></span>
          <span><b data-transfer-unit="hours">00</b><small>HRS</small></span>
          <span><b data-transfer-unit="minutes">00</b><small>MINS</small></span>
          <span><b data-transfer-unit="seconds">00</b><small>SECS</small></span>
        </div>
        <a class="ft-transfer-ticker-link" href="/section.html?view=transfers">TRANSFER CENTRE <span aria-hidden="true">→</span></a>
      </div>`;

    const style = document.createElement('style');
    style.id = 'ft-transfer-countdown-style';
    style.textContent = `
      #ft-transfer-countdown{box-sizing:border-box;width:100%;background:#111114;color:#fff;border-bottom:2px solid #f7c600;font-family:Inter,Arial,sans-serif}
      #ft-transfer-countdown *{box-sizing:border-box}
      #ft-transfer-countdown .ft-transfer-ticker-inner{display:flex;align-items:center;justify-content:space-between;gap:18px;width:100%;padding:10px clamp(12px,3vw,42px)}
      #ft-transfer-countdown .ft-transfer-ticker-heading{display:flex;flex-direction:column;gap:5px;min-width:0}
      #ft-transfer-countdown .ft-transfer-ticker-heading strong{display:flex;align-items:center;gap:8px;color:#f7c600;font-size:12px;font-weight:900;letter-spacing:.07em;line-height:1.3}
      #ft-transfer-countdown .ft-transfer-live-dot{width:7px;height:7px;flex:0 0 7px;background:#f7c600;border-radius:50%;box-shadow:0 0 0 3px #f7c60022}
      #ft-transfer-countdown .ft-transfer-deadline{font-size:11px;line-height:1.4;color:#d2d2d8}
      #ft-transfer-countdown .ft-transfer-clock{display:flex;align-items:center;gap:9px;flex-shrink:0}
      #ft-transfer-countdown .ft-transfer-clock>span{display:flex;align-items:baseline;gap:4px;white-space:nowrap}
      #ft-transfer-countdown .ft-transfer-clock b{color:#f7c600;font-size:25px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums;min-width:2ch;text-align:center}
      #ft-transfer-countdown .ft-transfer-clock small{color:#d2d2d8;font-size:9px;font-weight:800;letter-spacing:.04em}
      #ft-transfer-countdown .ft-transfer-ticker-link{flex-shrink:0;color:#111!important;background:#f7c600;text-decoration:none!important;font-size:10px;font-weight:900;letter-spacing:.03em;border-radius:5px;padding:10px 12px;line-height:1.4}
      #ft-transfer-countdown .ft-transfer-ticker-link:hover{background:#ffe263}
      #ft-transfer-countdown .ft-transfer-ticker-link:focus-visible{outline:2px solid #fff;outline-offset:3px}
      #ft-transfer-countdown .ft-transfer-clock.ft-transfer-closed{font-size:15px;font-weight:900;color:#f7c600}
      @media(max-width:900px){
        #ft-transfer-countdown .ft-transfer-ticker-inner{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 8px;padding:10px 12px}
        #ft-transfer-countdown .ft-transfer-ticker-heading{grid-column:1/-1;gap:4px}
        #ft-transfer-countdown .ft-transfer-ticker-heading strong{font-size:11px}
        #ft-transfer-countdown .ft-transfer-deadline{font-size:10px}
        #ft-transfer-countdown .ft-transfer-clock{gap:9px;justify-content:flex-start}
        #ft-transfer-countdown .ft-transfer-clock>span{flex-direction:column;align-items:center;gap:4px}
        #ft-transfer-countdown .ft-transfer-clock b{font-size:22px}
        #ft-transfer-countdown .ft-transfer-clock small{font-size:8px}
        #ft-transfer-countdown .ft-transfer-ticker-link{font-size:9px;padding:9px 10px}
      }
      @media(max-width:340px){#ft-transfer-countdown .ft-transfer-ticker-link{font-size:8px;padding:9px 7px}#ft-transfer-countdown .ft-transfer-clock{gap:6px}}
    `;
    document.head.appendChild(style);
    const controls = document.querySelector('.ft-page-controls');
    if (controls) controls.insertAdjacentElement('afterend', bar);
    else document.body.prepend(bar);

    const clock = bar.querySelector('.ft-transfer-clock');
    const units = Object.fromEntries([...bar.querySelectorAll('[data-transfer-unit]')].map(node => [node.dataset.transferUnit, node]));
    let interval;
    let closed = false;
    function update() {
      const now = Date.now();
      if (now < OPENS || now >= HIDE_AFTER) {
        bar.remove();
        style.remove();
        clearInterval(interval);
        document.removeEventListener('visibilitychange', update);
        window.removeEventListener('pageshow', update);
        return;
      }
      if (now >= DEADLINE) {
        if (!closed) {
          closed = true;
          clock.classList.add('ft-transfer-closed');
          clock.textContent = 'WINDOW CLOSED';
          clock.setAttribute('aria-label', 'The January Premier League transfer window has closed');
        }
        return;
      }
      // Calculate from the absolute deadline each tick, avoiding timer drift.
      const remaining = Math.ceil((DEADLINE - now) / 1000);
      const values = {days: Math.floor(remaining / 86400), hours: Math.floor(remaining / 3600) % 24, minutes: Math.floor(remaining / 60) % 60, seconds: remaining % 60};
      for (const [unit, value] of Object.entries(values)) units[unit].textContent = String(value).padStart(2, '0');
      clock.setAttribute('aria-label', `${values.days} days, ${values.hours} hours, ${values.minutes} minutes and ${values.seconds} seconds until the Premier League transfer deadline`);
    }
    update();
    if (bar.isConnected) interval = setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pageshow', update);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
