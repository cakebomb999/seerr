import mal from '@server/api/rating/myanimelist';
import cacheManager from '@server/lib/cache';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';

const adapter = mal['axios'].defaults.adapter;
afterEach(() => {
  mal['axios'].defaults.adapter = adapter;
  cacheManager.getCache('mal').flush();
});

it('requests distinct TV rankings from Jikan and keeps their order', async () => {
  const queries: unknown[] = [];
  mal['axios'].defaults.adapter = async (config) => {
    queries.push(config.params);
    const ids = config.params.filter ? [3, 1] : [1, 2];
    return {
      config,
      headers: {},
      status: 200,
      statusText: 'OK',
      data: {
        data: ids.map((mal_id) => ({ mal_id, type: 'TV', score: 9 })),
        pagination: { has_next_page: false },
      },
    };
  };

  const rated = await mal.getTopAnime(1);
  const popular = await mal.getTopAnime(1, 'bypopularity');
  assert.deepEqual(queries, [
    { type: 'tv', filter: undefined, page: 1, limit: 25 },
    { type: 'tv', filter: 'bypopularity', page: 1, limit: 25 },
  ]);
  assert.deepEqual(
    rated.map((item) => item.malId),
    [1, 2]
  );
  assert.deepEqual(
    popular.map((item) => item.malId),
    [3, 1]
  );
});

it('rejects the entire ranking if a later page fails', async () => {
  mal['axios'].defaults.adapter = async (config) => {
    if (config.params.page === 2) throw new Error('HTTP 504');
    return {
      config,
      headers: {},
      status: 200,
      statusText: 'OK',
      data: {
        data: [{ mal_id: 1, type: 'TV', score: 9 }],
        pagination: { has_next_page: true },
      },
    };
  };
  await assert.rejects(mal.getTopAnime(2), /HTTP 504/);
});
