'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SWATCHES = ['#8B3DFF', '#3D7BFF', '#FF3D9A', '#12C9B4', '#FFB23D'];
const PAGES = ['play', 'library', 'shop', 'stats', 'settings'];

let cfg = {};
let registerMode = false;
let page = 'play';
let shop = null, shopSample = false, balance = 0, shopSection = 'All', shopLoading = false;
let stats = null, matches = null, statsLoading = false, statsTimer = null;
let season = null, toastTimer = null, confirmBuild = null;

// ================= helpers =================
const save = () => vx.saveSettings(cfg);
const ci = (o, k) => {
  if (!o || typeof o !== 'object') return undefined;
  const key = Object.keys(o).find((x) => x.toLowerCase() === k.toLowerCase());
  return key === undefined ? undefined : o[key];
};
const str = (o, k) => { const v = ci(o, k); return typeof v === 'string' ? v : null; };
const userName = (u) => str(u, 'username') || str(u, 'displayName') || str(u, 'name');
const num = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const exeOk = (p) => vx.buildExists(p);
const selected = () => cfg.Builds.find((b) => b.Path === cfg.SelectedBuild) || cfg.Builds[0] || null;

function hexToRgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
  const n = parseInt(m ? m[1] : '8B3DFF', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mixc = ([r, g, b], t, f) => [r, g, b].map((v) => Math.round(v + (t - v) * f));
const css = (c) => `rgb(${c.join(',')})`;

function applyAccent() {
  const c = hexToRgb(cfg.AccentHex);
  const root = document.documentElement.style;
  root.setProperty('--accent', css(c));
  root.setProperty('--accent-hover', css(mixc(c, 255, 0.22)));
  root.setProperty('--accent-press', css(mixc(c, 0, 0.25)));
  document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s.dataset.hex.toLowerCase() === cfg.AccentHex.toLowerCase()));
}

function toast(text, error = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('err', error);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), Math.max(1, cfg.ToastSeconds || 3) * 1000);
}

// ---- backend ----
const api = (method, path, o = {}) => vx.api({ method, path, ...o });
function failText(res, fallbackStatus) {
  if (res.error === 'timeout') return 'The server took too long to answer. Try again in a moment.';
  if (res.error) return "Can't reach the VEXORA server. Check your connection.";
  const j = res.json;
  const m = str(j, 'message') || str(j, 'error');
  if (m && m.trim()) return m;
  return ({ 401: 'Email or password is wrong.', 402: 'Not enough V-Bucks for that item.', 409: 'That is already taken or owned.' })[res.status]
    || `The server answered with an error (${res.status}).`;
}

// ================= snow =================
const snow = { cv: $('snow'), ctx: $('snow').getContext('2d'), flakes: [], on: false, last: 0, t: 0 };
function snowResize() {
  const d = window.devicePixelRatio || 1;
  snow.cv.width = innerWidth * d; snow.cv.height = innerHeight * d;
  snow.ctx.setTransform(d, 0, 0, d, 0, 0);
}
function makeFlakes() {
  snow.flakes = Array.from({ length: 80 }, () => {
    const size = 2 + Math.random() * 5;
    return { x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: size / 2, a: 0.25 + (size / 7) * 0.6,
      v: 25 + size * 9 + Math.random() * 15, sway: 8 + Math.random() * 24, ph: Math.random() * Math.PI * 2 };
  });
}
function snowFrame(ts) {
  if (!snow.on) return;
  const dt = Math.min((ts - snow.last) / 1000 || 0, 0.1);
  snow.last = ts; snow.t += dt;
  const c = snow.ctx;
  c.clearRect(0, 0, innerWidth, innerHeight);
  for (const f of snow.flakes) {
    f.y += f.v * dt;
    if (f.y > innerHeight + 10) { f.y = -10; f.x = Math.random() * innerWidth; }
    const x = f.x + Math.sin(snow.t * 0.8 + f.ph) * f.sway;
    c.globalAlpha = f.a;
    c.beginPath(); c.arc(x, f.y, f.r, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
  }
  requestAnimationFrame(snowFrame);
}
function applySnow() {
  $('snow').style.display = cfg.Snow ? 'block' : 'none';
  if (cfg.Snow && !snow.on) {
    snow.on = true; snow.last = performance.now();
    if (!snow.flakes.length) makeFlakes();
    requestAnimationFrame(snowFrame);
  } else if (!cfg.Snow) snow.on = false;
}
addEventListener('resize', snowResize);

// ================= background / sounds =================
async function applyBackground() {
  const bg = $('bg');
  const url = cfg.Background ? await vx.fileUrl(cfg.Background) : null;
  if (url) bg.src = url; else bg.removeAttribute('src');
  bg.style.opacity = (cfg.BackgroundStrength ?? 45) / 100;
}
let audio = null;
document.addEventListener('pointerdown', (e) => {
  if (!cfg.Sounds || !e.target.closest('button')) return;
  try {
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 620; o.type = 'sine';
    g.gain.setValueAtTime(0.05, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.08);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.09);
  } catch { /* no audio */ }
});

