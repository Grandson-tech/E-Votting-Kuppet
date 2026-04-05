const state = {
  token: localStorage.getItem('token'),
  user: null,
  elections: [],
  selectedElectionId: null,
  electionsExpanded: false,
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
if (!state.user) {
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
    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = 'login.html';
    }
    throw new Error(data.message || res.statusText || 'Request failed');
  }
  return data;
};

const showMessage = (elId, msg, isError = false) => {
  const el = byId(elId);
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
  if (!election) return 'Timer: -';
  const now = Date.now();
  const startMs = election.starts_at ? new Date(election.starts_at).getTime() : null;
  const endMs = election.ends_at ? new Date(election.ends_at).getTime() : null;
  const toLabel = (ms, prefix) => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${prefix}: ${h}h ${m}m ${s}s`;
  };

  if (election.status === 'closed') return election.archived ? 'Timer: archived' : 'Timer: closed';
  if (startMs && now < startMs) return toLabel(startMs - now, 'Starts in');
  if (endMs && now < endMs) return toLabel(endMs - now, 'Ends in');
  if (endMs && now >= endMs) return 'Timer: period ended';
  return election.status === 'open' ? 'Timer: open (no end)' : 'Timer: draft';
};

const renderUserHeader = () => {
  const badge = byId('voter-user-badge');
  if (badge) badge.textContent = `${state.user.name} ${state.user.is_admin ? '(admin)' : ''}`;
  const adminLink = byId('voter-admin-link');
  if (adminLink) {
    if (state.user.is_admin) adminLink.classList.remove('hidden');
    else adminLink.classList.add('hidden');
  }
};

const findElection = (id) => state.elections.find((e) => e.id === id) || null;

const updateResultsTimer = () => {
  const id = byId('voter-results-election')?.value.trim();
  const election = findElection(id);
  const el = byId('voter-results-timer');
  if (el) el.textContent = countdownLabel(election);
};

const selectElection = async (id) => {
  state.selectedElectionId = id;
  const voteElection = byId('voter-vote-election');
  const resultsElection = byId('voter-results-election');
  if (voteElection) voteElection.value = id;
  if (resultsElection) resultsElection.value = id;

  const election = findElection(id);
  const label = byId('voter-selected-election-label');
  if (label) label.textContent = election ? `${election.name} | ${election.status}` : id;

  await loadCandidates();
  await loadResults();
  updateResultsTimer();
};

const renderElections = () => {
  const box = byId('voter-elections');
  if (!box) return;
  box.innerHTML = '';

  state.elections.forEach((election) => {
    const active = election.id === state.selectedElectionId;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `w-full text-left rounded-lg border px-3 py-2 ${active ? 'bg-cyan-400/20 border-cyan-300/60' : 'bg-white/5 border-white/10'}`;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <span class="font-semibold">${election.name}</span>
        <span class="text-xs uppercase">${election.status}</span>
      </div>
      <div class="text-xs mt-1 break-all">${election.id}</div>
      <div class="text-xs mt-1 text-slate-300">${fmtDate(election.starts_at)} -> ${fmtDate(election.ends_at)}</div>
      <div class="text-xs mt-1 text-cyan-200">${countdownLabel(election).replace('Timer: ', '')}</div>
    `;
    card.addEventListener('click', () => {
      selectElection(election.id).catch((err) => showMessage('voter-vote-msg', err.message, true));
    });
    box.appendChild(card);
  });
};

const loadElections = async () => {
  const data = await api('/vote/elections');
  state.elections = data.elections || [];
  renderElections();
  updateResultsTimer();
};

