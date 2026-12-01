import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { analyze, dynamicLayer, layers } from '../lib/analisis.js';
import { createStoreFromEnv, createSupabaseStore, StoreUnavailableError } from '../lib/store.js';
import { hitungJangkauan } from '../public/js/jangkauan.js';
import { createApp } from '../server.js';

test('rekap menggunakan sembilan titik kecamatan dan ambang lebih dari 55 menit', () => {
  const active = analyze(2026, {});
  const past = analyze(2021, {});
  assert.deepEqual(active.ringkasan, {
    total_lansia: 60721, jumlah_kecamatan: 9, kecamatan_tercatat: 9, kecamatan_luar: 2,
    lansia_luar: 9800, prioritas_utama: 'Pardasuka'
  });
  assert.equal(past.ringkasan.total_lansia, 50838);
  assert.equal(past.ringkasan.lansia_luar, 8190);
  const points = dynamicLayer('titik_kecamatan', active).features;
  assert.deepEqual(points.map(point => point.properties.nama), [
    'Pardasuka', 'Pagelaran Utara', 'Adiluwih', 'Sukoharjo', 'Ambarawa', 'Banyumas', 'Pringsewu', 'Gadingrejo', 'Pagelaran'
  ]);
  assert.ok(points.every(point => point.geometry.type === 'Point'));
  assert.deepEqual(layers.rsu.features.map(row => row.id).sort(), ['1802038', '1803010', '1810003', '1871002']);
});

test('revisi kecamatan menjaga total dan proyeksi kosong tetap null', () => {
  const initial = analyze(2026, {});
  const district = initial.kecamatan[0];
  const overrides = { 2027: { [district.kode]: 7001 } };
  const next = analyze(2027, overrides);
  assert.equal(next.ringkasan.total_lansia, 7001);
  assert.equal(next.ringkasan.kecamatan_tercatat, 1);
  assert.equal(next.kecamatan.find(row => row.kode === district.kode).lansia, 7001);
  assert.equal(next.kecamatan.find(row => row.kode !== district.kode).lansia, null);
  assert.equal(next.pekon.filter(row => row.lansia !== null).length, 0);
  assert.equal(analyze(2026, overrides).ringkasan.total_lansia, 60721);
});

test('simulasi Turf menghitung titik kecamatan di luar jangkauan yang masuk radius', () => {
  const points = dynamicLayer('titik_kecamatan', analyze(2026, {})).features;
  const target = points.find(row => row.properties.luar_jangkauan);
  const result = hitungJangkauan(points, target.geometry.coordinates, 5);
  assert.equal(result.sebelum.kecamatan, 2);
  assert.equal(result.baru.kecamatan, 1);
  assert.ok(result.kecamatanBaru.some(row => row.kode === target.id && row.km === 0));
  assert.equal(result.sebelum.lansia - result.sesudah.lansia, result.baru.lansia);
  assert.equal(result.sebelum.kecamatan - result.sesudah.kecamatan, result.baru.kecamatan);
  assert.equal(hitungJangkauan(points, [0, 0], 5).baru.kecamatan, 0);
});

function postgrestFixture(legacyScenario) {
  const population = new Map();
  const scenarios = new Map([[legacyScenario.id, legacyScenario]]);
  const json = data => Response.json(data);

  return async (input, init) => {
    const url = new URL(input);
    const params = url.searchParams;
    const body = () => JSON.parse(init.body);
    assert.equal(new Headers(init.headers).get('apikey'), 'sb_secret_fixture');
    if (url.pathname === '/rest/v1/pringcare_lansia') {
      if (init.method === 'GET') {
        assert.equal(params.get('select'), 'tahun,kode,jumlah');
        return json([...population.values()].map(({ tahun, kode, jumlah }) => ({ tahun, kode, jumlah })));
      }
      assert.equal(init.method, 'POST');
      assert.equal(params.get('on_conflict'), 'tahun,kode');
      assert.match(new Headers(init.headers).get('prefer'), /resolution=merge-duplicates/);
      const row = body();
      population.set(`${row.tahun}:${row.kode}`, row);
      return new Response(null, { status: 201 });
    }
    assert.equal(url.pathname, '/rest/v1/pringcare_simulasi_pos');
    if (init.method === 'GET') {
      assert.equal(params.get('select'), 'id,type,geometry,properties');
      assert.equal(params.get('order'), 'urutan.asc');
      return json([...scenarios.values()]);
    }
    if (init.method === 'POST') {
      const feature = body();
      scenarios.set(feature.id, feature);
      return new Response(null, { status: 201 });
    }
    assert.equal(init.method, 'DELETE');
    assert.equal(params.get('select'), 'id');
    const id = params.get('id').slice(3);
    return json(scenarios.delete(id) ? [{ id }] : []);
  };
}

