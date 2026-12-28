import { useEffect, useState } from "react";
import { Signature } from "lucide-react";
import { api, errorText, type BeritaAcara, type KopPermintaanRow, type PermintaanMenunggu, type SbBox, type SuratBarang } from "../lib/api";
import { PermintaanForm } from "../components/KopPermintaanTab";
import { Detail } from "../components/KlinikPermintaanTab";
import { SuratBarangDetail } from "../components/KlinikSuratBarang";
import { SB_LABEL, SB_URUT } from "../lib/suratBarang";
import { BaPeriksaModal, jenisKlinik, jenisKoperasi } from "../components/BaPemusnahan";
import { useAuth } from "../context/AuthContext";
import { KoreksiPengajuanList } from "../components/KoreksiPengajuan";
import { BaTtdSaya } from "../components/BaTtdSaya";
import { OpnameTtdSaya } from "../components/OpnameTtd";
import { can, TTD_PERMS } from "../lib/access";
import { TTD_LEVEL_LABEL, TTD_URUT, estateLabel, waktuTtd } from "../lib/permintaanSurat";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

// Persetujuan: what waits for this account's signature - the Permintaan Obat of its kliniks whose next box it has
// the tick for (and hasn't signed another box of), opened with their Tanda Tangan panel; and the Berita Acara
// Pemusnahan of its kliniks / koperasi to approve (Setujui Berita Acara), opened as they print with Setujui / Tolak;
// and for HR (Pelunasan Koperasi) the Permintaan Barang Koperasi sent by the koperasi, opened with Setujui / Tolak.
const tgl = (iso: string) => iso.split("-").reverse().join("/");
// Each list a card with clear lines: a firm border, the title as a header bar (blue stripe on the left), the column
// heads shaded and a line under every row.
const SEKSI = "bg-[var(--bg-card)] border border-[var(--border)] rounded-lg shadow-sm overflow-hidden";
const SEKSI_JUDUL = "text-sm font-semibold text-[var(--text-primary)] px-4 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border)] border-l-4 border-l-[var(--accent-blue)]";
const SEKSI_KEPALA = "bg-[var(--bg-zebra)] text-xs text-[var(--text-secondary)] border-b border-[var(--border)]";
const SEKSI_BARIS = "border-t border-[var(--border-soft)] first:border-t-0 hover:bg-[var(--bg-zebra)] align-top";

