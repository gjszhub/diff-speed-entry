// solve.js — a fast drop-in for makefun-diff 1.0.0 (Myers line diff).
//
// The patch must be byte-identical to the reference on every input, so this
// reproduces the reference's exact greedy search and its tie-break (a deletion
// wins over an insertion when both reach the same furthest X), and the same
// hunk rules. What changes is only the speed:
//
//  - every line is interned to a small integer (one shared Map for both texts,
//    so equal lines get equal ids); all comparisons inside the search are
//    integer compares on Int32Arrays, never string compares.
//  - the search keeps a flat V trace (one Int32Array per d, value = furthest X
//    after the snake, -1 = unreachable) instead of allocating a linked path
//    object per (d, k) state.
//  - the script is rebuilt by walking the trace backwards and recomputing each
//    move from the stored V values, so no line-by-line stripping is ever needed
//    (that is also the part where a naive backtrack would go wrong on repeated
//    lines: the move point is recomputed, not guessed).
//  - the patch is assembled as array pieces and joined once; no per-line
//    string concatenation.
//
// Run kinds: 0 = keep, 1 = delete, 2 = insert.

const KEEP = 0;
const DEL = 1;
const INS = 2;

// The V trace is kept in a module-level pool of Int32Arrays, one per depth d,
// reused across cases. Each case's search rewrites every slot it reads, so
// the pool carries no answer data from one case to the next — it is only a
// reusable scratch allocation (it stops the search from allocating ~55 MB of
// fresh typed arrays per case, which is what makes the timing jittery).
const tracePool = [];
function traceV(d) {
  let v = tracePool[d];
  const len = 2 * d + 1;
  if (v === undefined || v.length < len) {
    v = new Int32Array(len);
    tracePool[d] = v;
  }
  return v;
}

// Myers forward search on the middle slices a[0..n) and b[0..m) (Int32Array
// line ids). Returns the edit runs for the middle, in order, as [kind, count]
// pairs. Mirrors the reference exactly: common prefix/suffix are trimmed by
// the caller, d runs 1..n+m, k runs -d..d step 2, deletion wins ties.
function diffMiddle(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0) return m === 0 ? [] : [[INS, m]];
  if (m === 0) return [[DEL, n]];

  // V trace: traceV(d) is an Int32Array of length 2d+1; slot k+d holds the
  // furthest X reached on diagonal k after d edits (snake included), or -1
  // when that diagonal is unreachable at that depth. Only slots with
  // k === d (mod 2) are ever written or read.
  let v0 = traceV(0);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) { x++; y++; }
  v0[0] = x;
  if (x === n && y === m) return [[KEEP, x]];

  const maxD = n + m;
  let D = -1;
  let K = 0;
  outer:
  for (let d = 1; d <= maxD; d++) {
    const vPrev = traceV(d - 1);
    const vCur = traceV(d);
    // Running indices instead of recomputing k-1+(d-1), k+1+(d-1), k+d on
    // every state: at k = -d they are -2, 0, 0; each step adds 2. Reads
    // outside the array yield undefined, which fails the >= 0 test, so they
    // are naturally invalid (the same as the reference's undefined paths).
    let iDel = -2;
    let iIns = 0;
    let j = 0;
    for (let k = -d; k <= d; k += 2, iDel += 2, iIns += 2, j += 2) {
      // Candidate X from the (d-1, k-1) path (delete a line) and from the
      // (d-1, k+1) path (insert a line). A move is only legal when the line it
      // consumes exists: deletion needs V[d-1][k-1] < n, insertion needs
      // V[d-1][k+1] - k - 1 < m.
      const vd = vPrev[iDel];
      const vi = vPrev[iIns];
      const xd = (vd >= 0 && vd < n) ? vd + 1 : -1;
      const xi = (vi >= 0 && (vi - k - 1) < m) ? vi : -1;
      let xx = xd >= xi ? xd : xi;
      if (xx < 0) { vCur[j] = -1; continue; }
      let yy = xx - k;
      while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
      vCur[j] = xx;
      if (xx === n && yy === m) { D = d; K = k; break outer; }
    }
  }
  if (D < 0) throw new Error('makefun-diff: no edit path found');

  // Backtrack: walk from (D, K) to (0, 0), recomputing each move from the
  // stored V values with the same validity rules and the same tie-break.
  // Runs are collected in reverse order (merging consecutive equal kinds)
  // and flipped at the end.
  const rev = [];
  const pushRev = (kind) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last[0] === kind) last[1]++;
    else rev.push([kind, 1]);
  };
  let d = D;
  let k = K;
  let xx = n;
  while (d > 0) {
    const vPrev = traceV(d - 1);
    const offP = d - 1;
    const vd = vPrev[k - 1 + offP];
    const vi = vPrev[k + 1 + offP];
    const xd = (vd >= 0 && vd < n) ? vd + 1 : -1;
    const xi = (vi >= 0 && (vi - k - 1) < m) ? vi : -1;
    const isDel = xd >= xi;
    const xm = isDel ? xd : xi;
    const snake = xx - xm;
    for (let i = 0; i < snake; i++) pushRev(KEEP);
    pushRev(isDel ? DEL : INS);
    if (isDel) k--; else k++;
    d--;
    xx = isDel ? vd : vi;
  }
  // Remaining d = 0 snake from (0, 0) to (xx, xx).
  for (let i = 0; i < xx; i++) pushRev(KEEP);
  rev.reverse();
  return rev;
}

