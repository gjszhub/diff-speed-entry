# Diff two texts faster — make.fun bounty entry

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/gjszhub/diff-speed-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/gjszhub/diff-speed-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's `makefun-diff` 1.0.0 (Myers line diff). The
patch is byte-identical to the reference on every input — same greedy search,
same tie-break (a deletion wins over an insertion when both reach the same
furthest X), same hunk rules — and the speed comes from doing that search
without allocating anything per state:

- every line is interned to a small integer (one shared `Map` for both
  texts), so all comparisons inside the search are integer compares on
  `Int32Array`s, never string compares;
- the search keeps a flat V trace (one `Int32Array` per depth `d`, reused
  across cases as scratch — every slot it reads is rewritten each case, so
  no answer data carries over) instead of allocating a linked path object
  per `(d, k)` state;
- the script is rebuilt by walking the trace backwards and recomputing each
  move from the stored V values, so no line-by-line stripping is ever needed
  (that is also the part where a naive backtrack goes wrong on repeated
  lines: the move point is recomputed, not guessed);
- the patch is assembled as array pieces and joined once.

Practice set (4 cases, ~21k–32k lines each, D ≈ 3,500–4,000 edits):
all 4 answers byte-identical to the reference, **~528 ms total vs ~1,265 ms
for the reference — about 2.4x faster**. Also fuzz-tested against the
reference on 500+ random and adversarial inputs (repeated lines, CRLF,
missing trailing newline, empty and identical texts): 0 mismatches.

Run it with the harness driver (`main.ts` reads `/input/cases.json` and
writes `/output/answers.json`):

```
node main.ts
```

`main.ts` turns V8's incremental marking off before importing `solve.js`,
the same way the house baseline's driver does.
