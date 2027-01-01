// Sign in / sign up screen, saving to the account, and profile photo.
const APP = '/assets/index-scp5.js';
const KEYS = ['scp.courses', 'scp.settings', 'scp.activity'];
const META = 'scp.sync';
const ls = window.localStorage;
const rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem;
let user = null, timer = 0, edits = 0, saving = null;

const meta = () => { try { return JSON.parse(ls.getItem(META)); } catch { return null; } };
const setMeta = m => rawSet.call(ls, META, JSON.stringify(m));
const snapshot = () => Object.fromEntries(KEYS.map(k => [k, ls.getItem(k)]).filter(([, v]) => v !== null));

async function api(action, body) {
  const res = await fetch('/api/index.php?a=' + action, body === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SCP': '1' }, body: JSON.stringify(body) });
  let json;
  try { json = await res.json(); } catch { throw Object.assign(new Error('The account server is not responding. Check that PHP is enabled on your hosting.'), { status: 0 }); }
  if (!res.ok) throw Object.assign(new Error(json.error || 'Something went wrong.'), { status: res.status });
  return json;
}

function push() {
  clearTimeout(timer);
  if (saving) return saving.then(push);
  const m = meta();
  if (!user || !m || !m.dirty || m.owner !== user.id) return Promise.resolve(true);
  const sent = edits;
  saving = api('save', { uid: user.id, rev: m.rev, data: snapshot() }).then(({ rev }) => {
    setMeta({ owner: user.id, rev, dirty: edits !== sent });
    if (edits !== sent) timer = setTimeout(push, 300);
    return true;
  }).catch(err => {
    if (err.status === 409) { setMeta({ ...m, dirty: false }); location.reload(); }
    else if (err.status === 401) location.reload();
    else timer = setTimeout(push, 5000);
    return false;
  }).finally(() => { saving = null; });
  return saving;
}

function changed(key) {
  if (!user || !KEYS.includes(key)) return;
  edits++;
  setMeta({ ...meta(), dirty: true });
  clearTimeout(timer);
  timer = setTimeout(push, 500);
}

function watchStorage() {
  Storage.prototype.setItem = function (k, v) {
    const before = this.getItem(k);
    rawSet.call(this, k, v);
    if (this === ls && before !== String(v)) changed(k);
  };
  Storage.prototype.removeItem = function (k) { rawRemove.call(this, k); if (this === ls) changed(k); };
  window.addEventListener('online', push);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') push(); });
}

const clearLocal = () => [...KEYS, META].forEach(k => rawRemove.call(ls, k));

// Decide which copy of the data to show: the account's, or unsaved / pre-account work in this browser.
function loadData({ data, rev }) {
  const m = meta();
  if (m && m.owner === user.id && m.dirty && m.rev === rev) return;
  const adopt = !m && rev === 0;
  if (!adopt) clearLocal();
  for (const k of KEYS) if (typeof data[k] === 'string') rawSet.call(ls, k, data[k]);
  let settings = {};
  try { settings = JSON.parse(ls.getItem('scp.settings')) || {}; } catch { /* use defaults */ }
  if (rev === 0) {
    settings = { currentSemester: 'Fall 2026', academicYear: '2026-2027', theme: 'light', creditLimit: '24', ...settings };
    if (!settings.studentName) settings.studentName = user.name;
    rawSet.call(ls, 'scp.settings', JSON.stringify(settings));
  }
  setMeta({ owner: user.id, rev, dirty: rev === 0 });
}

function showPhoto() {
  let style = document.getElementById('scp-avatar');
  if (!style) { style = document.head.appendChild(document.createElement('style')); style.id = 'scp-avatar'; }
  style.textContent = user.photo ? `.header .avatar{background:url("${user.photo}") center/cover;color:transparent}` : '';
}

async function signOut() {
  const saved = await push();
  if (!saved && meta()?.dirty && !confirm('Your latest changes are not saved yet. Sign out anyway and lose them?')) return;
  try { await api('logout', {}); } catch (err) { alert(err.message); return; }
  user = null;
  clearLocal();
  location.hash = '#/';
  location.reload();
}

function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height), c = document.createElement('canvas');
      c.width = c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
      g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a picture that can be opened. Use JPG or PNG.')); };
    img.src = url;
  });
}

