import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReviewJsonLdData,
  isNamedPersonAttribution,
} from "./review-jsonld";

test("isNamedPersonAttribution rejects anonymous role labels", () => {
  assert.equal(isNamedPersonAttribution("Senior leader"), false);
  assert.equal(
    isNamedPersonAttribution("Vice President of Digital Collaboration"),
    false,
  );
  assert.equal(
    isNamedPersonAttribution("Product Marketing Group leader"),
    false,
  );
  assert.equal(isNamedPersonAttribution("Chief Operating Officer"), false);
  assert.equal(isNamedPersonAttribution("Senior Partner"), false);
  assert.equal(isNamedPersonAttribution("CEO"), false);
  assert.equal(isNamedPersonAttribution(""), false);
  assert.equal(isNamedPersonAttribution("Chris"), false);
});

test("isNamedPersonAttribution accepts real named individuals", () => {
  assert.equal(isNamedPersonAttribution("Tim Oas"), true);
  assert.equal(isNamedPersonAttribution("Jane Doe"), true);
});

test("buildReviewJsonLdData returns null when all testimonials are anonymized", () => {
  const data = buildReviewJsonLdData({
    canonicalUrl: "https://www.synozur.com/clients",
    reviews: [
      {
        quote: "Great work.",
        authorName: "Senior leader",
        organization: "North American luxury manufacturer",
      },
      {
        quote: "Transformed collaboration.",
        authorName: "Vice President of Digital Collaboration",
        organization: "North American Energy Company",
      },
      {
        quote: "Shared way to plan.",
        authorName: "Product Marketing Group leader",
        organization: "Microsoft Modern Work",
      },
    ],
  });
  assert.equal(data, null);
});

test("buildReviewJsonLdData never fabricates aggregateRating or reviewRating", () => {
  const data = buildReviewJsonLdData({
    canonicalUrl: "https://www.synozur.com/clients",
    reviews: [
      {
        quote: "Our partnership opened up new ways of thinking.",
        authorName: "Tim Oas",
        authorRole: "Owner and Winemaker",
        organization: "Story Cellars",
      },
    ],
  });
  assert.ok(data);
  assert.equal("aggregateRating" in data, false);
  const reviews = data.review as Array<Record<string, unknown>>;
  assert.equal(reviews.length, 1);
  assert.equal("reviewRating" in reviews[0], false);
  assert.deepEqual(reviews[0].author, {
    "@type": "Person",
    name: "Tim Oas",
    jobTitle: "Owner and Winemaker",
    worksFor: { "@type": "Organization", name: "Story Cellars" },
  });
});
