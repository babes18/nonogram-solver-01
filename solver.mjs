// Nonogram solver for make.fun's nonogram-solver-01-run-20261202.
//
// Pure, deterministic, no clock: every budget is counted in line solves
// (work), never in wall time, so two executions write the same bytes.
// Grid values: 0 unknown, 1 filled, 2 empty. Clues: arrays of block lengths.
//
// Method: exact DP line solving (forward-backward reachability, forced cells),
// dirty-line propagation to a fixed point, probing (try each unknown cell
// both ways, rule out what contradicts), and depth-first search with
// minimum-remaining-values branching over placement counts. The DP line
// solver follows the standard forward-backward construction (Wu et al.,
// IEEE TCIAIG 2013); the propagation/probing/search structure mirrors the
// classic line-solve + probe + backtrack of pbnsolve / nonogram-solver.

export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

const MAXL = 128; // longest line supported
const MAXK = 64; // most blocks in one clue

// Reused scratch (single-threaded; no function below re-enters another that
// uses the same table while it is live — calls are strictly sequential).
const emptyBefore = new Int32Array(MAXL + 1);
const filledBefore = new Int32Array(MAXL + 1);
const fwd = new Uint8Array((MAXK + 1) * (MAXL + 1));
const bwd = new Uint8Array((MAXK + 1) * (MAXL + 2));
const canEmpty = new Uint8Array(MAXL);
const fillMark = new Int32Array(MAXL + 1);
const cnt = new Int32Array((MAXK + 1) * (MAXL + 1));

function prepCounts(line) {
  const L = line.length;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
}

/**
 * Fill the forward/backward feasibility tables for `line` against `clue`:
 * fwd[j][i] = blocks 0..j-1 fit in [0, i); bwd[j][i] = blocks j..k-1 fit in [i, L).
 * Returns false when no arrangement fits at all.
 */
function computeTables(line, clue) {
  const L = line.length;
  const k = clue.length;
  prepCounts(line);
  // Prefix sums: emptyBefore[i]/filledBefore[i] count EMPTY/FILLED in [0, i).
  // Inlined (no closure calls) — this DP is the hot loop.
  const W1 = L + 1;
  const W2 = L + 2;
  fwd.fill(0, 0, (k + 1) * W1);
  bwd.fill(0, 0, (k + 1) * W2);
  for (let i = 0; i <= L; i++) fwd[i] = filledBefore[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1, prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && emptyBefore[i] - emptyBefore[s] === 0) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = filledBefore[L] - filledBefore[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2, next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && emptyBefore[e] - emptyBefore[i] === 0) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  return true;
}

/**
 * Solve one line exactly: writes the cells every arrangement agrees on into
 * `out` (may alias `line`); false when no arrangement fits.
 */
export function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  if (!computeTables(line, clue)) return false;
  const W1 = L + 1;
  const W2 = L + 2;
  for (let c = 0; c < L; c++) {
    canEmpty[c] = 0;
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  for (let i = 0; i <= L; i++) fillMark[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (emptyBefore[s + len] - emptyBefore[s] !== 0) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++; fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

/** Count valid placements of `clue` on `line`, saturating at `cap`. */
export function countPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  prepCounts(line);
  const W1 = L + 1;
  cnt.fill(0, 0, (k + 1) * W1);
  const add = (a, b) => { const s = a + b; return s > cap ? cap : s; };
  for (let i = 0; i <= L; i++) cnt[i] = filledBefore[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1, prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let v = line[i - 1] !== FILLED ? cnt[base + i - 1] : 0;
      const s = i - len;
      if (s >= 0 && emptyBefore[i] - emptyBefore[s] === 0) {
        if (j === 1) v = add(v, cnt[s]);
        else if (s >= 1 && line[s - 1] !== FILLED) v = add(v, cnt[prev + s - 1]);
      }
      cnt[base + i] = v;
    }
  }
  return cnt[k * W1 + L];
}

/**
 * Enumerate placements of `clue` on `line` (at most `cap` of them) and count,
 * per cell, in how many placements it is filled. Returns {total, fill} with
 * total capped at `cap`; fill is an Int32Array over the line. Returns null
 * when no placement exists.
 */