// Split a text into lines the way the reference tokenizes: every '\n' ends a
// line (the line keeps its '\n'); a trailing non-empty piece is the last
// line, without a '\n'. Returns the parts array and the line count.
function splitParts(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = last + (parts[last] !== '' ? 1 : 0);
  return { parts, last, count };
}

// Intern the lines of a text to integer ids. The id of a line is
// idOf(part) * 2 + (hasNewline ? 1 : 0), so two lines are equal exactly when
// their text and their trailing-newline status match. The map is shared by
// both texts, so equal lines across the texts get equal ids.
function internLines(parts, last, count, ids, next) {
  const out = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const p = parts[i];
    let id = ids.get(p);
    if (id === undefined) { id = next.value++; ids.set(p, id); }
    out[i] = id * 2 + (i < last ? 1 : 0);
  }
  return out;
}

// Append one patch line: op, then the line's text, then '\n' (the line's own
// newline) or '\n%\n' (the line has no trailing newline).
function emitLine(out, op, parts, idx, last) {
  out.push(op);
  out.push(parts[idx]);
  out.push(idx < last ? '\n' : '\n%\n');
}

export function run(input) {
  if (input === null || typeof input !== 'object' ||
      typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;

  const aSplit = splitParts(oldText);
  const bSplit = splitParts(newText);
  const aParts = aSplit.parts;
  const bParts = bSplit.parts;
  const n = aSplit.count;
  const m = bSplit.count;

  // Intern both texts.
  const ids = new Map();
  const next = { value: 0 };
  const a = internLines(aParts, aSplit.last, n, ids, next);
  const b = internLines(bParts, bSplit.last, m, ids, next);

  // Trim the common prefix and suffix on the integer ids, exactly like the
  // reference trims them on the tokenized lines.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix &&
         a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // Runs for the whole texts: kept prefix, middle runs, kept suffix.
  const midRuns = diffMiddle(a.subarray(prefix, n - suffix),
                             b.subarray(prefix, m - suffix));
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (let i = 0; i < midRuns.length; i++) runs.push(midRuns[i]);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // Change groups: consecutive delete/insert runs with no kept line between
  // them form one group (a group starts a new one when the previous group
  // does not end exactly where the current run starts).
  const groups = [];
  let deleted = 0;
  let inserted = 0;
  let o = 0;
  let p = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) { o += count; p += count; continue; }
    let g = groups[groups.length - 1];
    if (g === undefined || g.o + g.dels !== o || g.p + g.ins !== p) {
      g = { o, p, dels: 0, ins: 0 };
      groups.push(g);
    }
    if (kind === DEL) { g.dels += count; o += count; deleted += count; }
    else { g.ins += count; p += count; inserted += count; }
  }

  // Hunks: groups separated by at most 6 kept old lines (2 * 3 context)
  // share one hunk; otherwise a new hunk starts.
  const hunks = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && g.o - (prev.o + prev.dels) <= 6) h.push(g);
    else hunks.push([g]);
  }

  // Header + hunks. The hunk header is "@ os ol ns nl" (1-based starts).
  const out = [
    'makefun-diff/1 old=' + n + ' new=' + m + ' hunks=' + hunks.length +
    ' deleted=' + deleted + ' inserted=' + inserted + '\n',
  ];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push('@ ' + (oldStart + 1) + ' ' + (oldEnd - oldStart) + ' ' +
             (newStart + 1) + ' ' + (newEnd - newStart) + '\n');
    let at = oldStart;
    for (let gi = 0; gi < h.length; gi++) {
      const g = h[gi];
      while (at < g.o) { emitLine(out, '=', aParts, at, aSplit.last); at++; }
      for (let i = 0; i < g.dels; i++) emitLine(out, '-', aParts, g.o + i, aSplit.last);
      for (let i = 0; i < g.ins; i++) emitLine(out, '+', bParts, g.p + i, bSplit.last);
      at = g.o + g.dels;
    }
    while (at < oldEnd) { emitLine(out, '=', aParts, at, aSplit.last); at++; }
  }
  return out.join('');
}
