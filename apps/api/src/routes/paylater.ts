import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt } from '../utils/helpers.js';
import { createLedgerTransaction, deleteObligationWithReversal, reverseTransaction } from '../utils/ledger.js';

const router = Router();

function firstWalletId(): string | null {
  const row = db.prepare("SELECT id FROM wallets ORDER BY CASE cluster WHEN 'liquid' THEN 1 WHEN 'savings' THEN 2 ELSE 3 END, balance DESC LIMIT 1").get() as { id: string } | undefined;
  return row?.id || null;
}

// GET /api/paylater/accounts — List PayLater providers with balances & limits
router.get('/accounts', (_req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const currentMonth = today.slice(0, 7);

  const accounts = db.prepare(`
    SELECT a.*,
      COALESCE(SUM(CASE WHEN i.status != 'paid' THEN i.total_due - i.paid_amount ELSE 0 END), 0) as unpaid_total,
      COALESCE(SUM(CASE WHEN i.status != 'paid' AND i.due_date LIKE ? || '%' THEN i.total_due - i.paid_amount ELSE 0 END), 0) as due_this_month,
      COALESCE(SUM(CASE WHEN i.status != 'paid' AND i.due_date < ? THEN i.total_due - i.paid_amount ELSE 0 END), 0) as overdue_total
    FROM paylater_accounts a
    LEFT JOIN paylater_installments i ON i.account_id = a.id
    GROUP BY a.id
    ORDER BY a.provider ASC, a.account_name ASC
  `).all(currentMonth, today);

  res.json(successResponse(accounts));
});

// POST /api/paylater/accounts
router.post('/accounts', (req, res) => {
  const { provider, account_name, credit_limit, billing_day, due_day, wallet_id, note } = req.body;
  if (!provider || !account_name) {
    res.status(400).json(errorResponse('provider and account_name are required'));
    return;
  }

  const id = generateId();
  db.prepare(`
    INSERT INTO paylater_accounts (id, provider, account_name, credit_limit, billing_day, due_day, wallet_id, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(provider).trim(),
    String(account_name).trim(),
    credit_limit ? safeInt(credit_limit) : null,
    safeInt(billing_day, 1),
    safeInt(due_day, 15),
    wallet_id || null,
    note || null
  );

  const created = db.prepare('SELECT * FROM paylater_accounts WHERE id = ?').get(id);
  res.status(201).json(successResponse(created, 'Akun PayLater ditambahkan'));
});

// PUT /api/paylater/accounts/:id
router.put('/accounts/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM paylater_accounts WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Akun PayLater tidak ditemukan'));
    return;
  }
  const { provider, account_name, credit_limit, billing_day, due_day, wallet_id, note } = req.body;
  db.prepare(`
    UPDATE paylater_accounts
    SET provider = ?, account_name = ?, credit_limit = ?, billing_day = ?, due_day = ?, wallet_id = ?, note = ?,
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    provider ? String(provider).trim() : existing.provider,
    account_name ? String(account_name).trim() : existing.account_name,
    credit_limit !== undefined ? (credit_limit ? safeInt(credit_limit) : null) : existing.credit_limit,
    billing_day !== undefined ? safeInt(billing_day, existing.billing_day) : existing.billing_day,
    due_day !== undefined ? safeInt(due_day, existing.due_day) : existing.due_day,
    wallet_id !== undefined ? (wallet_id || null) : existing.wallet_id,
    note !== undefined ? (note || null) : existing.note,
    req.params.id
  );
  res.json(successResponse(db.prepare('SELECT * FROM paylater_accounts WHERE id = ?').get(req.params.id), 'Akun PayLater diperbarui'));
});

