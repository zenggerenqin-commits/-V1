// ============ 前端主程序 ============
const S = { me: null, products: [], summary: null };
const $app = document.getElementById('app');
const fmt = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const fmtQ = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
const d10 = (v) => (v ? String(v).slice(0, 10) : '');
const dt = (v) => (v ? new Date(v).toLocaleString('sv-SE', { timeZone: 'Asia/Ulaanbaatar' }).slice(0, 16) : '');
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

async function api(method, url, body) {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  if (r.status === 401 && !url.includes('/login')) { S.me = null; location.hash = '#/login'; throw new Error(data?.error || '401'); }
  if (!r.ok) { const e = new Error(data?.error || ('HTTP ' + r.status)); e.status = r.status; e.data = data; throw e; }
  return data;
}
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
function status(st) { return `<span class="status s-${st}">${th('st_' + st)}</span>`; }
function typeLabel(tp) { return `<span class="type-${tp}">${th(tp)}</span>`; }
function coName(c) { return th(c); }
const isRole = (...r) => S.me && r.includes(S.me.role);
const myCompanies = () => (isRole('admin', 'boss') ? ['AJ', 'BE'] : S.me.companies || []);
const prodById = (id) => S.products.find((p) => p.id === +id);

// ---------- 外框 ----------
function shell(active, inner) {
  const u = S.me;
  const todo = S.summary?.todo || 0;
  const pu = S.summary?.pendingUsers || 0;
  const nav = [
    ['home', '#/home', th('home') + (todo ? `<span class="badge">${todo}</span>` : '')],
    ['docs', '#/docs', th('docs')],
    ['stock', '#/stock', th('stock')],
  ];
  if (isRole('admin')) {
    nav.push(['products', '#/products', th('products')]);
    nav.push(['users', '#/users', th('users') + (pu ? `<span class="badge">${pu}</span>` : '')]);
  }
  nav.push(['me', '#/me', th('me')]);
  return `
  <header class="top">
    <div class="title">${th('appTitle')}</div>
    <select id="langSel" title="Хэл / 语言">
      <option value="mn" ${LANG === 'mn' ? 'selected' : ''}>Монгол</option>
      <option value="bi" ${LANG === 'bi' ? 'selected' : ''}>Монгол / 中文</option>
    </select>
    <div class="who hide-m">${esc(u.name)}<br>${esc(t('role_' + u.role))}</div>
  </header>
  <nav class="nav">${nav.map(([k, h, l]) => `<a href="${h}" class="${k === active ? 'on' : ''}">${l}</a>`).join('')}</nav>
  <main>${inner}</main>`;
}
function bindShell() {
  const sel = document.getElementById('langSel');
  if (sel) sel.onchange = () => {
    localStorage.setItem('inv_lang', sel.value);
    window.LANG = sel.value;
    if (S.me) api('PUT', '/api/me/lang', { lang: sel.value }).catch(() => {});
    route();
  };
}
async function refreshSummary() {
  try { S.summary = await api('GET', '/api/summary'); } catch {}
}

// ---------- 路由 ----------
async function route() {
  const h = location.hash || '#/home';
  const [, page, arg, arg2] = h.split('/');
  if (!S.me && !['login', 'register'].includes(page)) {
    try { S.me = (await api('GET', '/api/me')).user; } catch { location.hash = '#/login'; return renderLogin(); }
  }
  if (S.me && !S.products.length) S.products = await api('GET', '/api/products').catch(() => []);
  try {
    switch (page) {
      case 'login': return renderLogin();
      case 'register': return renderRegister();
      case 'docs': await refreshSummary(); return renderDocs();
      case 'new': return renderForm(null, arg);
      case 'edit': return renderForm(+arg);
      case 'doc': await refreshSummary(); return renderDoc(+arg);
      case 'print': return renderPrint(+arg);
      case 'stock': await refreshSummary(); return renderStock();
      case 'products': return renderProducts();
      case 'users': await refreshSummary(); return renderUsers();
      case 'me': return renderMe();
      default: await refreshSummary(); return renderHome();
    }
  } catch (e) {
    $app.innerHTML = shell('', `<div class="err">${esc(e.message)}</div><a class="btn" href="#/home">${th('back')}</a>`);
    bindShell();
  }
}
window.addEventListener('hashchange', route);

// ---------- 登录 / 注册 ----------
function langSwitchSmall() {
  return `<div style="text-align:center;margin-top:8px"><select id="langSel" style="width:auto">
    <option value="mn" ${LANG === 'mn' ? 'selected' : ''}>Монгол</option>
    <option value="bi" ${LANG === 'bi' ? 'selected' : ''}>Монгол / 中文</option></select></div>`;
}
function renderLogin() {
  $app.innerHTML = `<div class="authbox"><div class="card">
    <h1>${th('appTitle')}</h1>
    <p class="muted small" style="text-align:center">Алтан Жирэм · Баялаг Эмээлт</p>
    <form id="f">
      <label class="f">${th('username')}<input name="username" autocomplete="username" required></label>
      <label class="f">${th('password')}<input name="password" type="password" autocomplete="current-password" required></label>
      <div id="msg"></div>
      <button class="btn primary" style="width:100%">${th('login')}</button>
    </form>
    <p style="text-align:center"><a href="#/register">${esc(t('noAccount'))}</a></p>
    ${langSwitchSmall()}
  </div></div>`;
  bindShell();
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      const r = await api('POST', '/api/login', fd);
      S.me = r.user;
      if (r.user.lang && !localStorage.getItem('inv_lang')) { window.LANG = r.user.lang; }
      location.hash = '#/home'; route();
    } catch (er) { document.getElementById('msg').innerHTML = `<div class="err">${esc(er.message)}</div>`; }
  };
}
function renderRegister() {
  $app.innerHTML = `<div class="authbox"><div class="card">
    <h1>${th('register')}</h1>
    <form id="f">
      <label class="f">${th('name')}<input name="name" required placeholder="Ренчин / 仁钦"></label>
      <label class="f">${th('username')}<input name="username" required autocomplete="username"></label>
      <label class="f">${th('password')}<input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
      <label class="f">${th('phone')}<input name="phone" inputmode="tel"></label>
      <label class="f">${th('companies')}
        <div class="chk"><label><input type="checkbox" name="co" value="AJ" checked> ${esc(t('AJshort'))}</label>
        <label><input type="checkbox" name="co" value="BE"> ${esc(t('BEshort'))}</label></div></label>
      <label class="f">${th('wantRole')}<select name="requested_role">
        ${['staff', 'finance', 'exec', 'boss'].map((r) => `<option value="${r}">${esc(t('role_' + r))}</option>`).join('')}
      </select></label>
      <div id="msg"></div>
      <button class="btn primary" style="width:100%">${th('register')}</button>
    </form>
    <p style="text-align:center"><a href="#/login">${esc(t('haveAccount'))}</a></p>
    ${langSwitchSmall()}
  </div></div>`;
  bindShell();
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = Object.fromEntries(new FormData(f));
    body.companies = [...f.querySelectorAll('input[name=co]:checked')].map((x) => x.value);
    try {
      const r = await api('POST', '/api/register', body);
      f.innerHTML = `<div class="okmsg">${esc(t(r.first ? 'regFirst' : 'regDone'))}</div><a class="btn primary" href="#/login">${th('login')}</a>`;
    } catch (er) { document.getElementById('msg').innerHTML = `<div class="err">${esc(er.message)}</div>`; }
  };
}

