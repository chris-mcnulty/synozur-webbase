import { useRef, useState } from "react";
import { Meta } from "@/lib/meta";
import { motion } from "framer-motion";
import { Play, Pause, Mail, ArrowRight, Check } from "lucide-react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  Turnstile,
  TURNSTILE_SITE_KEY,
  isBotCheckError,
  type TurnstileHandle,
} from "@/components/turnstile";
import { BotCheckCallout } from "@/components/bot-check-callout";

interface PolarisEpisodeDto {
  id: string;
  slug: string;
  title: string;
  episodeNumber: number;
  summary: string;
  guestName: string | null;
  audioUrl: string;
  appleUrl: string | null;
  spotifyUrl: string | null;
  durationSeconds: number | null;
  artworkUrl: string;
  publishedAt: string | null;
  featured: boolean;
  featuredRank: number | null;
}

const BASE_PATH = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");

async function fetchPolarisEpisodes(): Promise<PolarisEpisodeDto[]> {
  const res = await fetch(`${BASE_PATH}/api/polaris/episodes?pageSize=500`);
  if (!res.ok) throw new Error(`Failed to fetch Polaris episodes: ${res.status}`);
  const data = (await res.json()) as { items: PolarisEpisodeDto[] };
  return data.items;
}

function formatReleaseDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatReleaseDateShort(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDurationMin(seconds: number | null): string {
  if (!seconds) return "";
  const min = Math.max(1, Math.round(seconds / 60));
  return `${min} min`;
}

// Every Polaris episode summary opens with a two-sentence standing boilerplate
// that repeats across the feed. Strip it when present (either sentence order),
// then render only the first real sentence of the show notes as the card description.
const BOILERPLATE_SENTENCES = [
  "Polaris is a production of Synozur \u2013 the transformation company.",
  "Synozur reimagines business for our clients, navigating the complexities of transformation and strategy with ease.",
];

function getEpisodeDescription(summary: string | null | undefined): string {
  if (!summary) return "";
  let text = summary.trim();
  for (const sentence of BOILERPLATE_SENTENCES) {
    text = text.replace(sentence, "").trim();
  }
  const PLACEHOLDER = "\x00";
  const safe = text.replace(
    /\b(Dr|Mr|Mrs|Ms|Prof|Sr|Jr|vs|etc|St|No)\./g,
    `$1${PLACEHOLDER}`,
  );
  const match = safe.match(/^.+?[.!?]+(?=\s+[A-Z]|\s*$)/s);
  const raw = match ? match[0] : safe;
  return raw.replace(new RegExp(PLACEHOLDER, "g"), ".").trim();
}

const subscriptions = [
  {
    name: "Apple Podcasts",
    url: "https://podcasts.apple.com/us/podcast/polaris-pathways-a-synozur-podcast/id1773172041",
  },
  {
    name: "Spotify",
    url: "https://open.spotify.com/show/1cEtlJsybYcFFGTiKU1pX6?si=6faafd668eb44d5b",
  },
  {
    name: "Amazon Music",
    url: "https://music.amazon.com/podcasts/db9939ac-8343-420e-97c3-ee09eae50c74/polaris-pathways---a-synozur-podcast",
  },
  {
    name: "YouTube",
    url: "https://www.youtube.com/@SynozurVideos",
  },
  {
    name: "RSS",
    url: `${BASE_PATH}/polaris/rss.xml`,
  },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function PolarisSubscribeForm() {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [status, setStatus] = useState<
    "idle" | "submitting" | "success" | "error" | "bot-check-failed"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (status === "submitting") return;

    const trimmedEmail = email.trim();
    const trimmedFirstName = firstName.trim();
    const trimmedLastName = lastName.trim();

    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
      setStatus("error");
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setStatus("error");
      setErrorMessage("Please complete the bot check before subscribing.");
      return;
    }

    setStatus("submitting");
    setErrorMessage(null);
    try {
      await api.submitSubscribe({
        email: trimmedEmail,
        firstName: trimmedFirstName || null,
        lastName: trimmedLastName || null,
        source: "polaris",
        website: website || null,
        turnstileToken,
      });
      setSubmittedEmail(trimmedEmail);
      setStatus("success");
      setFirstName("");
      setLastName("");
      setEmail("");
    } catch (err) {
      if (isBotCheckError(err)) {
        setStatus("bot-check-failed");
        setErrorMessage(null);
        setTurnstileToken(null);
        turnstileRef.current?.reset();
        return;
      }
      setStatus("error");
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Could not subscribe. Please try again.",
      );
    }
  };

  if (status === "success") {
    return (
      <div
        role="status"
        data-testid="polaris-subscribe-success"
        className="rounded-2xl border border-primary/40 bg-white/5 p-8 backdrop-blur-sm text-center"
      >
        <div className="mx-auto h-12 w-12 rounded-full bg-primary/20 text-primary flex items-center justify-center mb-4">
          <Check className="h-6 w-6" />
        </div>
        <h3 className="text-xl font-bold text-white mb-2">Check your inbox</h3>
        <p className="text-sm text-zinc-300 leading-relaxed">
          We&apos;ve sent a confirmation link to{" "}
          <span className="font-medium text-white">{submittedEmail}</span>. Once
          confirmed, we&apos;ll notify you as new Polaris Pathways episodes
          release.
        </p>
      </div>
    );
  }

  const isSubmitting = status === "submitting";
  const hasEmailError = status === "error" && Boolean(errorMessage);

  return (
    <form
      noValidate
      aria-label="Subscribe to Polaris Pathways"
      className="rounded-2xl border border-white/15 bg-white/5 p-6 backdrop-blur-sm"
      onSubmit={handleSubmit}
    >
      <label
        htmlFor="polaris-firstName"
        className="block text-xs uppercase tracking-widest text-zinc-400 mb-2"
      >
        First name
      </label>
      <input
        id="polaris-firstName"
        name="firstName"
        type="text"
        autoComplete="given-name"
        disabled={isSubmitting}
        value={firstName}
        onChange={(ev) => setFirstName(ev.target.value)}
        className="w-full rounded-md bg-white/10 border border-white/15 px-3 py-2.5 text-white placeholder:text-zinc-500 mb-4 focus:outline-none focus:border-primary disabled:opacity-60"
        placeholder="Your first name"
      />
      <label
        htmlFor="polaris-lastName"
        className="block text-xs uppercase tracking-widest text-zinc-400 mb-2"
      >
        Last name
      </label>
      <input
        id="polaris-lastName"
        name="lastName"
        type="text"
        autoComplete="family-name"
        disabled={isSubmitting}
        value={lastName}
        onChange={(ev) => setLastName(ev.target.value)}
        className="w-full rounded-md bg-white/10 border border-white/15 px-3 py-2.5 text-white placeholder:text-zinc-500 mb-4 focus:outline-none focus:border-primary disabled:opacity-60"
        placeholder="Your last name"
      />
      <label
        htmlFor="polaris-email"
        className="block text-xs uppercase tracking-widest text-zinc-400 mb-2"
      >
        Email
      </label>
      <input
        id="polaris-email"
        name="email"
        type="email"
        required
        autoComplete="email"
        disabled={isSubmitting}
        aria-invalid={hasEmailError ? "true" : undefined}
        aria-describedby={hasEmailError ? "polaris-subscribe-error" : undefined}
        value={email}
        onChange={(ev) => {
          setEmail(ev.target.value);
          if (status === "error") {
            setStatus("idle");
            setErrorMessage(null);
          }
        }}
        className="w-full rounded-md bg-white/10 border border-white/15 px-3 py-2.5 text-white placeholder:text-zinc-500 mb-5 focus:outline-none focus:border-primary disabled:opacity-60"
        placeholder="you@company.com"
      />
      <input
        type="text"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={website}
        onChange={(ev) => setWebsite(ev.target.value)}
        className="absolute left-[-10000px] top-auto h-px w-px overflow-hidden"
      />
      <Turnstile
        ref={turnstileRef}
        onVerify={setTurnstileToken}
        theme="dark"
        className="mb-4"
      />
      {status === "bot-check-failed" && <BotCheckCallout className="mb-4" />}
      {status === "error" && errorMessage && (
        <p
          id="polaris-subscribe-error"
          data-testid="polaris-subscribe-error"
          className="text-sm text-red-400 mb-4"
          role="alert"
        >
          {errorMessage}
        </p>
      )}
      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting || undefined}
        className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-primary text-primary-foreground px-4 py-3 font-semibold hover:bg-primary/90 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isSubmitting ? (
          "Subscribing..."
        ) : (
          <>
            Subscribe <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </form>
  );
}

