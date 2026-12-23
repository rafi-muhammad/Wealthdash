import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt, recalculateWalletBalance } from '../utils/helpers.js';
import { createLedgerTransaction, deleteObligationWithReversal, recomputeObligation } from '../utils/ledger.js';
import { getSystemCategoryId, type SystemCategoryKey } from '../utils/defaultCategories.js';
import { rememberPerson } from '../utils/people.js';
import { findExpenseCategoryId } from '../utils/splitBillCategory.js';

const router = Router();

function computeStatus(paid: number, total: number): 'unpaid' | 'partial' | 'paid' {
  if (paid >= total) return 'paid';
  return paid > 0 ? 'partial' : 'unpaid';
}

/** Kewajiban yang dibuat otomatis oleh fitur lain harus dikelola dari menu sumbernya. */
function managedSourceMessage(ob: any): string {
  if (ob.source_type === 'split_bill') {
    return 'Data ini berasal dari patungan. Ubah atau hapus melalui kartu Patungan agar transaksi terkait ikut terkelola.';
  }
  if (ob.source_type === 'paylater') {
    return 'Hapus atau ubah melalui daftar pembelian PayLater di halaman Transaksi agar jadwal cicilan dan transaksi terkait ikut terkelola.';
  }
  if (ob.source_type === 'subscription') {
    return 'Hapus atau ubah melalui tagihan periode Subscription di halaman Anggaran agar seluruh anggota periode ikut terkelola.';
  }
  return 'Data ini dibuat otomatis oleh fitur lain. Kelola melalui menu sumbernya.';
}

