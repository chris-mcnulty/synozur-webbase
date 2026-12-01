import { useState } from "react";
import { useGetRuntimeMetrics, getGetRuntimeMetricsQueryKey, type RuntimeStatus } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";

const mib = (n: number | null) => n == null ? "Unavailable" : `${(n / 1048576).toFixed(0)} MiB`;

const levelLabel: Record<RuntimeStatus["level"], string> = {
  ok: "Healthy", unknown: "Unknown", warning: "Warning", critical: "Critical",
};
const levelClass: Record<string, string> = {
  ok: "border-green-600/40 bg-green-600/10", unknown: "border-muted-foreground/40 bg-muted",
  warning: "border-amber-500/50 bg-amber-500/10", critical: "border-destructive/60 bg-destructive/10",
  info: "text-muted-foreground",
};

function RuntimeStatusPanel({ status }: { status: RuntimeStatus }) {
  const t = status.thresholds;
  const urgent = status.alerts.filter(a => a.severity !== "info");
  const info = status.alerts.filter(a => a.severity === "info");
  return (
    <div role={urgent.length ? "alert" : "status"} className={`border rounded p-3 space-y-2 ${levelClass[status.level]}`}>
      <p className="font-medium">
        Memory status: {levelLabel[status.level]}
        <span className="font-normal text-sm text-muted-foreground">
          {" "}· {status.currentProcesses} reporting process(es)
          {status.latestSampleAgeMinutes == null ? " · no recent samples" : ` · latest sample ${status.latestSampleAgeMinutes} min ago`}
        </span>
      </p>
      {status.level === "unknown" && !status.alerts.length && <p className="text-sm">No process is currently reporting.</p>}
      {!!urgent.length && <ul className="text-sm list-disc pl-5">{urgent.map((a, i) =>
        <li key={i}><strong className="capitalize">{a.severity}</strong>{a.instance && ` (process ${a.instance})`}: {a.message}{a.since && <span className="text-muted-foreground"> Since {new Date(a.since).toLocaleString()}.</span>}</li>)}</ul>}
      {!!info.length && <details className="text-sm"><summary className="cursor-pointer">{info.length} informational note(s) in the last {t.lookbackHours} hours</summary>
        <ul className="list-disc pl-5 mt-1 text-muted-foreground">{info.slice(0, 20).map((a, i) =>
          <li key={i}>{a.instance && `Process ${a.instance}: `}{a.message}{a.since && ` (${new Date(a.since).toLocaleString()})`}</li>)}</ul>
        {info.length > 20 && <p className="text-muted-foreground">…and {info.length - 20} more.</p>}
      </details>}
      <p className="text-xs text-muted-foreground">
        Warning at ≥{t.warnPercent}% (critical ≥{t.criticalPercent}%) of the container limit for {t.consecutiveSamples} consecutive samples in one process with no missed {t.intervalMinutes}-minute sample between them — a single spike never alerts.
        Monitoring is flagged late after {t.staleAfterMinutes} min without a sample and stopped after {t.stoppedAfterMinutes} min.
        Alerts appear here and in server logs only; no emails or other external messages are sent.
      </p>
    </div>
  );
}

export function RuntimeHealth() {
  const [days, setDays] = useState(30);
  const query = useGetRuntimeMetrics({ days }, { query: { queryKey: getGetRuntimeMetricsQueryKey({ days }), refetchInterval: 60_000 } });
  const rows = query.data?.rows ?? [];
  return (
    <Card className="p-5 mb-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Server memory &amp; public image cache</h2>
        <label className="text-sm">History{" "}
          <select aria-label="Memory history range" className="bg-background border rounded p-2" value={days} onChange={e => setDays(Number(e.target.value))}>
            <option value={7}>7 days</option><option value={30}>30 days</option><option value={60}>60 days</option>
          </select>
        </label>
      </div>
      <p className="text-sm text-muted-foreground">
        Originals: 1.25 GiB; resized images: 256 MiB per server process. Observations every five minutes, retained for 60 days across restarts.
        Production history starts after publication. UTC days; no visitor or file content is recorded.
      </p>
      {query.data?.status && <RuntimeStatusPanel status={query.data.status} />}
      {query.isLoading && <p role="status">Loading memory history…</p>}
      {query.isError && <p role="alert" className="text-destructive">Memory history could not be loaded. <button className="underline" onClick={() => void query.refetch()}>Retry</button></p>}
      {query.data && !rows.length && <p>No samples yet. The first sample is recorded when the server starts.</p>}
      {!!rows.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <caption className="text-left text-muted-foreground pb-2">Sampled memory, not continuous peaks. Missing days mean no observations, not zero usage.</caption>
            <thead><tr>{["UTC day", "Samples / processes", "API RAM p95 / max", "Heap max", "Cache max", "Container max / limit", "Utilization max", "Cache hit rate", "Hits / misses", "Evictions", "Failures / busy"].map(h => <th key={h} className="p-2 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.day} className="border-t">
              <td className="p-2 whitespace-nowrap">{row.day}</td>
              <td className="p-2">{row.samples} / {row.instances}</td>
              <td className="p-2 whitespace-nowrap">{mib(row.rssP95)} / {mib(row.rssMax)}</td>
              <td className="p-2 whitespace-nowrap">{mib(row.heapMax)}</td>
              <td className="p-2 whitespace-nowrap">{mib(row.cacheMax)}</td>
              <td className="p-2 whitespace-nowrap">{mib(row.containerMax)} / {mib(row.limitMin)}</td>
              <td className="p-2">{row.utilizationMax == null ? "Unavailable" : `${row.utilizationMax.toFixed(1)}%`}</td>
              <td className="p-2">{row.hits + row.misses ? `${(100 * row.hits / (row.hits + row.misses)).toFixed(1)}%` : "No requests"}</td>
              <td className="p-2">{row.hits} / {row.misses}</td>
              <td className="p-2">{row.evictions}</td>
              <td className="p-2">{row.failures} / {row.rejected}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        RAM/cache maxima are per process, not summed across instances; process count includes restarts.
        Container memory includes other processes where the runtime exposes it; the limit is not guessed.
        Cache counters combine originals and variants (not visitor requests or billed SPE calls); coalesced requests are excluded from the hit-rate denominator.
        Review sustained utilization and evictions before increasing limits. Short spikes or a process killed between samples can be missed.
      </p>
    </Card>
  );
}
