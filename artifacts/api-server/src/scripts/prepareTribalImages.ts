/**
 * Builds the responsive photo sets for the Tribal / First Nations landing page.
 * Originals stay untouched in attached_assets/ (never shipped); this writes
 * resized AVIF / WebP / JPEG variants into the synozur public folder plus a
 * manifest the public renderer uses to emit <picture> srcsets with explicit
 * dimensions.
 *
 * pnpm --filter @workspace/api-server exec tsx src/scripts/prepareTribalImages.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const root = new URL("../../../../", import.meta.url);
const outDir = new URL("artifacts/synozur/public/images/tribal/", root);
const manifestPath = new URL("artifacts/synozur/src/lib/responsive-images.json", root);

type Job = { source: string; name: string; widths: number[] };

const JOBS: Job[] = [
  // Hero: two people talking on a city street.
  { source: "attached_assets/iStock-2231400280_1796152513308.jpg", name: "city-conversation", widths: [640, 960, 1280, 1600, 2048] },
  // Capability: computer-lab learning interaction.
  { source: "attached_assets/iStock-1396729720_1796152513306.jpg", name: "computer-lab", widths: [640, 960, 1280, 1600] },
  // Outcomes: two people talking over a tablet.
  { source: "attached_assets/iStock-2156421134_1796152513307.jpg", name: "tablet-conversation", widths: [640, 960, 1280, 1600] },
  // Divider: sandstone canyon (native panoramic ratio).
  { source: "attached_assets/AdobeStock_574544119_1796152513299.jpeg", name: "sandstone-canyon", widths: [768, 1280, 1920, 2560] },
  // Closing invitation: existing Synozur night-sky brand image.
  { source: "artifacts/synozur/public/images/sky-galaxy-web.jpg", name: "night-sky", widths: [960, 1800] },
];

type Entry = { width: number; height: number; widths: number[]; formats: ("avif" | "webp" | "jpg")[] };

async function main() {
  mkdirSync(outDir, { recursive: true });
  const manifest: Record<string, Entry> =
    existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
  for (const job of JOBS) {
    const input = readFileSync(new URL(job.source, root));
    const meta = await sharp(input).rotate().metadata();
    const srcW = meta.autoOrient?.width ?? meta.width!;
    const srcH = meta.autoOrient?.height ?? meta.height!;
    const widths = job.widths.filter((w) => w <= srcW);
    for (const w of widths) {
      const base = sharp(input).rotate().resize({ width: w, withoutEnlargement: true });
      await base.clone().avif({ quality: 50, effort: 6 }).toFile(new URL(`${job.name}-${w}.avif`, outDir).pathname);
      await base.clone().webp({ quality: 74 }).toFile(new URL(`${job.name}-${w}.webp`, outDir).pathname);
      await base.clone().jpeg({ quality: 80, mozjpeg: true, progressive: true })
        .toFile(new URL(`${job.name}-${w}.jpg`, outDir).pathname);
    }
    // Canonical fallback URL editors reference: a mid-size progressive JPEG.
    const fallbackW = widths.find((w) => w >= 1280) ?? widths.at(-1)!;
    await sharp(input).rotate().resize({ width: fallbackW })
      .jpeg({ quality: 80, mozjpeg: true, progressive: true })
      .toFile(new URL(`${job.name}.jpg`, outDir).pathname);
    const largest = widths.at(-1)!;
    manifest[`/images/tribal/${job.name}.jpg`] = {
      width: largest,
      height: Math.round((srcH / srcW) * largest),
      widths,
      formats: ["avif", "webp", "jpg"],
    };
    console.log(job.name, widths.join(","));
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