customElements.define('scp-logout', class extends HTMLElement {
  connectedCallback() {
    this.innerHTML = '<button type="button" class="btn small">Sign out</button>';
    this.firstChild.onclick = signOut;
  }
});

customElements.define('scp-profile', class extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `<h2>My profile</h2>
      <div class="scp-me"><span class="scp-photo"></span><div><strong></strong><p class="muted"></p></div></div>
      <div class="row"><label class="btn primary">Add photo<input type="file" accept="image/*" hidden></label>
        <button type="button" class="btn" data-remove>Remove photo</button><button type="button" class="btn" data-out>Sign out</button></div>
      <p class="scp-msg" role="status"></p>
      <details><summary>Change password</summary><form>
        <div class="field"><label for="scp-old">Current password</label><input id="scp-old" name="old" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="scp-new">New password (at least 8 characters)</label><input id="scp-new" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required></div>
        <button class="btn" type="submit">Update password</button></form></details>`;
    const $ = s => this.querySelector(s), msg = $('.scp-msg');
    $('strong').textContent = user.name;
    $('.scp-me p').textContent = user.email;
    const draw = () => {
      const box = $('.scp-photo');
      box.style.backgroundImage = user.photo ? `url("${user.photo}")` : '';
      box.textContent = user.photo ? '' : user.name.charAt(0).toUpperCase();
      $('[data-remove]').disabled = !user.photo;
      showPhoto();
    };
    const save = async (photo, done) => {
      try { await api('photo', { photo }); user.photo = photo; draw(); msg.textContent = done; }
      catch (err) { msg.textContent = err.message; }
    };
    $('input[type=file]').onchange = async e => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try { await save(await shrink(file), 'Photo saved.'); } catch (err) { msg.textContent = err.message; }
    };
    $('[data-remove]').onclick = () => save('', 'Photo removed.');
    $('[data-out]').onclick = signOut;
    $('form').onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      try { await api('password', { old: f.elements.old.value, password: f.elements.password.value }); f.reset(); msg.textContent = 'Password updated.'; }
      catch (err) { msg.textContent = err.message; }
    };
    draw();
  }
});

async function start(account) {
  user = account.user;
  loadData(account);
  watchStorage();
  showPhoto();
  document.getElementById('auth')?.remove();
  await import(APP);
  push();
}

function showForm(message = '') {
  document.documentElement.dataset.theme = 'light';
  const box = document.getElementById('auth') || document.body.appendChild(document.createElement('div'));
  box.id = 'auth';
  let signup = false;
  const render = () => {
    box.innerHTML = `<main class="card">
      <div class="scp-head"><img src="/logo-mark.png" alt="" width="64" height="64"><h1>Student Course Planner</h1><p class="muted">Plan • Organize • Achieve</p></div>
      <h2>${signup ? 'Create your account' : 'Sign in'}</h2>
      <form>
        ${signup ? '<div class="field"><label for="a-name">Full name</label><input id="a-name" name="name" autocomplete="name" maxlength="60" required></div>' : ''}
        <div class="field"><label for="a-email">Email</label><input id="a-email" name="email" type="email" autocomplete="email" required></div>
        <div class="field"><label for="a-pass">Password</label><input id="a-pass" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8"' : ''} maxlength="72" required></div>
        ${signup ? '<div class="field"><label for="a-again">Confirm password</label><input id="a-again" name="again" type="password" autocomplete="new-password" required></div>' : ''}
        <p class="field-error" role="alert"></p>
        <button class="btn primary" type="submit">${signup ? 'Sign up' : 'Sign in'}</button>
      </form>
      <p class="scp-switch">${signup ? 'Already have an account?' : 'New student?'} <button type="button">${signup ? 'Sign in' : 'Create account'}</button></p></main>`;
    const error = box.querySelector('.field-error');
    error.textContent = message;
    box.querySelector('.scp-switch button').onclick = () => { signup = !signup; message = ''; render(); };
    box.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target));
      if (signup && v.password !== v.again) { error.textContent = 'The two passwords do not match.'; return; }
      const button = e.target.querySelector('button[type=submit]');
      button.disabled = true;
      try { await start(await api(signup ? 'signup' : 'login', v)); }
      catch (err) { error.textContent = err.message; button.disabled = false; }
    };
  };
  render();
}

try { await start(await api('me')); }
catch (err) { showForm(err.status === 401 ? '' : err.message); }