// ---------- 首页 ----------
function docListHtml(list) {
  if (!list.length) return `<p class="muted">${th('noData')}</p>`;
  return `<div class="doclist">${list.map((d) => `
    <a class="item" href="#/doc/${d.id}">
      <div class="l1"><span>${typeLabel(d.type)} <b>${esc(d.doc_no)}</b></span>${status(d.status)}</div>
      <div class="l2">${esc(t(d.company + 'short'))} · ${d10(d.doc_date)} · ${esc(d.partner_name || '')} · ${esc(d.applicant_name)}</div>
      <div class="l2">${esc(LANG === 'mn' ? d.items_mn || '' : d.items_zh ? d.items_mn + ' | ' + d.items_zh : '')}
        ${d.total_amount ? ` · <b>${fmt(d.total_amount)}₮</b>` : ''}</div>
    </a>`).join('')}</div>`;
}
async function renderHome() {
  const u = S.me;
  let inner = '';
  if (!isRole('boss')) {
    inner += `<div class="quick">
      <a class="btn out" href="#/new/OUT">${th('newOut')}</a>
      <a class="btn in" href="#/new/IN">${th('newIn')}</a></div>`;
  }
  if (isRole('admin') && S.summary?.pendingUsers) {
    inner += `<div class="card"><a href="#/users">⚠ ${th('pendingUsers')} (${S.summary.pendingUsers})</a></div>`;
  }
  if (isRole('finance', 'exec')) {
    const todo = await api('GET', '/api/docs?todo=1');
    inner += `<div class="card"><h3>${th('todo')} (${todo.length})</h3>${docListHtml(todo)}</div>`;
  }
  if (isRole('boss', 'admin')) {
    const pend = await api('GET', '/api/docs?status=pending');
    inner += `<div class="card"><h3>${th('st_pending')} (${pend.length})</h3>${docListHtml(pend)}</div>`;
    const recent = (await api('GET', '/api/docs?status=approved')).slice(0, 15);
    inner += `<div class="card"><h3>${th('st_approved')}</h3>${docListHtml(recent)}</div>`;
  }
  if (!isRole('boss')) {
    const mine = (await api('GET', '/api/docs?mine=1')).slice(0, 20);
    inner += `<div class="card"><h3>${th('myDocs')}</h3>${docListHtml(mine)}</div>`;
  }
  $app.innerHTML = shell('home', inner);
  bindShell();
}

// ---------- 单据列表 ----------
const DF = { company: '', type: '', status: '', q: '', from: '', to: '' };
async function renderDocs() {
  const qs = new URLSearchParams(Object.entries(DF).filter(([, v]) => v)).toString();
  const list = await api('GET', '/api/docs?' + qs);
  const cos = myCompanies();
  const sum = list.filter((d) => d.status === 'approved').reduce((a, d) => { a[d.type] += d.total_amount; return a; }, { IN: 0, OUT: 0 });
  const inner = `<div class="card">
    <div class="filters">
      <select id="fc"><option value="">${esc(t('company'))}: ${esc(t('all'))}</option>
        ${cos.map((c) => `<option value="${c}" ${DF.company === c ? 'selected' : ''}>${esc(t(c + 'short'))}</option>`).join('')}</select>
      <select id="ft"><option value="">${esc(t('type'))}: ${esc(t('all'))}</option>
        ${['OUT', 'IN'].map((x) => `<option value="${x}" ${DF.type === x ? 'selected' : ''}>${esc(t(x))}</option>`).join('')}</select>
      <select id="fs"><option value="">${esc(t('status'))}: ${esc(t('all'))}</option>
        ${['pending', 'approved', 'rejected', 'withdrawn', 'draft', 'void'].map((x) => `<option value="${x}" ${DF.status === x ? 'selected' : ''}>${esc(t('st_' + x))}</option>`).join('')}</select>
      <input id="ff" type="date" value="${DF.from}" title="${esc(t('from'))}">
      <input id="fto" type="date" value="${DF.to}" title="${esc(t('to'))}">
      <input id="fq" placeholder="${esc(t('search'))}" value="${esc(DF.q)}">
    </div>
    <div class="actions">
      ${isRole('admin', 'boss', 'finance', 'exec') ? `<a class="btn sm" id="exp" href="#">${th('exportCsv')}</a>` : ''}
      <span class="muted small" style="align-self:center">${list.length} ${esc(t('count'))} ·
        ${esc(t('OUT'))} ✓ ${fmt(sum.OUT)}₮ · ${esc(t('IN'))} ✓ ${fmt(sum.IN)}₮</span>
    </div>
  </div>
  <div class="card">${docListHtml(list)}</div>`;
  $app.innerHTML = shell('docs', inner);
  bindShell();
  const set = (id, k, ev = 'change') => { document.getElementById(id).addEventListener(ev, (e) => { DF[k] = e.target.value; renderDocs(); }); };
  set('fc', 'company'); set('ft', 'type'); set('fs', 'status'); set('ff', 'from'); set('fto', 'to'); set('fq', 'q', 'change');
  const exp = document.getElementById('exp');
  if (exp) exp.onclick = (e) => {
    e.preventDefault();
    const p = new URLSearchParams(Object.entries({ company: DF.company, type: DF.type, from: DF.from, to: DF.to }).filter(([, v]) => v));
    location.href = '/api/export.csv?' + p;
  };
}

