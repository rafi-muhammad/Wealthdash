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
  const expenseQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' ${whereSQL}`;
  const monthlyExpenses = db.prepare(expenseQuery).get(...params) as { total: number };

  // Previous month for trend calculation
  const prevDate = new Date();
  prevDate.setMonth(prevDate.getMonth() - 1);
  const prevPeriod = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const prevExpenses = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date LIKE ? || '%'`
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
      COALESCE(SUM(CASE WHEN type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' THEN amount ELSE 0 END), 0) as expense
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
      AND COALESCE(t.flow_kind, '') != 'paylater_purchase'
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

  let whereClauses: string[] = ["t.type = 'expense'", "COALESCE(t.flow_kind, '') != 'paylater_purchase'"];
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
      COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date LIKE ms.period || '%'), 0) as expense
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

export default router;
