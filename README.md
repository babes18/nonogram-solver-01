# Nonogram Solver — make.fun bounty entry

[![Nonogram Solver bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/babes18/nonogram-solver-01/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/babes18/nonogram-solver-01/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

Build the best nonogram solver: one program answers 10 instances of a drawn
set (15x15 to 70x70) in one run of at most 60 seconds, Node 22.

Bounty: [Build the best nonogram solver, 2 December 2026](https://make.fun/bounty/nonogram-solver-01-run-20261202)
($150 USDC escrowed, 50 paid, 1st $30). Entry: `main.ts` at the repository
root, run as `node /bot/main.ts`; it reads `/input/<id>/puzzle.txt` and
writes `/output/<id>/solution.txt` (`#` filled, `.` empty).

## Method

- **Exact DP line solving** — forward-backward reachability over each row
  and column, settling every cell all placements agree on (Wu et al.,
  IEEE TCIAIG 2013).
- **Propagation** to a fixed point over dirty lines.
- **Probing** — each unknown cell tried both ways, most constrained lines
  first; a value that contradicts is ruled out, cells both trials agree on
  are set.
- **Depth-first search** with minimum-remaining-values branching: the line
  with the fewest placements, the cell whose placement split is most
  balanced, majority value first.

## Determinism

The competition executes each entry twice and requires byte-identical
outputs. This solver reads no clock, no environment, no randomness: every
budget is counted in line solves (work), and the whole set shares one work
pool spent smallest puzzle first, then redistributed to the unsolved ones.

## Local verification

On the kit's practice set (10 puzzles, 22x17 to 65x69) the entry solves 6
of 10 within its work budget (official scorer in the kit), beating the house
baseline line-guess 1.0.0, which solves 2 of 10 there. Score on a fresh
drawn set is unverified until graded — each instance is all-or-nothing
(1,000 points solved, 0 otherwise), so the score is 100,000 per solved
puzzle. On six freshly generated sets (official generator, distinct seeds)
it scored 500,000–600,000 (mean ~567,000): all 24 small puzzles solved, 11
of 12 medium, 0 of 24 large (60–70), each run ~10–12s of the 60s wall.