const loadCandidates = async () => {
  const electionId = byId('voter-vote-election')?.value.trim();
  if (!electionId) return;

  try {
    const data = await api(`/vote/elections/${electionId}/candidates`);
    const box = byId('voter-candidates');
    if (!box) return;
    box.innerHTML = '';
    if (!data.candidates?.length) {
      showMessage('voter-vote-msg', 'No candidates available for this election', true);
      return;
    }
    data.candidates.forEach((candidate) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'text-left rounded-lg border border-white/10 bg-white/5 px-3 py-2';
      card.innerHTML = `
        <div class="font-semibold">${candidate.name}</div>
        <div class="text-xs text-slate-300 break-all mt-1">${candidate.id}</div>
      `;
      card.addEventListener('click', () => {
        const input = byId('voter-vote-candidate');
        if (input) input.value = candidate.id;
      });
      box.appendChild(card);
    });
    showMessage('voter-vote-msg', '');
  } catch (err) {
    showMessage('voter-vote-msg', err.message, true);
  }
};

const loadResults = async () => {
  const electionId = byId('voter-results-election')?.value.trim();
  if (!electionId) return;

  try {
    const data = await api(`/vote/results/${electionId}`);
    const box = byId('voter-results');
    if (!box) return;
    box.innerHTML = '';
    (data.results || []).forEach((r) => {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between rounded-lg bg-white/5 px-3 py-2';
      row.innerHTML = `
        <div>
          <div class="font-semibold">${r.name}</div>
          <div class="text-xs text-slate-300">${r.candidate_id}</div>
        </div>
        <div class="text-lg font-bold">${r.votes}</div>
      `;
      box.appendChild(row);
    });
    updateResultsTimer();
  } catch (err) {
    showMessage('voter-vote-msg', err.message, true);
  }
};

const wireEvents = () => {
  byId('voter-refresh-elections')?.addEventListener('click', () => {
    loadElections().catch((err) => showMessage('voter-vote-msg', err.message, true));
  });

  byId('voter-load-candidates')?.addEventListener('click', () => {
    loadCandidates();
  });

  byId('voter-refresh-results')?.addEventListener('click', () => {
    loadResults();
  });

  byId('voter-vote-election')?.addEventListener('change', () => {
    const id = byId('voter-vote-election')?.value.trim();
    if (!id) return;
    selectElection(id).catch((err) => showMessage('voter-vote-msg', err.message, true));
  });

  byId('voter-results-election')?.addEventListener('change', () => {
    updateResultsTimer();
    loadResults();
  });

  byId('voter-cast')?.addEventListener('click', async () => {
    const election_id = byId('voter-vote-election')?.value.trim();
    const candidate_id = byId('voter-vote-candidate')?.value.trim();
    if (!election_id || !candidate_id) {
      return showMessage('voter-vote-msg', 'Election and candidate are required', true);
    }
    try {
      const data = await api('/vote/cast', {
        method: 'POST',
        body: JSON.stringify({ election_id, candidate_id }),
      });
      showMessage('voter-vote-msg', `Vote recorded. Block #${data.block_index}`);
      await loadResults();
    } catch (err) {
      showMessage('voter-vote-msg', err.message, true);
    }
  });

  byId('voter-toggle-election-height')?.addEventListener('click', () => {
    state.electionsExpanded = !state.electionsExpanded;
    const wrap = byId('voter-elections-wrap');
    const btn = byId('voter-toggle-election-height');
    if (!wrap || !btn) return;
    wrap.className = state.electionsExpanded ? 'mt-3 max-h-[30rem] overflow-y-auto' : 'mt-3 max-h-72 overflow-y-auto';
    btn.textContent = state.electionsExpanded ? 'Collapse' : 'Expand';
  });

  byId('voter-logout')?.addEventListener('click', () => {
    localStorage.removeItem('token');
    window.location.href = 'login.html';
  });
};

const init = async () => {
  renderUserHeader();
  wireEvents();
  await loadElections();

  setInterval(() => {
    renderElections();
    updateResultsTimer();
  }, 1000);

  setInterval(() => {
    if (byId('voter-results-election')?.value.trim()) loadResults();
  }, 8000);
};

init().catch((err) => showMessage('voter-vote-msg', err.message, true));
