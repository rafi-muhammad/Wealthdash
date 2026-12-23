import { Router } from 'express';
import db from '../db/connection.js';
import { successResponse, errorResponse, currentPeriod } from '../utils/helpers.js';

const router = Router();

function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Bangun klausa filter transaksi yang sama dengan halaman Transaksi. */
function buildTxFilter(query: any, opts: { alias?: string } = {}): { clauses: string[]; sql: string; params: any[] } {
  const a = opts.alias ? `${opts.alias}.` : '';
  const clauses: string[] = [];
  const params: any[] = [];

  if (query.wallet_id) {
    clauses.push(`(${a}wallet_id = ? OR ${a}to_wallet_id = ?)`);
    params.push(query.wallet_id, query.wallet_id);
  }
  if (query.category_id) {
    clauses.push(`${a}category_id = ?`);
    params.push(query.category_id);
  }
  if (query.type) {
    clauses.push(`${a}type = ?`);
    params.push(query.type);
  }
  if (query.date_from) {
    clauses.push(`${a}date >= ?`);
    params.push(query.date_from);
  }
  if (query.date_to) {
    clauses.push(`${a}date <= ?`);
    params.push(query.date_to);
  }
  if (query.period) {
    const period = String(query.period);
    const now = new Date();
    if (period === 'today') {
      clauses.push(`${a}date = ?`);
      params.push(localDateStr(now));
    } else if (period === 'this_week') {
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7));
      const start = new Date(end);
      start.setDate(end.getDate() - 6);
      clauses.push(`${a}date >= ?`);
      params.push(localDateStr(start));
      clauses.push(`${a}date <= ?`);
      params.push(localDateStr(end));
    } else if (period === 'this_year') {
      clauses.push(`${a}date LIKE ?`);
      params.push(`${now.getFullYear()}%`);
    } else {
      clauses.push(`${a}date LIKE ?`);
      params.push(`${period}%`);
    }
  }

  return { clauses, sql: clauses.length > 0 ? ' AND ' + clauses.join(' AND ') : '', params };
}

/**
 * Tentukan titik tanggal pada sumbu chart berdasarkan filter tanggal/periode.
 * Rentang pendek (<= 92 hari, minggu ini, bulan ini, hari ini) ditampilkan per hari;
 * rentang panjang ditampilkan per bulan.
 * Mengembalikan null jika tidak ada filter tanggal aktif (pakai default N bulan terakhir).
 */
