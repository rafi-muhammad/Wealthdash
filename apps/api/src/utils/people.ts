import { randomUUID } from 'crypto';
import type { Database } from 'better-sqlite3';

/**
 * Simpan nama orang agar bisa dipilih lagi di form berikutnya.
 * Nama "Saya" dan nama kosong tidak disimpan.
 */
export function rememberPerson(db: Database, name: unknown): void {
  const trimmed = String(name ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'saya') return;
  try {
    db.prepare('INSERT OR IGNORE INTO people (id, name) VALUES (?, ?)').run(randomUUID(), trimmed);
  } catch {
    // Abaikan kegagalan pencatatan nama agar alur utama tetap jalan.
  }
}