export function enumeratePlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  if (!computeTables(line, clue)) return null;
  const W1 = L + 1;
  const W2 = L + 2;
  const fill = new Int32Array(L);
  let total = 0;
  let stopped = false;
  const starts = new Int32Array(k);
  const walk = (j, minS) => {
    if (stopped) return;
    if (j === k) {
      total++;
      for (let b = 0; b < k; b++) {
        const s = starts[b], len = clue[b];
        for (let c = s; c < s + len; c++) fill[c]++;
      }
      if (total >= cap) stopped = true;
      return;
    }
    const len = clue[j];
    for (let s = minS; s + len <= L; s++) {
      if (emptyBefore[s + len] - emptyBefore[s] !== 0) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      starts[j] = s;
      walk(j + 1, e + 1);
      if (stopped) return;
    }
  };
  walk(0, 0);
  return { total, fill, capped: stopped };
}

/** A puzzle: {width, height, rows, cols} (rows and cols the clues). */
export function makePuzzle(width, height, rows, cols) {
  return { width, height, rows, cols };
}

/** The clues of a line of cells (FILLED or not). */
export function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

/** Whether a grid with no unknown cell satisfies every clue. */
export function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) if (!same(lineClue(Array.from({ length: H }, (_, y) => grid[y * W + x])), cols[x])) return false;
  return true;
}

const rowBuf = new Int8Array(MAXL);
const rowOut = new Int8Array(MAXL);
const colBuf = new Int8Array(MAXL);
const colOut = new Int8Array(MAXL);

/**
 * Line solving to a fixed point on `grid` (changed in place), from the dirty
 * lines given (all of them by default). {status: 'solved'|'stuck'|
 * 'contradiction', work}: work the line solves it spent; stops at `budget`
 * with status 'stuck'.
 */