// ---------- 新建 / 修改单据 ----------
async function renderForm(id, typeArg) {
  if (isRole('boss')) { location.hash = '#/home'; return; }
  let d;
  if (id) d = await api('GET', '/api/docs/' + id);
  else {
    const cos = myCompanies();
    d = { type: typeArg === 'IN' ? 'IN' : 'OUT', company: cos[0] || 'AJ', doc_date: today(), items: [{}], paid_amount: 0,
      source_type: typeArg === 'IN' ? 'purchase' : 'sale', handler_name: '', photos: [] };
  }
  const T = d.type;
  const cos = myCompanies();
  const sources = T === 'OUT' ? ['sale', 'sample', 'transfer', 'other'] : ['purchase', 'production', 'return', 'opening', 'other'];
  const methods = ['cash', 'transfer', 'card', 'credit', 'other'];
  const inner = `
  <a class="btn sm" href="${id ? '#/doc/' + id : '#/home'}">${th('back')}</a>
  <h2>${th(T === 'OUT' ? 'newOut' : 'newIn')} ${id ? '· ' + esc(d.doc_no) : ''}</h2>
  <form id="df">
  <div class="card">
    <div class="row">
      <label class="f">${th('company')}<select name="company" ${id ? 'disabled' : ''}>
        ${cos.map((c) => `<option value="${c}" ${d.company === c ? 'selected' : ''}>${esc(t(c))}</option>`).join('')}</select></label>
      <label class="f">${th('date')}<input type="date" name="doc_date" value="${d10(d.doc_date)}"></label>
      <label class="f">${th('source')}<select name="source_type">
        ${sources.map((s) => `<option value="${s}" ${d.source_type === s ? 'selected' : ''}>${esc(t('src_' + s))}</option>`).join('')}</select></label>
    </div>
    <div class="row">
      <label class="f">${th(T === 'OUT' ? 'customer' : 'supplier')}<input name="partner_name" value="${esc(d.partner_name)}" ${T === 'OUT' ? 'required' : ''}></label>
      <label class="f">${th('taxId')}<input name="partner_tax_id" value="${esc(d.partner_tax_id)}" inputmode="numeric"></label>
      <label class="f">${th('partnerPhone')}<input name="partner_phone" value="${esc(d.partner_phone)}" inputmode="tel"></label>
    </div>
  </div>
  <div class="card"><h3>${th('items')}</h3>
    <div id="items"></div>
    <button type="button" class="btn sm" id="addItem">${th('addItem')}</button>
    <div class="totalbar"><span>${th('total')}</span><span id="tot">0₮</span></div>
  </div>
  <div class="card"><h3>${th('payment')}</h3>
    <div class="row">
      <label class="f">${th('paid')}<input name="paid_amount" id="paid" inputmode="decimal" value="${d.paid_amount || 0}"></label>
      <label class="f">${th('paidMethod')}<select name="paid_method"><option value=""></option>
        ${methods.map((m) => `<option value="${esc(t('m_' + m))}" ${d.paid_method === t('m_' + m) ? 'selected' : ''}>${esc(t('m_' + m))}</option>`).join('')}
        ${d.paid_method && !methods.some((m) => t('m_' + m) === d.paid_method) ? `<option selected>${esc(d.paid_method)}</option>` : ''}</select></label>
    </div>
    <div class="actions" style="margin-top:0;margin-bottom:10px">
      <button type="button" class="btn sm" id="payAll">${th('fullyPaid')}</button>
      <button type="button" class="btn sm" id="payNone">${th('notPaid')}</button>
      <span style="align-self:center">${th('remaining')}: <b id="rem">0₮</b></span>
    </div>
    <div id="remBox" class="row">
      <label class="f">${th('remainingMethod')}<input name="remaining_method" value="${esc(d.remaining_method)}" list="mlist"></label>
      <label class="f">${th('remainingDue')}<input type="date" name="remaining_due_date" value="${d10(d.remaining_due_date)}"></label>
    </div>
    <datalist id="mlist">${methods.map((m) => `<option value="${esc(t('m_' + m))}">`).join('')}</datalist>
    <label class="f">${th('paymentNote')}<input name="payment_note" value="${esc(d.payment_note)}"></label>
  </div>
  <div class="card"><h3>${th(T === 'OUT' ? 'pickup' : 'delivery')}</h3>
    <div class="row">
      <label class="f">${th(T === 'OUT' ? 'carrierOut' : 'carrierIn')}<input name="carrier_name" value="${esc(d.carrier_name)}"></label>
      <label class="f">${th('carrierPhone')}<input name="carrier_phone" value="${esc(d.carrier_phone)}" inputmode="tel"></label>
      <label class="f">${th('plate')}<input name="vehicle_plate" value="${esc(d.vehicle_plate)}" placeholder="0000 УБА"></label>
    </div>
    <div class="row">
      <label class="f">${th(T === 'OUT' ? 'handlerOut' : 'handlerIn')}<input name="handler_name" value="${esc(d.handler_name ?? '')}"></label>
      <label class="f">${th('handlerPhone')}<input name="handler_phone" value="${esc(d.handler_phone)}" inputmode="tel"></label>
    </div>
    <label class="f">${th('notes')}<textarea name="notes" rows="2">${esc(d.notes)}</textarea></label>
  </div>
  <div class="card"><h3>${th('photos')}</h3>
    <p class="muted small">${esc(t('photoHint'))}</p>
    <div class="gallery" id="gal">${(d.photos || []).map((p) => `<div class="ph"><img src="/api/photos/${p.id}"></div>`).join('')}</div>
    <label class="btn" style="margin-top:8px">${th('addPhoto')}<input type="file" id="pf" accept="image/*" multiple style="display:none"></label>
  </div>
  <div id="msg"></div>
  <div class="actions">
    <button type="button" class="btn" id="bDraft">${th('saveDraft')}</button>
    <button type="button" class="btn primary" id="bSubmit">${th('saveSubmit')}</button>
  </div>
  </form>`;
  $app.innerHTML = shell('home', inner);
  bindShell();

  const form = document.getElementById('df');
  const itemsEl = document.getElementById('items');
  let items = d.items.length ? d.items.map((x) => ({ ...x })) : [{}];
  const pending = []; // 待上传图片 (dataURL)

  const company = () => (id ? d.company : form.company.value);
  function drawItems() {
    const prods = S.products.filter((p) => p.company === company() && (p.active || items.some((i) => +i.product_id === p.id)));
    itemsEl.innerHTML = items.map((it, i) => {
      const p = prodById(it.product_id);
      return `<div class="item-row" data-i="${i}"><div class="grid">
        <label class="f pcell">${th('product')}<select data-k="product_id"><option value=""></option>
          ${prods.map((x) => `<option value="${x.id}" ${+it.product_id === x.id ? 'selected' : ''}>${esc(pname(x))}${x.fixed_spec ? ' ' + esc(x.fixed_spec) : ''}</option>`).join('')}</select></label>
        <label class="f">${th('spec')}<input data-k="spec" value="${esc(p?.fixed_spec || it.spec || '')}" ${p?.fixed_spec ? 'readonly' : ''}
          placeholder="${p?.spec_free ? esc(t('specHint')) : ''}" ${p?.spec_free ? 'required' : ''}></label>
        <label class="f">${th('qty')}${p ? ` <small>(${esc(punit(p))})</small>` : ''}<input data-k="qty" inputmode="decimal" value="${it.qty ?? ''}"></label>
        <label class="f">${th('unitPrice')}<input data-k="unit_price" inputmode="decimal" value="${it.unit_price ?? ''}"></label>
        <label class="f">${th('amount')}<input readonly data-amt value="${fmt((+it.qty || 0) * (+it.unit_price || 0))}"></label>
        <button type="button" class="btn sm danger" data-del="${i}">✕</button>
      </div></div>`;
    }).join('');
    recalc();
  }
  function recalc() {
    const tot = items.reduce((s, it) => s + (+it.qty || 0) * (+it.unit_price || 0), 0);
    document.getElementById('tot').textContent = fmt(tot) + '₮';
    const paid = +String(form.paid_amount.value).replace(/,/g, '') || 0;
    document.getElementById('rem').textContent = fmt(tot - paid) + '₮';
    document.getElementById('remBox').style.display = tot - paid > 0 ? '' : 'none';
    return tot;
  }
  itemsEl.addEventListener('input', (e) => {
    const row = e.target.closest('.item-row'); if (!row) return;
    const i = +row.dataset.i; const k = e.target.dataset.k; if (!k) return;
    items[i][k] = e.target.value;
    if (k === 'product_id') { items[i].spec = prodById(e.target.value)?.fixed_spec || ''; drawItems(); return; }
    row.querySelector('[data-amt]').value = fmt((+items[i].qty || 0) * (+items[i].unit_price || 0));
    recalc();
  });
  itemsEl.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) { items.splice(+del.dataset.del, 1); if (!items.length) items.push({}); drawItems(); }
  });
  document.getElementById('addItem').onclick = () => { items.push({}); drawItems(); };
  if (!id) form.company.onchange = () => { items = [{}]; drawItems(); };
  form.paid_amount.oninput = recalc;
  document.getElementById('payAll').onclick = () => { form.paid_amount.value = recalc(); recalc(); };
  document.getElementById('payNone').onclick = () => { form.paid_amount.value = 0; recalc(); };
  document.getElementById('pf').onchange = async (e) => {
    for (const f of e.target.files) {
      const url = await compressImage(f);
      pending.push(url);
      document.getElementById('gal').insertAdjacentHTML('beforeend', `<div class="ph"><img src="${url}"></div>`);
    }
    e.target.value = '';
  };
  drawItems();

  async function save(submit) {
    const msg = document.getElementById('msg');
    msg.innerHTML = '';
    const body = Object.fromEntries(new FormData(form));
    body.company = company(); body.type = T;
    body.items = items.filter((i) => i.product_id).map((i) => ({ product_id: i.product_id, spec: i.spec, qty: i.qty, unit_price: i.unit_price }));
    if (!body.items.length) { msg.innerHTML = `<div class="err">${esc(t('items'))}?</div>`; return; }
    for (const it of body.items) {
      const p = prodById(it.product_id);
      if (p?.spec_free && !String(it.spec || '').trim()) { msg.innerHTML = `<div class="err">${esc(pname(p))}: ${esc(t('spec'))}?</div>`; return; }
      if (!(+it.qty > 0)) { msg.innerHTML = `<div class="err">${esc(pname(p))}: ${esc(t('qty'))}?</div>`; return; }
    }
    if (T === 'OUT' && !body.partner_name) { msg.innerHTML = `<div class="err">${esc(t('customer'))}?</div>`; return; }
    const btns = document.querySelectorAll('#bDraft,#bSubmit'); btns.forEach((b) => (b.disabled = true));
    try {
      let docId = id;
      if (id) await api('PUT', '/api/docs/' + id, body);
      else docId = (await api('POST', '/api/docs', body)).id;
      for (const p of pending.splice(0)) { msg.innerHTML = `<div class="okmsg">${esc(t('uploading'))}</div>`; await api('POST', `/api/docs/${docId}/photos`, { data: p }); }
      if (submit) {
        const ok = await submitDoc(docId);
        if (!ok) { location.hash = '#/doc/' + docId; return; }
      }
      toast(t(submit ? 'submitted' : 'saved'));
      location.hash = '#/doc/' + docId;
    } catch (er) {
      msg.innerHTML = `<div class="err">${esc(er.message)}</div>`;
    } finally { btns.forEach((b) => (b.disabled = false)); }
  }
  document.getElementById('bDraft').onclick = () => save(false);
  document.getElementById('bSubmit').onclick = () => save(true);
}

