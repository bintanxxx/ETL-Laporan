/**
 * Pemuat hasil pipeline ke PostgreSQL: audit, staging, dimensi, fakta (S2-06, S2-09, S3-01 s.d. S3-03).
 * - Satu transaksi: gagal di tengah = semua perubahan dibatalkan (rollback), isi lama utuh.
 * - Idempoten per periode: staging dan fakta periode itu dihapus lalu diisi ulang, jadi memproses
 *   periode yang sama dua kali menggantikan, bukan menggandakan.
 * - Audit (run_log, log_drift, log_anomali, metrik_kualitas) ditambah, tidak dihapus.
 * - Parameter (ambang kuadran semua versi, kelompok usia) disalin dari config/params.yaml setiap muat.
 * - Semua nilai lewat parameter terikat; nama tabel/kolom tetap di kode, bukan dari input.
 */
import type { SQL } from "bun";
import { versiKuadran } from "../konfigurasi.ts";
import { type HasilRun, kunciBulan, nilaiTeks } from "../pipeline.ts";
import { akhirBulan, hariDalamBulan } from "../rules.ts";

export type OpsiMuat = { ujiGagalSebelumCommit?: boolean };
export type RingkasanMuat = { run_id: string; periode: number; fakta_transaksi: number; fakta_riwayat: number; staging: number };

const BULAN_ID = ["JAN", "FEB", "MAR", "APR", "MEI", "JUN", "JUL", "AGS", "SEP", "OKT", "NOV", "DES"];
export const idWaktu = (t: number, b: number): number => t * 100 + b;
const tglIso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Sisip massal per potongan; nama tabel ditulis tetap di pemanggil (bukan string dinamis). */
const sisip = async <T>(baris: T[], kirim: (potong: T[]) => Promise<unknown>, ukuran = 500): Promise<void> => {
  for (let i = 0; i < baris.length; i += ukuran) await kirim(baris.slice(i, i + ukuran));
};

const catatRun = async (tx: SQL, h: HasilRun, status: "sukses" | "gagal", pesanTambahan: string[] = []): Promise<void> => {
  const { tahun, bulan } = h.masukan;
  const mulai = new Date(Date.now() - h.durasi_ms);
  await tx`INSERT INTO audit.run_log ${tx({
    run_id: h.run_id,
    periode: idWaktu(tahun, bulan),
    status,
    mulai,
    selesai: new Date(),
    durasi_ms: h.durasi_ms,
    jumlah_unit: h.fakta.length,
    jumlah_anomali: h.anomali.length,
    jumlah_drift: h.drift.length,
    berkas: JSON.stringify({ transaksi: h.masukan.transaksi, master: h.masukan.master, laporan_lalu: h.masukan.laporanLalu }),
    pesan: JSON.stringify([...h.pesan, ...pesanTambahan]),
  })}`;
  await sisip(
    h.drift.map((d) => ({
      run_id: h.run_id,
      profil: d.profil,
      berkas: d.berkas,
      sheet: d.sheet,
      jenis: d.jenis,
      kolom: d.kolom,
      kandidat: d.kandidat,
      skor: d.skor,
      detail: d.detail,
    })),
    (p) => tx`INSERT INTO audit.log_drift ${tx(p)}`,
  );
  await sisip(
    h.anomali.map((a) => ({
      run_id: h.run_id,
      berkas: a.berkas,
      sheet: a.sheet,
      baris: a.baris,
      jenis: a.jenis,
      kolom: a.kolom,
      nilai: a.nilai,
      keterangan: a.keterangan,
    })),
    (p) => tx`INSERT INTO audit.log_anomali ${tx(p)}`,
  );
  await sisip(
    h.metrik.map((m) => ({ run_id: h.run_id, ...m, kelengkapan: m.kelengkapan === null ? null : Math.round(m.kelengkapan * 1e5) / 1e5 })),
    (p) => tx`INSERT INTO audit.metrik_kualitas ${tx(p)}`,
  );
};

/** Catat proses gagal di audit (di luar transaksi muat, supaya catatan kegagalan tetap tersimpan). */
export const catatGagal = async (sql: SQL, h: HasilRun, alasan: string): Promise<void> => {
  await sql.begin(async (tx) => {
    await catatRun(tx, h, "gagal", [alasan]);
  });
};

/** Salin parameter bisnis dari params.yaml ke tabel parameter (dipakai view SQL). */
const muatParameter = async (tx: SQL, h: HasilRun): Promise<void> => {
  for (const v of versiKuadran(h.params)) {
    await tx`DELETE FROM dwh.param_kuadran WHERE berlaku_mulai = ${v.berlaku_mulai}`;
    for (const [i, k] of v.kuadran.entries())
      await tx`INSERT INTO dwh.param_kuadran (berlaku_mulai, urutan, label, batas_bawah, batas_atas)
               VALUES (${v.berlaku_mulai}, ${i + 1}, ${k.label}, ${k.min}, ${k.max})`;
  }
  await tx`DELETE FROM dwh.param_kelompok_usia`;
  for (const [i, k] of h.params.kelompok_usia.entries())
    await tx`INSERT INTO dwh.param_kelompok_usia (urutan, label, batas_atas) VALUES (${i + 1}, ${k.label}, ${k.max})`;
};