export function PersetujuanPage() {
  const [rows, setRows] = useState<PermintaanMenunggu[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const { user } = useAuth();
  const bolehPermintaan = TTD_PERMS.some((p) => can(user, p));
  const bolehBa = can(user, "ba.setujui");
  const [bas, setBas] = useState<BeritaAcara[] | null>(null);
  const [periksa, setPeriksa] = useState<BeritaAcara | null>(null);
  const bolehKop = can(user, "koperasi.pelunasan");
  const bolehKoreksi = can(user, "koreksi.approve");
  // Permintaan Barang Klinik (non-obat): Dimohon Oleh is the klinik staff (Input Klinik), then its two ticks.
  const bolehBarang = ["klinik.input", "klinik.barang_ttd_diperiksa", "klinik.barang_ttd_disetujui"].some((p) => can(user, p));
  const [barang, setBarang] = useState<(SuratBarang & { bisa: SbBox[] })[] | null>(null);
  const [openSb, setOpenSb] = useState<number | null>(null);
  const [kop, setKop] = useState<Awaited<ReturnType<typeof api.kopPermintaanList>> | null>(null);
  const [bukaKop, setBukaKop] = useState<number | null>(null);
  const kopMenunggu: KopPermintaanRow[] = (kop?.rows ?? []).filter(
    (r) => r.status === "DIAJUKAN" && (user?.role === "superuser" || r.approval?.dibuat?.user_id !== user?.id)
  );
  // One error line for every list: cleared at each load, set again by whichever list fails.
  const load = () => {
    setError("");
    if (bolehPermintaan)
      api
        .permintaanMenunggu()
        .then((r) => setRows(r.rows))
        .catch((e) => (setRows([]), setError(errorText(e, "Gagal memuat"))));
    if (bolehBarang)
      api
        .sbMenunggu()
        .then((r) => setBarang(r.rows))
        .catch((e) => (setBarang([]), setError(errorText(e, "Gagal memuat permintaan barang klinik"))));
    if (bolehKop)
      api
        .kopPermintaanList()
        .then(setKop)
        .catch((e) => (setKop({ rows: [], ttd: null, terakhir: [] }), setError(errorText(e, "Gagal memuat permintaan barang koperasi"))));
    if (bolehBa)
      api
        .baMenunggu()
        .then((r) => setBas(r.data))
        .catch((e) => (setBas([]), setError(errorText(e, "Gagal memuat berita acara"))));
  };
  useAutoRefresh(() => open === null && openSb === null && load());
  useEffect(() => {
    if (open === null && openSb === null) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, openSb]);

  if (open !== null) return <Detail id={open} onBack={() => setOpen(null)} />;
  if (openSb !== null) return <SuratBarangDetail id={openSb} onBack={() => setOpenSb(null)} />;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Persetujuan</h1>
        <p className="text-sm text-[var(--text-secondary)]">Dokumen yang menunggu tanda tangan / persetujuan Anda.</p>
      </div>
      {error && <p className="text-sm text-[var(--accent-red)]">{error}</p>}
      <BaTtdSaya />
      <OpnameTtdSaya />
      {bolehKoreksi && <KoreksiPengajuanList />}
      {bolehKop && (
        <section className={`${SEKSI} ${kopMenunggu.length ? "" : "order-last"}`}>
          <h2 className={SEKSI_JUDUL}>
            Permintaan Barang Koperasi{" "}
            {kopMenunggu.length > 0 && <span className="ml-1 text-xs font-normal text-[var(--accent-amber)]">{kopMenunggu.length} menunggu</span>}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={SEKSI_KEPALA}>
                <tr className="text-left">
                  <th className="px-3 py-2">Nomor</th>
                  <th className="px-3 py-2">Tanggal</th>
                  <th className="px-3 py-2 text-right">Barang</th>
                  <th className="px-3 py-2">Diajukan</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {kop === null ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-[var(--text-muted)]">
                      Memuat...
                    </td>
                  </tr>
                ) : !kopMenunggu.length ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-[var(--text-muted)]">
                      Tidak ada permintaan barang yang menunggu persetujuan Anda.
                    </td>
                  </tr>
                ) : (
                  kopMenunggu.map((r) => (
                    <tr key={r.id} className={SEKSI_BARIS}>
                      <td className="px-3 py-2 font-medium">
                        <button onClick={() => setBukaKop(r.id)} className="text-[var(--accent-blue)] hover:underline text-left">
                          {r.nomor}
                        </button>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{tgl(r.tanggal)}</td>
                      <td className="px-3 py-2 text-right">{r.item}</td>
                      <td className="px-3 py-2 text-xs">{r.approval?.dibuat ? `${r.approval.dibuat.nama} · ${waktuTtd(r.approval.dibuat.at)}` : "-"}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => setBukaKop(r.id)}
                          className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[var(--primary)] text-white hover:opacity-90"
                        >
                          <Signature size={15} /> Periksa & setujui
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {bukaKop !== null && kop && (
        <PermintaanForm
          id={bukaKop}
          ttdTerakhir={kop.ttd}
          terakhir={kop.terakhir}
          bisaUbah={false}
          bisaSetujui
          onClose={() => setBukaKop(null)}
          onSaved={load}
        />
      )}
      {bolehBa && (
        <section className={`${SEKSI} ${bas?.length ? "" : "order-last"}`}>
          <h2 className={SEKSI_JUDUL}>
            Berita Acara Pemusnahan{" "}
            {bas && bas.length > 0 && <span className="ml-1 text-xs font-normal text-[var(--accent-amber)]">{bas.length} menunggu</span>}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={SEKSI_KEPALA}>
                <tr className="text-left">
                  <th className="px-3 py-2">Nomor</th>
                  <th className="px-3 py-2">Unit</th>
                  <th className="px-3 py-2">Rencana tgl</th>
                  <th className="px-3 py-2 text-right">Barang</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {bas === null ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-[var(--text-muted)]">
                      Memuat...
                    </td>
                  </tr>
                ) : !bas.length ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-[var(--text-muted)]">
                      Tidak ada berita acara yang menunggu persetujuan Anda.
                    </td>
                  </tr>
                ) : (
                  bas.map((b) => (
                    <tr key={b.id} className={SEKSI_BARIS}>
                      <td className="px-3 py-2 font-medium">
                        <button onClick={() => setPeriksa(b)} className="text-[var(--accent-blue)] hover:underline text-left">
                          {b.nomor}
                        </button>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          dibuat {b.dibuat_nama || "-"} · {waktuTtd(b.created_at)}
                        </p>
                      </td>
                      <td className="px-3 py-2">{b.modul === "KLINIK" ? `Klinik ${estateLabel(b.unit)}` : "Koperasi"}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{tgl(b.tanggal)}</td>
                      <td className="px-3 py-2 text-right">{b.items.length}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => setPeriksa(b)}
                          className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[var(--primary)] text-white hover:opacity-90"
                        >
                          <Signature size={15} /> Periksa & setujui
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {periksa && (
        <BaPeriksaModal
          jenis={periksa.modul === "KLINIK" ? jenisKlinik(periksa.unit) : jenisKoperasi()}
          ba={periksa}
          onClose={() => setPeriksa(null)}
          onDone={() => (setPeriksa(null), load())}
        />
      )}
      {bolehBarang && !!barang?.length && (
        <section className={SEKSI}>
          <h2 className={SEKSI_JUDUL}>
            Permintaan Barang Klinik <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">non-obat · Dimohon → Diperiksa → Disetujui</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={SEKSI_KEPALA}>
                <tr className="text-left">
                  <th className="px-3 py-2">Nomor</th>
                  <th className="px-3 py-2">Klinik</th>
                  <th className="px-3 py-2">Perihal</th>
                  <th className="px-3 py-2">Sudah ditandatangani</th>
                  <th className="px-3 py-2">Giliran Anda</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {barang.map((r) => (
                  <tr key={r.id} className={SEKSI_BARIS}>
                    <td className="px-3 py-2 font-medium">
                      <button onClick={() => setOpenSb(r.id)} className="text-[var(--accent-blue)] hover:underline text-left">
                        {r.nomor}
                      </button>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {tgl(r.tanggal)} · dibuat {r.created_by}
                      </p>
                    </td>
                    <td className="px-3 py-2">Klinik {estateLabel(r.klinik)}</td>
                    <td className="px-3 py-2">{r.perihal}</td>
                    <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">
                      {SB_URUT.filter((k) => r.approval?.[k])
                        .map((k) => `${SB_LABEL[k]}: ${r.approval[k]!.nama}`)
                        .join(" · ") || "-"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="text-xs px-2 py-0.5 rounded-full border border-[var(--accent-amber-border)] text-[var(--accent-amber)] bg-[var(--accent-amber-bg)] whitespace-nowrap">
                        {r.bisa.map((k) => SB_LABEL[k]).join(" / ")}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button onClick={() => setOpenSb(r.id)} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[var(--primary)] text-white hover:opacity-90">
                        <Signature size={15} /> Periksa & tandatangani
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {bolehPermintaan && (
        <section className={`${SEKSI} ${rows?.length ? "" : "order-last"}`}>
          <h2 className={SEKSI_JUDUL}>
            Permintaan Obat <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">4 tanda tangan, urutan bebas</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={SEKSI_KEPALA}>
                <tr className="text-left">
                  <th className="px-3 py-2">Nomor</th>
                  <th className="px-3 py-2">Klinik</th>
                  <th className="px-3 py-2">Tanggal</th>
                  <th className="px-3 py-2 text-right">Item</th>
                  <th className="px-3 py-2">Sudah ditandatangani</th>
                  <th className="px-3 py-2">Giliran Anda</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows === null ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-[var(--text-muted)]">
                      Memuat...
                    </td>
                  </tr>
                ) : !rows.length ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-[var(--text-muted)]">
                      Tidak ada permintaan yang menunggu tanda tangan Anda.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className={SEKSI_BARIS}>
                      <td className="px-3 py-2 font-medium">
                        <button onClick={() => setOpen(r.id)} className="text-[var(--accent-blue)] hover:underline text-left">
                          {r.nomor}
                        </button>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          dibuat {r.created_by}
                          {r.diajukan_at && ` · diajukan ${waktuTtd(r.diajukan_at)}`}
                        </p>
                      </td>
                      <td className="px-3 py-2">Klinik {estateLabel(r.klinik)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{tgl(r.tanggal)}</td>
                      <td className="px-3 py-2 text-right">
                        {r.items}
                        {r.high > 0 && <span className="ml-1 text-[11px] text-[var(--accent-red)]">({r.high} high)</span>}
                      </td>
                      <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">
                        {TTD_URUT.filter((k) => r.approval?.[k])
                          .map((k) => `${TTD_LEVEL_LABEL[k]}: ${r.approval[k]!.nama}`)
                          .join(" · ") || "-"}
                      </td>
                      <td className="px-3 py-2">
                        <span className="text-xs px-2 py-0.5 rounded-full border border-[var(--accent-amber-border)] text-[var(--accent-amber)] bg-[var(--accent-amber-bg)] whitespace-nowrap">
                          {r.bisa.map((k) => TTD_LEVEL_LABEL[k]).join(" / ")}
                          {r.bisa.length === 1 && r.ttd?.[r.bisa[0]]?.jabatan && ` · ${r.ttd[r.bisa[0]].jabatan}`}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => setOpen(r.id)}
                          className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md bg-[var(--primary)] text-white hover:opacity-90"
                        >
                          <Signature size={15} /> Periksa & tandatangani
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
