/**
 * Built-in English demo sample document (Milestone 1 · T2).
 *
 * The sample is the first thing a first-time visitor sees: it must showcase
 * HalfHalf's solver strengths (headings, GFM table, KaTeX display/inline math,
 * a short fenced code block) while strictly obeying `docs/FORMAT.md`:
 * NO Markdown links, NO `---` horizontal rules, NO HTML tags,
 * NO Unicode super/subscripts. It must pass `checkStructure(...).ok === true`.
 *
 * This module is intentionally React-free: only a type import from the Studio
 * store so it can be consumed by non-React helpers and by server-side contract
 * tests without pulling in the React runtime.
 */
import type { Source } from '../components/Studio/useStudioStore';

export const DEMO_SAMPLE_TITLE = 'Distributed Systems & Consensus Reference';

export const DEMO_SAMPLE_MARKDOWN = `# Distributed Systems & Consensus Reference

A compact engineering reference for distributed consensus, tail latency, and storage trade-offs. Every formula is written in LaTeX so the layout engine can typeset it cleanly on paper.

## Consensus Quorums

A replicated state machine keeps $n$ replicas in agreement by committing each command through a majority quorum. For $n = 2f + 1$ the system tolerates $f$ crash failures while preserving safety: two quorums of size $f + 1$ always intersect in at least one replica.

The quorum intersection condition is the heart of the proof. Given two quorums $Q_1$ and $Q_2$:

$$
|Q_1 \\cap Q_2| \\ge 2f + 1 - n = 1
$$

Because the intersection is non-empty, a value chosen by one quorum is visible to the next, so two different values can never both gather a majority for the same ballot number.

## Raft State Machine & Log Replication

Raft decomposes consensus into leader election, log replication, and safety. A leader appends entries to its log and replicates them in parallel; an entry is **committed** once it is stored on a majority. The commit index only advances monotonically, which keeps the state machine deterministic.

Key invariants:

1. **Election Safety** — at most one leader per term.
2. **Leader Append-Only** — a leader never overwrites or deletes its own log entries.
3. **Log Matching** — if two logs share an entry with the same index and term, all preceding entries are identical.
4. **Leader Completeness** — every committed entry is present in the log of every future leader.
5. **State Machine Safety** — no two replicas apply different commands at the same index.

A minimal heartbeat handler keeps followers from starting elections while the leader is healthy:

\`\`\`typescript
function onHeartbeat(term: number, leaderId: string): void {
  if (term < currentTerm) return;
  currentTerm = term;
  leader = leaderId;
  resetElectionTimer();
}
\`\`\`

## Tail Latency & Little's Law

End-to-end latency is dominated by the tail, not the mean. Little's Law relates the average number of in-flight requests $L$, the arrival rate $\\lambda$, and the average latency $W$:

$$
L = \\lambda W
$$

For a service with $\\lambda = 200$ requests per second and a target of $L = 40$ in-flight requests, the per-request latency budget is $W = L / \\lambda = 0.2$ seconds. Tail amplification means a single slow replica can push the p99 far beyond this budget, so hedged requests and per-replica timeouts are standard mitigations.

## Storage Engine Trade-offs

Log-structured merge trees favor write throughput, while B-trees favor read latency and range scans. The table below summarizes the operational differences that matter when choosing an engine for a replicated log.

| System | Consistency | Write Path | Read Amplification | Typical Use |
|---|---|---|---|---|
| LSM Tree | Tunable | Sequential append | High (compaction) | Write-heavy telemetry |
| B-Tree | Strong | Random in-place | Low | OLTP records |
| WAL + Snapshot | Eventual | Append then fold | Medium | Replicated state machines |
| Bitcask | Per-key | Append-only index | Low | Small key-value caches |

## Failure Detection

Perfect failure detection is impossible in an asynchronous network; practical detectors trade false positives for detection speed. A widely used rule of thumb is to declare a peer dead after $k$ consecutive missed heartbeats, where the timeout scales with the observed round-trip distribution. The accrual detector generalizes this by outputting a suspicion level $\\phi$ instead of a binary verdict, letting the application pick its own risk threshold.
`;

/**
 * Build a ready-to-layout `Source` from the built-in sample. The source is
 * pre-converted (`status: 'converted'`) so a first-time visitor can click
 * "Generate PDF" without an API key or any AI round-trip.
 */
export function createDemoSource(): Source {
  return {
    id: `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: DEMO_SAMPLE_TITLE,
    kind: 'paste',
    raw: DEMO_SAMPLE_MARKDOWN,
    markdown: DEMO_SAMPLE_MARKDOWN,
    status: 'converted',
    enabled: true,
    meta: {
      charCount: DEMO_SAMPLE_MARKDOWN.length,
      importSummary: 'Built-in Demo · Ready for PDF Solver',
      createdAt: Date.now(),
    },
  };
}
