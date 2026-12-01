import { createClient } from '@supabase/supabase-js';

const populationTable = 'pringcare_lansia';
const scenarioTable = 'pringcare_simulasi_pos';
const pageSize = 500;

export class StoreUnavailableError extends Error {
  constructor() {
    super('Penyimpanan Supabase belum dikonfigurasi. Atur SUPABASE_URL dan kunci server.');
  }
}

function assertSuccess(result, operation) {
  if (result.error) throw new Error(`Supabase gagal ${operation}.`, { cause: result.error });
  return result.data;
}

async function allRows(query, operation) {
  const rows = [];
  while (true) {
    const page = assertSuccess(await query().range(rows.length, rows.length + pageSize - 1), operation);
    if (page.length === 0) return rows;
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export function createSupabaseStore({ url, key, fetch: fetcher }) {
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: fetcher ? { fetch: fetcher } : {}
  });

  return {
    async listPopulation() {
      const rows = await allRows(() => client.from(populationTable).select('tahun,kode,jumlah')
        .order('tahun').order('kode'), 'membaca revisi populasi');
      const overrides = {};
      for (const { tahun, kode, jumlah } of rows) (overrides[tahun] ??= {})[kode] = jumlah;
      return overrides;
    },
    async savePopulation(row) {
      assertSuccess(await client.from(populationTable).upsert(row, { onConflict: 'tahun,kode' }), 'menyimpan revisi populasi');
    },
    async listScenarios() {
      return allRows(() => client.from(scenarioTable).select('id,type,geometry,properties')
        .order('urutan'), 'membaca skenario pos');
    },
    async saveScenario(feature) {
      assertSuccess(await client.from(scenarioTable).insert(feature), 'menyimpan skenario pos');
    },
    async deleteScenario(id) {
      const rows = assertSuccess(await client.from(scenarioTable).delete().eq('id', id).select('id'), 'menghapus skenario pos');
      return rows.length > 0;
    }
  };
}

export function createStoreFromEnv(env = process.env) {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim() || env.SERVICE_ROLE_KEY?.trim();

  if (url && key && !key.startsWith('sb_publishable_')) return createSupabaseStore({ url, key });

  const unavailable = async () => { throw new StoreUnavailableError(); };
  const localPreview = env.VERCEL !== '1' && !url && !key;
  return {
    listPopulation: localPreview ? async () => ({}) : unavailable,
    listScenarios: localPreview ? async () => [] : unavailable,
    savePopulation: unavailable,
    saveScenario: unavailable,
    deleteScenario: unavailable
  };
}
