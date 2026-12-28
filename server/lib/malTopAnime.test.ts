import MyAnimeList from '@server/api/rating/myanimelist';
import axios from 'axios';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';

it('keeps both old rankings if one refresh is empty', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'seerr-mal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.CONFIG_DIRECTORY = dir;
  const { getMalTopAnime } = await import('@server/lib/malTopAnime');
  const file = join(dir, 'mal-top-anime.json');
  const old = [{ tmdbId: 7, malScore: 8 }];
  const snapshot = JSON.stringify({
    updatedAt: 0,
    byRating: old,
    byPopularity: old,
  });
  await writeFile(file, snapshot);
  t.mock.method(axios, 'get', async () => ({
    data: [{ mal_id: 1, themoviedb_id: { tv: 2 }, type: 'TV' }],
  }));
  t.mock.method(
    MyAnimeList.prototype,
    'getTopAnime',
    async (_pages: number, filter?: string) =>
      filter ? [] : [{ malId: 1, score: 9 }]
  );
  assert.deepEqual(await getMalTopAnime('rating'), old);
  assert.equal(await readFile(file, 'utf8'), snapshot);
});
