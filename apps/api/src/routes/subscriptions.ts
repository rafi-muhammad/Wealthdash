import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt } from '../utils/helpers.js';
import { createLedgerTransaction, deleteObligationWithReversal, recomputeObligation, reverseTransaction } from '../utils/ledger.js';
import { getSystemCategoryId } from '../utils/defaultCategories.js';
import { rememberPerson } from '../utils/people.js';

const router = Router();

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function formatDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Hitung tanggal tarik dana / jatuh tempo untuk satu periode (YYYY-MM).
 * - weekly: hari pertama pada bulan tersebut yang sesuai charge_weekday (1=Senin..7=Minggu)
 * - monthly / yearly: billing_day (disesuaikan jumlah hari dalam bulan)
 */
function computeChargeDate(cycle: string, billingDay: number, chargeWeekday: number | null | undefined, period: string): string {
  const [year, month] = period.split('-').map(Number);
  const maxDay = daysInMonth(year, month);

  if (cycle === 'weekly' && chargeWeekday) {
    const first = new Date(year, month - 1, 1);
    const firstIso = first.getDay() === 0 ? 7 : first.getDay();
    const offset = ((chargeWeekday - firstIso) + 7) % 7;
    return formatDateLocal(new Date(year, month - 1, 1 + offset));
  }

  const day = Math.min(Math.max(1, billingDay || 1), maxDay);
  return `${period}-${String(day).padStart(2, '0')}`;
}

function computePeriodShares(sub: any, members: any[], totalAmount: number) {
  const equalShare = members.length > 0 ? Math.floor(totalAmount / members.length) : 0;
  const remainder = members.length > 0 ? totalAmount - equalShare * members.length : 0;
  let remainderAssigned = false;

  return members.map((m: any) => {
    let due: number;
    if (sub.split_method === 'custom' && m.custom_amount !== null && m.custom_amount !== undefined) {
      due = safeInt(m.custom_amount);
    } else {
      due = equalShare;
      if (remainder > 0 && !remainderAssigned) {
        due += remainder;
        remainderAssigned = true;
      }
    }
    return { member: m, due };
  });
}

function deletePeriodFinancials(periodId: string): void {
  const period = db.prepare('SELECT * FROM subscription_periods WHERE id = ?').get(periodId) as any;
  if (!period) return;

  const members = db.prepare('SELECT * FROM subscription_period_members WHERE period_id = ?').all(periodId) as any[];
  for (const pm of members) {
    if (pm.obligation_id) {
      deleteObligationWithReversal(pm.obligation_id);
    }
  }
  const remaining = db.prepare('SELECT id FROM obligations WHERE source_type = ? AND source_id IN (SELECT id FROM subscription_period_members WHERE period_id = ?)').all('subscription', periodId) as any[];
  for (const ob of remaining) deleteObligationWithReversal(ob.id);

  reverseTransaction(period.expense_tx_id);
  db.prepare('UPDATE subscription_periods SET expense_tx_id = NULL WHERE id = ?').run(periodId);
}

// GET /api/subscriptions — List subscriptions & recurring templates with active members
router.get('/', (_req, res) => {
  const subs = db.prepare(`SELECT * FROM subscriptions ORDER BY is_active DESC, name ASC`).all() as any[];
  const members = db.prepare(`SELECT * FROM subscription_members WHERE is_active = 1 ORDER BY is_self DESC, name ASC`).all() as any[];
  const periods = db.prepare(`SELECT * FROM subscription_periods ORDER BY period DESC`).all() as any[];

  const membersBySub = new Map<string, any[]>();
  for (const m of members) {
    const list = membersBySub.get(m.subscription_id) || [];
    list.push(m);
    membersBySub.set(m.subscription_id, list);
  }

  const latestPeriodBySub = new Map<string, any>();
  for (const p of periods) {
    if (!latestPeriodBySub.has(p.subscription_id)) {
      latestPeriodBySub.set(p.subscription_id, p);
    }
  }

  res.json(successResponse(subs.map(s => ({
    ...s,
    members: membersBySub.get(s.id) || [],
    latest_period: latestPeriodBySub.get(s.id) || null,
  }))));
});

