import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt, currentPeriod, recalculateWalletBalance } from '../utils/helpers.js';

const router = Router();

/** Transaksi yang terikat ke fitur lain (kewajiban, PayLater, patungan, langganan, anggaran). */
function isSystemTransaction(tx: any): boolean {
  if (tx.source_type || tx.flow_kind) return true;
  const linkedBudget = db.prepare('SELECT id FROM budgets WHERE linked_transaction_id = ? LIMIT 1').get(tx.id);
  return !!linkedBudget;
}


// GET /api/transactions — List with filters & pagination
router.get('/', (req, res) => {
  const { type, category_id, wallet_id, date_from, date_to, period, source_type, include_internal, page, limit: rawLimit } = req.query;
  const pageNum = safeInt(page, 1);
  const limitNum = safeInt(rawLimit, 20);
  const offset = (pageNum - 1) * limitNum;

  let whereClauses: string[] = [];
  let params: any[] = [];

  // Transaksi internal piutang (pemberian/penerimaan piutang, termasuk patungan orang lain)
  // tidak ditampilkan di riwayat transaksi murni; saldo dompet tetap menghitungnya.
  if (include_internal !== '1' && include_internal !== 'true') {
    whereClauses.push("COALESCE(t.flow_kind, '') NOT IN ('receivable_origin', 'receivable_payment')");
  }

  if (type) {
    whereClauses.push('t.type = ?');
    params.push(type);
  }
  if (source_type) {
    whereClauses.push('t.source_type = ?');
    params.push(source_type);
  }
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
  }

  const whereSQL = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

  const totalRow = db.prepare(`SELECT COUNT(*) as count FROM transactions t ${whereSQL}`).get(...params) as { count: number };

  const transactions = db.prepare(`
    SELECT t.*, 
      c.name as category_name, c.icon as category_icon, c.logo_path as category_logo_path,
      w.name as wallet_name,
      wb.name as wallet_bank_name,
      tw.name as to_wallet_name,
      twb.name as to_wallet_bank_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN banks wb ON w.bank_id = wb.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    LEFT JOIN banks twb ON tw.bank_id = twb.id
    ${whereSQL}
    ORDER BY t.date DESC, t.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limitNum, offset);

  res.json(successResponse({
    transactions,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: totalRow.count,
      totalPages: Math.ceil(totalRow.count / limitNum),
    }
  }));
});

// GET /api/transactions/recent — 5 most recent for Dashboard
router.get('/recent', (_req, res) => {
  const transactions = db.prepare(`
    SELECT t.*, 
      c.name as category_name, c.icon as category_icon, c.logo_path as category_logo_path,
      w.name as wallet_name,
      wb.name as wallet_bank_name,
      tw.name as to_wallet_name,
      twb.name as to_wallet_bank_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN banks wb ON w.bank_id = wb.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    LEFT JOIN banks twb ON tw.bank_id = twb.id
    WHERE COALESCE(t.flow_kind, '') NOT IN ('receivable_origin', 'receivable_payment')
    ORDER BY t.date DESC, t.created_at DESC
    LIMIT 5
  `).all();

  res.json(successResponse(transactions));
});

// POST /api/transactions — Create transaction
router.post('/', (req, res) => {
  const { date, type, amount, category_id, wallet_id, to_wallet_id, note, fee } = req.body;

  if (!date || !type || !amount || !wallet_id) {
    res.status(400).json(errorResponse('date, type, amount, and wallet_id are required'));
    return;
  }

  if (!['income', 'expense', 'transfer'].includes(type)) {
    res.status(400).json(errorResponse('type must be income, expense, or transfer'));
    return;
  }

  if (type === 'transfer' && !to_wallet_id) {
    res.status(400).json(errorResponse('to_wallet_id is required for transfer'));
    return;
  }

  if (type === 'transfer' && wallet_id === to_wallet_id) {
    res.status(400).json(errorResponse('Cannot transfer to the same wallet'));
    return;
  }

  // Validate wallet exists and has sufficient balance for expense/transfer
  const wallet = db.prepare('SELECT id, balance FROM wallets WHERE id = ?').get(wallet_id) as any;
  if (!wallet) {
    res.status(404).json(errorResponse('Source wallet not found'));
    return;
  }

  const parsedAmount = safeInt(amount);
  const parsedFee = type === 'transfer' ? Math.max(0, safeInt(fee, 0)) : 0;
  const totalDeduction = parsedAmount + parsedFee;

  if (parsedAmount <= 0) {
    res.status(400).json(errorResponse('Jumlah transaksi harus lebih besar dari nol'));
    return;
  }

  if ((type === 'transfer' || type === 'expense') && wallet.balance < totalDeduction) {
    res.status(400).json(errorResponse('Saldo dompet tidak mencukupi'));
    return;
  }

  if (to_wallet_id) {
    const toWallet = db.prepare('SELECT id FROM wallets WHERE id = ?').get(to_wallet_id);
    if (!toWallet) {
      res.status(404).json(errorResponse('Destination wallet not found'));
      return;
    }
  }

  const id = generateId();
  const transferGroupId = type === 'transfer' ? generateId() : null;

  // Use a transaction (database transaction) to ensure atomicity
  const insertTx = db.transaction(() => {
    db.prepare(`
      INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, to_wallet_id, transfer_group_id, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, date, type, parsedAmount, category_id || null, wallet_id, to_wallet_id || null, transferGroupId, note || null);

    // If transfer has an admin fee, record it as a separate expense on source wallet
    if (type === 'transfer' && parsedFee > 0) {
      const feeId = generateId();
      const feeNote = note ? `Biaya admin transfer (${note})` : 'Biaya admin transfer';
      db.prepare(`
        INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, to_wallet_id, transfer_group_id, note)
        VALUES (?, ?, 'expense', ?, NULL, ?, NULL, ?, ?)
      `).run(feeId, date, parsedFee, wallet_id, transferGroupId, feeNote);
    }

    // Recalculate affected wallet(s)
    recalculateWalletBalance(wallet_id);
    if (to_wallet_id) {
      recalculateWalletBalance(to_wallet_id);
    }
  });

  insertTx();

  const transaction = db.prepare(`
    SELECT t.*, c.name as category_name, c.icon as category_icon, c.logo_path as category_logo_path, w.name as wallet_name, tw.name as to_wallet_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    WHERE t.id = ?
  `).get(id);

  res.status(201).json(successResponse(transaction, 'Transaction created'));
});