// DELETE /api/paylater/accounts/:id — hapus dengan pembalikan seluruh pembelian
router.delete('/accounts/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM paylater_accounts WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Akun PayLater tidak ditemukan'));
    return;
  }

  const deleteTx = db.transaction(() => {
    const purchases = db.prepare('SELECT * FROM paylater_purchases WHERE account_id = ?').all(req.params.id) as any[];
    for (const purchase of purchases) {
      removePurchaseFinancials(purchase.id);
    }
    db.prepare('DELETE FROM paylater_purchases WHERE account_id = ?').run(req.params.id);
    db.prepare('DELETE FROM paylater_accounts WHERE id = ?').run(req.params.id);
  });

  try {
    deleteTx();
    res.json(successResponse(null, 'Akun PayLater dihapus'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

function removePurchaseFinancials(purchaseId: string): void {
  const purchase = db.prepare('SELECT * FROM paylater_purchases WHERE id = ?').get(purchaseId) as any;
  if (!purchase) return;
  const installments = db.prepare('SELECT * FROM paylater_installments WHERE purchase_id = ?').all(purchaseId) as any[];
  for (const inst of installments) {
    const obs = db.prepare('SELECT id FROM obligations WHERE source_type = ? AND source_id = ?').all('paylater', inst.id) as any[];
    for (const ob of obs) {
      deleteObligationWithReversal(ob.id);
    }
    if (inst.obligation_id) {
      const stillExists = db.prepare('SELECT id FROM obligations WHERE id = ?').get(inst.obligation_id);
      if (stillExists) deleteObligationWithReversal(inst.obligation_id);
    }
  }
  reverseTransaction(purchase.expense_tx_id);
  db.prepare('UPDATE paylater_purchases SET expense_tx_id = NULL WHERE id = ?').run(purchaseId);
}

// GET /api/paylater/installments
router.get('/installments', (req, res) => {
  const { account_id, status } = req.query;
  const clauses: string[] = [];
  const params: any[] = [];
  if (account_id) {
    clauses.push('i.account_id = ?');
    params.push(account_id);
  }
  if (status === 'overdue') {
    clauses.push("i.status != 'paid' AND i.due_date < date('now', 'localtime')");
  } else if (status) {
    clauses.push('i.status = ?');
    params.push(status);
  }
  const where = clauses.length > 0 ? 'WHERE ' + clauses.join(' AND ') : '';

  const rows = db.prepare(`
    SELECT i.*, p.title as purchase_title, p.tenor, p.date as purchase_date, a.provider, a.account_name,
      o.id as obligation_id, o.direction as obligation_direction, o.paid_amount as ob_paid_amount
    FROM paylater_installments i
    JOIN paylater_purchases p ON i.purchase_id = p.id
    JOIN paylater_accounts a ON i.account_id = a.id
    LEFT JOIN obligations o ON o.id = i.obligation_id
    ${where}
    ORDER BY i.due_date ASC, i.installment_no ASC
  `).all(...params);

  res.json(successResponse(rows));
});

// GET /api/paylater/purchases — list purchases
router.get('/purchases', (_req, res) => {
  const rows = db.prepare(`
    SELECT p.*, a.provider, a.account_name, w.name as wallet_name,
      COALESCE((SELECT SUM(i.paid_amount) FROM paylater_installments i WHERE i.purchase_id = p.id), 0) as paid_total
    FROM paylater_purchases p
    JOIN paylater_accounts a ON a.id = p.account_id
    LEFT JOIN wallets w ON w.id = p.wallet_id
    ORDER BY p.date DESC, p.created_at DESC
  `).all();
  res.json(successResponse(rows));
});

// POST /api/paylater/purchases — Create purchase & auto-generate installment schedule + obligations
router.post('/purchases', (req, res) => {
  const { account_id, title, principal_amount, interest_amount, tenor, date, wallet_id, note } = req.body;
  if (!account_id || !title || !principal_amount) {
    res.status(400).json(errorResponse('account_id, title, and principal_amount are required'));
    return;
  }

  const account = db.prepare('SELECT * FROM paylater_accounts WHERE id = ?').get(account_id) as any;
  if (!account) {
    res.status(404).json(errorResponse('Akun PayLater tidak ditemukan'));
    return;
  }

  const principal = safeInt(principal_amount);
  if (principal <= 0) {
    res.status(400).json(errorResponse('Nominal pokok harus lebih besar dari nol'));
    return;
  }
  const interest = Math.max(0, safeInt(interest_amount, 0));
  const total = principal + interest;
  const months = Math.max(1, safeInt(tenor, 1));
  const purchaseDate = date || new Date().toISOString().split('T')[0];
  const useWalletId = wallet_id || account.wallet_id || firstWalletId();

  const purchaseId = generateId();

  const createTx = db.transaction(() => {
    // Catat pembelian sebagai pengeluaran (tanpa mengurangi saldo dompet saat ini).
    // Pembayaran cicilan nanti mengurangi saldo dompet tanpa mencatat pengeluaran baru.
    let expenseTxId: string | null = null;
    if (useWalletId) {
      expenseTxId = createLedgerTransaction({
        date: purchaseDate,
        type: 'expense',
        amount: total,
        walletId: useWalletId,
        note: `Belanja PayLater: ${title} (${account.provider})`,
        flowKind: 'paylater_purchase',
        cashEffect: 0,
        sourceType: 'paylater',
        sourceId: purchaseId,
      });
    }

    db.prepare(`
      INSERT INTO paylater_purchases (id, account_id, title, principal_amount, interest_amount, total_amount, tenor, date, wallet_id, expense_tx_id, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(purchaseId, account_id, title, principal, interest, total, months, purchaseDate, useWalletId, expenseTxId, note || null);

    const basePrincipal = Math.floor(principal / months);
    const remPrincipal = principal - basePrincipal * months;
    const baseInterest = Math.floor(interest / months);
    const remInterest = interest - baseInterest * months;

    const start = new Date(purchaseDate);
    const dueDay = account.due_day || 15;

    for (let i = 1; i <= months; i++) {
      const due = new Date(start.getFullYear(), start.getMonth() + i, dueDay);
      const dueDateStr = due.toISOString().split('T')[0];
      const pPart = basePrincipal + (i === months ? remPrincipal : 0);
      const iPart = baseInterest + (i === months ? remInterest : 0);
      const dueTotal = pPart + iPart;

      const instId = generateId();
      const obId = generateId();

      db.prepare(`
        INSERT INTO paylater_installments (id, purchase_id, account_id, installment_no, principal_part, interest_part, total_due, paid_amount, due_date, status, obligation_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'unpaid', ?)
      `).run(instId, purchaseId, account_id, i, pPart, iPart, dueTotal, dueDateStr, obId);

      db.prepare(`
        INSERT INTO obligations (id, direction, source_type, source_id, counterparty, title, description, note, total_amount, paid_amount, date, due_date, status, wallet_id)
        VALUES (?, 'debt', 'paylater', ?, ?, ?, ?, ?, ?, 0, ?, ?, 'unpaid', ?)
      `).run(
        obId,
        instId,
        `${account.provider} (${account.account_name})`,
        `${title} (Cicilan ${i}/${months})`,
        interest > 0 ? `Pokok ${pPart} + Bunga/Biaya ${iPart}` : null,
        note || null,
        dueTotal,
        purchaseDate,
        dueDateStr,
        useWalletId
      );
    }
  });

  try {
    createTx();
    res.status(201).json(successResponse({ id: purchaseId }, 'Transaksi PayLater & jadwal cicilan dibuat'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// PUT /api/paylater/purchases/:id — Edit purchase
router.put('/purchases/:purchaseId', (req, res) => {
  const purchase = db.prepare('SELECT * FROM paylater_purchases WHERE id = ?').get(req.params.purchaseId) as any;
  if (!purchase) {
    res.status(404).json(errorResponse('Pembelian PayLater tidak ditemukan'));
    return;
  }
  const { title, note, date, principal_amount, interest_amount, tenor, wallet_id } = req.body;

  const hasPayments = db.prepare(`
    SELECT COUNT(*) as cnt FROM obligation_payments p
    JOIN obligations o ON o.id = p.obligation_id
    JOIN paylater_installments i ON i.id = o.source_id
    WHERE o.source_type = 'paylater' AND i.purchase_id = ?
  `).get(purchase.id) as { cnt: number };

  const changingFinancials = principal_amount !== undefined || interest_amount !== undefined || tenor !== undefined || wallet_id !== undefined;
  if (hasPayments.cnt > 0 && changingFinancials) {
    res.status(400).json(errorResponse('Nominal/tenor tidak dapat diubah karena sudah ada cicilan dibayar. Hapus pembayaran terlebih dahulu.'));
    return;
  }

  const updateTx = db.transaction(() => {
    if (changingFinancials && hasPayments.cnt === 0) {
      // Bangun ulang jadwal cicilan
      removePurchaseFinancials(purchase.id);
      db.prepare('DELETE FROM paylater_installments WHERE purchase_id = ?').run(purchase.id);

      const account = db.prepare('SELECT * FROM paylater_accounts WHERE id = ?').get(purchase.account_id) as any;
      const newTitle = title !== undefined && String(title).trim() ? String(title).trim() : purchase.title;
      const principal = principal_amount !== undefined ? safeInt(principal_amount) : purchase.principal_amount;
      const interest = interest_amount !== undefined ? Math.max(0, safeInt(interest_amount, 0)) : purchase.interest_amount;
      const months = tenor !== undefined ? Math.max(1, safeInt(tenor, 1)) : purchase.tenor;
      const newDate = date || purchase.date;
      const newWallet = wallet_id !== undefined ? (wallet_id || null) : (purchase.wallet_id || account?.wallet_id || firstWalletId());
      const newNote = note !== undefined ? (note || null) : purchase.note;
      const total = principal + interest;

      let expenseTxId: string | null = null;
      if (newWallet) {
        expenseTxId = createLedgerTransaction({
          date: newDate,
          type: 'expense',
          amount: total,
          walletId: newWallet,
          note: `Belanja PayLater: ${newTitle} (${account?.provider || 'PayLater'})`,
          flowKind: 'paylater_purchase',
          cashEffect: 0,
          sourceType: 'paylater',
          sourceId: purchase.id,
        });
      }

      db.prepare(`
        UPDATE paylater_purchases
        SET title = ?, principal_amount = ?, interest_amount = ?, total_amount = ?, tenor = ?, date = ?, wallet_id = ?, expense_tx_id = ?, note = ?
        WHERE id = ?
      `).run(newTitle, principal, interest, total, months, newDate, newWallet, expenseTxId, newNote, purchase.id);

      const basePrincipal = Math.floor(principal / months);
      const remPrincipal = principal - basePrincipal * months;
      const baseInterest = Math.floor(interest / months);
      const remInterest = interest - baseInterest * months;
      const start = new Date(newDate);
      const dueDay = account?.due_day || 15;

      for (let i = 1; i <= months; i++) {
        const due = new Date(start.getFullYear(), start.getMonth() + i, dueDay);
        const dueDateStr = due.toISOString().split('T')[0];
        const pPart = basePrincipal + (i === months ? remPrincipal : 0);
        const iPart = baseInterest + (i === months ? remInterest : 0);
        const dueTotal = pPart + iPart;
        const instId = generateId();
        const obId = generateId();
        db.prepare(`
          INSERT INTO paylater_installments (id, purchase_id, account_id, installment_no, principal_part, interest_part, total_due, paid_amount, due_date, status, obligation_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'unpaid', ?)
        `).run(instId, purchase.id, purchase.account_id, i, pPart, iPart, dueTotal, dueDateStr, obId);
        db.prepare(`
          INSERT INTO obligations (id, direction, source_type, source_id, counterparty, title, description, note, total_amount, paid_amount, date, due_date, status, wallet_id)
          VALUES (?, 'debt', 'paylater', ?, ?, ?, ?, ?, ?, 0, ?, ?, 'unpaid', ?)
        `).run(
          obId,
          instId,
          `${account?.provider || 'PayLater'} (${account?.account_name || ''})`,
          `${newTitle} (Cicilan ${i}/${months})`,
          interest > 0 ? `Pokok ${pPart} + Bunga/Biaya ${iPart}` : null,
          newNote,
          dueTotal,
          newDate,
          dueDateStr,
          newWallet
        );
      }
    } else {
      db.prepare('UPDATE paylater_purchases SET title = COALESCE(?, title), note = ?, date = COALESCE(?, date) WHERE id = ?')
        .run(title && String(title).trim() ? String(title).trim() : null, note !== undefined ? (note || null) : purchase.note, date || null, purchase.id);
    }
  });

  try {
    updateTx();
    res.json(successResponse({ id: purchase.id }, 'Pembelian PayLater diperbarui'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

// DELETE /api/paylater/purchases/:id — Hapus dengan pembalikan
router.delete('/purchases/:purchaseId', (req, res) => {
  const purchase = db.prepare('SELECT id FROM paylater_purchases WHERE id = ?').get(req.params.purchaseId);
  if (!purchase) {
    res.status(404).json(errorResponse('Pembelian PayLater tidak ditemukan'));
    return;
  }

  const deleteTx = db.transaction(() => {
    removePurchaseFinancials(req.params.purchaseId);
    db.prepare('DELETE FROM paylater_purchases WHERE id = ?').run(req.params.purchaseId);
  });

  try {
    deleteTx();
    res.json(successResponse(null, 'Pembelian PayLater dihapus dan pencatatan terkait dibalik'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

export default router;