// ================= auth =================
function setAuthMsg(text, error = false) {
  const m = $('authMsg'); m.textContent = text; m.classList.toggle('err', error);
}
function setMode(reg) {
  registerMode = reg;
  $('userBox').hidden = !reg;
  $('submitBtn').textContent = reg ? 'Create account' : 'Sign in';
  $('tabLogin').classList.toggle('on', !reg);
  $('tabRegister').classList.toggle('on', reg);
  setAuthMsg('');
}

async function submit() {
  const email = $('emailBox').value.trim(), pw = $('passBox').value, user = $('userBox').value.trim();
  if (!email || !pw || (registerMode && !user)) return setAuthMsg('Fill in every field first.', true);
  $('submitBtn').disabled = true;
  setAuthMsg(registerMode ? 'Creating your account…' : 'Signing in. The first try can take a moment.');
  const res = await (registerMode
    ? api('POST', '/api/auth/register', { body: { username: user, email, password: pw } })
    : api('POST', '/api/auth/login', { body: { email, password: pw } }));
  $('submitBtn').disabled = false;
  $('passBox').value = '';
  if (!res.ok) return setAuthMsg(failText(res), true);
  const token = str(res.json, 'accessToken');
  if (token) {
    cfg.Email = cfg.RememberEmail ? email : '';
    cfg.Token = token;
    cfg.Username = userName(ci(res.json, 'user')) || user;
    await save();
    setAuthMsg('');
    enterMain();
  } else { setMode(false); setAuthMsg('Account created. Sign in with it now.'); }
}

async function restore() {
  if (!cfg.Token) return;
  setAuthMsg('Restoring your session…');
  const res = await api('GET', '/api/auth/me', { token: cfg.Token });
  setAuthMsg('');
  if (res.ok) {
    const u = ci(res.json, 'user') || res.json;
    const n = userName(u);
    if (n) cfg.Username = n;
    enterMain();
  } else if (res.status === 401) { cfg.Token = ''; save(); }
}

function enterMain() {
  $('auth').hidden = true;
  $('main').hidden = false;
  $('railUser').textContent = cfg.Username || 'Signed in';
  $('railUser').title = cfg.Username || '';
  refreshLibrary();
  showPage(['play', 'library', 'shop', 'stats'][Math.min(3, Math.max(0, cfg.StartPage | 0))]);
  checkHealth();
  applyStatsTimer();
}

function logout() {
  cfg.Token = ''; save();
  shop = null; shopSample = false;
  $('main').hidden = true; $('auth').hidden = false;
  setMode(false);
}

async function checkHealth() {
  const d = $('healthDot');
  d.className = 'dot'; d.title = 'Checking server…';
  const r = await api('GET', '/health');
  d.className = 'dot ' + (r.ok ? 'on' : 'off');
  d.title = r.ok ? `Server online (${r.ms} ms)` : 'Server not reachable';
}

// ================= navigation =================
function showPage(p) {
  page = p;
  PAGES.forEach((n) => { $('page-' + n).hidden = n !== p; });
  document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('on', b.dataset.page === p));
  if (p === 'stats') loadStats();
  if (p === 'shop' && !shop && !shopSample) loadShop();
}

