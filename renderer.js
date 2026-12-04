const $ = (s) => document.querySelector(s);
const accList = $('#accounts');
const tip = $('#tip');
const menu = $('#menu');

let accounts = [];      // { id, name, color, avatar, running, firstRun, proxyLabel }
let info = {};
let menuTarget = null;
const opening = new Set();

const byId = (id) => accounts.find((a) => a.id === id);
const itemEl = (id) => accList.querySelector(`.acc[data-id="${id}"]`);

function initials(name) {
  const w = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase();
}

// ================= Toast / tooltip / hộp thoại =================
let toastTimer;
function toast(msg, ms = 4000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function bindTip(el, text) {
  el.addEventListener('mouseenter', () => {
    const t = typeof text === 'function' ? text() : text;
    if (!t) return;
    tip.textContent = t;
    tip.classList.add('show');
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2)) + 'px';
    tip.style.top = r.top - th - 8 + 'px';
  });
  el.addEventListener('mouseleave', () => tip.classList.remove('show'));
  el.addEventListener('mousedown', () => tip.classList.remove('show'));
}

function dialog({ title, text = '', input = null, okText = 'Đồng ý', danger = false, cancel = true }) {
  return new Promise((resolve) => {
    const bg = $('#modalBg'), inp = $('#mInput'), ok = $('#mOk'), cc = $('#mCancel');
    $('#mTitle').textContent = title;
    $('#mText').textContent = text;
    inp.style.display = input === null ? 'none' : 'block';
    inp.value = input ?? '';
    ok.textContent = okText;
    ok.className = 'btn ' + (danger ? 'danger' : 'primary');
    cc.style.display = cancel ? '' : 'none';
    bg.classList.add('show');
    setTimeout(() => { (input === null ? ok : inp).focus(); if (input !== null) inp.select(); }, 30);
    const done = (val) => {
      bg.classList.remove('show');
      ok.onclick = cc.onclick = bg.onclick = document.onkeydown = null;
      resolve(val);
    };
    ok.onclick = () => done(input === null ? true : inp.value.trim());
    cc.onclick = () => done(input === null ? false : null);
    bg.onclick = (e) => { if (e.target === bg && cancel) cc.onclick(); };
    document.onkeydown = (e) => {
      if (e.key === 'Escape' && cancel) cc.onclick();
      if (e.key === 'Enter') ok.onclick();
    };
  });
}

function busy(text) { $('#busyText').textContent = text; $('#busy').classList.add('show'); }
function unbusy() { $('#busy').classList.remove('show'); }

// ================= Vẽ danh sách =================
function subOf(a) {
  if (opening.has(a.id)) return ['', 'Đang mở Telegram…'];
  if (a.running) return ['on', 'Đang mở' + (a.proxyLabel ? ' · có proxy' : '')];
  if (a.firstRun) return ['new', 'Chưa mở lần nào · bấm Mở để đăng nhập'];
  return ['', 'Sẵn sàng' + (a.proxyLabel ? ' · có proxy' : '')];
}

function paintItem(a) {
  const el = itemEl(a.id);
  if (!el) return;
  const av = el.querySelector('.avatar');
  if (a.avatar) {
    av.style.background = `${a.color} url("${a.avatar}")`;
    av.classList.add('img');
    av.textContent = '';
  } else {
    av.style.background = a.color;
    av.classList.remove('img');
    av.textContent = initials(a.name);
  }
  el.querySelector('.nm').textContent = a.name;
  const [cls, text] = subOf(a);
  const sub = el.querySelector('.sub');
  sub.className = 'sub ' + cls;
  sub.textContent = text;
  el.querySelector('.dot').className = 'dot ' + (a.running ? 'on' : a.firstRun ? 'new' : '');
  el.classList.toggle('running', !!a.running);
  const btn = el.querySelector('.open-btn');
  btn.disabled = opening.has(a.id);
  btn.textContent = opening.has(a.id) ? 'Đang mở…' : a.running ? 'Hiện' : 'Mở';
  btn.classList.toggle('focus', !!a.running && !opening.has(a.id));
}

