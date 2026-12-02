(async function () {
  const me = await requireSession();
  renderTopbar(me, me.role === 'admin' ? 'dashboard' : 'elections');
  const app = $('#app');
  const id = Number(qs('id'));
  const back = me.role === 'admin' ? `/admin-election?id=${id}` : '/student';

  let data;
  try {
    data = await api.get(`/api/elections/${id}/results`);
  } catch (ex) {
    if (ex.code === 'RESULTS_NOT_AVAILABLE') {
      app.innerHTML = `<a href="${back}" class="small">&larr; Back</a><br><br>
        <div class="card">${emptyState('&#128274;', 'Results are not published yet', 'Vote counts are revealed automatically when voting closes, so no one can be influenced by early results.')}</div>`;
    } else {
      app.innerHTML = errorState(ex);
    }
    return;
  }

  const e = data.election;
  const winnerLine = (p) => {
    if (p.isTie) return '<span class="badge badge-draft">Tie</span>';
    const w = p.candidates.find((c) => c.isWinner);
    return w ? `<span class="badge badge-voted">Elected: ${esc(w.name)}</span>` : '<span class="badge badge-closed">No votes</span>';
  };

  app.innerHTML = `
    <div class="page-head">
      <div>
        <a href="${back}" class="small no-print">&larr; Back</a>
        <h1>${esc(e.title)}: results</h1>
        <div class="row">${phaseBadge(e.phase)}<span class="muted small">Voting ran ${esc(fmtDate(e.startsAt))} to ${esc(fmtDate(e.endsAt))}</span></div>
      </div>
      <div class="row no-print">
        <a class="btn btn-outline" href="/api/elections/${id}/report.csv">Download CSV report</a>
        <button class="btn btn-primary" id="printBtn">Print report</button>
      </div>
    </div>
    <div class="grid grid-4">
      <div class="card stat"><div class="value">${data.eligibleVoters}</div><div class="label">Eligible voters</div></div>
      <div class="card stat"><div class="value">${data.votesCast}</div><div class="label">Ballots cast</div></div>
      <div class="card stat"><div class="value">${data.turnoutPercent}%</div><div class="label">Turnout</div></div>
      <div class="card stat"><div class="value">${data.positions.length}</div><div class="label">Positions decided</div></div>
    </div><br>
    <div class="grid grid-2">
      ${data.positions.map((p, i) => `
        <section class="card">
          <div class="card-head"><h2>${esc(p.title)}</h2>${winnerLine(p)}</div>
          <div class="chart-box"><canvas id="chart-${i}" aria-label="Votes for ${esc(p.title)}"></canvas></div>
          <div>${p.candidates.map((c) => `
            <div class="result-row ${c.isWinner ? 'winner' : ''}">
              <span class="cand">${esc(c.name)}</span>
              <div class="bar"><span data-w="${c.percent}"></span></div>
              <span class="small"><strong>${c.votes}</strong> &middot; ${c.percent}%</span>
            </div>`).join('')}
          </div>
          <p class="small muted">${p.totalVotes} valid votes for this position.</p>
        </section>`).join('')}
    </div><br>
    <section class="card">
      <div class="card-head"><h2>Turnout by department</h2></div>
      <div class="chart-box"><canvas id="deptChart"></canvas></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Department</th><th>Eligible</th><th>Voted</th><th>Turnout</th></tr></thead>
        <tbody>${data.byDepartment.map((d) => `<tr><td>${esc(d.department)}</td><td>${d.eligible}</td><td>${d.voted}</td><td>${d.turnoutPercent}%</td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  applyWidths(app);
  $('#printBtn').addEventListener('click', () => window.print());

  if (window.Chart) {
    const navy = '#26386a', gold = '#c9a227', light = '#c9d1e6';
    data.positions.forEach((p, i) => {
      new Chart($(`#chart-${i}`), {
        type: 'bar',
        data: {
          labels: p.candidates.map((c) => c.name),
          datasets: [{ label: 'Votes', data: p.candidates.map((c) => c.votes), backgroundColor: p.candidates.map((c) => (c.isWinner ? gold : navy)), borderRadius: 6 }],
        },
        options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } },
      });
    });
    new Chart($('#deptChart'), {
      type: 'bar',
      data: {
        labels: data.byDepartment.map((d) => d.department),
        datasets: [
          { label: 'Eligible', data: data.byDepartment.map((d) => d.eligible), backgroundColor: light, borderRadius: 4 },
          { label: 'Voted', data: data.byDepartment.map((d) => d.voted), backgroundColor: navy, borderRadius: 4 },
        ],
      },
      options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    });
  }
})();
