(async function () {
  const me = await requireSession('student');
  renderTopbar(me, 'elections');
  const app = $('#app');

  let list;
  try {
    list = await api.get('/api/elections');
  } catch (ex) {
    app.innerHTML = errorState(ex);
    return;
  }

  const open = list.filter((e) => e.phase === 'open');
  const upcoming = list.filter((e) => e.phase === 'scheduled');
  const closed = list.filter((e) => e.phase === 'closed');
  const pending = open.filter((e) => !e.hasVoted).length;

  const card = (e) => {
    let action = '';
    if (e.phase === 'open' && !e.hasVoted) action = `<a class="btn btn-gold" href="/election?id=${e.id}">Vote now</a>`;
    else if (e.phase === 'open') action = `<a class="btn btn-outline" href="/election?id=${e.id}">View ballot &amp; turnout</a>`;
    else if (e.phase === 'scheduled') action = `<a class="btn btn-outline" href="/election?id=${e.id}">See candidates</a>`;
    else if (e.phase === 'closed') action = `<a class="btn btn-primary" href="/results?id=${e.id}">View results</a>`;
    const timing = e.phase === 'open' ? `Closes ${relativeTime(e.endsAt)} (${fmtDate(e.endsAt)})`
      : e.phase === 'scheduled' ? `Opens ${relativeTime(e.startsAt)} (${fmtDate(e.startsAt)})`
      : `Closed ${fmtDate(e.endsAt)}`;
    return `
      <article class="card election-card">
        <div class="row">${phaseBadge(e.phase)}${e.hasVoted ? '<span class="badge badge-voted">&#10003; You voted</span>' : ''}</div>
        <h3>${esc(e.title)}</h3>
        <p class="small muted">${esc(e.description || '')}</p>
        <div class="meta">${esc(timing)}</div>
        ${e.hasVoted ? `<div class="meta">Receipt: <code>${esc(e.receiptCode)}</code></div>` : ''}
        <div class="actions">${action}</div>
      </article>`;
  };

  const section = (title, items, emptyText) => `
    <section class="stack">
      <h2>${title} <span class="muted small">(${items.length})</span></h2>
      ${items.length ? `<div class="grid grid-3">${items.map(card).join('')}</div>` : `<div class="card">${emptyState('&#128197;', 'Nothing here', emptyText)}</div>`}
    </section>`;

  app.innerHTML = `
    ${qs('welcome') ? '<div class="notice notice-ok">Your account is ready. Elections you are eligible for are listed below.</div><br>' : ''}
    <div class="page-head">
      <div>
        <h1>Hello, ${esc(me.fullName.split(' ')[0])}</h1>
        <p class="muted">${esc(me.department || '')} &middot; Year ${esc(me.yearOfStudy)} &middot; ${esc(me.studentGroup || '')}</p>
      </div>
      ${pending ? `<div class="notice notice-warn">You have <strong>${pending}</strong> open election${pending > 1 ? 's' : ''} waiting for your vote.</div>` : ''}
    </div>
    <div class="stack">
      ${section('Voting open', open, 'There are no elections open for you right now.')}
      ${section('Upcoming', upcoming, 'No upcoming elections are scheduled for you.')}
      ${section('Past elections', closed, 'Results of past elections you were eligible for will appear here.')}
    </div>`;
})();