// ================= library =================
function refreshLibrary() {
  const sel = selected();
  $('libEmpty').hidden = cfg.Builds.length > 0;
  $('buildName').textContent = sel ? sel.Name : 'No build yet';
  $('buildPath').textContent = sel ? sel.Path : 'Add one in the library';
  $('buildStats').textContent = cfg.Launches === 0 ? 'Not played yet.'
    : `Last played ${cfg.LastPlayed}\nStarted ${cfg.Launches} time${cfg.Launches === 1 ? '' : 's'}`;
  renderLibrary();
}

async function renderLibrary() {
  const sel = selected();
  const states = await Promise.all(cfg.Builds.map((b) => exeOk(b.Path)));
  $('libGrid').innerHTML = cfg.Builds.map((b, i) => {
    const isDef = sel && sel.Path === b.Path, ok = states[i];
    const state = !ok ? '<div class="state err">Game files not found here</div>'
      : isDef ? '<div class="state def">Default build</div>' : '<div class="state muted">Ready</div>';
    return `<div class="glass lib-card">
      <div class="name">${esc(b.Name)}</div>
      <div class="muted tiny ellipsis">${esc(b.Path)}</div>${state}
      <div class="row" style="margin-top:10px">
        <button class="btn primary" data-act="launch" data-i="${i}" ${ok ? '' : 'disabled'}>Launch</button>
        <button class="btn ghost" data-act="default" data-i="${i}" ${isDef ? 'disabled' : ''}>${isDef ? 'Default' : 'Make default'}</button>
      </div>
      <div class="row">
        <button class="btn ghost" data-act="folder" data-i="${i}">Folder</button>
        <button class="btn link" data-act="remove" data-i="${i}">Remove</button>
      </div></div>`;
  }).join('');
}

async function addBuild() {
  const r = await vx.pickBuild();
  if (r.canceled) return;
  if (r.error) return toast('That folder has no FortniteClient-Win64-Shipping.exe. Pick the folder that contains FortniteGame.', true);
  if (cfg.Builds.some((b) => b.Path.toLowerCase() === r.path.toLowerCase())) return toast('That build is already in your library.');
  cfg.Builds.push({ Name: r.name, Path: r.path });
  if (!cfg.SelectedBuild) cfg.SelectedBuild = r.path;
  await save(); refreshLibrary(); toast('Build added.');
}

function requestLaunch(b) {
  if (!b) { toast('Add a build to your library first.', true); return showPage('library'); }
  if (cfg.ConfirmLaunch) {
    confirmBuild = b;
    $('modalTitle').textContent = 'Start ' + b.Name + '?';
    $('modal').hidden = false;
  } else launchBuild(b);
}

async function launchBuild(b) {
  const r = await vx.launch({ path: b.Path, args: cfg.LaunchArgs, highPriority: cfg.HighPriority });
  if (!r.ok) return toast("Couldn't start the game: " + (r.error || 'unknown error'), true);
  if (cfg.MinimizeOnLaunch) vx.minimize();
  cfg.Launches++; cfg.LastPlayed = new Date().toLocaleString();
  await save(); refreshLibrary();
  toast('Fortnite is starting.');
  if (cfg.CloseOnLaunch) setTimeout(() => vx.close(), 400);
}

// ================= item shop =================
function parseItem(o) {
  return { id: str(o, 'id') || '', name: str(o, 'name') || '', type: str(o, 'type') || '', rarity: str(o, 'rarity') || '',
    section: str(o, 'section') || '', imageUrl: str(o, 'imageUrl') || '', price: Math.round(Number(ci(o, 'price')) || 0), owned: ci(o, 'owned') === true };
}

