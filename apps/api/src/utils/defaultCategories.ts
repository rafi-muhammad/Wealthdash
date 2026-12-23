import { randomUUID } from 'crypto';
import type { Database } from 'better-sqlite3';

export type SystemCategoryKey =
  | 'paylater'
  | 'debt_payment'
  | 'receivable_payment'
  | 'receivable_origin'
  | 'split_bill'
  | 'subscription'
  | 'deposit_interest'
  | 'deposit_principal';

interface DefaultCategoryDef {
  key: string;
  name: string;
  type: 'income' | 'expense';
  icon: string;
  sort_order: number;
  system?: boolean;
}

export const DEFAULT_CATEGORIES: DefaultCategoryDef[] = [
  { key: 'makan', name: 'Makanan & Minuman', type: 'expense', icon: 'restaurant', sort_order: 1 },
  { key: 'transport', name: 'Transportasi', type: 'expense', icon: 'directions_car', sort_order: 2 },
  { key: 'belanja', name: 'Belanja Bulanan', type: 'expense', icon: 'shopping_cart', sort_order: 3 },
  { key: 'utilitas', name: 'Utilitas & Tagihan', type: 'expense', icon: 'home', sort_order: 4 },
  { key: 'hiburan', name: 'Hiburan & Gaya Hidup', type: 'expense', icon: 'movie', sort_order: 5 },
  { key: 'kesehatan', name: 'Kesehatan', type: 'expense', icon: 'health_and_safety', sort_order: 6 },
  { key: 'pendidikan', name: 'Pendidikan', type: 'expense', icon: 'school', sort_order: 7 },
  { key: 'paylater', name: 'Cicilan & PayLater', type: 'expense', icon: 'credit_card', sort_order: 8, system: true },
  { key: 'debt_payment', name: 'Pembayaran Utang', type: 'expense', icon: 'handshake', sort_order: 9, system: true },
  { key: 'receivable_origin', name: 'Pemberian Piutang', type: 'expense', icon: 'request_quote', sort_order: 10, system: true },
  { key: 'split_bill', name: 'Patungan', type: 'expense', icon: 'groups', sort_order: 11, system: true },
  { key: 'subscription', name: 'Langganan', type: 'expense', icon: 'subscriptions', sort_order: 12, system: true },
  { key: 'gaji', name: 'Gaji', type: 'income', icon: 'work', sort_order: 1 },
  { key: 'bonus', name: 'Bonus & THR', type: 'income', icon: 'payments', sort_order: 2 },
  { key: 'freelance', name: 'Freelance', type: 'income', icon: 'computer', sort_order: 3 },
  { key: 'investasi', name: 'Hasil Investasi', type: 'income', icon: 'trending_up', sort_order: 4 },
  { key: 'receivable_payment', name: 'Penerimaan Piutang', type: 'income', icon: 'request_quote', sort_order: 5, system: true },
  { key: 'deposit_interest', name: 'Bunga Deposito', type: 'income', icon: 'savings', sort_order: 6, system: true },
  { key: 'deposit_principal', name: 'Pencairan Pokok Deposito', type: 'income', icon: 'account_balance', sort_order: 7, system: true },
];

const settingKeyFor = (key: string) => `default_category_${key}`;

function findByName(db: Database, def: DefaultCategoryDef): string | null {
  const row = db.prepare(
    'SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND type = ? LIMIT 1'
  ).get(def.name, def.type) as { id: string } | undefined;
  return row?.id || null;
}

/**
 * Ambil ID kategori sistem. Kategori boleh diubah nama/logo oleh pengguna;
 * pemetaan disimpan di settings sehingga perubahan tetap dipakai.
 */
export function getSystemCategoryId(db: Database, key: SystemCategoryKey): string {
  const def = DEFAULT_CATEGORIES.find(d => d.key === key);
  if (!def) throw new Error(`Kategori default tidak dikenal: ${key}`);

  const settingKey = settingKeyFor(key);
  const mapped = db.prepare('SELECT value FROM settings WHERE key = ?').get(settingKey) as { value: string } | undefined;
  if (mapped) {
    const existing = db.prepare('SELECT id FROM categories WHERE id = ?').get(mapped.value) as { id: string } | undefined;
    if (existing) return existing.id;
  }

  let id = findByName(db, def);
  if (!id) {
    id = randomUUID();
    db.prepare(`
      INSERT INTO categories (id, name, type, icon, sort_order, logo_path, budget)
      VALUES (?, ?, ?, ?, ?, NULL, NULL)
    `).run(id, def.name, def.type, def.icon, def.sort_order);
  }

  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(settingKey, id);
  return id;
}

/**
 * Tambahkan kategori bawaan ke database yang sudah ada tanpa mengubah
 * kategori milik pengguna. Dijalankan sekali (ditandai di settings).
 */
export function seedDefaultCategories(db: Database): void {
  const markerKey = 'default_categories_seeded_v1';
  const seeded = db.prepare('SELECT value FROM settings WHERE key = ?').get(markerKey) as { value: string } | undefined;

  if (!seeded) {
    for (const def of DEFAULT_CATEGORIES) {
      const existingId = findByName(db, def);
      let id = existingId;
      if (!id) {
        id = randomUUID();
        db.prepare(`
          INSERT INTO categories (id, name, type, icon, sort_order, logo_path, budget)
          VALUES (?, ?, ?, ?, ?, NULL, NULL)
        `).run(id, def.name, def.type, def.icon, def.sort_order);
      }
      const settingKey = settingKeyFor(def.key);
      const alreadyMapped = db.prepare('SELECT 1 FROM settings WHERE key = ?').get(settingKey);
      if (!alreadyMapped) {
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(settingKey, id);
      }
    }
    db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, 'true')
      ON CONFLICT(key) DO UPDATE SET value = 'true'
    `).run(markerKey);
  }

  // Kategori sistem selalu tersedia untuk transaksi otomatis.
  for (const def of DEFAULT_CATEGORIES.filter(d => d.system)) {
    getSystemCategoryId(db, def.key as SystemCategoryKey);
  }
}
