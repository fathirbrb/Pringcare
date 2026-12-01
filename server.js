import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { analyze, baseYear, dynamicLayer, hasPopulationArea, layers, listYears, validYear } from './lib/analisis.js';
import { createStoreFromEnv, StoreUnavailableError } from './lib/store.js';
import { hitungJangkauan } from './public/js/jangkauan.js';

const root = fileURLToPath(new URL('.', import.meta.url));

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function number(value) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) ? Number(value) : NaN;
}

export function createApp({ store = createStoreFromEnv() } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '32kb' }), (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function yearFrom(value, overrides) {
    const year = value === undefined ? baseYear : number(value);
    const years = listYears(overrides);
    if (!validYear(year) || !years.includes(year)) throw new ApiError(400, 'Tahun analisis belum tersedia.');
    return year;
  }

  function coverageAt(year, overrides, coordinates, radius) {
    const points = dynamicLayer('titik_kecamatan', analyze(year, overrides)).features;
    return hitungJangkauan(points, coordinates, radius);
  }

  app.get('/api/spatial/:layer', async (req, res) => {
    const { layer } = req.params;
    if (!Object.hasOwn(layers, layer)) throw new ApiError(404, 'Layer spasial tidak ditemukan.');
    if (layer === 'pos_intervensi') {
      const source = layers[layer];
      const scenarios = await store.listScenarios();
      const usesDistrictCoverage = feature => Array.isArray(feature.properties.hasil?.kecamatanBaru);
      const overrides = scenarios.every(usesDistrictCoverage) ? {} : await store.listPopulation();
      const saved = scenarios.map(feature => {
        const { properties, geometry } = feature;
        if (usesDistrictCoverage(feature)) return feature;
        return {
          ...feature, properties: {
            ...properties, hasil: coverageAt(properties.tahun, overrides, geometry.coordinates, properties.radius_km)
          }
        };
      });
      return res.json({ ...source, features: [...source.features, ...saved] });
    }
    if (layer === 'rsu') return res.json(layers[layer]);
    const overrides = await store.listPopulation();
    res.json(dynamicLayer(layer, analyze(yearFrom(req.query.tahun, overrides), overrides)));
  });

  app.get('/api/rekap', async (req, res) => {
    const overrides = await store.listPopulation();
    const { pekon, ...summary } = analyze(yearFrom(req.query.tahun, overrides), overrides);
    res.json(summary);
  });

  app.get('/api/peta-dasar', (_req, res) => {
    res.json({ carto: process.env.CARTO_BASEMAP_KEY?.trim() || null });
  });

  app.post('/api/data-lansia', async (req, res) => {
    const { tingkat, kode } = req.body ?? {};
    const tahun = number(req.body?.tahun);
    const jumlah = number(req.body?.jumlah);
    if (!['pekon', 'kecamatan'].includes(tingkat) || typeof kode !== 'string') {
      throw new ApiError(400, 'Pilih tingkat dan kode wilayah yang valid.');
    }
    if (!validYear(tahun) || !Number.isInteger(jumlah) || jumlah < 0 || jumlah > 10_000_000) {
      throw new ApiError(400, 'Tahun harus 2021–2100 dan jumlah lansia harus bilangan bulat 0–10.000.000.');
    }
    if (!hasPopulationArea(tingkat, kode)) throw new ApiError(404, 'Wilayah tidak ditemukan.');
    await store.savePopulation({ tingkat, kode, tahun, jumlah });
    const overrides = await store.listPopulation();
    const updated = tingkat === 'pekon' ? { pekon_diperbarui: 1 } : { kecamatan_diperbarui: 1 };
    res.json({ tingkat, kode, tahun, jumlah, ...updated, ringkasan: analyze(tahun, overrides).ringkasan });
  });

  app.post('/api/simulasi-pos', async (req, res) => {
    const { nama, jenis } = req.body ?? {};
    const lon = number(req.body?.lon);
    const lat = number(req.body?.lat);
    const radius = number(req.body?.radius_km);
    const overrides = await store.listPopulation();
    const tahun = yearFrom(req.body?.tahun, overrides);
    if (typeof nama !== 'string' || !nama.trim() || nama.trim().length > 80 ||
        !['Layanan Kesehatan Bergerak', 'Siaga Ambulans Rujukan'].includes(jenis)) {
      throw new ApiError(400, 'Isi nama skenario (1–80 karakter) dan pilih jenis layanan.');
    }
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90 ||
        !Number.isFinite(radius) || radius < 1 || radius > 25) {
      throw new ApiError(400, 'Koordinat WGS 84 dan radius 1–25 km diperlukan.');
    }
    const id = randomUUID();
    const feature = {
      type: 'Feature', id,
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: {
        nm_pos: nama.trim(), jns_inter: jenis, radius_km: radius, tahun, asal: 'simulasi',
        hasil: coverageAt(tahun, overrides, [lon, lat], radius), dibuat: new Date().toISOString()
      }
    };
    await store.saveScenario(feature);
    res.status(201).json(feature);
  });

  app.delete('/api/simulasi-pos/:id', async (req, res) => {
    const { id } = req.params;
    if (!await store.deleteScenario(id)) throw new ApiError(404, 'Skenario tersimpan tidak ditemukan.');
    res.status(204).end();
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

  app.use(express.static(path.join(root, 'public')));

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) return res.status(error.status).json({ error: error.message });
    if (error instanceof StoreUnavailableError) return res.status(503).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Format JSON tidak valid.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Ukuran permintaan melebihi batas.' });
    console.error(error);
    res.status(500).json({ error: 'Terjadi kesalahan saat memproses permintaan.' });
  });

  return app;
}

const app = createApp();
export default app;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, host);
  server.on('listening', () => {
    console.log(`Pringcare tersedia di http://${host}:${server.address().port}`);
  });
  server.on('error', error => {
    console.error(`Server Pringcare gagal dijalankan: ${error.message}`);
    process.exitCode = 1;
  });
}
