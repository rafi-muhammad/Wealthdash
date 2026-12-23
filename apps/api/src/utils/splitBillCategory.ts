import db from '../db/connection.js';

/**
 * Cari id kategori pengeluaran berdasarkan nama yang dipilih di form patungan.
 * Cocok persis dulu (tanpa beda huruf besar/kecil), lalu cocok awalan jika hanya satu kandidat.
 * Mengembalikan null jika tidak ada kategori yang cocok.
 */
export function findExpenseCategoryId(categoryName?: string | null): string | null {
  const name = String(categoryName || '').trim();
  if (!name) return null;

  const exact = db.prepare(
    `SELECT id FROM categories WHERE type = 'expense' AND LOWER(name) = LOWER(?)`
  ).get(name) as { id: string } | undefined;
  if (exact) return exact.id;

  const prefix = db.prepare(
    `SELECT id FROM categories WHERE type = 'expense' AND substr(LOWER(name), 1, ?) = LOWER(?)`
  ).all(name.length, name) as { id: string }[];
  if (prefix.length === 1) return prefix[0].id;

  return null;
}
