---
name: engine-building
title: Engine building
description: Build or change a project's core engine (analysis, matching, scoring, comparison, conversion, recommendation). Use when correctness of results is the product.
---
# Building an engine

1. **Contract first.** Write down input, output, units, and what the engine says when it does not know. "Not sure" is a valid result and beats a confident wrong one.
2. **Examples before code.** Collect 5 to 10 real cases with the right answer agreed by a human, including ugly ones. Keep a few aside that you never tune on.
3. **Pure core.** The engine is plain functions with no network, database, clock or UI. Same input, same output. Adapters around it do the rest.
4. **Rules first, AI last.** Solve by rules what rules can solve. If AI is needed, it handles only the remainder, its output is validated against a schema, and the engine still works without it.
5. **Stages you can inspect.** Parse, normalise, compute, explain. Each stage returns data you can print. Every result can say why.
6. **Measure.** One command prints the score on the examples: right, missed, false alarm. Record it before and after every change. A change that does not move the score needs another reason to exist.
7. **Limits.** Test empty, one item, duplicates, huge, malformed and mixed Arabic and English. State the size it was tested to and how long it took.

Never tune on the kept-aside cases, never hide a drop in the score, and never change an expected answer only to make a test pass.