async function loadShop() {
  shopLoading = true; $('shopBusy').hidden = false; $('shopEmpty').hidden = true;
  const res = await api('GET', '/api/shop', { token: cfg.Token });
  shopLoading = false; $('shopBusy').hidden = true;
  let msg = null;
  if ([404, 501, 405].includes(res.status)) msg = "The shop isn't set up on the server yet.";
  else if (res.status === 401) msg = 'Your session expired. Sign out and sign in again.';
  else if (res.error === 'timeout') msg = 'The shop took too long to answer.';
  else if (res.error) msg = "Can't reach the shop right now.";
  else if (!res.ok) msg = `The shop answered with an error (${res.status}).`;
  else {
    const j = res.json;
    if (Array.isArray(j)) shop = { items: j.map(parseItem), refreshesAt: null, vbucks: 0 };
    else if (j && typeof j === 'object') {
      const items = ci(j, 'items');
      shop = { items: Array.isArray(items) ? items.map(parseItem) : [], refreshesAt: str(j, 'refreshesAt') ? new Date(str(j, 'refreshesAt')) : null,
        vbucks: Math.round(Number(ci(j, 'vbucks')) || 0) };
    } else msg = "The shop sent data the launcher can't read.";
  }
  if (msg) {
    shop = null;
    $('shopGrid').innerHTML = ''; $('shopTools').hidden = true; $('shopTimer').textContent = '';
    $('shopEmptyTitle').textContent = 'Shop not connected';
    $('shopEmptyText').textContent = msg + ' Once the backend serves /api/shop, items will show up here by themselves.';
    $('shopEmpty').hidden = false;
    return;
  }
  balance = shop.vbucks;
  applyShop();
}

function sampleShop() {
  shopSample = true; balance = 2500;
  const i = (id, name, type, rarity, section, price) => ({ id, name, type, rarity, section, imageUrl: '', price, owned: false });
  shop = { vbucks: balance, refreshesAt: new Date(Date.now() + (5 * 60 + 12) * 60000), items: [
    i('s1', 'Violet Drifter', 'Outfit', 'Legendary', 'Featured', 2000), i('s2', 'Nightfall Edge', 'Pickaxe', 'Epic', 'Featured', 1200),
    i('s3', 'Static Wing', 'Glider', 'Rare', 'Featured', 800), i('s4', 'Ghost Circuit', 'Outfit', 'Epic', 'Featured', 1500),
    i('s5', 'Pop Step', 'Emote', 'Uncommon', 'Daily', 200), i('s6', 'Coil', 'Back bling', 'Rare', 'Daily', 500),
    i('s7', 'Rust Runner', 'Outfit', 'Uncommon', 'Daily', 800), i('s8', 'Chrome Wrap', 'Wrap', 'Rare', 'Daily', 300)] };
  applyShop();
  toast('Showing sample items. Nothing here comes from the server.');
}

function applyShop() {
  $('shopEmpty').hidden = true; $('shopTools').hidden = false;
  shopSection = 'All';
  buildChips(); renderShop(); updateBalance(); updateShopTimer();
}
const updateBalance = () => { $('balanceText').textContent = balance.toLocaleString('en-US'); };
const secOf = (it) => (it.section && it.section.trim()) || 'Featured';

function buildChips() {
  const names = ['All', ...new Set(shop.items.map(secOf))];
  $('chipRow').innerHTML = names.map((n) => `<button class="chip ${n === shopSection ? 'on' : ''}" data-chip="${esc(n)}">${esc(n)}</button>`).join('');
}

function updateShopTimer() {
  const el = $('shopTimer');
  if (!shop || !shop.refreshesAt) { el.textContent = shopSample ? 'Sample preview' : ''; return; }
  const left = Math.floor((shop.refreshesAt - Date.now()) / 1000);
  const txt = left <= 0 ? 'The shop is changing. Press Refresh.' : `New items in ${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m`;
  el.textContent = shopSample ? txt + ' (sample)' : txt;
}
setInterval(() => { if (page === 'shop') updateShopTimer(); }, 1000);

const rarityColor = (r) => ({ uncommon: '#4CD964', rare: '#3D9BFF', epic: '#B14DFF', legendary: '#FFB23D' })[(r || '').toLowerCase()] || '#9AA0B5';

