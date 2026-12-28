import type { RankedTmdbAnime } from '@server/api/anilist';
import { getMalToTmdbMap, resolveMalRankingToTmdb } from '@server/api/anilist';
import mal from '@server/api/rating/myanimelist';
import logger from '@server/logger';
import { promises as fsp } from 'fs';
import path from 'path';

const REFRESH_INTERVAL_MSEC = 24 * 3600 * 1000;
const RETRY_INTERVAL_MSEC = 10 * 60 * 1000;
const TOP_PAGES = 10; // 10 x 25 entries per ranking, deduped to ~150 shows

const LOCAL_PATH = process.env.CONFIG_DIRECTORY
  ? `${process.env.CONFIG_DIRECTORY}/mal-top-anime.json`
  : path.join(__dirname, '../../config/mal-top-anime.json');

export type MalTopSort = 'rating' | 'popularity';

interface MalTopCache {
  version?: 2;
  updatedAt: number;
  byRating: RankedTmdbAnime[];
  byPopularity: RankedTmdbAnime[];
}

let retryAfter = 0;
let building: Promise<MalTopCache> | null = null;

const readFromDisk = async (): Promise<MalTopCache | null> => {
  try {
    const raw = await fsp.readFile(LOCAL_PATH, 'utf-8');
    const cache: MalTopCache = JSON.parse(raw);
    if (
      !Array.isArray(cache?.byRating) ||
      !cache.byRating.length ||
      !Array.isArray(cache.byPopularity) ||
      !cache.byPopularity.length
    ) {
      return null;
    }
    return cache;
  } catch {
    return null;
  }
};

const build = async (): Promise<MalTopCache> => {
  logger.info('Building MyAnimeList top anime list', { label: 'MyAnimeList' });

  const malToTmdb = await getMalToTmdbMap();

  // Sequential, not parallel: one shared rate-limited client, and Jikan is
  // quick to 429 on bursts.
  const ratingRanking = await mal.getTopAnime(TOP_PAGES);
  const popularityRanking = await mal.getTopAnime(TOP_PAGES, 'bypopularity');

  const cache: MalTopCache = {
    version: 2,
    updatedAt: Date.now(),
    byRating: resolveMalRankingToTmdb(ratingRanking, malToTmdb),
    byPopularity: resolveMalRankingToTmdb(popularityRanking, malToTmdb),
  };

  if (!cache.byRating.length || !cache.byPopularity.length) {
    throw new Error('Incomplete MyAnimeList rankings');
  }

  try {
    const tmp = LOCAL_PATH + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(cache));
    await fsp.rename(tmp, LOCAL_PATH);
  } catch (e) {
    logger.warn('Failed to persist MyAnimeList top anime list', {
      label: 'MyAnimeList',
      errorMessage: e.message,
    });
  }

  logger.info(
    `Built MyAnimeList top anime list (${cache.byRating.length} rated, ${cache.byPopularity.length} popular)`,
    { label: 'MyAnimeList' }
  );

  return cache;
};

const getCache = async (): Promise<MalTopCache> => {
  const onDisk = await readFromDisk();
  if (
    onDisk?.version === 2 &&
    Date.now() - onDisk.updatedAt < REFRESH_INTERVAL_MSEC
  ) {
    return onDisk;
  }

  if (Date.now() < retryAfter) {
    if (onDisk) return onDisk;
    throw new Error('MyAnimeList ranking refresh is temporarily unavailable');
  }

  if (!building) {
    building = build()
      .catch((e) => {
        retryAfter = Date.now() + RETRY_INTERVAL_MSEC;
        if (!onDisk) throw e;
        logger.warn(
          'Using stale MyAnimeList top anime list after build failure',
          {
            label: 'MyAnimeList',
            errorMessage: e.message,
          }
        );
        return onDisk;
      })
      .finally(() => {
        building = null;
      });
  }

  // Serve cached pages immediately. Only the first load needs to wait for Jikan.
  return onDisk ?? building;
};

export const getMalTopAnime = async (
  sort: MalTopSort
): Promise<RankedTmdbAnime[]> => {
  const cache = await getCache();
  return sort === 'popularity' ? cache.byPopularity : cache.byRating;
};
