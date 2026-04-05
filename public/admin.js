const state = {
  token: localStorage.getItem('token'),
  user: null,
  elections: [],
  voters: [],
  resultRows: [],
  winners: [],
  selectedElectionId: null,
};

const API_BASE =
  window.__APP_CONFIG__?.API_BASE ??
  (window.location.port === '3000' ? '' : `http://${window.location.hostname}:3000`);

const byId = (id) => document.getElementById(id);

const decodeToken = (token) => {
  try {
    const payload = token.split('.')[1];
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json);
  } catch (_err) {
    return null;
  }
};

if (!state.token) {
  window.location.href = 'login.html';
}

state.user = decodeToken(state.token);
if (!state.user || !state.user.is_admin) {
  localStorage.removeItem('token');
  window.location.href = 'login.html';
}

const api = async (path, options = {}) => {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${state.token}`,
    ...(options.headers || {}),
  };
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      localStorage.removeItem('token');
      window.location.href = 'login.html';
    }
    throw new Error(data.message || res.statusText || 'Request failed');
  }
  return data;
};

const showMessage = (id, msg, isError = false) => {
  const el = byId(id);
  if (!el) return;
  el.textContent = msg || '';
  el.style.color = isError ? '#fda4af' : '#c7d2fe';
};

const fmtDate = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString();
};

const countdownLabel = (election) => {
  if (!election) return '-';
  const now = Date.now();
  const startMs = election.starts_at ? new Date(election.starts_at).getTime() : null;
  const endMs = election.ends_at ? new Date(election.ends_at).getTime() : null;

  const toLabel = (ms, prefix) => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${prefix} ${h}h ${m}m ${s}s`;
  };

  if (election.archived) return 'Archived';
  if (election.status === 'closed') return 'Closed';
  if (startMs && now < startMs) return toLabel(startMs - now, 'Starts in');
  if (endMs && now < endMs) return toLabel(endMs - now, 'Ends in');
  if (endMs && now >= endMs) return 'Period ended';
  return election.status === 'open' ? 'Open (no end)' : 'Draft';
};

const renderHeader = () => {
  const badge = byId('admin-user-badge');
  if (badge) badge.textContent = `${state.user.name} (admin)`;
};

const selectedElection = () =>
  state.elections.find((e) => e.id === state.selectedElectionId) || null;

const renderWinnerSummary = () => {
  const box = byId('winner-summary');
  if (!box) return;
  if (!state.selectedElectionId) {
    box.textContent = 'Select an election to view winner summary.';
    return;
  }
  if (!state.winners.length) {
    box.textContent = 'No finalized winner snapshot yet for selected election.';
    return;
  }
  const lines = state.winners.map((w) => {
    const tag = w.is_winner ? 'WINNER' : `Rank ${w.rank}`;
    return `${tag}: ${w.candidate_name} (${w.votes} votes)`;
  });
  box.textContent = lines.join(' | ');
};

const loadSelectedWinners = async () => {
  if (!state.selectedElectionId) {
    state.winners = [];
    renderWinnerSummary();
    return;
  }
  try {
    const data = await api(`/admin/elections/${state.selectedElectionId}/winners`);
    state.winners = data.winners || [];
    renderWinnerSummary();
  } catch (_err) {
    state.winners = [];
    renderWinnerSummary();
  }
};

const setSelectedElection = async (id) => {
  state.selectedElectionId = id || null;
  const select = byId('selected-election');
  if (select && id) select.value = id;
  await renderCandidatesForSelectedElection();
  await loadSelectedWinners();
  renderResultsAll();
};

const renderElectionSelector = () => {
  const select = byId('selected-election');
  if (!select) return;
  select.innerHTML = '';
  state.elections.forEach((e) => {
    const option = document.createElement('option');
    option.value = e.id;
    const tags = [e.status];
    if (e.archived) tags.push('archived');
    if (e.finalized_at) tags.push('finalized');
    option.textContent = `${e.name} (${tags.join(', ')})`;
    select.appendChild(option);
  });
  if (!state.selectedElectionId && state.elections[0]) {
    state.selectedElectionId = state.elections[0].id;
  }
  if (state.selectedElectionId) select.value = state.selectedElectionId;
};

