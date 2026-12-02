(async function () {
  const me = await requireSession();
  renderTopbar(me, me.role === 'admin' ? 'dashboard' : 'elections');
  const app = $('#app');
  const id = Number(qs('id'));
  if (!id) { app.innerHTML = errorState({ message: 'No election selected.' }); return; }

  let election, stats;
  try {
    [election, stats] = await Promise.all([api.get(`/api/elections/${id}`), api.get(`/api/elections/${id}/stats`)]);
  } catch (ex) {
    app.innerHTML = errorState(ex);
    return;
  }

  const selections = {};
  const canVote = me.role === 'student' && election.phase === 'open' && !election.ballot;

  function header() {
    let timing = '';
    if (election.phase === 'open') timing = `Voting closes ${relativeTime(election.endsAt)} &middot; ${esc(fmtDate(election.endsAt))}`;
    else if (election.phase === 'scheduled') timing = `Voting opens ${relativeTime(election.startsAt)} &middot; ${esc(fmtDate(election.startsAt))}`;
    else timing = `${esc(fmtDate(election.startsAt))} to ${esc(fmtDate(election.endsAt))}`;
    return `
      <div class="page-head">
        <div>
          <a href="${me.role === 'admin' ? '/admin' : '/student'}" class="small">&larr; Back</a>
          <h1>${esc(election.title)}</h1>
          <div class="row">${phaseBadge(election.phase)}<span class="muted small">${timing}</span></div>
        </div>
        ${election.phase === 'closed' ? `<a class="btn btn-primary" href="/results?id=${id}">View results</a>` : ''}
      </div>
      ${election.description ? `<p class="muted">${esc(election.description)}</p>` : ''}`;
  }

  function turnoutCard() {
    return `
      <div class="card">
        <div class="card-head"><h3>Live turnout</h3><span class="muted small">${stats.votesCast} of ${stats.eligibleVoters} eligible students</span></div>
        <div class="progress" aria-label="Turnout"><span data-w="${stats.turnoutPercent}"></span></div>
        <p class="small muted">${stats.turnoutPercent}% have voted. Candidate vote counts stay hidden until voting closes.</p>
      </div>`;
  }

  function statusNotice() {
    if (election.ballot) {
      return `<div class="receipt"><strong>Your vote has been recorded.</strong>
        <p class="small">Cast on ${esc(fmtDate(election.ballot.castAt))}. Keep this receipt code as proof that you voted. It does not reveal your choices.</p>
        <code>${esc(election.ballot.receiptCode)}</code></div>`;
    }
    if (election.phase === 'scheduled') return '<div class="notice notice-info">Voting has not started yet. You can read the candidate profiles now.</div>';
    if (election.phase === 'closed') return '<div class="notice notice-info">Voting has closed. You did not vote in this election.</div>';
    if (me.role === 'admin') return '<div class="notice notice-info">You are viewing this ballot as an election officer. Officers cannot vote.</div>';
    return '<div class="notice notice-info">Choose one candidate for each position, then review and submit. <strong>You cannot change your vote after submitting.</strong></div>';
  }

  function candidateCard(pos, c) {
    const selected = selections[pos.id] === c.id;
    return `
      <div class="candidate ${selected ? 'selected' : ''} ${canVote ? '' : 'readonly'}" data-pos="${pos.id}" data-cand="${c.id}" ${canVote ? 'tabindex="0" role="radio" aria-checked="' + selected + '"' : ''}>
        <div class="row"><div class="avatar">${esc(initials(c.full_name))}</div>
          <div><div class="name">${esc(c.full_name)}</div><div class="small muted">${esc(c.department || '')}${c.year_of_study ? ` &middot; Year ${esc(c.year_of_study)}` : ''}</div></div>
        </div>
        <button type="button" class="link-btn small" data-profile="${c.id}">Read manifesto</button>
      </div>`;
  }

  function ballotHtml() {
    return election.positions.map((pos) => `
      <section class="position-block">
        <h2>${esc(pos.title)}</h2>
        ${pos.description ? `<p class="small muted">${esc(pos.description)}</p>` : ''}
        <div class="candidate-grid" role="radiogroup" aria-label="${esc(pos.title)}">${pos.candidates.map((c) => candidateCard(pos, c)).join('')}</div>
      </section>`).join('');
  }

  function submitBar() {
    if (!canVote) return '';
    const done = election.positions.filter((p) => selections[p.id]).length;
    return `
      <div class="sticky-submit"><div class="row">
        <span><strong>${done}</strong> of ${election.positions.length} positions chosen</span><span class="spacer"></span>
        <button class="btn btn-gold" id="reviewBtn" ${done === election.positions.length ? '' : 'disabled'}>Review &amp; submit vote</button>
      </div></div>`;
  }

  function render() {
    app.innerHTML = `${header()}<div class="grid grid-2">${turnoutCard()}<div>${statusNotice()}</div></div><br>
      <div id="ballot">${ballotHtml()}</div>${submitBar()}`;
    applyWidths(app);
  }

  function findCandidate(cid) {
    for (const p of election.positions) {
      const c = p.candidates.find((x) => x.id === cid);
      if (c) return c;
    }
    return null;
  }

  app.addEventListener('click', (e) => {
    const profileBtn = e.target.closest('[data-profile]');
    if (profileBtn) {
      e.stopPropagation();
      const c = findCandidate(Number(profileBtn.dataset.profile));
      openModal({
        title: c.full_name,
        body: `<div class="row"><div class="avatar">${esc(initials(c.full_name))}</div><div class="muted small">${esc(c.department || '')}${c.year_of_study ? ` &middot; Year ${esc(c.year_of_study)}` : ''}</div></div><br>
               <h3>Manifesto</h3><p>${esc(c.manifesto || 'No manifesto provided.')}</p>`,
      });
      return;
    }
    const cardEl = e.target.closest('.candidate');
    if (cardEl && canVote) {
      selections[Number(cardEl.dataset.pos)] = Number(cardEl.dataset.cand);
      render();
      return;
    }
    if (e.target.id === 'reviewBtn') review();
  });

  app.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('candidate')) {
      e.preventDefault();
      e.target.click();
    }
  });

  function review() {
    const rows = election.positions.map((p) => `<tr><td>${esc(p.title)}</td><td><strong>${esc(findCandidate(selections[p.id]).full_name)}</strong></td></tr>`).join('');
    const m = openModal({
      title: 'Review your vote',
      body: `<table><thead><tr><th>Position</th><th>Your choice</th></tr></thead><tbody>${rows}</tbody></table>
             <br><div class="notice notice-warn">Once submitted, your vote is final and cannot be changed.</div>
             <div class="form-error hidden" id="voteError"></div>`,
      actions: '<button class="btn btn-outline" data-act="back">Go back</button><button class="btn btn-gold" data-act="submit">Submit my vote</button>',
    });
    m.el.addEventListener('click', async (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act === 'back') m.close();
      if (act !== 'submit') return;
      setBusy(e.target, true, 'Submitting...');
      try {
        await api.post(`/api/elections/${id}/vote`, { selections });
        m.close();
        window.location.reload(); // reload shows the receipt and updated turnout
      } catch (ex) {
        const box = $('#voteError', m.el);
        box.textContent = ex.message;
        box.classList.remove('hidden');
        setBusy(e.target, false);
        if (ex.code === 'ALREADY_VOTED') setTimeout(() => window.location.reload(), 1500);
      }
    });
  }

  render();
})();