test('API mempertahankan payload dan dapat membaca ulang data dari Supabase pada instans baru', async t => {
  const district = layers.titik_kecamatan.features[0];
  const [lon, lat] = district.geometry.coordinates;
  const fetcher = postgrestFixture({
    id: 'skenario-lama', type: 'Feature', geometry: district.geometry,
    properties: { tahun: 2026, radius_km: 5, hasil: { baru: { pekon: 3 } } }
  });
  let server;
  t.after(async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  });

  async function start() {
    const store = createSupabaseStore({ url: 'https://fixture.supabase.co', key: 'sb_secret_fixture', fetch: fetcher });
    server = createApp({ store }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  }

  let origin = await start();
  const fetchApi = (url, body, method = body ? 'POST' : 'GET') => fetch(origin + '/api' + url, {
    method, body: body && JSON.stringify(body), headers: body ? { 'Content-Type': 'application/json' } : {}
  });

  const positions = await (await fetchApi('/spatial/pos_intervensi')).json();
  assert.equal(positions.features.find(row => row.id === 'skenario-lama').properties.hasil.baru.kecamatan, 1);
  const change = { tingkat: 'kecamatan', kode: district.id, tahun: 2026, jumlah: district.properties.lan_2026 + 100 };
  assert.equal((await fetchApi('/data-lansia', { ...change, jumlah: null })).status, 400);
  assert.equal((await fetchApi('/data-lansia', { ...change, kode: '0000' })).status, 404);
  assert.equal((await fetchApi('/rekap?tahun=2027')).status, 400);
  assert.equal((await fetchApi('/spatial/invalid')).status, 404);
  const saved = await fetchApi('/data-lansia', change);
  assert.equal(saved.status, 200);
  const updated = await (await fetchApi('/rekap')).json();
  assert.deepEqual(await saved.json(), { ...change, kecamatan_diperbarui: 1, ringkasan: updated.ringkasan });
  assert.equal(updated.ringkasan.total_lansia, 60821);
  assert.equal(updated.ringkasan.lansia_luar, 9900);
  const updatedMap = await (await fetchApi('/spatial/titik_kecamatan')).json();
  const recalculated = updatedMap.features.find(row => row.id === district.id).properties;
  assert.equal(recalculated.seri[2026], change.jumlah);
  assert.ok(recalculated.kepadatan > district.properties.kpd_lansia);
  assert.ok(recalculated.skor > district.properties.skor_akses);

  const scenario = await fetchApi('/simulasi-pos', {
    nama: 'Contoh validasi', jenis: 'Siaga Ambulans Rujukan', lon, lat, tahun: 2026, radius_km: 5
  });
  assert.equal(scenario.status, 201);
  const feature = await scenario.json();
  const { id, properties } = feature;
  assert.equal(properties.hasil.baru.lansia, 6000);
  await new Promise(resolve => server.close(resolve));
  origin = await start();
  const restored = await (await fetchApi('/spatial/pos_intervensi')).json();
  assert.equal(restored.features.length, 8);
  assert.deepEqual(restored.features.find(row => row.id === id), feature);
  assert.equal((await (await fetchApi('/rekap')).json()).ringkasan.total_lansia, 60821);
  assert.equal((await fetchApi('/simulasi-pos/POS-01', null, 'DELETE')).status, 404);
  assert.equal((await fetchApi(`/simulasi-pos/${id}`, null, 'DELETE')).status, 204);
  assert.equal((await (await fetchApi('/spatial/pos_intervensi')).json()).features.length, 7);
});

test('mode lokal memakai data dasar saat Supabase belum dikonfigurasi', async () => {
  const preview = createStoreFromEnv({});
  assert.deepEqual(await preview.listPopulation(), {});
  assert.deepEqual(await preview.listScenarios(), []);
  await assert.rejects(preview.savePopulation({}), StoreUnavailableError);
  const hosted = createStoreFromEnv({ VERCEL: '1' });
  await assert.rejects(hosted.listPopulation(), StoreUnavailableError);
});