const renderVoterSelector = () => {
  const select = byId('token-voter');
  if (!select) return;
  select.innerHTML = '';
  state.voters.forEach((v) => {
    const option = document.createElement('option');
    option.value = v.id;
    option.textContent = `${v.name} | ${v.email}`;
    select.appendChild(option);
  });
};

const groupResults = () => {
  const grouped = new Map();
  state.resultRows.forEach((row) => {
    if (!grouped.has(row.election_id)) {
      grouped.set(row.election_id, {
        election_id: row.election_id,
        election_name: row.election_name,
        status: row.status,
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        archived: row.archived,
        finalized_at: row.finalized_at,
        candidates: [],
      });
    }
    if (row.candidate_id) {
      grouped.get(row.election_id).candidates.push({
        id: row.candidate_id,
        name: row.candidate_name,
        votes: Number(row.votes || 0),
      });
    }
  });
  return Array.from(grouped.values());
};

const renderResultsAll = () => {
  const box = byId('admin-results-all');
  if (!box) return;
  box.innerHTML = '';

  const grouped = groupResults();
  grouped.forEach((election) => {
    const sorted = [...election.candidates].sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
    const maxVotes = Math.max(1, ...sorted.map((c) => c.votes));
    const topVotes = sorted.length ? sorted[0].votes : 0;

    const rows = sorted.length
      ? sorted.map((candidate) => {
          const width = Math.max(3, Math.round((candidate.votes / maxVotes) * 100));
          const winnerTag = candidate.votes === topVotes && topVotes > 0 ? 'WINNER' : '';
          return `
            <div class="rounded bg-white/5 border border-white/10 p-2">
              <div class="flex items-center justify-between gap-2 text-sm">
                <span>${candidate.name} ${winnerTag ? `<span class="text-xs text-emerald-300">${winnerTag}</span>` : ''}</span>
                <strong>${candidate.votes}</strong>
              </div>
              <div class="bar-track mt-2"><div class="bar-fill" style="width:${width}%"></div></div>
            </div>
          `;
        }).join('')
      : '<div class="text-xs text-slate-300">No candidates yet</div>';

    const active = election.election_id === state.selectedElectionId;
    const card = document.createElement('div');
    card.className = `rounded-lg border border-white/10 bg-white/5 p-3 ${active ? 'ring-2 ring-cyan-300/60' : ''}`;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <button class="text-left font-semibold underline text-cyan-200" data-election-select="${election.election_id}">${election.election_name}</button>
        <span class="text-xs uppercase">${election.status}${election.archived ? ' | archived' : ''}</span>
      </div>
      <div class="text-xs mt-1 break-all">${election.election_id}</div>
      <div class="text-xs mt-1 text-slate-300">${fmtDate(election.starts_at)} -> ${fmtDate(election.ends_at)}</div>
      <div class="text-xs mt-1 text-emerald-300">${countdownLabel(election)}</div>
      <div class="text-xs mt-1 text-cyan-200">${election.finalized_at ? `Finalized: ${fmtDate(election.finalized_at)}` : 'Not finalized yet'}</div>
      <div class="mt-3 space-y-2">${rows}</div>
    `;
    box.appendChild(card);
  });

  box.querySelectorAll('[data-election-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSelectedElection(btn.getAttribute('data-election-select'))
        .catch((err) => showMessage('admin-global-msg', err.message, true));
      renderElectionSelector();
    });
  });
};

const renderCandidatesForSelectedElection = async () => {
  const box = byId('candidate-list');
  if (!box) return;
  box.innerHTML = '';
  if (!state.selectedElectionId) return;

  try {
    const data = await api(`/vote/elections/${state.selectedElectionId}/candidates`);
    (data.candidates || []).forEach((candidate) => {
      const row = document.createElement('div');
      row.className = 'rounded bg-white/5 border border-white/10 px-2 py-2 text-xs';
      row.innerHTML = `
        <div class="font-semibold">${candidate.name}</div>
        <div class="text-slate-300 break-all mt-1">${candidate.id}</div>
        <button class="mt-2 text-rose-300 underline" data-candidate-delete="${candidate.id}">Delete</button>
      `;
      box.appendChild(row);
    });
    if (!data.candidates?.length) {
      box.innerHTML = '<div class="text-xs text-slate-300">No candidates for selected election.</div>';
    }
    box.querySelectorAll('[data-candidate-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-candidate-delete');
        const ok = window.confirm('Delete this candidate?');
        if (!ok) return;
        try {
          await api(`/admin/candidates/${id}`, { method: 'DELETE' });
          showMessage('candidate-msg', 'Candidate deleted');
          await refreshData(true);
        } catch (err) {
          showMessage('candidate-msg', err.message, true);
        }
      });
    });
  } catch (err) {
    showMessage('candidate-msg', err.message, true);
  }
};

const refreshData = async (keepSelection = true) => {
  try {
    const [electionsRes, votersRes, resultsRes] = await Promise.all([
      api('/admin/elections'),
      api('/admin/voters'),
      api('/admin/results/all'),
    ]);
    state.elections = electionsRes.elections || [];
    state.voters = votersRes.voters || [];
    state.resultRows = resultsRes.rows || [];

    const previous = keepSelection ? state.selectedElectionId : null;
    if (previous && state.elections.some((e) => e.id === previous)) {
      state.selectedElectionId = previous;
    } else {
      state.selectedElectionId = state.elections[0]?.id || null;
    }

    renderElectionSelector();
    renderVoterSelector();
    await renderCandidatesForSelectedElection();
    await loadSelectedWinners();
    renderResultsAll();
  } catch (err) {
    showMessage('admin-global-msg', err.message, true);
  }
};

const wireEvents = () => {
  byId('admin-logout')?.addEventListener('click', () => {
    localStorage.removeItem('token');
    window.location.href = 'login.html';
  });

  byId('btn-create-election')?.addEventListener('click', async () => {
    try {
      const payload = {
        name: byId('create-name')?.value.trim(),
        starts_at: byId('create-starts')?.value ? new Date(byId('create-starts').value).toISOString() : null,
        ends_at: byId('create-ends')?.value ? new Date(byId('create-ends').value).toISOString() : null,
        status: byId('create-status')?.value || 'draft',
      };
      const data = await api('/admin/elections', { method: 'POST', body: JSON.stringify(payload) });
      showMessage('create-msg', `Created: ${data.id}`);
      state.selectedElectionId = data.id;
      await refreshData(true);
    } catch (err) {
      showMessage('create-msg', err.message, true);
    }
  });

  byId('selected-election')?.addEventListener('change', async (e) => {
    await setSelectedElection(e.target.value);
    renderElectionSelector();
  });

  byId('btn-update-election')?.addEventListener('click', async () => {
    if (!state.selectedElectionId) return showMessage('update-msg', 'Select an election first', true);
    try {
      const body = {};
      const name = byId('update-name')?.value.trim();
      const starts = byId('update-starts')?.value;
      const ends = byId('update-ends')?.value;
      const status = byId('update-status')?.value;
      if (name) body.name = name;
      if (starts) body.starts_at = new Date(starts).toISOString();
      if (ends) body.ends_at = new Date(ends).toISOString();
      if (status) body.status = status;
      await api(`/admin/elections/${state.selectedElectionId}`, { method: 'PATCH', body: JSON.stringify(body) });
      showMessage('update-msg', 'Election updated');
      await refreshData(true);
    } catch (err) {
      showMessage('update-msg', err.message, true);
    }
  });

  byId('btn-delete-election')?.addEventListener('click', async () => {
    if (!state.selectedElectionId) return showMessage('update-msg', 'Select an election first', true);
    const ok = window.confirm('Delete selected election? Elections with votes cannot be deleted.');
    if (!ok) return;
    try {
      await api(`/admin/elections/${state.selectedElectionId}`, { method: 'DELETE' });
      showMessage('update-msg', 'Election deleted');
      state.selectedElectionId = null;
      await refreshData(false);
    } catch (err) {
      showMessage('update-msg', err.message, true);
    }
  });

  byId('btn-finalize-election')?.addEventListener('click', async () => {
    if (!state.selectedElectionId) return showMessage('update-msg', 'Select an election first', true);
    try {
      const data = await api(`/admin/elections/${state.selectedElectionId}/finalize`, { method: 'POST' });
      const winners = (data.winners || []).filter((w) => w.is_winner);
      const winnerText = winners.length ? winners.map((w) => `${w.candidate_name} (${w.votes})`).join(' | ') : 'No winner';
      showMessage('update-msg', `Finalized. Winner(s): ${winnerText}`);
      await refreshData(true);
    } catch (err) {
      showMessage('update-msg', err.message, true);
    }
  });

  byId('btn-archive-election')?.addEventListener('click', async () => {
    if (!state.selectedElectionId) return showMessage('update-msg', 'Select an election first', true);
    try {
      await api(`/admin/elections/${state.selectedElectionId}/archive`, { method: 'POST' });
      showMessage('update-msg', 'Election archived');
      await refreshData(true);
    } catch (err) {
      showMessage('update-msg', err.message, true);
    }
  });

  byId('btn-add-candidate')?.addEventListener('click', async () => {
    if (!state.selectedElectionId) return showMessage('candidate-msg', 'Select an election first', true);
    try {
      await api('/admin/candidates', {
        method: 'POST',
        body: JSON.stringify({
          election_id: state.selectedElectionId,
          name: byId('candidate-name')?.value.trim(),
          manifesto: byId('candidate-manifesto')?.value.trim() || null,
        }),
      });
      showMessage('candidate-msg', 'Candidate added');
      await refreshData(true);
    } catch (err) {
      showMessage('candidate-msg', err.message, true);
    }
  });

  byId('btn-create-voter')?.addEventListener('click', async () => {
    try {
      const payload = {
        kuppet_id: byId('voter-kuppet-id')?.value.trim(),
        name: byId('voter-name')?.value.trim(),
        email: byId('voter-email')?.value.trim(),
        phone: byId('voter-phone')?.value.trim() || null,
        is_admin: byId('voter-admin-flag')?.value === 'true',
      };
      const data = await api('/admin/voters', { method: 'POST', body: JSON.stringify(payload) });
      showMessage('voter-msg', `Voter created: ${data.id}`);
      await refreshData(true);
    } catch (err) {
      showMessage('voter-msg', err.message, true);
    }
  });

  byId('btn-issue-token')?.addEventListener('click', async () => {
    if (!state.selectedElectionId) return showMessage('token-msg', 'Select an election first', true);
    const voterId = byId('token-voter')?.value;
    if (!voterId) return showMessage('token-msg', 'Select a voter first', true);
    try {
      await api('/admin/tokens', {
        method: 'POST',
        body: JSON.stringify({ voter_id: voterId, election_id: state.selectedElectionId }),
      });
      showMessage('token-msg', 'Token issued');
    } catch (err) {
      showMessage('token-msg', err.message, true);
    }
  });

  byId('btn-refresh-data')?.addEventListener('click', () => refreshData(true));
};

const init = async () => {
  renderHeader();
  wireEvents();
  await refreshData(false);

  setInterval(() => {
    renderResultsAll();
  }, 1000);
  setInterval(() => {
    refreshData(true);
  }, 8000);
};

init().catch((err) => showMessage('admin-global-msg', err.message, true));