export default function Polaris() {
  const episodesQ = useQuery({
    queryKey: ["polaris-episodes"],
    queryFn: fetchPolarisEpisodes,
  });
  const episodes = episodesQ.data ?? [];

  // Featured episodes sorted by featuredRank asc (nulls last), then publishedAt desc
  const featuredEpisodes = episodes
    .filter((e) => e.featured)
    .sort((a, b) => {
      if (a.featuredRank !== null && b.featuredRank !== null)
        return a.featuredRank - b.featuredRank;
      if (a.featuredRank !== null) return -1;
      if (b.featuredRank !== null) return 1;
      return 0;
    });

  // Keep readable, equal-width tracks inside the existing site container.
  // Five columns need both the widest container and enough featured episodes.
  const featuredGridClassName = `grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8${
    featuredEpisodes.length >= 5 ? " min-[106.25rem]:grid-cols-5" : ""
  }`;

  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  function togglePlay(ep: PolarisEpisodeDto, ev: React.MouseEvent) {
    ev.preventDefault();
    ev.stopPropagation();
    if (playingId === ep.id) {
      currentAudioRef.current?.pause();
      setPlayingId(null);
    } else {
      currentAudioRef.current?.pause();
      const audio = new Audio(ep.audioUrl);
      audio.play().catch(() => {});
      audio.addEventListener("ended", () => setPlayingId(null));
      currentAudioRef.current = audio;
      setPlayingId(ep.id);
    }
  }

  return (
    <div className="w-full">
      <Meta
        title="Polaris Podcast"
        description="Polaris Pathways, our podcast, charts the course for business, leadership and technology transformation. You can also find us on Apple, Spotify, Amazon, or wherever you get your favorite podcasts."
      />

      {/* Hero */}
      <section className="relative overflow-hidden bg-[#0B0B1A] py-24 md:py-32">
        <div aria-hidden="true" className="absolute inset-0 nebula-gradient opacity-25" />
        <div className="container relative z-10 mx-auto px-4 max-w-7xl grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7">
            <p className="text-sm uppercase tracking-widest text-primary mb-4">
              Polaris Pathways
            </p>
            <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-white mb-6">
              Polaris Pathways Podcast
            </h1>
            <p className="text-xl md:text-2xl text-zinc-300 leading-relaxed max-w-2xl">
              All our episodes are shared below. You can also find us on Apple,
              Spotify, Amazon, YouTube or wherever you get your favorite
              podcasts. And you can subscribe to be alerted when we add new
              episodes.
            </p>
            <p className="mt-5 text-base md:text-lg text-zinc-400 leading-relaxed max-w-2xl">
              Synozur's name is inspired by the ancient Greek term for the North
              Star, symbolizing our unwavering commitment to guiding our clients
              to success. Polaris Pathways, our podcast, charts the course for
              business, leadership and technology transformation.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {subscriptions.map((s) => (
                <a
                  key={s.name}
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-white/20 bg-white/5 px-4 py-2 text-sm text-white hover:bg-white/10 hover:border-primary/60 transition-colors"
                >
                  {s.name}
                </a>
              ))}
            </div>
          </div>
          <div className="lg:col-span-5">
            <div className="relative aspect-square rounded-3xl overflow-hidden shadow-2xl ring-1 ring-white/10">
              <img
                src="/images/polaris/show.jpg"
                alt="Polaris Pathways — a Synozur podcast"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-tr from-black/40 via-transparent to-transparent" />
            </div>
          </div>
        </div>
      </section>

      {/* Featured episodes — cards */}
      {(episodesQ.isLoading || featuredEpisodes.length > 0) && (
        <section className="py-24 bg-background border-b border-border/40">
          <div className="container mx-auto px-4">
            <div className="max-w-2xl mb-12">
              <p className="text-sm uppercase tracking-widest text-primary mb-3">
                Featured
              </p>
              <h2 className="text-3xl md:text-4xl font-bold">
                Featured conversations
              </h2>
            </div>
            {episodesQ.isLoading ? (
              <div className={featuredGridClassName}>
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-border/60 bg-card overflow-hidden animate-pulse"
                  >
                    <div className="aspect-square bg-muted" />
                    <div className="p-6 space-y-3">
                      <div className="h-5 bg-muted rounded w-3/4" />
                      <div className="h-4 bg-muted rounded w-full" />
                      <div className="h-4 bg-muted rounded w-5/6" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={featuredGridClassName}>
                {featuredEpisodes.map((e, i) => {
                  const detailHref = `/polaris/${e.slug}`;
                  return (
                    <motion.article
                      key={e.id}
                      initial={{ opacity: 0, y: 20 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.4, delay: i * 0.05 }}
                      className="group flex flex-col rounded-2xl border border-border/60 bg-card overflow-hidden hover:border-primary/40 transition-colors"
                    >
                      <div className="relative aspect-square overflow-hidden bg-card">
                        <Link href={detailHref} className="block w-full h-full">
                          <img
                            src={e.artworkUrl}
                            alt={e.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
                          <div className="absolute top-5 left-5 text-white/90 text-xs uppercase tracking-widest">
                            Episode {e.episodeNumber}
                          </div>
                        </Link>
                        <button
                          onClick={(ev) => togglePlay(e, ev)}
                          aria-label={playingId === e.id ? `Pause ${e.title}` : `Play ${e.title}`}
                          className="absolute bottom-5 right-5 h-14 w-14 rounded-full bg-white/95 text-[#0B0B1A] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform hover:bg-white z-10"
                        >
                          {playingId === e.id
                            ? <Pause className="h-5 w-5 fill-current" />
                            : <Play className="h-5 w-5 ml-0.5 fill-current" />}
                        </button>
                      </div>
                      <Link href={detailHref} className="p-6 flex flex-col flex-1">
                        <h3 className="text-lg font-bold leading-snug mb-3 group-hover:text-primary transition-colors">
                          {e.title}
                        </h3>
                        <p className="text-sm text-muted-foreground leading-relaxed mb-5 flex-1">
                          {getEpisodeDescription(e.summary)}
                        </p>
                        <div className="flex items-center justify-between text-xs uppercase tracking-widest text-muted-foreground">
                          <span>{formatReleaseDate(e.publishedAt)}</span>
                          <span>{formatDurationMin(e.durationSeconds)}</span>
                        </div>
                      </Link>
                    </motion.article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* All episodes — compact list */}
      <section className="py-20 bg-background">
        <div className="container mx-auto px-4">
          <div className="max-w-2xl mb-10">
            <p className="text-sm uppercase tracking-widest text-primary mb-3">
              All Episodes
            </p>
            <h2 className="text-3xl md:text-4xl font-bold">
              Every episode
            </h2>
          </div>

          {episodesQ.isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="flex items-center gap-4 rounded-xl border border-border/60 bg-card p-4 animate-pulse"
                >
                  <div className="h-14 w-14 shrink-0 rounded-lg bg-muted" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-muted rounded w-2/3" />
                    <div className="h-3 bg-muted rounded w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : episodesQ.isError ? (
            <p className="text-muted-foreground">
              We couldn't load Polaris episodes right now. Please try again in a moment.
            </p>
          ) : episodes.length === 0 ? (
            <p className="text-muted-foreground">
              New episodes are on the way — check back soon.
            </p>
          ) : (
            <div className="divide-y divide-border/50 rounded-2xl border border-border/60 overflow-hidden">
              {episodes.map((e, i) => {
                const detailHref = `/polaris/${e.slug}`;
                return (
                  <motion.div
                    key={e.id}
                    initial={{ opacity: 0, x: -10 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.3, delay: Math.min(i * 0.03, 0.4) }}
                  >
                    <Link
                      href={detailHref}
                      className="group flex items-center gap-4 bg-card hover:bg-card/80 px-5 py-4 transition-colors"
                    >
                      {/* Artwork thumbnail */}
                      <div className="relative h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-muted">
                        <img
                          src={e.artworkUrl}
                          alt={e.title}
                          className="h-full w-full object-cover"
                        />
                      </div>

                      {/* Episode info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-xs text-muted-foreground font-mono shrink-0">
                            Ep {e.episodeNumber}
                          </span>
                          {e.featured && (
                            <span className="text-[10px] uppercase tracking-widest text-primary font-semibold shrink-0">
                              Featured
                            </span>
                          )}
                        </div>
                        <p className="font-semibold text-sm leading-snug truncate group-hover:text-primary transition-colors">
                          {e.title}
                        </p>
                        {e.guestName && (
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {e.guestName}
                          </p>
                        )}
                      </div>

                      {/* Meta + play */}
                      <div className="hidden sm:flex items-center gap-6 shrink-0 text-xs text-muted-foreground">
                        {formatDurationMin(e.durationSeconds) && (
                          <span>{formatDurationMin(e.durationSeconds)}</span>
                        )}
                        {formatReleaseDateShort(e.publishedAt) && (
                          <span className="w-28 text-right">{formatReleaseDateShort(e.publishedAt)}</span>
                        )}
                      </div>
                      <button
                        onClick={(ev) => togglePlay(e, ev)}
                        aria-label={playingId === e.id ? `Pause ${e.title}` : `Play ${e.title}`}
                        className="shrink-0 h-10 w-10 rounded-full bg-primary/10 text-primary flex items-center justify-center hover:bg-primary/20 transition-colors"
                      >
                        {playingId === e.id
                          ? <Pause className="h-4 w-4 fill-current" />
                          : <Play className="h-4 w-4 ml-0.5 fill-current" />}
                      </button>
                      <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Polaris Subscriptions */}
      <section className="relative overflow-hidden bg-[#0B0B1A] py-24 border-t border-white/10">
        <div className="absolute inset-0 nebula-gradient opacity-20" />
        <div className="container relative z-10 mx-auto px-4 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7">
            <p className="text-sm uppercase tracking-widest text-primary mb-3">
              Subscribe
            </p>
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight text-white mb-5">
              Polaris Subscriptions
            </h2>
            <p className="text-lg text-zinc-300 leading-relaxed max-w-xl">
              Sign up with your email address to be advised as we release new
              episodes (about monthly).
            </p>
            <p className="mt-4 text-sm text-zinc-400 max-w-xl">
              By submitting your contact information, you consent to receive
              information, tips, and offers about products and services from
              Synozur and/or its partners. You can unsubscribe at any time.
            </p>
            <p className="mt-3 text-sm text-zinc-400">
              We respect your privacy. Learn more about how we use your data at{" "}
              <a
                href="https://www.synozur.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                www.synozur.com/privacy
              </a>
              .
            </p>
          </div>
          <div className="lg:col-span-5">
            <PolarisSubscribeForm />
          </div>
        </div>
      </section>

      {/* Guest CTA */}
      <section className="bg-card border-t border-border py-20">
        <div className="container mx-auto px-4 max-w-2xl text-center">
          <Mail className="h-8 w-8 text-primary mx-auto mb-5" />
          <h2 className="text-2xl md:text-3xl font-bold mb-4">
            Interested in joining a future episode?
          </h2>
          <p className="text-muted-foreground mb-6">
            Contact us at{" "}
            <a
              href="mailto:polaris@synozur.com"
              className="text-primary hover:underline"
            >
              polaris@synozur.com
            </a>{" "}
            for more details. Thanks.
          </p>
        </div>
      </section>
    </div>
  );
}
