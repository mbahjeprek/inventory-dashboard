CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  nama TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 'superuser' sees/manages everything; 'estate' is locked to just their one estate's Gudang/BBM
-- pages (Nilam/KNS/WJA/Zamrud/Firus) so different estates' data never mix in one login.
-- Existing rows default to 'superuser' so accounts that predate this column keep full access.
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'superuser';
ALTER TABLE users ADD COLUMN IF NOT EXISTS estate TEXT;
-- Which inventory modules an estate account may open, comma separated from GUDANG, BBM, PUPUK,
-- KLINIK (e.g. an admin entry data "GUDANG,BBM,PUPUK" or "KLINIK"). NULL = every module.
ALTER TABLE users ADD COLUMN IF NOT EXISTS modules TEXT;
-- Checkbox access of an estate account (superusers have everything): `estates` = the estates it may
-- open, `perms` = permission keys like "gudang.view,gudang.input,master.obat" (see ALL_PERMS in
-- auth.ts). Accounts from before this carry over what they could do: their estate, and view +
-- input on their modules (edit/delete/koreksi were superuser-only). `estate`/`modules` are legacy.
ALTER TABLE users ADD COLUMN IF NOT EXISTS estates TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS perms TEXT;
UPDATE users SET estates = estate WHERE estates IS NULL AND estate IS NOT NULL;
-- Temporary full access: until this moment an estate account has every inventory permission
-- (MODULE_ACTIONS) in its own estates, on top of its ticked perms; afterwards it falls back to them.
ALTER TABLE users ADD COLUMN IF NOT EXISTS temp_full_until TIMESTAMPTZ;
-- Narrows temp_full_until to these modules (comma list, e.g. "bbm"); NULL / empty = all it holds.
ALTER TABLE users ADD COLUMN IF NOT EXISTS temp_full_modules TEXT;
-- Modul per estate: "ZAMRUD:bbm;NILAM:gudang,bbm" - in a listed estate only those modules apply (NULL = no limit).
ALTER TABLE users ADD COLUMN IF NOT EXISTS estate_modul TEXT;
UPDATE users SET perms = (
  SELECT string_agg(lower(trim(m)) || '.view,' || lower(trim(m)) || '.input', ',')
  FROM unnest(string_to_array(COALESCE(NULLIF(modules, ''), 'GUDANG,BBM,PUPUK,KLINIK'), ',')) m
) WHERE role = 'estate' AND perms IS NULL;

CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  kode TEXT UNIQUE NOT NULL,
  nama TEXT NOT NULL,
  satuan TEXT,
  buffer_stock INTEGER DEFAULT 0,
  keterangan TEXT,
  stock_tersedia INTEGER DEFAULT 0,
  stock_in INTEGER DEFAULT 0,
  stock_out INTEGER DEFAULT 0,
  stock_fisik INTEGER DEFAULT 0,
  selisih_stock INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tujuan TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK(type IN ('IN','OUT')),
  qty INTEGER NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  penerima TEXT DEFAULT '',
  is_correction INTEGER DEFAULT 0,
  mirror_source TEXT,
  mirror_id INTEGER
);

CREATE TABLE IF NOT EXISTS stock_in_log (
  id SERIAL PRIMARY KEY,
  item_id INTEGER REFERENCES items(id),
  kode TEXT,
  nama TEXT,
  tanggal_po TEXT,
  no_pr TEXT,
  po_in_akss TEXT,
  nama_vendor TEXT,
  qty INTEGER DEFAULT 0,
  satuan TEXT,
  tujuan TEXT,
  estate_raw TEXT,
  divisi TEXT,
  tanggal_terima TEXT,
  tanggal_terima_iso TEXT,
  keterangan TEXT
);

CREATE TABLE IF NOT EXISTS karyawan (
  id SERIAL PRIMARY KEY,
  nik TEXT UNIQUE NOT NULL,
  nama TEXT NOT NULL,
  status TEXT,
  estate TEXT,
  lokasi_kerja TEXT,
  nik_ktp TEXT
);

CREATE TABLE IF NOT EXISTS alat_berat (
  id SERIAL PRIMARY KEY,
  kode TEXT UNIQUE NOT NULL,
  jenis_unit TEXT,
  nama TEXT
);
-- Whose unit it is: AKSS (Nilam / Zamrud / Firus share their units), KNS or WJA. The BBM Kode Kendaraan picker of
-- a lokasi lists its own group's units; another group's unit can still be typed (borrowed) and is flagged.
ALTER TABLE alat_berat ADD COLUMN IF NOT EXISTS grup TEXT NOT NULL DEFAULT 'AKSS';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'alat_berat_grup_check') THEN
    ALTER TABLE alat_berat ADD CONSTRAINT alat_berat_grup_check CHECK (grup IN ('AKSS', 'KNS', 'WJA'));
  END IF;
END $$;

