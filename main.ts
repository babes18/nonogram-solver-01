// Nonogram solver entry for make.fun nonogram-solver-01-run-20261202.
//
// Reads the set's puzzles from /input/<id>/puzzle.txt and writes one
// /output/<id>/solution.txt per instance: one line a row, '#' filled,
// '.' empty. Every instance is answered in the stated format, even when
// unsolved (a partial grid, unknowns written '.'), so the entry always
// passes the format gate; an unsolved instance simply earns 0.
//
// Method (see solver.mjs): exact DP line solving, dirty-line propagation,
// probing, and depth-first search with minimum-remaining-values branching.
// Pure and deterministic: all budgets are counted in line solves (work),
// never in wall time — the program reads no clock, no environment, no
// randomness — so two executions write the same bytes.
//
// Budgeting: one work pool for the whole set, spent smallest puzzle first
// (cheap wins banked), then the remainder redistributed to the unsolved
// puzzles. A puzzle that exhausts its share keeps its partial grid.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePuzzle, propagate, probe, search, UNKNOWN, FILLED } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Total line solves for the whole set. Calibrated locally: the small and
// medium puzzles solve in ~65k work total; the rest is the pool the large
// puzzles share. At the local rate (~20k line solves a second) the worst
// case is ~20s of the 60s wall, leaving margin for a slower grader: a run
// past the wall earns nothing on any column, so the budget stays well
// under the wall even if the grader is 2x slower than this VM.
const TOTAL_WORK = 300000;

// Phase-A cap per puzzle, by size: small puzzles are cheap; mediums get
// the biggest single share (measured solves need up to ~76k work); large
// puzzles get a token share only — 0/24 solved locally at any budget, so
// work spent on them is work taken from the medium tier, the swing tier.
// Phase B hands the leftover pool to the unsolved puzzles, smallest first,
// each re-run from scratch with a budget covering its prior spend plus the
// whole remaining pool (a re-run with a smaller budget than phase A spent
// would repeat the same failed path, so it must exceed prior spend).
function capFor(cells) {
  if (cells <= 625) return 3000;
  if (cells <= 900) return 10000;
  if (cells <= 2500) return 90000;
  return 25000;
}

/** Read puzzle.txt: "W H", then H row clues, then W column clues ("0" empty). */
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return makePuzzle(width, height, rows, cols);
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

/** Solve one puzzle within `budget` line solves: propagate, probe, then DFS. */
function solveOne(puzzle, budget) {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  let spent = 0;
  let r = propagate(puzzle, grid, budget);
  spent += r.work;
  if (r.status === 'solved') return { grid, solved: true, work: spent };
  if (r.status === 'contradiction') return { grid, solved: false, work: spent };
  r = probe(puzzle, grid, budget - spent);
  spent += r.work;
  if (r.status === 'solved') return { grid, solved: true, work: spent };
  if (r.status === 'contradiction') return { grid, solved: false, work: spent };
  const s = search(puzzle, { limit: 1, budget: budget - spent, probeDepth: -1, start: grid });
  spent += s.work;
  if (s.solutions.length > 0) return { grid: s.solutions[0], solved: true, work: spent };
  return { grid, solved: false, work: spent };
}

const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({ id, puzzle: readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
const results = new Map();
let pool = TOTAL_WORK;

// Phase A: smallest first.
const bySize = [...puzzles].sort((a, b) => (a.puzzle.width * a.puzzle.height) - (b.puzzle.width * b.puzzle.height) || (a.id < b.id ? -1 : 1));
for (const { id, puzzle } of bySize) {
  const cap = Math.min(capFor(puzzle.width * puzzle.height), pool);
  const r = solveOne(puzzle, cap);
  results.set(id, r);
  pool -= r.work;
}
// Phase B: leftover pool to the unsolved, smallest first (the puzzles
// likeliest to convert). Each re-run gets its prior spend plus the whole
// remaining pool, so it explores strictly further than phase A did.
const unsolved = [...puzzles]
  .filter(({ id }) => !results.get(id).solved)
  .sort((a, b) => (a.puzzle.width * a.puzzle.height) - (b.puzzle.width * b.puzzle.height) || (a.id < b.id ? -1 : 1));
for (const { id, puzzle } of unsolved) {
  if (pool <= 0) break;
  const prior = results.get(id).work;
  const cap = prior + pool;
  const r = solveOne(puzzle, cap);
  results.set(id, r);
  pool -= Math.max(0, r.work - prior); // re-run repeats prior work: only the extra counts
}

for (const { id, puzzle } of puzzles) {
  const r = results.get(id);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, r.grid));
}
