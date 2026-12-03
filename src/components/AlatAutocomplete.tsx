import { useEffect, useId, useState } from "react";
import { api, type AlatGrup } from "../lib/api";

export type AlatOption = { kode: string; jenis_unit: string; nama: string; grup: AlatGrup };

// The unit group of a BBM lokasi: KNS and WJA have their own units; Nilam / Zamrud / Firus share AKSS's.
export const grupLokasi = (lokasi: string): AlatGrup => {
  const l = lokasi.trim().toUpperCase();
  return l.startsWith("KNS") ? "KNS" : l.startsWith("WJA") ? "WJA" : "AKSS";
};
// A unit of another group typed at this lokasi (allowed: borrowed), said in a line under the field.
export const alatLain = (alat: AlatOption | undefined, lokasi: string) =>
  alat && lokasi && alat.grup !== grupLokasi(lokasi) ? `Unit milik ${alat.grup}, bukan ${grupLokasi(lokasi)}: pastikan memang dipinjam` : "";

// EMERGENCY: BBM used for an emergency, not by a unit (e.g. bakar sarang tawon). Offered at every
// lokasi, with no HM/KM; what it was for goes in Keterangan.
export const KODE_EMERGENCY = "EMERGENCY";
export const LABEL_EMERGENCY = "Pemakaian darurat (cth. bakar sarang tawon) · tanpa HM/KM";
// BANTUAN KE DESA: BBM given to a village (bantuan desa), not used by a company unit. Same as EMERGENCY: every
// lokasi, no HM/KM, the desa / keperluan / penerima go in Keterangan.
export const KODE_BANTUAN_DESA = "BANTUAN KE DESA";
export const LABEL_BANTUAN_DESA = "BBM untuk bantuan ke desa · tanpa HM/KM";
// The codes that are not a unit, with what to write in Keterangan.
export const KODE_KHUSUS = [
  { value: KODE_EMERGENCY, label: LABEL_EMERGENCY, ket: "tulis keperluannya di Keterangan" },
  { value: KODE_BANTUAN_DESA, label: LABEL_BANTUAN_DESA, ket: "tulis nama desa, keperluan dan penerimanya di Keterangan" },
];
export const kodeKhusus = (kode: string) => KODE_KHUSUS.find((k) => k.value === kode.trim().toUpperCase().replace(/\s+/g, " "));
export const isEmergency = (kode: string) => !!kodeKhusus(kode);
// No HM/KM reading: a genset (by its code or its jenis unit in Master Alat Berat), EMERGENCY or BANTUAN KE DESA.
export const tanpaHm = (kode: string, alat?: AlatOption) => /genset/i.test(kode) || alat?.jenis_unit === "GENSET" || isEmergency(kode);

// Kode Kendaraan picked from Master Data Alat Berat (small list, loaded once and filtered by the
// browser); anything else (e.g. KONTRAKTOR) can still be typed. `onAlat` gets the matching unit.
// With `lokasi` the list shows only that lokasi's group (KNS / WJA / AKSS).
export function AlatAutocomplete({
  value,
  onChange,
  onAlat,
  lokasi = "",
}: {
  value: string;
  onChange: (v: string) => void;
  onAlat?: (alat: AlatOption | undefined) => void;
  lokasi?: string;
}) {
  const listId = useId();
  const [options, setOptions] = useState<AlatOption[]>([]);

  useEffect(() => {
    api
      .alatPick("")
      .then(setOptions)
      .catch(() => setOptions([]));
  }, []);

  useEffect(() => {
    onAlat?.(options.find((o) => o.kode.toUpperCase() === value.trim().toUpperCase()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options]);

  return (
    <>
      <input
        list={listId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Pilih atau ketik kode..."
        className="w-full text-sm rounded-md border border-[var(--border)] px-3 py-1.5"
      />
      <datalist id={listId}>
        {options.filter((o) => !lokasi || o.grup === grupLokasi(lokasi)).map((o) => (
          <option key={o.kode} value={o.kode} label={[o.jenis_unit, o.nama].filter(Boolean).join(" · ")} />
        ))}
        {KODE_KHUSUS.map((k) => (
          <option key={k.value} value={k.value} label={k.label} />
        ))}
      </datalist>
    </>
  );
}