-- Per-warehouse stock for the non-Nilam gudang (KNS/WJA/ZAMRUD/FIRUS). Nilam's own stock lives
-- directly on `items` (it's the original/master warehouse); these gudang pick their item names
-- from that same master list via item_kode, but track their own buffer/stock quantities.
CREATE TABLE IF NOT EXISTS gudang_stock (
  id SERIAL PRIMARY KEY,
  gudang TEXT NOT NULL,
  item_kode TEXT NOT NULL REFERENCES items(kode),
  buffer_stock INTEGER DEFAULT 0,
  stock_tersedia INTEGER DEFAULT 0,
  UNIQUE(gudang, item_kode)
);

-- Stock In / Stock Out / Koreksi history for those gudang, entered through the same transaction
-- form as Nilam. Each row has already been applied to gudang_stock.stock_tersedia.
CREATE TABLE IF NOT EXISTS gudang_stock_tx (
  id SERIAL PRIMARY KEY,
  gudang TEXT NOT NULL,
  item_kode TEXT NOT NULL REFERENCES items(kode),
  type TEXT NOT NULL CHECK(type IN ('IN','OUT')),
  qty INTEGER NOT NULL,
  tujuan TEXT DEFAULT '',
  penerima TEXT DEFAULT '',
  note TEXT,
  is_correction INTEGER DEFAULT 0,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gudang_tx_item ON gudang_stock_tx(gudang, item_kode);

-- Transfer Gudang Nilam -> gudang estate lain: a Nilam Stok Keluar (transactions) whose tujuan is
-- KNS/WJA/Zamrud/Firus automatically books a Stok Masuk in that gudang. The receiving row points
-- back at it via transfer_from_id (transactions.id), so it follows that Stok Keluar on edit/delete
-- and cannot be changed on its own. The other gudang only supply their own estate.
ALTER TABLE gudang_stock_tx ADD COLUMN IF NOT EXISTS transfer_from_id INTEGER;

-- These gudang also hold goods counted in fractions (e.g. 2.5 KG of pestisida), so their stock and
-- movement qty are decimal, like pupuk_log. The app rounds stock to 3 decimals after every change.
-- Nilam (items/transactions) and Klinik stay whole numbers.
ALTER TABLE gudang_stock ALTER COLUMN stock_tersedia TYPE DOUBLE PRECISION;
ALTER TABLE gudang_stock ALTER COLUMN buffer_stock TYPE DOUBLE PRECISION;
ALTER TABLE gudang_stock_tx ALTER COLUMN qty TYPE DOUBLE PRECISION;
CREATE INDEX IF NOT EXISTS idx_gudang_tx_transfer ON gudang_stock_tx(transfer_from_id);

-- Medicines and medical supplies for the estate clinics, kept apart from the Gudang master barang.
CREATE TABLE IF NOT EXISTS obat (
  id SERIAL PRIMARY KEY,
  kode TEXT UNIQUE NOT NULL,
  nama TEXT NOT NULL,
  kategori TEXT DEFAULT '',
  jenis TEXT DEFAULT '',
  deskripsi TEXT DEFAULT '',
  satuan TEXT DEFAULT ''
);

-- Per-clinic stock (Klinik NILAM/KNS/WJA/ZAMRUD/FIRUS), same shape as gudang_stock plus an expiry
-- date. ON UPDATE CASCADE lets a kode be corrected in master obat without breaking the stock rows.
CREATE TABLE IF NOT EXISTS klinik_stock (
  id SERIAL PRIMARY KEY,
  klinik TEXT NOT NULL,
  obat_kode TEXT NOT NULL REFERENCES obat(kode) ON UPDATE CASCADE,
  buffer_stock INTEGER DEFAULT 0,
  stock_tersedia INTEGER DEFAULT 0,
  expired_date TEXT,
  catatan TEXT DEFAULT '',
  UNIQUE(klinik, obat_kode)
);

-- Stock In / Stock Out / Koreksi history per clinic, entered through the shared transaction form.
CREATE TABLE IF NOT EXISTS klinik_stock_tx (
  id SERIAL PRIMARY KEY,
  klinik TEXT NOT NULL,
  obat_kode TEXT NOT NULL REFERENCES obat(kode) ON UPDATE CASCADE,
  type TEXT NOT NULL CHECK(type IN ('IN','OUT')),
  qty INTEGER NOT NULL,
  tujuan TEXT DEFAULT '',
  penerima TEXT DEFAULT '',
  note TEXT,
  is_correction INTEGER DEFAULT 0,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_klinik_tx_item ON klinik_stock_tx(klinik, obat_kode);

-- One obat in one clinic can sit in several batches with their own expiry date. Stock In adds to
-- the batch of its expiry date ('' = no expiry, e.g. kasa/plester), Stock Out takes the batch that
-- expires first (FEFO) unless a batch is picked, Koreksi counts one batch. klinik_stock keeps the
-- totals: stock_tersedia = sum of the batches, expired_date = the nearest expiry still in stock.
-- klinik_stock_tx.alloc records which batches a movement touched ([{exp, qty}]) so an edit or
-- delete can put the stock back where it came from.
CREATE TABLE IF NOT EXISTS klinik_batch (
  id SERIAL PRIMARY KEY,
  klinik TEXT NOT NULL,
  obat_kode TEXT NOT NULL REFERENCES obat(kode) ON UPDATE CASCADE,
  expired_date TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(klinik, obat_kode, expired_date)
);
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS alloc JSONB;
-- Stock from before batches existed becomes one batch per obat with the expiry it had.
INSERT INTO klinik_batch (klinik, obat_kode, expired_date, qty)
SELECT ks.klinik, ks.obat_kode, COALESCE(ks.expired_date, ''), ks.stock_tersedia
FROM klinik_stock ks
WHERE ks.stock_tersedia > 0
  AND NOT EXISTS (SELECT 1 FROM klinik_batch b WHERE b.klinik = ks.klinik AND b.obat_kode = ks.obat_kode);

CREATE TABLE IF NOT EXISTS bbm_log (
  id SERIAL PRIMARY KEY,
  jenis_bbm TEXT NOT NULL,
  lokasi TEXT NOT NULL,
  estate TEXT,
  periode TEXT,
  tanggal TEXT,
  tanggal_iso TEXT,
  no_spb TEXT,
  stock_awal INTEGER,
  diterima INTEGER,
  pinjam INTEGER,
  pemakaian INTEGER,
  saldo_stock INTEGER,
  keterangan TEXT,
  status_kepemilikan TEXT,
  kode_kendaraan TEXT,
  hm_terakhir TEXT
);

CREATE TABLE IF NOT EXISTS stock_out_log (
  id SERIAL PRIMARY KEY,
  item_id INTEGER REFERENCES items(id),
  kode TEXT,
  nama TEXT,
  no_request TEXT,
  no_po TEXT,
  req_by TEXT,
  qty INTEGER DEFAULT 0,
  satuan TEXT,
  tanggal_keluar TEXT,
  tanggal_keluar_iso TEXT,
  nik_ktp TEXT,
  penerima TEXT,
  tujuan TEXT,
  estate_raw TEXT,
  divisi TEXT,
  no_embrace_gudang TEXT,
  keterangan TEXT,
  nik_karyawan TEXT
);

CREATE INDEX IF NOT EXISTS idx_karyawan_estate ON karyawan(estate);
CREATE INDEX IF NOT EXISTS idx_karyawan_status ON karyawan(status);
CREATE INDEX IF NOT EXISTS idx_alat_berat_jenis ON alat_berat(jenis_unit);
CREATE INDEX IF NOT EXISTS idx_tx_item ON transactions(item_id);
CREATE INDEX IF NOT EXISTS idx_tx_mirror ON transactions(mirror_source, mirror_id);
CREATE INDEX IF NOT EXISTS idx_stock_in_item ON stock_in_log(item_id);
CREATE INDEX IF NOT EXISTS idx_stock_in_date ON stock_in_log(tanggal_terima_iso);
CREATE INDEX IF NOT EXISTS idx_stock_in_tujuan ON stock_in_log(tujuan);
CREATE INDEX IF NOT EXISTS idx_stock_out_item ON stock_out_log(item_id);
CREATE INDEX IF NOT EXISTS idx_stock_out_date ON stock_out_log(tanggal_keluar_iso);
CREATE INDEX IF NOT EXISTS idx_stock_out_tujuan ON stock_out_log(tujuan);
CREATE INDEX IF NOT EXISTS idx_bbm_lokasi ON bbm_log(lokasi);
CREATE INDEX IF NOT EXISTS idx_bbm_estate ON bbm_log(estate);
CREATE INDEX IF NOT EXISTS idx_bbm_jenis ON bbm_log(jenis_bbm);
CREATE INDEX IF NOT EXISTS idx_bbm_date ON bbm_log(tanggal_iso);

-- One row per successful login, for the Log Aktivitas User page (who logs in, who doesn't).
CREATE TABLE IF NOT EXISTS login_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_log_user_date ON login_log(user_id, created_at);

-- Audit trail of every change made through the dashboard, kept as two separate logs: module
-- 'BARANG' (Inventory Gudang of every estate, incl. Nilam's items/transactions/stock in-out) and
-- 'BBM'. `estate` is the gudang/lokasi the change belongs to, so estate users see only their own.
-- The acting user is copied in (not just referenced) so the log still reads correctly after an
-- account is renamed or deleted.
CREATE TABLE IF NOT EXISTS activity_log (
  id SERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  module TEXT NOT NULL,
  estate TEXT,
  aksi TEXT NOT NULL,
  objek TEXT,
  detail TEXT,
  user_id INTEGER,
  username TEXT,
  nama TEXT
);
-- The record a log entry is about (e.g. ref_tabel 'pupuk_log', ref_id 722), so the log can open it.
ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS ref_tabel TEXT;
ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS ref_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_activity_module_time ON activity_log(module, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_estate ON activity_log(estate);

-- Fertiliser (pupuk) ledger, one running balance per estate + jenis pupuk. Imported from the
-- "STOCK PUPUK" Google Sheet tab (see importPupuk.ts) and extended by manual transactions. The
-- sheet's own STOK column is one balance across all estates; saldo_stock here is per estate.
CREATE TABLE IF NOT EXISTS pupuk_log (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  jenis_pupuk TEXT NOT NULL,
  periode TEXT,
  tanggal TEXT,
  tanggal_iso TEXT,
  divisi TEXT,
  no_embrace TEXT,
  kode_barang TEXT,
  keluar DOUBLE PRECISION,
  diterima DOUBLE PRECISION,
  saldo_stock DOUBLE PRECISION,
  keterangan TEXT,
  blok TEXT,
  ha DOUBLE PRECISION,
  pokok DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pupuk_estate_date ON pupuk_log(estate, tanggal_iso);

-- Stok Opname: a physical count of one location (module + estate) as one document. Creating it
-- snapshots the system stock into opname_line; the counter fills stok_fisik (NULL = not counted,
-- left unchanged), submits, and someone with the approve permission approves it, which books one
-- Koreksi per line whose count differs. While a session is DRAFT/SUBMITTED every stock movement of
-- that location is refused (see opnameLocks in app.ts), so the snapshot stays the real stock.
-- module: GUDANG | KLINIK | BBM | PUPUK; status: DRAFT | SUBMITTED | APPROVED | BATAL.
CREATE TABLE IF NOT EXISTS opname (
  id SERIAL PRIMARY KEY,
  module TEXT NOT NULL,
  estate TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  tanggal TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT '',
  -- Why it was sent back to the counter or cancelled.
  catatan_review TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_by_nama TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_by INTEGER,
  submitted_by_nama TEXT,
  submitted_at TIMESTAMPTZ,
  approved_by INTEGER,
  approved_by_nama TEXT,
  approved_at TIMESTAMPTZ
);
-- At most one open opname per location.
CREATE UNIQUE INDEX IF NOT EXISTS uq_opname_open ON opname(module, estate) WHERE status IN ('DRAFT', 'SUBMITTED');
CREATE INDEX IF NOT EXISTS idx_opname_created ON opname(created_at DESC);

-- One counted thing: a barang (items/gudang_stock), an obat batch (exp = expiry, '' = none), a jenis
-- BBM or a jenis pupuk. stok_sistem is the snapshot, refreshed to the stock at approval.
CREATE TABLE IF NOT EXISTS opname_line (
  id SERIAL PRIMARY KEY,
  opname_id INTEGER NOT NULL REFERENCES opname(id) ON DELETE CASCADE,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL DEFAULT '',
  satuan TEXT NOT NULL DEFAULT '',
  exp TEXT NOT NULL DEFAULT '',
  stok_sistem DOUBLE PRECISION NOT NULL DEFAULT 0,
  stok_fisik DOUBLE PRECISION,
  keterangan TEXT NOT NULL DEFAULT '',
  -- Found during the count but not in the snapshot (can be removed again while DRAFT).
  ditambahkan BOOLEAN NOT NULL DEFAULT false,
  UNIQUE(opname_id, kode, exp)
);
-- Klinik: the expiry found on the counted batch when it differs from `exp` (NULL = as in the system).
-- Approval empties batch `exp` and puts the count in batch `exp_fisik`.
ALTER TABLE opname_line ADD COLUMN IF NOT EXISTS exp_fisik TEXT;

-- BBM / pupuk have no movement table, only a running saldo: an approved opname adds a row whose
-- saldo_stock is the counted amount and `koreksi` the difference, with diterima/pemakaian/keluar left
-- empty so stok masuk/keluar totals don't count it.
ALTER TABLE bbm_log ADD COLUMN IF NOT EXISTS koreksi DOUBLE PRECISION;

-- Oli (lubricant) ledger, one running balance per estate + jenis oli (SAE 15W 40, SAE 90, SAE 10...),
-- laid out like the "STOK OLI" Google Sheet: diterima / pemakaian in liters, saldo_stock after the row.
-- Same shape as pupuk_log; `koreksi` = the difference booked by an approved Stok Opname.
CREATE TABLE IF NOT EXISTS oli_log (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  jenis_oli TEXT NOT NULL,
  periode TEXT,
  tanggal TEXT,
  tanggal_iso TEXT,
  no_embrace TEXT DEFAULT '',
  diterima DOUBLE PRECISION,
  pemakaian DOUBLE PRECISION,
  saldo_stock DOUBLE PRECISION,
  keterangan TEXT DEFAULT '',
  koreksi DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_oli_estate_date ON oli_log(estate, tanggal_iso);

-- Master data oli: the jenis oli that transactions and opname may use. oli_log.jenis_oli holds the
-- `nama`; renaming a jenis here renames it in oli_log too (see PUT /api/master-oli/:id).
-- estates: the estates a jenis is used in, comma separated ('' = every estate), e.g. SAE 40 only at KNS.
CREATE TABLE IF NOT EXISTS master_oli (
  id SERIAL PRIMARY KEY,
  kode TEXT UNIQUE NOT NULL,
  nama TEXT UNIQUE NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'LTR',
  keterangan TEXT NOT NULL DEFAULT ''
);
INSERT INTO master_oli (kode, nama, satuan, keterangan) VALUES
  ('OL-001', 'SAE 15W 40', 'LTR', ''),
  ('OL-002', 'SAE 90', 'LTR', ''),
  ('OL-003', 'SAE 10', 'LTR', '')
ON CONFLICT DO NOTHING;
ALTER TABLE pupuk_log ADD COLUMN IF NOT EXISTS koreksi DOUBLE PRECISION;

-- Pinjaman antar estate: stock one estate lends another (dari_estate -> ke_estate), in any module.
-- Lending books a Stok Keluar at the lender and a Stok Masuk at the borrower right away; each
-- return (pinjaman_kembali, may be partial) books the reverse until qty_kembali = qty (LUNAS).
-- Batal = the whole loan returned at once while nothing had come back yet. The movement rows carry
-- pinjaman_id and can only change through the Pinjaman page; BBM / pupuk / oli keep the qty in
-- `pinjam` (+ in, - out) so stok masuk / pemakaian totals don't count it.
CREATE TABLE IF NOT EXISTS pinjaman (
  id SERIAL PRIMARY KEY,
  module TEXT NOT NULL,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL DEFAULT '',
  satuan TEXT NOT NULL DEFAULT '',
  dari_estate TEXT NOT NULL,
  ke_estate TEXT NOT NULL,
  qty DOUBLE PRECISION NOT NULL,
  qty_kembali DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'DIPINJAM',
  alasan TEXT NOT NULL DEFAULT '',
  tanggal_iso TEXT NOT NULL,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pinjaman_estates ON pinjaman(dari_estate, ke_estate, status);
-- PINJAM = a loan, returned later (status DIPINJAM -> LUNAS / BATAL); TRANSFER = stock sent to another
-- estate for good (status TRANSFER, nothing comes back): the same pair of movement rows, no return.
ALTER TABLE pinjaman ADD COLUMN IF NOT EXISTS jenis TEXT NOT NULL DEFAULT 'PINJAM';
-- PRIBADI = borrowed from a person (a karyawan's own BBM), not from an estate: dari_estate 'PRIBADI', pemberi = who
-- ("Nama (NIK)"); only the borrowing estate's stock moves - in when borrowed, out when given back (status DIPINJAM ->
-- LUNAS / BATAL), neither counted as Stock In nor as pemakaian.
ALTER TABLE pinjaman ADD COLUMN IF NOT EXISTS pemberi TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS pinjaman_kembali (
  id SERIAL PRIMARY KEY,
  pinjaman_id INTEGER NOT NULL REFERENCES pinjaman(id),
  qty DOUBLE PRECISION NOT NULL,
  tanggal_iso TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  batal BOOLEAN NOT NULL DEFAULT false,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE stock_in_log ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE stock_out_log ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE gudang_stock_tx ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE bbm_log ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE pupuk_log ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE oli_log ADD COLUMN IF NOT EXISTS pinjaman_id INTEGER;
ALTER TABLE pupuk_log ADD COLUMN IF NOT EXISTS pinjam DOUBLE PRECISION;
ALTER TABLE oli_log ADD COLUMN IF NOT EXISTS pinjam DOUBLE PRECISION;

-- Foto bukti transaksi: the image sits in the private Supabase Storage bucket `evidence` at `path`;
-- every Stok Masuk / Keluar and Pinjaman row keeps its evidence_id (used = linked to a transaction).
CREATE TABLE IF NOT EXISTS evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  path TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  size INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER,
  used BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- How the photo is shown, in degrees clockwise (0 / 90 / 180 / 270): a photo taken sideways or upside
-- down is turned in the viewer and saved here; the file itself stays as uploaded.
ALTER TABLE evidence ADD COLUMN IF NOT EXISTS rotation INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE stock_in_log ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE stock_out_log ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE gudang_stock_tx ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE bbm_log ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE pupuk_log ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE oli_log ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE pinjaman ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE pinjaman_kembali ADD COLUMN IF NOT EXISTS evidence_id UUID;

-- Time of entry for the rows that had only a date (BBM, Nilam stock in / out). Added without a default
-- first so older rows stay NULL (their time is unknown) instead of all getting the migration time; new
-- rows get now(). Nilam rows mirrored from a manual transaction take that transaction's time.
ALTER TABLE bbm_log ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
ALTER TABLE bbm_log ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE stock_in_log ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
ALTER TABLE stock_in_log ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE stock_out_log ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
ALTER TABLE stock_out_log ALTER COLUMN created_at SET DEFAULT now();
UPDATE stock_in_log s SET created_at = t.created_at FROM transactions t
  WHERE s.created_at IS NULL AND t.mirror_source = 'stock_in_log' AND t.mirror_id = s.id;
UPDATE stock_out_log s SET created_at = t.created_at FROM transactions t
  WHERE s.created_at IS NULL AND t.mirror_source = 'stock_out_log' AND t.mirror_id = s.id;

-- Pupuk / oli rows bulk-imported from the sheets carry the import time, not when they happened: those
-- (20+ rows in the same minute) get no time, like the other imported history.
ALTER TABLE pupuk_log ALTER COLUMN created_at DROP NOT NULL;
ALTER TABLE oli_log ALTER COLUMN created_at DROP NOT NULL;
UPDATE pupuk_log SET created_at = NULL WHERE date_trunc('minute', created_at) IN
  (SELECT date_trunc('minute', created_at) FROM pupuk_log WHERE created_at IS NOT NULL GROUP BY 1 HAVING COUNT(*) >= 20);
UPDATE oli_log SET created_at = NULL WHERE date_trunc('minute', created_at) IN
  (SELECT date_trunc('minute', created_at) FROM oli_log WHERE created_at IS NOT NULL GROUP BY 1 HAVING COUNT(*) >= 20);

-- BBM / pupuk / oli: a row whose saldo_stock is fixed (the Google Sheet's own saldo from the import,
-- or a saldo typed by hand in Edit) rather than worked out from the row before it (rechainSaldo in
-- app.ts). Added once, marking the imported rows (created_at NULL); an edit of an imported row's
-- jumlah / tanggal clears it so the row runs on with the others.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bbm_log', 'pupuk_log', 'oli_log'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = t AND column_name = 'dari_sheet') THEN
      EXECUTE format('ALTER TABLE %I ADD COLUMN dari_sheet BOOLEAN NOT NULL DEFAULT false', t);
      EXECUTE format('UPDATE %I SET dari_sheet = true WHERE created_at IS NULL', t);
    END IF;
  END LOOP;
END $$;

-- BBM liters can be fractional (the sheets have 76,5 / 142,5 L): the amounts were INTEGER, so a
-- comma value was imported as 765 / 1425 and couldn't be typed in. Same type as pupuk / oli.
ALTER TABLE bbm_log
  ALTER COLUMN stock_awal TYPE DOUBLE PRECISION,
  ALTER COLUMN diterima TYPE DOUBLE PRECISION,
  ALTER COLUMN pinjam TYPE DOUBLE PRECISION,
  ALTER COLUMN pemakaian TYPE DOUBLE PRECISION,
  ALTER COLUMN saldo_stock TYPE DOUBLE PRECISION;

-- Kemasan obat: the pack it comes in (STRIP / BOX) and how many `satuan` (tablet/biji) one holds.
-- Stock is still kept in `satuan`; the forms convert (Stock In per strip, opname strip + biji lepas).
ALTER TABLE obat ADD COLUMN IF NOT EXISTS kemasan TEXT NOT NULL DEFAULT '';
ALTER TABLE obat ADD COLUMN IF NOT EXISTS isi_kemasan INTEGER NOT NULL DEFAULT 0;
-- Bahan habis pakai dipakai sebagian per pasien (Hypafix, kasa gulung, perban): stock is cut one
-- roll / pack when it is opened (a manual Stock Out), so a terapi of it never moves stock and needs no qty.
ALTER TABLE obat ADD COLUMN IF NOT EXISTS bhp BOOLEAN NOT NULL DEFAULT false;
-- A terapi line of a bahan habis pakai marked "buka baru": a new roll / pack was opened for this patient, so the
-- visit cuts 1 (its satuan) from the clinic's stock; without it the BHP line is only a record of what was used.
ALTER TABLE klinik_kunjungan_obat ADD COLUMN IF NOT EXISTS buka_baru BOOLEAN NOT NULL DEFAULT false;

-- Laporan Harian Klinik (KPI): one row per patient visit, read from each clinic's Daily Report
-- Google Sheet (server/src/klinikLaporan.ts). Report only - the obat given here do not move stock
-- (Stock Out stays on the Inventory Klinik page). A sync replaces that clinic's rows.
CREATE TABLE IF NOT EXISTS klinik_kunjungan (
  id SERIAL PRIMARY KEY,
  klinik TEXT NOT NULL,
  no INTEGER,
  tanggal_iso TEXT NOT NULL,
  jenis_kunjungan TEXT NOT NULL DEFAULT '',
  nik TEXT NOT NULL DEFAULT '',
  nama_pasien TEXT NOT NULL,
  jenis_kelamin TEXT NOT NULL DEFAULT '',
  tanggal_lahir_iso TEXT,
  usia INTEGER,
  status_pasien TEXT NOT NULL DEFAULT '',
  penanggung TEXT NOT NULL DEFAULT '',
  jabatan TEXT NOT NULL DEFAULT '',
  divisi TEXT NOT NULL DEFAULT '',
  tempat_tinggal TEXT NOT NULL DEFAULT '',
  asal_pasien TEXT NOT NULL DEFAULT '',
  diagnosis TEXT NOT NULL DEFAULT '',
  kecelakaan_kerja BOOLEAN NOT NULL DEFAULT false,
  istirahat BOOLEAN NOT NULL DEFAULT false,
  hari_istirahat INTEGER NOT NULL DEFAULT 0,
  rujukan BOOLEAN NOT NULL DEFAULT false,
  provider TEXT NOT NULL DEFAULT '',
  detail_kejadian TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_kunjungan_klinik_tgl ON klinik_kunjungan(klinik, tanggal_iso);
CREATE TABLE IF NOT EXISTS klinik_kunjungan_obat (
  id SERIAL PRIMARY KEY,
  kunjungan_id INTEGER NOT NULL REFERENCES klinik_kunjungan(id) ON DELETE CASCADE,
  obat_kode TEXT NOT NULL DEFAULT '',
  nama_obat TEXT NOT NULL DEFAULT '',
  qty DOUBLE PRECISION,
  satuan TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_kunjungan_obat ON klinik_kunjungan_obat(kunjungan_id);
-- Where each clinic's Daily Report lives, and the last sync.
CREATE TABLE IF NOT EXISTS klinik_laporan_sumber (
  klinik TEXT PRIMARY KEY,
  sheet_url TEXT NOT NULL,
  synced_at TIMESTAMPTZ,
  synced_rows INTEGER,
  synced_by TEXT
);
-- Kunjungan are now entered in the app (Klinik > Laporan Harian); the rows read from the Daily Report
-- sheets once at go-live keep sumber = 'SHEET'. Foto = the visit's evidence photo (optional).
ALTER TABLE klinik_kunjungan ADD COLUMN IF NOT EXISTS sumber TEXT NOT NULL DEFAULT 'APP';
ALTER TABLE klinik_kunjungan ADD COLUMN IF NOT EXISTS evidence_id UUID;
ALTER TABLE klinik_kunjungan ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE klinik_kunjungan ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE klinik_kunjungan ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE klinik_kunjungan_obat ADD COLUMN IF NOT EXISTS urut INTEGER NOT NULL DEFAULT 0;

-- Master Pasien: the patients of each estate's clinic (not the karyawan list - family members and
-- outsiders are patients too). Built once from the Daily Report visits (buildPasien.ts); a visit
-- entered for a new name adds its patient. klinik_kunjungan.pasien_id = whose visit it was.
CREATE TABLE IF NOT EXISTS klinik_pasien (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  nama TEXT NOT NULL,
  jenis_kelamin TEXT NOT NULL DEFAULT '',
  tanggal_lahir_iso TEXT,
  status_pasien TEXT NOT NULL DEFAULT '',
  penanggung TEXT NOT NULL DEFAULT '',
  jabatan TEXT NOT NULL DEFAULT '',
  divisi TEXT NOT NULL DEFAULT '',
  tempat_tinggal TEXT NOT NULL DEFAULT '',
  asal_pasien TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pasien_estate_nama ON klinik_pasien(estate, lower(nama));
ALTER TABLE klinik_kunjungan ADD COLUMN IF NOT EXISTS pasien_id INTEGER REFERENCES klinik_pasien(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_kunjungan_pasien ON klinik_kunjungan(pasien_id);

-- Tanggal on Stock In / Out / Koreksi of barang & obat: a movement entered later than it happened
-- keeps its own date. The app sets app.tx_time for the transaction (db.ts txTime) and created_at
-- takes it; input_at = when it was typed (NULL on older rows = created_at).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['transactions', 'gudang_stock_tx', 'klinik_stock_tx', 'stock_in_log', 'stock_out_log'] LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN created_at SET DEFAULT COALESCE(NULLIF(current_setting(''app.tx_time'', true), '''')::timestamptz, now())', t);
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = t AND column_name = 'input_at') THEN
      EXECUTE format('ALTER TABLE %I ADD COLUMN input_at TIMESTAMPTZ', t);
      EXECUTE format('ALTER TABLE %I ALTER COLUMN input_at SET DEFAULT now()', t);
    END IF;
  END LOOP;
END $$;

-- Terapi of a Laporan Harian kunjungan that names a master obat is that clinic's Stock Out (app.ts
-- syncKunjunganStok): klinik_stock_tx.kunjungan_id = the visit it was given at. A manual Stock Out
-- entered for the same patient / obat is linked to the visit instead of being booked twice.
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS kunjungan_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_klinik_tx_kunjungan ON klinik_stock_tx(kunjungan_id);

-- Nama obat typed in a kunjungan's terapi (key: lower-case letters and digits only) -> the master obat
-- it means ("PCT" -> Paracetamol 500 mg). A visit saved with such a name gets that obat_kode, so its
-- terapi is cut from stock (app.ts resolveTerapiKode); Super User adds names via Cocokkan Nama Obat.
CREATE TABLE IF NOT EXISTS klinik_obat_alias (
  nama_key TEXT PRIMARY KEY,
  obat_kode TEXT NOT NULL REFERENCES obat(kode) ON UPDATE CASCADE ON DELETE CASCADE,
  nama_contoh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Master Blok: the estate's blocks as in the "AKSS - BLOCK DETAIL" sheet, row for row. A blok name is
-- kept exactly as written ("I-5" is block minus 5, a different block from "I5"), and one blok can
-- have several rows (planted in two years, or split between divisi). urut = the sheet's order.
CREATE TABLE IF NOT EXISTS master_blok (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  divisi TEXT NOT NULL DEFAULT '',
  blok TEXT NOT NULL,
  planting_material TEXT NOT NULL DEFAULT '',
  tahun_tanam INTEGER,
  ha DOUBLE PRECISION,
  sph INTEGER,
  pkk INTEGER,
  urut INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_master_blok_estate ON master_blok(estate, blok);

-- Peta Blok: the AKSS block map as drawn in the "mapping pemupukan npk akss" sheet. One box per
-- blok at grid column gx / row gy (h rows tall), the estate whose master_blok it is (NULL = not in
-- Master Blok), and the colour someone painted on it (Warna Bebas, '#rrggbb', NULL = none).
-- kind 'label' = a text label on the map (estate names).
CREATE TABLE IF NOT EXISTS peta_blok (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'blok',
  label TEXT NOT NULL,
  gx INTEGER NOT NULL,
  gy INTEGER NOT NULL,
  h INTEGER NOT NULL DEFAULT 1,
  estate TEXT,
  warna TEXT
);
-- The colours of the progress pemupukan map: a blok gets the item with the highest `dari` (%) it reaches.
CREATE TABLE IF NOT EXISTS peta_legend (
  id SERIAL PRIMARY KEY,
  dari DOUBLE PRECISION NOT NULL,
  label TEXT NOT NULL,
  warna TEXT NOT NULL
);
-- Each map has its own legend: 'pupuk' (progress pemupukan) or 'pruning'.
ALTER TABLE peta_legend ADD COLUMN IF NOT EXISTS jenis TEXT NOT NULL DEFAULT 'pupuk';
INSERT INTO peta_legend (dari, label, warna, jenis)
SELECT * FROM (VALUES (0::float8, 'Belum pruning', '#ff0000', 'pruning'), (1, 'Sebagian (< 50%)', '#ff9900', 'pruning'),
  (50, '50 - 99%', '#ffff00', 'pruning'), (100, 'Selesai (≥ 100%)', '#6aa84f', 'pruning')) v
WHERE NOT EXISTS (SELECT 1 FROM peta_legend WHERE jenis = 'pruning');

-- Pruning PT.AKSS, entered in the app (Kebun > Pruning). The history up to Oct 2026 came once from the
-- old Rekap Pruning sheet (server/src/importPruning.ts, sumber 'sheet', one row per blok per month on
-- the 1st). pruning_log = pokok (and Ha) pruned in a blok on a date; pruning_target = the Ha and SPH a
-- blok's progress is measured against (Ha x SPH pokok, as the sheet's mapping did), editable in the
-- Rekap; a blok without one falls back to its Master Blok Ha x SPH.
CREATE TABLE IF NOT EXISTS pruning_target (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  blok TEXT NOT NULL,
  divisi TEXT NOT NULL DEFAULT '',
  ha DOUBLE PRECISION,
  sph DOUBLE PRECISION,
  urut INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pruning_target_blok ON pruning_target(estate, upper(blok));
CREATE TABLE IF NOT EXISTS pruning_log (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  blok TEXT NOT NULL,
  tanggal_iso TEXT NOT NULL,
  pkk DOUBLE PRECISION NOT NULL DEFAULT 0,
  ha DOUBLE PRECISION NOT NULL DEFAULT 0,
  keterangan TEXT NOT NULL DEFAULT '',
  sumber TEXT NOT NULL DEFAULT 'app',
  user_id INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pruning_log_blok ON pruning_log(estate, upper(blok), tanggal_iso);
CREATE INDEX IF NOT EXISTS idx_pruning_log_tanggal ON pruning_log(tanggal_iso);
-- The Rekap Pruning rows exactly as the sheet's BLOCK DETAIL, row for row (a blok can have two rows -
-- another tahun tanam / divisi - each with its own Ha, SPH and pruning); pkk = the sheet's PKK column
-- (Ha x SPH, rounded). Every pruning_log entry belongs to one row (baris_id); the map adds a blok's rows
-- up, as the mapping sheet does. Replaces pruning_target (no longer read).
CREATE TABLE IF NOT EXISTS pruning_baris (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  divisi TEXT NOT NULL DEFAULT '',
  blok TEXT NOT NULL,
  planting_material TEXT NOT NULL DEFAULT '',
  tahun_tanam INTEGER,
  ha DOUBLE PRECISION,
  sph DOUBLE PRECISION,
  pkk INTEGER,
  kondisi TEXT NOT NULL DEFAULT '',
  field_number TEXT NOT NULL DEFAULT '',
  urut INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pruning_baris_blok ON pruning_baris(estate, upper(blok));
ALTER TABLE pruning_log ADD COLUMN IF NOT EXISTS baris_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_pruning_log_baris ON pruning_log(baris_id, tanggal_iso);
-- An entry saved without its row (e.g. by an older version of the app) goes to its blok's first row.
UPDATE pruning_log l SET baris_id = (SELECT b.id FROM pruning_baris b WHERE b.estate = l.estate AND upper(b.blok) = upper(l.blok) ORDER BY b.urut, b.id LIMIT 1)
WHERE l.baris_id IS NULL AND EXISTS (SELECT 1 FROM pruning_baris b WHERE b.estate = l.estate AND upper(b.blok) = upper(l.blok));
ALTER TABLE master_oli ADD COLUMN IF NOT EXISTS estates TEXT NOT NULL DEFAULT '';

-- ---- Koperasi karyawan (for now Nilam only; `koperasi` = the estate running it) ----
-- Barang the koperasi sells, kode K0001... from the koperasi sheet. harga_jual = price to members,
-- harga_beli = last purchase price. lacak_stok = false for what isn't bought in (AIR GALON from the
-- depo air): it is sold, but has no stock.
CREATE TABLE IF NOT EXISTS koperasi_barang (
  kode TEXT PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  nama TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT '',
  harga_jual DOUBLE PRECISION NOT NULL DEFAULT 0,
  harga_beli DOUBLE PRECISION NOT NULL DEFAULT 0,
  stok_min DOUBLE PRECISION NOT NULL DEFAULT 0,
  lacak_stok BOOLEAN NOT NULL DEFAULT true,
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Anggota: who takes goods. kode = the karyawan's NIK (TBL1234...), so name / jabatan / estate come
-- from master karyawan while the employee is there; nama / jabatan / estate / divisi here are the
-- last known values, kept for one who has left (the history and what is still owed stay readable).
-- jenis INSTANSI = not a person (KANTOR, MESS TAMU, ...): paid by the company, not potong gaji.
CREATE TABLE IF NOT EXISTS koperasi_anggota (
  kode TEXT PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  jenis TEXT NOT NULL DEFAULT 'KARYAWAN',
  nama TEXT NOT NULL DEFAULT '',
  jabatan TEXT NOT NULL DEFAULT '',
  estate TEXT NOT NULL DEFAULT '',
  divisi TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT true,
  catatan TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Every movement: JUAL (an anggota takes goods; bon groups the lines of one pengambilan), BELI
-- (bought in), RUSAK (thrown away). periode = the payroll month ('YYYY-MM') a JUAL is deducted in.
-- Stock of a barang = BELI - JUAL - RUSAK. sumber 'IMPORT' = from the koperasi Google Sheet.
CREATE TABLE IF NOT EXISTS koperasi_tx (
  id SERIAL PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  jenis TEXT NOT NULL,
  tanggal_iso TEXT NOT NULL,
  periode TEXT NOT NULL,
  bon TEXT,
  barang_kode TEXT NOT NULL REFERENCES koperasi_barang(kode),
  qty DOUBLE PRECISION NOT NULL,
  harga DOUBLE PRECISION NOT NULL DEFAULT 0,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  anggota_kode TEXT REFERENCES koperasi_anggota(kode),
  bayar TEXT NOT NULL DEFAULT 'POTONG_GAJI',
  no_po TEXT NOT NULL DEFAULT '',
  keterangan TEXT NOT NULL DEFAULT '',
  evidence_id UUID,
  sumber TEXT,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_koperasi_tx_periode ON koperasi_tx(koperasi, jenis, periode);
CREATE INDEX IF NOT EXISTS idx_koperasi_tx_anggota ON koperasi_tx(anggota_kode, tanggal_iso);
CREATE INDEX IF NOT EXISTS idx_koperasi_tx_barang ON koperasi_tx(barang_kode);

-- Stok opname koperasi: stok_sistem = the stock when the opname was started; fisik = what was counted.
-- Finishing it books each difference as a KOREKSI movement (qty signed: + found, - missing) of
-- fisik - stok_sistem, so sales during the count don't skew it. KOREKSI also comes from a single
-- Koreksi Stok (opname_id NULL).
CREATE TABLE IF NOT EXISTS koperasi_opname (
  id SERIAL PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  tanggal_iso TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  catatan TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  selesai_at TIMESTAMPTZ,
  selesai_oleh INTEGER
);
CREATE TABLE IF NOT EXISTS koperasi_opname_line (
  opname_id INTEGER NOT NULL REFERENCES koperasi_opname(id),
  barang_kode TEXT NOT NULL REFERENCES koperasi_barang(kode),
  stok_sistem DOUBLE PRECISION NOT NULL,
  fisik DOUBLE PRECISION,
  keterangan TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (opname_id, barang_kode)
);
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS opname_id INTEGER;

-- Pelunasan bon koperasi: a karyawan's potong gaji of a periode (sum of its JUAL rows) is sent to HRD
-- on the 1st of the next month and deducted on the 10th-15th. Each payment of that bill is a row here
-- (cara POTONG_GAJI / TUNAI / LAINNYA; part payments allowed). A bill still open after the 15th of the
-- next month is a tunggakan: that karyawan can't take goods until it is paid.
CREATE TABLE IF NOT EXISTS koperasi_bayar (
  id SERIAL PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  anggota_kode TEXT NOT NULL REFERENCES koperasi_anggota(kode),
  periode TEXT NOT NULL,
  jumlah DOUBLE PRECISION NOT NULL,
  tanggal_iso TEXT NOT NULL,
  cara TEXT NOT NULL DEFAULT 'POTONG_GAJI',
  keterangan TEXT NOT NULL DEFAULT '',
  sumber TEXT,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_koperasi_bayar ON koperasi_bayar(anggota_kode, periode);

-- Master data pupuk: the jenis pupuk Inventory Pupuk and Stok Opname offer (pupuk_log.jenis_pupuk holds
-- the nama). estates '' = every estate, like master_oli. Satuan is always KG.
CREATE TABLE IF NOT EXISTS master_pupuk (
  id SERIAL PRIMARY KEY,
  kode TEXT UNIQUE NOT NULL,
  nama TEXT UNIQUE NOT NULL,
  keterangan TEXT NOT NULL DEFAULT '',
  estates TEXT NOT NULL DEFAULT ''
);
INSERT INTO master_pupuk (kode, nama) VALUES
  ('PPK-01', 'PUPUK NPK 12.12.17.2'),
  ('PPK-02', 'PUPUK ROCK PHOSPAT'),
  ('PPK-03', 'PUPUK DOLOMITE'),
  ('PPK-04', 'PUPUK NPK 12.12.17.2+TE'),
  ('PPK-05', 'PUPUK UREA'),
  ('PPK-06', 'PUPUK MOP'),
  ('PPK-07', 'PUPUK NPK 13.6.27.4+B (HI KAY)'),
  ('PPK-08', 'PUPUK NPK 7.6.34 ZNCUB (PEAT KAY)')
ON CONFLICT DO NOTHING;

-- Dokumen & Link: links to the files kept elsewhere (Google Sheets / Docs / Drive, PDF...), opened in a new
-- tab. modul '' = umum, estate '' = every estate (else only accounts with that estate see it).
CREATE TABLE IF NOT EXISTS dokumen_link (
  id SERIAL PRIMARY KEY,
  judul TEXT NOT NULL,
  url TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'LAINNYA',
  modul TEXT NOT NULL DEFAULT '',
  estate TEXT NOT NULL DEFAULT '',
  keterangan TEXT NOT NULL DEFAULT '',
  pinned BOOLEAN NOT NULL DEFAULT false,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dokumen_link_modul ON dokumen_link(modul, estate);
-- PIC: who looks after the document (the Excel-like list in Master Data).
ALTER TABLE dokumen_link ADD COLUMN IF NOT EXISTS pic TEXT NOT NULL DEFAULT '';

-- Stok opname done properly: a team counts (tim, at least two people), with a witness (saksi) and the
-- person who holds the stock (pemegang) named on the Berita Acara. hitung_buta: the counters don't see
-- stok sistem until the count is finished (dibuka_at), then they explain every selisih. Each line keeps
-- who counted it, and someone who counted can't approve.
ALTER TABLE opname ADD COLUMN IF NOT EXISTS tim TEXT NOT NULL DEFAULT '';
ALTER TABLE opname ADD COLUMN IF NOT EXISTS saksi TEXT NOT NULL DEFAULT '';
ALTER TABLE opname ADD COLUMN IF NOT EXISTS pemegang TEXT NOT NULL DEFAULT '';
ALTER TABLE opname ADD COLUMN IF NOT EXISTS hitung_buta BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE opname ADD COLUMN IF NOT EXISTS dibuka_at TIMESTAMPTZ;
ALTER TABLE opname ADD COLUMN IF NOT EXISTS dibuka_oleh_nama TEXT;
ALTER TABLE opname_line ADD COLUMN IF NOT EXISTS dihitung_oleh INTEGER;
ALTER TABLE opname_line ADD COLUMN IF NOT EXISTS dihitung_oleh_nama TEXT;
ALTER TABLE opname_line ADD COLUMN IF NOT EXISTS dihitung_at TIMESTAMPTZ;

-- Koperasi barang: the expiry date of the stock on hand (the nearest one; NULL = none / not tracked) and a
-- free note. Stok Barang colours it and the Koperasi page reminds of barang expired / expiring in 30 days.
ALTER TABLE koperasi_barang ADD COLUMN IF NOT EXISTS exp_iso TEXT;
ALTER TABLE koperasi_barang ADD COLUMN IF NOT EXISTS catatan TEXT NOT NULL DEFAULT '';
-- Tanggal expired of each arrival (Stock In row); the stock on hand is spread over them FEFO.
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS exp_iso TEXT;

-- Barang Rusak / Expired (jenis RUSAK): alasan EXPIRED | RUSAK, and a check by a second account with
-- Approve Koperasi (never the one who entered it): status MENUNGGU -> DISETUJUI / DITOLAK. MENUNGGU is
-- already out of stock (the barang is pulled off the shelf, nobody can sell it); DITOLAK puts it back
-- (kopStokSql). NULL = entered before this check, counted as approved. harga = harga beli then (the loss).
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS alasan TEXT;
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS status TEXT;
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS diperiksa_oleh INTEGER;
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS diperiksa_at TIMESTAMPTZ;
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS diperiksa_catatan TEXT NOT NULL DEFAULT '';

-- Klinik obat / BHP pulled out (tujuan DIBUANG): alasan EXPIRED | RUSAK | RETUR and a check by a second
-- account with Approve Klinik (never the one who entered it): status MENUNGGU -> DISETUJUI / DITOLAK.
-- MENUNGGU already took the stock out of its batch (quarantined, can't go to a patient); DITOLAK puts it
-- back where it came from (alloc). NULL = thrown away before this check, counted as approved.
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS alasan TEXT;
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS status TEXT;
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS diperiksa_oleh INTEGER;
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS diperiksa_at TIMESTAMPTZ;
ALTER TABLE klinik_stock_tx ADD COLUMN IF NOT EXISTS diperiksa_catatan TEXT NOT NULL DEFAULT '';

-- Edit bulan lalu, sementara: until this moment the account may edit (not delete, not approve) the
-- transactions of earlier months in the modules and estates it already has. NULL = only the current month.
ALTER TABLE users ADD COLUMN IF NOT EXISTS edit_lampau_until TIMESTAMPTZ;

-- Kendaraan & Alat Berat (PT.AKSS for now; pt keeps room for UKM). kode = the unit code also used by BBM
-- (BAP01, DT01, MT15 ...); eksternal (sewa) units without one get EXT-<jenis>-<n>. id_unit = the ID from the
-- old sheet (AK-DMTR-1 ...). kondisi BAIK / RUSAK / STANDBY / MANGKRAK ('' = belum diisi) with the dates of
-- the current breakdown; downtime = days since tgl_rusak while not BAIK.
CREATE TABLE IF NOT EXISTS kendaraan_unit (
  id SERIAL PRIMARY KEY,
  pt TEXT NOT NULL DEFAULT 'AKSS',
  kode TEXT NOT NULL,
  id_unit TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'INTERNAL',
  grup TEXT NOT NULL DEFAULT '',
  jenis TEXT NOT NULL DEFAULT '',
  nama TEXT NOT NULL DEFAULT '',
  kepemilikan TEXT NOT NULL DEFAULT '',
  tgl_perolehan TEXT,
  pemilik TEXT NOT NULL DEFAULT '',
  alokasi TEXT NOT NULL DEFAULT '',
  info TEXT NOT NULL DEFAULT '',
  kondisi TEXT NOT NULL DEFAULT '',
  tgl_rusak TEXT,
  tgl_selesai TEXT,
  keterangan TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pt, kode)
);
-- Kondisi harian of a unit: R = running, S = standby / breakdown sebagian, B = breakdown.
CREATE TABLE IF NOT EXISTS kendaraan_harian (
  unit_id INTEGER NOT NULL REFERENCES kendaraan_unit(id) ON DELETE CASCADE,
  tanggal TEXT NOT NULL,
  kondisi TEXT NOT NULL CHECK (kondisi IN ('R', 'S', 'B')),
  user_id INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (unit_id, tanggal)
);
CREATE INDEX IF NOT EXISTS idx_kendaraan_harian_tanggal ON kendaraan_harian(tanggal);

-- Berita Acara Pemusnahan (Klinik obat / BHP, Koperasi barang rusak): nomor = urut per modul + unit + tahun
-- (001/BA-PMS/KLINIK-NILAM/10/2026), isian = the form (company, place, cara, signatories), items = a
-- snapshot of the approved rows it covers (berita_acara_item keeps each row in one active BA only).
-- status MENUNGGU (made, printed, sent to the manager) -> DISETUJUI (evidence_id = capture of the
-- manager's WhatsApp reply) -> SELESAI (destroyed; foto_musnah optional), or BATAL (items free again).
CREATE TABLE IF NOT EXISTS berita_acara (
  id SERIAL PRIMARY KEY,
  modul TEXT NOT NULL,
  unit TEXT NOT NULL,
  tahun INTEGER NOT NULL,
  urut INTEGER NOT NULL,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  isian JSONB NOT NULL,
  items JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'MENUNGGU',
  dibuat_oleh INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  disetujui_nama TEXT NOT NULL DEFAULT '',
  disetujui_jabatan TEXT NOT NULL DEFAULT '',
  disetujui_tgl TEXT,
  evidence_id UUID,
  disetujui_input_oleh INTEGER,
  selesai_tgl TEXT,
  selesai_catatan TEXT NOT NULL DEFAULT '',
  foto_musnah UUID,
  selesai_oleh INTEGER,
  batal_oleh INTEGER,
  batal_alasan TEXT NOT NULL DEFAULT '',
  UNIQUE (modul, unit, tahun, urut)
);
CREATE TABLE IF NOT EXISTS berita_acara_item (
  ba_id INTEGER NOT NULL REFERENCES berita_acara(id) ON DELETE CASCADE,
  modul TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  PRIMARY KEY (ba_id, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_ba_item_ref ON berita_acara_item(modul, ref_id);

-- Who is online: the last request of an account (at most once a minute, or when its page changes) and
-- the app page it was on (sent by the browser). Online = seen in the last 5 minutes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_page TEXT;

-- Chat between accounts: DM (two people, dm_key "<smaller id>-<larger id>"), ESTATE (one room per estate,
-- everyone who has that estate) and GRUP (made by a Super User, its chat_member rows). chat_read keeps
-- how far each account has read a room (receipts and unread counts). A message may carry a photo
-- (evidence_id) and a link to a page of the app (link_url / link_label).
CREATE TABLE IF NOT EXISTS chat_room (
  id SERIAL PRIMARY KEY,
  jenis TEXT NOT NULL,
  nama TEXT NOT NULL DEFAULT '',
  estate TEXT UNIQUE,
  dm_key TEXT UNIQUE,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_member (
  room_id INTEGER NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_member_user ON chat_member(user_id);
CREATE TABLE IF NOT EXISTS chat_message (
  id SERIAL PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  isi TEXT NOT NULL DEFAULT '',
  evidence_id UUID,
  link_url TEXT,
  link_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_message_room ON chat_message(room_id, id);
CREATE TABLE IF NOT EXISTS chat_read (
  room_id INTEGER NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, user_id)
);

-- Depo Air (Koperasi): a barang marked depo_air is the water of the koperasi's depots (K0188 AIR GALON
-- isi ulang). Each of its Stock Out rows says which depot served it (depo NILAM / FIRUS): set by the
-- trigger from the buyer's estate when not given (Firus -> FIRUS, anything else -> NILAM), changeable in
-- the Depo Air tab. depo_air_biaya = the depot's running costs per month, for its laba / rugi.
ALTER TABLE koperasi_barang ADD COLUMN IF NOT EXISTS depo_air BOOLEAN NOT NULL DEFAULT false;
UPDATE koperasi_barang SET depo_air = true WHERE kode = 'K0188' AND NOT depo_air;
ALTER TABLE koperasi_tx ADD COLUMN IF NOT EXISTS depo TEXT;
CREATE OR REPLACE FUNCTION koperasi_tx_depo() RETURNS trigger AS $$
BEGIN
  IF NEW.depo IS NULL AND NEW.jenis = 'JUAL' AND EXISTS (SELECT 1 FROM koperasi_barang b WHERE b.kode = NEW.barang_kode AND b.depo_air) THEN
    -- The buyer's estate; one without an estate (an instansi) by its kode / name (FRS..., "Kantor Firus").
    NEW.depo := COALESCE((SELECT CASE WHEN upper(COALESCE(NULLIF(k.estate, ''), a.estate, '')) = 'FIRUS'
                                        OR (COALESCE(NULLIF(k.estate, ''), a.estate, '') = '' AND (a.kode LIKE 'FRS%' OR upper(a.nama) LIKE '%FIRUS%'))
                                      THEN 'FIRUS' ELSE 'NILAM' END
                            FROM koperasi_anggota a LEFT JOIN karyawan k ON UPPER(REPLACE(k.nik, ' ', '')) = a.kode WHERE a.kode = NEW.anggota_kode LIMIT 1), 'NILAM');
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_koperasi_tx_depo ON koperasi_tx;
CREATE TRIGGER trg_koperasi_tx_depo BEFORE INSERT OR UPDATE OF barang_kode ON koperasi_tx FOR EACH ROW EXECUTE FUNCTION koperasi_tx_depo();
UPDATE koperasi_tx t SET depo = CASE WHEN upper(COALESCE(NULLIF(k.estate, ''), a.estate, '')) = 'FIRUS'
                                         OR (COALESCE(NULLIF(k.estate, ''), a.estate, '') = '' AND (a.kode LIKE 'FRS%' OR upper(a.nama) LIKE '%FIRUS%'))
                                       THEN 'FIRUS' ELSE 'NILAM' END
  FROM koperasi_barang b, koperasi_anggota a LEFT JOIN karyawan k ON UPPER(REPLACE(k.nik, ' ', '')) = a.kode
 WHERE b.kode = t.barang_kode AND b.depo_air AND a.kode = t.anggota_kode AND t.jenis = 'JUAL' AND t.depo IS NULL;
UPDATE koperasi_tx t SET depo = 'NILAM' FROM koperasi_barang b WHERE b.kode = t.barang_kode AND b.depo_air AND t.jenis = 'JUAL' AND t.depo IS NULL;
CREATE TABLE IF NOT EXISTS depo_air_biaya (
  id SERIAL PRIMARY KEY,
  depo TEXT NOT NULL,
  periode TEXT NOT NULL,
  tanggal_iso TEXT NOT NULL,
  kategori TEXT NOT NULL,
  keterangan TEXT NOT NULL DEFAULT '',
  jumlah DOUBLE PRECISION NOT NULL,
  evidence_id UUID,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_depo_biaya ON depo_air_biaya(depo, periode);

-- Permintaan Obat, BMHP dan Alat Medis (Klinik > Permintaan Obat): a request letter of one klinik to the
-- head office, drafted from the klinik's stock (saran = enough for N months of its average use, at least the
-- buffer, in kemasan where the obat has one), printed with the kop and four signatures. nomor =
-- 001/PMT-OBAT/KLINIK-<KLINIK>/MM/YYYY (urut per klinik and year). status DRAFT (still edited) -> DIAJUKAN
-- (sent; then only the fulfilment is recorded). ttd = the four signatories {dibuat, diketahui, disetujui1,
-- disetujui2: {nama, jabatan}}; a new request takes them from the klinik's last one.
CREATE TABLE IF NOT EXISTS klinik_permintaan (
  id SERIAL PRIMARY KEY,
  klinik TEXT NOT NULL,
  urut INTEGER NOT NULL,
  nomor TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  periode TEXT NOT NULL DEFAULT '',
  departemen TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  catatan TEXT NOT NULL DEFAULT '',
  ttd JSONB NOT NULL DEFAULT '{}'::jsonb,
  user_id INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  diajukan_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_klinik_permintaan ON klinik_permintaan(klinik, tanggal);
-- One requested item: an obat of the master (obat_kode) or a free item (obat_kode NULL); jumlah in `satuan`
-- (BOX / BOTOL ... as on the form), stok_text = the stock written in Keterangan/Stok ("300 TAB", "KOSONG").
-- Fulfilment per item: status MENUNGGU / APPROVED / SEBAGIAN / DITOLAK, dipenuhi (same unit), tanggal_pemenuhan.
CREATE TABLE IF NOT EXISTS klinik_permintaan_line (
  id SERIAL PRIMARY KEY,
  permintaan_id INTEGER NOT NULL REFERENCES klinik_permintaan(id) ON DELETE CASCADE,
  urut INTEGER NOT NULL DEFAULT 0,
  obat_kode TEXT REFERENCES obat(kode) ON UPDATE CASCADE ON DELETE SET NULL,
  nama TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT '',
  jumlah DOUBLE PRECISION NOT NULL,
  urgensi TEXT NOT NULL DEFAULT 'MEDIUM',
  stok DOUBLE PRECISION,
  stok_text TEXT NOT NULL DEFAULT '',
  keterangan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'MENUNGGU',
  dipenuhi DOUBLE PRECISION,
  tanggal_pemenuhan TEXT
);
CREATE INDEX IF NOT EXISTS idx_klinik_permintaan_line ON klinik_permintaan_line(permintaan_id);

-- Dokumen & Link: dikunci = only an account with Kelola semua Dokumen (or a Super User) changes / deletes it,
-- not even the one who added it.
ALTER TABLE dokumen_link ADD COLUMN IF NOT EXISTS dikunci BOOLEAN NOT NULL DEFAULT false;

-- Daftar SOP: the SOPs a plantation needs, grouped per bagian ('01'..'14' as in the ISPO / RSPO checklist,
-- 'UMUM' for the rest). audit = almost always checked at an ISPO / RSPO audit (the star). status BELUM (not
-- written yet) / DRAFT / BERLAKU (signed, in force) / REVISI (being revised); url = the file once it exists.
-- Seen with Lihat Daftar SOP; added / changed with Ubah (sop.edit) while not dikunci; locked / unlocked with
-- Kunci (sop.kunci). Seeded once, while the table is empty.
CREATE TABLE IF NOT EXISTS sop (
  id SERIAL PRIMARY KEY,
  bagian TEXT NOT NULL DEFAULT 'UMUM',
  urut INTEGER NOT NULL DEFAULT 0,
  judul TEXT NOT NULL,
  audit BOOLEAN NOT NULL DEFAULT false,
  no_dokumen TEXT NOT NULL DEFAULT '',
  revisi TEXT NOT NULL DEFAULT '',
  tgl_berlaku TEXT NOT NULL DEFAULT '',
  pic TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'BELUM',
  url TEXT NOT NULL DEFAULT '',
  keterangan TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sop_bagian ON sop(bagian, urut);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM sop) THEN
    INSERT INTO sop (bagian, urut, judul, audit, keterangan) VALUES
      ('01', 1, 'Survei, pemetaan & penataan blok', false, ''),
      ('01', 2, 'Pembukaan lahan tanpa bakar (zero burning)', true, ''),
      ('01', 3, 'Identifikasi & pengelolaan area NKT/HCV', true, ''),
      ('01', 4, 'Pembuatan jalan, jembatan, parit & drainase', false, ''),
      ('01', 5, 'Teras & konservasi tanah di lahan miring', false, ''),
      ('01', 6, 'Penanaman tanaman penutup tanah (LCC)', false, ''),
      ('02', 1, 'Penerimaan & seleksi kecambah', false, ''),
      ('02', 2, 'Pre-nursery & main nursery', false, ''),
      ('02', 3, 'Penyiraman, pemupukan & pengendalian hama-penyakit bibit', false, ''),
      ('02', 4, 'Seleksi dan pembuangan bibit abnormal (culling)', false, ''),
      ('03', 1, 'Pancang & lubang tanam', false, ''),
      ('03', 2, 'Angkut bibit & penanaman', false, ''),
      ('03', 3, 'Penyisipan', false, ''),
      ('03', 4, 'Kastrasi & sanitasi TBM', false, ''),
      ('04', 1, 'Perawatan piringan, pasar pikul & gawangan (manual/kimia)', false, ''),
      ('04', 2, 'Penunasan (pruning)', false, ''),
      ('04', 3, 'Pemupukan: rekomendasi, aplikasi & pengawasan', false, ''),
      ('04', 4, 'Perawatan jalan dan saluran air', false, ''),
      ('04', 5, 'Pengelolaan tata air di lahan gambut', true, 'Jika ada lahan gambut'),
      ('05', 1, 'Sensus & pengendalian ulat api/kantong, tikus, Oryctes', false, ''),
      ('05', 2, 'Pengendalian Ganoderma', false, ''),
      ('05', 3, 'Pengendalian hama terpadu (PHT)', true, ''),
      ('05', 4, 'Penggunaan, pencampuran & penyimpanan pestisida', true, ''),
      ('06', 1, 'Kriteria matang panen & rotasi panen', false, ''),
      ('06', 2, 'Pembagian ancak & pengutipan brondolan', false, ''),
      ('06', 3, 'Pengelolaan TPH & penilaian mutu buah (grading)', false, ''),
      ('06', 4, 'Angkut TBS ke PKS & penanganan buah restan', false, ''),
      ('06', 5, 'Taksasi produksi & AKP', false, ''),
      ('07', 1, 'Sensus pokok', false, ''),
      ('07', 2, 'Pengambilan sampel daun (LSU) & tanah', false, ''),
      ('07', 3, 'Pencatatan curah hujan', false, ''),
      ('07', 4, 'Peremajaan (replanting)', false, ''),
      ('08', 1, 'Penerimaan, timbang & sortasi TBS', false, ''),
      ('08', 2, 'Proses dari perebusan, threshing, press, klarifikasi sampai stasiun kernel', false, ''),
      ('08', 3, 'Pengoperasian boiler & water treatment', false, ''),
      ('08', 4, 'Laboratorium mutu (ALB, kadar air, kotoran, losses)', false, ''),
      ('08', 5, 'Penimbunan & pengiriman CPO/PK', false, ''),
      ('08', 6, 'Pengelolaan limbah cair (POME) & land application', true, ''),
      ('08', 7, 'Pembelian TBS pihak ketiga & ketertelusuran (traceability)', true, ''),
      ('09', 1, 'Perawatan kendaraan, alat berat & genset', false, ''),
      ('09', 2, 'Pengelolaan BBM', false, ''),
      ('09', 3, 'Penerimaan, penyimpanan & pengeluaran barang', false, ''),
      ('09', 4, 'Stock opname', false, ''),
      ('09', 5, 'Pengadaan barang & jasa', false, ''),
      ('10', 1, 'Identifikasi bahaya & penilaian risiko (HIRA)', true, ''),
      ('10', 2, 'Penggunaan APD', true, ''),
      ('10', 3, 'Pencegahan & penanggulangan kebakaran lahan (Karhutla)', true, ''),
      ('10', 4, 'Tanggap darurat & P3K', true, ''),
      ('10', 5, 'Pelaporan & investigasi kecelakaan', true, ''),
      ('10', 6, 'Pengelolaan limbah B3', true, ''),
      ('11', 1, 'Pelaksanaan RKL-RPL', true, ''),
      ('11', 2, 'Perlindungan sempadan sungai & satwa dilindungi', true, ''),
      ('11', 3, 'Pengelolaan sampah domestik', true, ''),
      ('11', 4, 'Perhitungan emisi gas rumah kaca', true, ''),
      ('12', 1, 'Rekrutmen & kontrak kerja', false, ''),
      ('12', 2, 'Absensi, premi & pengupahan borongan', false, ''),
      ('12', 3, 'Pelatihan & kompetensi', false, ''),
      ('12', 4, 'Disiplin & sanksi', false, ''),
      ('12', 5, 'Larangan pekerja anak, kerja paksa & diskriminasi', true, ''),
      ('12', 6, 'Kebebasan berserikat & perundingan bipartit', false, ''),
      ('13', 1, 'Mekanisme penanganan keluhan', true, ''),
      ('13', 2, 'Persetujuan masyarakat sebelum ada kegiatan di lahan mereka (FPIC)', true, ''),
      ('13', 3, 'Pembebasan lahan & ganti rugi', true, ''),
      ('13', 4, 'Pembinaan plasma / kemitraan petani', true, ''),
      ('13', 5, 'Program CSR', true, ''),
      ('14', 1, 'Kas kebun & payroll', false, ''),
      ('14', 2, 'Administrasi kegiatan harian (buku mandor, BKM, laporan harian)', false, ''),
      ('14', 3, 'Pengelolaan aset', false, ''),
      ('14', 4, 'Keamanan kebun & pencegahan pencurian TBS', false, ''),
      ('14', 5, 'Pengendalian dokumen & rekaman', true, '');
  END IF;
END $$;

-- Daftar SOP: dikunci = only an account with Kunci Daftar SOP (or a Super User) changes / deletes it.
ALTER TABLE sop ADD COLUMN IF NOT EXISTS dikunci BOOLEAN NOT NULL DEFAULT false;

-- Daftar SOP: isi = the SOP written in the app, per section (tujuan, ruang_lingkup, referensi, definisi,
-- tanggung_jawab, prosedur, rekaman, lampiran) plus who signs it (disusun / diperiksa / disetujui, each nama
-- and jabatan); printed / exported to Word from the SOP's page. '{}' = not written in the app (only the link).
ALTER TABLE sop ADD COLUMN IF NOT EXISTS isi JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Permintaan Obat approval: set (Approved / Sebagian / Ditolak) only with Approve Permintaan Obat
-- (klinik.permintaan_approve); Sebagian and Ditolak need an alasan. approval_oleh / approval_at = who set the
-- status last and when.
ALTER TABLE klinik_permintaan_line ADD COLUMN IF NOT EXISTS alasan TEXT NOT NULL DEFAULT '';
ALTER TABLE klinik_permintaan_line ADD COLUMN IF NOT EXISTS approval_oleh TEXT;
ALTER TABLE klinik_permintaan_line ADD COLUMN IF NOT EXISTS approval_at TIMESTAMPTZ;

-- Permintaan Obat: digital sign-off, the boxes in any order - dibuat (Manager Estate), diketahui (GM Finance & Audit),
-- disetujui1 (Corporate GM Plantation), disetujui2 (Head of Business Unit) - each by an account with that
-- level's tick (klinik.ttd_<level>). approval = { level: { nama, jabatan, user_id, at } }; once all four
-- signed the status goes DIAJUKAN -> DISETUJUI and the items can be approved / fulfilled. A refusal (with
-- alasan) sends it back to DRAFT, clears the signatures and is kept in tolak { level, nama, alasan, at }.
ALTER TABLE klinik_permintaan ADD COLUMN IF NOT EXISTS approval JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE klinik_permintaan ADD COLUMN IF NOT EXISTS tolak JSONB;

-- Berita Acara Pemusnahan signed in the app. ttd = { peran: { cara, nama, jabatan, user_id, at, gambar?, input_oleh? } }
-- for pj (yang menyerahkan: the account that made it, signed when made), mengetahui (the Estate Manager / Ketua:
-- an account with Setujui Berita Acara, approving while MENUNGGU - or refusing, which cancels the BA), then at the
-- destruction pelaksana, saksi1, saksi2: cara AKUN (the account signing) or LAYAR (drawn on the screen, gambar =
-- PNG data URL, input_oleh = the account holding the device). Tutup needs those three. A BA made before this has
-- ttd '{}' and keeps its WhatsApp-capture approval.
ALTER TABLE berita_acara ADD COLUMN IF NOT EXISTS ttd JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Permintaan Obat item approval in tiers: approval_level = the rank of who decided it last (0 = Approve
-- Permintaan Obat only, 1 = Diketahui / Finance, 2 = Disetujui 1 / GM, 3 = Disetujui 2 / Head, 4 = Super User).
-- An account may change an item decided at its own rank or below, never one decided higher up.
ALTER TABLE klinik_permintaan_line ADD COLUMN IF NOT EXISTS approval_level INTEGER NOT NULL DEFAULT 0;

-- Permintaan Obat: disetujui = how much of the item was approved (APPROVED = jumlah, DITOLAK = 0, SEBAGIAN = typed,
-- more than 0 and less than jumlah; NULL while MENUNGGU), set with the status; dipenuhi = what actually arrived.
ALTER TABLE klinik_permintaan_line ADD COLUMN IF NOT EXISTS disetujui DOUBLE PRECISION;
UPDATE klinik_permintaan_line SET disetujui = CASE status WHEN 'APPROVED' THEN jumlah WHEN 'DITOLAK' THEN 0 END
 WHERE disetujui IS NULL AND status IN ('APPROVED', 'DITOLAK');

-- Rencana Kerja Harian of the units: per day where a unit works (lokasi) and on what (pekerjaan), besides its
-- kondisi; and who operates it (operator, on the unit).
ALTER TABLE kendaraan_harian ADD COLUMN IF NOT EXISTS lokasi TEXT NOT NULL DEFAULT '';
ALTER TABLE kendaraan_harian ADD COLUMN IF NOT EXISTS pekerjaan TEXT NOT NULL DEFAULT '';
ALTER TABLE kendaraan_unit ADD COLUMN IF NOT EXISTS operator TEXT NOT NULL DEFAULT '';

-- Stok opname: the people of the Berita Acara one by one with their jabatan - pihak = { tim: [{nama, jabatan}],
-- saksi: [{nama, jabatan}], pemegang: {nama, jabatan}, penyetuju: {user_id, nama, jabatan} }. tim / saksi / pemegang
-- keep the names joined (older opnames, the checks). With a penyetuju only that account (or a Super User) approves.
ALTER TABLE opname ADD COLUMN IF NOT EXISTS pihak JSONB NOT NULL DEFAULT '{}'::jsonb;

-- BBM: beban of a Stock Out - OPEX (operasional) or CAPEX (investasi / proyek); '' = not marked yet.
ALTER TABLE bbm_log ADD COLUMN IF NOT EXISTS beban TEXT NOT NULL DEFAULT '';

-- Permintaan Barang Koperasi: the koperasi's order list to the purchasing side (was an Excel sheet): per line the
-- barang (kode of koperasi_barang when it is one, else free), jenis / type, jumlah in a satuan (DUS / PACK ...), isi per
-- satuan; tgl_masuk typed when it came in another way - else it is the first Stock In of that kode on / after the
-- request's tanggal. ttd = { dibuat: {nama, jabatan}, diketahui: {nama, jabatan} }.
CREATE TABLE IF NOT EXISTS koperasi_permintaan (
  id SERIAL PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  urut INTEGER NOT NULL,
  nomor TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT '',
  ttd JSONB NOT NULL DEFAULT '{}'::jsonb,
  user_id INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_koperasi_permintaan ON koperasi_permintaan(koperasi, tanggal);
CREATE TABLE IF NOT EXISTS koperasi_permintaan_line (
  id SERIAL PRIMARY KEY,
  permintaan_id INTEGER NOT NULL REFERENCES koperasi_permintaan(id) ON DELETE CASCADE,
  urut INTEGER NOT NULL DEFAULT 0,
  barang_kode TEXT,
  nama TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT '',
  jumlah DOUBLE PRECISION NOT NULL,
  satuan TEXT NOT NULL DEFAULT '',
  isi DOUBLE PRECISION,
  tgl_masuk TEXT
);
CREATE INDEX IF NOT EXISTS idx_koperasi_permintaan_line ON koperasi_permintaan_line(permintaan_id);
CREATE INDEX IF NOT EXISTS idx_koperasi_permintaan_line_kode ON koperasi_permintaan_line(barang_kode);
-- Its signatures, signed in the app: status DRAFT -> DIAJUKAN (Ajukan: the koperasi signs Dibuat oleh) -> DISETUJUI (HR,
-- with Pelunasan Koperasi, signs Diketahui oleh) or DITOLAK (tolak = {user_id, nama, alasan, at}; fixed and sent again).
-- approval = { dibuat: {user_id, nama, at}, diketahui: {user_id, nama, at} }.
ALTER TABLE koperasi_permintaan ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'DRAFT';
ALTER TABLE koperasi_permintaan ADD COLUMN IF NOT EXISTS approval JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE koperasi_permintaan ADD COLUMN IF NOT EXISTS tolak JSONB;

-- Wrong passwords at login (username in lower case, the address it came from), counted over 15 minutes to slow down
-- password guessing; cleared by a right password, dropped after a day.
CREATE TABLE IF NOT EXISTS login_gagal (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_gagal ON login_gagal(ip, at);

-- Pengajuan Koreksi Stok: an admin with Edit of Gudang / Klinik (not a Super User) asks for a Koreksi Stok of one
-- barang / obat; the stock moves only once someone else with "Setujui Koreksi Stok" (HR, akunting...) or a Super User
-- approves it. sebelum / sesudah = the stock per expiry date ([{exp, qty}], exp '' for a gudang barang) as counted;
-- the approval books the difference (sesudah - sebelum) as a Koreksi Stok, so movements in between stay counted.
-- One waiting request per barang at a time.
CREATE TABLE IF NOT EXISTS koreksi_pengajuan (
  id SERIAL PRIMARY KEY,
  module TEXT NOT NULL CHECK (module IN ('GUDANG', 'KLINIK', 'PUPUK')),
  estate TEXT NOT NULL,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL DEFAULT '',
  satuan TEXT NOT NULL DEFAULT '',
  sebelum JSONB NOT NULL,
  sesudah JSONB NOT NULL,
  alasan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'MENUNGGU' CHECK (status IN ('MENUNGGU', 'DISETUJUI', 'DITOLAK', 'BATAL')),
  diajukan_oleh INTEGER,
  diajukan_nama TEXT NOT NULL DEFAULT '',
  diajukan_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  diperiksa_oleh INTEGER,
  diperiksa_nama TEXT NOT NULL DEFAULT '',
  diperiksa_at TIMESTAMPTZ,
  diperiksa_catatan TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_koreksi_menunggu ON koreksi_pengajuan(module, estate, kode) WHERE status = 'MENUNGGU';
CREATE INDEX IF NOT EXISTS idx_koreksi_status ON koreksi_pengajuan(status, estate);
-- Koreksi Stok Pupuk (2026-11-25): a pupuk jenis is the kode, booked as a koreksi row on pupuk_log's running saldo.
ALTER TABLE koreksi_pengajuan DROP CONSTRAINT IF EXISTS koreksi_pengajuan_module_check;
ALTER TABLE koreksi_pengajuan ADD CONSTRAINT koreksi_pengajuan_module_check CHECK (module IN ('GUDANG', 'KLINIK', 'PUPUK'));

-- Permintaan Barang Klinik (non-obat, e.g. a printer): the klinik's letter as its template (kop, Nomor typed by hand,
-- Perihal, Kepada Yth, cc, Dari, keperluan, the barang table, Dimohon / Diperiksa / Disetujui Oleh).
-- kepada / dari = { nama, jabatan }, cc = [{ nama, jabatan }], items = [{ nama, type, qty, satuan, keterangan }],
-- ttd = the names planned in the three boxes { dimohon, diperiksa, disetujui: { nama } }. Signed in the app in that
-- order once sent (DRAFT -> DIAJUKAN -> DISETUJUI): approval = { box: { nama, user_id, at } } - or from the paper letter
-- signed in full and uploaded (box { nama, at, offline, fotos, upload_oleh }). A refusal (with alasan) sends it back
-- to DRAFT, clears the signatures and is kept in tolak { level, nama, alasan, at }.
CREATE TABLE IF NOT EXISTS klinik_surat_barang (
  id SERIAL PRIMARY KEY,
  klinik TEXT NOT NULL,
  nomor TEXT NOT NULL DEFAULT '',
  tanggal TEXT NOT NULL,
  perihal TEXT NOT NULL DEFAULT '',
  kepada JSONB NOT NULL DEFAULT '{}'::jsonb,
  cc JSONB NOT NULL DEFAULT '[]'::jsonb,
  dari JSONB NOT NULL DEFAULT '{}'::jsonb,
  keperluan TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  ttd JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  approval JSONB NOT NULL DEFAULT '{}'::jsonb,
  tolak JSONB,
  user_id INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  diajukan_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_klinik_surat_barang ON klinik_surat_barang(klinik, tanggal);

-- Koperasi Input Banyak saved half-way (Simpan draft) and opened again later, from any device, by any koperasi admin:
-- jenis BELI (Stock In; one draft per tanda terima barang masuk) / JUAL; judul = its name (e.g. the tanda terima);
-- data = { tanggal, update_harga, rows: [the grid's cells] }. Deleted when its Input Banyak is saved.
CREATE TABLE IF NOT EXISTS koperasi_draft (
  id SERIAL PRIMARY KEY,
  koperasi TEXT NOT NULL DEFAULT 'NILAM',
  jenis TEXT NOT NULL,
  judul TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  n_baris INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER,
  dibuat_oleh TEXT NOT NULL DEFAULT '',
  diubah_oleh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_koperasi_draft ON koperasi_draft(koperasi, jenis, updated_at DESC);

-- Tenaga Kerja & Areal KNS / WJA: a dashboard of the workers and the area since the estate began, from the BKM (Buku Kerja
-- Mandor) Excel of each afdeling (e.g. WJA Lubakan), uploaded per month on the page. Only its sheets BKM, Data Karyawan
-- and Data Blok are read; no upah / KTP is kept.
-- tk_bkm = one row per worker per day: absensi, the work of the day (PRUNING / MANUAL SLASHING / MANDOR / DRIVER ...),
-- blok, pokok pruned, Ha perawatan, janjang / kg panen. An upload replaces the afdeling's rows of the months in the file.
-- tk_pekerja = Data Karyawan (by NIK); tk_blok = Data Blok (Ha, pokok, tahun tanam, kondisi) - both from the newest upload.
CREATE TABLE IF NOT EXISTS tk_pekerja (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  nik TEXT NOT NULL,
  nama TEXT NOT NULL,
  jabatan TEXT NOT NULL DEFAULT '',
  kategori TEXT NOT NULL DEFAULT '',
  perjanjian TEXT NOT NULL DEFAULT '',
  afdeling TEXT NOT NULL DEFAULT '',
  lokasi TEXT NOT NULL DEFAULT '',
  gol TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  pendidikan TEXT NOT NULL DEFAULT '',
  asal TEXT NOT NULL DEFAULT '',
  tmk DATE,
  tgl_keluar DATE,
  keluar_ket TEXT NOT NULL DEFAULT '',
  periode_awal TEXT NOT NULL DEFAULT '',
  periode_akhir TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tk_pekerja_nik ON tk_pekerja(estate, upper(nik));
-- Data Karyawan's Status (ACTIVE / OUT).
ALTER TABLE tk_pekerja ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT '';
-- The first version (Laporan Personalia upload, areal typed by hand) is replaced by the BKM: its upload log and areal go.
DROP TABLE IF EXISTS tk_areal;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'tk_upload' AND column_name = 'n_keluar') THEN
    DROP TABLE tk_upload;
  END IF;
END $$;
-- One row per uploaded BKM file.
CREATE TABLE IF NOT EXISTS tk_upload (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  afdeling TEXT NOT NULL DEFAULT '',
  bulan TEXT NOT NULL DEFAULT '',
  nama_file TEXT NOT NULL DEFAULT '',
  n_bkm INTEGER NOT NULL DEFAULT 0,
  n_karyawan INTEGER NOT NULL DEFAULT 0,
  n_blok INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER,
  oleh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tk_upload ON tk_upload(estate, created_at DESC);
CREATE TABLE IF NOT EXISTS tk_bkm (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  afdeling TEXT NOT NULL DEFAULT '',
  tanggal DATE NOT NULL,
  nik TEXT NOT NULL,
  nama TEXT NOT NULL DEFAULT '',
  divisi TEXT NOT NULL DEFAULT '',
  jabatan TEXT NOT NULL DEFAULT '',
  kode_hari TEXT NOT NULL DEFAULT '',
  absensi TEXT NOT NULL DEFAULT '',
  pekerjaan TEXT NOT NULL DEFAULT '',
  blok TEXT NOT NULL DEFAULT '',
  pokok DOUBLE PRECISION NOT NULL DEFAULT 0,
  blok2 TEXT NOT NULL DEFAULT '',
  pokok2 DOUBLE PRECISION NOT NULL DEFAULT 0,
  luas_ha DOUBLE PRECISION NOT NULL DEFAULT 0,
  janjang DOUBLE PRECISION NOT NULL DEFAULT 0,
  kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  lembur_jam DOUBLE PRECISION NOT NULL DEFAULT 0,
  keterangan TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_tk_bkm_tanggal ON tk_bkm(estate, afdeling, tanggal);
CREATE INDEX IF NOT EXISTS idx_tk_bkm_nik ON tk_bkm(estate, upper(nik));
CREATE TABLE IF NOT EXISTS tk_blok (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  afdeling TEXT NOT NULL DEFAULT '',
  kebun TEXT NOT NULL DEFAULT '',
  divisi TEXT NOT NULL DEFAULT '',
  blok TEXT NOT NULL,
  tahun_tanam INTEGER,
  ha DOUBLE PRECISION,
  pokok DOUBLE PRECISION,
  sph DOUBLE PRECISION,
  berat_ha DOUBLE PRECISION,
  sedang_ha DOUBLE PRECISION,
  ringan_ha DOUBLE PRECISION
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tk_blok ON tk_blok(estate, afdeling, upper(blok));
-- The Google Sheet of an estate's BKM (shared "anyone with the link"), read again by the Refresh button or by itself when
-- the page is opened and terakhir_sync is old (see tkSync.ts): what it last brought (bulan, hasil) or its error (sync_ok).
CREATE TABLE IF NOT EXISTS tk_sumber (
  id SERIAL PRIMARY KEY,
  estate TEXT NOT NULL,
  afdeling TEXT NOT NULL,
  sheet_id TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  judul TEXT NOT NULL DEFAULT '',
  bulan TEXT NOT NULL DEFAULT '',
  terakhir_sync TIMESTAMPTZ,
  sync_ok BOOLEAN,
  hasil TEXT NOT NULL DEFAULT '',
  sync_oleh TEXT NOT NULL DEFAULT '',
  dibuat_oleh TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tk_sumber ON tk_sumber(estate, sheet_id);

-- Penjualan BBM ke kontraktor: one station per PT (AKSS = Nilam / Firus / Zamrud, WJA, KNS), each with its own tank
-- (not the estates' operational BBM). Stock of a station = its MASUK / KOREKSI rows (jual_bbm_stok) minus the liters of
-- its notas that are not BATAL. A nota's harga is the station's price for that jenis on its day (jual_bbm_harga, kept
-- with its history so older notas keep theirs); TUNAI notas are paid at once, TEMPO ones by jual_bbm_bayar rows.
CREATE TABLE IF NOT EXISTS jual_bbm_kontraktor (
  id SERIAL PRIMARY KEY,
  pt TEXT NOT NULL,
  nama TEXT NOT NULL,
  perusahaan TEXT NOT NULL DEFAULT '',
  kontak TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  aktif BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jual_bbm_kontraktor_pt ON jual_bbm_kontraktor(pt);
CREATE TABLE IF NOT EXISTS jual_bbm_harga (
  id SERIAL PRIMARY KEY,
  pt TEXT NOT NULL,
  jenis_bbm TEXT NOT NULL,
  harga NUMERIC(14, 2) NOT NULL,
  berlaku_mulai TEXT NOT NULL,
  user_id INTEGER,
  oleh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jual_bbm_harga ON jual_bbm_harga(pt, jenis_bbm, berlaku_mulai);
CREATE TABLE IF NOT EXISTS jual_bbm_stok (
  id SERIAL PRIMARY KEY,
  pt TEXT NOT NULL,
  jenis_bbm TEXT NOT NULL,
  tanggal_iso TEXT NOT NULL,
  tipe TEXT NOT NULL CHECK (tipe IN ('MASUK', 'KOREKSI')),
  liter DOUBLE PRECISION NOT NULL,
  no_do TEXT NOT NULL DEFAULT '',
  keterangan TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  oleh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jual_bbm_stok ON jual_bbm_stok(pt, jenis_bbm, tanggal_iso);
CREATE TABLE IF NOT EXISTS jual_bbm_nota (
  id SERIAL PRIMARY KEY,
  pt TEXT NOT NULL,
  nomor TEXT NOT NULL UNIQUE,
  tanggal_iso TEXT NOT NULL,
  kontraktor_id INTEGER NOT NULL REFERENCES jual_bbm_kontraktor(id),
  unit TEXT NOT NULL DEFAULT '',
  jenis_bbm TEXT NOT NULL,
  liter DOUBLE PRECISION NOT NULL,
  hm_km TEXT NOT NULL DEFAULT '',
  harga NUMERIC(14, 2) NOT NULL,
  total NUMERIC(16, 2) NOT NULL,
  metode TEXT NOT NULL CHECK (metode IN ('TUNAI', 'TEMPO')),
  dibayar NUMERIC(16, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'BELUM' CHECK (status IN ('BELUM', 'LUNAS', 'BATAL')),
  catatan TEXT NOT NULL DEFAULT '',
  batal_alasan TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  oleh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jual_bbm_nota ON jual_bbm_nota(pt, tanggal_iso);
CREATE INDEX IF NOT EXISTS idx_jual_bbm_nota_kontraktor ON jual_bbm_nota(kontraktor_id);
CREATE TABLE IF NOT EXISTS jual_bbm_bayar (
  id SERIAL PRIMARY KEY,
  nota_id INTEGER NOT NULL REFERENCES jual_bbm_nota(id),
  tanggal_iso TEXT NOT NULL,
  jumlah NUMERIC(16, 2) NOT NULL,
  cara TEXT NOT NULL DEFAULT 'TRANSFER',
  catatan TEXT NOT NULL DEFAULT '',
  user_id INTEGER,
  oleh TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jual_bbm_bayar ON jual_bbm_bayar(nota_id);

-- Nama lain of a barang (how the field writes it, e.g. 'SOK' for 'SOCKET'): found by search like its nama.
ALTER TABLE items ADD COLUMN IF NOT EXISTS alias TEXT NOT NULL DEFAULT '';

-- Lock the database to this app's server: Supabase also exposes every public table through its REST API to the anon /
-- authenticated roles. The app never uses them (its server connects as postgres, which RLS doesn't apply to; photos use
-- the service key), so: RLS on for every table (no policies = nothing for those roles), their rights taken back, and the
-- same for tables / sequences / functions made later. Kept at the end so every table above is covered.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
