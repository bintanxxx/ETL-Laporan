/**
 * Dashboard lokal (Bun.serve, HTML sisi server). Halaman: Ringkasan, Rincian, Analisis (katalog),
 * Audit (run log, drift, anomali), Rekonsiliasi, Evaluasi (recall injektor), Proses (unggah/jalankan).
 * Saat mulai, berkas dummy dibuat bila belum ada lalu diproses, sehingga dashboard langsung berisi.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analisis, muatKatalog, nilaiFilter } from "./analisis.ts";
import { analisisDb } from "./db/analisis_sql.ts";
import { dataDariDb } from "./db/baca.ts";
import { dbTersedia, koneksi } from "./db/koneksi.ts";
import { idWaktu, muatKeDb } from "./db/muat.ts";
import { evaluasi, muatManifest } from "./evaluasi.ts";
import { dataDariHasil, tulisLaporan } from "./laporan.ts";
import { BULAN_ID, type HasilRun, jalankan } from "./pipeline.ts";
import { berkasDefault } from "./sumber.ts";

const PORT = Number(process.env.PORT ?? 3000);
const PERIODE_AWAL = process.env.PERIODE ?? "2026-08";
type Sumber = "dummy" | "injeksi" | "unggahan";
const DIR: Record<Sumber, string> = { dummy: "data/contoh", injeksi: "data/injeksi", unggahan: "data/unggahan" };
const NAMA_SUMBER: Record<Sumber, string> = {
  dummy: "Data dummy bersih",
  injeksi: "Data dummy + kesalahan disuntikkan",
  unggahan: "Berkas unggahan",
};

// Mode database: bila DATABASE_URL terhubung, setiap proses sukses dimuat ke dwh dan halaman Analisis,
// Riwayat, serta unduhan Excel membaca dari database. Tanpa database, dashboard tetap jalan di memori.
const sqlDb = (await dbTersedia()) ? koneksi() : null;
let pesanDb = "";

let aktif: { hasil: HasilRun; sumber: Sumber } | null = null;
const riwayat: { run_id: string; sumber: Sumber; status: string; unit: number; anomali: number; drift: number; ms: number }[] = [];

// ---------- utilitas ----------
const esc = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const fmt = (x: number | null | undefined, d = 0): string =>
  x === null || x === undefined || !Number.isFinite(x)
    ? "-"
    : x.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x: number | null | undefined): string => (x === null || x === undefined ? "-" : `${fmt(x * 100, 1)}%`);
const tgl = (d: Date | null): string => (d ? d.toISOString().slice(0, 10) : "-");
const parsePeriode = (s: string): { tahun: number; bulan: number } => {
  const m = /^(\d{4})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`Periode "${s}" tidak sah (format YYYY-MM)`);
  const tahun = Number(m[1]);
  const bulan = Number(m[2]);
  if (bulan < 1 || bulan > 12) throw new Error("Bulan harus 01-12");
  return { tahun, bulan };
};

const jalankanSkrip = async (args: string[]): Promise<void> => {
  const p = Bun.spawn([process.execPath, ...args], { stdout: "ignore", stderr: "pipe" });
  if ((await p.exited) !== 0) throw new Error(`Skrip ${args[0]} gagal: ${await new Response(p.stderr).text()}`);
};

const siapkanData = async (): Promise<void> => {
  const { tahun, bulan } = parsePeriode(PERIODE_AWAL);
  const b = berkasDefault(DIR.dummy, tahun, bulan);
  if (![b.transaksi, b.master, b.laporanLalu].every(existsSync)) {
    console.log("Berkas dummy belum ada, membuat...");
    await jalankanSkrip(["scripts/buat_dummy.ts"]);
  }
  if (!existsSync(join(DIR.injeksi, "manifest.json"))) {
    console.log("Berkas injeksi belum ada, membuat...");
    await jalankanSkrip(["scripts/injeksi.ts"]);
  }
};

const proses = async (sumber: Sumber, periode: string): Promise<HasilRun> => {
  const { tahun, bulan } = parsePeriode(periode);
  const h = await jalankan({ ...berkasDefault(DIR[sumber], tahun, bulan), tahun, bulan });
  riwayat.unshift({
    run_id: h.run_id,
    sumber,
    status: h.status,
    unit: h.fakta.length,
    anomali: h.anomali.length,
    drift: h.drift.length,
    ms: h.durasi_ms,
  });
  if (h.status === "sukses") {
    aktif = { hasil: h, sumber };
    if (sqlDb) {
      try {
        const r = await muatKeDb(sqlDb, h);
        pesanDb = `Dimuat ke database: run ${r.run_id}, ${r.fakta_transaksi} fakta.`;
      } catch (e) {
        pesanDb = `Muat ke database gagal (dibatalkan, isi lama utuh): ${e instanceof Error ? e.message : String(e)}`;
      }
    }
  }
  return h;
};

// ---------- tampilan ----------
const CSS = `
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,Segoe UI,sans-serif;color:#1d2330;background:#f4f6f9}
header{background:#14324f;color:#fff;padding:12px 24px;display:flex;align-items:center;gap:24px;flex-wrap:wrap}
header b{font-size:16px}nav a{color:#cfe0f2;text-decoration:none;margin-right:16px}nav a.on{color:#fff;border-bottom:2px solid #f0b429}
main{padding:20px 24px;max-width:1300px}h1{font-size:20px;margin:4px 0 16px}h2{font-size:16px;margin:24px 0 8px}
.info{background:#fff;border-left:4px solid #2f80c4;padding:8px 12px;margin-bottom:16px;font-size:13px}
.err{background:#fdecec;border-left:4px solid #c62828;padding:10px 12px;margin-bottom:16px}
.ok{background:#e8f5e9;border-left:4px solid #2e7d32;padding:10px 12px;margin-bottom:16px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
.card{background:#fff;border-radius:8px;padding:12px 14px;box-shadow:0 1px 2px #0001}.card .v{font-size:22px;font-weight:600}.card .l{color:#5b6576;font-size:12px}
table{border-collapse:collapse;background:#fff;width:100%;font-size:13px;box-shadow:0 1px 2px #0001}
th,td{padding:6px 8px;border-bottom:1px solid #e6e9ef;text-align:left;vertical-align:top}th{background:#eef2f7;position:sticky;top:0}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.bar{height:10px;background:#2f80c4;border-radius:2px;display:inline-block;vertical-align:middle}
.q-Bronze{color:#8d5524}.q-Silver{color:#607080}.q-Gold{color:#b8860b}.q-Platinum{color:#3949ab}
.tag{display:inline-block;padding:1px 6px;border-radius:10px;font-size:11px;background:#eef2f7}
.tag.y{background:#e8f5e9;color:#2e7d32}.tag.t{background:#fdecec;color:#c62828}.tag.w{background:#fff4e0;color:#a15c00}
form.f{background:#fff;padding:12px;border-radius:8px;margin-bottom:12px;display:flex;gap:12px;flex-wrap:wrap;align-items:end}
label{display:flex;flex-direction:column;font-size:12px;color:#5b6576;gap:2px}select,input{padding:5px;font:inherit}
button,.btn{background:#14324f;color:#fff;border:0;padding:7px 14px;border-radius:6px;cursor:pointer;text-decoration:none;font:inherit}
.btn.alt{background:#f0b429;color:#1d2330}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.scroll{max-height:560px;overflow:auto}small{color:#5b6576}
`;

const MENU: [string, string][] = [
  ["/", "Ringkasan"],
  ["/rincian", "Rincian unit"],
  ["/analisis", "Analisis"],
  ["/audit", "Audit"],
  ["/rekonsiliasi", "Rekonsiliasi"],
  ["/evaluasi", "Evaluasi"],
  ["/riwayat", "Riwayat"],
  ["/proses", "Proses"],
];

const halaman = (path: string, judul: string, isi: string): Response => {
  const a = aktif;
  const info = a
    ? `<div class="info">Data aktif: <b>${esc(NAMA_SUMBER[a.sumber])}</b> · periode <b>${esc(BULAN_ID[a.hasil.masukan.bulan - 1])} ${a.hasil.masukan.tahun}</b> · run <b>${esc(a.hasil.run_id)}</b> · ${fmt(a.hasil.fakta.length)} unit · ${a.hasil.durasi_ms} ms · <a href="/unduh">Unduh laporan Excel</a></div>`
    : `<div class="err">Belum ada data yang diproses. Buka <a href="/proses">Proses</a>.</div>`;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(judul)} · Laporan ATM PT X</title><style>${CSS}</style></head><body>
<header><b>Laporan Kinerja ATM · PT X</b><nav>${MENU.map(([h, t]) => `<a href="${h}" class="${h === path ? "on" : ""}">${t}</a>`).join("")}</nav></header>
<main>${info}<h1>${esc(judul)}</h1>${isi}</main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
};

const tabel = (kepala: string[], baris: string[][], kanan: number[] = []): string =>
  `<table><thead><tr>${kepala.map((k, i) => `<th class="${kanan.includes(i) ? "n" : ""}">${esc(k)}</th>`).join("")}</tr></thead><tbody>${
    baris.length
      ? baris.map((r) => `<tr>${r.map((c, i) => `<td class="${kanan.includes(i) ? "n" : ""}">${c}</td>`).join("")}</tr>`).join("")
      : `<tr><td colspan="${kepala.length}"><small>Tidak ada data.</small></td></tr>`
  }</tbody></table>`;

const qTag = (q: string | null): string => (q ? `<span class="q-${esc(q)}"><b>${esc(q)}</b></span>` : "-");

// ---------- halaman ----------
const pRingkasan = (h: HasilRun): string => {
  const f = h.fakta;
  const totalTxn = f.reduce((s, x) => s + x.total_txn, 0);
  const rata = f.filter((x) => x.avg_kini !== null);
  const avg = rata.reduce((s, x) => s + (x.avg_kini ?? 0), 0) / (rata.length || 1);
  const labelQ = h.params.kuadran.map((k) => k.label);
  const ritel = [...new Set(f.map((x) => x.ritel ?? "(kosong)"))].sort();
  const per = ritel.map((r) => {
    const xs = f.filter((x) => (x.ritel ?? "(kosong)") === r);
    return [
      esc(r),
      fmt(xs.length),
      ...labelQ.map((q) => fmt(xs.filter((x) => x.q_kini === q).length)),
      fmt(xs.reduce((s, x) => s + (x.avg_kini ?? 0), 0) / (xs.length || 1), 2),
    ];
  });
  const sebaran = labelQ.map((q) => ({ q, n: f.filter((x) => x.q_kini === q).length }));
  const maks = Math.max(1, ...sebaran.map((s) => s.n));
  const prov = analisis(h, { ukuran: ["jumlah_unit", "rata_per_hari", "rata_growth"], kelompok: "provinsi", filter: {} }).baris.sort(
    (a, b) => (b.nilai.jumlah_unit ?? 0) - (a.nilai.jumlah_unit ?? 0),
  );
  const card = (v: string, l: string): string => `<div class="card"><div class="v">${v}</div><div class="l">${l}</div></div>`;
  return `<div class="cards">
${card(fmt(f.length), "Unit dilaporkan")}
${card(fmt(totalTxn), "Total transaksi")}
${card(fmt(avg, 2), "Rata-rata transaksi/hari")}
${card(fmt(f.filter((x) => x.status === "BARU").length), "Unit baru (tanpa bulan lalu)")}
${card(fmt(f.filter((x) => x.status === "MATI").length), "Unit mati (0 transaksi)")}
${card(`<a href="/audit">${fmt(h.anomali.length)}</a>`, "Anomali tercatat")}
${card(`<a href="/audit">${fmt(h.drift.length)}</a>`, "Schema drift tercatat")}
</div>
<div class="grid2"><div><h2>Sebaran kuadran (bulan laporan)</h2>${tabel(
    ["Kuadran", "Unit", ""],
    sebaran.map((s) => [qTag(s.q), fmt(s.n), `<span class="bar" style="width:${Math.round((s.n / maks) * 260)}px"></span>`]),
    [1],
  )}<small>Ambang kuadran dari config/params.yaml: ${h.params.kuadran.map((k) => `${esc(k.label)} ${k.min ?? "…"}–${k.max ?? "…"}`).join(" · ")}</small></div>
<div><h2>Per ritel</h2>${tabel(["Ritel", "Unit", ...labelQ, "Rata/hari"], per, [1, 2, 3, 4, 5, 6])}</div></div>
<h2>Per provinsi</h2><div class="scroll">${tabel(
    ["Provinsi", "Unit", "Rata-rata/hari", "Rata-rata % growth"],
    prov.map((p) => [esc(p.kelompok), fmt(p.nilai.jumlah_unit), fmt(p.nilai.rata_per_hari, 2), pct(p.nilai.rata_growth)]),
    [1, 2, 3],
  )}</div>`;
};

const pRincian = (h: HasilRun, u: URL): string => {
  const kat = muatKatalog();
  let xs = h.fakta;
  const pil: Record<string, string> = {};
  for (const k of kat.filter) {
    const v = u.searchParams.get(k) ?? "";
    const opsi = nilaiFilter(h, k);
    pil[k] = opsi.includes(v) ? v : "";
  }
  const cari = (u.searchParams.get("cari") ?? "").trim().toUpperCase();
  const kunci: Record<string, (f: (typeof xs)[number]) => string> = {
    ritel: (f) => f.ritel ?? "(kosong)",
    provinsi: (f) => f.provinsi ?? "(kosong)",
    kuadran: (f) => f.q_kini ?? "(kosong)",
  };
  for (const [k, v] of Object.entries(pil))
    if (v && kunci[k]) xs = xs.filter((f) => (kunci[k] as (f: (typeof xs)[number]) => string)(f) === v);
  if (cari)
    xs = xs.filter(
      (f) => String(f.id_atm).includes(cari) || (f.nama_lokasi ?? "").toUpperCase().includes(cari) || f.nama_atm.includes(cari),
    );
  const hal = Math.max(1, Number(u.searchParams.get("hal") ?? 1) || 1);
  const per = 50;
  const total = xs.length;
  xs = xs.slice((hal - 1) * per, hal * per);
  const bl = h.masukan.bulan;
  const qs = (n: number): string => {
    const p = new URLSearchParams(u.searchParams);
    p.set("hal", String(n));
    return `?${p}`;
  };
  return `<form class="f">${kat.filter
    .map(
      (k) =>
        `<label>${esc(kat.kelompok[k] ?? k)}<select name="${esc(k)}"><option value="">Semua</option>${nilaiFilter(h, k)
          .map((v) => `<option ${pil[k] === v ? "selected" : ""}>${esc(v)}</option>`)
          .join("")}</select></label>`,
    )
    .join("")}<label>Cari ID / nama<input name="cari" value="${esc(cari)}"></label><button>Terapkan</button></form>
<p><small>${fmt(total)} unit · halaman ${hal} dari ${Math.max(1, Math.ceil(total / per))}</small>
${hal > 1 ? `<a href="${qs(hal - 1)}">« sebelumnya</a>` : ""} ${hal * per < total ? `<a href="${qs(hal + 1)}">berikutnya »</a>` : ""}</p>
<div class="scroll">${tabel(
    [
      "ID",
      "Ritel",
      "Nama lokasi",
      "Cabang",
      "Provinsi",
      "Kab/Kota",
      "Aktivasi",
      "Usia (bln)",
      "Hari kerja",
      "Total TXN",
      `Avg ${BULAN_ID[bl - 2] ?? ""}`,
      `Avg ${BULAN_ID[bl - 1]}`,
      "Selisih",
      "% Growth",
      "Kuadran",
      "Status",
    ],
    xs.map((f) => [
      String(f.id_atm),
      esc(f.ritel ?? "-"),
      esc(f.nama_lokasi ?? f.nama_atm),
      esc(f.cabang ?? "-"),
      esc(f.provinsi ?? "-"),
      esc(f.kab_kota ?? "-"),
      tgl(f.tgl_aktivasi),
      fmt(f.usia),
      fmt(f.hari_kerja),
      fmt(f.total_txn),
      fmt(f.avg[bl - 2] ?? null, 2),
      fmt(f.avg_kini, 2),
      fmt(f.selisih, 2),
      pct(f.growth),
      qTag(f.q_kini),
      `<span class="tag ${f.status === "AKTIF" ? "y" : f.status === "MATI" ? "t" : "w"}">${f.status}</span>`,
    ]),
    [7, 8, 9, 10, 11, 12, 13],
  )}</div>`;
};

const pAnalisis = async (h: HasilRun, u: URL): Promise<string> => {
  const kat = muatKatalog();
  const ukuranDipilih = u.searchParams.getAll("ukuran").filter((x) => x in kat.ukuran);
  const ukuran = ukuranDipilih.length ? ukuranDipilih : ["jumlah_unit", "rata_per_hari"];
  const kelompokQ = u.searchParams.get("kelompok") ?? "ritel";
  const kelompok = kelompokQ in kat.kelompok ? kelompokQ : "ritel";
  const filter: Record<string, string> = {};
  for (const k of kat.filter) {
    const v = u.searchParams.get(`f_${k}`) ?? "";
    if (nilaiFilter(h, k).includes(v)) filter[k] = v;
  }
  const a = analisis(h, { ukuran, kelompok, filter });
  const sumberData = sqlDb ? "database (query dari daftar putih, parameter terikat)" : "memori";
  if (sqlDb) {
    const rows = await analisisDb(sqlDb, kat, { ukuran, kelompok, filter }, idWaktu(h.masukan.tahun, h.masukan.bulan));
    a.baris = rows;
  }
  const u0 = a.ukuran[0]?.kunci ?? "jumlah_unit";
  const maks = Math.max(1e-9, ...a.baris.map((b) => Math.abs(b.nilai[u0] ?? 0)));
  const fmtU = (k: string, v: number | null): string =>
    k === "rata_growth" ? pct(v) : fmt(v, k === "jumlah_unit" || k === "total_txn" ? 0 : 2);
  return `<p><small>Ukuran, pengelompokan, dan filter hanya dari daftar putih <code>config/katalog_analisis.yaml</code>. Pilihan di luar katalog ditolak. Sumber: ${sumberData}.</small></p>
<form class="f"><label>Ukuran<span>${Object.entries(kat.ukuran)
    .map(
      ([k, l]) =>
        `<label style="flex-direction:row;gap:4px;color:#1d2330"><input type="checkbox" name="ukuran" value="${esc(k)}" ${ukuran.includes(k) ? "checked" : ""}>${esc(l)}</label>`,
    )
    .join("")}</span></label>
<label>Kelompokkan menurut<select name="kelompok">${Object.entries(kat.kelompok)
    .map(([k, l]) => `<option value="${esc(k)}" ${k === kelompok ? "selected" : ""}>${esc(l)}</option>`)
    .join("")}</select></label>
${kat.filter
  .map(
    (k) =>
      `<label>Filter ${esc(kat.kelompok[k] ?? k)}<select name="f_${esc(k)}"><option value="">Semua</option>${nilaiFilter(h, k)
        .map((v) => `<option ${filter[k] === v ? "selected" : ""}>${esc(v)}</option>`)
        .join("")}</select></label>`,
  )
  .join("")}<button>Tampilkan</button></form>
<div class="scroll">${tabel(
    [a.label_kelompok, ...a.ukuran.map((x) => x.label), ""],
    a.baris.map((b) => [
      esc(b.kelompok),
      ...a.ukuran.map((x) => fmtU(x.kunci, b.nilai[x.kunci] ?? null)),
      `<span class="bar" style="width:${Math.round((Math.abs(b.nilai[u0] ?? 0) / maks) * 200)}px"></span>`,
    ]),
    a.ukuran.map((_, i) => i + 1),
  )}</div>`;
};

const pAudit = (h: HasilRun, u: URL): string => {
  const jenisA = [...new Set(h.anomali.map((a) => a.jenis))].sort();
  const pilA = u.searchParams.get("jenis") ?? "";
  const an = jenisA.includes(pilA) ? h.anomali.filter((a) => a.jenis === pilA) : h.anomali;
  const hitung = jenisA.map((j) => [esc(j), fmt(h.anomali.filter((a) => a.jenis === j).length)]);
  return `<h2>Run log</h2>${tabel(
    ["Run", "Sumber", "Status", "Unit", "Anomali", "Drift", "Durasi (ms)"],
    riwayat.map((r) => [
      esc(r.run_id),
      esc(NAMA_SUMBER[r.sumber]),
      `<span class="tag ${r.status === "sukses" ? "y" : "t"}">${esc(r.status)}</span>`,
      fmt(r.unit),
      fmt(r.anomali),
      fmt(r.drift),
      fmt(r.ms),
    ]),
    [3, 4, 5, 6],
  )}
<h2>Pembacaan sumber lewat profil</h2>${tabel(
    ["Profil", "Berkas", "Sheet ditemukan", "Baris staging", "Status"],
    h.bacaan.map((b) => [
      esc(b.profil),
      esc(b.berkas),
      esc(b.sheet ?? "-"),
      fmt(b.baris),
      b.fatal ? `<span class="tag t">${esc(b.fatal)}</span>` : `<span class="tag y">ok</span>`,
    ]),
    [3],
  )}
<h2>Schema drift (${fmt(h.drift.length)})</h2>${tabel(
    ["Profil", "Berkas", "Sheet", "Jenis", "Kolom", "Skor", "Detail"],
    h.drift.map((d) => [
      esc(d.profil),
      esc(d.berkas),
      esc(d.sheet),
      `<span class="tag w">${esc(d.jenis)}</span>`,
      esc(d.kolom ?? "-"),
      d.skor === null ? "-" : fmt(d.skor, 2),
      esc(d.detail),
    ]),
    [5],
  )}
<h2>Anomali (${fmt(h.anomali.length)})</h2>
<div class="grid2"><div>${tabel(["Jenis", "Jumlah"], hitung, [1])}</div><div><small>Baris bermasalah tidak dibuang diam-diam: setiap baris yang tidak masuk fakta tercatat di sini beserta berkas, sheet, dan nomor barisnya.</small></div></div>
<form class="f"><label>Jenis<select name="jenis"><option value="">Semua</option>${jenisA.map((j) => `<option ${j === pilA ? "selected" : ""}>${esc(j)}</option>`).join("")}</select></label><button>Saring</button></form>
<div class="scroll">${tabel(
    ["Berkas", "Sheet", "Baris", "Jenis", "Kolom", "Nilai", "Keterangan"],
    an.map((a) => [
      esc(a.berkas),
      esc(a.sheet),
      fmt(a.baris),
      `<span class="tag t">${esc(a.jenis)}</span>`,
      esc(a.kolom ?? "-"),
      esc(a.nilai ?? "-"),
      esc(a.keterangan),
    ]),
    [2],
  )}</div>`;
};

const pRekon = (h: HasilRun): string => {
  if (!h.rekonsiliasi.length) return `<div class="err">Sheet transaksi bulan lalu tidak terbaca, rekonsiliasi tidak dijalankan.</div>`;
  const bl = BULAN_ID[(h.masukan.bulan + 10) % 12];
  return `<p><small>Sistem menghitung ulang bulan ${esc(bl)} dari sheet transaksi bulan lalu, lalu membandingkannya dengan nilai sel di laporan ${esc(bl)} (laporan jadi). Perbedaan hari kerja berasal dari asumsi sementara metode hari kerja (keputusan terbuka K1/K2): mesin yang sempat libur di tengah bulan belum bisa dideteksi dari sheet Data AO.</small></p>
${tabel(
  ["Kolom laporan", "Cocok", "Dibandingkan", "Akurasi", ""],
  h.rekonsiliasi.map((r) => [
    esc(r.kolom),
    fmt(r.cocok),
    fmt(r.total),
    pct(r.cocok / (r.total || 1)),
    `<span class="bar" style="width:${Math.round((r.cocok / (r.total || 1)) * 200)}px"></span>`,
  ]),
  [1, 2, 3],
)}
${h.rekonsiliasi
  .filter((r) => r.beda.length)
  .map(
    (r) =>
      `<h2>Contoh beda: ${esc(r.kolom)}</h2>${tabel(
        ["ID", "Laporan jadi", "Sistem"],
        r.beda.slice(0, 15).map((b) => [String(b.id), esc(b.laporan), esc(b.sistem)]),
      )}`,
  )
  .join("")}`;
};

const pEvaluasi = (): string => {
  const man = muatManifest(join(DIR.injeksi, "manifest.json"));
  if (!man) return `<div class="err">Manifest injeksi belum ada. Jalankan <code>bun run injeksi</code>.</div>`;
  const a = aktif;
  if (a?.sumber !== "injeksi")
    return `<p>Manifest berisi ${man.length} mutasi yang disuntikkan secara deterministik ke salinan data dummy.</p>
<form method="post" action="/proses"><input type="hidden" name="sumber" value="injeksi"><input type="hidden" name="periode" value="${esc(PERIODE_AWAL)}"><input type="hidden" name="ke" value="/evaluasi"><button class="btn alt">Proses data injeksi dan hitung recall</button></form>`;
  const e = evaluasi(a.hasil, man);
  return `<div class="cards"><div class="card"><div class="v">${pct(e.recall.anomali)}</div><div class="l">Recall anomali</div></div><div class="card"><div class="v">${pct(e.recall.drift)}</div><div class="l">Recall drift</div></div><div class="card"><div class="v">${pct(e.recall.total)}</div><div class="l">Recall total</div></div></div>
<h2>Mutasi vs deteksi</h2>${tabel(
    ["ID", "Kategori", "Berkas / sheet", "Baris", "Disuntikkan", "Terdeteksi", "Bukti"],
    e.mutasi.map((m) => [
      esc(m.id),
      esc(m.kategori),
      `${esc(m.berkas)}<br><small>${esc(m.sheet)}</small>`,
      fmt(m.baris),
      esc(m.keterangan),
      m.terdeteksi ? `<span class="tag y">ya</span>` : `<span class="tag t">tidak</span>`,
      esc(m.bukti ?? "-"),
    ]),
  )}
<p><small>Walau format berubah (header berganti nama, header bergeser, sheet berganti nama), laporan tetap dihasilkan tanpa mengubah kode: hanya profil yang mengenali perubahan dan mencatatnya.</small></p>`;
};

const pProses = (pesan = ""): string => `${pesan}
<div class="grid2"><div><h2>Jalankan dengan data yang tersedia</h2>
<form class="f" method="post" action="/proses"><label>Sumber<select name="sumber"><option value="dummy">${NAMA_SUMBER.dummy}</option><option value="injeksi">${NAMA_SUMBER.injeksi}</option></select></label>
<label>Periode<input name="periode" value="${esc(PERIODE_AWAL)}" pattern="\\d{4}-\\d{2}"></label><button>Proses</button></form></div>
<div><h2>Unggah berkas sendiri</h2>
<form class="f" method="post" action="/proses" enctype="multipart/form-data"><input type="hidden" name="sumber" value="unggahan">
<label>Berkas transaksi bulan laporan (.xlsx)<input type="file" name="transaksi" accept=".xlsx" required></label>
<label>Master ATM (.xlsx)<input type="file" name="master" accept=".xlsx" required></label>
<label>Laporan bulan lalu (.xlsx)<input type="file" name="laporan_lalu" accept=".xlsx" required></label>
<label>Periode<input name="periode" value="${esc(PERIODE_AWAL)}" pattern="\\d{4}-\\d{2}" required></label><button>Unggah dan proses</button></form></div></div>
<h2>Alur proses</h2><p><small>Excel sumber → profil sumber (temukan sheet &amp; header, petakan kolom, catat drift) → staging (nilai apa adanya + berkas/sheet/baris) → validasi (anomali) → fakta unit-bulan → aturan bisnis dari params.yaml → laporan Excel + dashboard.</small></p>`;

const simpanUnggahan = async (form: FormData, periode: string): Promise<void> => {
  const { tahun, bulan } = parsePeriode(periode);
  const tujuan = berkasDefault(DIR.unggahan, tahun, bulan);
  mkdirSync(DIR.unggahan, { recursive: true });
  const peta: [string, string][] = [
    ["transaksi", tujuan.transaksi],
    ["master", tujuan.master],
    ["laporan_lalu", tujuan.laporanLalu],
  ];
  for (const [field, path] of peta) {
    const f = form.get(field);
    if (!(f instanceof File) || f.size === 0) throw new Error(`Berkas ${field} belum dipilih`);
    if (!f.name.toLowerCase().endsWith(".xlsx")) throw new Error(`Berkas ${field} harus .xlsx`);
    if (f.size > 50 * 1024 * 1024) throw new Error(`Berkas ${field} lebih dari 50 MB`);
    writeFileSync(path, new Uint8Array(await f.arrayBuffer()));
  }
};

// ---------- router ----------
const pRiwayat = async (): Promise<string> => {
  if (!sqlDb)
    return `<div class="info">Database tidak terhubung; riwayat di bawah hanya dari sesi ini.</div>${tabel(
      ["Run", "Sumber", "Status", "Unit", "Anomali", "Drift", "ms"],
      riwayat.map((r) => [esc(r.run_id), esc(NAMA_SUMBER[r.sumber]), esc(r.status), fmt(r.unit), fmt(r.anomali), fmt(r.drift), fmt(r.ms)]),
      [3, 4, 5, 6],
    )}`;
  const rows = (await sqlDb`
    SELECT run_id, periode, status, mulai, durasi_ms, jumlah_unit, jumlah_anomali, jumlah_drift
    FROM audit.run_log ORDER BY mulai DESC LIMIT 50`) as {
    run_id: string;
    periode: number;
    status: string;
    mulai: Date;
    durasi_ms: number | null;
    jumlah_unit: number | null;
    jumlah_anomali: number | null;
    jumlah_drift: number | null;
  }[];
  return `${pesanDb ? `<div class="info">${esc(pesanDb)}</div>` : ""}${tabel(
    ["Run", "Periode", "Status", "Mulai", "ms", "Unit", "Anomali", "Drift"],
    rows.map((r) => [
      esc(r.run_id),
      String(r.periode),
      `<span class="tag ${r.status === "sukses" ? "y" : r.status === "gagal" ? "t" : "w"}">${esc(r.status)}</span>`,
      esc(r.mulai.toISOString().replace("T", " ").slice(0, 19)),
      fmt(r.durasi_ms),
      fmt(r.jumlah_unit),
      fmt(r.jumlah_anomali),
      fmt(r.jumlah_drift),
    ]),
    [4, 5, 6, 7],
  )}`;
};

const router = async (req: Request): Promise<Response> => {
  const u = new URL(req.url);
  const p = u.pathname;
  if (p === "/proses" && req.method === "POST") {
    const form = await req.formData();
    const s = String(form.get("sumber") ?? "dummy");
    const sumber: Sumber = s === "injeksi" || s === "unggahan" ? s : "dummy";
    const periode = String(form.get("periode") ?? PERIODE_AWAL);
    if (sumber === "unggahan") await simpanUnggahan(form, periode);
    const h = await proses(sumber, periode);
    if (h.status !== "sukses")
      return halaman(
        "/proses",
        "Proses",
        pProses(
          `<div class="err"><b>Proses gagal, data aktif tidak diubah.</b><br>${h.pesan.map(esc).join("<br>")}<br><small>Lihat detail di Audit.</small></div>`,
        ),
      );
    const ke = String(form.get("ke") ?? "/");
    return new Response(null, { status: 303, headers: { location: ke === "/evaluasi" ? "/evaluasi" : "/" } });
  }
  if (p === "/proses") return halaman(p, "Proses", pProses());
  if (p === "/evaluasi") return halaman(p, "Evaluasi deteksi (recall)", pEvaluasi());
  const a = aktif;
  if (!a) return halaman(p, "Belum ada data", pProses());
  const h = a.hasil;
  switch (p) {
    case "/":
      return halaman(p, `Ringkasan ${BULAN_ID[h.masukan.bulan - 1]} ${h.masukan.tahun}`, pRingkasan(h));
    case "/rincian":
      return halaman(p, "Rincian unit", pRincian(h, u));
    case "/analisis":
      return halaman(p, "Analisis pilihan (katalog)", await pAnalisis(h, u));
    case "/riwayat":
      return halaman(p, "Riwayat proses (audit.run_log)", await pRiwayat());
    case "/audit":
      return halaman(p, "Audit: run log, drift, anomali", pAudit(h, u));
    case "/rekonsiliasi":
      return halaman(p, "Rekonsiliasi dengan laporan jadi", pRekon(h));
    case "/unduh": {
      const data = sqlDb ? await dataDariDb(sqlDb, h.masukan.tahun, h.masukan.bulan, h.params) : dataDariHasil(h);
      const buf = await tulisLaporan(data);
      const nama = `laporan_atm_${h.masukan.tahun}-${String(h.masukan.bulan).padStart(2, "0")}.xlsx`;
      return new Response(new Uint8Array(buf), {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": `attachment; filename="${nama}"`,
        },
      });
    }
    default:
      return halaman(p, "Halaman tidak ditemukan", `<p><a href="/">Kembali ke ringkasan</a></p>`);
  }
};

await siapkanData();
await proses("dummy", PERIODE_AWAL);
Bun.serve({
  port: PORT,
  // 0.0.0.0 di dalam WSL agar browser Windows bisa membuka localhost; ganti lewat HOST bila perlu.
  hostname: process.env.HOST ?? "0.0.0.0",
  async fetch(req) {
    try {
      return await router(req);
    } catch (e) {
      console.error(e);
      return halaman(
        new URL(req.url).pathname,
        "Terjadi kesalahan",
        `<div class="err">${esc(e instanceof Error ? e.message : String(e))}</div><p><a href="/">Kembali</a></p>`,
      );
    }
  },
});
console.log(`Dashboard siap: http://localhost:${PORT}`);
