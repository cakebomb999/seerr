import mal from '@server/api/rating/myanimelist';
import axios from 'axios';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { setImmediate } from 'node:timers/promises';

it(
  'serves old pages during a single refresh and backs off after a failure',
  { timeout: 5000 },
  async (t) => {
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
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    t.mock.method(axios, 'get', async () => ({
      data: [{ mal_id: 1, themoviedb_id: { tv: 2 }, type: 'TV' }],
    }));
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const fetch = t.mock.method(
      mal,
      'getTopAnime',
      async (_pages: number, filter?: string) => {
        await pending;
        return filter ? [] : [{ malId: 1, score: 9 }];
      }
    );

    assert.deepEqual(await getMalTopAnime('rating'), old);
    assert.deepEqual(await getMalTopAnime('popularity'), old);
    assert.equal(fetch.mock.callCount(), 1);
    finish();
    await setImmediate();
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(await getMalTopAnime('rating'), old);
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(await readFile(file, 'utf8'), snapshot);

    await writeFile(file, JSON.stringify({ byRating: [], byPopularity: [] }));
    await assert.rejects(getMalTopAnime('rating'), /temporarily unavailable/);
    now += 10 * 60 * 1000;
    fetch.mock.mockImplementation(async () => [{ malId: 1, score: 9 }]);
    const fresh = [{ tmdbId: 2, malScore: 9 }];
    assert.deepEqual(await getMalTopAnime('rating'), fresh);
    assert.deepEqual(await getMalTopAnime('popularity'), fresh);
    assert.equal(fetch.mock.callCount(), 4);
  }
);
