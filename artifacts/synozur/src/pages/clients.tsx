import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Meta } from "@/lib/meta";
import { Link } from "wouter";
import { ArrowRight, Quote } from "lucide-react";
import { api, type CaseStudyDto } from "@/lib/api";
import { caseStudies as staticCaseStudies } from "@/data/case-studies";
import { clientLogos } from "@/data/logos";
import { LogoRotator } from "@/components/logo-rotator";
import { ReviewJsonLd } from "@/components/review-jsonld";
import { SITE_ORIGIN } from "@/lib/seo-config";
import { PageHero } from "@/components/layout/page-hero";

type DisplayQuote = {
  id: string;
  quote: string;
  name: string;
  org: string;
  caseStudySlug: string | null;
};

type ClientCaseStudyCard = Pick<
  CaseStudyDto,
  "slug" | "title" | "heroImage" | "industry" | "tag" | "summary" | "client"
>;

// Exclude Synozur's two internal self-studies on /clients only; they remain
// visible on /case-studies and their global `featured` flags stay untouched.
const SYNOZUR_SELF_STUDY_SLUGS = new Set([
  "synozur-frontier-firm",
  "synozur-ai-native-transformation-company",
]);

function isExternalClientCaseStudy(study: {
  slug: string;
  client?: string | null;
}): boolean {
  if (SYNOZUR_SELF_STUDY_SLUGS.has(study.slug)) return false;
  if (study.client && study.client.trim().toLowerCase() === "synozur") {
    return false;
  }
  return true;
}

// Hardcoded defaults used when the DB-backed `client_testimonials`
// table is empty. The /clients page continues to render even if the
// testimonials endpoint is unreachable.
const DEFAULT_QUOTES: DisplayQuote[] = [
  {
    id: "default-luxury-manufacturer",
    quote:
      "Our journey with the Company Operating System has truly transformed the way we operate and lead. The clear focus on priorities and performance metrics have empowered us to make strategic decisions more effectively.",
    name: "Senior leader",
    org: "North American luxury manufacturer",
    caseStudySlug: "management-makeover-at-a-luxury-brand",
  },
  {
    id: "default-energy-company",
    quote:
      "Synozur's impact through this project has truly revolutionized how our employees interact and collaborate, positioning us for greater innovation and success.",
    name: "Vice President of Digital Collaboration",
    org: "North American Energy Company",
    caseStudySlug: "energy-company-reinvents-employee-experience-and-effectiveness",
  },
  {
    id: "default-microsoft-pmg",
    quote:
      "The team finally had a shared way to plan, measure, and adjust together — instead of reinventing the playbook every quarter.",
    name: "Product Marketing Group leader",
    org: "Microsoft Modern Work",
    caseStudySlug: "transforming-management-frameworks-at-microsoft",
  },
];

const INDUSTRIES = [
  {
    title: "Technology & Software",
    body: "Platforms, ISVs, and Microsoft partners moving from product-led to AI-native.",
  },
  {
    title: "Financial Services",
    body: "Banks, insurers, and asset managers modernizing distribution and the workplace around it.",
  },
  {
    title: "Energy & Industrials",
    body: "Operators bringing transformation programs into engineering, field, and back-office teams.",
  },
  {
    title: "Consumer & Retail",
    body: "Brands aligning go-to-market, content, and digital workplace with the pace of category change.",
  },
  {
    title: "Manufacturing & Automotive",
    body: "Global manufacturers connecting strategy to shop-floor adoption and supplier collaboration.",
  },
  {
    title: "Healthcare & Life Sciences",
    body: "Providers, payers, and pharma teams adopting governed AI and modern collaboration patterns.",
  },
  {
    title: "Media & Entertainment",
    body: "Studios and publishers reshaping creative operations around AI-assisted workflows.",
  },
  {
    title: "Professional Services",
    body: "Consultancies and agencies industrializing delivery with shared frameworks and tooling.",
  },
];

