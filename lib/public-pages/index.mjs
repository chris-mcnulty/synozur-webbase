export const buyerRoute = (path) =>
  /^\/(?:sprint|fit|proof|contact|book)?\/?$/.test(path);
// Only merge an allowlisted document produced by the public renderer. Keep
// assets and verification tags, replace generic SPA metadata, mount as usual.
export function withInitialPage(shell, document) {
  const head = document.match(
    /<title>[\s\S]*?<link rel="canonical"[^>]*>/,
  )?.[0];
  const body = document.match(/<body>([\s\S]*?)<\/body>/)?.[1];
  const ld =
    document.match(/<script type="application\/ld\+json">.*?<\/script>/)?.[0] ??
    "";
  if (!head || !body) return shell;
  return shell
    .replace(
      /<title>.*?<\/title>|<meta (?:name="(?:description|twitter:[^"]+)"|property="og:[^"]+")[^>]*>/g,
      "",
    )
    .replace(
      "</head>",
      () =>
        `${head}\n<link rel="service-desc" type="application/json" href="/api/enquiries/openapi.json"></head>`,
    )
    .replace(
      '<div id="root"></div>',
      () => `<div id="root"><div class="initial-page">${ld}${body}</div></div>`,
    );
}
export const hero = {
  headline: "Become AI-first — before disruption decides for you.",
  summary:
    "Synozur is the AI-native advisory firm for founder-led and PE-backed CEOs and Boards. We redesign your operating model for an AI-first world — then prove the business impact with measurable outcomes, not promises.",
};
export const answers = [
  {
    id: "audience",
    question: "Who does Synozur help?",
    text: "We work with CEOs, boards, and leadership teams navigating significant business change. Whether you’re leading a growing company, a founder-led business, or a private equity-backed organization, we help you align your people, strategy, and technology around what matters most.",
  },
  {
    id: "engagement",
    question: "What is the AI & North Star Sprint?",
    text: "It’s a focused, 4–6 week engagement that helps your leadership team get clear on where you’re going and how to get there. Using our North Star Method, we assess where you are today, define your priorities, design an AI-ready operating model, and build a practical path toward measurable results.",
  },
  {
    id: "deliverables",
    question: "What will we walk away with?",
    text: "You’ll have a shared vision for the future, an actionable AI roadmap, and a clearer understanding of what needs to change. We’ll also develop a working prototype or executive-ready model, establish leadership priorities, and define how you’ll measure progress.",
  },
  {
    id: "copilot",
    question:
      "Can Synozur help us get more value from Microsoft 365 and Copilot?",
    text: "Absolutely. We bring deep Microsoft expertise while looking at your broader business and technology environment. We help you connect Microsoft 365, Copilot, and other AI investments to real business priorities, moving beyond disconnected experiments toward coordinated, secure, and productive ways of working.",
  },
  {
    id: "adoption",
    question:
      "How do you make sure AI transformation delivers lasting results?",
    text: "Technology alone doesn’t create transformation. We help you establish the right governance, engage your people, and build new ways of working into everyday operations. By connecting adoption to measurable business outcomes, you can see what’s working, adjust what’s not, and sustain progress over time.",
  },
  {
    id: "start-here",
    question: "How do we get started?",
    text: "Let’s start with a conversation. Book a conversation to explore your priorities, challenges, and opportunities. We’ll help you determine whether the AI & North Star Sprint is the right next step. You can also contact us directly.",
  },
];
export const sprintSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Service",
      name: "AI & North Star Sprint",
      description: answers[1].text,
      provider: { "@type": "Organization", name: "The Synozur Alliance" },
    },
    {
      "@type": "FAQPage",
      mainEntity: answers.map(({ question, text }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text },
      })),
    },
  ],
};
