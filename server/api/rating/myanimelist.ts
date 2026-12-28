import ExternalAPI from '@server/api/externalapi';
import cacheManager from '@server/lib/cache';
import logger from '@server/logger';
import { z } from 'zod';

export interface MalRating {
  title: string;
  url: string;
  score: number;
  scoreCount: number;
}

const score = z.number().min(0).max(10).nullable();

const animeDetails = z.object({
  data: z.object({
    url: z.string().startsWith('https://myanimelist.net/anime/'),
    title: z.string(),
    score,
    scoredBy: z.number().int().nonnegative().nullable(),
  }),
});

const topPage = z.object({
  meta: z.object({ pagination: z.object({ hasNextPage: z.boolean() }) }),
  data: z
    .array(
      z.object({
        malId: z.number().int().positive(),
        type: z.string().nullable(),
        score,
      })
    )
    .nonempty(),
});

export interface MalRankedEntry {
  malId: number;
  score: number;
}

export type MalTopFilter = 'bypopularity' | undefined;

// https://jikan.lucashdo.com/docs
class MyAnimeList extends ExternalAPI {
  constructor() {
    super(
      'https://jikan.lucashdo.com/v1',
      {},
      {
        nodeCache: cacheManager.getCache('mal').data,
        timeout: 10000,
        rateLimit: {
          // jikan-edge allows 60 requests per minute across all routes.
          maxRPS: 1,
          maxRequests: 1,
        },
      }
    );
  }

  public async getRatingByMalId(malId: number): Promise<MalRating | null> {
    try {
      const { data } = await this.get<z.infer<typeof animeDetails>>(
        `/anime/${malId}`,
        undefined,
        43200,
        { transform: animeDetails.parse }
      );

      if (!data.score) {
        return null;
      }

      return {
        title: data.title,
        url: data.url,
        score: data.score,
        scoreCount: data.scoredBy ?? 0,
      };
    } catch (e) {
      logger.debug('Failed to retrieve MyAnimeList rating', {
        label: 'MyAnimeList',
        errorMessage: e.message,
        malId,
      });
      return null;
    }
  }

  public async getTopAnime(
    pages: number,
    filter?: MalTopFilter
  ): Promise<MalRankedEntry[]> {
    const entries: MalRankedEntry[] = [];

    for (let page = 1; page <= pages; page++) {
      const response = await this.get<z.infer<typeof topPage>>(
        '/top/anime',
        { params: { type: 'tv', filter, page, limit: 50 } },
        43200,
        { transform: topPage.parse }
      );

      for (const entry of response.data) {
        if (entry.type === 'TV' && entry.score) {
          entries.push({ malId: entry.malId, score: entry.score });
        }
      }

      if (!response.meta.pagination.hasNextPage) {
        break;
      }
    }

    return entries;
  }
}

// One queue for ranking pages and all detail requests.
export default new MyAnimeList();
