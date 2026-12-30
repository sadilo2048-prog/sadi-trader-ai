# Agah Portfolio Normalization Implementation Plan

> **For agentic workers:** Use the native execution approach and implement each task in order. Steps use checkbox syntax for tracking.

**Goal:** Convert user-captured Agah visible tables into structured, auditable portfolio evidence and feed it to the on-device AI assistant.

**Architecture:** A pure TypeScript parser normalizes visible row strings and emits holdings, cash, totals, coverage, and warnings. The React Native app passes this structure to the existing evidence-grounded local Qwen3 prompt. No remote runtime service is added.

**Tech Stack:** Expo 54, React Native 0.81, TypeScript 5.9, existing GitHub Actions checks.

**Spec:** `docs/superpowers/specs/2026-12-27-agah-portfolio-normalization-design.md`

## Global Constraints
- All edits stay on `prototype/sadi-trader-completion-2026-12-27`.
- `main` and reference branches remain unchanged.
- Agah access is user-guided, visible-page-only, and read-only.
- No credentials, OTPs, cookies, hidden data, CAPTCHA bypass, or broker orders.
- Missing/ambiguous values remain null; never infer or fabricate financial values.
- GitHub Actions performs tests, typechecking, and APK builds only; no scheduled market polling.
- Phone validation is required before claiming Agah extraction is complete.

## Review Focus
- Persian/Arabic digits, separators, decimals, and negative values.
- Header aliases and reordered columns.
- Missing or blank cells that must not shift values into the wrong columns.
- Duplicate symbols and conflicting rows across captured pages.
- Pages with no recognized holdings/cash table; must report unavailable rather than zero.

---

### Task 1: Deterministic Agah portfolio parser

**Files:**
- Create: `mobile/agah-portfolio.ts`
- Create: `mobile/agah-portfolio.test.ts`
- Modify: `.github/workflows/tests.yml`

**Interfaces:**
- Consumes: `AgahPageSnapshot[]` from `mobile/agah-data.ts`.
- Produces: `analyzeAgahPortfolio(pages): AgahPortfolioAnalysis`, including normalized holdings, cash balance, totals, coverage, and warnings.

- [x] Write tests for Persian-number parsing, holdings header aliases, explicit cash rows, missing values, duplicate rows, and conflicts.
- [x] Add the new test/module to the mobile CI TypeScript compilation and test execution list.
- [x] Run the workflow and confirm the new tests fail for the expected missing-module behavior.
- [x] Implement the pure parser with conservative field recognition and null for unavailable values.
- [x] Re-run CI and verify the parser tests and existing suite pass.

### Task 2: Evidence-grounded assistant integration

**Files:**
- Modify: `mobile/ai-assistant-prompt.ts`
- Modify: `mobile/ai-assistant-prompt.test.ts`
- Modify: `mobile/App.tsx`

**Interfaces:**
- Consumes: `AgahPortfolioAnalysis` from Task 1.
- Produces: an explicit `portfolioEvidence` object inside `AssistantEvidence`.

- [x] Add a failing test that ensures incomplete portfolio evidence is explicitly labeled and never described as a complete account scan.
- [x] Include parser output in assistant evidence and preserve existing source/capture metadata.
- [x] Strengthen system instructions so the model cannot convert nulls, ambiguous rows, or incomplete coverage into buy/sell advice.
- [x] Run CI and verify all prompt and mobile tests pass.

### Task 3: User-visible coverage and summary

**Files:**
- Modify: `mobile/AgahBrowser.tsx`
- Modify: `mobile/agah-data.ts`
- Modify: `mobile/agah-data.test.ts`

**Interfaces:**
- Consumes: `AgahPortfolioAnalysis`.
- Produces: a concise visible summary of recognized holdings, known cash, unknown fields, and page coverage.

- [x] Add tests for summary wording and explicit incomplete-coverage disclosure.
- [x] Show only known totals; render unavailable values as unavailable, never as zero.
- [x] Keep short-report copy and raw-data copy independent.
- [ ] Run the full CI workflow and build the standalone APK.
- [x] Record that real-account validation remains pending until the user captures the relevant Agah pages on-device.

## Completion Contract
- New parser and prompt tests pass in GitHub Actions.
- TypeScript check passes.
- Backend checks remain green.
- Android release APK build succeeds and artifact is verified.
- A draft PR exists; no merge or release is performed.
- Real Agah page coverage is not declared complete until validated with user-provided on-device capture.


## Current status — 2026-12-27

- Parser, currency-unit safety, duplicate/conflict handling, scroll-row merging, empty-cell preservation, assistant evidence integration, and visible/copyable summary are implemented on the prototype branch.
- GitHub Actions backend checks, TypeScript checks, and mobile test suite passed at commit `84798e2b6f37b46967fa7921400b8fe3a110f012`.
- Version 0.7.3 is being prepared; release APK and draft PR remain pending.
- Real-account Agah DOM/field validation still requires the user to install the release APK and capture actual portfolio/cash pages on a trading day. Synthetic tests do not replace this step.