// GET /api/obligations/summary — Ringkasan untuk Dashboard
router.get('/summary', (_req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const currentMonth = today.slice(0, 7);

  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN direction = 'debt' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as total_debt,
      COALESCE(SUM(CASE WHEN direction = 'receivable' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as total_receivable,
      COALESCE(SUM(CASE WHEN direction = 'debt' AND status != 'paid' AND due_date IS NOT NULL AND due_date < ? THEN total_amount - paid_amount ELSE 0 END), 0) as overdue_debt,
      COALESCE(SUM(CASE WHEN direction = 'debt' AND status != 'paid' AND due_date LIKE ? || '%' THEN total_amount - paid_amount ELSE 0 END), 0) as due_this_month,
      COALESCE(SUM(CASE WHEN direction = 'debt' AND source_type = 'paylater' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as paylater_total,
      COALESCE(SUM(CASE WHEN direction = 'receivable' AND source_type = 'subscription' AND status != 'paid' THEN total_amount - paid_amount ELSE 0 END), 0) as subscription_receivable,
      COUNT(CASE WHEN status != 'paid' THEN 1 END) as unpaid_count
    FROM obligations
  `).get(today, currentMonth) as any;

  const bySource = db.prepare(`
    SELECT direction, source_type,
      COALESCE(SUM(total_amount - paid_amount), 0) as remaining,
      COUNT(*) as count
    FROM obligations
    WHERE status != 'paid'
    GROUP BY direction, source_type
  `).all();

  const upcoming = db.prepare(`
    SELECT * FROM obligations
    WHERE status != 'paid' AND due_date IS NOT NULL
    ORDER BY due_date ASC
    LIMIT 8
  `).all();

  const recentPayments = db.prepare(`
    SELECT p.*, o.title as obligation_title, o.counterparty, o.direction, o.source_type, w.name as wallet_name
    FROM obligation_payments p
    JOIN obligations o ON p.obligation_id = o.id
    LEFT JOIN wallets w ON p.wallet_id = w.id
    ORDER BY p.date DESC, p.created_at DESC
    LIMIT 8
  `).all();

  res.json(successResponse({
    ...totals,
    bySource,
    upcoming,
    recentPayments,
  }));
});

// GET /api/obligations/payments — Riwayat Pembayaran
router.get('/payments', (_req, res) => {
  const payments = db.prepare(`
    SELECT p.*, o.title as obligation_title, o.counterparty, o.direction, o.source_type, o.total_amount, o.paid_amount as ob_paid_amount, o.status as ob_status, o.due_date as ob_due_date, o.source_id as obligation_source_id, o.date as obligation_date, w.name as wallet_name,
      tc.name as category_name, tc.icon as category_icon
    FROM obligation_payments p
    JOIN obligations o ON p.obligation_id = o.id
    LEFT JOIN wallets w ON p.wallet_id = w.id
    LEFT JOIN transactions t ON t.id = p.transaction_id
    LEFT JOIN categories tc ON tc.id = t.category_id
    ORDER BY p.date DESC, p.created_at DESC
    LIMIT 200
  `).all();
  res.json(successResponse(payments));
});

// GET /api/obligations — List obligations
router.get('/', (req, res) => {
  const { direction, source_type, status } = req.query;
  const clauses: string[] = [];
  const params: any[] = [];

  if (direction) {
    clauses.push('o.direction = ?');
    params.push(direction);
  }
  if (source_type) {
    clauses.push('o.source_type = ?');
    params.push(source_type);
  }
  if (status === 'overdue') {
    clauses.push("o.status != 'paid' AND o.due_date IS NOT NULL AND o.due_date < date('now', 'localtime')");
  } else if (status) {
    clauses.push('o.status = ?');
    params.push(status);
  }

  const where = clauses.length > 0 ? 'WHERE ' + clauses.join(' AND ') : '';
  const rows = db.prepare(`
    SELECT o.*, c.name as category_name, c.icon as category_icon, c.logo_path as category_logo_path,
      (SELECT COALESCE(SUM(amount), 0) FROM obligation_payments p WHERE p.obligation_id = o.id) as payment_count
    FROM obligations o
    LEFT JOIN categories c ON c.id = o.category_id
    ${where}
    ORDER BY
      CASE o.status WHEN 'unpaid' THEN 1 WHEN 'partial' THEN 2 WHEN 'paid' THEN 3 END,
      COALESCE(o.due_date, '9999-12-31') ASC,
      o.created_at DESC
  `).all(...params);

  res.json(successResponse(rows));
});

// GET /api/obligations/:id — Detail obligation + payment history
router.get('/:id', (req, res) => {
  const ob = db.prepare(`
    SELECT o.*, c.name as category_name, c.icon as category_icon, c.logo_path as category_logo_path
    FROM obligations o
    LEFT JOIN categories c ON c.id = o.category_id
    WHERE o.id = ?
  `).get(req.params.id) as any;
  if (!ob) {
    res.status(404).json(errorResponse('Kewajiban tidak ditemukan'));
    return;
  }
  const payments = db.prepare(`
    SELECT p.*, w.name as wallet_name, tc.name as category_name, tc.icon as category_icon
    FROM obligation_payments p
    LEFT JOIN wallets w ON p.wallet_id = w.id
    LEFT JOIN transactions t ON t.id = p.transaction_id
    LEFT JOIN categories tc ON tc.id = t.category_id
    WHERE p.obligation_id = ?
    ORDER BY p.date DESC, p.created_at DESC
  `).all(req.params.id);

  res.json(successResponse({ ...ob, payments }));
});

// POST /api/obligations — Create personal debt or receivable
router.post('/', (req, res) => {
  const { direction, counterparty, title, description, note, total_amount, date, due_date, wallet_id, category_id } = req.body;

  if (!direction || !['debt', 'receivable'].includes(direction)) {
    res.status(400).json(errorResponse('direction must be debt or receivable'));
    return;
  }
  if (!counterparty || !title || !total_amount) {
    res.status(400).json(errorResponse('counterparty, title, and total_amount are required'));
    return;
  }

  const amount = safeInt(total_amount);
  if (amount <= 0) {
    res.status(400).json(errorResponse('Nominal harus lebih besar dari nol'));
    return;
  }

  const txDate = date || new Date().toISOString().split('T')[0];
  const id = generateId();

  let expenseCategoryId: string | null = null;
  if (direction === 'debt') {
    if (category_id) {
      const cat = db.prepare(`SELECT id FROM categories WHERE id = ? AND type = 'expense'`).get(category_id);
      if (!cat) {
        res.status(400).json(errorResponse('Kategori tidak valid'));
        return;
      }
      expenseCategoryId = String(category_id);
    } else {
      expenseCategoryId = getSystemCategoryId(db, 'debt_payment');
    }
  }

  const createTx = db.transaction(() => {
    let originTxId: string | null = null;
    if (wallet_id && direction === 'receivable') {
      originTxId = createLedgerTransaction({
        date: txDate,
        type: 'expense',
        amount,
        walletId: wallet_id,
        note: `Piutang ke ${counterparty}: ${title}`,
        categoryId: getSystemCategoryId(db, 'receivable_origin'),
        flowKind: 'receivable_origin',
        sourceType: 'receivable',
        sourceId: id,
        requireBalance: true,
      });
    }

    db.prepare(`
      INSERT INTO obligations (id, direction, source_type, counterparty, title, description, note, total_amount, paid_amount, date, due_date, status, wallet_id, origin_tx_id, category_id)
      VALUES (?, ?, 'personal', ?, ?, ?, ?, ?, 0, ?, ?, 'unpaid', ?, ?, ?)
    `).run(id, direction, counterparty, title, description || null, note || null, amount, txDate, due_date || null, wallet_id || null, originTxId, expenseCategoryId);
  });

  try {
    createTx();
    rememberPerson(db, counterparty);
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
    return;
  }

  const created = db.prepare('SELECT * FROM obligations WHERE id = ?').get(id);
  res.status(201).json(successResponse(created, 'Kewajiban berhasil dicatat'));
});

// PUT /api/obligations/:id — Edit obligation
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM obligations WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Kewajiban tidak ditemukan'));
    return;
  }
  if (existing.source_type !== 'personal') {
    res.status(400).json(errorResponse(managedSourceMessage(existing)));
    return;
  }

  const { counterparty, title, description, note, total_amount, date, due_date, wallet_id, category_id } = req.body;
  const newTotal = total_amount !== undefined ? safeInt(total_amount) : existing.total_amount;
  if (newTotal <= 0) {
    res.status(400).json(errorResponse('Nominal harus lebih besar dari nol'));
    return;
  }
  if (newTotal < existing.paid_amount) {
    res.status(400).json(errorResponse(`Nominal tidak boleh lebih kecil dari jumlah yang sudah dibayar (${existing.paid_amount})`));
    return;
  }
  if (existing.source_type === 'paylater' && newTotal !== existing.total_amount) {
    res.status(400).json(errorResponse('Nominal cicilan PayLater tidak dapat diubah langsung. Edit melalui pembelian PayLater.'));
    return;
  }

  const canEditCategory = existing.source_type === 'personal' && existing.direction === 'debt';
  let newCategoryId: string | null = existing.category_id || null;
  let categoryChanged = false;
  if (canEditCategory && category_id !== undefined) {
    if (category_id) {
      const cat = db.prepare(`SELECT id FROM categories WHERE id = ? AND type = 'expense'`).get(category_id);
      if (!cat) {
        res.status(400).json(errorResponse('Kategori tidak valid'));
        return;
      }
      newCategoryId = String(category_id);
    } else {
      newCategoryId = getSystemCategoryId(db, 'debt_payment');
    }
    categoryChanged = newCategoryId !== (existing.category_id || null);
  }

  const newStatus = computeStatus(existing.paid_amount, newTotal);
  db.prepare(`
    UPDATE obligations
    SET counterparty = ?,
        title = ?,
        description = ?,
        note = ?,
        total_amount = ?,
        date = ?,
        due_date = ?,
        wallet_id = ?,
        category_id = ?,
        status = ?,
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    counterparty !== undefined && String(counterparty).trim() ? String(counterparty).trim() : existing.counterparty,
    title !== undefined && String(title).trim() ? String(title).trim() : existing.title,
    description !== undefined ? (description || null) : existing.description,
    note !== undefined ? (note || null) : existing.note,
    newTotal,
    date || existing.date,
    due_date !== undefined ? (due_date || null) : existing.due_date,
    wallet_id !== undefined ? (wallet_id || null) : existing.wallet_id,
    newCategoryId,
    newStatus,
    req.params.id
  );

  if (categoryChanged && newCategoryId) {
    const paymentTxs = db.prepare(`
      SELECT DISTINCT transaction_id as tx_id FROM obligation_payments
      WHERE obligation_id = ? AND transaction_id IS NOT NULL
    `).all(req.params.id) as { tx_id: string }[];
    for (const row of paymentTxs) {
      db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?').run(newCategoryId, row.tx_id);
    }
  }

  // Sinkronkan judul & nominal ke data sumber terkait jika ada
  if (existing.source_type === 'subscription' && existing.source_id) {
    db.prepare('UPDATE subscription_period_members SET amount_due = ? WHERE id = ?').run(newTotal, existing.source_id);
    const pm = db.prepare('SELECT period_id FROM subscription_period_members WHERE id = ?').get(existing.source_id) as any;
    if (pm) {
      const sum = db.prepare('SELECT COALESCE(SUM(amount_due), 0) as total FROM subscription_period_members WHERE period_id = ?').get(pm.period_id) as any;
      db.prepare('UPDATE subscription_periods SET total_amount = ? WHERE id = ?').run(sum.total, pm.period_id);
    }
  }

  recomputeObligation(req.params.id);
  const updated = db.prepare('SELECT * FROM obligations WHERE id = ?').get(req.params.id);
  res.json(successResponse(updated, 'Kewajiban diperbarui'));
});

/**
 * Catat satu pembayaran ke kewajiban. Transaksi ledger dibuat oleh pemanggil (agar bisa digabung per penerima).
 */
function recordPayment(
  obligationId: string,
  payAmount: number,
  fee: number,
  walletId: string | null,
  date: string,
  note: string | null,
  txId: string | null
): string {
  const ob = db.prepare('SELECT * FROM obligations WHERE id = ?').get(obligationId) as any;
  if (!ob) throw new Error('Kewajiban tidak ditemukan');
  const remaining = ob.total_amount - ob.paid_amount;
  if (payAmount <= 0 || payAmount > remaining) {
    throw new Error(`Nominal pembayaran untuk "${ob.title}" tidak valid (sisa ${remaining})`);
  }

  const paymentId = generateId();
  db.prepare(`
    INSERT INTO obligation_payments (id, obligation_id, amount, fee, wallet_id, transaction_id, date, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(paymentId, obligationId, payAmount, fee, walletId, txId, date, note);

  recomputeObligation(obligationId);
  return paymentId;
}

/**
 * Kategori transaksi pembayaran utang. Untuk utang dari patungan, pakai kategori
 * yang dipilih di patungan; jika kosong, pakai kategori sistem "Pembayaran Utang".
 */
function resolvePaymentCategoryId(ob: any, categoryKey: SystemCategoryKey): string {
  if (ob.direction === 'debt') {
    // PayLater dan langganan selalu memakai kategori otomatisnya masing-masing.
    const usesAutoCategory = ob.source_type === 'paylater' || ob.source_type === 'subscription';
    if (!usesAutoCategory) {
      if (ob.category_id) {
        const cat = db.prepare(`SELECT id FROM categories WHERE id = ? AND type = 'expense'`).get(ob.category_id) as { id: string } | undefined;
        if (cat) return cat.id;
      }
      if (ob.source_type === 'split_bill' && ob.source_id) {
        const bill = db.prepare('SELECT category FROM split_bills WHERE id = ?').get(ob.source_id) as { category: string | null } | undefined;
        return findExpenseCategoryId(bill?.category) || getSystemCategoryId(db, 'split_bill');
      }
    }
  }
  return getSystemCategoryId(db, categoryKey);
}

function ledgerMetaForObligation(ob: any): { flowKind: string; sourceType: string; sourceId: string; categoryKey: SystemCategoryKey } {
  if (ob.direction === 'receivable') {
    return { flowKind: 'receivable_payment', sourceType: 'receivable_payment', sourceId: ob.id, categoryKey: 'receivable_payment' };
  }
  if (ob.source_type === 'paylater') {
    return { flowKind: 'liability_settlement', sourceType: 'paylater', sourceId: ob.source_id || ob.id, categoryKey: 'paylater' };
  }
  return { flowKind: 'debt_payment', sourceType: 'obligation_payment', sourceId: ob.id, categoryKey: 'debt_payment' };
}

// POST /api/obligations/:id/pay — Pay partial or full
router.post('/:id/pay', (req, res) => {
  const { amount, fee, wallet_id, date, note } = req.body;
  const payAmount = safeInt(amount);
  const payFee = Math.max(0, safeInt(fee, 0));
  const payDate = date || new Date().toISOString().split('T')[0];

  const payTx = db.transaction(() => {
    const ob = db.prepare('SELECT * FROM obligations WHERE id = ?').get(req.params.id) as any;
    if (!ob) throw new Error('Kewajiban tidak ditemukan');
    const remaining = ob.total_amount - ob.paid_amount;
    if (payAmount <= 0 || payAmount > remaining) {
      throw new Error(`Nominal pembayaran tidak valid (sisa ${remaining})`);
    }

    let txId: string | null = null;
    if (wallet_id) {
      const meta = ledgerMetaForObligation(ob);
      const defaultNote = ob.direction === 'debt'
        ? (ob.source_type === 'paylater'
          ? `Bayar PayLater: ${ob.title} (${ob.counterparty})`
          : `Pembayaran utang: ${ob.title} (${ob.counterparty})`)
        : `Penerimaan piutang: ${ob.title} (${ob.counterparty})`;
      txId = createLedgerTransaction({
        date: payDate,
        type: ob.direction === 'debt' ? 'expense' : 'income',
        amount: ob.direction === 'debt' ? payAmount + payFee : payAmount,
        walletId: wallet_id,
        note: note || defaultNote,
        categoryId: resolvePaymentCategoryId(ob, meta.categoryKey),
        flowKind: meta.flowKind,
        sourceType: meta.sourceType,
        sourceId: meta.sourceId,
        requireBalance: ob.direction === 'debt',
      });
    }

    return recordPayment(req.params.id, payAmount, payFee, wallet_id || null, payDate, note || null, txId);
  });

  try {
    const paymentId = payTx();
    res.json(successResponse({ paymentId }, 'Pembayaran berhasil dicatat'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// POST /api/obligations/batch-pay — Checklist batch payment, dikelompokkan per penerima
router.post('/batch-pay', (req, res) => {
  const { items, wallet_id, date, note } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json(errorResponse('Pilih minimal satu kewajiban untuk dibayar'));
    return;
  }

  const payDate = date || new Date().toISOString().split('T')[0];
  const batchTx = db.transaction(() => {
    const resolved = items.map((item: any) => {
      const ob = db.prepare('SELECT * FROM obligations WHERE id = ?').get(item.obligation_id) as any;
      if (!ob) throw new Error('Kewajiban tidak ditemukan');
      const remaining = ob.total_amount - ob.paid_amount;
      const amount = safeInt(item.amount) || remaining;
      if (amount <= 0 || amount > remaining) {
        throw new Error(`Nominal pembayaran untuk "${ob.title}" tidak valid (sisa ${remaining})`);
      }
      return { ob, amount };
    });

    // Kelompokkan berdasarkan penerima + arah + kategori agar kategori transaksi tercatat benar
    const groups = new Map<string, { ob: any; amount: number }[]>();
    for (const r of resolved) {
      const meta = ledgerMetaForObligation(r.ob);
      const key = `${r.ob.direction}::${r.ob.counterparty}::${resolvePaymentCategoryId(r.ob, meta.categoryKey)}`;
      const list = groups.get(key) || [];
      list.push(r);
      groups.set(key, list);
    }

    const paymentIds: string[] = [];
    for (const [, groupItems] of groups) {
      const first = groupItems[0].ob;
      const groupTotal = groupItems.reduce((s, it) => s + it.amount, 0);
      let txId: string | null = null;

      if (wallet_id) {
        const meta = ledgerMetaForObligation(first);
        txId = createLedgerTransaction({
          date: payDate,
          type: first.direction === 'debt' ? 'expense' : 'income',
          amount: groupTotal,
          walletId: wallet_id,
          note: note || `${first.direction === 'debt' ? 'Pembayaran utang' : 'Penerimaan piutang'}: ${first.counterparty} (${groupItems.length} item)`,
          categoryId: resolvePaymentCategoryId(first, meta.categoryKey),
          flowKind: meta.flowKind,
          sourceType: first.direction === 'debt' ? 'obligation_payment' : 'receivable_payment',
          sourceId: first.id,
          requireBalance: first.direction === 'debt',
        });
      }

      for (const it of groupItems) {
        paymentIds.push(recordPayment(it.ob.id, it.amount, 0, wallet_id || null, payDate, note || null, txId));
      }
    }
    return paymentIds;
  });

  try {
    const paymentIds = batchTx();
    res.json(successResponse({ paymentIds }, `${paymentIds.length} kewajiban berhasil dibayar`));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// DELETE /api/obligations/:id — Hapus dengan pembalikan pencatatan
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM obligations WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Kewajiban tidak ditemukan'));
    return;
  }
  if (existing.source_type !== 'personal') {
    res.status(400).json(errorResponse(managedSourceMessage(existing)));
    return;
  }

  const deleteTx = db.transaction(() => {
    deleteObligationWithReversal(req.params.id);
  });

  try {
    deleteTx();
    res.json(successResponse(null, 'Kewajiban dihapus dan pencatatan terkait dibalik'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

export default router;
