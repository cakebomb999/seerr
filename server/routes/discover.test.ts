import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import path from 'node:path';
import { it } from 'node:test';
import request from 'supertest';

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