async function submitDoc(id) {
  try {
    await api('POST', `/api/docs/${id}/submit`, {});
    return true;
  } catch (e) {
    if (e.status === 409 && e.data?.shortage) {
      const lines = e.data.shortage.map((s) => `${LANG === 'mn' ? s.name_mn : s.name_mn + ' / ' + s.name_zh} ${s.spec}: ${fmtQ(s.need)} > ${fmtQ(s.current)}`).join('\n');
      if (confirm(`${t('shortage')}\n${lines}\n\n${t('submitAnyway')}`)) {
        await api('POST', `/api/docs/${id}/submit`, { force: true });
        return true;
      }
      return false;
    }
    throw e;
  }
}

function compressImage(file, max = 1400, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width: w, height: h } = img;
      const s = Math.min(1, max / Math.max(w, h));
      w = Math.round(w * s); h = Math.round(h * s);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = url;
  });
}

// ---------- 单据详情 ----------
async function renderDoc(id) {
  const d = await api('GET', '/api/docs/' + id);
  const T = d.type;
  const fin = d.current_approvals.find((a) => a.step === 'finance');
  const ex = d.current_approvals.find((a) => a.step === 'exec');
  const stp = (key, a, active) => `<div class="stp ${a ? (a.action === 'approve' ? 'done' : 'rej') : ''}">
    <b>${th('step_' + key)}</b>
    ${a ? `<div>${a.action === 'approve' ? '<span style="color:var(--ok);font-weight:700">✓ Approved</span>' : `<span style="color:var(--red);font-weight:700">✕ ${esc(t('reject'))}</span>`}</div>
      <div class="small">${esc(a.user_name)} · ${dt(a.created_at)}</div>${a.comment ? `<div class="small">“${esc(a.comment)}”</div>` : ''}`
      : `<div class="muted small">${active ? '⏳ ' + esc(t('waiting')) : '—'}</div>`}
  </div>`;
  const remaining = d.total_amount - d.paid_amount;
  const kv = (k, v) => (v || v === 0 ? `<div>${th(k)}</div><div>${v}</div>` : '');
  const inner = `
  <a class="btn sm" href="#/docs">${th('back')}</a>
  <div class="card">
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
      <div><div>${typeLabel(T)} · ${coName(d.company)}</div><h2 style="margin:4px 0">${esc(d.doc_no)}</h2></div>
      <div style="text-align:right">${d.status === 'approved' ? `<div class="approved-big">Approved</div>` : status(d.status)}
        ${d.approved_at ? `<div class="small muted">${dt(d.approved_at)}</div>` : ''}</div>
    </div>
    ${d.status === 'approved' ? `<div class="okmsg">${esc(t('approvedTip'))}</div>` : ''}
    ${['pending_finance', 'pending_exec', 'draft', 'rejected', 'withdrawn'].includes(d.status) ? `<div class="muted small">${esc(t('invalidTip'))}</div>` : ''}
    ${d.status === 'void' ? `<div class="err">${th('st_void')}: ${esc(d.void_reason)}</div>` : ''}
    <div class="actions" id="acts">
      ${d.status === 'approved' ? `<a class="btn primary" href="#/print/${d.id}" target="_blank">${th('print')}</a>` : ''}
      ${d.can.edit ? `<a class="btn" href="#/edit/${d.id}">${th('edit')}</a>` : ''}
      ${d.can.submit ? `<button class="btn primary" data-a="submit">${th(d.round > 0 ? 'resubmit' : 'submit')}</button>` : ''}
      ${d.can.withdraw ? `<button class="btn warn" data-a="withdraw">${th('withdraw')}</button>` : ''}
      ${d.can.del ? `<button class="btn danger" data-a="del">${th('del')}</button>` : ''}
      ${d.can.void ? `<button class="btn danger" data-a="void">${th('voidDoc')}</button>` : ''}
    </div>
    ${d.can.approve ? `<div class="card" style="margin-top:10px;background:#fffbea">
      <b>${th('step_' + (d.status === 'pending_finance' ? 'finance' : 'exec'))}</b>
      <label class="f">${th('commentOpt')}<input id="cmt"></label>
      <div class="actions"><button class="btn ok" data-a="approve">✓ ${th('approve')}</button>
      <button class="btn danger" data-a="reject">✕ ${th('reject')}</button></div></div>` : ''}
  </div>
  <div class="card"><h3>${th('approvalFlow')}</h3>
    <div class="flow">${stp('finance', fin, d.status === 'pending_finance')}${stp('exec', ex, d.status === 'pending_exec')}</div>
    ${d.logs.some((l) => l.note === 'stock_warning' && l.action.includes('submit')) && d.status !== 'approved' ? `<div class="err small">${esc(t('stockWarn'))}</div>` : ''}
  </div>
  <div class="card">
    <div class="kv">
      ${kv('date', d10(d.doc_date))}
      ${kv('source', esc(t('src_' + d.source_type)))}
      ${kv(T === 'OUT' ? 'customer' : 'supplier', `<b>${esc(d.partner_name)}</b>`)}
      ${kv('taxId', esc(d.partner_tax_id))}
      ${kv('partnerPhone', esc(d.partner_phone))}
      ${kv('applicant', esc(d.applicant_name) + (d.applicant_phone ? ' · ' + esc(d.applicant_phone) : ''))}
    </div>
  </div>
  <div class="card"><h3>${th('items')}</h3><div class="tbl-wrap"><table>
    <tr><th>${th('product')}</th><th>${th('spec')}</th><th class="n">${th('qty')}</th><th class="n">${th('unitPrice')}</th><th class="n">${th('amount')}</th></tr>
    ${d.items.map((i) => `<tr><td>${esc(pname(i))}</td><td>${esc(i.spec)}</td><td class="n">${fmtQ(i.qty)} ${esc(punit(i))}</td>
      <td class="n">${fmt(i.unit_price)}</td><td class="n">${fmt(i.amount)}</td></tr>`).join('')}
    <tr><td colspan="4"><b>${th('total')}</b></td><td class="n"><b>${fmt(d.total_amount)}₮</b></td></tr>
  </table></div></div>
  <div class="card"><h3>${th('payment')}</h3><div class="kv">
    ${kv('total', fmt(d.total_amount) + '₮')}
    ${kv('paid', fmt(d.paid_amount) + '₮' + (d.paid_method ? ' (' + esc(d.paid_method) + ')' : ''))}
    ${kv('remaining', `<b class="${remaining > 0 ? 'neg' : ''}">${fmt(remaining)}₮</b>`)}
    ${remaining > 0 ? kv('remainingMethod', esc(d.remaining_method)) + kv('remainingDue', d10(d.remaining_due_date)) : ''}
    ${kv('paymentNote', esc(d.payment_note))}
  </div></div>
  <div class="card"><h3>${th(T === 'OUT' ? 'pickup' : 'delivery')}</h3>
    <div id="pickView" class="kv">
      ${kv(T === 'OUT' ? 'carrierOut' : 'carrierIn', esc(d.carrier_name) || '—')}
      ${kv('carrierPhone', esc(d.carrier_phone) || '—')}
      ${kv('plate', esc(d.vehicle_plate) || '—')}
      ${kv(T === 'OUT' ? 'handlerOut' : 'handlerIn', esc(d.handler_name) || '—')}
      ${kv('handlerPhone', esc(d.handler_phone) || '—')}
      ${kv('notes', esc(d.notes))}
    </div>
    ${d.can.pickup ? `<button class="btn sm" id="editPick" style="margin-top:8px">${th('editPickup')}</button>
    <form id="pickForm" style="display:none;margin-top:8px">
      <div class="row">
        <label class="f">${th(T === 'OUT' ? 'carrierOut' : 'carrierIn')}<input name="carrier_name" value="${esc(d.carrier_name)}"></label>
        <label class="f">${th('carrierPhone')}<input name="carrier_phone" value="${esc(d.carrier_phone)}" inputmode="tel"></label>
        <label class="f">${th('plate')}<input name="vehicle_plate" value="${esc(d.vehicle_plate)}"></label>
      </div><div class="row">
        <label class="f">${th(T === 'OUT' ? 'handlerOut' : 'handlerIn')}<input name="handler_name" value="${esc(d.handler_name)}"></label>
        <label class="f">${th('handlerPhone')}<input name="handler_phone" value="${esc(d.handler_phone)}" inputmode="tel"></label>
      </div>
      <button class="btn primary">${th('pickupSave')}</button></form>` : ''}
  </div>
  <div class="card"><h3>${th('photos')} (${d.photos.length})</h3>
    <div class="gallery" id="gal">${d.photos.map((p) => `<div class="ph"><img src="/api/photos/${p.id}" loading="lazy">
      ${isRole('admin') || (p.uploaded_by === S.me.id && d.status !== 'approved') ? `<button class="x" data-ph="${p.id}">✕</button>` : ''}</div>`).join('')}</div>
    ${d.can.photo ? `<p class="muted small">${esc(t('photoHint'))}</p>
      <label class="btn" style="margin-top:4px">${th('addPhoto')}<input type="file" id="pf" accept="image/*" multiple style="display:none"></label>` : ''}
  </div>
  <div class="card"><h3>${th('history')}</h3>
    <table>${d.logs.map((l) => `<tr><td class="small muted" style="white-space:nowrap">${dt(l.created_at)}</td>
      <td>${esc(t('log_' + l.action))}${l.note && l.note !== 'stock_warning' ? ': ' + esc(l.note) : ''}</td><td>${esc(l.user_name)}</td></tr>`).join('')}</table>
  </div>`;
  $app.innerHTML = shell('docs', inner);
  bindShell();

  document.getElementById('acts').parentElement.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    try {
      if (a === 'submit') { if (await submitDoc(id)) toast(t('submitted')); }
      else if (a === 'withdraw') { if (!confirm(t('confirmWithdraw'))) return; await api('POST', `/api/docs/${id}/withdraw`, {}); }
      else if (a === 'del') { if (!confirm(t('confirmDelete'))) return; await api('DELETE', '/api/docs/' + id); location.hash = '#/home'; return; }
      else if (a === 'approve') { await api('POST', `/api/docs/${id}/approve`, { comment: document.getElementById('cmt').value }); }
      else if (a === 'reject') {
        const c = document.getElementById('cmt').value || prompt(t('rejectReason'));
        if (!c) return;
        await api('POST', `/api/docs/${id}/reject`, { comment: c });
      } else if (a === 'void') {
        const c = prompt(t('voidReason')); if (!c) return;
        await api('POST', `/api/docs/${id}/void`, { comment: c });
      }
      renderDoc(id); refreshSummary();
    } catch (er) { alert(er.message); }
  });
  const ep = document.getElementById('editPick');
  if (ep) {
    ep.onclick = () => { document.getElementById('pickForm').style.display = ''; ep.style.display = 'none'; };
    document.getElementById('pickForm').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('PUT', `/api/docs/${id}/pickup`, Object.fromEntries(new FormData(e.target))); toast(t('saved')); renderDoc(id); }
      catch (er) { alert(er.message); }
    };
  }
  const pf = document.getElementById('pf');
  if (pf) pf.onchange = async (e) => {
    toast(t('uploading'));
    try {
      for (const f of e.target.files) await api('POST', `/api/docs/${id}/photos`, { data: await compressImage(f) });
      renderDoc(id);
    } catch (er) { alert(er.message); }
  };
  document.getElementById('gal').addEventListener('click', async (e) => {
    const x = e.target.closest('[data-ph]');
    if (x) { if (confirm(t('confirmDelete'))) { await api('DELETE', '/api/photos/' + x.dataset.ph).catch((er) => alert(er.message)); renderDoc(id); } return; }
    if (e.target.tagName === 'IMG') {
      const lb = document.createElement('div'); lb.className = 'lightbox';
      lb.innerHTML = `<img src="${e.target.src}">`; lb.onclick = () => lb.remove();
      document.body.appendChild(lb);
    }
  });
}

