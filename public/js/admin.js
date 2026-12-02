(async function () {
  const me = await requireSession('admin');
  renderTopbar(me, 'dashboard');
  const app = $('#app');

  async function load() {
    try {
      const [overview, elections, audit] = await Promise.all([
        api.get('/api/admin/overview'), api.get('/api/admin/elections'), api.get('/api/admin/audit'),
      ]);
      render(overview, elections, audit);
    } catch (ex) {
      app.innerHTML = errorState(ex);
    }
  }

  function render(o, elections, audit) {
    const rows = elections.map((e) => {
      const turnout = e.eligibleVoters ? Math.round((e.ballots / e.eligibleVoters) * 1000) / 10 : 0;
      return `<tr>
        <td><strong>${esc(e.title)}</strong><div class="small muted">${e.positions} position${e.positions === 1 ? '' : 's'}</div></td>
        <td>${phaseBadge(e.phase)}</td>
        <td class="small">${esc(fmtDate(e.startsAt))}<br><span class="muted">to ${esc(fmtDate(e.endsAt))}</span></td>
        <td>${e.eligibleVoters}</td>
        <td>${e.phase === 'draft' ? '<span class="muted">-</span>' : `${e.ballots} <span class="muted small">(${turnout}%)</span>`}</td>
        <td><a class="btn btn-sm btn-outline" href="/admin-election?id=${e.id}">Manage</a></td>
      </tr>`;
    }).join('');

    app.innerHTML = `
      <div class="page-head">
        <div><h1>Election officer dashboard</h1><p class="muted">Create elections, define who can vote and publish results.</p></div>
        <button class="btn btn-gold" id="newBtn">+ New election</button>
      </div>
      <div class="grid grid-4">
        <div class="card stat"><div class="value">${o.students}</div><div class="label">Registered students</div></div>
        <div class="card stat"><div class="value">${o.elections.open}</div><div class="label">Open now</div></div>
        <div class="card stat"><div class="value">${o.elections.scheduled + o.elections.draft}</div><div class="label">Upcoming &amp; drafts</div></div>
        <div class="card stat"><div class="value">${o.ballotsCast}</div><div class="label">Ballots cast (all time)</div></div>
      </div><br>
      <section class="card">
        <div class="card-head"><h2>Elections</h2></div>
        ${elections.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Election</th><th>Status</th><th>Voting window</th><th>Eligible</th><th>Ballots</th><th></th></tr></thead>
          <tbody>${rows}</tbody></table></div>` : emptyState('&#128499;', 'No elections yet', 'Create your first election to get started.')}
      </section><br>
      <section class="card">
        <div class="card-head"><h2>Recent officer activity</h2><span class="small muted">Votes are never logged with voter identity</span></div>
        ${audit.length ? `<div class="table-wrap"><table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>${audit.slice(0, 12).map((a) => `<tr><td class="small">${esc(fmtDate(a.created_at))}</td><td>${esc(a.actor || 'Unknown')}</td><td><code>${esc(a.action)}</code></td><td class="small">${esc(a.details || '')}</td></tr>`).join('')}</tbody>
        </table></div>` : emptyState('&#128221;', 'No activity yet', 'Officer actions will appear here.')}
      </section>`;
    $('#newBtn').addEventListener('click', newElection);
  }

  function toLocalInput(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function newElection() {
    const start = new Date(Date.now() + 86400000); start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 2 * 86400000);
    const m = openModal({
      title: 'New election',
      body: `<form class="form" id="newForm" novalidate>
          <label>Title <input name="title" required maxlength="150" placeholder="e.g. Sports Council Elections 2027"></label>
          <label>Description <textarea name="description" maxlength="2000" placeholder="Who is this election for and what is being decided?"></textarea></label>
          <div class="form-row">
            <label>Voting opens <input type="datetime-local" name="startsAt" value="${toLocalInput(start)}" required></label>
            <label>Voting closes <input type="datetime-local" name="endsAt" value="${toLocalInput(end)}" required></label>
          </div>
          <div class="form-error hidden" id="newErr"></div>
        </form>
        <p class="small muted">The election is saved as a draft. You can add positions, candidates and eligibility rules before publishing.</p>`,
      actions: '<button class="btn btn-outline" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Create draft</button>',
    });
    m.el.addEventListener('click', async (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act === 'cancel') return m.close();
      if (act !== 'save') return;
      const data = Object.fromEntries(new FormData($('#newForm', m.el)));
      const err = $('#newErr', m.el);
      try {
        setBusy(e.target, true, 'Creating...');
        const payload = { ...data, startsAt: new Date(data.startsAt).toISOString(), endsAt: new Date(data.endsAt).toISOString() };
        const res = await api.post('/api/admin/elections', payload);
        window.location.href = `/admin-election?id=${res.id}`;
      } catch (ex) {
        err.textContent = ex.message.includes('Invalid time') ? 'Please enter valid dates.' : ex.message;
        err.classList.remove('hidden');
        setBusy(e.target, false);
      }
    });
  }

  load();
})();