function resolveFilterWindow(
  query: any,
  months: number,
  now: Date
): { keys: string[]; queryStart: string; queryEnd: string; grouping: 'day' | 'month' } | null {
  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime());
  const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const monthKeysBetween = (startKey: string, endKey: string) => {
    const keys: string[] = [];
    const [sy, sm] = startKey.split('-').map(Number);
    const [ey, em] = endKey.split('-').map(Number);
    const cursor = new Date(sy, sm - 1, 1);
    const end = new Date(ey, em - 1, 1);
    while (cursor <= end && keys.length < 120) {
      keys.push(monthKey(cursor));
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return keys;
  };
  const dayKeysBetween = (startStr: string, endStr: string) => {
    const keys: string[] = [];
    const [sy, sm, sd] = startStr.split('-').map(Number);
    const [ey, em, ed] = endStr.split('-').map(Number);
    const cursor = new Date(sy, sm - 1, sd);
    const end = new Date(ey, em - 1, ed);
    while (cursor <= end && keys.length < 370) {
      keys.push(localDateStr(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return keys;
  };
  const windowForRange = (startStr: string, endStr: string) => {
    if (startStr > endStr) return { keys: [], queryStart: startStr, queryEnd: endStr, grouping: 'day' as const };
    const [sy, sm, sd] = startStr.split('-').map(Number);
    const [ey, em, ed] = endStr.split('-').map(Number);
    const diffDays = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
    if (diffDays <= 92) {
      return { keys: dayKeysBetween(startStr, endStr), queryStart: startStr, queryEnd: endStr, grouping: 'day' as const };
    }
    return {
      keys: monthKeysBetween(startStr.slice(0, 7), endStr.slice(0, 7)),
      queryStart: startStr,
      queryEnd: endStr,
      grouping: 'month' as const,
    };
  };

  const dateFrom = query.date_from ? String(query.date_from) : '';
  const dateTo = query.date_to ? String(query.date_to) : '';
  const from = isDate(dateFrom) ? dateFrom : '';
  const to = isDate(dateTo) ? dateTo : '';

  if (from || to) {
    if (from && to) return windowForRange(from, to);
    if (from) {
      const todayStr = localDateStr(now);
      return windowForRange(from, from > todayStr ? from : todayStr);
    }
    const [ey, em] = to.split('-').map(Number);
    const start = new Date(ey, em - 1 - (months - 1), 1);
    return windowForRange(localDateStr(start), to);
  }

  const period = query.period ? String(query.period) : '';
  if (!period) return null;

  if (period === 'today') {
    const d = localDateStr(now);
    return { keys: [d], queryStart: d, queryEnd: d, grouping: 'day' as const };
  }
  if (period === 'this_week') {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7));
    const start = new Date(end);
    start.setDate(end.getDate() - 6);
    const startStr = localDateStr(start);
    const endStr = localDateStr(end);
    return { keys: dayKeysBetween(startStr, endStr), queryStart: startStr, queryEnd: endStr, grouping: 'day' as const };
  }
  if (period === 'this_year') {
    const year = now.getFullYear();
    const keys: string[] = [];
    for (let m = 1; m <= 12; m++) keys.push(`${year}-${String(m).padStart(2, '0')}`);
    return { keys, queryStart: `${year}-01-01`, queryEnd: `${year}-12-31`, grouping: 'month' as const };
  }
  if (/^\d{4}-\d{2}$/.test(period)) {
    const [y, m] = period.split('-').map(Number);
    const startStr = `${period}-01`;
    const endStr = localDateStr(new Date(y, m, 0));
    return { keys: dayKeysBetween(startStr, endStr), queryStart: startStr, queryEnd: endStr, grouping: 'day' as const };
  }
  return null;
}

// GET /api/analytics/overview — Dashboard summary cards
router.get('/overview', (req, res) => {
  const { wallet_id, category_id, date_from, date_to, period } = req.query;

  // Build dynamic WHERE clauses for dynamic summary
  let whereClauses: string[] = [];
  let params: any[] = [];

  if (category_id) {
    whereClauses.push('category_id = ?');
    params.push(category_id);
  }
  if (wallet_id) {
    whereClauses.push('(wallet_id = ? OR to_wallet_id = ?)');
    params.push(wallet_id, wallet_id);
  }
  if (date_from) {
    whereClauses.push('date >= ?');
    params.push(date_from);
  }
  if (date_to) {
    whereClauses.push('date <= ?');
    params.push(date_to);
  }
  if (period) {
    if (period === 'today') {
      whereClauses.push("date = strftime('%Y-%m-%d', 'now', 'localtime')");
    } else if (period === 'this_week') {
      whereClauses.push("date >= strftime('%Y-%m-%d', 'now', 'localtime', 'weekday 0', '-6 days')");
      whereClauses.push("date <= strftime('%Y-%m-%d', 'now', 'localtime', 'weekday 0')");
    } else if (period === 'this_year') {
      whereClauses.push("date LIKE strftime('%Y', 'now', 'localtime') || '%'");
    } else {
      whereClauses.push("date LIKE ? || '%'");
      params.push(period);
    }
  } else if (!date_from && !date_to) {
    // Default fallback to active period (this month) for backward compat / dashboard
    const currentP = currentPeriod();
    whereClauses.push("date LIKE ? || '%'");
    params.push(currentP);
  }

  const whereSQL = whereClauses.length > 0 ? ' AND ' + whereClauses.join(' AND ') : '';

  // Total balance across all wallets + pokok deposito aktif
  const walletBalance = db.prepare(
    'SELECT COALESCE(SUM(balance), 0) as total FROM wallets'
  ).get() as { total: number };
  const activeDepositPrincipal = db.prepare(
    `SELECT COALESCE(SUM(principal), 0) as total FROM deposits WHERE status IN ('active', 'matured')`
  ).get() as { total: number };
  const totalBalance = { total: walletBalance.total + (activeDepositPrincipal?.total || 0) };

  // Dynamic income (pokok deposito yang kembali bukan pemasukan baru)
  const incomeQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') NOT IN ('receivable_payment', 'deposit_principal_return') ${whereSQL}`;
  const monthlyIncome = db.prepare(incomeQuery).get(...params) as { total: number };

  // Dynamic expenses
  const expenseQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin') ${whereSQL}`;
  const monthlyExpenses = db.prepare(expenseQuery).get(...params) as { total: number };

  // Previous month for trend calculation
  const prevDate = new Date();
  prevDate.setMonth(prevDate.getMonth() - 1);
  const prevPeriod = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const prevExpenses = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin') AND date LIKE ? || '%'`
  ).get(prevPeriod) as { total: number };

  const prevIncome = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') NOT IN ('receivable_payment', 'deposit_principal_return') AND date LIKE ? || '%'`
  ).get(prevPeriod) as { total: number };

  // Expense & savings limits from settings
  const expenseLimit = db.prepare("SELECT value FROM settings WHERE key = 'expense_limit'").get() as { value: string } | undefined;
  const savingsTarget = db.prepare("SELECT value FROM settings WHERE key = 'savings_target'").get() as { value: string } | undefined;

  // Savings progress this month
  const fallbackPeriod = (period && period !== 'today' && period !== 'this_week' && period !== 'this_year') ? String(period) : currentPeriod();
  const monthlySavings = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) as total FROM savings_deposits WHERE period = ?`
  ).get(fallbackPeriod) as { total: number };

  res.json(successResponse({
    totalBalance: totalBalance.total,
    monthlyIncome: monthlyIncome.total,
    monthlyExpenses: monthlyExpenses.total,
    prevMonthExpenses: prevExpenses.total,
    prevMonthIncome: prevIncome.total,
    expenseLimit: parseInt(expenseLimit?.value || '0'),
    savingsTarget: parseInt(savingsTarget?.value || '0'),
    monthlySavings: monthlySavings.total,
    period: period || fallbackPeriod,
  }));
});

// GET /api/analytics/cashflow — Monthly or daily income vs expense trend
router.get('/cashflow', (req, res) => {
  const range = String(req.query.range || 'last_6_months');
  const months = Math.min(24, Math.max(1, parseInt(String(req.query.months || '6'), 10) || 6));
  const now = new Date();

  let keys: string[] = [];
  let grouping: 'day' | 'month' = 'month';
  let queryStart = '';
  let queryEnd = '';

  if (range === 'custom') {
    const dateFrom = String(req.query.date_from || '');
    const dateTo = String(req.query.date_to || '');
    const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime());
    if (!isDate(dateFrom) || !isDate(dateTo)) {
      res.status(400).json(errorResponse('Tanggal mulai dan tanggal akhir harus diisi dengan format YYYY-MM-DD'));
      return;
    }
    if (dateFrom > dateTo) {
      res.status(400).json(errorResponse('Tanggal akhir harus sama atau setelah tanggal mulai'));
      return;
    }
    queryStart = dateFrom;
    queryEnd = dateTo;
    const [fy, fm, fd] = dateFrom.split('-').map(Number);
    const [ty, tm, td] = dateTo.split('-').map(Number);
    const diffDays = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
    if (diffDays <= 92) {
      grouping = 'day';
      const cursor = new Date(fy, fm - 1, fd);
      const end = new Date(ty, tm - 1, td);
      while (cursor <= end) {
        keys.push(localDateStr(cursor));
        cursor.setDate(cursor.getDate() + 1);
      }
    } else {
      grouping = 'month';
      const cursor = new Date(fy, fm - 1, 1);
      const end = new Date(ty, tm - 1, 1);
      while (cursor <= end) {
        keys.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
        cursor.setMonth(cursor.getMonth() + 1);
      }
    }
  } else if (range === 'this_week') {
    grouping = 'day';
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7));
    const start = new Date(end);
    start.setDate(end.getDate() - 6);
    queryStart = localDateStr(start);
    queryEnd = localDateStr(end);
    const cursor = new Date(start);
    while (cursor <= end) {
      keys.push(localDateStr(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
  } else if (range === 'this_month') {
    grouping = 'day';
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    queryStart = localDateStr(start);
    queryEnd = localDateStr(end);
    const cursor = new Date(start);
    while (cursor <= end) {
      keys.push(localDateStr(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
  } else if (range === 'this_year') {
    grouping = 'month';
    const year = now.getFullYear();
    for (let m = 1; m <= 12; m++) keys.push(`${year}-${String(m).padStart(2, '0')}`);
    queryStart = `${year}-01-01`;
    queryEnd = `${year}-12-31`;
  } else {
    grouping = 'month';
    const filterWindow = resolveFilterWindow(req.query, months, now);
    if (filterWindow) {
      grouping = filterWindow.grouping;
      keys = filterWindow.keys;
      queryStart = filterWindow.queryStart;
      queryEnd = filterWindow.queryEnd;
    } else {
      for (let i = months - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
      queryStart = `${keys[0]}-01`;
      queryEnd = `${keys[keys.length - 1]}-31`;
    }
  }

  const filter = buildTxFilter(req.query);
  const groupExpr = grouping === 'day' ? 'date' : 'substr(date, 1, 7)';
  const rows = db.prepare(`
    SELECT ${groupExpr} as period,
      COALESCE(SUM(CASE WHEN type = 'income' AND COALESCE(flow_kind, '') NOT IN ('receivable_payment', 'deposit_principal_return') THEN amount ELSE 0 END), 0) as income,
      COALESCE(SUM(CASE WHEN type = 'expense' AND COALESCE(flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin') THEN amount ELSE 0 END), 0) as expense
    FROM transactions
    WHERE date >= ? AND date <= ?${filter.sql}
    GROUP BY ${groupExpr}
  `).all(queryStart, queryEnd, ...filter.params) as any[];

  const byPeriod = new Map(rows.map(r => [r.period, r]));
  const data = keys.map(period => ({
    period,
    income: byPeriod.get(period)?.income ?? 0,
    expense: byPeriod.get(period)?.expense ?? 0,
  }));

  res.json(successResponse(data));
});

// GET /api/analytics/category-trend — Tren pengeluaran bulanan per kategori (top 5 + Lainnya)
router.get('/category-trend', (req, res) => {
  const rawMonths = parseInt(String(req.query.months || '6'), 10);
  const months = Math.min(24, Math.max(1, Number.isFinite(rawMonths) ? rawMonths : 6));

  const now = new Date();
  const periodKeys: string[] = [];
  const filterWindow = resolveFilterWindow(req.query, months, now);
  const grouping: 'day' | 'month' = filterWindow?.grouping || 'month';
  let queryStart: string;
  let queryEnd: string;
  if (filterWindow) {
    periodKeys.push(...filterWindow.keys);
    queryStart = filterWindow.queryStart;
    queryEnd = filterWindow.queryEnd;
  } else {
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      periodKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    queryStart = `${periodKeys[0]}-01`;
    queryEnd = `${periodKeys[periodKeys.length - 1]}-31`;
  }

  if (req.query.type && String(req.query.type) !== 'expense') {
    res.json(successResponse({ months: periodKeys, categories: [], rows: periodKeys.map(period => ({ period })) }));
    return;
  }

  const filter = buildTxFilter(req.query, { alias: 't' });
  const groupExpr = grouping === 'day' ? 't.date' : 'substr(t.date, 1, 7)';
  const rawRows = db.prepare(`
    SELECT ${groupExpr} as period,
      COALESCE(c.name, 'Tanpa kategori') as category,
      c.icon, c.logo_path,
      SUM(t.amount) as total
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    WHERE t.type = 'expense'
      AND COALESCE(t.flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin')
      AND t.date >= ? AND t.date <= ?${filter.sql}
    GROUP BY period, category
  `).all(queryStart, queryEnd, ...filter.params) as any[];

  const totals = new Map<string, { name: string; total: number; icon: string | null; logo_path: string | null }>();
  for (const r of rawRows) {
    const current = totals.get(r.category) || { name: r.category, total: 0, icon: null, logo_path: null };
    current.total += r.total;
    if (!current.icon && r.icon) current.icon = r.icon;
    if (!current.logo_path && r.logo_path) current.logo_path = r.logo_path;
    totals.set(r.category, current);
  }

  const sorted = [...totals.values()].sort((a, b) => b.total - a.total);
  const top = sorted.slice(0, 5);
  const topNames = new Set(top.map(c => c.name));
  const hasOther = sorted.length > top.length;

  const categories = top.map(c => ({ name: c.name, total: c.total, icon: c.icon, logo_path: c.logo_path }));
  if (hasOther) {
    const otherTotal = sorted.slice(5).reduce((sum, c) => sum + c.total, 0);
    categories.push({ name: 'Lainnya', total: otherTotal, icon: 'category', logo_path: null });
  }

  const rows = periodKeys.map(period => {
    const row: Record<string, any> = { period };
    for (const c of categories) row[c.name] = 0;
    for (const r of rawRows) {
      if (r.period !== period) continue;
      const key = topNames.has(r.category) ? r.category : 'Lainnya';
      if (row[key] !== undefined) row[key] += r.total;
    }
    return row;
  });

  res.json(successResponse({ months: periodKeys, categories, rows }));
});

// GET /api/analytics/top-expenses — Top spending categories with dynamic filters
router.get('/top-expenses', (req, res) => {
  const { wallet_id, category_id, date_from, date_to, period } = req.query;

  let whereClauses: string[] = ["t.type = 'expense'", "COALESCE(t.flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin')"];
  let params: any[] = [];

  if (category_id) {
    whereClauses.push('t.category_id = ?');
    params.push(category_id);
  }
  if (wallet_id) {
    whereClauses.push('(t.wallet_id = ? OR t.to_wallet_id = ?)');
    params.push(wallet_id, wallet_id);
  }
  if (date_from) {
    whereClauses.push('t.date >= ?');
    params.push(date_from);
  }
  if (date_to) {
    whereClauses.push('t.date <= ?');
    params.push(date_to);
  }
  if (period) {
    if (period === 'today') {
      whereClauses.push("t.date = strftime('%Y-%m-%d', 'now', 'localtime')");
    } else if (period === 'this_week') {
      whereClauses.push("t.date >= strftime('%Y-%m-%d', 'now', 'localtime', 'weekday 0', '-6 days')");
      whereClauses.push("t.date <= strftime('%Y-%m-%d', 'now', 'localtime', 'weekday 0')");
    } else if (period === 'this_year') {
      whereClauses.push("t.date LIKE strftime('%Y', 'now', 'localtime') || '%'");
    } else {
      whereClauses.push("t.date LIKE ? || '%'");
      params.push(period);
    }
  } else if (!date_from && !date_to) {
    // Default fallback to active period (this month) for backward compat / dashboard
    const currentP = currentPeriod();
    whereClauses.push("t.date LIKE ? || '%'");
    params.push(currentP);
  }

  const whereSQL = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

  const data = db.prepare(`
    SELECT 
      c.name as category,
      c.icon,
      c.logo_path,
      c.budget,
      SUM(t.amount) as total,
      COUNT(*) as count
    FROM transactions t
    JOIN categories c ON t.category_id = c.id
    ${whereSQL}
    GROUP BY c.id
    ORDER BY total DESC
    LIMIT 10
  `).all(...params);

  res.json(successResponse(data));
});

// GET /api/analytics/asset-allocation — Liquid vs Savings vs Investment
router.get('/asset-allocation', (_req, res) => {
  const data = db.prepare(`
    SELECT 
      cluster,
      SUM(balance) as total,
      COUNT(*) as wallet_count
    FROM wallets
    GROUP BY cluster
    ORDER BY CASE cluster WHEN 'liquid' THEN 1 WHEN 'savings' THEN 2 WHEN 'investment' THEN 3 END
  `).all();

  const depositRow = db.prepare(
    `SELECT COALESCE(SUM(principal), 0) as total, COUNT(*) as cnt FROM deposits WHERE status IN ('active', 'matured')`
  ).get() as { total: number; cnt: number };
  const allocationData = [...(data as any[])];
  if (depositRow && depositRow.total > 0) {
    allocationData.push({ cluster: 'deposit', total: depositRow.total, wallet_count: depositRow.cnt });
  }
  const grandTotal = allocationData.reduce((sum, d) => sum + d.total, 0);

  const allocation = allocationData.map(d => ({
    ...d,
    percentage: grandTotal > 0 ? ((d.total / grandTotal) * 100).toFixed(1) : '0.0',
  }));

  res.json(successResponse({ allocation, grandTotal }));
});

// GET /api/analytics/savings-rate?months=6 — Savings rate trend
router.get('/savings-rate', (req, res) => {
  const months = parseInt(req.query.months as string) || 6;

  const data = db.prepare(`
    WITH RECURSIVE month_series(period) AS (
      SELECT strftime('%Y-%m', 'now', 'localtime')
      UNION ALL
      SELECT strftime('%Y-%m', period || '-01', '-1 month')
      FROM month_series
      WHERE period > strftime('%Y-%m', 'now', 'localtime', '-' || ? || ' months')
    )
    SELECT 
      ms.period,
      COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') NOT IN ('receivable_payment', 'deposit_principal_return') AND date LIKE ms.period || '%'), 0) as income,
      COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin') AND date LIKE ms.period || '%'), 0) as expense
    FROM month_series ms
    ORDER BY ms.period ASC
  `).all(months);

  const withRate = (data as any[]).map(d => ({
    ...d,
    savings: d.income - d.expense,
    rate: d.income > 0 ? (((d.income - d.expense) / d.income) * 100).toFixed(1) : '0.0',
  }));

  res.json(successResponse(withRate));
});

// GET /api/analytics/financial-overview — Analitik performa keuangan terpadu
router.get('/financial-overview', (req, res) => {
  const months = Math.min(24, Math.max(1, parseInt(String(req.query.months || '6'), 10) || 6));
  const now = new Date();
  const todayStr = localDateStr(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

  const monthKeys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    monthKeys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }
  const prevKeys: string[] = [];
  for (let i = months * 2 - 1; i >= months; i--) {
    prevKeys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }
  const rangeStart = `${monthKeys[0]}-01`;
  const rangeEnd = todayStr;
  const prevStart = `${prevKeys[0]}-01`;
  const [rsy, rsm] = monthKeys[0].split('-').map(Number);
  const prevEnd = localDateStr(new Date(rsy, rsm - 1, 0));

  const [sy, sm] = monthKeys[0].split('-').map(Number);
  const elapsedDays = Math.max(1, Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(sy, sm - 1, 1)) / 86400000) + 1);

  // Pemasukan: bukan saldo awal, bukan pencairan piutang/pokok deposito, bukan hasil jual saham.
  // Pengeluaran: bukan pembelian paylater (dihitung saat cicilan dibayar), bukan pembelian saham.
  const inc = (a = '') => `${a}type = 'income' AND COALESCE(${a}flow_kind, '') NOT IN ('receivable_payment', 'deposit_principal_return') AND LOWER(COALESCE(${a}note, '')) NOT LIKE 'saldo awal%' AND LOWER(COALESCE(${a}note, '')) NOT LIKE 'jual saham%'`;
  const exp = (a = '') => `${a}type = 'expense' AND COALESCE(${a}flow_kind, '') NOT IN ('paylater_purchase', 'receivable_origin') AND LOWER(COALESCE(${a}note, '')) NOT LIKE 'beli saham%'`;
  const fmtRp = (n: number) => 'Rp ' + new Intl.NumberFormat('id-ID').format(Math.round(n || 0));
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const round1 = (v: number) => Math.round(v * 10) / 10;
  const statusFor = (ratio: number) => (ratio >= 0.8 ? 'good' : ratio >= 0.5 ? 'fair' : 'poor');

  const totalsStmt = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN ${inc()} THEN amount ELSE 0 END), 0) as income,
      COALESCE(SUM(CASE WHEN ${inc()} THEN 1 ELSE 0 END), 0) as income_count,
      COALESCE(SUM(CASE WHEN ${exp()} THEN amount ELSE 0 END), 0) as expense,
      COALESCE(SUM(CASE WHEN ${exp()} THEN 1 ELSE 0 END), 0) as expense_count
    FROM transactions WHERE date >= ? AND date <= ?
  `);
  const currentTotals = totalsStmt.get(rangeStart, rangeEnd) as any;
  const previousTotals = totalsStmt.get(prevStart, prevEnd) as any;

  // Tren bulanan dalam rentang
  const trendRows = db.prepare(`
    SELECT substr(date, 1, 7) as period,
      COALESCE(SUM(CASE WHEN ${inc()} THEN amount ELSE 0 END), 0) as income,
      COALESCE(SUM(CASE WHEN ${exp()} THEN amount ELSE 0 END), 0) as expense
    FROM transactions WHERE date >= ? AND date <= ?
    GROUP BY substr(date, 1, 7)
  `).all(rangeStart, rangeEnd) as any[];
  const trendMap = new Map(trendRows.map(r => [r.period, r]));
  let cumulative = 0;
  const trend = monthKeys.map(p => {
    const row: any = trendMap.get(p) || { income: 0, expense: 0 };
    const net = row.income - row.expense;
    cumulative += net;
    return {
      period: p,
      income: row.income,
      expense: row.expense,
      net,
      savingsRate: row.income > 0 ? round1((net / row.income) * 100) : 0,
      cumulativeNet: cumulative,
    };
  });

  // Kategori pemasukan & pengeluaran
  const catStmt = db.prepare(`
    SELECT t.type as type, COALESCE(c.name, 'Tanpa kategori') as name, c.icon, c.logo_path,
      SUM(t.amount) as total, COUNT(*) as count
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.date >= ? AND t.date <= ? AND ((${inc('t.')}) OR (${exp('t.')}))
    GROUP BY t.type, COALESCE(c.name, 'Tanpa kategori')
    ORDER BY total DESC
  `);
  const curCats = catStmt.all(rangeStart, rangeEnd) as any[];
  const prevCats = catStmt.all(prevStart, prevEnd) as any[];
  const buildBreakdown = (rows: any[], type: 'income' | 'expense') => {
    const list = rows.filter(r => r.type === type).sort((a, b) => b.total - a.total);
    const total = list.reduce((s, r) => s + r.total, 0);
    return list.map(r => ({
      name: r.name,
      total: r.total,
      count: r.count,
      share: total > 0 ? round1((r.total / total) * 100) : 0,
      icon: r.icon || 'category',
      logo_path: r.logo_path || null,
    }));
  };
  const expenseByCategory = buildBreakdown(curCats, 'expense');
  const incomeByCategory = buildBreakdown(curCats, 'income');

  // Perubahan per kategori (pengeluaran) vs periode sebelumnya
  const prevExpMap = new Map(prevCats.filter(r => r.type === 'expense').map(r => [r.name, r.total]));
  const curExpMap = new Map(curCats.filter(r => r.type === 'expense').map(r => [r.name, r.total]));
  const allCatNames = new Set([...curExpMap.keys(), ...prevExpMap.keys()]);
  const categoryMovers = [...allCatNames].map(name => {
    const cur = (curExpMap.get(name) as number) || 0;
    const prev = (prevExpMap.get(name) as number) || 0;
    const change = cur - prev;
    return {
      name,
      current: cur,
      previous: prev,
      change,
      changePct: prev > 0 ? round1((change / prev) * 100) : (cur > 0 ? 100 : 0),
      movement: cur === 0 ? 'gone' : prev === 0 ? 'new' : change > 0 ? 'up' : change < 0 ? 'down' : 'same',
    };
  }).filter(m => m.change !== 0).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6);

  // Pengeluaran per dompet & cluster
  const walletExpenseRows = db.prepare(`
    SELECT COALESCE(w.name, 'Tanpa dompet') as name, COALESCE(b.name, w.name, '-') as bank_name,
      COALESCE(w.cluster, 'unknown') as cluster, SUM(t.amount) as total, COUNT(*) as count
    FROM transactions t
    LEFT JOIN wallets w ON w.id = t.wallet_id
    LEFT JOIN banks b ON b.id = w.bank_id
    WHERE t.date >= ? AND t.date <= ? AND ${exp('t.')}
    GROUP BY t.wallet_id
    ORDER BY total DESC
  `).all(rangeStart, rangeEnd) as any[];
  const walletTotalExpense = currentTotals.expense || 0;
  const expenseByWallet = walletExpenseRows.map(w => ({
    ...w,
    share: walletTotalExpense > 0 ? round1((w.total / walletTotalExpense) * 100) : 0,
  }));
  const clusterLabels: Record<string, string> = { liquid: 'Likuid', savings: 'Tabungan', investment: 'Investasi', unknown: 'Lainnya' };
  const clusterMap = new Map<string, number>();
  for (const w of walletExpenseRows) clusterMap.set(w.cluster, (clusterMap.get(w.cluster) || 0) + w.total);
  const expenseByCluster = [...clusterMap.entries()].map(([cluster, total]) => ({
    cluster,
    label: clusterLabels[cluster] || cluster,
    total,
    share: walletTotalExpense > 0 ? round1((total / walletTotalExpense) * 100) : 0,
  })).sort((a, b) => b.total - a.total);

  // Ritme belanja: per hari dalam minggu + rata-rata harian
  const dailyRows = db.prepare(`
    SELECT date, SUM(amount) as total, COUNT(*) as count
    FROM transactions WHERE date >= ? AND date <= ? AND ${exp()}
    GROUP BY date ORDER BY date
  `).all(rangeStart, rangeEnd) as any[];
  const weekdayNames = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  const weekdaySpending = weekdayNames.map(name => ({ name, short: name.slice(0, 3), total: 0, count: 0 }));
  let highestDay: { date: string; amount: number } | null = null;
  for (const row of dailyRows) {
    const [y, m, d] = row.date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const idx = (dow + 6) % 7;
    weekdaySpending[idx].total += row.total;
    weekdaySpending[idx].count += row.count;
    if (!highestDay || row.total > highestDay.amount) highestDay = { date: row.date, amount: row.total };
  }
  const activeDays = dailyRows.filter(r => r.total > 0).length;
  const dailyBurn = {
    avgPerDay: Math.round(currentTotals.expense / elapsedDays),
    activeDays,
    elapsedDays,
    highestDay,
  };

  const period = monthKey(now);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const currentMonthRow: any = trendMap.get(period) || { income: 0, expense: 0 };
  const projection = {
    month: period,
    daysInMonth,
    dayOfMonth: now.getDate(),
    projectedExpense: Math.round((currentMonthRow.expense / now.getDate()) * daysInMonth),
    projectedIncome: Math.round((currentMonthRow.income / now.getDate()) * daysInMonth),
  };

  // Transaksi pengeluaran terbesar
  const topExpenses = db.prepare(`
    SELECT t.date, t.amount, t.note, COALESCE(c.name, 'Tanpa kategori') as category, c.icon as category_icon,
      COALESCE(w.name, '-') as wallet_name, COALESCE(b.name, '') as bank_name
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN wallets w ON w.id = t.wallet_id
    LEFT JOIN banks b ON b.id = w.bank_id
    WHERE t.date >= ? AND t.date <= ? AND ${exp('t.')}
    ORDER BY t.amount DESC LIMIT 5
  `).all(rangeStart, rangeEnd) as any[];

  // Anggaran bulan berjalan
  const budgetRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type != 'wishlist' THEN 1 ELSE 0 END), 0) as bill_total,
      COALESCE(SUM(CASE WHEN type != 'wishlist' AND is_done = 1 THEN 1 ELSE 0 END), 0) as bill_done,
      COALESCE(SUM(CASE WHEN type != 'wishlist' THEN estimate ELSE 0 END), 0) as bill_estimate,
      COALESCE(SUM(CASE WHEN type != 'wishlist' AND is_done = 0 THEN estimate ELSE 0 END), 0) as bill_remaining,
      COALESCE(SUM(CASE WHEN type != 'wishlist' AND is_done = 0 THEN 1 ELSE 0 END), 0) as bill_unpaid,
      COALESCE(SUM(CASE WHEN type = 'wishlist' THEN 1 ELSE 0 END), 0) as wishlist_count
    FROM budgets WHERE period = ?
  `).get(period) as any;
  const budgetOverruns = db.prepare(`
    SELECT c.name, c.budget, COALESCE(SUM(t.amount), 0) as spent
    FROM categories c
    LEFT JOIN transactions t ON t.category_id = c.id AND t.date LIKE ? AND ${exp('t.')}
    WHERE c.budget IS NOT NULL AND c.budget > 0
    GROUP BY c.id
    HAVING spent > c.budget
    ORDER BY (spent - c.budget) DESC LIMIT 3
  `).all(`${period}%`) as any[];
  const budgets = {
    period,
    billTotal: budgetRow.bill_total,
    billDone: budgetRow.bill_done,
    billEstimate: budgetRow.bill_estimate,
    billRemaining: budgetRow.bill_remaining,
    billUnpaid: budgetRow.bill_unpaid,
    wishlistCount: budgetRow.wishlist_count,
    overruns: budgetOverruns,
  };

  // Langganan aktif
  const subRows = db.prepare(
    `SELECT name, price, billing_cycle FROM subscriptions WHERE is_active = 1 AND COALESCE(kind, 'subscription') = 'subscription'`
  ).all() as any[];
  const subscriptionItems = subRows.map(s => {
    const monthlyEquivalent = s.billing_cycle === 'yearly' ? Math.round(s.price / 12) : s.billing_cycle === 'weekly' ? Math.round((s.price * 52) / 12) : s.price;
    return { name: s.name, price: s.price, billingCycle: s.billing_cycle, monthlyEquivalent };
  }).sort((a, b) => b.monthlyEquivalent - a.monthlyEquivalent);
  const subscriptions = {
    count: subscriptionItems.length,
    monthlyTotal: subscriptionItems.reduce((s, x) => s + x.monthlyEquivalent, 0),
    yearlyTotal: subscriptionItems.reduce((s, x) => s + x.monthlyEquivalent, 0) * 12,
    items: subscriptionItems.slice(0, 4),
  };

  // Dompet & kas
  const walletRows = db.prepare(`SELECT id, name, cluster, balance FROM wallets ORDER BY balance DESC`).all() as any[];
  const walletTotal = walletRows.reduce((s, w) => s + w.balance, 0);
  const sumCluster = (cluster: string) => walletRows.filter(w => w.cluster === cluster).reduce((s, w) => s + w.balance, 0);
  const liquidCash = sumCluster('liquid');
  const savingsCash = sumCluster('savings');
  const investmentCash = sumCluster('investment');

  // Deposito
  const depRows = db.prepare(`SELECT id, name, bank_name, principal, annual_rate, maturity_date, status, net_interest FROM deposits`).all() as any[];
  const activeDeps = depRows.filter(d => d.status === 'active' || d.status === 'matured');
  const activeDepositPrincipal = activeDeps.reduce((s, d) => s + d.principal, 0);
  const depositDueSoon = activeDeps.filter(d => {
    const [dy, dm, dd] = d.maturity_date.split('-').map(Number);
    const diff = Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    return diff >= 0 && diff <= 30;
  });
  const nearestDeposit = [...activeDeps].sort((a, b) => a.maturity_date.localeCompare(b.maturity_date))[0] || null;
  const deposits = {
    activeCount: activeDeps.length,
    activePrincipal: activeDepositPrincipal,
    estimatedNetTotal: activeDeps.reduce((s, d) => s + (d.net_interest || 0), 0),
    dueSoonCount: depositDueSoon.length,
    nearestMaturity: nearestDeposit ? { name: nearestDeposit.name, bank_name: nearestDeposit.bank_name, maturity_date: nearestDeposit.maturity_date } : null,
  };

  // Investasi saham
  const holdingRows = db.prepare(`SELECT lots, buy_price, current_price FROM stock_holdings WHERE lots > 0`).all() as any[];
  const invModal = holdingRows.reduce((s, h) => s + h.lots * 100 * h.buy_price, 0);
  const invMarket = holdingRows.reduce((s, h) => s + h.lots * 100 * h.current_price, 0);
  const investments = {
    holdingsCount: holdingRows.length,
    totalModal: invModal,
    marketValue: invMarket,
    floatingPnl: invMarket - invModal,
    floatingPnlPercent: invModal > 0 ? round1(((invMarket - invModal) / invModal) * 100) : 0,
  };

  // Kewajiban
  const obRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN direction = 'debt' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as debt,
      COALESCE(SUM(CASE WHEN direction = 'debt' AND source_type = 'paylater' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as paylater,
      COALESCE(SUM(CASE WHEN direction = 'receivable' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as receivable,
      COALESCE(SUM(CASE WHEN direction = 'debt' AND status != 'paid' AND due_date IS NOT NULL AND due_date < ? THEN total_amount - paid_amount ELSE 0 END), 0) as overdueDebt,
      COALESCE(SUM(CASE WHEN direction = 'debt' AND status != 'paid' AND due_date LIKE ? THEN total_amount - paid_amount ELSE 0 END), 0) as dueThisMonth,
      COALESCE(SUM(CASE WHEN status != 'paid' THEN 1 ELSE 0 END), 0) as unpaidCount
    FROM obligations
  `).get(todayStr, `${period}%`) as any;

  // Kekayaan bersih
  const totalAssets = walletTotal + activeDepositPrincipal + invMarket + obRow.receivable;
  const totalLiabilities = obRow.debt;
  const netWorth = totalAssets - totalLiabilities;
  const productiveAssets = activeDepositPrincipal + invMarket + obRow.receivable;
  const assetItems = [
    { key: 'liquid', label: 'Kas & Dompet Likuid', value: liquidCash },
    { key: 'savings', label: 'Tabungan', value: savingsCash },
    { key: 'investment_cash', label: 'Saldo RDN', value: investmentCash },
    { key: 'investment', label: 'Portofolio Saham', value: invMarket },
    { key: 'deposit', label: 'Deposito', value: activeDepositPrincipal },
    { key: 'receivable', label: 'Piutang', value: obRow.receivable },
  ].filter(i => i.value > 0).map(i => ({ ...i, share: totalAssets > 0 ? round1((i.value / totalAssets) * 100) : 0 }));
  const emergencyFund = liquidCash + savingsCash + activeDepositPrincipal;

  // Rata-rata bulanan (bulan penuh yang punya aktivitas)
  const completedTrend = trend.slice(0, -1);
  const activeCompleted = completedTrend.filter(m => m.income > 0 || m.expense > 0);
  const avgBase = activeCompleted.length > 0 ? activeCompleted : [trend[trend.length - 1]];
  const avgIncome = avgBase.reduce((s, m) => s + m.income, 0) / avgBase.length;
  const avgExpense = avgBase.reduce((s, m) => s + m.expense, 0) / avgBase.length;
  const avgNet = avgIncome - avgExpense;
  const avgSavingsRate = avgIncome > 0 ? avgNet / avgIncome : 0;
  const monthlyEssential = avgExpense > 0 ? avgExpense : currentMonthRow.expense;
  const emergencyFundMonths = monthlyEssential > 0 ? round1(emergencyFund / monthlyEssential) : 0;

  // Perbandingan periode berjalan vs periode sebelumnya
  const curNet = currentTotals.income - currentTotals.expense;
  const prevNet = previousTotals.income - previousTotals.expense;
  const curSavingsRate = currentTotals.income > 0 ? (curNet / currentTotals.income) * 100 : 0;
  const prevSavingsRate = previousTotals.income > 0 ? (prevNet / previousTotals.income) * 100 : 0;
  const pctChange = (cur: number, prev: number) => (prev > 0 ? round1(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0);
  const netChangePct = prevNet !== 0 ? round1(((curNet - prevNet) / Math.abs(prevNet)) * 100) : curNet > 0 ? 100 : 0;
  const comparison = {
    current: {
      income: currentTotals.income,
      expense: currentTotals.expense,
      net: curNet,
      savingsRate: round1(curSavingsRate),
      incomeCount: currentTotals.income_count,
      expenseCount: currentTotals.expense_count,
    },
    previous: {
      income: previousTotals.income,
      expense: previousTotals.expense,
      net: prevNet,
      savingsRate: round1(prevSavingsRate),
    },
    changes: {
      incomePct: pctChange(currentTotals.income, previousTotals.income),
      expensePct: pctChange(currentTotals.expense, previousTotals.expense),
      netPct: netChangePct,
      savingsRateDelta: round1(curSavingsRate - prevSavingsRate),
    },
  };

  // Skor kesehatan keuangan (0-100)
  const expenseLimitRow = db.prepare("SELECT value FROM settings WHERE key = 'expense_limit'").get() as { value: string } | undefined;
  const expenseLimit = parseInt(expenseLimitRow?.value || '0', 10) || 0;
  const limitUsage = expenseLimit > 0 ? currentMonthRow.expense / expenseLimit : 0;
  const debtRatio = totalAssets > 0 ? totalLiabilities / totalAssets : totalLiabilities > 0 ? 1 : 0;
  const productiveRatio = totalAssets > 0 ? productiveAssets / totalAssets : 0;
  const expenseRatio = avgIncome > 0 ? avgExpense / avgIncome : avgExpense > 0 ? 2 : 0;

  const savingsScore = avgIncome > 0 ? clamp01(avgSavingsRate / 0.30) * 25 : 0;
  const expenseScore = avgIncome > 0 ? clamp01((1.1 - expenseRatio) / 0.6) * 20 : avgExpense > 0 ? 0 : 12;
  const emergencyScore = monthlyEssential > 0 ? clamp01(emergencyFundMonths / 6) * 20 : 12;
  const debtScore = clamp01((0.5 - debtRatio) / 0.5) * 15;
  const productiveScore = clamp01(productiveRatio / 0.25) * 10;
  const budgetScore = expenseLimit > 0 ? (limitUsage <= 1 ? 10 : limitUsage <= 1.25 ? 6 : 2) : 5;
  const score = Math.round(savingsScore + expenseScore + emergencyScore + debtScore + productiveScore + budgetScore);
  const gradeInfo = score >= 80 ? { grade: 'A', label: 'Sangat Sehat' } : score >= 65 ? { grade: 'B', label: 'Sehat' } : score >= 50 ? { grade: 'C', label: 'Cukup' } : score >= 35 ? { grade: 'D', label: 'Perlu Perbaikan' } : { grade: 'E', label: 'Perlu Perhatian' };

  const factors = [
    {
      key: 'savings_rate', label: 'Rasio Tabungan', value: avgIncome > 0 ? `${round1(avgSavingsRate * 100)}%` : 'Belum ada data',
      score: round1(savingsScore), maxScore: 25, status: statusFor(savingsScore / 25),
      advice: avgIncome > 0 ? 'Sisihkan minimal 20-30% pemasukan setiap bulan.' : 'Catat pemasukan agar rasio tabungan bisa dihitung.',
    },
    {
      key: 'expense_ratio', label: 'Rasio Pengeluaran', value: avgIncome > 0 ? `${round1(expenseRatio * 100)}%` : 'Belum ada data',
      score: round1(expenseScore), maxScore: 20, status: statusFor(expenseScore / 20),
      advice: 'Jaga pengeluaran di bawah 70% pemasukan.',
    },
    {
      key: 'emergency_fund', label: 'Dana Darurat', value: monthlyEssential > 0 ? `${emergencyFundMonths} bulan` : 'Belum ada data',
      score: round1(emergencyScore), maxScore: 20, status: statusFor(emergencyScore / 20),
      advice: 'Target dana darurat 6 bulan pengeluaran.',
    },
    {
      key: 'debt_ratio', label: 'Rasio Utang', value: `${round1(debtRatio * 100)}%`,
      score: round1(debtScore), maxScore: 15, status: statusFor(debtScore / 15),
      advice: 'Jaga total utang di bawah 30% total aset.',
    },
    {
      key: 'productive_assets', label: 'Aset Produktif', value: `${round1(productiveRatio * 100)}%`,
      score: round1(productiveScore), maxScore: 10, status: statusFor(productiveScore / 10),
      advice: 'Tambah porsi deposito dan investasi agar aset berkembang.',
    },
    {
      key: 'budget_discipline', label: 'Kontrol Anggaran', value: expenseLimit > 0 ? `${round1(limitUsage * 100)}% batas bulanan` : 'Belum diatur',
      score: round1(budgetScore), maxScore: 10, status: statusFor(budgetScore / 10),
      advice: expenseLimit > 0 ? 'Jaga pengeluaran bulan ini di bawah batas.' : 'Atur batas pengeluaran bulanan di Pengaturan.',
    },
  ];

  // Wawasan otomatis
  const insights: { tone: 'positive' | 'warning' | 'neutral'; icon: string; title: string; description: string }[] = [];
  if (avgIncome > 0) {
    const pct = round1(avgSavingsRate * 100);
    if (avgSavingsRate >= 0.2) {
      insights.push({ tone: 'positive', icon: 'savings', title: `Rasio tabungan ${pct}%`, description: `Rata-rata Anda menyisihkan ${fmtRp(avgNet)} per bulan dari pemasukan.` });
    } else if (avgSavingsRate >= 0) {
      insights.push({ tone: 'neutral', icon: 'savings', title: `Rasio tabungan ${pct}%`, description: `Rata-rata surplus ${fmtRp(avgNet)} per bulan. Target yang disarankan 20%.` });
    } else {
      insights.push({ tone: 'warning', icon: 'warning', title: 'Pengeluaran melebihi pemasukan', description: `Rata-rata defisit ${fmtRp(Math.abs(avgNet))} per bulan.` });
    }
  } else {
    insights.push({ tone: 'neutral', icon: 'info', title: 'Belum ada pemasukan tercatat', description: 'Catat pemasukan rutin agar rasio tabungan dan skor kesehatan bisa dihitung.' });
  }
  if (previousTotals.expense > 0) {
    const pct = comparison.changes.expensePct;
    if (pct > 10) {
      insights.push({ tone: 'warning', icon: 'trending_up', title: `Pengeluaran naik ${pct}%`, description: `Dari ${fmtRp(previousTotals.expense)} menjadi ${fmtRp(currentTotals.expense)} dibanding periode sebelumnya.` });
    } else if (pct < -5) {
      insights.push({ tone: 'positive', icon: 'trending_down', title: `Pengeluaran turun ${Math.abs(pct)}%`, description: `Lebih hemat ${fmtRp(previousTotals.expense - currentTotals.expense)} dibanding periode sebelumnya.` });
    }
  }
  if (expenseByCategory.length > 0) {
    const top = expenseByCategory[0];
    insights.push({ tone: top.share >= 40 ? 'warning' : 'neutral', icon: 'category', title: `Kategori terbesar: ${top.name}`, description: `${top.share}% dari total pengeluaran (${fmtRp(top.total)} dalam ${top.count} transaksi).` });
  }
  if (monthlyEssential > 0) {
    if (emergencyFundMonths >= 6) {
      insights.push({ tone: 'positive', icon: 'shield', title: `Dana darurat ${emergencyFundMonths} bulan`, description: 'Sudah menutupi 6 bulan pengeluaran.' });
    } else if (emergencyFundMonths >= 3) {
      insights.push({ tone: 'neutral', icon: 'shield', title: `Dana darurat ${emergencyFundMonths} bulan`, description: 'Sudah cukup untuk 3 bulan. Lanjutkan hingga 6 bulan.' });
    } else {
      insights.push({ tone: 'warning', icon: 'shield', title: `Dana darurat ${emergencyFundMonths} bulan`, description: `Butuh ${fmtRp(Math.max(0, monthlyEssential * 3 - emergencyFund))} lagi untuk mencapai 3 bulan pengeluaran.` });
    }
  }
  if (obRow.overdueDebt > 0) {
    insights.push({ tone: 'warning', icon: 'gavel', title: 'Ada utang jatuh tempo', description: `${fmtRp(obRow.overdueDebt)} utang sudah melewati jatuh tempo.` });
  } else if (obRow.debt > 0) {
    const r = round1(debtRatio * 100);
    insights.push({ tone: r > 30 ? 'warning' : 'neutral', icon: 'account_balance', title: `Sisa utang ${fmtRp(obRow.debt)}`, description: `${r}% dari total aset. ${fmtRp(obRow.paylater)} di antaranya PayLater.` });
  } else {
    insights.push({ tone: 'positive', icon: 'verified', title: 'Tidak ada utang', description: 'Semua kewajiban sudah lunas.' });
  }
  if (budgetOverruns.length > 0) {
    const b = budgetOverruns[0] as any;
    insights.push({ tone: 'warning', icon: 'warning', title: `${b.name} melebihi anggaran`, description: `Terpakai ${fmtRp(b.spent)} dari anggaran ${fmtRp(b.budget)} bulan ini.` });
  } else if (budgetRow.bill_unpaid > 0) {
    insights.push({ tone: 'neutral', icon: 'receipt_long', title: `${budgetRow.bill_unpaid} tagihan belum dibayar`, description: `Total estimasi ${fmtRp(budgetRow.bill_remaining)} untuk bulan ini.` });
  }
  if (subscriptions.monthlyTotal > 0) {
    const share = avgIncome > 0 ? round1((subscriptions.monthlyTotal / avgIncome) * 100) : 0;
    insights.push({ tone: share > 10 ? 'warning' : 'neutral', icon: 'subscriptions', title: `Langganan ${fmtRp(subscriptions.monthlyTotal)}/bulan`, description: `${subscriptions.count} langganan aktif${share > 0 ? `, ${share}% dari rata-rata pemasukan bulanan` : ''}.` });
  }
  if (deposits.dueSoonCount > 0) {
    insights.push({ tone: 'neutral', icon: 'savings', title: `${deposits.dueSoonCount} deposito jatuh tempo`, description: 'Dalam 30 hari ke depan. Pastikan metode perpanjangan atau pencairan sudah sesuai.' });
  }

  res.json(successResponse({
    months,
    range: {
      start: rangeStart,
      end: rangeEnd,
      elapsedDays,
      label: months === 1 ? 'Bulan ini' : `${months} bulan terakhir`,
    },
    netWorth: {
      totalAssets,
      totalLiabilities,
      netWorth,
      liquidAssets: liquidCash,
      emergencyFund,
      emergencyFundMonths,
      productiveAssets,
      productiveRatio: round1(productiveRatio * 100),
      assets: assetItems,
    },
    health: {
      score,
      grade: gradeInfo.grade,
      label: gradeInfo.label,
      summary: `Skor ${score}/100 berdasarkan 6 indikator keuangan utama.`,
      factors,
    },
    comparison,
    trend,
    incomeByCategory,
    expenseByCategory,
    categoryMovers,
    expenseByWallet: expenseByWallet.slice(0, 6),
    expenseByCluster,
    weekdaySpending,
    dailyBurn,
    projection,
    topExpenses,
    subscriptions,
    budgets,
    deposits,
    investments,
    obligations: {
      totalDebt: obRow.debt,
      paylaterTotal: obRow.paylater,
      totalReceivable: obRow.receivable,
      overdueDebt: obRow.overdueDebt,
      dueThisMonth: obRow.dueThisMonth,
      unpaidCount: obRow.unpaidCount,
      debtToAssetRatio: round1(debtRatio * 100),
    },
    insights,
  }));
});

export default router;
