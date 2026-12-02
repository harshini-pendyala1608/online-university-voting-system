(async function () {
  // Already logged in? Go straight to the right dashboard.
  try {
    const me = await api.get('/api/auth/me');
    window.location.href = me.role === 'admin' ? '/admin' : '/student';
    return;
  } catch { /* not logged in */ }

  if (qs('expired')) $('#notice').innerHTML = '<div class="notice notice-warn">Your session has ended. Please log in again.</div>';

  const form = $('#loginForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#formError');
    err.classList.add('hidden');
    const data = Object.fromEntries(new FormData(form));
    if (!data.identifier.trim() || !data.password) {
      err.textContent = 'Enter your student ID (or email) and password.';
      err.classList.remove('hidden');
      return;
    }
    const btn = form.querySelector('button[type=submit]');
    setBusy(btn, true, 'Logging in...');
    try {
      const res = await api.post('/api/auth/login', data);
      window.location.href = res.role === 'admin' ? '/admin' : '/student';
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
      setBusy(btn, false);
    }
  });
})();
