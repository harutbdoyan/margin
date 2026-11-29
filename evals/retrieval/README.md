# Retrieval eval

Checks that `search_materials` (the MCP search, `searchMaterials` in `server/study.js`) finds the right page. [`cases.json`](cases.json) is a small made-up Numerics course (slides, an exercise sheet, German lecture notes) with 21 queries whose right answers (file and page) are known. They include exact phrases, word forms ("interpolating", "factorizations"), German, filters by kind and section, and a page header that should beat a page that just repeats a word.

```bash
node evals/retrieval/run.mjs            # table: old vs new rank for each query, then the scores
node evals/retrieval/run.mjs --check    # exit 1 below the thresholds (hit@1 80%, hit@3 95%, MRR 0.85, citations 100%)
```

It needs no PDFs, no AI and no key: the page texts go straight into the page-text cache of a throwaway database, and it runs in under a second. `test/eval-retrieval.test.mjs` runs it with `npm test`.

| Ranking | hit@1 | hit@3 | MRR | Citation right |
| --- | --- | --- | --- | --- |
| Old (exact word counts) | 86% | 90% | 0.88 | – |
| New (BM25, word forms, header/title/phrase boosts, per-file cap) | 100% | 100% | 1.00 | 100% |

The old ranking misses words in another form and lets a page that repeats a word beat the page whose header names the topic. The set is small and the texts are clean; real slides (garbled formulas, scans) are harder, so add cases from real misses when you find them.
