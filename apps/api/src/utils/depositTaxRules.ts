import { randomUUID } from 'crypto';
import type { Database } from 'better-sqlite3';

export interface TaxTier {
  min_days: number;
  max_days: number | null;
  rate_percent: number;
}

export interface DepositTaxRule {
  id: string;
  code: string;
  name: string;
  product_type: string;
  rate_percent: number;
  tiers: string | null;
  exemption_threshold: number;
  exemption_scope: string;
  law_reference: string | null;
  notes: string | null;
  effective_from: string | null;
  effective_to: string | null;
  is_active: number;
}

interface SeedRule {
  code: string;
  name: string;
  product_type: string;
  rate_percent: number;
  tiers?: TaxTier[];
  exemption_threshold: number;
  exemption_scope?: string;
  law_reference: string;
  notes: string;
  effective_from: string;
}

/**
 * Aturan pajak bawaan disimpan di database agar dapat diperbarui tanpa
 * mengubah kode perhitungan dan tanpa mengubah data deposito lama.
 * Sumber: PP 131 Tahun 2000, PP 123 Tahun 2015, PMK 212/PMK.03/2018,
 * PMK 136/PMK.03/2011, PP 22 Tahun 2024.
 */
export const DEFAULT_TAX_RULES: SeedRule[] = [
  {
    code: 'pph_final_20_conventional_rp',
    name: 'PPh Final Bunga Deposito Rupiah (20%)',
    product_type: 'conventional_rp',
    rate_percent: 20,
    exemption_threshold: 7500000,
    exemption_scope: 'aggregate',
    law_reference: 'PP 131 Tahun 2000 jo. PP 123 Tahun 2015 jo. PMK 212/PMK.03/2018',
    notes: 'PPh final 20% dari bunga bruto untuk Wajib Pajak dalam negeri dan BUT. Tidak dilakukan pemotongan bila jumlah deposito, tabungan, dan SBI tidak melebihi Rp7.500.000 dan bukan merupakan jumlah yang dipecah-pecah.',
    effective_from: '2001-01-01',
  },
  {
    code: 'pph_final_20_conventional_fx',
    name: 'PPh Final Bunga Deposito Valuta Asing (20%)',
    product_type: 'conventional_fx',
    rate_percent: 20,
    exemption_threshold: 7500000,
    exemption_scope: 'aggregate',
    law_reference: 'PP 131 Tahun 2000 jo. PP 123 Tahun 2015 jo. PMK 212/PMK.03/2018',
    notes: 'Tarif umum 20% dari bunga bruto. Ambang pengecualian Rp7.500.000 berlaku untuk jumlah deposito, tabungan, dan SBI yang tidak dipecah-pecah.',
    effective_from: '2001-01-01',
  },
  {
    code: 'pph_final_20_sharia',
    name: 'PPh Final Imbalan Deposito Syariah (20%)',
    product_type: 'sharia',
    rate_percent: 20,
    exemption_threshold: 7500000,
    exemption_scope: 'aggregate',
    law_reference: 'PP 131 Tahun 2000 jo. PP 123 Tahun 2015 jo. PMK 136/PMK.03/2011 jo. PMK 212/PMK.03/2018',
    notes: 'Imbalan/bagi hasil deposito syariah diperlakukan seperti bunga deposito. Tarif umum 20% dari imbalan bruto, dengan ambang pengecualian Rp7.500.000.',
    effective_from: '2011-04-01',
  },
  {
    code: 'pp_22_2024_dhe_sda_fx',
    name: 'PPh Final DHE SDA Valuta Asing (PP 22/2024)',
    product_type: 'dhe_sda_fx',
    rate_percent: 0,
    tiers: [
      { min_days: 0, max_days: 89, rate_percent: 10 },
      { min_days: 90, max_days: 179, rate_percent: 7.5 },
      { min_days: 180, max_days: 180, rate_percent: 2.5 },
      { min_days: 181, max_days: null, rate_percent: 0 },
    ],
    exemption_threshold: 0,
    law_reference: 'PP 22 Tahun 2024',
    notes: 'Tarif khusus untuk penempatan Devisa Hasil Ekspor Sumber Daya Alam (DHE SDA) dalam valuta asing sesuai tenor: 10% (1 s.d. <3 bulan), 7,5% (3 s.d. <6 bulan), 2,5% (6 bulan), 0% (>6 bulan).',
    effective_from: '2024-07-15',
  },
  {
    code: 'pp_22_2024_dhe_sda_rp',
    name: 'PPh Final DHE SDA Rupiah (PP 22/2024)',
    product_type: 'dhe_sda_rp',
    rate_percent: 0,
    tiers: [
      { min_days: 0, max_days: 89, rate_percent: 5 },
      { min_days: 90, max_days: 179, rate_percent: 2.5 },
      { min_days: 180, max_days: null, rate_percent: 0 },
    ],
    exemption_threshold: 0,
    law_reference: 'PP 22 Tahun 2024',
    notes: 'Tarif khusus untuk dana DHE SDA yang dikonversi ke rupiah: 5% (1 s.d. <3 bulan), 2,5% (3 s.d. <6 bulan), 0% (6 bulan atau lebih).',
    effective_from: '2024-07-15',
  },
];

export function seedDepositTaxRules(db: Database): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO deposit_tax_rules
      (id, code, name, product_type, rate_percent, tiers, exemption_threshold, exemption_scope, law_reference, notes, effective_from, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const rule of DEFAULT_TAX_RULES) {
    insert.run(
      randomUUID(),
      rule.code,
      rule.name,
      rule.product_type,
      rule.rate_percent,
      rule.tiers ? JSON.stringify(rule.tiers) : null,
      rule.exemption_threshold,
      rule.exemption_scope || 'aggregate',
      rule.law_reference,
      rule.notes,
      rule.effective_from
    );
  }
}