// ---------- 打印（一式三份） ----------
async function renderPrint(id) {
  const d = await api('GET', '/api/docs/' + id);
  const T = d.type;
  const fin = d.current_approvals.find((a) => a.step === 'finance' && a.action === 'approve');
  const ex = d.current_approvals.find((a) => a.step === 'exec' && a.action === 'approve');
  const ok = d.status === 'approved';
  const remaining = d.total_amount - d.paid_amount;
  const CO_FULL = { AJ: 'АЛТАН ЖИРЭМ ХХК', BE: 'БАЯЛАГ ЭМЭЭЛТ ХХК' };
  const copies = T === 'OUT' ? ['copy1Out', 'copy2Out', 'copy3'] : ['copy1In', 'copy2In', 'copy3'];
  const line = (k, v) => `<div><b>${th(k)}:</b> ${v || ''}</div>`;
  const rows = d.items.map((i, n) => `<tr><td style="text-align:center">${n + 1}</td><td>${esc(i.name_mn)}${LANG === 'bi' ? `<span class="zh">${esc(i.name_zh)}</span>` : ''}</td>
    <td style="text-align:center">${esc(i.spec)}</td><td style="text-align:center">${esc(punit(i))}</td><td class="n">${fmtQ(i.qty)}</td>
    <td class="n">${fmt(i.unit_price)}</td><td class="n">${fmt(i.amount)}</td></tr>`).join('');
  const minRows = Math.max(0, 5 - d.items.length);
  const blank = '<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(minRows);
  const apprBox = (k, a) => `<div><b>${th('step_' + k)}</b>
    ${a ? `<div class="stamp">✓ APPROVED</div><div>${esc(a.user_name)} · ${dt(a.created_at)}</div>` : '<div>&nbsp;</div>'}</div>`;
  const copy = (label) => `<div class="copy">
    ${ok ? '' : `<div class="wm">${esc(t('notApprovedPrint'))}</div>`}
    <div class="copylabel">${th(label)}</div>
    <div class="co">${CO_FULL[d.company]}</div>
    <h2>${th(T === 'OUT' ? 'outDoc' : 'inDoc')}</h2>
    <div class="meta"><span><b>${th('docNo')}:</b> ${esc(d.doc_no)}</span><span><b>${th('date')}:</b> ${d10(d.doc_date)}</span>
      <span><b>${th('source')}:</b> ${esc(t('src_' + d.source_type))}</span></div>
    <div class="kvp" style="border-top:1.2px solid #000">
      ${line(T === 'OUT' ? 'customer' : 'supplier', `<b style="font-size:13px">${esc(d.partner_name)}</b>`)}
      ${line('taxId', esc(d.partner_tax_id))}
      ${line('partnerPhone', esc(d.partner_phone))}
      ${line('applicant', esc(d.applicant_name))}
    </div>
    <table>
      <tr><th>№</th><th>${th('product')}</th><th>${th('spec')}</th><th>${th('unit')}</th><th>${th('qty')}</th><th>${th('unitPrice')}</th><th>${th('amount')}</th></tr>
      ${rows}${blank}
      <tr><td colspan="6" style="text-align:right"><b>${th('total')}</b></td><td class="n"><b>${fmt(d.total_amount)}₮</b></td></tr>
    </table>
    <div class="kvp">
      ${line('paid', fmt(d.paid_amount) + '₮' + (d.paid_method ? ' (' + esc(d.paid_method) + ')' : ''))}
      ${line('remaining', `<b>${fmt(remaining)}₮</b>`)}
      ${line('remainingMethod', remaining > 0 ? esc(d.remaining_method) : '—')}
      ${line('remainingDue', remaining > 0 ? d10(d.remaining_due_date) : '—')}
      ${d.payment_note || d.notes ? `<div style="grid-column:1/-1;border-right:none"><b>${th('notes')}:</b> ${esc([d.payment_note, d.notes].filter(Boolean).join('; '))}</div>` : ''}
    </div>
    <div class="appr">${apprBox('finance', fin)}${apprBox('exec', ex)}
      <div><b>${th('status')}</b>${ok ? `<div class="stamp" style="font-size:20px">Approved</div><div>${dt(d.approved_at)}</div>` : `<div>${th('st_' + d.status)}</div>`}</div></div>
    <div class="signs">
      <div class="box"><b>${th(T === 'OUT' ? 'signHandlerOut' : 'signHandlerIn')}</b>
        <div class="ln">${esc(t('name'))}: ${esc(d.handler_name)}</div>
        <div class="ln">${esc(t('phone'))}: ${esc(d.handler_phone)}</div>
        <div class="ln">${esc(t('date'))}:</div>
        <div class="ln">${esc(t('signature'))}:</div></div>
      <div class="box"><b>${th(T === 'OUT' ? 'signCarrierOut' : 'signCarrierIn')}</b>
        <div class="ln">${esc(t('name'))}: ${esc(d.carrier_name)}</div>
        <div class="ln">${esc(t('phone'))}: ${esc(d.carrier_phone)}</div>
        <div class="ln">${esc(t('plate'))}: ${esc(d.vehicle_plate)}</div>
        <div class="ln">${esc(t('signature'))}:</div></div>
    </div>
    <div class="foot"><span>${esc(t('printedAt'))}: ${dt(new Date())}</span><span>${esc(d.doc_no)}</span></div>
  </div>`;
  $app.innerHTML = `<div class="print-page">
    <div class="print-tools"><button class="btn primary" onclick="window.print()">${th('print')}</button>
      <a class="btn" href="#/doc/${d.id}">${th('back')}</a>
      <select id="langSel" style="width:auto;display:inline-block">
        <option value="mn" ${LANG === 'mn' ? 'selected' : ''}>Монгол</option>
        <option value="bi" ${LANG === 'bi' ? 'selected' : ''}>Монгол / 中文</option></select></div>
    ${copies.map(copy).join('')}</div>`;
  bindShell();
}

