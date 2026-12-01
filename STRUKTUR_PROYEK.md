# Struktur Proyek dan Penyimpanan Data Pringcare

## Lokasi database

**Data peta dan populasi awal berada di `data/`**. **Revisi populasi dan skenario pengguna disimpan di Supabase PostgreSQL**.

| Lokasi | Isi |
| --- | --- |
| `ProjekAkhirSIG.zip` atau `Data Pringcare/` | Data sumber berupa GeoPackage, shapefile, CSV, dan catatan proyek. |
| `data/titik_kecamatan.geojson` | 9 titik perwakilan kecamatan, populasi lansia 2021–2026, serta estimasi jarak dan waktu tempuh ke RSU. |
| `data/kecamatan.geojson` | 9 poligon batas kecamatan untuk peta kepadatan. |
| `data/rsu.geojson` | Lokasi dan atribut 4 rumah sakit rujukan. |
| `data/pos_intervensi.geojson` | Lokasi dan atribut 6 pos intervensi dari data sumber. |
| `data/referensi.json` | Rekap sumber dan catatan metodologi hasil konversi. |
| `data/pekon.geojson` | Data opsional untuk API pekon versi awal. Dashboard memakai data kecamatan. |
| `public/data/` | Salinan GeoJSON untuk penyajian statis, dibuat ulang oleh proses build. |
| `public.pringcare_lansia` di Supabase | Revisi jumlah lansia. Kunci utama gabungan tahun dan kode BPS wilayah. |
| `public.pringcare_simulasi_pos` di Supabase | Fitur GeoJSON untuk skenario yang disimpan melalui dashboard. |

## Struktur folder

```text
Pringcare/
├── server.js               # Server Express dan endpoint API
├── vercel.json             # Preset Express dan perintah build Vercel
├── supabase_schema.sql     # Tabel PostgreSQL dan izin Data API
├── .env.example            # Variabel lingkungan untuk koneksi Supabase
├── package.json            # Dependensi dan perintah npm
├── package-lock.json       # Versi dependensi yang dikunci
├── lib/
│   ├── analisis.js         # Rekap, kepadatan, status jangkauan, dan peringkat
│   └── store.js            # Query revisi populasi dan skenario ke Supabase
├── scripts/
│   ├── convert-data.js     # Mengonversi data sumber ke GeoJSON WGS 84 dan JSON
│   └── prepare-vercel.js   # Menyalin aset vendor dan GeoJSON ke public/
├── public/
│   ├── index.html          # Struktur dashboard
│   ├── styles.css          # Tampilan dashboard
│   └── js/
│       ├── app.js          # Interaksi dashboard dan permintaan API
│       ├── peta.js         # Peta Leaflet, titik, poligon, dan layer
│       ├── grafik.js       # Grafik tren dengan Chart.js
│       ├── jangkauan.js    # Simulasi radius dengan Turf.js
│       └── format.js       # Format angka dan komponen teks
├── data/                   # Data dasar yang dibaca oleh server
├── Data Pringcare/         # Salinan data sumber dalam bentuk folder
├── ProjekAkhirSIG.zip      # Arsip data sumber
└── test/
    └── pringcare.test.js   # Tes data, API, simulasi, dan persistensi
```

## Format penyimpanan perubahan

Contoh berikut menunjukkan satu baris di tabel `pringcare_lansia`. Kode `1810040` adalah kode BPS Kecamatan Pardasuka.

```json
{
  "tingkat": "kecamatan",
  "kode": "1810040",
  "tahun": 2026,
  "jumlah": 6000
}
```

Setiap skenario menjadi satu baris di `pringcare_simulasi_pos`. Kolom `id`, `type`, `geometry`, dan `properties` membentuk fitur GeoJSON yang dikembalikan oleh API. Geometri dan properti disimpan dalam kolom JSONB. Kolom `urutan` dipakai untuk pengurutan di database.

## Alur data

1. `npm run data:convert` membaca data sumber dan menghasilkan GeoJSON serta JSON di `data/`.
2. Saat server berjalan, Express membaca data dasar dan menerapkan revisi dari PostgreSQL. Dashboard mengambil hasilnya melalui API.
3. Form **Input Data Lansia** melakukan upsert berdasarkan tahun dan wilayah. **Simpan Skenario** membuat baris baru, dan penghapusan skenario memakai ID. Operasi ini berjalan di Supabase.

Cara menjalankan aplikasi dan daftar endpoint ada di [README.md](README.md).
