# DataClean AI

DataClean AI is a browser-based studio for profiling, repairing, comparing, and exporting CSV datasets. Version 1.0 uses deterministic profiling and rule-based suggestions. The synthetic demo is ready to explore when the studio opens.

## Run locally

Use Node.js 20.19+ within the Node 20 line, or Node.js 22.12+. Verification used Node.js 24.21.0. [Vite requirements](https://vite.dev/guide/)

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. On Windows PowerShell, `npm.cmd install` and `npm.cmd run dev` work with installations that block PowerShell script wrappers.

```sh
npm run build
npm run test
npx playwright install chromium
npm run test:e2e
```

## Use the studio

1. **Import.** Open the file picker or drop a UTF-8 CSV onto the dataset card or import dialog. Auto mode samples records for the delimiter and header. If either is ambiguous, select an interpretation and retry the same file. The dataset card shows the delimiter and header interpretation used.
2. **Diagnose.** Browse original rows, column profiles, missing and unique counts, completeness, sample values, and numeric summaries. The health panel reports issue counts and explains the scoring weights.
3. **Repair.** Add, configure, enable, disable, reorder, or remove recipe steps. Preview before applying. Affected values and removed rows are available for review.
4. **Export.** Review the applied result and download a UTF-8 CSV. Header-only download requires explicit confirmation.

The bottom **Undo** action restores the prior applied recipe. **Undo last applied step** removes the most recent enabled step from the applied recipe and preserves the preceding steps. The history keeps up to 20 recipe configurations, with up to 24 steps per recipe. Undo resets any pending edits. Single-step undo is available when the recipe matches its applied version.

### Cleaning operations

| Operation | Controls |
| --- | --- |
| Missing values | Leave unchanged, remove matching rows, fill with mean, median, most frequent value, or custom text |
| Duplicates | Match all or selected columns and retain the first or last occurrence |
| Text | Trim either edge, collapse repeated spaces and tabs, and choose uppercase, lowercase, or title case |
| Dates | Normalize supported calendar dates to YYYY-MM-DD with optional explicit input order |
| Columns | Rename, remove, reposition, and convert numeric, Boolean, or date representations. Declared text preserves the serialized values |

## Architecture

- `src/ui/` renders the React dashboard and sends commands to the worker. Only displayed rows, bounded samples, and profile summaries reach the interface.
- `src/worker.js` reads 64 KiB file slices through a streaming UTF-8 decoder, runs the parser and engine, and creates the download Blob.
- `src/engine/` contains parsing, value rules, profiling, recipes, export, and session history. An incremental parser handles import. Papa Parse serializes the validated export. The original dataset stays immutable. Enabled steps replay in order from the original, with unchanged rows shared between snapshots where practical.
- `samples/` contains seven synthetic fixtures, including a repeatable 10,000-row dataset. `npm run generate:sample` regenerates that fixture.
- `tests/` covers the engine with Vitest and the built app with Playwright. See [TESTING.md](TESTING.md). CSV parsing and serialization build on [Papa Parse](https://www.papaparse.com/docs).

## Data rules

- **Input.** The parser accepts comma, semicolon, tab, and pipe delimiters. Delimiter detection examines up to 16 nonempty records in the first 128 KiB. Several plausible delimiters require an explicit choice. Header auto mode uses consistent typed values as evidence. All-text or otherwise ambiguous samples require **First row is a header** or **No header**. The parser accepts CRLF, LF, and CR record boundaries in the same file and preserves line endings inside quoted fields. Stray quotes and characters after a closing quote produce record-numbered errors. Missing and duplicate header names are rejected after comparison with trimming and case folding. Valid source headers retain their exact text. Quote errors and row-width mismatches report the record number.
- **Missing.** Empty and whitespace-only cells count as missing. Zero, false, and text such as `NA` remain data. The most frequent exact nonmissing value wins, with ties resolved by first appearance at that step. Mean and median require numeric nonmissing values. If an operand cannot round-trip through JavaScript Number without changing its decimal value, blank cells in that column are preserved. Computed fills can still be approximate and require confirmation before applying. Custom text fill accepts text or empty columns.
- **Type inference.** Numbers use ASCII decimal notation with optional sign and exponent, without locale-specific separators. Leading-zero identifiers, unsafe integers, nonfinite values, and nonzero numbers that underflow to zero are treated as text. Boolean inference recognizes true and false regardless of case. Explicit Boolean conversion also accepts yes/no and 1/0. Supported calendar shapes can be recognized as dates even when day/month order is ambiguous. Remaining values are text. Columns with multiple detected types are mixed, and columns without observations are empty. Numeric summaries use approximate floating-point arithmetic and display only for numeric columns. Explicit numeric conversion changes spelling only if the input and the printable Number representation describe the same decimal value. It preserves originals that fail that check, including unsafe integers and high-precision decimals, and reports the count in the preview. Eligible signed and scientific values preserve their decimal value. Conversion and imputation require Apply confirmation.
- **Duplicates.** Matching compares parsed cell strings exactly, including case, whitespace, and empty strings. Detection runs at the step’s position, so trimming before matching can change the result. Distinct counts exclude missing cells.
- **Dates and formatting.** A likely date column has date-shaped values in at least 60% of its nonmissing cells and more date-shaped than numeric cells. It flags noncanonical and invalid date values. Automatic conversion accepts valid year-first dates and dates with one valid interpretation. Year-last inputs with two distinct interpretations require an explicit day/month or month/day setting. Unsupported or invalid dates remain unchanged. Formatting issues also include edge whitespace and consecutive spaces or tabs.
- **Changes.** Rename requires a unique nonblank header, and removal must leave a column. Case changes, trimming, conversion, row removal, and column removal can lose source information, so the studio shows a preview and prompts before applying affected steps.

### Quality score

`round(100 − 35 × missing rate − 25 × duplicate rate − 20 × type inconsistency rate − 20 × formatting rate)`

Missing and formatting rates use all data cells. Formatting counts each affected cell once. Duplicate rate uses data rows and counts every repeated occurrence beyond the first. Type inconsistency uses nonmissing cells and counts values outside the most frequent type per column. Rates are fractions from 0 to 1, and header-only datasets have no score. The score is specific to this studio. Cleaning can lower the score or discard information.

## Privacy, limits, and export

CSV bytes are processed in the browser tab. The application uploads no datasets, transmits no telemetry, and uses no persistent browser storage for the dataset. React renders cell values as text. Reloading the page resets the session.

Files are limited to **10 MiB, 100,000 rows, 100 columns, and 1,000,000 cells**, whichever limit is reached first. A field can contain up to 32,768 UTF-16 code units. The parser checks field length while accumulating fragments, column count at delimiters, and row and cell counts as records are accepted. It keeps a short detection sample and no complete decoded copy of the file. Cell-changing transforms stop if their cumulative output exceeds 12,582,912 UTF-16 code units. The browser still holds parsed data, profile and recipe state, and the serialized export in memory. Peak heap and device-specific memory capacity are unverified. Cancel import keeps the last successful dataset. Cancellation is cooperative at read and profiling boundaries. A failed worker restarts on the next import, which begins a fresh session. See [TESTING.md](TESTING.md).

Exports use comma delimiters, CRLF record separators, quoted fields, and UTF-8 without a BOM. Embedded delimiters, line breaks, quotes, Unicode, and column order are preserved. Suspected spreadsheet formulas in headers and values receive a leading apostrophe, including signed numbers that start with a protected prefix. The preview and export use the same applied values. Export preflight reports the number of values that will receive a protective apostrophe, including signed numbers. It blocks the download if protection would make two headers identical after trimming and case comparison. Rename the desired column explicitly and apply the recipe to proceed. Spreadsheet treatment of protective apostrophes varies by importer and was not verified across spreadsheet applications.

The project supports CSV only. Date conversion is limited to documented calendar shapes with no times, timezone offsets, or named months. Data is processed in memory. Cross-browser results beyond the tested configuration are open. The light appearance follows the approved reference.

See [DESIGN.md](DESIGN.md) for visual decisions and [DEPLOYMENT.md](DEPLOYMENT.md) for GitHub and Vercel instructions.