export default function Clients() {
  const testimonialsQ = useQuery({
    queryKey: ["testimonials"],
    queryFn: () => api.listTestimonials(),
  });
  const caseStudiesQ = useQuery({
    queryKey: ["case-studies"],
    queryFn: () => api.listCaseStudies(),
  });

  const quotes: DisplayQuote[] = useMemo(() => {
    const items = testimonialsQ.data?.items ?? [];
    if (items.length === 0) return DEFAULT_QUOTES;
    return items.map((t) => ({
      id: t.id,
      quote: t.quote,
      name: t.authorName,
      org: t.organization,
      caseStudySlug: t.caseStudySlug ?? null,
    }));
  }, [testimonialsQ.data]);

  const caseStudies: ClientCaseStudyCard[] = useMemo(() => {
    const items = caseStudiesQ.data?.items ?? [];
    const source: ClientCaseStudyCard[] =
      items.length > 0
        ? items
        : staticCaseStudies.map((s) => ({
            slug: s.slug,
            title: s.title,
            heroImage: s.heroImage,
            industry: s.industry,
            tag: s.tag,
            summary: s.summary,
            client: s.client,
          }));
    return source.filter(isExternalClientCaseStudy);
  }, [caseStudiesQ.data]);

  return (
    <div className="w-full">
      <Meta
        title="Our Clients"
        description="Synozur partners with global enterprises and breakout growth companies. With years of experience working with global customers across various industries, we have the insights to tackle complex challenges and drive meaningful change."
      />
      <ReviewJsonLd
        canonicalUrl={`${SITE_ORIGIN}/clients`}
        reviews={(testimonialsQ.data?.items ?? []).map((t) => ({
          quote: t.quote,
          authorName: t.authorName,
          authorRole: t.authorRole,
          organization: t.organization,
        }))}
      />

      {/* 1. PageHero */}
      <PageHero
        eyebrow="Our Clients"
        title="Global experience and deep expertise."
        subtitle="With years of experience working with global customers across various industries, we have the insights to tackle complex challenges and drive meaningful change."
        data-testid="clients-hero"
      />

      {/* 2. Client logos */}
      <section className="py-12 md:py-16 bg-[hsl(240_35%_10%)] border-b border-border">
        <div className="container mx-auto px-4">
          <p className="text-xs uppercase tracking-[0.25em] text-primary text-center mb-6">
            Trusted by
          </p>
          <LogoRotator logos={clientLogos} />
        </div>
      </section>

      {/* 3. Client testimonials */}
      <section
        className="py-20 md:py-24 bg-background border-b border-border"
        data-testid="clients-testimonials"
      >
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="max-w-2xl mb-12 md:mb-16">
            <p className="text-sm uppercase tracking-widest text-primary mb-3">
              In their words
            </p>
            <h2 className="text-3xl md:text-4xl font-bold">
              What our clients tell us
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {quotes.map((q) => (
              <figure
                key={q.id}
                className="rounded-xl border border-border/60 bg-card p-8 flex flex-col"
              >
                <Quote
                  className="h-7 w-7 text-primary mb-6 shrink-0"
                  aria-hidden="true"
                />
                <blockquote className="text-base md:text-lg text-foreground/90 leading-relaxed mb-6 flex-1">
                  {q.quote}
                </blockquote>
                <figcaption className="pt-4 border-t border-border/50">
                  <p className="font-semibold text-foreground">{q.name}</p>
                  <p className="text-sm text-muted-foreground">{q.org}</p>
                  {q.caseStudySlug ? (
                    <Link
                      href={`/case-studies/${q.caseStudySlug}`}
                      className="mt-4 inline-flex items-center text-sm font-medium text-primary hover:text-primary/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card rounded-sm"
                    >
                      Read the case study
                      <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                    </Link>
                  ) : null}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Client case studies */}
      <section
        className="py-20 md:py-24 bg-card border-b border-border"
        data-testid="clients-case-studies"
      >
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <p className="text-sm uppercase tracking-widest text-primary mb-3">
                Case studies
              </p>
              <h2 className="text-3xl md:text-4xl font-bold">
                Client case studies
              </h2>
            </div>
            <Link
              href="/case-studies"
              className="inline-flex items-center text-sm font-medium border border-border rounded-md px-4 py-2 hover:bg-muted transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              View all case studies{" "}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {caseStudies.map((s) => (
              <Link
                key={s.slug}
                href={`/case-studies/${s.slug}`}
                className="group rounded-2xl border border-border/60 bg-background overflow-hidden hover:border-primary/40 transition-colors flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <div className="aspect-[16/9] overflow-hidden">
                  <img
                    src={s.heroImage}
                    alt={s.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-6 flex flex-col flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="text-xs uppercase tracking-widest text-primary font-medium">
                      {s.industry}
                    </span>
                    {s.tag ? (
                      <span className="inline-flex items-center rounded-full border border-border/80 bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                        {s.tag}
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-lg font-bold mb-2 group-hover:text-primary transition-colors leading-snug">
                    {s.title}
                  </h3>
                  <p className="text-sm text-muted-foreground line-clamp-3">
                    {s.summary}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Industries served */}
      <section
        className="py-20 md:py-24 bg-background border-b border-border"
        data-testid="clients-industries"
      >
        <div className="container mx-auto px-4">
          <div className="max-w-2xl mb-12">
            <p className="text-sm uppercase tracking-widest text-primary mb-3">
              Industries served
            </p>
            <h2 className="text-3xl md:text-4xl font-bold">
              Patterns we've seen — across sectors
            </h2>
            <p className="mt-4 text-lg text-muted-foreground leading-relaxed">
              We work with Fortune 500 enterprises and breakout growth
              companies. The vocabulary changes by industry; the operating
              questions rarely do.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {INDUSTRIES.map((row) => (
              <div
                key={row.title}
                className="rounded-2xl border border-border/60 bg-card p-6"
              >
                <h3 className="text-base font-semibold mb-2">{row.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {row.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Closing CTA */}
      <section
        className="py-20 md:py-24 bg-card"
        data-testid="clients-closing-cta"
      >
        <div className="container mx-auto px-4 text-center max-w-2xl">
          <h2 className="text-3xl md:text-4xl font-bold mb-8">
            Ready to start a conversation?
          </h2>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/contact"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-md bg-primary px-8 text-base font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              Start a conversation{" "}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/case-studies"
              className="inline-flex h-12 w-full sm:w-auto items-center justify-center rounded-md border border-border bg-background px-8 text-base font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              View all case studies{" "}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
