// 数据库：建表 + 初始数据（只在第一次运行、表为空时写入，不会覆盖已有数据）
const { Pool, types } = require('pg');
// DATE 字段直接返回 'YYYY-MM-DD' 字符串，避免时区导致日期差一天
types.setTypeParser(1082, (v) => v);

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('缺少 DATABASE_URL 环境变量 / DATABASE_URL тохируулаагүй байна');
  process.exit(1);
}
const isLocal = /localhost|127\.0\.0\.1|\.railway\.internal/.test(connectionString);
const pool = new Pool({
  connectionString,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'staff',          -- admin / staff / finance / exec / boss
  companies TEXT[] NOT NULL DEFAULT '{}',       -- {'AJ','BE'}
  status TEXT NOT NULL DEFAULT 'pending',       -- pending / active / disabled
  requested_role TEXT,
  note TEXT,
  lang TEXT DEFAULT 'bi',
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  company TEXT NOT NULL,
  name_zh TEXT NOT NULL,
  name_mn TEXT NOT NULL,
  unit_zh TEXT NOT NULL,
  unit_mn TEXT NOT NULL,
  fixed_spec TEXT,                 -- 固定规格，例如 31*31
  spec_free BOOLEAN DEFAULT false, -- 规格需要手填，例如纸箱尺寸
  active BOOLEAN DEFAULT true,
  sort INT DEFAULT 0
);
CREATE TABLE IF NOT EXISTS opening_stock (
  id SERIAL PRIMARY KEY,
  product_id INT NOT NULL REFERENCES products(id),
  spec TEXT NOT NULL DEFAULT '',
  qty NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(product_id, spec)
);
CREATE TABLE IF NOT EXISTS doc_counters (
  key TEXT PRIMARY KEY,
  n INT NOT NULL
);
CREATE TABLE IF NOT EXISTS docs (
  id SERIAL PRIMARY KEY,
  doc_no TEXT UNIQUE NOT NULL,
  company TEXT NOT NULL,
  type TEXT NOT NULL,                 -- IN / OUT
  status TEXT NOT NULL DEFAULT 'draft', -- draft / pending_finance / pending_exec / approved / rejected / withdrawn / void
  round INT NOT NULL DEFAULT 0,
  applicant_id INT NOT NULL REFERENCES users(id),
  doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
  source_type TEXT,                   -- sale / purchase / production / return / transfer / opening / other
  partner_name TEXT,
  partner_tax_id TEXT,
  partner_phone TEXT,
  total_amount NUMERIC NOT NULL DEFAULT 0,
  paid_amount NUMERIC NOT NULL DEFAULT 0,
  paid_method TEXT,
  remaining_method TEXT,
  remaining_due_date DATE,
  payment_note TEXT,
  carrier_name TEXT,      -- 取货人 / 送货人
  carrier_phone TEXT,
  vehicle_plate TEXT,
  handler_name TEXT,      -- 出库人 / 入库人（仓库）
  handler_phone TEXT,
  notes TEXT,
  void_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS doc_items (
  id SERIAL PRIMARY KEY,
  doc_id INT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  product_id INT NOT NULL REFERENCES products(id),
  spec TEXT NOT NULL DEFAULT '',
  qty NUMERIC NOT NULL,
  unit_price NUMERIC NOT NULL DEFAULT 0,
  amount NUMERIC NOT NULL DEFAULT 0,
  sort INT DEFAULT 0
);
CREATE TABLE IF NOT EXISTS approvals (
  id SERIAL PRIMARY KEY,
  doc_id INT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  round INT NOT NULL,
  step TEXT NOT NULL,        -- finance / exec
  user_id INT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,      -- approve / reject
  comment TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS doc_logs (
  id SERIAL PRIMARY KEY,
  doc_id INT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  user_id INT REFERENCES users(id),
  action TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS photos (
  id SERIAL PRIMARY KEY,
  doc_id INT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  caption TEXT,
  uploaded_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_docs_company ON docs(company, type, status);
CREATE INDEX IF NOT EXISTS idx_items_doc ON doc_items(doc_id);
CREATE INDEX IF NOT EXISTS idx_items_product ON doc_items(product_id, spec);
`;

// 产品初始数据。最后一个数字 = 期初库存（取自 Emeelt工厂出入库统计表 当前结存）
const SEED_PRODUCTS = [
  // Баялаг Эмээлт 饲料厂
  ['BE', '小麦', 'Улаан буудай', '袋', 'шуудай', null, false, 214],
  ['BE', '菜籽', 'Рапсын үр', 'kg', 'кг', null, false, 0],
  ['BE', '油葵', 'Тосны наранцэцгийн үр', 'kg', 'кг', null, false, 0],
  ['BE', '菜籽油', 'Рапсын тос', 'kg', 'кг', null, false, 0],
  ['BE', '葵花油', 'Наранцэцгийн тос', 'kg', 'кг', null, false, 2800],
  ['BE', '菜籽饼', 'Рапсын шахдас', 'kg', 'кг', null, false, 96180],
  ['BE', '葵花饼', 'Наранцэцгийн шахдас', 'kg', 'кг', null, false, 116380],
  ['BE', '预混料', 'Премикс', 'kg', 'кг', null, false, 100],
  ['BE', '豆粕', 'Шар буурцгийн шахдас', 'kg', 'кг', null, false, 90800],
  ['BE', '奶牛低端料', 'Саалийн үнээний энгийн тэжээл', 'kg', 'кг', null, false, 1750],
  ['BE', '奶牛发酵料', 'Саалийн үнээний исгэсэн тэжээл', 'kg', 'кг', null, false, 1750],
  ['BE', '奶牛玉米全价料', 'Саалийн үнээний эрдэнэ шиштэй бүрэн тэжээл', 'kg', 'кг', null, false, 1750],
  ['BE', '奶牛浓缩料', 'Саалийн үнээний өтгөрүүлсэн тэжээл', 'kg', 'кг', null, false, 1750],
  ['BE', '肉牛全价料', 'Махны үхрийн бүрэн тэжээл', 'kg', 'кг', null, false, 0],
  ['BE', '肉牛浓缩料', 'Махны үхрийн өтгөрүүлсэн тэжээл', 'kg', 'кг', null, false, 1750],
  // Алтан Жирэм 纸箱厂（蛋托属于纸箱厂）
  ['AJ', '蛋托大', 'Өндөгний тавиур (том)', '个', 'ширхэг', '31*31', false, 131400],
  ['AJ', '蛋托小', 'Өндөгний тавиур (жижиг)', '个', 'ширхэг', '29*29', false, 113400],
  ['AJ', '纸箱', 'Цаасан хайрцаг', '个', 'ширхэг', null, true, 0],
];

async function init() {
  await pool.query(SCHEMA);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM products');
  if (rows[0].n === 0) {
    let i = 0;
    for (const [company, zh, mn, uzh, umn, fixed, free, open] of SEED_PRODUCTS) {
      i++;
      const r = await pool.query(
        `INSERT INTO products(company,name_zh,name_mn,unit_zh,unit_mn,fixed_spec,spec_free,sort)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [company, zh, mn, uzh, umn, fixed, free, i * 10]
      );
      if (open) {
        await pool.query('INSERT INTO opening_stock(product_id,spec,qty) VALUES($1,$2,$3)', [
          r.rows[0].id, fixed || '', open,
        ]);
      }
    }
    console.log('已写入初始产品和期初库存 / Анхны бараа, үлдэгдэл бүртгэгдлээ');
  }
}

module.exports = { pool, init };