export function propagate(puzzle, grid, budget = Infinity, dirtyRows = null, dirtyCols = null) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  let work = 0;
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      const row = grid.subarray(y * W, (y + 1) * W);
      let unknown = 0;
      for (let x = 0; x < W; x++) if (row[x] === UNKNOWN) unknown++;
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(row, rows[y], rowOut.subarray(0, W))) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== row[x]) { grid[y * W + x] = rowOut[x]; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) { colBuf[y] = grid[y * W + x]; if (colBuf[y] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf.subarray(0, H), cols[x], colOut.subarray(0, H))) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) { grid[y * W + x] = colOut[y]; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

/** Line solving with one cell set, on a copy: the copy and its status. */
function trial(puzzle, grid, cell, value, budget) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const r = propagate(puzzle, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

/**
 * Probing on `grid` (changed in place): line solving, then each unknown cell
 * tried filled and empty, in order of the most constrained line first (the
 * cell's row/column with the fewest unknown cells); a value that contradicts
 * is ruled out (the other set), the cells both trials agree on are set, and
 * it goes on until a full pass moves nothing. {status, work}. Every trial is
 * counted in work, so the whole pass is bounded by `budget`.
 */
export function probe(puzzle, grid, budget = Infinity) {
  const { width: W, height: H } = puzzle;
  let work = 0;
  let r = propagate(puzzle, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  // Order unknown cells by the tightest line they sit on (fewest unknowns),
  // then by index: deterministic, and the most informative trials first.
  const order = [];
  for (let cell = 0; cell < grid.length; cell++) {
    if (grid[cell] !== UNKNOWN) continue;
    const y = (cell / W) | 0, x = cell % W;
    let rn = 0, cn = 0;
    for (let xx = 0; xx < W; xx++) if (grid[y * W + xx] === UNKNOWN) rn++;
    for (let yy = 0; yy < H; yy++) if (grid[yy * W + x] === UNKNOWN) cn++;
    order.push([rn < cn ? rn : cn, cell]);
  }
  order.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  for (let moved = true; moved;) {
    moved = false;
    for (const [, cell] of order) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') { grid.set(a.grid); return { status: 'solved', work }; }
      if (work > budget) return { status: 'stuck', work };
      const b = trial(puzzle, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return { status: 'solved', work }; }
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction', work };
      let changed = false;
      if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
      else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]; changed = true;
          }
        }
        if (changed) {
          r = propagate(puzzle, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

/**
 * The branch cell: the most constrained line (fewest placements, ties broken
 * by fewest unknown cells, then rows before columns, then lowest index), and
 * within it the unknown cell whose placement split is most balanced (most
 * informative). Returns {cell, first} with first the majority value, or null
 * when the line has no placement (contradiction). Falls back to the first
 * unknown cell of the tightest line when the placement count exceeds the cap.
 */
export function branchCell(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const lineBuf = new Int8Array(MAXL);
  // Tightest lines by unknown count first (cheap scan); placement counts are
  // only computed for the few tightest, since counting every line per node
  // costs more than the search it guides.
  const cands = [];
  for (let y = 0; y < H; y++) {
    let unknowns = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) unknowns++;
    if (unknowns > 0) cands.push([unknowns, 0, y]);
  }
  for (let x = 0; x < W; x++) {
    let unknowns = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) unknowns++;
    if (unknowns > 0) cands.push([unknowns, 1, x]);
  }
  if (cands.length === 0) return null;
  cands.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
  let best = null; // {kind:'row'|'col', index, placements, unknowns}
  const consider = (kind, index, line, clue, unknowns) => {
    const n = countPlacements(line, clue, 64);
    if (n === 0) { best = { kind, index, placements: 0, unknowns }; return; }
    if (!best || n < best.placements || (n === best.placements && unknowns < best.unknowns)) {
      best = { kind, index, placements: n, unknowns };
    }
  };
  for (let i = 0; i < cands.length && i < 4; i++) {
    const [unknowns, kind, index] = cands[i];
    if (kind === 0) {
      for (let x = 0; x < W; x++) lineBuf[x] = grid[index * W + x];
      consider('row', index, lineBuf.subarray(0, W), rows[index], unknowns);
    } else {
      for (let y = 0; y < H; y++) lineBuf[y] = grid[y * W + index];
      consider('col', index, lineBuf.subarray(0, H), cols[index], unknowns);
    }
    if (best && best.placements === 0) return null;
  }
  if (!best) return null;
  // Enumerate the chosen line's placements for the per-cell split.
  const line = best.kind === 'row'
    ? (() => { for (let x = 0; x < W; x++) lineBuf[x] = grid[best.index * W + x]; return lineBuf.subarray(0, W); })()
    : (() => { for (let y = 0; y < H; y++) lineBuf[y] = grid[y * W + best.index]; return lineBuf.subarray(0, H); })();
  const clue = best.kind === 'row' ? rows[best.index] : cols[best.index];
  const en = enumeratePlacements(line, clue, 128);
  if (!en || en.total === 0) return null;
  if (en.capped) {
    // Too many placements to enumerate: fall back to the first unknown cell.
    if (best.kind === 'row') {
      for (let x = 0; x < W; x++) if (grid[best.index * W + x] === UNKNOWN) return { cell: best.index * W + x, first: FILLED };
    } else {
      for (let y = 0; y < H; y++) if (grid[y * W + best.index] === UNKNOWN) return { cell: y * W + best.index, first: FILLED };
    }
    return null;
  }
  let pick = -1, pickBalance = -1, pickFirst = FILLED;
  for (let c = 0; c < line.length; c++) {
    if (line[c] !== UNKNOWN) continue;
    const f = en.fill[c];
    const balance = f < en.total - f ? f : en.total - f;
    if (balance > pickBalance) {
      pickBalance = balance; pick = c;
      pickFirst = f * 2 >= en.total ? FILLED : EMPTY;
    }
  }
  if (pick < 0) return null;
  const cell = best.kind === 'row' ? best.index * W + pick : pick * W + best.index;
  return { cell, first: pickFirst };
}

/**
 * Depth-first search for the puzzle's solutions: at most `limit` of them,
 * within `budget` line solves. Probing runs at nodes of depth <= `probeDepth`
 * (0 = root only). {solutions, work, complete}: complete when the whole tree
 * was searched (or `limit` solutions found) within budget. Deterministic.
 */
export function search(puzzle, { limit = 1, budget = Infinity, probeDepth = 0, start = null } = {}) {
  const solutions = [];
  let work = 0;
  let out = false;
  const settle = (grid, depth) => {
    const r = depth <= probeDepth ? probe(puzzle, grid, budget - work) : propagate(puzzle, grid, budget - work);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid, depth) => {
    if (out || solutions.length >= limit) return;
    const status = settle(grid, depth);
    if (out || status === 'contradiction') return;
    if (status === 'solved') { solutions.push(grid); return; }
    const b = branchCell(puzzle, grid);
    if (!b) return;
    const other = b.first === FILLED ? EMPTY : FILLED;
    for (const v of [b.first, other]) {
      const g = grid.slice();
      g[b.cell] = v;
      visit(g, depth + 1);
      if (out || solutions.length >= limit) return;
    }
  };
  visit(start ? start.slice() : new Int8Array(puzzle.width * puzzle.height), 0);
  return { solutions, work, complete: !out };
}