function makeItem(a) {
  const el = document.createElement('div');
  el.className = 'acc';
  el.dataset.id = a.id;
  el.draggable = true;
  el.innerHTML = `
    <div class="av-wrap pickable"><div class="avatar"></div><span class="dot"></span></div>
    <div class="row-text"><div class="nm"></div><div class="sub"></div></div>
    <button class="more"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
    <button class="open-btn">Mở</button>`;

  el.querySelector('.open-btn').onclick = (e) => { e.stopPropagation(); openAccount(a.id); };
  el.ondblclick = () => openAccount(a.id);
  el.oncontextmenu = (e) => { e.preventDefault(); openMenu(a.id, e.clientX, e.clientY); };
  const more = el.querySelector('.more');
  more.onclick = (e) => {
    e.stopPropagation();
    const r = more.getBoundingClientRect();
    openMenu(a.id, r.right - 210, r.bottom + 4);
  };
  bindTip(more, 'Tuỳ chọn');
  const avw = el.querySelector('.av-wrap');
  avw.onclick = (e) => { e.stopPropagation(); pickAvatar(a.id); };
  avw.ondblclick = (e) => e.stopPropagation();
  bindTip(avw, 'Bấm để đổi ảnh đại diện (hoặc kéo ảnh thả vào đây)');
  bindTip(el.querySelector('.sub'), () => (byId(a.id)?.proxyLabel ? 'Proxy: ' + byId(a.id).proxyLabel : ''));

  // Kéo thả: sắp xếp tài khoản, hoặc thả ảnh để làm ảnh đại diện
  const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  el.ondragstart = (e) => { el.classList.add('dragging'); e.dataTransfer.setData('text/plain', a.id); };
  el.ondragend = () => { el.classList.remove('dragging'); accList.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target')); };
  el.ondragover = (e) => { e.preventDefault(); el.classList.add(isFileDrag(e) ? 'file-over' : 'drop-target'); };
  el.ondragleave = () => el.classList.remove('drop-target', 'file-over');
  el.ondrop = async (e) => {
    e.preventDefault();
    el.classList.remove('drop-target', 'file-over');
    if (isFileDrag(e)) {
      const f = e.dataTransfer.files[0];
      const p = f && window.api.pathForFile(f);
      if (!p) return;
      const res = await window.api.setAvatarFile(a.id, p);
      if (res.ok) { byId(a.id).avatar = res.avatar; paintItem(byId(a.id)); toast('Đã đổi ảnh đại diện.'); }
      else toast('File này không phải ảnh hợp lệ.');
      return;
    }
    const from = accounts.findIndex((x) => x.id === e.dataTransfer.getData('text/plain'));
    const to = accounts.findIndex((x) => x.id === a.id);
    if (from < 0 || from === to) return;
    const [m] = accounts.splice(from, 1);
    accounts.splice(to, 0, m);
    accounts.forEach((x) => accList.appendChild(itemEl(x.id)));
    window.api.reorder(accounts.map((x) => x.id));
  };

  accList.appendChild(el);
  paintItem(a);
}

function renderMain() {
  const box = $('#mainList');
  box.innerHTML = `
    <div class="acc">
      <div class="av-wrap"><div class="avatar main">T</div><span class="dot"></span></div>
      <div class="row-text"><div class="nm">Telegram chính</div><div class="sub"></div></div>
      <button class="open-btn">Mở</button>
    </div>`;
  paintMain();
  box.querySelector('.open-btn').onclick = async () => {
    const r = await window.api.openMain();
    toast(r.ok ? 'Đang mở Telegram chính…' : 'Không tìm thấy Telegram Desktop trên máy.');
  };
}
function paintMain() {
  const box = $('#mainList');
  const sub = box.querySelector('.sub'), dot = box.querySelector('.dot'), btn = box.querySelector('.open-btn');
  if (!sub) return;
  if (!info.telegramInstalled) { sub.textContent = 'Chưa tìm thấy Telegram Desktop'; sub.className = 'sub new'; }
  else if (info.mainRunning) { sub.textContent = 'Đang mở · tài khoản Telegram cài sẵn trên máy'; sub.className = 'sub on'; }
  else { sub.textContent = 'Tài khoản Telegram cài sẵn trên máy'; sub.className = 'sub'; }
  dot.className = 'dot ' + (info.mainRunning ? 'on' : '');
  btn.disabled = !info.telegramInstalled;
  btn.textContent = info.mainRunning ? 'Hiện' : 'Mở';
  btn.classList.toggle('focus', !!info.mainRunning);
}

function renderList() {
  accList.innerHTML = '';
  accounts.forEach(makeItem);
  $('#empty').classList.toggle('show', accounts.length === 0);
  $('#accCount').textContent = accounts.length || '';
  updateRunning();
}

function updateRunning() {
  const n = accounts.filter((a) => a.running).length + (info.mainRunning ? 1 : 0);
  const pill = $('#totalRunning');
  pill.textContent = `● ${n} đang mở`;
  pill.classList.toggle('show', n > 0);
}

function renderBanner() {
  const b = $('#banner'), t = $('#bannerText'), btn = $('#bannerBtn');
  b.className = 'banner';
  if (!info.telegramInstalled) {
    b.classList.add('show', 'warn');
    t.innerHTML = '<b>Chưa tìm thấy Telegram Desktop.</b> Hãy cài Telegram Desktop, hoặc chỉ cho app biết file Telegram.exe nằm ở đâu.';
    btn.textContent = 'Chọn Telegram.exe';
    btn.onclick = pickTelegram;
  }
}

async function refreshAll() {
  [info, accounts] = await Promise.all([window.api.info(), window.api.list()]);
  renderMain();
  renderList();
  renderBanner();
}

// Cập nhật trạng thái mỗi 2 giây
setInterval(async () => {
  const st = await window.api.status();
  let changed = false;
  for (const a of accounts) {
    const r = !!st.accounts[a.id];
    if (r !== !!a.running) { a.running = r; if (r) a.firstRun = false; changed = true; paintItem(a); }
  }
  if (!!st.main !== !!info.mainRunning) { info.mainRunning = !!st.main; changed = true; paintMain(); }
  if (changed) updateRunning();
}, 2000);

// ================= Chức năng =================
async function openAccount(id) {
  const a = byId(id);
  if (!a || opening.has(id)) return;
  opening.add(id);
  paintItem(a);
  const first = a.firstRun;
  const r = await window.api.open(id);
  setTimeout(() => { opening.delete(id); paintItem(a); }, 1500);
  if (r.ok) {
    a.firstRun = false;
    toast(first
      ? `Đang mở “${a.name}”. Đăng nhập bằng mã QR (Telegram trên điện thoại → Cài đặt → Thiết bị → Liên kết thiết bị máy tính) hoặc bằng số điện thoại.`
      : `Đang mở “${a.name}”…`, first ? 9000 : 2500);
  } else if (r.error === 'notelegram') {
    opening.delete(id); paintItem(a);
    renderBanner();
    toast('Chưa tìm thấy Telegram Desktop. Bấm “Chọn Telegram.exe” ở đầu app.');
  }
}

async function closeAccount(id) {
  const a = byId(id);
  const r = await window.api.close(id);
  if (r.ok) { a.running = false; paintItem(a); updateRunning(); toast(r.closed ? `Đã đóng “${a.name}”.` : `“${a.name}” đang không mở.`); }
}

async function addAccount() {
  const name = await dialog({
    title: 'Thêm tài khoản Telegram',
    text: 'Đặt một cái tên để dễ nhận ra, ví dụ: Công việc, Bán hàng, Cá nhân…',
    input: 'Telegram ' + (accounts.length + 1),
    okText: 'Tạo và mở'
  });
  if (!name) return;
  const r = await window.api.add(name);
  if (!r.ok) return toast('Không tạo được tài khoản.');
  await refreshAll();
  openAccount(r.id);
}

async function renameAccount(id) {
  const a = byId(id);
  const name = await dialog({ title: 'Đổi tên', input: a.name, okText: 'Lưu' });
  if (!name) return;
  if (await window.api.rename(id, name)) { a.name = name; paintItem(a); }
}

async function pickAvatar(id) {
  const a = byId(id);
  const res = await window.api.pickAvatar(id);
  if (res.ok) { a.avatar = res.avatar; paintItem(a); toast('Đã đổi ảnh đại diện.'); }
  else if (!res.canceled) toast('Không đọc được ảnh này, hãy chọn ảnh khác.');
}

async function clearAvatar(id) {
  const a = byId(id);
  if (await window.api.clearAvatar(id)) { a.avatar = null; paintItem(a); }
}

async function removeAccount(id) {
  const a = byId(id);
  const ok = await dialog({
    title: `Xoá “${a.name}”?`,
    text: 'Telegram của tài khoản này sẽ bị đóng và toàn bộ dữ liệu của nó trên máy sẽ bị xoá. Các tài khoản khác không bị ảnh hưởng.\n\n' +
          'Lưu ý: phiên đăng nhập vẫn còn trong danh sách thiết bị của Telegram. Muốn chấm dứt hẳn, vào Telegram trên điện thoại → Cài đặt → Thiết bị → kết thúc phiên này.',
    okText: 'Xoá', danger: true
  });
  if (!ok) return;
  busy('Đang xoá tài khoản…');
  const r = await window.api.remove(id);
  unbusy();
  if (!r.ok) {
    return dialog({
      title: 'Chưa xoá được',
      text: 'Một số file của tài khoản này đang bị Telegram giữ. Hãy đóng hẳn Telegram của tài khoản đó (cả biểu tượng ở khay hệ thống) rồi thử lại.',
      okText: 'Đã hiểu', cancel: false
    });
  }
  await refreshAll();
  toast(`Đã xoá “${a.name}”.`);
}

async function pickTelegram() {
  const r = await window.api.pickTelegram();
  if (r.ok) { await refreshAll(); toast('Đã lưu vị trí Telegram Desktop.'); }
  else if (r.error === 'notexe') toast('Hãy chọn đúng file Telegram.exe.');
}

async function openAll() {
  if (!accounts.length) return toast('Chưa có tài khoản phụ nào.');
  const list = accounts.filter((a) => !a.running);
  if (!list.length) return toast('Tất cả tài khoản phụ đều đang mở.');
  for (const a of list) { await openAccount(a.id); await new Promise((r) => setTimeout(r, 600)); }
}

// ================= Proxy =================
function parseProxy(str) {
  const s = (str || '').trim();
  const out = { type: null, host: '', port: '', user: '', pass: '', secret: '' };
  const link = s.match(/^(?:tg:\/\/|https?:\/\/t\.me\/)(socks|proxy)\?(.+)$/i);
  if (link) {
    const q = new URLSearchParams(link[2]);
    out.type = link[1].toLowerCase() === 'proxy' ? 'mtproto' : 'socks5';
    out.host = q.get('server') || ''; out.port = q.get('port') || '';
    out.user = q.get('user') || ''; out.pass = q.get('pass') || ''; out.secret = q.get('secret') || '';
    return out;
  }
  let rest = s.replace(/^socks5h?:\/\//i, '');
  if (rest.includes('@')) {
    const at = rest.lastIndexOf('@');
    const cred = rest.slice(0, at); rest = rest.slice(at + 1);
    const ci = cred.indexOf(':');
    out.user = ci < 0 ? cred : cred.slice(0, ci);
    out.pass = ci < 0 ? '' : cred.slice(ci + 1);
    [out.host, out.port = ''] = rest.split(':');
  } else {
    const p = rest.split(':');
    out.host = p[0] || ''; out.port = p[1] || ''; out.user = p[2] || ''; out.pass = p.slice(3).join(':');
  }
  return out;
}

function proxyDialog(acc) {
  return new Promise((resolve) => {
    const bg = $('#proxyBg');
    const f = { paste: $('#pxPaste'), host: $('#pxHost'), port: $('#pxPort'), user: $('#pxUser'), pass: $('#pxPass'), secret: $('#pxSecret') };
    let type = 'socks5';
    $('#pxTitle').textContent = `Gắn proxy cho “${acc.name}”`;
    Object.values(f).forEach((i) => { i.value = ''; });
    $('#pxErr').textContent = '';
    const setType = (t) => {
      type = t;
      $('#pxType').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === t));
      $('#pxAuth').style.display = t === 'socks5' ? '' : 'none';
      $('#pxSecretWrap').style.display = t === 'mtproto' ? '' : 'none';
      f.port.placeholder = t === 'mtproto' ? '443' : '1080';
    };
    setType('socks5');
    $('#pxType').onclick = (e) => { if (e.target.dataset.v) setType(e.target.dataset.v); };
    f.paste.oninput = () => {
      const p = parseProxy(f.paste.value);
      if (p.type) setType(p.type);
      f.host.value = p.host; f.port.value = p.port;
      f.user.value = p.user; f.pass.value = p.pass; f.secret.value = p.secret;
    };
    const close = (v) => { bg.classList.remove('show'); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', onKey, true);
    $('#pxCancel').onclick = () => close(null);
    bg.onclick = (e) => { if (e.target === bg) close(null); };
    $('#pxOk').onclick = () => {
      const cfg = { type, host: f.host.value.trim(), port: f.port.value.trim(), user: f.user.value.trim(), pass: f.pass.value, secret: f.secret.value.trim() };
      if (!/^[A-Za-z0-9.\-]{1,253}$/.test(cfg.host)) return ($('#pxErr').textContent = 'Địa chỉ proxy chưa đúng.');
      const p = Number(cfg.port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) return ($('#pxErr').textContent = 'Cổng phải là số từ 1 đến 65535.');
      if (type === 'mtproto' && cfg.secret.length < 16) return ($('#pxErr').textContent = 'Proxy MTProto cần có secret.');
      close(cfg);
    };
    bg.classList.add('show');
    setTimeout(() => f.paste.focus(), 30);
  });
}

async function setProxy(id) {
  const a = byId(id);
  const cfg = await proxyDialog(a);
  if (!cfg) return;
  const r = await window.api.proxy(id, cfg);
  if (r.ok) {
    a.proxyLabel = r.label;
    paintItem(a);
    toast('Đã gửi proxy vào Telegram. Trong cửa sổ Telegram vừa hiện, bấm “Enable / Bật” để dùng.', 7000);
  } else if (r.error === 'notelegram') toast('Chưa tìm thấy Telegram Desktop.');
  else toast('Thông tin proxy chưa hợp lệ.');
}

// ================= Menu ⋯ =================
function openMenu(id, x, y) {
  menuTarget = id;
  tip.classList.remove('show');
  const a = byId(id);
  $('#miNoAvatar').style.display = a?.avatar ? '' : 'none';
  $('#miClose').style.display = a?.running ? '' : 'none';
  menu.classList.add('show');
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px';
}
menu.onclick = (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  menu.classList.remove('show');
  const id = menuTarget;
  if (act === 'open') openAccount(id);
  if (act === 'close') closeAccount(id);
  if (act === 'rename') renameAccount(id);
  if (act === 'avatar') pickAvatar(id);
  if (act === 'noavatar') clearAvatar(id);
  if (act === 'proxy') setProxy(id);
  if (act === 'folder') window.api.openFolder(id);
  if (act === 'remove') removeAccount(id);
};
document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target)) menu.classList.remove('show'); });
window.addEventListener('blur', () => menu.classList.remove('show'));

// ================= Khởi động =================
$('#addBtn').onclick = addAccount;
$('#openAllBtn').onclick = openAll;
$('#settingsBtn').onclick = pickTelegram;
bindTip($('#settingsBtn'), () => 'Chọn vị trí Telegram.exe' + (info.telegramPath ? ` (hiện tại: ${info.telegramPath})` : ''));

refreshAll().finally(() => requestAnimationFrame(() => document.body.classList.remove('preload')));
