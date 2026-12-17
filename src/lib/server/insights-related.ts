/**
 * Related-content ranking and the template links an article page renders around its body
 * (cornerstone, related articles, calls to action). Owned by the public article templates.
 */
import type { ArticleRow } from "./insights";

/** Links the article template adds outside the body, recorded in the internal link graph. */
export async function templateLinksFor(_a: ArticleRow): Promise<{ href: string; text: string; location: string }[]> {
  return [];
}