function renderShop() {
  if (!shop) return;
  const q = $('shopSearch').value.trim().toLowerCase();
  const items = shop.items.filter((it) => (shopSection === 'All' || secOf(it) === shopSection) && (!q || it.name.toLowerCase().includes(q)));
  $('shopGrid').innerHTML = items.map((it) => {
    const rc = rarityColor(it.rarity);
    const rgb = hexToRgb(rc);
    const img = /^https?:\/\//i.test(it.imageUrl) ? `<img src="${esc(it.imageUrl)}" alt="" onerror="this.remove()">` : '';
    const action = it.owned ? '<span class="owned">Owned</span>'
      : `<button class="btn primary" data-buy="${esc(it.id)}">Buy</button>`;
    return `<div class="glass shop-card">
      <div class="art" style="background:linear-gradient(135deg, rgba(${rgb},.78), rgba(${rgb},.16))"><span>${esc((it.name[0] || '?').toUpperCase())}</span>${img}</div>
      <div class="iname">${esc(it.name)}</div>
      <div class="irar" style="color:${rc}">${esc((it.rarity + ' ' + it.type).trim())}</div>
      <div class="bottom"><div class="price"><span class="coin"></span>${it.price.toLocaleString('en-US')}</div>${action}</div></div>`;
  }).join('');
}

async function buy(id, btn) {
  const it = shop && shop.items.find((x) => x.id === id);
  if (!it) return;
  btn.disabled = true;
  if (shopSample) {
    if (balance < it.price) { toast('Not enough V-Bucks (sample).', true); btn.disabled = false; return; }
    balance -= it.price; it.owned = true; toast('Sample purchase: ' + it.name);
  } else {
    const res = await api('POST', '/api/shop/purchase', { token: cfg.Token, body: { itemId: id } });
    if (!res.ok) {
      toast(res.error ? "Couldn't complete the purchase. Nothing was charged." : failText(res), true);
      btn.disabled = false; return;
    }
    it.owned = true;
    const v = ci(res.json, 'vbucks');
    balance = typeof v === 'number' ? Math.round(v) : Math.max(0, balance - it.price);
    toast(`${it.name} is yours.`);
  }
  updateBalance(); renderShop();
}

