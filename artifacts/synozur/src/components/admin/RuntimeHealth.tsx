import { useState } from "react";
import { useGetRuntimeMetrics, getGetRuntimeMetricsQueryKey } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";

const mib = (n: number | null) => n == null ? "Unavailable" : `${(n / 1048576).toFixed(0)} MiB`;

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
