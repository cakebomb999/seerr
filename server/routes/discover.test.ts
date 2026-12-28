import * as anilist from '@server/api/anilist';
import { MediaStatus, MediaType } from '@server/constants/media';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import * as malTop from '@server/lib/malTopAnime';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import assert from 'node:assert/strict';
import path from 'node:path';
import { it } from 'node:test';
import request from 'supertest';
import discoverRoutes from './discover';

const app = express();
app.use(
  OpenApiValidator.middleware({
    apiSpec: path.resolve('seerr-api.yml'),
    validateRequests: true,
    validateSecurity: false,
  })
);
app.use((_req, res) => res.sendStatus(200));

it('allows the TV filters on anime discovery', async () => {
  await request(app)
    .get('/api/v1/discover/anime')
    .query({
      network: 1,
      excludeKeywords: '3,4',
      firstAirDateGte: '2026-01-01',
      firstAirDateLte: '2026-12-31',
      withRuntimeGte: 10,
      withRuntimeLte: 60,
      voteAverageGte: 7,
      voteAverageLte: 10,
      voteCountGte: 10,
      voteCountLte: 100,
      watchRegion: 'US',
      watchProviders: '8|9',
      status: '3|4',
      certification: 'TV-14',
      certificationGte: 'TV-PG',
      certificationLte: 'TV-MA',
      certificationCountry: 'US',
      certificationMode: 'range',
    })
    .expect(200);
});

for (const endpoint of ['seasonal-anime', 'anime/top']) {
  it(`requires a positive whole page number on ${endpoint}`, async () => {
    const url = '/api/v1/discover/' + endpoint;
    for (const page of [0, -1, 1.5]) {
      await request(app).get(url).query({ page }).expect(400);
    }
    await request(app).get(url).expect(200);
    await request(app).get(url).query({ page: 2 }).expect(200);
  });
}

it('filters both anime lists per user before paging and exposes only status flags', async (t) => {
  const user = new User();
  user.permissions = Permission.MANAGE_BLOCKLIST;
  const routes = express();
  routes.use((req, _res, next) => {
    req.user = user;
    next();
  });
  routes.use(discoverRoutes);
  const items = Array.from({ length: 24 }, (_, i) => ({
    tmdbId: i + 1,
    anilistId: i + 1,
    title: 'Test',
    malScore: 9,
  }));
  t.mock.method(anilist, 'getSeasonalAnimeList', async () => items);
  t.mock.method(malTop, 'getMalTopAnime', async () => items);
  const media = [
    { tmdbId: 1, status: MediaStatus.AVAILABLE },
    { tmdbId: 2, status: MediaStatus.PARTIALLY_AVAILABLE },
    { tmdbId: 3, status: MediaStatus.PENDING, hasActiveRequest: true },
    { tmdbId: 4, status: MediaStatus.BLOCKLISTED },
    { tmdbId: 5, status: MediaStatus.UNKNOWN, hasActiveRequest: false, id: 99 },
  ];
  const lookup = t.mock.method(Media, 'getRelatedMedia', async () => media);
  const settings = getSettings().main;
  const previous = { ...settings };
  t.after(() => {
    Object.assign(settings, previous);
  });
  Object.assign(settings, {
    hideAvailable: true,
    hideRequested: true,
    hideBlocklisted: true,
  });
  for (const url of ['/seasonal-anime', '/anime/top']) {
    const { body } = await request(routes).get(url).expect(200);
    assert.equal(body.totalResults, 20);
    assert.equal(body.totalPages, 1);
    assert.equal(body.results[0].tmdbId, 5);
    assert.equal(body.results.at(-1).tmdbId, 24);
    assert.deepEqual(body.results[0].mediaInfo, {
      status: MediaStatus.UNKNOWN,
      hasActiveRequest: false,
    });
  }
  assert.deepEqual(
    lookup.mock.calls[0].arguments[1],
    items.map(({ tmdbId }) => ({ tmdbId, mediaType: MediaType.TV }))
  );
  assert.deepEqual(lookup.mock.calls[0].arguments[2], {
    includeActiveRequest: true,
  });
  settings.hideBlocklisted = false;
  assert.equal((await request(routes).get('/anime/top')).body.totalResults, 21);
  user.permissions = 0;
  assert.equal((await request(routes).get('/anime/top')).body.totalResults, 20);
});
