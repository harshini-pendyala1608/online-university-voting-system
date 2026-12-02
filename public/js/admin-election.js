(async function () {
  const me = await requireSession('admin');
  renderTopbar(me, 'dashboard');
  const app = $('#app');
  const id = Number(qs('id'));
  let election, stats, meta;
  let activeTab = qs('tab') || 'ballot';
  let charts = [];

  async function load() {
    try {
      [election, meta] = await Promise.all([api.get(`/api/admin/elections/${id}`), meta ? meta : api.get('/api/auth/meta')]);
      stats = election.phase === 'draft' ? null : await api.get(`/api/elections/${id}/stats`);
      render();
    } catch (ex) {
      app.innerHTML = errorState(ex);
    }
  }

  const isDraft = () => election.phase === 'draft';

  function toLocalInput(iso) {
    const d = new Date(iso); const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function actionsHtml() {
    const p = election.phase;
    if (p === 'draft') {
      return `<button class="btn btn-outline" data-act="edit">Edit details</button>
              <button class="btn btn-danger" data-act="delete">Delete draft</button>
              <button class="btn btn-gold" data-act="publish">Publish election</button>`;
    }
    if (p === 'scheduled' || p === 'open') return `<a class="btn btn-outline" href="/election?id=${id}">Preview ballot</a><button class="btn btn-danger" data-act="cancel">Cancel election</button>`;
    if (p === 'closed') return `<a class="btn btn-primary" href="/results?id=${id}">View results &amp; report</a>`;
    return '';
  }

  function ruleLabel(r) {
    const parts = [];
    if (r.department_name) parts.push(r.department_name);
    if (r.year_of_study) parts.push(`Year ${r.year_of_study}`);
    if (r.student_group) parts.push(r.student_group);
    return parts.join(' + ');
  }

  function ballotTab() {
    const positions = election.positions.map((p) => `
      <div class="pos-admin">
        <div class="card-head"><div><h3>${esc(p.title)}</h3><div class="small muted">${esc(p.description || '')}</div></div>
          ${isDraft() ? `<div class="row"><button class="btn btn-sm btn-outline" data-add-cand="${p.id}">+ Candidate</button><button class="btn btn-sm btn-danger" data-del-pos="${p.id}">Remove</button></div>` : ''}
        </div>
        ${p.candidates.length ? p.candidates.map((c) => `
          <div class="cand-line"><div class="avatar">${esc(initials(c.full_name))}</div>
            <div><strong>${esc(c.full_name)}</strong><div class="small muted">${esc(c.department || '')}${c.year_of_study ? ` &middot; Year ${esc(c.year_of_study)}` : ''}</div></div>
            <span class="spacer"></span>${isDraft() ? `<button class="btn btn-sm btn-danger" data-del-cand="${c.id}">Remove</button>` : ''}
          </div>`).join('') : '<p class="small muted">No candidates yet.</p>'}
      </div>`).join('');
    return `
      ${isDraft() ? '' : '<div class="notice notice-info">This election is published, so its ballot is locked. This protects voters from changes after they have seen the ballot.</div><br>'}
      <div class="stack">${positions || emptyState('&#128203;', 'No positions yet', 'Add the positions students will vote for.')}</div>
      ${isDraft() ? `<br><form class="card form" id="posForm" novalidate>
        <h3>Add a position</h3>
        <div class="form-row"><label>Title <input name="title" required maxlength="100" placeholder="e.g. Treasurer"></label>
        <label>Short description <input name="description" maxlength="255"></label></div>
        <div><button class="btn btn-primary" type="submit">Add position</button></div>
      </form>` : ''}`;
  }

  function eligibilityTab() {
    const rules = election.eligibility;
    const deptOpts = meta.departments.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
    return `
      <div class="card">
        <h3>Who can vote</h3>
        <p class="small muted">A student can vote if they match <strong>any</strong> rule below. With no rules, every active student is eligible.</p>
        <div>${rules.length ? rules.map((r) => `<span class="rule-chip">${esc(ruleLabel(r))}${isDraft() ? ` <button aria-label="Remove rule" data-del-rule="${r.id}">&times;</button>` : ''}</span>`).join('') : '<span class="rule-chip">All students</span>'}</div>
        ${stats ? `<p class="small">Currently eligible: <strong>${stats.eligibleVoters}</strong> students.</p>` : ''}
      </div>
      ${isDraft() ? `<br><form class="card form" id="ruleForm" novalidate>
        <h3>Add an eligibility rule</h3>
        <p class="small muted">Leave a field as "Any" to ignore it. Example: Department = CSE and Year = 4 means final-year CSE students.</p>
        <div class="form-row">
          <label>Department <select name="departmentId"><option value="">Any</option>${deptOpts}</select></label>
          <label>Year <select name="yearOfStudy"><option value="">Any</option>${[1, 2, 3, 4, 5].map((y) => `<option>${y}</option>`).join('')}</select></label>
          <label>Group <select name="studentGroup"><option value="">Any</option>${meta.studentGroups.map((g) => `<option>${esc(g)}</option>`).join('')}</select></label>
        </div>
        <div><button class="btn btn-primary" type="submit">Add rule</button></div>
      </form>` : ''}`;
  }

  function turnoutTab() {
    if (!stats) return `<div class="card">${emptyState('&#128202;', 'No turnout yet', 'Turnout statistics appear once the election is published.')}</div>`;
    return `
      <div class="grid grid-3">
        <div class="card stat"><div class="value">${stats.eligibleVoters}</div><div class="label">Eligible voters</div></div>
        <div class="card stat"><div class="value">${stats.votesCast}</div><div class="label">Ballots cast</div></div>
        <div class="card stat"><div class="value">${stats.turnoutPercent}%</div><div class="label">Turnout</div></div>
      </div><br>
      <div class="grid grid-2">
        <div class="card"><h3>Turnout by department</h3><div class="chart-box"><canvas id="deptChart"></canvas></div></div>
        <div class="card"><h3>Ballots per hour</h3>${stats.timeline.length ? '<div class="chart-box"><canvas id="timeChart"></canvas></div>' : emptyState('&#9203;', 'No ballots yet', 'The timeline fills in as students vote.')}</div>
      </div>
      <p class="small muted">Candidate vote counts are hidden from everyone, officers included, until voting closes.</p>`;
  }

  function render() {
    charts.forEach((c) => c.destroy()); charts = [];
    const tabs = [['ballot', 'Ballot setup'], ['eligibility', 'Eligibility'], ['turnout', 'Live turnout']];
    app.innerHTML = `
      <div class="page-head">
        <div>
          <a href="/admin" class="small">&larr; All elections</a>
          <h1>${esc(election.title)}</h1>
          <div class="row">${phaseBadge(election.phase)}<span class="muted small">${esc(fmtDate(election.startsAt))} to ${esc(fmtDate(election.endsAt))}</span></div>
        </div>
        <div class="row" id="headActions">${actionsHtml()}</div>
      </div>
      ${election.description ? `<p class="muted">${esc(election.description)}</p>` : ''}
      <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${k === activeTab ? 'active' : ''}">${l}</button>`).join('')}</div>
      <div id="tabBody">${activeTab === 'ballot' ? ballotTab() : activeTab === 'eligibility' ? eligibilityTab() : turnoutTab()}</div>`;
    bindForms();
    if (activeTab === 'turnout' && stats && window.Chart) drawCharts();
  }

  function drawCharts() {
    const navy = '#26386a', light = '#c9d1e6';
    charts.push(new Chart($('#deptChart'), {
      type: 'bar',
      data: { labels: stats.byDepartment.map((d) => d.department), datasets: [
        { label: 'Eligible', data: stats.byDepartment.map((d) => d.eligible), backgroundColor: light, borderRadius: 4 },
        { label: 'Voted', data: stats.byDepartment.map((d) => d.voted), backgroundColor: navy, borderRadius: 4 }] },
      options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    }));
    if (stats.timeline.length) {
      charts.push(new Chart($('#timeChart'), {
        type: 'line',
        data: { labels: stats.timeline.map((t) => t.hour.slice(5)), datasets: [{ label: 'Ballots', data: stats.timeline.map((t) => t.ballots), borderColor: '#c9a227', backgroundColor: 'rgba(201,162,39,0.15)', fill: true, tension: 0.3 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
      }));
    }
  }

  async function run(fn, successMsg) {
    try {
      await fn();
      if (successMsg) toast(successMsg, 'success');
      await load();
    } catch (ex) {
      toast(ex.message, 'error');
    }
  }

  function bindForms() {
    const posForm = $('#posForm');
    if (posForm) posForm.addEventListener('submit', (e) => {
      e.preventDefault();
      run(() => api.post(`/api/admin/elections/${id}/positions`, Object.fromEntries(new FormData(posForm))), 'Position added.');
    });
    const ruleForm = $('#ruleForm');
    if (ruleForm) ruleForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(ruleForm));
      run(() => api.post(`/api/admin/elections/${id}/eligibility`, {
        departmentId: d.departmentId || null, yearOfStudy: d.yearOfStudy || null, studentGroup: d.studentGroup || null,
      }), 'Rule added.');
    });
  }

  function candidateModal(positionId) {
    const m = openModal({
      title: 'Add candidate',
      body: `<form class="form" id="candForm" novalidate>
        <label>Full name <input name="fullName" required maxlength="100"></label>
        <div class="form-row">
          <label>Department <select name="department"><option value="">Not specified</option>${meta.departments.map((d) => `<option>${esc(d.name)}</option>`).join('')}</select></label>
          <label>Year <select name="yearOfStudy"><option value="">-</option>${[1, 2, 3, 4, 5].map((y) => `<option>${y}</option>`).join('')}</select></label>
        </div>
        <label>Manifesto <textarea name="manifesto" maxlength="2000" placeholder="What will this candidate do if elected?"></textarea></label>
        <div class="form-error hidden" id="candErr"></div></form>`,
      actions: '<button class="btn btn-outline" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Add candidate</button>',
    });
    m.el.addEventListener('click', async (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act === 'cancel') return m.close();
      if (act !== 'save') return;
      const d = Object.fromEntries(new FormData($('#candForm', m.el)));
      try {
        setBusy(e.target, true, 'Saving...');
        await api.post(`/api/admin/positions/${positionId}/candidates`, { ...d, yearOfStudy: d.yearOfStudy || null });
        m.close(); toast('Candidate added.', 'success'); load();
      } catch (ex) {
        const err = $('#candErr', m.el); err.textContent = ex.message; err.classList.remove('hidden'); setBusy(e.target, false);
      }
    });
  }

  function editModal() {
    const m = openModal({
      title: 'Edit election details',
      body: `<form class="form" id="editForm" novalidate>
        <label>Title <input name="title" required maxlength="150" value="${esc(election.title)}"></label>
        <label>Description <textarea name="description" maxlength="2000">${esc(election.description || '')}</textarea></label>
        <div class="form-row">
          <label>Voting opens <input type="datetime-local" name="startsAt" value="${toLocalInput(election.startsAt)}"></label>
          <label>Voting closes <input type="datetime-local" name="endsAt" value="${toLocalInput(election.endsAt)}"></label>
        </div><div class="form-error hidden" id="editErr"></div></form>`,
      actions: '<button class="btn btn-outline" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save changes</button>',
    });
    m.el.addEventListener('click', async (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act === 'cancel') return m.close();
      if (act !== 'save') return;
      const d = Object.fromEntries(new FormData($('#editForm', m.el)));
      try {
        await api.put(`/api/admin/elections/${id}`, { ...d, startsAt: new Date(d.startsAt).toISOString(), endsAt: new Date(d.endsAt).toISOString() });
        m.close(); toast('Details saved.', 'success'); load();
      } catch (ex) {
        const err = $('#editErr', m.el); err.textContent = ex.message.includes('Invalid time') ? 'Please enter valid dates.' : ex.message; err.classList.remove('hidden');
      }
    });
  }

  app.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.dataset.tab) { activeTab = t.dataset.tab; render(); return; }
    if (t.dataset.addCand) return candidateModal(Number(t.dataset.addCand));
    if (t.dataset.delPos && await confirmDialog({ title: 'Remove position?', message: 'The position and its candidates will be removed from this draft.', confirmLabel: 'Remove', danger: true })) {
      return run(() => api.del(`/api/admin/positions/${t.dataset.delPos}`), 'Position removed.');
    }
    if (t.dataset.delCand && await confirmDialog({ title: 'Remove candidate?', message: 'This candidate will be removed from the ballot.', confirmLabel: 'Remove', danger: true })) {
      return run(() => api.del(`/api/admin/candidates/${t.dataset.delCand}`), 'Candidate removed.');
    }
    if (t.dataset.delRule) return run(() => api.del(`/api/admin/eligibility/${t.dataset.delRule}`), 'Rule removed.');
    const act = t.dataset.act;
    if (act === 'edit') return editModal();
    if (act === 'publish' && await confirmDialog({ title: 'Publish this election?', message: 'Students will see it immediately, and the ballot, dates and eligibility rules will be locked.', confirmLabel: 'Publish' })) {
      return run(() => api.post(`/api/admin/elections/${id}/publish`), 'Election published.');
    }
    if (act === 'cancel' && await confirmDialog({ title: 'Cancel this election?', message: 'Voting stops and no results will be published. This cannot be undone.', confirmLabel: 'Cancel election', danger: true })) {
      return run(() => api.post(`/api/admin/elections/${id}/cancel`), 'Election cancelled.');
    }
    if (act === 'delete' && await confirmDialog({ title: 'Delete this draft?', message: 'The draft and everything in it will be deleted.', confirmLabel: 'Delete', danger: true })) {
      try { await api.del(`/api/admin/elections/${id}`); window.location.href = '/admin'; } catch (ex) { toast(ex.message, 'error'); }
    }
  });

  load();
})();