// ---------- 库存 ----------
async function renderStock() {
  const rows = await api('GET', '/api/stock');
  const cos = [...new Set(rows.map((r) => r.company))];
  const admin = isRole('admin');
  const inner = cos.map((c) => `<div class="card"><div class="stock-co">${coName(c)}</div><div class="tbl-wrap"><table>
    <tr><th>${th('product')}</th><th>${th('spec')}</th><th class="n">${th('opening')}</th><th class="n">${th('totalIn')}</th>
      <th class="n">${th('totalOut')}</th><th class="n">${th('current')}</th><th class="n">${th('pendingOut')}</th>${admin ? '<th></th>' : ''}</tr>
    ${rows.filter((r) => r.company === c).map((r) => `<tr><td>${esc(pname(r))}</td><td>${esc(r.spec)}</td>
      <td class="n">${fmtQ(r.opening)}</td><td class="n">${fmtQ(r.in_qty)}</td><td class="n">${fmtQ(r.out_qty)}</td>
      <td class="n ${r.current < 0 ? 'neg' : ''}"><b>${fmtQ(r.current)}</b> <small>${esc(punit(r))}</small></td>
      <td class="n">${r.pending_out ? fmtQ(r.pending_out) : ''}</td>
      ${admin ? `<td><button class="btn sm" data-op="${r.product_id}" data-spec="${esc(r.spec)}" data-q="${r.opening}">${esc(t('setOpening'))}</button></td>` : ''}</tr>`).join('')}
  </table></div></div>`).join('') || `<p class="muted">${th('noData')}</p>`;
  $app.innerHTML = shell('stock', inner);
  bindShell();
  $app.querySelectorAll('[data-op]').forEach((b) => b.onclick = async () => {
    const v = prompt(t('opening'), b.dataset.q);
    if (v == null) return;
    await api('PUT', '/api/opening', { product_id: b.dataset.op, spec: b.dataset.spec, qty: v }).catch((e) => alert(e.message));
    renderStock();
  });
}

