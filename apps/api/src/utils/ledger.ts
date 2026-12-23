import db from '../db/connection.js';
import { generateId, recalculateWalletBalance } from './helpers.js';

/**
 * Hapus transaksi dan hitung ulang saldo dompet yang terdampak.
 * Dipakai untuk membalik (reverse) pencatatan saat data sumber dihapus/dibatalkan.
 */
export function reverseTransaction(txId: string | null | undefined): void {
  if (!txId) return;
  const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as any;
  if (!tx) return;
  db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
  recalculateWalletBalance(tx.wallet_id);
  if (tx.to_wallet_id) recalculateWalletBalance(tx.to_wallet_id);
}

/**
 * Validasi saldo dompet cukup untuk pengeluaran (tanpa memotong).
 */
export function assertWalletBalance(walletId: string, amount: number): void {
  const wallet = db.prepare('SELECT id, balance FROM wallets WHERE id = ?').get(walletId) as any;
  if (!wallet) throw new Error('Dompet tidak ditemukan');
  if (wallet.balance < amount) throw new Error('Saldo dompet tidak mencukupi');
}

/**
 * Buat transaksi expense/income yang terhubung ke sumber keuangan.
 */
export function createLedgerTransaction(params: {
  date: string;
  type: 'income' | 'expense';
  amount: number;
  walletId: string | null;
  note: string | null;
  categoryId?: string | null;
  flowKind?: string | null;
  cashEffect?: number;
  sourceType?: string | null;
  sourceId?: string | null;
  requireBalance?: boolean;
}): string | null {
  if (!params.walletId || params.amount <= 0) return null;
  if (params.type === 'expense' && params.cashEffect !== 0 && params.requireBalance !== false) {
    assertWalletBalance(params.walletId, params.amount);
  }
  const id = generateId();
  db.prepare(`
    INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, note, flow_kind, cash_effect, source_type, source_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.date,
    params.type,
    params.amount,
    params.categoryId || null,
    params.walletId,
    params.note || null,
    params.flowKind || null,
    params.cashEffect ?? 1,
    params.sourceType || null,
    params.sourceId || null
  );
  if ((params.cashEffect ?? 1) === 1) recalculateWalletBalance(params.walletId);
  return id;
}

/**
 * Hitung ulang paid_amount & status kewajiban dari riwayat pembayaran.
 * Sinkronkan juga ke cicilan PayLater atau anggota periode subscription terkait.
 */
export function recomputeObligation(obligationId: string): void {
  const ob = db.prepare('SELECT * FROM obligations WHERE id = ?').get(obligationId) as any;
  if (!ob) return;

  const row = db.prepare(
    'SELECT COALESCE(SUM(amount), 0) as paid FROM obligation_payments WHERE obligation_id = ?'
  ).get(obligationId) as { paid: number };
  const paid = Math.min(row.paid, ob.total_amount);
  const status = paid >= ob.total_amount ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

  db.prepare(`
    UPDATE obligations SET paid_amount = ?, status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?
  `).run(paid, status, obligationId);

  if (ob.source_type === 'paylater' && ob.source_id) {
    db.prepare('UPDATE paylater_installments SET paid_amount = ?, status = ? WHERE id = ?').run(paid, status, ob.source_id);
  } else if (ob.source_type === 'subscription' && ob.source_id) {
    db.prepare('UPDATE subscription_period_members SET paid_amount = ?, status = ? WHERE id = ?').run(paid, status, ob.source_id);
  }
}

/**
 * Hapus riwayat pembayaran + transaksi terkait, lalu hapus kewajiban.
 * Semua saldo dompet dihitung ulang (pembalikan pencatatan).
 */
export function deleteObligationWithReversal(obligationId: string): void {
  const ob = db.prepare('SELECT * FROM obligations WHERE id = ?').get(obligationId) as any;
  if (!ob) return;

  const payments = db.prepare('SELECT * FROM obligation_payments WHERE obligation_id = ?').all(obligationId) as any[];
  const handledTxIds = new Set<string>();
  for (const p of payments) {
    if (!p.transaction_id || handledTxIds.has(p.transaction_id)) continue;
    handledTxIds.add(p.transaction_id);

    // Satu transaksi bisa dipakai bersama oleh beberapa kewajiban (pembayaran batch per penerima).
    // Jika masih ada kewajiban lain yang memakai transaksi ini, kurangi nominalnya saja.
    const others = db.prepare(
      'SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as cnt FROM obligation_payments WHERE transaction_id = ? AND obligation_id != ?'
    ).get(p.transaction_id, obligationId) as { total: number; cnt: number };

    if (others.cnt > 0) {
      const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(p.transaction_id) as any;
      if (tx) {
        db.prepare('UPDATE transactions SET amount = ? WHERE id = ?').run(others.total, tx.id);
        recalculateWalletBalance(tx.wallet_id);
        if (tx.to_wallet_id) recalculateWalletBalance(tx.to_wallet_id);
      }
    } else {
      reverseTransaction(p.transaction_id);
    }
  }
  db.prepare('DELETE FROM obligation_payments WHERE obligation_id = ?').run(obligationId);
  reverseTransaction(ob.origin_tx_id);

  if (ob.source_type === 'split_bill') {
    db.prepare('UPDATE split_bill_participants SET obligation_id = NULL WHERE obligation_id = ?').run(obligationId);
  } else if (ob.source_type === 'paylater' && ob.source_id) {
    db.prepare('UPDATE paylater_installments SET obligation_id = NULL WHERE id = ?').run(ob.source_id);
  } else if (ob.source_type === 'subscription' && ob.source_id) {
    db.prepare('UPDATE subscription_period_members SET obligation_id = NULL WHERE id = ?').run(ob.source_id);
  }

  db.prepare('DELETE FROM obligations WHERE id = ?').run(obligationId);
}
