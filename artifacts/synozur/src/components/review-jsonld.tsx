import { useEffect } from "react";
import { SITE_NAME, SITE_ORIGIN } from "@/lib/seo-config";

const ID = "review-jsonld";

export interface ReviewItem {
  quote: string;
  authorName: string;
  authorRole?: string | null;
  organization: string;
  /**
   * Optional verified rating explicitly supplied by the reviewer.
   * Never defaults or fabricates a star rating when absent.
   */
  ratingValue?: number | null;
  bestRating?: number;
  worstRating?: number;
}

export interface ReviewJsonLdProps {
  /** Page-level canonical URL the reviews live on. */
  canonicalUrl: string;
  reviews: ReviewItem[];
  /**
   * Optional verified aggregate rating. Only emitted when explicitly provided
   * alongside eligible verified reviews — never hardcoded or defaulted.
   */
  aggregateRating?: {
    ratingValue: number;
    reviewCount: number;
    bestRating?: number;
    worstRating?: number;
  } | null;
}

/**
 * Role/title tokens that indicate an anonymized job-title attribution rather
 * than a named individual (e.g. "Senior leader", "Vice President of Digital
 * Collaboration", "Product Marketing Group leader").
 */
const ANONYMOUS_ROLE_PATTERN =
  /\b(leader|leadership|director|manager|officer|president|vp|partner|executive|founder|owner|head|chief|ceo|cfo|coo|cto|cro|cio|cmo|chair|board|team|client|customer|member|anonymous|confidential)\b/i;

/**
 * Returns true only when `authorName` looks like a real named person rather
 * than a blank string or an anonymized role label.
 */
export function isNamedPersonAttribution(authorName: string | null | undefined): boolean {
  const trimmed = (authorName ?? "").trim();
  if (!trimmed) return false;
  if (ANONYMOUS_ROLE_PATTERN.test(trimmed)) return false;
  // Require at least two name tokens (e.g. "First Last") so single-word labels
  // are never emitted as fabricated schema.org Person names.
  const parts = trimmed.split(/\s+/).filter(Boolean);
  return parts.length >= 2;
}

/**
 * Pure JSON-LD builder for truthful review structured data.
 *
 * - Never fabricates `AggregateRating` or `reviewRating` defaults.
 * - Never emits anonymous role labels as `Person` names.
 * - Returns `null` when no truthful named-person reviews are available, so the
 *   page omits review markup while preserving site-wide Organization/page schema.
 */
export function buildReviewJsonLdData({
  canonicalUrl,
  reviews,
  aggregateRating,
}: ReviewJsonLdProps): Record<string, unknown> | null {
  const eligible = reviews.filter(
    (r) => r.quote.trim().length > 0 && isNamedPersonAttribution(r.authorName),
  );
  if (eligible.length === 0) return null;

  const itemReviewed = {
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_ORIGIN,
  };

  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: canonicalUrl,
    review: eligible.map((r) => {
      const entry: Record<string, unknown> = {
        "@type": "Review",
        reviewBody: r.quote,
        author: {
          "@type": "Person",
          name: r.authorName.trim(),
          ...(r.authorRole ? { jobTitle: r.authorRole } : {}),
          ...(r.organization
            ? {
                worksFor: {
                  "@type": "Organization",
                  name: r.organization,
                },
              }
            : {}),
        },
        itemReviewed,
      };
      if (typeof r.ratingValue === "number" && Number.isFinite(r.ratingValue)) {
        entry.reviewRating = {
          "@type": "Rating",
          ratingValue: r.ratingValue,
          bestRating: r.bestRating ?? 5,
          worstRating: r.worstRating ?? 1,
        };
      }
      return entry;
    }),
  };

  if (
    aggregateRating &&
    Number.isFinite(aggregateRating.ratingValue) &&
    Number.isFinite(aggregateRating.reviewCount) &&
    aggregateRating.reviewCount > 0
  ) {
    data.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: aggregateRating.ratingValue,
      bestRating: aggregateRating.bestRating ?? 5,
      worstRating: aggregateRating.worstRating ?? 1,
      reviewCount: aggregateRating.reviewCount,
    };
  }

  return data;
}

export function ReviewJsonLd({
  canonicalUrl,
  reviews,
  aggregateRating,
}: ReviewJsonLdProps) {
  useEffect(() => {
    const existing = document.getElementById(ID);
    const data = buildReviewJsonLdData({ canonicalUrl, reviews, aggregateRating });

    if (!data) {
      if (existing) existing.remove();
      return;
    }

    if (existing) existing.remove();
    const s = document.createElement("script");
    s.id = ID;
    s.type = "application/ld+json";
    s.text = JSON.stringify(data);
    document.head.appendChild(s);

    return () => {
      const el = document.getElementById(ID);
      if (el) el.remove();
    };
  }, [canonicalUrl, reviews, aggregateRating]);

  return null;
}
