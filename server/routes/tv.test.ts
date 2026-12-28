import * as anilist from '@server/api/anilist';
import mal from '@server/api/rating/myanimelist';
import RottenTomatoes from '@server/api/rating/rottentomatoes';
import { ANIME_KEYWORD_ID } from '@server/api/themoviedb/constants';
import axios from 'axios';
import express from 'express';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import request from 'supertest';
import tvRoutes from './tv';

it('serves either rating when the other provider fails', async (t) => {
  const app = express().use('/tv', tvRoutes);
  const old = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = old;
  });
  axios.defaults.adapter = async (config) => ({
    config,
    headers: {},
    status: 200,
    statusText: 'OK',
    data: {
      id: 45,
      name: 'Test',
      keywords: { results: [{ id: ANIME_KEYWORD_ID }] },
    },
  });
  const fail = async () => {
    throw new Error('unavailable');
  };
  const mapping = t.mock.method(anilist, 'getMalIdFromTmdb', fail);
  const rt = t.mock.method(
    RottenTomatoes.prototype,
    'getTVRatings',
    async () => ({ criticsScore: 77 })
  );
  t.mock.method(mal, 'getRatingByMalId', async () => ({ score: 9 }));
  const ratings = () => request(app).get('/tv/45/ratingscombined');
  assert.deepEqual((await ratings().expect(200)).body, {
    rt: { criticsScore: 77 },
  });
  mapping.mock.mockImplementation(async () => 1);
  rt.mock.mockImplementation(fail);
  assert.deepEqual((await ratings().expect(200)).body, { mal: { score: 9 } });
});
