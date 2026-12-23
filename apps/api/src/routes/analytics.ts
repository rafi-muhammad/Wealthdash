import { Router } from 'express';
import db from '../db/connection.js';
import { successResponse, errorResponse, currentPeriod } from '../utils/helpers.js';

const router = Router();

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

  // Total balance across all wallets
  const totalBalance = db.prepare(
    'SELECT COALESCE(SUM(balance), 0) as total FROM wallets'
  ).get() as { total: number };

  // Dynamic income
  const incomeQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' ${whereSQL}`;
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
    `SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date LIKE ? || '%'`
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
  const range = req.query.range as string || 'last_6_months';
  const months = parseInt(req.query.months as string) || 6;

  let data: any[];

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

    const [fy, fm, fd] = dateFrom.split('-').map(Number);
    const [ty, tm, td] = dateTo.split('-').map(Number);
    const diffDays = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);

    if (diffDays <= 92) {
      // Rentang pendek: tampilkan per hari
      data = db.prepare(`
        WITH RECURSIVE days(date) AS (
          SELECT ?
          UNION ALL
          SELECT date(date, '+1 day') FROM days WHERE date < ?
        )
        SELECT
          d.date as period,
          COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date = d.date), 0) as income,
          COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date = d.date), 0) as expense
        FROM days d
        ORDER BY d.date ASC
      `).all(dateFrom, dateTo);
    } else {
      // Rentang panjang: tampilkan per bulan
      const fromMonth = dateFrom.slice(0, 7);
      const toMonth = dateTo.slice(0, 7);
      data = db.prepare(`
        WITH RECURSIVE months(period) AS (
          SELECT ?
          UNION ALL
          SELECT strftime('%Y-%m', period || '-01', '+1 month') FROM months
          WHERE strftime('%Y-%m', period || '-01', '+1 month') <= ?
        )
        SELECT
          m.period,
          COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date >= ? AND date <= ? AND date LIKE m.period || '%'), 0) as income,
          COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date >= ? AND date <= ? AND date LIKE m.period || '%'), 0) as expense
        FROM months m
        ORDER BY m.period ASC
      `).all(fromMonth, toMonth, dateFrom, dateTo, dateFrom, dateTo);
    }
  } else if (range === 'this_week') {
    data = db.prepare(`
      WITH RECURSIVE days(date) AS (
        SELECT strftime('%Y-%m-%d', 'now', 'localtime', 'weekday 0', '-6 days')
        UNION ALL
        SELECT date(date, '+1 day')
        FROM days
        WHERE date < strftime('%Y-%m-%d', 'now', 'localtime', 'weekday 0')
      )
      SELECT 
        d.date as period,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date = d.date), 0) as income,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date = d.date), 0) as expense
      FROM days d
      ORDER BY d.date ASC
    `).all();
  } else if (range === 'this_month') {
    data = db.prepare(`
      WITH RECURSIVE days(date) AS (
        SELECT strftime('%Y-%m-01', 'now', 'localtime')
        UNION ALL
        SELECT date(date, '+1 day')
        FROM days
        WHERE date < date('now', 'localtime', 'start of month', '+1 month', '-1 day')
      )
      SELECT 
        d.date as period,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date = d.date), 0) as income,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date = d.date), 0) as expense
      FROM days d
      ORDER BY d.date ASC
    `).all();
  } else if (range === 'this_year') {
    data = db.prepare(`
      WITH RECURSIVE months(period) AS (
        SELECT strftime('%Y-01', 'now', 'localtime')
        UNION ALL
        SELECT strftime('%Y-%m', period || '-01', '+1 month')
        FROM months
        WHERE period < strftime('%Y-12', 'now', 'localtime')
      )
      SELECT 
        m.period,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date LIKE m.period || '%'), 0) as income,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date LIKE m.period || '%'), 0) as expense
      FROM months m
      ORDER BY m.period ASC
    `).all();
  } else {
    // Default: last_6_months or custom months count
    data = db.prepare(`
      WITH RECURSIVE month_series(period) AS (
        SELECT strftime('%Y-%m', 'now', 'localtime')
        UNION ALL
        SELECT strftime('%Y-%m', period || '-01', '-1 month')
        FROM month_series
        WHERE period > strftime('%Y-%m', 'now', 'localtime', '-' || ? || ' months')
      )
      SELECT 
        ms.period,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date LIKE ms.period || '%'), 0) as income,
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'expense' AND COALESCE(flow_kind, '') != 'paylater_purchase' AND date LIKE ms.period || '%'), 0) as expense
      FROM month_series ms
      ORDER BY ms.period ASC
    `).all(months);
  }

  res.json(successResponse(data));
});

// GET /api/analytics/category-trend — Tren pengeluaran bulanan per kategori (top 5 + Lainnya)
router.get('/category-trend', (req, res) => {
  const rawMonths = parseInt(String(req.query.months || '6'), 10);
  const months = Math.min(24, Math.max(1, Number.isFinite(rawMonths) ? rawMonths : 6));

  const now = new Date();
  const periodKeys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    periodKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const startMonth = periodKeys[0];
  const endMonth = periodKeys[periodKeys.length - 1];

  const rawRows = db.prepare(`
    SELECT substr(t.date, 1, 7) as period,
      COALESCE(c.name, 'Tanpa kategori') as category,
      c.icon, c.logo_path,
      SUM(t.amount) as total
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    WHERE t.type = 'expense'
      AND COALESCE(t.flow_kind, '') != 'paylater_purchase'
      AND substr(t.date, 1, 7) >= ? AND substr(t.date, 1, 7) <= ?
    GROUP BY period, category
  `).all(startMonth, endMonth) as any[];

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

  const grandTotal = (data as any[]).reduce((sum, d) => sum + d.total, 0);

  const allocation = (data as any[]).map(d => ({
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
      COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'income' AND COALESCE(flow_kind, '') != 'receivable_payment' AND date LIKE ms.period || '%'), 0) as income,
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