// PUT /api/transactions/:id — Update transaction
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Transaction not found'));
    return;
  }
  if (isSystemTransaction(existing)) {
    res.status(400).json(errorResponse('Transaksi ini dibuat otomatis oleh fitur lain. Ubah atau hapus melalui menu sumbernya.'));
    return;
  }

  const { date, type, amount, category_id, wallet_id, to_wallet_id, note } = req.body;

  const newType = type || existing.type;
  const newAmount = amount ? safeInt(amount) : existing.amount;
  const newWalletId = wallet_id || existing.wallet_id;

  if (newType === 'expense' || newType === 'transfer') {
    const wallet = db.prepare('SELECT id, balance FROM wallets WHERE id = ?').get(newWalletId) as any;
    if (!wallet) {
      res.status(404).json(errorResponse('Source wallet not found'));
      return;
    }
    
    // Calculate effective balance if the old transaction were reverted
    let availableBalance = wallet.balance;
    if (newWalletId === existing.wallet_id) {
      if (existing.type === 'expense' || existing.type === 'transfer') {
        availableBalance += existing.amount;
      } else if (existing.type === 'income') {
        availableBalance -= existing.amount;
      }
    }

    if (availableBalance < newAmount) {
      res.status(400).json(errorResponse('Saldo dompet tidak mencukupi'));
      return;
    }
  }

  const updateTx = db.transaction(() => {
    db.prepare(`
      UPDATE transactions
      SET date = COALESCE(?, date),
          type = COALESCE(?, type),
          amount = COALESCE(?, amount),
          category_id = COALESCE(?, category_id),
          wallet_id = COALESCE(?, wallet_id),
          to_wallet_id = ?,
          note = ?
      WHERE id = ?
    `).run(
      date, type, amount ? safeInt(amount) : null, category_id,
      wallet_id, to_wallet_id ?? existing.to_wallet_id, note ?? existing.note,
      req.params.id
    );

    // Recalculate ALL affected wallets (old and new)
    const affectedWallets = new Set<string>();
    affectedWallets.add(existing.wallet_id);
    if (existing.to_wallet_id) affectedWallets.add(existing.to_wallet_id);
    if (wallet_id) affectedWallets.add(wallet_id);
    if (to_wallet_id) affectedWallets.add(to_wallet_id);

    for (const wId of affectedWallets) {
      recalculateWalletBalance(wId);
    }
  });

  updateTx();

  const updated = db.prepare(`
    SELECT t.*, c.name as category_name, c.icon as category_icon, c.logo_path as category_logo_path, w.name as wallet_name, tw.name as to_wallet_name
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    WHERE t.id = ?
  `).get(req.params.id);

  res.json(successResponse(updated, 'Transaction updated'));
});

// DELETE /api/transactions/:id — Delete transaction
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Transaction not found'));
    return;
  }
  if (isSystemTransaction(existing)) {
    res.status(400).json(errorResponse('Transaksi ini dibuat otomatis oleh fitur lain. Ubah atau hapus melalui menu sumbernya.'));
    return;
  }

  const deleteTx = db.transaction(() => {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(req.params.id);

    recalculateWalletBalance(existing.wallet_id);
    if (existing.to_wallet_id) {
      recalculateWalletBalance(existing.to_wallet_id);
    }
  });

  deleteTx();
  res.json(successResponse(null, 'Transaction deleted'));
});

export default router;
