# Pringcare

WebGIS Kabupaten Pringsewu untuk memantau dinamika populasi lansia, akses ke rumah sakit rujukan, dan prioritas layanan kesehatan bergerak. Dashboard menggunakan Express, Leaflet, Turf.js, dan Chart.js.

Lihat [struktur proyek dan lokasi penyimpanan data](STRUKTUR_PROYEK.md).

## Menjalankan

Gunakan Node.js 24 atau Node.js 22 mulai versi 22.13. Jalankan dari folder proyek.

```sh
npm install
npm start
```

Buka [Pringcare](http://127.0.0.1:3000). Peta tematik dan grafik dilayani dari aplikasi. OpenStreetMap menjadi peta dasar awal dan memerlukan koneksi internet. Untuk mengaktifkan CartoDB Positron, atur variabel lingkungan `CARTO_BASEMAP_KEY` sebelum menjalankan server. Gunakan kunci CARTO yang diperuntukkan bagi tile publik karena browser mengirimkannya dalam URL tile. `PORT` dan `HOST` juga dapat diatur melalui variabel lingkungan.

Pilih tahun untuk memperbarui KPI, peta, dan peringkat. Klik titik atau poligon kecamatan di peta, atau pilih kecamatan dari tabel untuk menampilkan detailnya. Gunakan **Input Data Lansia** untuk mengubah jumlah lansia per kecamatan. Pilih **Simulasi Pos**, klik peta, lalu tentukan jenis layanan dan radius. Setelah Supabase dikonfigurasi, revisi dan skenario tersimpan di PostgreSQL dan dapat dibuka kembali dari instans server lain. Saat dijalankan lokal tanpa konfigurasi Supabase, dashboard menampilkan data dasar dalam mode baca saja.

## Supabase dan Vercel

1. Jalankan [supabase_schema.sql](supabase_schema.sql) di **SQL Editor** proyek Supabase. Tabelnya memakai skema `public` dengan akses Data API khusus peran server.
2. Untuk menjalankan lokal, salin `.env.example` ke `.env`. Isi `SUPABASE_URL` dan `SUPABASE_SECRET_KEY`, lalu jalankan `npm start`. Untuk kunci lama, gunakan `SUPABASE_SERVICE_ROLE_KEY` atau `SERVICE_ROLE_KEY`.
3. Untuk Vercel, impor proyek dengan preset **Express** dan atur kedua variabel di **Project Settings → Environment Variables** untuk environment yang akan dipakai. Build membaca [vercel.json](vercel.json), menyiapkan `public/vendor/` dan `public/data/`, lalu memakai ekspor aplikasi Express dari `server.js`. Jalur dashboard dan API tetap sama.

Kunci server boleh berupa Supabase secret key (`sb_secret_...`) atau legacy `service_role`. Simpan kunci di environment server. Publishable key yang dipakai klien menggunakan peran `anon`, sedangkan tabel Pringcare hanya memberi akses kepada peran server. [Dokumentasi kunci Supabase](https://supabase.com/docs/guides/getting-started/api-keys)

Endpoint mutasi Express menggunakan akses yang sama seperti demo lokal. Siapa pun yang dapat mengakses deployment dapat mengirim revisi dan menghapus skenario. Untuk demo internal, batasi akses deployment melalui pengaturan proyek Vercel.

## Konversi sumber

GeoJSON WGS 84 hasil konversi sudah tersedia di `data/`. Untuk mengulang konversi, jalankan `npm run data:convert`. Skrip menggunakan folder `ProjekAkhirSIG`, arsip `ProjekAkhirSIG.zip`, atau folder `Data Pringcare` sesuai urutan tersebut. Sumber tertentu dapat diberikan melalui `npm run data:convert -- "Data Pringcare"`.

- Skrip mengutamakan layer EPSG:4326 dalam GeoPackage. Geometri EPSG:32748 dikonversi ke EPSG:4326. Shapefile batas merupakan cadangan jika GeoPackage batas tidak tersedia.
- Peta menampilkan 9 poligon dan 9 titik perwakilan kecamatan dari GeoPackage, serta 4 RSU dan 6 pos intervensi. Dua CSV rekap dan catatan sumber disimpan di `data/referensi.json`. CSV pekon bersifat opsional dan dipakai untuk API lama.

## Acuan analisis

- Populasi, koordinat, peringkat dasar, dan estimasi akses berasal dari GeoPackage titik kecamatan. Tahun 2026 adalah proyeksi kohor BPS–PRIMA. Ambang waktu tempuh adalah primer kurang dari 25 menit, sekunder 25 hingga kurang dari 40 menit, kritis 40–55 menit, dan luar jangkauan lebih dari 55 menit.
- Pada 2026 terdapat 60.721 lansia. Titik Pardasuka dan Pagelaran Utara berada di luar jangkauan berdasarkan estimasi waktu tempuh dari titik perwakilan. Jumlah 9.800 adalah total lansia yang tinggal di kedua kecamatan tersebut.
- Skor akses memakai nilai 2026 sebagai acuan. Bobot kepadatan 45% dan waktu tempuh 55% diturunkan dari kolom sumber. Perubahan kepadatan disetarakan dengan perubahan skor kepadatan sebesar 100 poin per 150 jiwa/km², dibatasi 0–100. Penyesuaian skor akses sebesar 45% dari perubahan skor kepadatan tersebut. Kelas **Tinggi** memakai ambang skor 52 atau waktu tempuh lebih dari 55 menit. Kelas **Sedang** memakai ambang skor 40.
- Input disimpan sebagai total per kecamatan. Revisi lama yang tersimpan dengan kode pekon diperhitungkan selama baris sumber pekonnya tersedia dan belum ada total kecamatan pengganti. Tahun baru dengan data sebagian kecamatan ditandai sebagai parsial.
- Simulasi memakai jarak garis lurus Turf.js dari pos ke titik perwakilan dalam radius 1–25 km, dengan 5 km sebagai radius awal dan radius ilustratif pos sumber. Angka populasi menunjukkan total lansia di kecamatan yang titiknya masuk radius. Rute jalan dan waktu respons ambulans membutuhkan data jaringan tersendiri.

## API

| Metode | Rute | Parameter |
| --- | --- | --- |
| GET | `/api/spatial/:layer` | `kecamatan` untuk poligon, `titik_kecamatan` untuk sembilan titik, `rsu`, atau `pos_intervensi`. API lama `pekon` disajikan bila sumber tersedia. Tambahkan `?tahun=2026` untuk layer dengan data populasi. |
| GET | `/api/rekap` | `?tahun=2026` menampilkan KPI, peringkat, dan seri tahunan. |
| POST | `/api/data-lansia` | JSON `{"tingkat":"kecamatan","kode":"1810040","tahun":2026,"jumlah":5900}`. Gunakan kode BPS kecamatan. |
| POST | `/api/simulasi-pos` | JSON `{"nama":"Pos demo","jenis":"Layanan Kesehatan Bergerak","lon":104.91,"lat":-5.45,"radius_km":5,"tahun":2026}`. Jenis lain adalah `Siaga Ambulans Rujukan`. |
| DELETE | `/api/simulasi-pos/:id` | ID skenario yang dibuat melalui API. Balasan 204 jika terhapus. |

Jalankan `npm test` untuk memeriksa angka acuan, revisi populasi, perhitungan Turf, dan kontrak API. Tes memakai porta lokal acak dan menirukan respons Supabase Data API.
