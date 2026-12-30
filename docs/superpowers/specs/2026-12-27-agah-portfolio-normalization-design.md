# Agah Portfolio Normalization Design

**Date:** 2026-12-27  
**Status:** Approved execution direction from the user's existing SADI TRADER AI roadmap and instruction to continue through completion.

## Intent
Turn user-captured, visible Agah pages into conservative structured portfolio evidence so the app can report holdings and cash without asking the local AI to infer financial values from unstructured text.

## Goals
- Parse only values explicitly present in captured visible-page tables.
- Normalize Persian and Arabic digits, separators, and negative values.
- Recognize holdings only when a symbol column and at least one meaningful portfolio field are present.
- Recognize cash only from an explicitly labeled cash/purchasing-power row.
- Preserve source page, capture time, missing fields, duplicate rows, and conflicting observations.
- Calculate totals only when every required input is present; otherwise return null and explain why.
- Pass the structured result to the evidence-grounded AI prompt.

## Non-goals
- No automatic Agah login, credential/OTP/cookie extraction, CAPTCHA bypass, or broker actions.
- No claim that user-guided captures constitute a complete account scan.
- No inferred prices, quantity, cost basis, cash, P&L, or source timestamps.
- No automatic order placement.

## Approaches
1. Ask the LLM to read raw pages: quickest, but risks arithmetic errors and invented field mappings.
2. Deterministic on-device parser with explicit aliases and incomplete-data reporting: selected because values and totals remain testable and auditable.
3. Remote backend parser: rejected for this phase because the project is phone-first, public data is fetched on-device, and no paid runtime server is approved.

## Architecture
The existing Agah WebView remains user-guided and read-only. A new pure TypeScript parser consumes captured rows, returns normalized portfolio evidence plus coverage and warnings, and the app attaches that result to the local Qwen3 evidence payload. The model explains evidence; it does not calculate missing fields or override parser uncertainty.

## Constraints
- Keep all changes on a prototype branch; preserve `main`.
- Create a backup branch before implementation.
- No paid services or unexpected recurring GitHub Actions.
- GitHub Actions is for tests/typechecking and APK builds only.
- Any eventual trade action remains manual and user-confirmed.
- Real Agah DOM and account-field validation requires a user-run Android test; synthetic fixtures cannot replace it.
