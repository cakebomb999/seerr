import mal from '@server/api/rating/myanimelist';
import cacheManager from '@server/lib/cache';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';

const adapter = mal['axios'].defaults.adapter;
afterEach(() => {
  mal['axios'].defaults.adapter = adapter;
  cacheManager.getCache('mal').flush();
});

it('reads jikan-edge ratings and retries invalid responses before caching', async () => {
  const title = 'Sousou no Frieren';
  const url = 'https://myanimelist.net/anime/52991/Sousou_no_Frieren';
  const score = 9.24;
  let calls = 0;
  mal['axios'].defaults.adapter = async (config) => {
    calls++;
    return {
      config,
      headers: {},
      status: 200,
      statusText: 'OK',
      data: {
        data: { title, url, score, scoredBy: calls === 1 ? 'invalid' : 964365 },
      },
    };
  };

  assert.equal(await mal.getRatingByMalId(52991), null);
  const expected = { title, url, score, scoreCount: 964365 };
  assert.deepEqual(await mal.getRatingByMalId(52991), expected);
  assert.deepEqual(await mal.getRatingByMalId(52991), expected);
  assert.equal(calls, 2);
});

it('requests distinct TV rankings from jikan-edge and keeps their order', async () => {
  const queries: unknown[] = [];
  mal['axios'].defaults.adapter = async (config) => {
    assert.equal(config.baseURL, 'https://jikan.lucashdo.com/v1');
    assert.equal(config.url, '/top/anime');
    queries.push(config.params);
    const ids = config.params.filter ? [3, 1] : [1, 2];
    return {
      config,
      headers: {},
      status: 200,
      statusText: 'OK',
      data: {
        data: ids.map((malId) => ({ malId, type: 'TV', score: 9 })),
        meta: { pagination: { hasNextPage: false } },
      },
    };
  };

  const rated = await mal.getTopAnime(2);
  const popular = await mal.getTopAnime(2, 'bypopularity');
  assert.deepEqual(queries, [
    { type: 'tv', filter: undefined, page: 1, limit: 50 },
    { type: 'tv', filter: 'bypopularity', page: 1, limit: 50 },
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
        data: [{ malId: 1, type: 'TV', score: 9 }],
        meta: { pagination: { hasNextPage: true } },
      },
    };
  };
  await assert.rejects(mal.getTopAnime(2), /HTTP 504/);
});
