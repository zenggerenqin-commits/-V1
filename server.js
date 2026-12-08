// Алтан Жирэм / Баялаг Эмээлт — Агуулахын орлого, зарлагын систем
// AJ 纸箱厂 / BE 饲料厂 出入库审批系统
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const { pool, init } = require('./db');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '20mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));

const COMPANIES = ['AJ', 'BE'];
const ROLES = ['admin', 'staff', 'finance', 'exec', 'boss'];
let JWT_SECRET = process.env.JWT_SECRET || null;

// ---------- 工具 ----------
const q = (text, params) => pool.query(text, params);
const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const str = (v, max = 500) => (v == null ? null : String(v).trim().slice(0, max) || null);
const dateOrNull = (v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function err(res, code, msg) {
  return res.status(code).json({ error: msg });
}
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch((e) => {
  console.error(e);
  err(res, 500, 'Серверийн алдаа / 服务器错误: ' + e.message);
});

async function getSecret() {
  if (JWT_SECRET) return JWT_SECRET;
  const r = await q("SELECT value FROM settings WHERE key='jwt_secret'");
  if (r.rows[0]) JWT_SECRET = r.rows[0].value;
  else {
    JWT_SECRET = crypto.randomBytes(32).toString('hex');
    await q("INSERT INTO settings(key,value) VALUES('jwt_secret',$1) ON CONFLICT (key) DO NOTHING", [JWT_SECRET]);
  }
  return JWT_SECRET;
}

function publicUser(u) {
  return {
    id: u.id, username: u.username, name: u.name, phone: u.phone, role: u.role,
    companies: u.companies, status: u.status, requested_role: u.requested_role,
    note: u.note, lang: u.lang, created_at: u.created_at,
  };
}

const auth = wrap(async (req, res, next) => {
  const token = req.cookies.inv_token || (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return err(res, 401, 'Нэвтэрнэ үү / 请先登录');
  let payload;
  try { payload = jwt.verify(token, await getSecret()); } catch { return err(res, 401, 'Нэвтэрнэ үү / 请先登录'); }
  const r = await q('SELECT * FROM users WHERE id=$1', [payload.uid]);
  const u = r.rows[0];
  if (!u || u.status !== 'active') return err(res, 401, 'Эрх идэвхгүй / 账号未启用');
  req.user = u;
  next();
});
const allCompanies = (u) => ['admin', 'boss'].includes(u.role) ? COMPANIES : u.companies || [];
const onlyAdmin = (req, res, next) => req.user.role === 'admin' ? next() : err(res, 403, 'Зөвхөн админ / 仅管理员');

function canView(u, d) {
  if (['admin', 'boss'].includes(u.role)) return true;
  if (['finance', 'exec'].includes(u.role) && (u.companies || []).includes(d.company)) return true;
  return d.applicant_id === u.id;
}
function canEdit(u, d) {
  return d.applicant_id === u.id && ['draft', 'withdrawn', 'rejected'].includes(d.status);
}
function stepFor(status) {
  return status === 'pending_finance' ? 'finance' : status === 'pending_exec' ? 'exec' : null;
}
function canApprove(u, d) {
  const step = stepFor(d.status);
  return !!step && u.role === step && (u.companies || []).includes(d.company);
}

async function log(client, docId, userId, action, note) {
  await client.query('INSERT INTO doc_logs(doc_id,user_id,action,note) VALUES($1,$2,$3,$4)', [docId, userId, action, note || null]);
}

// ---------- 账号 ----------
app.post('/api/register', wrap(async (req, res) => {
  const username = str(req.body.username, 50);
  const password = String(req.body.password || '');
  const name = str(req.body.name, 100);
  if (!username || !/^[A-Za-z0-9_.\-а-яА-ЯөүӨҮёЁ]{2,50}$/.test(username)) return err(res, 400, 'Нэвтрэх нэр буруу / 用户名格式不对');
  if (password.length < 6) return err(res, 400, 'Нууц үг хамгийн багадаа 6 тэмдэгт / 密码至少6位');
  if (!name) return err(res, 400, 'Нэрээ бичнэ үү / 请填写姓名');
  const exists = await q('SELECT 1 FROM users WHERE lower(username)=lower($1)', [username]);
  if (exists.rows[0]) return err(res, 400, 'Энэ нэр бүртгэлтэй байна / 用户名已存在');
  const companies = (Array.isArray(req.body.companies) ? req.body.companies : []).filter((c) => COMPANIES.includes(c));
  const requested = ROLES.includes(req.body.requested_role) && req.body.requested_role !== 'admin' ? req.body.requested_role : 'staff';
  const hash = await bcrypt.hash(password, 10);
  // 系统里还没有管理员时，第一个注册的人自动成为管理员
  const admins = await q("SELECT count(*)::int n FROM users WHERE role='admin' AND status='active'");
  const first = admins.rows[0].n === 0;
  await q(
    `INSERT INTO users(username,password_hash,name,phone,role,companies,status,requested_role,note)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [username, hash, name, str(req.body.phone, 50), first ? 'admin' : 'staff', first ? COMPANIES : companies,
      first ? 'active' : 'pending', requested, str(req.body.note, 300)]
  );
  res.json({ ok: true, first });
}));

app.post('/api/login', wrap(async (req, res) => {
  const r = await q('SELECT * FROM users WHERE lower(username)=lower($1)', [String(req.body.username || '').trim()]);
  const u = r.rows[0];
  if (!u || !(await bcrypt.compare(String(req.body.password || ''), u.password_hash))) return err(res, 400, 'Нэр эсвэл нууц үг буруу / 用户名或密码错误');
  if (u.status === 'pending') return err(res, 403, 'Админ зөвшөөрөөгүй байна / 账号等待管理员审核');
  if (u.status !== 'active') return err(res, 403, 'Эрх хаагдсан / 账号已停用');
  const token = jwt.sign({ uid: u.id }, await getSecret(), { expiresIn: '30d' });
  res.cookie('inv_token', token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
  res.json({ user: publicUser(u), token });
}));
app.post('/api/logout', (req, res) => { res.clearCookie('inv_token'); res.json({ ok: true }); });
app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.put('/api/me/lang', auth, wrap(async (req, res) => {
  const lang = ['mn', 'bi'].includes(req.body.lang) ? req.body.lang : 'bi';
  await q('UPDATE users SET lang=$1 WHERE id=$2', [lang, req.user.id]);
  res.json({ ok: true });
}));
app.post('/api/me/password', auth, wrap(async (req, res) => {
  if (!(await bcrypt.compare(String(req.body.old || ''), req.user.password_hash))) return err(res, 400, 'Хуучин нууц үг буруу / 原密码错误');
  if (String(req.body.new || '').length < 6) return err(res, 400, 'Нууц үг хамгийн багадаа 6 тэмдэгт / 密码至少6位');
  await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(String(req.body.new), 10), req.user.id]);
  res.json({ ok: true });
}));

// 管理员：用户管理
app.get('/api/users', auth, onlyAdmin, wrap(async (req, res) => {
  const r = await q('SELECT * FROM users ORDER BY status=\'pending\' DESC, id');
  res.json(r.rows.map(publicUser));
}));
app.put('/api/users/:id', auth, onlyAdmin, wrap(async (req, res) => {
  const id = +req.params.id;
  const r = await q('SELECT * FROM users WHERE id=$1', [id]);
  const u = r.rows[0];
  if (!u) return err(res, 404, 'Not found');
  const role = ROLES.includes(req.body.role) ? req.body.role : u.role;
  const status = ['pending', 'active', 'disabled'].includes(req.body.status) ? req.body.status : u.status;
  const companies = Array.isArray(req.body.companies) ? req.body.companies.filter((c) => COMPANIES.includes(c)) : u.companies;
  if (id === req.user.id && (role !== 'admin' || status !== 'active')) return err(res, 400, 'Өөрийн админ эрхийг хасах боломжгүй / 不能取消自己的管理员权限');
  await q('UPDATE users SET role=$1,status=$2,companies=$3,name=$4,phone=$5 WHERE id=$6', [
    role, status, companies, str(req.body.name, 100) || u.name, str(req.body.phone, 50), id,
  ]);
  res.json({ ok: true });
}));
app.post('/api/users/:id/password', auth, onlyAdmin, wrap(async (req, res) => {
  if (String(req.body.password || '').length < 6) return err(res, 400, 'Нууц үг хамгийн багадаа 6 тэмдэгт / 密码至少6位');
  await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(String(req.body.password), 10), +req.params.id]);
  res.json({ ok: true });
}));

// ---------- 产品 ----------
app.get('/api/products', auth, wrap(async (req, res) => {
  const r = await q('SELECT * FROM products ORDER BY company, sort, id');
  res.json(r.rows);
}));
app.post('/api/products', auth, onlyAdmin, wrap(async (req, res) => {
  const b = req.body;
  if (!COMPANIES.includes(b.company) || !str(b.name_zh) || !str(b.name_mn)) return err(res, 400, 'Мэдээлэл дутуу / 信息不完整');
  const r = await q(
    `INSERT INTO products(company,name_zh,name_mn,unit_zh,unit_mn,fixed_spec,spec_free,sort)
     VALUES($1,$2,$3,$4,$5,$6,$7,(SELECT coalesce(max(sort),0)+10 FROM products)) RETURNING *`,
    [b.company, str(b.name_zh), str(b.name_mn), str(b.unit_zh) || '个', str(b.unit_mn) || 'ширхэг', str(b.fixed_spec), !!b.spec_free]
  );
  res.json(r.rows[0]);
}));
app.put('/api/products/:id', auth, onlyAdmin, wrap(async (req, res) => {
  const b = req.body;
  await q(
    `UPDATE products SET name_zh=$1,name_mn=$2,unit_zh=$3,unit_mn=$4,fixed_spec=$5,spec_free=$6,active=$7 WHERE id=$8`,
    [str(b.name_zh), str(b.name_mn), str(b.unit_zh), str(b.unit_mn), str(b.fixed_spec), !!b.spec_free, b.active !== false, +req.params.id]
  );
  res.json({ ok: true });
}));

// ---------- 库存 ----------
async function stockRows(company, client = pool) {
  const r = await client.query(
    `WITH keys AS (
       SELECT product_id, spec FROM opening_stock
       UNION SELECT i.product_id, i.spec FROM doc_items i JOIN docs d ON d.id=i.doc_id
     ),
     mv AS (
       SELECT i.product_id, i.spec,
         sum(CASE WHEN d.type='IN' AND d.status='approved' THEN i.qty ELSE 0 END) AS in_qty,
         sum(CASE WHEN d.type='OUT' AND d.status='approved' THEN i.qty ELSE 0 END) AS out_qty,
         sum(CASE WHEN d.type='IN' AND d.status='approved' THEN i.amount ELSE 0 END) AS in_amount,
         sum(CASE WHEN d.type='OUT' AND d.status='approved' THEN i.amount ELSE 0 END) AS out_amount,
         sum(CASE WHEN d.type='OUT' AND d.status IN ('pending_finance','pending_exec') THEN i.qty ELSE 0 END) AS pending_out,
         sum(CASE WHEN d.type='IN' AND d.status IN ('pending_finance','pending_exec') THEN i.qty ELSE 0 END) AS pending_in
       FROM doc_items i JOIN docs d ON d.id=i.doc_id GROUP BY i.product_id, i.spec
     )
     SELECT p.id product_id, p.company, p.name_zh, p.name_mn, p.unit_zh, p.unit_mn, p.sort, k.spec,
       coalesce(o.qty,0)::float opening, coalesce(mv.in_qty,0)::float in_qty, coalesce(mv.out_qty,0)::float out_qty,
       coalesce(mv.in_amount,0)::float in_amount, coalesce(mv.out_amount,0)::float out_amount,
       coalesce(mv.pending_out,0)::float pending_out, coalesce(mv.pending_in,0)::float pending_in,
       (coalesce(o.qty,0)+coalesce(mv.in_qty,0)-coalesce(mv.out_qty,0))::float current
     FROM keys k JOIN products p ON p.id=k.product_id
     LEFT JOIN opening_stock o ON o.product_id=k.product_id AND o.spec=k.spec
     LEFT JOIN mv ON mv.product_id=k.product_id AND mv.spec=k.spec
     WHERE ($1::text IS NULL OR p.company=$1)
     ORDER BY p.company, p.sort, k.spec`,
    [company || null]
  );
  return r.rows;
}
app.get('/api/stock', auth, wrap(async (req, res) => {
  const allowed = allCompanies(req.user);
  const company = req.query.company && allowed.includes(req.query.company) ? req.query.company : null;
  const rows = (await stockRows(company)).filter((r) => allowed.includes(r.company));
  // 产品即使没有任何记录也显示 0
  const prods = await q('SELECT * FROM products WHERE active ORDER BY company, sort');
  for (const p of prods.rows) {
    if (!allowed.includes(p.company) || (company && p.company !== company)) continue;
    if (!rows.some((r) => r.product_id === p.id)) {
      rows.push({ product_id: p.id, company: p.company, name_zh: p.name_zh, name_mn: p.name_mn, unit_zh: p.unit_zh, unit_mn: p.unit_mn,
        sort: p.sort, spec: p.fixed_spec || '', opening: 0, in_qty: 0, out_qty: 0, in_amount: 0, out_amount: 0, pending_out: 0, pending_in: 0, current: 0 });
    }
  }
  rows.sort((a, b) => a.company.localeCompare(b.company) || a.sort - b.sort || a.spec.localeCompare(b.spec));
  res.json(rows);
}));
app.put('/api/opening', auth, onlyAdmin, wrap(async (req, res) => {
  const pid = +req.body.product_id;
  const spec = String(req.body.spec || '').trim();
  await q(
    `INSERT INTO opening_stock(product_id,spec,qty) VALUES($1,$2,$3)
     ON CONFLICT(product_id,spec) DO UPDATE SET qty=EXCLUDED.qty, updated_at=now()`,
    [pid, spec, num(req.body.qty)]
  );
  res.json({ ok: true });
}));

// ---------- 单据 ----------
async function nextDocNo(client, company, type) {
  const now = new Date(Date.now() + 8 * 3600e3); // Улаанбаатар UTC+8
  const ym = String(now.getUTCFullYear()).slice(2) + String(now.getUTCMonth() + 1).padStart(2, '0');
  const key = `${company}-${type}-${ym}`;
  const r = await client.query(
    'INSERT INTO doc_counters(key,n) VALUES($1,1) ON CONFLICT(key) DO UPDATE SET n=doc_counters.n+1 RETURNING n', [key]
  );
  return `${company}-${type}-${ym}-${String(r.rows[0].n).padStart(4, '0')}`;
}

async function loadDoc(id, client = pool) {
  const r = await client.query(
    `SELECT d.*, u.name applicant_name, u.phone applicant_phone FROM docs d JOIN users u ON u.id=d.applicant_id WHERE d.id=$1`, [id]
  );
  return r.rows[0];
}

async function fullDoc(id) {
  const d = await loadDoc(id);
  if (!d) return null;
  const [items, approvals, logs, photos] = await Promise.all([
    q(`SELECT i.*, i.qty::float qty, i.unit_price::float unit_price, i.amount::float amount,
         p.name_zh, p.name_mn, p.unit_zh, p.unit_mn FROM doc_items i JOIN products p ON p.id=i.product_id
       WHERE doc_id=$1 ORDER BY i.sort, i.id`, [id]),
    q(`SELECT a.*, u.name user_name FROM approvals a JOIN users u ON u.id=a.user_id WHERE doc_id=$1 ORDER BY a.id`, [id]),
    q(`SELECT l.*, u.name user_name FROM doc_logs l LEFT JOIN users u ON u.id=l.user_id WHERE doc_id=$1 ORDER BY l.id`, [id]),
    q(`SELECT id, caption, created_at, uploaded_by FROM photos WHERE doc_id=$1 ORDER BY id`, [id]),
  ]);
  d.total_amount = Number(d.total_amount);
  d.paid_amount = Number(d.paid_amount);
  d.items = items.rows;
  d.approvals = approvals.rows;
  d.current_approvals = approvals.rows.filter((a) => a.round === d.round);
  d.logs = logs.rows;
  d.photos = photos.rows;
  return d;
}

function readDocBody(b) {
  const items = (Array.isArray(b.items) ? b.items : [])
    .map((it, i) => ({
      product_id: +it.product_id,
      spec: String(it.spec || '').trim().slice(0, 100),
      qty: num(it.qty),
      unit_price: num(it.unit_price),
      sort: i,
    }))
    .filter((it) => it.product_id && it.qty > 0);
  items.forEach((it) => { it.amount = Math.round(it.qty * it.unit_price * 100) / 100; });
  return {
    company: b.company,
    type: b.type,
    doc_date: dateOrNull(b.doc_date),
    source_type: str(b.source_type, 30),
    partner_name: str(b.partner_name, 200),
    partner_tax_id: str(b.partner_tax_id, 50),
    partner_phone: str(b.partner_phone, 50),
    paid_amount: num(b.paid_amount),
    paid_method: str(b.paid_method, 100),
    remaining_method: str(b.remaining_method, 200),
    remaining_due_date: dateOrNull(b.remaining_due_date),
    payment_note: str(b.payment_note, 500),
    carrier_name: str(b.carrier_name, 100),
    carrier_phone: str(b.carrier_phone, 50),
    vehicle_plate: str(b.vehicle_plate, 50),
    handler_name: str(b.handler_name, 100),
    handler_phone: str(b.handler_phone, 50),
    notes: str(b.notes, 1000),
    items,
  };
}

async function validateItems(client, company, items) {
  if (!items.length) return 'Бараа нэмнэ үү / 请至少添加一个产品';
  for (const it of items) {
    const p = (await client.query('SELECT * FROM products WHERE id=$1', [it.product_id])).rows[0];
    if (!p || p.company !== company) return 'Бараа буруу / 产品不属于该公司';
    if (p.fixed_spec) it.spec = p.fixed_spec;
    if (p.spec_free && !it.spec) return `${p.name_mn}: хэмжээ бичнэ үү / ${p.name_zh}：请填写尺寸规格`;
  }
  return null;
}

// 出库库存检查，返回不足的明细
async function stockShortage(client, doc) {
  if (doc.type !== 'OUT') return [];
  const stock = await stockRows(doc.company, client);
  const need = {};
  for (const it of doc.items) {
    const k = it.product_id + '|' + it.spec;
    need[k] = (need[k] || 0) + Number(it.qty);
  }
  const out = [];
  for (const [k, qty] of Object.entries(need)) {
    const [pid, spec] = k.split('|');
    const s = stock.find((r) => r.product_id === +pid && r.spec === spec);
    const cur = s ? s.current : 0;
    if (qty > cur) {
      const p = (await client.query('SELECT name_zh,name_mn FROM products WHERE id=$1', [+pid])).rows[0];
      out.push({ name_mn: p.name_mn, name_zh: p.name_zh, spec, need: qty, current: cur });
    }
  }
  return out;
}

app.get('/api/docs', auth, wrap(async (req, res) => {
  const u = req.user;
  const cond = [];
  const params = [];
  const add = (sql, v) => { params.push(v); cond.push(sql.replace('?', '$' + params.length)); };
  if (['admin', 'boss'].includes(u.role)) { /* all */ }
  else if (['finance', 'exec'].includes(u.role)) add('(d.company = ANY(?::text[]) OR d.applicant_id=' + u.id + ')', u.companies);
  else add('d.applicant_id = ?', u.id);
  if (req.query.company) add('d.company = ?', req.query.company);
  if (req.query.type) add('d.type = ?', req.query.type);
  if (req.query.status === 'pending') cond.push("d.status IN ('pending_finance','pending_exec')");
  else if (req.query.status) add('d.status = ?', req.query.status);
  if (req.query.mine === '1') add('d.applicant_id = ?', u.id);
  if (req.query.todo === '1') {
    if (u.role === 'finance') cond.push("d.status='pending_finance'");
    else if (u.role === 'exec') cond.push("d.status='pending_exec'");
    else cond.push('false');
  }
  if (req.query.from) add('d.doc_date >= ?', req.query.from);
  if (req.query.to) add('d.doc_date <= ?', req.query.to);
  if (req.query.q) {
    const n = params.length + 1;
    add(`(d.doc_no ILIKE ? OR d.partner_name ILIKE $${n} OR d.carrier_name ILIKE $${n} OR d.partner_tax_id ILIKE $${n})`, '%' + req.query.q + '%');
  }
  const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const r = await q(
    `SELECT d.id, d.doc_no, d.company, d.type, d.status, d.doc_date, d.partner_name, d.total_amount::float total_amount,
       d.paid_amount::float paid_amount, d.created_at, d.submitted_at, d.approved_at, u.name applicant_name, d.applicant_id,
       (SELECT string_agg(p.name_mn || CASE WHEN i.spec<>'' THEN ' '||i.spec ELSE '' END || ' ×' || trim(to_char(i.qty,'FM999999999990.###')), ', ' ORDER BY i.sort)
          FROM doc_items i JOIN products p ON p.id=i.product_id WHERE i.doc_id=d.id) items_mn,
       (SELECT string_agg(p.name_zh || CASE WHEN i.spec<>'' THEN ' '||i.spec ELSE '' END || ' ×' || trim(to_char(i.qty,'FM999999999990.###')), ', ' ORDER BY i.sort)
          FROM doc_items i JOIN products p ON p.id=i.product_id WHERE i.doc_id=d.id) items_zh
     FROM docs d JOIN users u ON u.id=d.applicant_id ${where}
     ORDER BY d.created_at DESC LIMIT 500`,
    params
  );
  // 只显示用户能访问的公司
  const allowed = allCompanies(u);
  res.json(r.rows.filter((d) => allowed.includes(d.company) || d.applicant_id === u.id));
}));

app.get('/api/summary', auth, wrap(async (req, res) => {
  const u = req.user;
  let todo = 0;
  if (['finance', 'exec'].includes(u.role)) {
    const st = u.role === 'finance' ? 'pending_finance' : 'pending_exec';
    todo = (await q('SELECT count(*)::int n FROM docs WHERE status=$1 AND company = ANY($2::text[])', [st, u.companies])).rows[0].n;
  }
  const mine = (await q(
    `SELECT status, count(*)::int n FROM docs WHERE applicant_id=$1 GROUP BY status`, [u.id]
  )).rows;
  let pendingUsers = 0;
  if (u.role === 'admin') pendingUsers = (await q("SELECT count(*)::int n FROM users WHERE status='pending'")).rows[0].n;
  res.json({ todo, mine, pendingUsers });
}));

app.post('/api/docs', auth, wrap(async (req, res) => {
  const u = req.user;
  if (u.role === 'boss') return err(res, 403, 'Захирал зөвхөн харах эрхтэй / BOSS 只能查看');
  const b = readDocBody(req.body);
  if (!COMPANIES.includes(b.company) || !allCompanies(u).includes(b.company)) return err(res, 400, 'Компани сонгоно уу / 请选择有权限的公司');
  if (!['IN', 'OUT'].includes(b.type)) return err(res, 400, 'Type?');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const v = await validateItems(client, b.company, b.items);
    if (v) { await client.query('ROLLBACK'); return err(res, 400, v); }
    const docNo = await nextDocNo(client, b.company, b.type);
    const total = b.items.reduce((s, i) => s + i.amount, 0);
    const r = await client.query(
      `INSERT INTO docs(doc_no,company,type,applicant_id,doc_date,source_type,partner_name,partner_tax_id,partner_phone,
        total_amount,paid_amount,paid_method,remaining_method,remaining_due_date,payment_note,carrier_name,carrier_phone,
        vehicle_plate,handler_name,handler_phone,notes)
       VALUES($1,$2,$3,$4,coalesce($5::date,(now() AT TIME ZONE 'Asia/Ulaanbaatar')::date),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
      [docNo, b.company, b.type, u.id, b.doc_date, b.source_type, b.partner_name, b.partner_tax_id, b.partner_phone, total,
        b.paid_amount, b.paid_method, b.remaining_method, b.remaining_due_date, b.payment_note, b.carrier_name, b.carrier_phone,
        b.vehicle_plate, b.handler_name, b.handler_phone, b.notes]
    );
    const id = r.rows[0].id;
    for (const it of b.items) {
      await client.query('INSERT INTO doc_items(doc_id,product_id,spec,qty,unit_price,amount,sort) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [id, it.product_id, it.spec, it.qty, it.unit_price, it.amount, it.sort]);
    }
    await log(client, id, u.id, 'create');
    await client.query('COMMIT');
    res.json({ id, doc_no: docNo });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.get('/api/docs/:id', auth, wrap(async (req, res) => {
  const d = await fullDoc(+req.params.id);
  if (!d || !canView(req.user, d)) return err(res, 404, 'Олдсонгүй / 未找到');
  d.can = {
    edit: canEdit(req.user, d),
    withdraw: d.applicant_id === req.user.id && ['pending_finance', 'pending_exec'].includes(d.status),
    submit: canEdit(req.user, d),
    approve: canApprove(req.user, d),
    void: req.user.role === 'admin' && d.status === 'approved',
    del: d.applicant_id === req.user.id && d.status === 'draft',
    photo: req.user.role !== 'boss' && (d.applicant_id === req.user.id || ['admin', 'finance', 'exec'].includes(req.user.role)) && d.status !== 'void',
    pickup: req.user.role !== 'boss' && (d.applicant_id === req.user.id || ['admin', 'finance', 'exec'].includes(req.user.role)) && d.status === 'approved',
  };
  res.json(d);
}));

app.put('/api/docs/:id', auth, wrap(async (req, res) => {
  const d = await loadDoc(+req.params.id);
  if (!d || !canEdit(req.user, d)) return err(res, 403, 'Засах боломжгүй / 当前状态不能修改');
  const b = readDocBody({ ...req.body, company: d.company, type: d.type });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const v = await validateItems(client, d.company, b.items);
    if (v) { await client.query('ROLLBACK'); return err(res, 400, v); }
    const total = b.items.reduce((s, i) => s + i.amount, 0);
    await client.query(
      `UPDATE docs SET doc_date=coalesce($1::date,doc_date),source_type=$2,partner_name=$3,partner_tax_id=$4,partner_phone=$5,
        total_amount=$6,paid_amount=$7,paid_method=$8,remaining_method=$9,remaining_due_date=$10,payment_note=$11,
        carrier_name=$12,carrier_phone=$13,vehicle_plate=$14,handler_name=$15,handler_phone=$16,notes=$17,updated_at=now() WHERE id=$18`,
      [b.doc_date, b.source_type, b.partner_name, b.partner_tax_id, b.partner_phone, total, b.paid_amount, b.paid_method,
        b.remaining_method, b.remaining_due_date, b.payment_note, b.carrier_name, b.carrier_phone, b.vehicle_plate,
        b.handler_name, b.handler_phone, b.notes, d.id]
    );
    await client.query('DELETE FROM doc_items WHERE doc_id=$1', [d.id]);
    for (const it of b.items) {
      await client.query('INSERT INTO doc_items(doc_id,product_id,spec,qty,unit_price,amount,sort) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [d.id, it.product_id, it.spec, it.qty, it.unit_price, it.amount, it.sort]);
    }
    await log(client, d.id, req.user.id, 'edit');
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.delete('/api/docs/:id', auth, wrap(async (req, res) => {
  const d = await loadDoc(+req.params.id);
  if (!d || d.applicant_id !== req.user.id || d.status !== 'draft') return err(res, 403, 'Устгах боломжгүй / 不能删除');
  await q('DELETE FROM docs WHERE id=$1', [d.id]);
  res.json({ ok: true });
}));

app.post('/api/docs/:id/submit', auth, wrap(async (req, res) => {
  const d = await fullDoc(+req.params.id);
  if (!d || !canEdit(req.user, d)) return err(res, 403, 'Илгээх боломжгүй / 当前状态不能提交');
  if (!d.items.length) return err(res, 400, 'Бараа нэмнэ үү / 请至少添加一个产品');
  if (d.type === 'OUT' && !d.partner_name) return err(res, 400, 'Харилцагчийн нэр бичнэ үү / 请填写客户公司名');
  const short = await stockShortage(pool, d);
  if (short.length && !req.body.force) return res.status(409).json({ shortage: short });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE docs SET status='pending_finance', round=round+1, submitted_at=now(), updated_at=now()
       WHERE id=$1 AND status IN ('draft','withdrawn','rejected') RETURNING round`, [d.id]
    );
    if (!r.rows[0]) { await client.query('ROLLBACK'); return err(res, 409, 'Төлөв өөрчлөгдсөн / 状态已变化，请刷新'); }
    await log(client, d.id, req.user.id, d.round > 0 ? 'resubmit' : 'submit', short.length ? 'stock_warning' : null);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.post('/api/docs/:id/withdraw', auth, wrap(async (req, res) => {
  const d = await loadDoc(+req.params.id);
  if (!d || d.applicant_id !== req.user.id) return err(res, 403, 'Эрхгүй / 无权限');
  const r = await q(
    `UPDATE docs SET status='withdrawn', updated_at=now() WHERE id=$1 AND status IN ('pending_finance','pending_exec') RETURNING id`, [d.id]
  );
  if (!r.rows[0]) return err(res, 409, 'Буцаах боломжгүй (аль хэдийн батлагдсан?) / 不能撤回（可能已审批完成）');
  await log(pool, d.id, req.user.id, 'withdraw', str(req.body.comment));
  res.json({ ok: true });
}));

app.post('/api/docs/:id/approve', auth, wrap(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const d = (await client.query('SELECT * FROM docs WHERE id=$1 FOR UPDATE', [+req.params.id])).rows[0];
    if (!d || !canApprove(req.user, d)) { await client.query('ROLLBACK'); return err(res, 403, 'Батлах эрхгүй эсвэл төлөв өөрчлөгдсөн / 无审批权限或状态已变化'); }
    const step = stepFor(d.status);
    const next = step === 'finance' ? 'pending_exec' : 'approved';
    await client.query('INSERT INTO approvals(doc_id,round,step,user_id,action,comment) VALUES($1,$2,$3,$4,$5,$6)',
      [d.id, d.round, step, req.user.id, 'approve', str(req.body.comment)]);
    await client.query(
      `UPDATE docs SET status=$1, updated_at=now(), approved_at=CASE WHEN $1='approved' THEN now() ELSE approved_at END WHERE id=$2`,
      [next, d.id]
    );
    await log(client, d.id, req.user.id, 'approve_' + step, str(req.body.comment));
    await client.query('COMMIT');
    res.json({ ok: true, status: next });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.post('/api/docs/:id/reject', auth, wrap(async (req, res) => {
  const comment = str(req.body.comment);
  if (!comment) return err(res, 400, 'Шалтгаан бичнэ үү / 请填写驳回原因');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const d = (await client.query('SELECT * FROM docs WHERE id=$1 FOR UPDATE', [+req.params.id])).rows[0];
    if (!d || !canApprove(req.user, d)) { await client.query('ROLLBACK'); return err(res, 403, 'Эрхгүй / 无权限'); }
    const step = stepFor(d.status);
    await client.query('INSERT INTO approvals(doc_id,round,step,user_id,action,comment) VALUES($1,$2,$3,$4,$5,$6)',
      [d.id, d.round, step, req.user.id, 'reject', comment]);
    await client.query("UPDATE docs SET status='rejected', updated_at=now() WHERE id=$1", [d.id]);
    await log(client, d.id, req.user.id, 'reject_' + step, comment);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

app.post('/api/docs/:id/void', auth, onlyAdmin, wrap(async (req, res) => {
  const reason = str(req.body.comment);
  if (!reason) return err(res, 400, 'Шалтгаан бичнэ үү / 请填写作废原因');
  const r = await q("UPDATE docs SET status='void', void_reason=$1, updated_at=now() WHERE id=$2 AND status='approved' RETURNING id", [reason, +req.params.id]);
  if (!r.rows[0]) return err(res, 409, 'Боломжгүй / 不能作废');
  await log(pool, +req.params.id, req.user.id, 'void', reason);
  res.json({ ok: true });
}));

// 批准后补充/修改提货信息（取货人、电话、车牌、出库人）
app.put('/api/docs/:id/pickup', auth, wrap(async (req, res) => {
  const d = await loadDoc(+req.params.id);
  const u = req.user;
  if (!d || d.status !== 'approved' || u.role === 'boss' || !(d.applicant_id === u.id || ['admin', 'finance', 'exec'].includes(u.role)) || !canView(u, d))
    return err(res, 403, 'Эрхгүй / 无权限');
  const b = req.body;
  await q('UPDATE docs SET carrier_name=$1,carrier_phone=$2,vehicle_plate=$3,handler_name=$4,handler_phone=$5,updated_at=now() WHERE id=$6',
    [str(b.carrier_name, 100), str(b.carrier_phone, 50), str(b.vehicle_plate, 50), str(b.handler_name, 100), str(b.handler_phone, 50), d.id]);
  await log(pool, d.id, u.id, 'pickup_info');
  res.json({ ok: true });
}));

// ---------- 照片 ----------
app.post('/api/docs/:id/photos', auth, wrap(async (req, res) => {
  const d = await loadDoc(+req.params.id);
  const u = req.user;
  if (!d || !canView(u, d) || u.role === 'boss' || d.status === 'void' || !(d.applicant_id === u.id || ['admin', 'finance', 'exec'].includes(u.role)))
    return err(res, 403, 'Эрхгүй / 无权限');
  const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(String(req.body.data || ''));
  if (!m) return err(res, 400, 'Зураг буруу / 图片格式不对');
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 8 * 1024 * 1024) return err(res, 400, 'Зураг хэт том / 图片太大');
  const cnt = (await q('SELECT count(*)::int n FROM photos WHERE doc_id=$1', [d.id])).rows[0].n;
  if (cnt >= 20) return err(res, 400, 'Хамгийн ихдээ 20 зураг / 最多20张');
  const r = await q('INSERT INTO photos(doc_id,mime,data,caption,uploaded_by) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [d.id, m[1], buf, str(req.body.caption, 200), u.id]);
  await log(pool, d.id, u.id, 'photo');
  res.json({ id: r.rows[0].id });
}));
app.get('/api/photos/:id', auth, wrap(async (req, res) => {
  const r = await q('SELECT p.mime, p.data, p.doc_id FROM photos p WHERE p.id=$1', [+req.params.id]);
  const p = r.rows[0];
  if (!p) return err(res, 404, 'Not found');
  const d = await loadDoc(p.doc_id);
  if (!canView(req.user, d)) return err(res, 404, 'Not found');
  res.set('Content-Type', p.mime);
  res.set('Cache-Control', 'private, max-age=86400');
  res.send(p.data);
}));
app.delete('/api/photos/:id', auth, wrap(async (req, res) => {
  const p = (await q('SELECT * FROM photos WHERE id=$1', [+req.params.id])).rows[0];
  if (!p) return err(res, 404, 'Not found');
  const d = await loadDoc(p.doc_id);
  const ok = req.user.role === 'admin' || (p.uploaded_by === req.user.id && d.status !== 'approved');
  if (!ok) return err(res, 403, 'Эрхгүй / 无权限');
  await q('DELETE FROM photos WHERE id=$1', [p.id]);
  res.json({ ok: true });
}));

// ---------- 导出 Excel(CSV) ----------
app.get('/api/export.csv', auth, wrap(async (req, res) => {
  const u = req.user;
  if (!['admin', 'boss', 'finance', 'exec'].includes(u.role)) return err(res, 403, 'Эрхгүй / 无权限');
  const allowed = allCompanies(u);
  const params = [allowed];
  let where = "d.company = ANY($1::text[]) AND d.status='approved'";
  if (req.query.company) { params.push(req.query.company); where += ` AND d.company=$${params.length}`; }
  if (req.query.type) { params.push(req.query.type); where += ` AND d.type=$${params.length}`; }
  if (req.query.from) { params.push(req.query.from); where += ` AND d.doc_date>=$${params.length}`; }
  if (req.query.to) { params.push(req.query.to); where += ` AND d.doc_date<=$${params.length}`; }
  const r = await q(
    `SELECT d.doc_date, d.doc_no, d.company, d.type, p.name_mn, p.name_zh, i.spec, p.unit_mn, i.qty, i.unit_price, i.amount,
       d.partner_name, d.partner_tax_id, d.total_amount, d.paid_amount, d.remaining_method, d.remaining_due_date,
       d.carrier_name, d.carrier_phone, d.vehicle_plate, d.handler_name, u.name applicant, d.notes
     FROM docs d JOIN doc_items i ON i.doc_id=d.id JOIN products p ON p.id=i.product_id JOIN users u ON u.id=d.applicant_id
     WHERE ${where} ORDER BY d.doc_date, d.doc_no, i.sort`, params
  );
  const head = ['Огноо 日期', 'Баримт № 单号', 'Компани 公司', 'Төрөл 类型', 'Бараа', '产品', 'Хэмжээ 规格', 'Нэгж 单位', 'Тоо 数量',
    'Нэгж үнэ 单价', 'Дүн 金额', 'Харилцагч 客户/供应商', 'ТТД 税号', 'Нийт дүн 总额', 'Төлсөн 已付', 'Үлдэгдэл төлөх 剩余支付方式',
    'Төлөх огноо 付款日期', 'Тээвэрлэгч 取/送货人', 'Утас 电话', 'Улсын дугаар 车牌', 'Агуулах 出入库人', 'Хүсэлт гаргагч 申请人', 'Тайлбар 备注'];
  const esc = (v) => {
    if (v == null) return '';
    if (v instanceof Date) v = v.toISOString().slice(0, 10);
    v = String(v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  const lines = [head.join(',')];
  for (const x of r.rows) {
    lines.push([x.doc_date, x.doc_no, x.company, x.type === 'IN' ? 'Орлого 入库' : 'Зарлага 出库', x.name_mn, x.name_zh, x.spec, x.unit_mn,
      x.qty, x.unit_price, x.amount, x.partner_name, x.partner_tax_id, x.total_amount, x.paid_amount, x.remaining_method,
      x.remaining_due_date, x.carrier_name, x.carrier_phone, x.vehicle_plate, x.handler_name, x.applicant, x.notes].map(esc).join(','));
  }
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="inventory-${Date.now()}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
}));

app.get('/healthz', (req, res) => res.send('ok'));
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const PORT = process.env.PORT || 3000;
init().then(getSecret).then(() => {
  app.listen(PORT, () => console.log('Server running on port ' + PORT));
}).catch((e) => { console.error('启动失败', e); process.exit(1); });
