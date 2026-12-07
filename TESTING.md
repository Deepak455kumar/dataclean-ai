# Testing and performance

## Verified on 7 December 2026

| Check | Result |
| --- | --- |
| Production build | Vite 8.4.1 passed in 498 ms |
| Vitest 4.1.12 | 33 passed, 0 failed, 2 files, 665 ms |
| Playwright 1.65.2 | 21 passed, 0 failed, 31.7 s, Microsoft Edge 158.0.4370.61 on Windows |
| npm advisory scan | 80 dependencies checked, 0 known advisories returned, no upgrades applied |
| Development server | The existing Vite server served the remediated worker and imported a mixed-newline CSV |
| Static build with configured Vercel headers | Local worker import and CSV download passed with the configured CSP and Permissions-Policy |
| Approved fixtures | Six valid CSVs parsed at their expected row counts. The deliberately malformed CSV was rejected |

The unit suite tests byte decoding, CSV structure and quoting, header and delimiter ambiguity, mixed newlines across read boundaries, maximum rows and cells, early width and field checks, cancellation, numeric decimal preservation and imputation, export header collisions, formula protection, recipe application, and undo. Playwright covers the previous dashboard workflow plus file retry, cancellation that retains the old dataset, import after a worker fault, malformed worker messages, blocked export, and precision warning and download parity.

Browser tests render **1920×1080, 1600×900, 1366×768, 1024×768, 768×1024, 390×844, and 320×700**. They check horizontal overflow, narrow table scrolling, export controls, visible result summaries, and keyboard focus. Screenshots are in `test-results/`. The local JSON run reports and benchmark output are in `.cache/verification/`. These folders are ignored by Git.

## Reproduce

```sh
npm run test
npm run build
npx playwright install chromium
npm run test:e2e
node scripts/benchmark.mjs
npm audit
```

To reproduce the recorded browser configuration with Edge already installed:

```powershell
$env:DATACLEAN_BROWSER = 'msedge'
npm.cmd run test:e2e
```

## Measured performance

Windows, Node.js 24.21.0, AMD Ryzen 5 5600H. Worker-engine functions were timed in Node. Each result is the median of five runs after one warm-up. Read and parse include UTF-8 decoding and incremental parsing. The first three cases deduplicate, normalize text, standardize dates, and reprofile. The wide case uses deduplication alone and reduces repeated rows before serialization.

| Synthetic dataset | Bytes | Read and parse (ms) | Analyze (ms) | Clean and reprofile (ms) | Serialize (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 72 rows × 6 columns | 4,949 | 0.1 | 0.4 | 0.5 | 0.1 |
| 10,000 rows × 6 columns | 681,384 | 7.7 | 36.8 | 58.8 | 9.8 |
| 38,000 rows × 10 columns | 10,037,160 | 86.9 | 437.7 | 468.3 | 78.3 |
| 10,000 rows × 100 columns | 2,000,992 | 38.7 | 316.8 | 38.4 | 0.1 |

In the final Edge run, importing the 38,000-row dataset took **2,621 ms** and showing its deduplication preview took **364 ms**. The browser measurements include test interactions, worker messaging, and visible UI updates. The test observed no nonlocal requests or outbound writes during import and preview.

The byte cap remains 10 MiB. Tests accepted 100,000 rows and 1,000,000 cells at their respective limits and rejected inputs above each limit. These tests verify parser limits. They do not measure end-to-end peak browser memory. Spreadsheet importer behavior, lower-memory devices, and live Vercel response headers remain outside this verification.
