(async function () {
  const form = $('#registerForm');
  const err = $('#formError');
  const showError = (msg) => { err.textContent = msg; err.classList.remove('hidden'); };

  try {
    const meta = await api.get('/api/auth/meta');
    $('#deptSelect').innerHTML = '<option value="">Select</option>' +
      meta.departments.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
    $('#groupSelect').innerHTML = '<option value="">Select</option>' +
      meta.studentGroups.map((g) => `<option>${esc(g)}</option>`).join('');
  } catch (ex) {
    showError(`Could not load departments: ${ex.message}`);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    const data = Object.fromEntries(new FormData(form));
    const missing = ['studentId', 'fullName', 'email', 'departmentId', 'yearOfStudy', 'studentGroup', 'password'].filter((k) => !String(data[k] || '').trim());
    if (missing.length) return showError('Please fill in every field.');
    if (data.password !== data.confirm) return showError('The two passwords do not match.');
    delete data.confirm;
    const btn = form.querySelector('button[type=submit]');
    setBusy(btn, true, 'Creating account...');
    try {
      await api.post('/api/auth/register', data);
      window.location.href = '/student?welcome=1';
    } catch (ex) {
      showError(ex.message);
      setBusy(btn, false);
    }
  });
})();
