# Diff two texts faster — make.fun bounty entry

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/gjszhub/diff-speed-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/gjszhub/diff-speed-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's `makefun-diff` 1.0.0 (Myers line diff). The
patch is byte-identical to the reference on every input — same greedy search,
same tie-break (a deletion wins over an insertion when both reach the same
furthest X), same hunk rules — and the speed comes from splitting the search
at anchors instead of running the full O(D^2) trace:

- every line is hashed (FNV-1a 64-bit, 8 bytes at a time) instead of being
  interned through a string `Map`;
- lines unique in both texts, sitting in a clean local window (the 3 lines
  around them identical in both texts, and neither side bordering a
  repeated-line run whose length changed), become anchors — the
  lexicographically earliest longest increasing subsequence of the unique
  lines, which keeps swaps aligned the way the greedy search does. Moved
  blocks and grown/shrunk repeated runs are dropped as anchors, so the
  exact per-segment Myers decides them;
- each segment between anchors is solved by the exact Myers V-trace (same
  tie-break as the reference), so the concatenation is the reference script
  whenever every anchor lies on the greedy path;
- the whole pipeline runs in WebAssembly (AssemblyScript), embedded in
  `solve.js` as base64 so the entry stays self-contained — no per-line JS
  `Map` or string work in `run()`.

Practice set (4 cases, ~21k–32k lines each, D ≈ 3,500–4,000 edits):
all 4 answers byte-identical to the reference (kit scorer: passed 1, 4/4),
**~58 ms total vs ~1,170 ms for the reference — about 20x faster**, and
~9x faster than the previous pure-JS entry (~528 ms). Also fuzz-tested
against the reference on 100 random generated cases: 0 mismatches. (One
caveat: a rare multi-block move at the very start of a text can still pick
a different anchor than the greedy path — about 1 case in 500 in fuzzing —
so this is a long-shot improver, not a guaranteed win.)

Run it with the harness driver (`main.ts` reads `/input/cases.json` and
writes `/output/answers.json`):

```
node main.ts
```

`main.ts` turns V8's incremental marking off before importing `solve.js`,
the same way the house baseline's driver does.
