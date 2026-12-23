import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt, validateLogoSizeAndFormat } from '../utils/helpers.js';

const router = Router();

// GET /api/wallets — List all wallets with bank info
router.get('/', (_req, res) => {
  const wallets = db.prepare(`
    SELECT 
      w.id, w.bank_id, w.name, w.description, w.icon, w.logo_path, w.cluster, w.balance, w.created_at, w.updated_at,
      b.name as bank_name, b.icon as bank_icon, b.logo_path as bank_logo_path
    FROM wallets w
    LEFT JOIN banks b ON w.bank_id = b.id
    ORDER BY 
      COALESCE(b.name, w.name) ASC,
      CASE w.cluster WHEN 'liquid' THEN 1 WHEN 'savings' THEN 2 WHEN 'investment' THEN 3 END,
      w.name ASC
  `).all();

  // Compute totals per cluster
  const totals = db.prepare(`
    SELECT cluster, SUM(balance) as total
    FROM wallets
    GROUP BY cluster
  `).all() as { cluster: string; total: number }[];

  const walletTotal = wallets.reduce((sum: number, w: any) => sum + w.balance, 0);
  // Pokok deposito aktif adalah bagian dari total aset (dana berpindah dari dompet ke kantong deposito).
  const depositRow = db.prepare(
    `SELECT COALESCE(SUM(principal), 0) as total FROM deposits WHERE status IN ('active', 'matured')`
  ).get() as { total: number };
  const depositsPrincipal = depositRow?.total || 0;

  res.json(successResponse({
    wallets,
    totals: Object.fromEntries(totals.map(t => [t.cluster, t.total])),
    depositsPrincipal,
    totalBalance: walletTotal + depositsPrincipal,
  }));
});

// GET /api/wallets/:id — Get wallet detail
router.get('/:id', (req, res) => {
  const wallet = db.prepare(`
    SELECT 
      w.*,
      b.name as bank_name, b.icon as bank_icon, b.logo_path as bank_logo_path
    FROM wallets w
    LEFT JOIN banks b ON w.bank_id = b.id
    WHERE w.id = ?
  `).get(req.params.id);
  if (!wallet) {
    res.status(404).json(errorResponse('Wallet not found'));
    return;
  }
  res.json(successResponse(wallet));
});

