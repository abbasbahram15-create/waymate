/** Reviews (`Review`): the author's public profile, stars and comment. Mirrors src/services/mock/views.ts. */
import type { ID, Review } from '@/services/types';

import type { RequestContext } from '../core/context';
import { publicProfile } from './people';
import { loadReviews, loadUsers, type ReviewRow, type UserRow } from './rows';
import { definedOnly } from './shared';

export function reviewView(ctx: RequestContext, r: ReviewRow, author: UserRow): Review {
  return definedOnly({
    id: r.id,
    bookingId: r.booking_id,
    author: publicProfile(ctx, author),
    stars: r.stars,
    comment: r.comment ?? undefined,
    createdAt: r.created_at,
  });
}

/** Reviews from rows already loaded, in their order (reviews whose author is gone are left out). */
export async function reviewViewsFromRows(ctx: RequestContext, rows: readonly ReviewRow[]): Promise<Review[]> {
  const authors = await loadUsers(
    ctx,
    rows.map((r) => r.author_id),
  );
  const out: Review[] = [];
  for (const r of rows) {
    const author = authors.get(r.author_id);
    if (author) out.push(reviewView(ctx, r, author));
  }
  return out;
}

/** Reviews by id (two queries). */
export async function buildReviews(ctx: RequestContext, ids: Iterable<ID | null | undefined>): Promise<Map<ID, Review>> {
  const rows = await loadReviews(ctx, ids);
  const views = await reviewViewsFromRows(ctx, [...rows.values()]);
  return new Map(views.map((v) => [v.id, v]));
}