// ---------- 产品管理（管理员） ----------
async function renderProducts() {
  S.products = await api('GET', '/api/products');
  const form = (p = {}) => `
    <div class="row">
      ${p.id ? '' : `<label class="f">${th('company')}<select name="company"><option value="AJ">${esc(t('AJ'))}</option><option value="BE">${esc(t('BE'))}</option></select></label>`}
      <label class="f">${th('nameMn')}<input name="name_mn" value="${esc(p.name_mn)}" required></label>
      <label class="f">${th('nameZh')}<input name="name_zh" value="${esc(p.name_zh)}" required></label>
    </div><div class="row">
      <label class="f">${th('unitMn')}<input name="unit_mn" value="${esc(p.unit_mn ?? 'кг')}"></label>
      <label class="f">${th('unitZh')}<input name="unit_zh" value="${esc(p.unit_zh ?? 'kg')}"></label>
      <label class="f">${th('fixedSpec')}<input name="fixed_spec" value="${esc(p.fixed_spec)}" placeholder="31*31"></label>
    </div>
    <div class="chk"><label><input type="checkbox" name="spec_free" ${p.spec_free ? 'checked' : ''}> ${esc(t('specFree'))}</label>
      ${p.id ? `<label><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> ${esc(t('active'))}</label>` : ''}</div>
    <button class="btn primary sm" style="margin-top:8px">${th('save')}</button>`;
  const inner = `
    <div class="card"><h3>${th('newProduct')}</h3><form data-new="1">${form()}</form></div>
    ${['AJ', 'BE'].map((c) => `<div class="card"><div class="stock-co">${coName(c)}</div>
      ${S.products.filter((p) => p.company === c).map((p) => `<details style="border-bottom:1px solid var(--line);padding:6px 0">
        <summary>${esc(pname(p))} ${p.fixed_spec ? '· ' + esc(p.fixed_spec) : ''} · ${esc(punit(p))} ${p.active ? '' : '(' + esc(t('us_disabled')) + ')'}</summary>
        <form data-id="${p.id}" style="margin-top:8px">${form(p)}</form></details>`).join('')}</div>`).join('')}`;
  $app.innerHTML = shell('products', inner);
  bindShell();
  $app.querySelectorAll('form').forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    b.spec_free = !!f.spec_free.checked;
    if (f.active) b.active = !!f.active.checked;
    try {
      if (f.dataset.new) await api('POST', '/api/products', b);
      else await api('PUT', '/api/products/' + f.dataset.id, b);
      toast(t('saved')); renderProducts();
    } catch (er) { alert(er.message); }
  });
}

