/* Shared helpers for every page: API calls, session guard, rendering utilities. */

const api = {
  async request(method, url, body) {
    const opts = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, 'NETWORK');
    }
    const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
    if (!res.ok) {
      if (res.status === 401 && !url.startsWith('/api/auth/')) {
        window.location.href = '/?expired=1';
      }
      throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data && data.code);
    }
    return data;
  },
  get: (u) => api.request('GET', u),
  post: (u, b = {}) => api.request('POST', u, b),
  put: (u, b = {}) => api.request('PUT', u, b),
  del: (u) => api.request('DELETE', u),
};

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Escapes text for safe insertion into HTML templates (prevents XSS from user-entered data). */
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function fmtDate(iso) {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function relativeTime(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diff);
  const units = [['day', 86400000], ['hour', 3600000], ['minute', 60000]];
  for (const [unit, ms] of units) {
    if (abs >= ms || unit === 'minute') {
      const n = Math.max(1, Math.round(abs / ms));
      return diff > 0 ? `in ${n} ${unit}${n > 1 ? 's' : ''}` : `${n} ${unit}${n > 1 ? 's' : ''} ago`;
    }
  }
  return '';
}

const PHASE_LABEL = { open: 'Voting open', scheduled: 'Upcoming', closed: 'Closed', draft: 'Draft', cancelled: 'Cancelled' };
function phaseBadge(phase) {
  return `<span class="badge badge-${esc(phase)}">${esc(PHASE_LABEL[phase] || phase)}</span>`;
}

function initials(name) {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function toast(message, type = 'info') {
  let host = $('.toast-host');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toast-host';
    host.setAttribute('role', 'status');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function emptyState(icon, title, text) {
  return `<div class="empty"><div class="icon" aria-hidden="true">${icon}</div><h3>${esc(title)}</h3><p class="small">${esc(text)}</p></div>`;
}

function errorState(err) {
  return `<div class="card">${emptyState('&#9888;', 'Something went wrong', err.message || 'Please refresh the page.')}</div>`;
}

/** Opens a modal. `body` is trusted HTML built with esc(). Returns { el, close }. */
function openModal({ title, body, actions = '' }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${esc(title)}</h2><button class="close-x" aria-label="Close">&times;</button></div>
      <div class="modal-body">${body}</div>
      ${actions ? `<div class="modal-foot">${actions}</div>` : ''}
    </div>`;
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  $('.close-x', backdrop).addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  return { el: backdrop, close };
}

function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `<p>${esc(message)}</p>`,
      actions: `<button class="btn btn-outline" data-act="no">Cancel</button>
                <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="yes">${esc(confirmLabel)}</button>`,
    });
    m.el.addEventListener('click', (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act) { m.close(); resolve(act === 'yes'); }
    });
  });
}

/** Renders the top navigation bar for a logged-in user. */
function renderTopbar(user, active) {
  const links = user.role === 'admin'
    ? [['/admin', 'Dashboard', 'dashboard']]
    : [['/student', 'My elections', 'elections']];
  $('#topbar').innerHTML = `
    <div class="inner">
      <a class="brand" href="${user.role === 'admin' ? '/admin' : '/student'}">
        <span class="brand-mark">U</span>
        <span>University Elections<small>Student Voting Portal</small></span>
      </a>
      <nav>
        ${links.map(([href, label, key]) => `<a href="${href}" class="${key === active ? 'active' : ''}">${label}</a>`).join('')}
        <span class="user-chip">${esc(user.fullName)}${user.studentId ? ` &middot; ${esc(user.studentId)}` : ' &middot; Admin'}</span>
        <button class="btn btn-sm btn-outline" id="logoutBtn">Log out</button>
      </nav>
    </div>`;
  $('#logoutBtn').addEventListener('click', async () => {
    try { await api.post('/api/auth/logout'); } finally { window.location.href = '/'; }
  });
}

/** Ensures a logged-in user with the right role; otherwise redirects. */
async function requireSession(role) {
  try {
    const me = await api.get('/api/auth/me');
    if (role && me.role !== role) {
      window.location.href = me.role === 'admin' ? '/admin' : '/student';
      return new Promise(() => {});
    }
    return me;
  } catch {
    window.location.href = '/';
    return new Promise(() => {});
  }
}

function qs(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function setBusy(button, busy, label) {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = label || 'Please wait...';
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
  }
}

/** Applies widths from data-w attributes (inline style attributes are blocked by the Content Security Policy). */
function applyWidths(root = document) {
  $$('[data-w]', root).forEach((el) => { el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.w)))}%`; });
}