// POST /api/subscriptions — Create subscription or recurring template + permanent members
router.post('/', (req, res) => {
  const { kind, name, plan_name, logo_path, price, billing_cycle, billing_day, billing_month, charge_weekday, start_date, end_date, wallet_id, split_method, note, members } = req.body;
  if (!name || !price) {
    res.status(400).json(errorResponse('name and price are required'));
    return;
  }

  const parsedPrice = safeInt(price);
  if (parsedPrice <= 0) {
    res.status(400).json(errorResponse('Harga harus lebih besar dari nol'));
    return;
  }

  const subId = generateId();
  const startDate = start_date || new Date().toISOString().split('T')[0];

  const createTx = db.transaction(() => {
    const cycle = ['monthly', 'yearly', 'weekly'].includes(billing_cycle) ? billing_cycle : 'monthly';
    const parsedMonth = billing_month ? Math.min(12, Math.max(1, safeInt(billing_month, 1))) : null;
    const parsedWeekday = charge_weekday ? Math.min(7, Math.max(1, safeInt(charge_weekday, 1))) : null;

    db.prepare(`
      INSERT INTO subscriptions (id, kind, name, plan_name, logo_path, price, billing_cycle, billing_day, billing_month, charge_weekday, start_date, end_date, wallet_id, split_method, is_active, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      subId,
      kind === 'recurring_template' ? 'recurring_template' : 'subscription',
      name,
      plan_name || null,
      logo_path || null,
      parsedPrice,
      cycle,
      safeInt(billing_day, 1),
      cycle === 'yearly' ? (parsedMonth || 1) : null,
      cycle === 'weekly' ? (parsedWeekday || 1) : null,
      startDate,
      end_date || null,
      wallet_id || null,
      split_method === 'custom' ? 'custom' : 'equal',
      note || null
    );

    if (Array.isArray(members)) {
      for (const m of members) {
        if (!m.name || !String(m.name).trim()) continue;
        db.prepare(`
          INSERT INTO subscription_members (id, subscription_id, name, is_self, custom_amount, joined_at, is_active)
          VALUES (?, ?, ?, ?, ?, ?, 1)
        `).run(generateId(), subId, String(m.name).trim(), m.is_self ? 1 : 0, m.custom_amount ? safeInt(m.custom_amount) : null, startDate);
        if (!m.is_self) rememberPerson(db, m.name);
      }
    }
  });

  try {
    createTx();
    res.status(201).json(successResponse({ id: subId }, 'Subscription berhasil dibuat'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// PUT /api/subscriptions/:id — Update subscription (price, schedule, active status, etc.)
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Subscription tidak ditemukan'));
    return;
  }

  const { kind, name, plan_name, logo_path, price, billing_cycle, billing_day, billing_month, charge_weekday, start_date, end_date, wallet_id, split_method, is_active, note } = req.body;
  const parsedPrice = price !== undefined ? safeInt(price) : existing.price;
  if (parsedPrice <= 0) {
    res.status(400).json(errorResponse('Harga harus lebih besar dari nol'));
    return;
  }

  const nextCycle = billing_cycle && ['monthly', 'yearly', 'weekly'].includes(billing_cycle) ? billing_cycle : existing.billing_cycle;
  const parsedMonth = billing_month !== undefined
    ? (billing_month ? Math.min(12, Math.max(1, safeInt(billing_month, 1))) : null)
    : existing.billing_month;
  const parsedWeekday = charge_weekday !== undefined
    ? (charge_weekday ? Math.min(7, Math.max(1, safeInt(charge_weekday, 1))) : null)
    : existing.charge_weekday;

  db.prepare(`
    UPDATE subscriptions
    SET kind = ?,
        name = ?,
        plan_name = ?,
        logo_path = ?,
        price = ?,
        billing_cycle = ?,
        billing_day = ?,
        billing_month = ?,
        charge_weekday = ?,
        start_date = ?,
        end_date = ?,
        wallet_id = ?,
        split_method = ?,
        is_active = ?,
        note = ?,
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    kind && ['subscription', 'recurring_template'].includes(kind) ? kind : existing.kind,
    name && String(name).trim() ? String(name).trim() : existing.name,
    plan_name !== undefined ? (plan_name || null) : existing.plan_name,
    logo_path !== undefined ? (logo_path || null) : existing.logo_path,
    parsedPrice,
    nextCycle,
    billing_day !== undefined ? safeInt(billing_day, existing.billing_day) : existing.billing_day,
    nextCycle === 'yearly' ? (parsedMonth || 1) : null,
    nextCycle === 'weekly' ? (parsedWeekday || 1) : null,
    start_date || existing.start_date,
    end_date !== undefined ? (end_date || null) : existing.end_date,
    wallet_id !== undefined ? (wallet_id || null) : existing.wallet_id,
    split_method && ['equal', 'custom'].includes(split_method) ? split_method : existing.split_method,
    is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    note !== undefined ? (note || null) : existing.note,
    req.params.id
  );

  res.json(successResponse(db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(req.params.id), 'Subscription diperbarui'));
});

// DELETE /api/subscriptions/:id — Hapus dengan pembalikan seluruh periode & pembayaran
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT id FROM subscriptions WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json(errorResponse('Subscription tidak ditemukan'));
    return;
  }

  const deleteTx = db.transaction(() => {
    const periods = db.prepare('SELECT id FROM subscription_periods WHERE subscription_id = ?').all(req.params.id) as any[];
    for (const p of periods) {
      deletePeriodFinancials(p.id);
    }
    db.prepare('DELETE FROM subscription_periods WHERE subscription_id = ?').run(req.params.id);
    db.prepare('DELETE FROM subscription_members WHERE subscription_id = ?').run(req.params.id);
    db.prepare('DELETE FROM subscriptions WHERE id = ?').run(req.params.id);
  });

  try {
    deleteTx();
    res.json(successResponse(null, 'Subscription dihapus dan pencatatan terkait dibalik'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// POST /api/subscriptions/:id/members — Add permanent member
router.post('/:id/members', (req, res) => {
  const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(req.params.id);
  if (!sub) {
    res.status(404).json(errorResponse('Subscription tidak ditemukan'));
    return;
  }
  const { name, is_self, custom_amount, effective_date } = req.body;
  if (!name || !String(name).trim()) {
    res.status(400).json(errorResponse('Nama anggota wajib diisi'));
    return;
  }
  const id = generateId();
  const today = effective_date || new Date().toISOString().split('T')[0];
  db.prepare(`
    INSERT INTO subscription_members (id, subscription_id, name, is_self, custom_amount, joined_at, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `)  .run(id, req.params.id, String(name).trim(), is_self ? 1 : 0, custom_amount ? safeInt(custom_amount) : null, today);
  if (!is_self) rememberPerson(db, name);
  res.status(201).json(successResponse(db.prepare('SELECT * FROM subscription_members WHERE id = ?').get(id), 'Anggota ditambahkan'));
});

// PUT /api/subscriptions/:id/members/:memberId — Edit member
router.put('/:id/members/:memberId', (req, res) => {
  const member = db.prepare('SELECT * FROM subscription_members WHERE id = ? AND subscription_id = ?').get(req.params.memberId, req.params.id) as any;
  if (!member) {
    res.status(404).json(errorResponse('Anggota tidak ditemukan'));
    return;
  }
  const { name, is_self, custom_amount } = req.body;
  db.prepare(`
    UPDATE subscription_members SET name = ?, is_self = ?, custom_amount = ? WHERE id = ?
  `).run(
    name && String(name).trim() ? String(name).trim() : member.name,
    is_self !== undefined ? (is_self ? 1 : 0) : member.is_self,
    custom_amount !== undefined ? (custom_amount ? safeInt(custom_amount) : null) : member.custom_amount,
    member.id
  );
  if (!(is_self !== undefined ? is_self : member.is_self)) {
    rememberPerson(db, name && String(name).trim() ? name : member.name);
  }
  res.json(successResponse(db.prepare('SELECT * FROM subscription_members WHERE id = ?').get(member.id), 'Anggota diperbarui'));
});

// DELETE /api/subscriptions/:id/members/:memberId — Soft remove member (berlaku periode berikutnya)
router.delete('/:id/members/:memberId', (req, res) => {
  const today = (req.body && req.body.effective_date) || new Date().toISOString().split('T')[0];
  db.prepare(`UPDATE subscription_members SET is_active = 0, left_at = ? WHERE id = ? AND subscription_id = ?`).run(today, req.params.memberId, req.params.id);
  res.json(successResponse(null, 'Anggota dihapus dari periode berikutnya'));
});

// GET /api/subscriptions/:id/periods — List periods & member statuses
router.get('/:id/periods', (req, res) => {
  const periods = db.prepare(`SELECT * FROM subscription_periods WHERE subscription_id = ? ORDER BY period DESC`).all(req.params.id) as any[];
  const periodMembers = db.prepare(`
    SELECT pm.*, o.paid_amount as ob_paid_amount, o.status as ob_status, o.direction as ob_direction, o.counterparty as ob_counterparty
    FROM subscription_period_members pm
    LEFT JOIN obligations o ON pm.obligation_id = o.id
    WHERE pm.period_id IN (SELECT id FROM subscription_periods WHERE subscription_id = ?)
  `).all(req.params.id) as any[];

  const byPeriod = new Map<string, any[]>();
  for (const pm of periodMembers) {
    const list = byPeriod.get(pm.period_id) || [];
    list.push(pm);
    byPeriod.set(pm.period_id, list);
  }

  res.json(successResponse(periods.map(p => ({
    ...p,
    members: byPeriod.get(p.id) || [],
  }))));
});

// POST /api/subscriptions/:id/generate-period — Generate billing period snapshot
router.post('/:id/generate-period', (req, res) => {
  const { period, payer_is_self, payer_name, wallet_id, custom_total, due_date } = req.body;
  const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(req.params.id) as any;
  if (!sub) {
    res.status(404).json(errorResponse('Subscription tidak ditemukan'));
    return;
  }

  const targetPeriod = period || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(targetPeriod)) {
    res.status(400).json(errorResponse('Format periode harus YYYY-MM'));
    return;
  }
  const existing = db.prepare('SELECT id FROM subscription_periods WHERE subscription_id = ? AND period = ?').get(sub.id, targetPeriod);
  if (existing) {
    res.status(409).json(errorResponse(`Periode ${targetPeriod} sudah dibuat`));
    return;
  }

  const activeMembers = db.prepare('SELECT * FROM subscription_members WHERE subscription_id = ? AND is_active = 1').all(sub.id) as any[];
  if (activeMembers.length === 0) {
    res.status(400).json(errorResponse('Tidak ada anggota aktif'));
    return;
  }

  const totalAmount = custom_total ? safeInt(custom_total) : sub.price;
  if (totalAmount <= 0) {
    res.status(400).json(errorResponse('Total tagihan tidak valid'));
    return;
  }
  const dueDate = due_date && /^\d{4}-\d{2}-\d{2}$/.test(due_date)
    ? due_date
    : computeChargeDate(sub.billing_cycle, sub.billing_day, sub.charge_weekday, targetPeriod);
  const isSelfPayer = payer_is_self !== false;
  const useWalletId = wallet_id || sub.wallet_id || null;
  const periodId = generateId();

  const genTx = db.transaction(() => {
    for (const member of activeMembers) {
      if (!member.is_self) rememberPerson(db, member.name);
    }
    if (!isSelfPayer) rememberPerson(db, payer_name);
    const shares = computePeriodShares(sub, activeMembers, totalAmount);
    const selfShare = shares.find(s => s.member.is_self);
    const ownPortion = selfShare ? selfShare.due : 0;

    let expenseTxId: string | null = null;

    // Jika pengguna yang membayar, hanya porsi pribadi yang dicatat sebagai pengeluaran.
    // Bagian anggota lain menjadi piutang.
    if (isSelfPayer && useWalletId && ownPortion > 0) {
      expenseTxId = createLedgerTransaction({
        date: dueDate,
        type: 'expense',
        amount: ownPortion,
        walletId: useWalletId,
        note: `Subscription ${sub.name} (${targetPeriod}) - porsi pribadi`,
        categoryId: getSystemCategoryId(db, 'subscription'),
        sourceType: 'subscription',
        sourceId: periodId,
        requireBalance: true,
      });
    }

    db.prepare(`
      INSERT INTO subscription_periods (id, subscription_id, period, total_amount, due_date, payer_is_self, payer_name, expense_tx_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(periodId, sub.id, targetPeriod, totalAmount, dueDate, isSelfPayer ? 1 : 0, payer_name || null, expenseTxId);

    for (const { member, due } of shares) {
      const pmId = generateId();
      let obId: string | null = null;
      let status: 'unpaid' | 'partial' | 'paid' = 'unpaid';
      let paidAmt = 0;

      if (isSelfPayer && member.is_self) {
        status = 'paid';
        paidAmt = due;
      } else if (isSelfPayer && !member.is_self) {
        obId = generateId();
        // Pengguna membayar penuh: porsi anggota lain ditalangi dari dompet,
        // dicatat sebagai transaksi internal piutang (bukan pengeluaran).
        let originTxId: string | null = null;
        if (useWalletId && due > 0) {
          originTxId = createLedgerTransaction({
            date: dueDate,
            type: 'expense',
            amount: due,
            walletId: useWalletId,
            note: `Piutang langganan: ${sub.name} (${targetPeriod}) (${member.name})`,
            categoryId: getSystemCategoryId(db, 'receivable_origin'),
            flowKind: 'receivable_origin',
            sourceType: 'receivable',
            sourceId: obId,
            requireBalance: true,
          });
        }
        db.prepare(`
          INSERT INTO obligations (id, direction, source_type, source_id, counterparty, title, description, total_amount, paid_amount, date, due_date, status, wallet_id, origin_tx_id)
          VALUES (?, 'receivable', 'subscription', ?, ?, ?, ?, ?, 0, ?, ?, 'unpaid', ?, ?)
        `).run(obId, pmId, member.name, `${sub.name} (${targetPeriod})`, sub.plan_name || null, due, dueDate, dueDate, useWalletId, originTxId);
      } else if (!isSelfPayer && member.is_self) {
        obId = generateId();
        db.prepare(`
          INSERT INTO obligations (id, direction, source_type, source_id, counterparty, title, description, total_amount, paid_amount, date, due_date, status, wallet_id)
          VALUES (?, 'debt', 'subscription', ?, ?, ?, ?, ?, 0, ?, ?, 'unpaid', ?)
        `).run(obId, pmId, payer_name || 'Admin Subscription', `${sub.name} (${targetPeriod})`, sub.plan_name || null, due, dueDate, dueDate, useWalletId);
      } else {
        status = 'paid';
        paidAmt = due;
      }

      db.prepare(`
        INSERT INTO subscription_period_members (id, period_id, member_id, member_name, is_self, amount_due, paid_amount, status, obligation_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(pmId, periodId, member.id, member.name, member.is_self ? 1 : 0, due, paidAmt, status, obId);
    }
  });

  try {
    genTx();
    res.status(201).json(successResponse({ id: periodId }, `Tagihan periode ${targetPeriod} dibuat`));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// PUT /api/subscriptions/:id/periods/:periodId — Edit period (tanggal jatuh tempo / total)
router.put('/:id/periods/:periodId', (req, res) => {
  const period = db.prepare('SELECT * FROM subscription_periods WHERE id = ? AND subscription_id = ?').get(req.params.periodId, req.params.id) as any;
  if (!period) {
    res.status(404).json(errorResponse('Periode tidak ditemukan'));
    return;
  }
  const { due_date, total_amount, note } = req.body;
  const periodMembers = db.prepare('SELECT * FROM subscription_period_members WHERE period_id = ?').all(period.id) as any[];
  const hasPayments = periodMembers.some(pm => pm.paid_amount > 0 && pm.obligation_id);

  const newDue = due_date || period.due_date;
  const newTotal = total_amount !== undefined ? safeInt(total_amount) : period.total_amount;
  if (newTotal <= 0) {
    res.status(400).json(errorResponse('Total tagihan tidak valid'));
    return;
  }
  if (hasPayments && newTotal !== period.total_amount) {
    res.status(400).json(errorResponse('Total tidak dapat diubah karena sudah ada pembayaran. Hapus pembayaran terlebih dahulu.'));
    return;
  }

  const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(req.params.id) as any;

  const updateTx = db.transaction(() => {
    db.prepare('UPDATE subscription_periods SET due_date = ?, total_amount = ? WHERE id = ?').run(newDue, newTotal, period.id);

    if (!hasPayments && newTotal !== period.total_amount && sub) {
      const memberRows = db.prepare(`
        SELECT pm.*, sm.custom_amount FROM subscription_period_members pm
        LEFT JOIN subscription_members sm ON sm.id = pm.member_id
        WHERE pm.period_id = ?
      `).all(period.id) as any[];
      const equalShare = memberRows.length > 0 ? Math.floor(newTotal / memberRows.length) : 0;
      const remainder = memberRows.length > 0 ? newTotal - equalShare * memberRows.length : 0;
      let remainderAssigned = false;
      let newSelfDue = 0;

      for (const m of memberRows) {
        let due: number;
        if (sub.split_method === 'custom' && m.custom_amount !== null && m.custom_amount !== undefined) {
          due = safeInt(m.custom_amount);
        } else {
          due = equalShare;
          if (remainder > 0 && !remainderAssigned) {
            due += remainder;
            remainderAssigned = true;
          }
        }
        db.prepare('UPDATE subscription_period_members SET amount_due = ? WHERE id = ?').run(due, m.id);
        if (m.is_self) {
          newSelfDue = due;
        } else if (m.obligation_id) {
          db.prepare('UPDATE obligations SET total_amount = ?, due_date = ? WHERE id = ?').run(due, newDue, m.obligation_id);
          recomputeObligation(m.obligation_id);
          const ob = db.prepare('SELECT origin_tx_id FROM obligations WHERE id = ?').get(m.obligation_id) as any;
          if (ob?.origin_tx_id) {
            db.prepare('UPDATE transactions SET amount = ?, date = ? WHERE id = ?').run(due, newDue, ob.origin_tx_id);
          }
        }
      }

      const selfObRow = memberRows.find(m => m.is_self && m.obligation_id);
      if (selfObRow?.obligation_id) {
        db.prepare('UPDATE obligations SET total_amount = ?, due_date = ? WHERE id = ?').run(newSelfDue, newDue, selfObRow.obligation_id);
        recomputeObligation(selfObRow.obligation_id);
      }

      if (period.expense_tx_id) {
        const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(period.expense_tx_id) as any;
        if (tx && newSelfDue > 0) {
          db.prepare('UPDATE transactions SET amount = ?, date = ? WHERE id = ?').run(newSelfDue, newDue, tx.id);
          db.prepare('UPDATE transactions SET date = ? WHERE source_type = ? AND source_id = ?').run(newDue, 'subscription', period.id);
        }
      }
    } else {
      for (const m of periodMembers) {
        if (m.obligation_id) {
          db.prepare('UPDATE obligations SET due_date = ? WHERE id = ?').run(newDue, m.obligation_id);
        }
      }
      if (period.expense_tx_id) {
        db.prepare('UPDATE transactions SET date = ? WHERE id = ?').run(newDue, period.expense_tx_id);
      }
      db.prepare(`UPDATE transactions SET date = ? WHERE source_type = 'receivable' AND source_id IN (SELECT obligation_id FROM subscription_period_members WHERE period_id = ? AND obligation_id IS NOT NULL)`).run(newDue, period.id);
    }
  });

  try {
    updateTx();
    res.json(successResponse(db.prepare('SELECT * FROM subscription_periods WHERE id = ?').get(period.id), 'Periode diperbarui'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// DELETE /api/subscriptions/:id/periods/:periodId — Batalkan / hapus periode
router.delete('/:id/periods/:periodId', (req, res) => {
  const period = db.prepare('SELECT id FROM subscription_periods WHERE id = ? AND subscription_id = ?').get(req.params.periodId, req.params.id);
  if (!period) {
    res.status(404).json(errorResponse('Periode tidak ditemukan'));
    return;
  }

  const deleteTx = db.transaction(() => {
    deletePeriodFinancials(req.params.periodId);
    db.prepare('DELETE FROM subscription_period_members WHERE period_id = ?').run(req.params.periodId);
    db.prepare('DELETE FROM subscription_periods WHERE id = ?').run(req.params.periodId);
  });

  try {
    deleteTx();
    res.json(successResponse(null, 'Periode tagihan dihapus dan pencatatan terkait dibalik'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

export default router;