// ================= stats =================
async function loadStats() {
  if (statsLoading) return;
  statsLoading = true;
  const [a, b] = await Promise.all([api('GET', '/api/stats', { token: cfg.Token, timeout: 30000 }), api('GET', '/api/matches/pending', { token: cfg.Token, timeout: 30000 })]);
  statsLoading = false;
  stats = a.ok ? a.json : null; matches = b.ok ? b.json : null;
  const labels = [['V-Bucks', 'vbucks'], ['Wins', 'wins'], ['Kills', 'kills'], ['Matches played', 'matches'], ['K/D', 'kd'], ['Level', 'level']];
  $('statGrid').innerHTML = labels.map(([l, k]) => {
    const v = ci(stats, k);
    return `<div class="glass"><div class="num">${typeof v === 'number' ? num(v) : '-'}</div><div class="muted">${l}</div></div>`;
  }).join('');
  const ml = $('matchList');
  if (Array.isArray(matches)) {
    const rows = matches.filter((m) => m && typeof m === 'object').map((m) => {
      const f = (k) => { const v = ci(m, k); return v == null ? '' : String(v); };
      return `<div class="glass match">${esc(f('mode'))} &nbsp; ${esc(f('region'))} &nbsp; ${esc(f('players'))} players &nbsp; ${esc(f('status'))}</div>`;
    });
    ml.innerHTML = rows.length ? rows.join('') : '<div>No matches pending.</div>';
  } else ml.innerHTML = '<div class="muted">Matches aren\'t available from the server yet.</div>';
  $('statsNote').textContent = stats == null ? "Stats aren't available. Your server needs /api/stats."
    : 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function applyStatsTimer() {
  clearInterval(statsTimer);
  if (cfg.RefreshSeconds > 0) statsTimer = setInterval(() => { if (!$('main').hidden) loadStats(); }, cfg.RefreshSeconds * 1000);
}

// ================= settings =================
function bindSettings() {
  $('swatchRow').innerHTML = SWATCHES.map((h) => `<button class="swatch" data-hex="${h}" style="background:${h}"></button>`).join('');
  const chk = (id, key, after) => { const el = $(id); el.checked = !!cfg[key]; el.onchange = () => { cfg[key] = el.checked; save(); after && after(); }; };
  const sel = (id, key, after, toNum = true) => { const el = $(id); el.value = String(cfg[key]); el.onchange = () => { cfg[key] = toNum ? Number(el.value) : el.value; save(); after && after(); }; };
  chk('optClose', 'CloseOnLaunch');
  chk('optSnow', 'Snow', applySnow);
  chk('optOnTop', 'OnTop', () => vx.setOnTop(cfg.OnTop));
  chk('optSounds', 'Sounds');
  chk('optConfirm', 'ConfirmLaunch');
  chk('optMinimize', 'MinimizeOnLaunch');
  chk('optPriority', 'HighPriority');
  chk('optRemember', 'RememberEmail', () => { if (!cfg.RememberEmail) { cfg.Email = ''; save(); } });
  sel('optWindowSize', 'WindowSize', () => vx.setSize(cfg.WindowSize));
  sel('optStartPage', 'StartPage');
  sel('optToast', 'ToastSeconds');
  sel('optRefresh', 'RefreshSeconds', applyStatsTimer);
  const strength = $('optBgStrength');
  strength.value = cfg.BackgroundStrength;
  strength.oninput = () => { cfg.BackgroundStrength = Number(strength.value); $('bg').style.opacity = cfg.BackgroundStrength / 100; };
  strength.onchange = save;
  const args = $('optArgs');
  args.value = cfg.LaunchArgs || '';
  args.oninput = () => { cfg.LaunchArgs = args.value; save(); };
}

// ================= events =================
document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.page) return showPage(t.dataset.page);
  if (t.dataset.go) return showPage(t.dataset.go);
  if (t.dataset.chip) { shopSection = t.dataset.chip; buildChips(); return renderShop(); }
  if (t.dataset.buy) return buy(t.dataset.buy, t);
  if (t.dataset.hex) { cfg.AccentHex = t.dataset.hex; applyAccent(); return save(); }
  if (t.dataset.act) {
    const b = cfg.Builds[Number(t.dataset.i)];
    if (!b) return;
    switch (t.dataset.act) {
      case 'launch': return requestLaunch(b);
      case 'default': cfg.SelectedBuild = b.Path; await save(); return refreshLibrary();
      case 'folder': return vx.openPath(b.Path);
      case 'remove':
        cfg.Builds = cfg.Builds.filter((x) => x !== b);
        if (cfg.SelectedBuild === b.Path) cfg.SelectedBuild = cfg.Builds[0] ? cfg.Builds[0].Path : '';
        await save(); return refreshLibrary();
    }
  }
});
$('shopSearch').addEventListener('input', renderShop);
$('tabLogin').onclick = () => setMode(false);
$('tabRegister').onclick = () => setMode(true);
$('submitBtn').onclick = submit;
$('passBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
$('playBtn').onclick = () => requestLaunch(selected());
$('addBuildBtn').onclick = addBuild;
$('refreshShop').onclick = () => { shopSample = false; loadShop(); };
$('shopRetry').onclick = () => { shopSample = false; loadShop(); };
$('shopSample').onclick = sampleShop;
$('refreshStats').onclick = loadStats;
$('discordBtn').onclick = () => vx.openUrl('https://discord.gg/2AURwvB6yU');
$('logoutBtn').onclick = logout;
$('resetCounter').onclick = () => { cfg.Launches = 0; cfg.LastPlayed = ''; save(); refreshLibrary(); };
$('openSettings').onclick = () => vx.openSettingsFolder();
$('bgPick').onclick = async () => { const f = await vx.pickImage(); if (f) { cfg.Background = f; await save(); applyBackground(); } };
$('bgReset').onclick = () => { cfg.Background = ''; save(); applyBackground(); };
$('modalOk').onclick = () => { $('modal').hidden = true; const b = confirmBuild; confirmBuild = null; if (b) launchBuild(b); };
$('modalCancel').onclick = () => { $('modal').hidden = true; confirmBuild = null; };

// ================= start =================
(async function init() {
  cfg = await vx.getSettings();
  applyAccent();
  snowResize(); applySnow();
  applyBackground();
  bindSettings(); applyAccent();
  season = await vx.seasonUrl();
  if (season) {
    $('heroArt').style.backgroundImage = `url("${season}")`;
    $('statsArt').style.backgroundImage = `url("${season}")`;
  } else $('heroArt').style.display = 'none';
  vx.setOnTop(!!cfg.OnTop);
  if (cfg.RememberEmail && cfg.Email) $('emailBox').value = cfg.Email;
  setMode(false);
  restore();
})();