// POST /api/wallets — Create wallet
router.post('/', (req, res) => {
  const { bank_id, bank_name, name, description, icon, logo_path, cluster, balance } = req.body;

  if (!name || !cluster) {
    res.status(400).json(errorResponse('Name and cluster are required'));
    return;
  }

  if (!['liquid', 'savings', 'investment'].includes(cluster)) {
    res.status(400).json(errorResponse('Cluster must be liquid, savings, or investment'));
    return;
  }

  // Validate logo size & format
  const logoValidation = validateLogoSizeAndFormat(logo_path);
  if (!logoValidation.isValid) {
    res.status(400).json(errorResponse(logoValidation.error || 'Invalid logo'));
    return;
  }

  const id = generateId();
  const initialBalance = safeInt(balance) || 0;

  // Use a database transaction for atomicity
  const createWalletTx = db.transaction(() => {
    let resolvedBankId = bank_id || null;

    if (!resolvedBankId && bank_name && String(bank_name).trim()) {
      const trimmedBankName = String(bank_name).trim();
      const existingBank = db.prepare('SELECT id FROM banks WHERE LOWER(name) = LOWER(?)').get(trimmedBankName) as { id: string } | undefined;
      if (existingBank) {
        resolvedBankId = existingBank.id;
      } else {
        resolvedBankId = generateId();
        db.prepare(`
          INSERT INTO banks (id, name, icon, logo_path)
          VALUES (?, ?, ?, ?)
        `).run(resolvedBankId, trimmedBankName, icon || 'account_balance', logo_path || null);
      }
    }

    let resolvedLogoPath = logo_path || null;
    let resolvedIcon = icon || 'account_balance_wallet';
    if (resolvedBankId && !resolvedLogoPath) {
      const bankInfo = db.prepare('SELECT logo_path, icon FROM banks WHERE id = ?').get(resolvedBankId) as { logo_path: string | null; icon: string } | undefined;
      if (bankInfo) {
        if (bankInfo.logo_path) resolvedLogoPath = bankInfo.logo_path;
        if (!icon && bankInfo.icon) resolvedIcon = bankInfo.icon;
      }
    }

    db.prepare(`
      INSERT INTO wallets (id, bank_id, name, description, icon, logo_path, cluster, balance)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, resolvedBankId, name, description || null, resolvedIcon, resolvedLogoPath, cluster, initialBalance);

    // If wallet has an initial balance, create an "opening balance" income transaction
    // so that recalculateWalletBalance (which computes from transactions) stays correct.
    if (initialBalance > 0) {
      const txId = generateId();
      const today = new Date().toISOString().split('T')[0];
      db.prepare(`
        INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, to_wallet_id, note)
        VALUES (?, ?, 'income', ?, NULL, ?, NULL, ?)
      `).run(txId, today, initialBalance, id, 'Saldo awal');
    }
  });

  createWalletTx();

  const wallet = db.prepare(`
    SELECT w.*, b.name as bank_name, b.icon as bank_icon, b.logo_path as bank_logo_path
    FROM wallets w
    LEFT JOIN banks b ON w.bank_id = b.id
    WHERE w.id = ?
  `).get(id);
  res.status(201).json(successResponse(wallet, 'Wallet created'));
});

// PUT /api/wallets/:id — Update wallet
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM wallets WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json(errorResponse('Wallet not found'));
    return;
  }

  const { bank_id, name, description, icon, logo_path, cluster } = req.body;

  // Validate logo size & format
  const logoValidation = validateLogoSizeAndFormat(logo_path);
  if (!logoValidation.isValid) {
    res.status(400).json(errorResponse(logoValidation.error || 'Invalid logo'));
    return;
  }

  db.prepare(`
    UPDATE wallets 
    SET bank_id = COALESCE(?, bank_id),
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        icon = COALESCE(?, icon),
        logo_path = COALESCE(?, logo_path),
        cluster = COALESCE(?, cluster),
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(bank_id ?? null, name, description ?? null, icon, logo_path, cluster, req.params.id);

  const wallet = db.prepare(`
    SELECT w.*, b.name as bank_name, b.icon as bank_icon, b.logo_path as bank_logo_path
    FROM wallets w
    LEFT JOIN banks b ON w.bank_id = b.id
    WHERE w.id = ?
  `).get(req.params.id);
  res.json(successResponse(wallet, 'Wallet updated'));
});

// DELETE /api/wallets/:id — Delete wallet
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM wallets WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json(errorResponse('Wallet not found'));
    return;
  }

  // Check if wallet has transactions
  const txCount = db.prepare(
    'SELECT COUNT(*) as count FROM transactions WHERE wallet_id = ? OR to_wallet_id = ?'
  ).get(req.params.id, req.params.id) as { count: number };

  if (txCount.count > 0) {
    res.status(409).json(errorResponse(
      `Cannot delete wallet with ${txCount.count} linked transactions. Delete transactions first.`
    ));
    return;
  }

  const depositCount = db.prepare(
    `SELECT COUNT(*) as count FROM deposits WHERE source_wallet_id = ? OR destination_wallet_id = ?`
  ).get(req.params.id, req.params.id) as { count: number };
  if (depositCount.count > 0) {
    res.status(409).json(errorResponse(
      'Dompet ini dipakai oleh data deposito. Hapus atau selesaikan deposito terkait terlebih dahulu.'
    ));
    return;
  }

  // Cegah referensi menggantung dari fitur lain yang tidak punya transaksi di dompet ini.
  const refTables: { table: string; column: string; label: string }[] = [
    { table: 'obligations', column: 'wallet_id', label: 'utang/piutang' },
    { table: 'split_bills', column: 'wallet_id', label: 'patungan' },
    { table: 'paylater_accounts', column: 'wallet_id', label: 'PayLater' },
    { table: 'paylater_purchases', column: 'wallet_id', label: 'PayLater' },
    { table: 'subscriptions', column: 'wallet_id', label: 'langganan' },
    { table: 'budgets', column: 'wallet_id', label: 'anggaran' },
    { table: 'savings_deposits', column: 'wallet_id', label: 'tabungan' },
    { table: 'stock_trades', column: 'wallet_id', label: 'investasi' },
  ];
  for (const ref of refTables) {
    const row = db.prepare(`SELECT COUNT(*) as count FROM ${ref.table} WHERE ${ref.column} = ?`).get(req.params.id) as { count: number };
    if (row.count > 0) {
      res.status(409).json(errorResponse(
        `Dompet ini masih dipakai oleh data ${ref.label}. Hapus atau pindahkan data terkait terlebih dahulu.`
      ));
      return;
    }
  }

  db.prepare('DELETE FROM wallets WHERE id = ?').run(req.params.id);
  res.json(successResponse(null, 'Wallet deleted'));
});

export default router;
