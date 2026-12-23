import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, validateLogoSizeAndFormat } from '../utils/helpers.js';

const router = Router();

// GET /api/banks — List all banks with wallet count and total balance
router.get('/', (_req, res) => {
  const banks = db.prepare(`
    SELECT 
      b.id, b.name, b.icon, b.logo_path, b.deposit_enabled, b.created_at, b.updated_at,
      COUNT(w.id) as wallet_count,
      COALESCE(SUM(w.balance), 0) as total_balance
    FROM banks b
    LEFT JOIN wallets w ON w.bank_id = b.id
    GROUP BY b.id
    HAVING COUNT(w.id) > 0
    ORDER BY b.name ASC
  `).all();

  res.json(successResponse(banks));
});

// POST /api/banks — Create a new bank
router.post('/', (req, res) => {
  const { name, icon, logo_path } = req.body;

  if (!name || !String(name).trim()) {
    res.status(400).json(errorResponse('Nama bank wajib diisi'));
    return;
  }

  const trimmedName = String(name).trim();
  const existing = db.prepare('SELECT id FROM banks WHERE LOWER(name) = LOWER(?)').get(trimmedName);
  if (existing) {
    res.status(409).json(errorResponse('Bank dengan nama tersebut sudah terdaftar'));
    return;
  }

  const logoValidation = validateLogoSizeAndFormat(logo_path);
  if (!logoValidation.isValid) {
    res.status(400).json(errorResponse(logoValidation.error || 'Invalid logo'));
    return;
  }

  const id = generateId();
  db.prepare(`
    INSERT INTO banks (id, name, icon, logo_path)
    VALUES (?, ?, ?, ?)
  `).run(id, trimmedName, icon || 'account_balance', logo_path || null);

  const bank = db.prepare('SELECT * FROM banks WHERE id = ?').get(id);
  res.status(201).json(successResponse(bank, 'Bank created'));
});

// PUT /api/banks/:id — Update bank
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM banks WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json(errorResponse('Bank not found'));
    return;
  }

  const { name, icon, logo_path, deposit_enabled } = req.body;
  const logoValidation = validateLogoSizeAndFormat(logo_path);
  if (!logoValidation.isValid) {
    res.status(400).json(errorResponse(logoValidation.error || 'Invalid logo'));
    return;
  }

  db.prepare(`
    UPDATE banks
    SET name = COALESCE(?, name),
        icon = COALESCE(?, icon),
        logo_path = COALESCE(?, logo_path),
        deposit_enabled = COALESCE(?, deposit_enabled),
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    name ? String(name).trim() : null,
    icon,
    logo_path,
    deposit_enabled === undefined ? null : (deposit_enabled ? 1 : 0),
    req.params.id
  );

  const bank = db.prepare('SELECT * FROM banks WHERE id = ?').get(req.params.id);
  res.json(successResponse(bank, 'Bank updated'));
});

// DELETE /api/banks/:id — Delete bank (only if it has no wallets)
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM banks WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json(errorResponse('Bank not found'));
    return;
  }

  const walletCount = db.prepare('SELECT COUNT(*) as count FROM wallets WHERE bank_id = ?').get(req.params.id) as { count: number };
  if (walletCount.count > 0) {
    res.status(400).json(errorResponse('Bank tidak dapat dihapus karena masih memiliki dompet'));
    return;
  }

  db.prepare('DELETE FROM banks WHERE id = ?').run(req.params.id);
  res.json(successResponse(null, 'Bank deleted'));
});

export default router;