export const muatKeDb = async (sql: SQL, h: HasilRun, opsi: OpsiMuat = {}): Promise<RingkasanMuat> => {
  const { tahun, bulan } = h.masukan;
  const periode = idWaktu(tahun, bulan);
  if (h.status !== "sukses") {
    await catatGagal(sql, h, "Pipeline gagal; dwh tidak diubah");
    return { run_id: h.run_id, periode, fakta_transaksi: 0, fakta_riwayat: 0, staging: 0 };
  }
  try {
    return await sql.begin(async (tx) => {
      // 1. Audit
      await catatRun(tx, h, "sukses");

      // 2. Staging (diganti per periode), nilai disimpan sebagai teks apa adanya
      await tx`DELETE FROM staging.baris_sumber WHERE periode = ${periode}`;
      await sisip(
        h.staging.map((b) => ({
          run_id: h.run_id,
          periode,
          profil: b.profil,
          berkas: b.berkas,
          sheet: b.sheet,
          baris: b.baris,
          nilai: JSON.stringify(nilaiTeks(b.nilai)),
          atribut_tambahan: JSON.stringify(nilaiTeks(b.tambahan)),
        })),
        (p) => tx`INSERT INTO staging.baris_sumber ${tx(p)}`,
      );

      // 3. Parameter, dimensi ritel dan waktu
      await muatParameter(tx, h);
      for (const r of h.params.ritel)
        await tx`INSERT INTO dwh.dim_ritel (kode, nama) VALUES (${r.kode}, ${r.nama})
                 ON CONFLICT (kode) DO UPDATE SET nama = EXCLUDED.nama`;
      const idRitel = new Map(
        ((await tx`SELECT id_ritel, kode FROM dwh.dim_ritel`) as { id_ritel: number; kode: string }[]).map((r) => [r.kode, r.id_ritel]),
      );
      const bulanDimuat = new Map<number, [number, number]>();
      for (let b = 1; b <= bulan; b++) bulanDimuat.set(idWaktu(tahun, b), [tahun, b]);
      const [tl, bl] = bulan === 1 ? [tahun - 1, 12] : [tahun, bulan - 1];
      bulanDimuat.set(idWaktu(tl, bl), [tl, bl]);
      for (const [id, [t, b]] of bulanDimuat) {
        const sebelum = b === 1 ? idWaktu(t - 1, 12) : idWaktu(t, b - 1);
        await tx`INSERT INTO dwh.dim_waktu (id_waktu, tahun, bulan, nama_bulan, hari_dalam_bulan, tanggal_acuan, id_waktu_sebelum)
                 VALUES (${id}, ${t}, ${b}, ${BULAN_ID[b - 1] ?? ""}, ${hariDalamBulan(t, b)}, ${tglIso(akhirBulan(t, b))}, ${sebelum})
                 ON CONFLICT (id_waktu) DO NOTHING`;
      }

      // 4. Dimensi wilayah (teks sumber + kode baku)
      const kunciW = (p: string | null, k: string | null, c: string | null): string => JSON.stringify([p, k, c]);
      const wilayah = new Map<string, (typeof h.fakta)[number]>();
      for (const f of h.fakta) wilayah.set(kunciW(f.provinsi, f.kab_kota, f.cabang), f);
      for (const f of wilayah.values())
        await tx`INSERT INTO dwh.dim_wilayah (provinsi, kab_kota, cabang, kode_provinsi, provinsi_baku, kode_kab_kota, kab_kota_baku)
                 VALUES (${f.provinsi}, ${f.kab_kota}, ${f.cabang}, ${f.kode_provinsi}, ${f.provinsi_baku}, ${f.kode_kab_kota}, ${f.kab_kota_baku})
                 ON CONFLICT ON CONSTRAINT dim_wilayah_uk DO UPDATE SET
                   kode_provinsi = EXCLUDED.kode_provinsi, provinsi_baku = EXCLUDED.provinsi_baku,
                   kode_kab_kota = EXCLUDED.kode_kab_kota, kab_kota_baku = EXCLUDED.kab_kota_baku`;
      const idWilayah = new Map(
        (
          (await tx`SELECT id_wilayah, provinsi, kab_kota, cabang FROM dwh.dim_wilayah`) as {
            id_wilayah: number;
            provinsi: string | null;
            kab_kota: string | null;
            cabang: string | null;
          }[]
        ).map((w) => [kunciW(w.provinsi, w.kab_kota, w.cabang), w.id_wilayah]),
      );

      // 5. Dimensi ATM (SCD tipe 1: timpa dengan nilai terbaru)
      const atm = h.fakta.map((f) => ({
        id_atm: f.id_atm,
        nama_atm: f.nama_atm,
        nama_lokasi: f.nama_lokasi,
        kode_toko: f.kode_toko,
        tgl_aktivasi: tglIso(f.tgl_aktivasi),
        id_ritel: f.ritel_kode ? (idRitel.get(f.ritel_kode) ?? null) : null,
        id_wilayah: idWilayah.get(kunciW(f.provinsi, f.kab_kota, f.cabang)) ?? null,
        run_terakhir: h.run_id,
      }));
      for (let i = 0; i < atm.length; i += 500)
        await tx`INSERT INTO dwh.dim_atm ${tx(atm.slice(i, i + 500))}
                 ON CONFLICT (id_atm) DO UPDATE SET
                   nama_atm = EXCLUDED.nama_atm, nama_lokasi = EXCLUDED.nama_lokasi, kode_toko = EXCLUDED.kode_toko,
                   tgl_aktivasi = EXCLUDED.tgl_aktivasi, id_ritel = EXCLUDED.id_ritel, id_wilayah = EXCLUDED.id_wilayah,
                   run_terakhir = EXCLUDED.run_terakhir`;

      // 6. Fakta bulan laporan: hapus lalu isi ulang (idempoten)
      await tx`DELETE FROM dwh.fact_kinerja_bulanan WHERE id_waktu = ${periode}`;
      const dimAtm = new Map(atm.map((a) => [a.id_atm, a]));
      await sisip(
        h.fakta.map((f) => ({
          id_atm: f.id_atm,
          id_waktu: periode,
          id_ritel: dimAtm.get(f.id_atm)?.id_ritel ?? null,
          id_wilayah: dimAtm.get(f.id_atm)?.id_wilayah ?? null,
          asal_data: "transaksi",
          hari_kerja: f.hari_kerja,
          total_txn: f.total_txn,
          rata_per_hari_sumber: null,
          run_id: h.run_id,
          sumber_baris: f.sumber_baris,
          status_master: f.status_master,
        })),
        (p) => tx`INSERT INTO dwh.fact_kinerja_bulanan ${tx(p)}`,
      );

      // 7. Riwayat bulan lampau (dari laporan lalu / olahan ulang): tidak menimpa baris hasil transaksi
      const riwayat: { id_atm: number; t: number; b: number; v: number }[] = [];
      for (const f of h.fakta) {
        for (let b = 1; b < bulan; b++) {
          const v = f.avg[b - 1] ?? null;
          if (v !== null) riwayat.push({ id_atm: f.id_atm, t: tahun, b, v });
        }
        if (bulan === 1 && f.avg_lalu !== null) riwayat.push({ id_atm: f.id_atm, t: tl, b: bl, v: f.avg_lalu });
      }
      await sisip(
        riwayat.map((r) => {
          const d = dimAtm.get(r.id_atm);
          return {
            id_atm: r.id_atm,
            id_waktu: idWaktu(r.t, r.b),
            id_ritel: d?.id_ritel ?? null,
            id_wilayah: d?.id_wilayah ?? null,
            asal_data: "riwayat_laporan",
            rata_per_hari_sumber: String(r.v), // teks agar numeric menyimpan nilai persis (float8->numeric hanya 15 digit)
            run_id: h.run_id,
            sumber_baris: `riwayat ${kunciBulan(r.t, r.b)}`,
          };
        }),
        (p) => tx`INSERT INTO dwh.fact_kinerja_bulanan ${tx(p)}
                  ON CONFLICT (id_atm, id_waktu) DO UPDATE SET
                    id_ritel = EXCLUDED.id_ritel, id_wilayah = EXCLUDED.id_wilayah,
                    rata_per_hari_sumber = EXCLUDED.rata_per_hari_sumber, run_id = EXCLUDED.run_id,
                    sumber_baris = EXCLUDED.sumber_baris
                  WHERE dwh.fact_kinerja_bulanan.asal_data = 'riwayat_laporan'`,
      );

      if (opsi.ujiGagalSebelumCommit) throw new Error("Kegagalan buatan (uji rollback)");
      return { run_id: h.run_id, periode, fakta_transaksi: h.fakta.length, fakta_riwayat: riwayat.length, staging: h.staging.length };
    });
  } catch (e) {
    const alasan = e instanceof Error ? e.message : String(e);
    await catatGagal(sql, { ...h, run_id: `${h.run_id}-gagal` }, `Muat ke database dibatalkan: ${alasan}`);
    throw e;
  }
};
