// Isi dari foto: a photo of a handwritten / phone-notes list of barang (the kind sent in WhatsApp before a Stock In)
// read by Claude, each line matched to the master barang. Two calls: the first reads the lines off the photo; the
// server then looks up candidates in `items` for each line (loose word match), and the second picks the kode per line
// from those candidates only - so the 4000-item master never goes into a prompt. Nothing is saved here: the lines go
// back to the Input Banyak form, where the admin checks them before Simpan.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

const MODEL = "claude-opus-5-5";

export type Kandidat = { kode: string; nama: string; satuan: string; stok: number };
export type ScanLine = { teks: string; nama: string; qty: number | null; satuan: string; kode: string | null; alasan: string; kandidat: Kandidat[] };

const Baca = z.object({
  baris: z.array(
    z.object({
      teks: z.string().describe("The line exactly as written, e.g. '5.King nepel galpanis 1 1/2 2 pcs'"),
      nama: z.string().describe("The barang name with its size, without the line number and without the quantity, e.g. 'King nepel galpanis 1 1/2'"),
      qty: z.number().nullable().describe("How many, as a number (2, 0.5); null if no quantity is written"),
      satuan: z.string().describe("The unit written for the quantity (pcs, kaleng, meter, liter, kg...), '' if none"),
    })
  ),
});

const Pilih = z.object({
  pilihan: z.array(
    z.object({
      no: z.number().describe("The line number given in the list"),
      kode: z.string().nullable().describe("The kode of the matching candidate, or null when none of them is the same barang"),
      alasan: z.string().describe("A few words, in Indonesian, why - or what differs (size, material) when null"),
    })
  ),
});

export function scanEnabled() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

let client: Anthropic | null = null;
const claude = () => (client ??= new Anthropic());

// A data URL from the browser (already shrunk by lib/evidence.ts) -> the image block.
function imageBlock(dataUrl: string): Anthropic.Beta.BetaImageBlockParam {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec(dataUrl);
  if (!m) throw new ScanError("Foto tidak terbaca (harus JPG / PNG)");
  return { type: "image", source: { type: "base64", media_type: m[1] as "image/jpeg", data: m[2] } };
}

export class ScanError extends Error {}

async function ask<T extends z.ZodType>(schema: T, content: Anthropic.Beta.BetaContentBlockParam[], system: string): Promise<z.infer<T>> {
  let res;
  try {
    res = await claude().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ScanError("Kunci API Claude tidak valid - hubungi admin sistem");
    if (e instanceof Anthropic.RateLimitError) throw new ScanError("Layanan baca foto sedang sibuk, coba lagi sebentar lagi");
    if (e instanceof Anthropic.APIError) throw new ScanError(`Gagal membaca foto (${e.status ?? "jaringan"})`);
    throw e;
  }
  if (res.stop_reason === "refusal") throw new ScanError("Foto ini tidak bisa dibaca otomatis, isi manual saja");
  if (!res.parsed_output) throw new ScanError("Hasil baca foto tidak lengkap, coba foto yang lebih jelas");
  return res.parsed_output as z.infer<T>;
}

export async function scanBarang(
  dataUrl: string,
  cari: (nama: string) => Promise<Kandidat[]>
): Promise<ScanLine[]> {
  const baca = await ask(
    Baca,
    [imageBlock(dataUrl), { type: "text", text: "Read every barang line in this photo." }],
    "You read photos of item lists for an Indonesian plantation warehouse (Stock In). The lists are written fast, often " +
      "misspelled (galpanis = galvanis, elbo = elbow, nepel = nipple, folow = flow). Return one entry per barang line, in " +
      "order; a heading line that is itself a barang with a quantity (e.g. '1.Pompa solar 1') counts too. Keep sizes such as " +
      "1 1/2 or 2 1/2 in the name. Skip lines that are not barang (dates, signatures, totals)."
  );
  const lines = baca.baris.filter((b) => b.nama.trim()).slice(0, 60);
  if (!lines.length) return [];

  const kandidat = await Promise.all(lines.map((b) => cari(b.nama)));
  const daftar = lines
    .map((b, i) =>
      [
        `${i + 1}. "${b.nama}"${b.satuan ? ` (${b.satuan})` : ""}`,
        ...(kandidat[i].length ? kandidat[i].map((k) => `   - ${k.kode} | ${k.nama} | ${k.satuan}`) : ["   (no candidates)"]),
      ].join("\n")
    )
    .join("\n");
  const pilih = await ask(
    Pilih,
    [{ type: "text", text: `For each line, pick the candidate that is the same barang, or null.\n\n${daftar}` }],
    "You match warehouse list lines to master data codes. Pick a candidate only when it is the same barang: the same kind " +
      "of part, the same size (1 1/2 is not 2 1/2) and the same material when the line names one (galvanis/besi is not PVC). " +
      "Spelling differences don't matter. When no candidate fits, answer null - a wrong match books stock on the wrong barang, " +
      "a null only asks the admin to choose."
  );
  const byNo = new Map(pilih.pilihan.map((p) => [p.no, p]));
  return lines.map((b, i) => {
    const p = byNo.get(i + 1);
    const kode = p?.kode && kandidat[i].some((k) => k.kode === p.kode) ? p.kode : null;
    return { teks: b.teks, nama: b.nama, qty: b.qty, satuan: b.satuan, kode, alasan: p?.alasan ?? "", kandidat: kandidat[i] };
  });
}