// ---------- 用户管理（管理员） ----------
async function renderUsers() {
  const users = await api('GET', '/api/users');
  const inner = users.map((u) => `<div class="card"><form data-id="${u.id}">
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
      <b>${esc(u.name)} <span class="muted">@${esc(u.username)}</span></b>
      <span class="status ${u.status === 'pending' ? 's-pending_finance' : u.status === 'active' ? 's-approved' : 's-void'}">${th('us_' + u.status)}</span></div>
    <div class="small muted">${esc(u.phone || '')} ${u.requested_role ? '· ' + esc(t('wantRole')) + ': ' + esc(t('role_' + u.requested_role)) : ''} · ${dt(u.created_at)}</div>
    <div class="row" style="margin-top:8px">
      <label class="f">${th('role')}<select name="role">
        ${['staff', 'finance', 'exec', 'boss', 'admin'].map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${esc(t('role_' + r))}</option>`).join('')}</select></label>
      <label class="f">${th('status')}<select name="status">
        ${['pending', 'active', 'disabled'].map((s) => `<option value="${s}" ${u.status === s ? 'selected' : ''}>${esc(t('us_' + s))}</option>`).join('')}</select></label>
      <label class="f">${th('phone')}<input name="phone" value="${esc(u.phone)}"></label>
    </div>
    <div class="chk"><label><input type="checkbox" name="co" value="AJ" ${u.companies.includes('AJ') ? 'checked' : ''}> ${esc(t('AJshort'))}</label>
      <label><input type="checkbox" name="co" value="BE" ${u.companies.includes('BE') ? 'checked' : ''}> ${esc(t('BEshort'))}</label></div>
    <input type="hidden" name="name" value="${esc(u.name)}">
    <div class="actions">
      ${u.status === 'pending' ? `<button class="btn ok sm" data-quick="1">✓ ${th('approve')}</button>` : ''}
      <button class="btn primary sm">${th('save')}</button>
      <button type="button" class="btn sm" data-pw="${u.id}">${th('resetPwd')}</button></div>
  </form></div>`).join('');
  $app.innerHTML = shell('users', inner);
  bindShell();
  $app.querySelectorAll('form').forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    b.companies = [...f.querySelectorAll('input[name=co]:checked')].map((x) => x.value);
    if (e.submitter?.dataset.quick) b.status = 'active';
    try { await api('PUT', '/api/users/' + f.dataset.id, b); toast(t('saved')); await refreshSummary(); renderUsers(); }
    catch (er) { alert(er.message); }
  });
  $app.querySelectorAll('[data-pw]').forEach((b) => b.onclick = async () => {
    const p = prompt(t('newPwd')); if (!p) return;
    await api('POST', `/api/users/${b.dataset.pw}/password`, { password: p }).then(() => toast(t('saved'))).catch((e) => alert(e.message));
  });
}

// ---------- 我的 ----------
function renderMe() {
  const u = S.me;
  const inner = `<div class="card"><h3>${esc(u.name)}</h3>
    <div class="kv">${`<div>${th('username')}</div><div>${esc(u.username)}</div>`}
      <div>${th('role')}</div><div>${esc(t('role_' + u.role))}</div>
      <div>${th('companies')}</div><div>${myCompanies().map((c) => esc(t(c + 'short'))).join(', ')}</div></div></div>
    <div class="card"><h3>${th('changePwd')}</h3><form id="pw">
      <label class="f">${th('oldPwd')}<input type="password" name="old" required></label>
      <label class="f">${th('newPwd')}<input type="password" name="new" required minlength="6"></label>
      <button class="btn primary">${th('save')}</button></form></div>
    <div class="card"><h3>${th('installApp')}</h3><p class="small">${esc(t('installHint'))}</p>
      <button class="btn" id="inst" style="display:none">${th('installApp')}</button></div>
    <button class="btn danger" id="lo">${th('logout')}</button>`;
  $app.innerHTML = shell('me', inner);
  bindShell();
  document.getElementById('pw').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target))); toast(t('saved')); e.target.reset(); }
    catch (er) { alert(er.message); }
  };
  document.getElementById('lo').onclick = async () => { await api('POST', '/api/logout'); S.me = null; S.products = []; location.hash = '#/login'; };
  if (window._installEvt) {
    const b = document.getElementById('inst'); b.style.display = '';
    b.onclick = () => window._installEvt.prompt();
  }
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window._installEvt = e; });

route();
