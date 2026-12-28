# SADI Agah Agent — scan navigation and progress work

Date: 2026-12-27

## User-device evidence

The user installed SADI TRADER AI 0.7.3 and supplied a read-only Agah visible-page collection captured from `https://mobile.agah.com/auth/asset`.

- Captured pages: 1
- `completeAccountScan`: false
- Extracted tables: 0
- Text was not truncated.
- The visible page text contained portfolio holdings, but the extractor returned no structured tables.
- The same page content appeared repeatedly in the text snapshot with changing clock values.

This confirms that the current installed build does not yet provide a complete account scan. It does not establish that other account pages were unavailable; the scan only returned one page.

## Root causes found in source

- `mobile/AgahBrowser.tsx` traversed only URLs collected from visible `a[href]` anchors. It did not expand navigation menus or account for route links exposed through data attributes.
- The UI had no scan progress bar, percentage, page counters, stop control, or distinct completed/partial/failed outcomes.
- The app diagnostic version constant remained `0.7.2` while the package and Expo metadata were `0.7.3`.
- Repeated captures of the same URL concatenated changed page text, causing near-duplicate full-page dumps.

## Changes on the prototype branch

Branch: `prototype/agah-scan-progress-2026-12-27`

Backup branch created before edits: `backup/pre-agah-scan-progress-2026-12-27`

The backup was verified identical to the source branch at commit `927c9cba762be487bcd541c5aa8c6027f3119e0`.

Implemented:

1. Scan state with discovered, queued, and captured page counts.
2. A visible progress bar and percentage based only on discovered routes; progress is capped below 100% until the scan ends.
3. A stop control and distinct success, partial, failed, and user-stopped outcomes.
4. Per-page timeout/error handling that records the issue and continues to the next discovered safe route.
5. Controlled expansion of explicitly marked collapsed navigation menu controls only; generic buttons are not clicked.
6. Broader visible table/grid selectors and visible route extraction from anchors and `data-href` / `data-url`.
7. Safe same-domain HTTPS navigation only, with trade, order submission, cancellation, money transfer, withdrawal, and logout actions excluded.
8. Repeated same-URL captures now keep the latest page text while still merging newly visible table rows.
9. Version metadata advanced to 0.7.4 / Android versionCode 26 so users can install it as an upgrade over 0.7.3.
10. Release notes and APK workflow label updated for 0.7.4.

## Safety and scope

- Android-only.
- Read-only visible page content in the user's already-authorized session.
- No credential, OTP, cookie, or session-token extraction or transmission.
- No CAPTCHA or access-control bypass.
- No automatic order placement, edit, or cancellation.
- No background polling guarantee.
- A 100% progress result means all routes discovered by this limited navigation method were processed; it does not prove complete coverage of the whole Agah account.

## Verification and next gate

GitHub Actions runs for the 0.7.4 prototype are being checked:

- Build APK run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52125108881
- Backend/mobile checks run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52125108822
- Android native smoke run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52125108833

Before calling this feature complete, the 0.7.4 APK must pass CI and be tested on the user's Android phone. The on-device test must confirm menu expansion, traversal to multiple permitted pages, structured table extraction, de-duplication, progress accuracy, stop behavior, and accurate final status messages. Dynamic menus or views not exposed by safe visible navigation must remain explicitly reported as uncovered.


## Follow-up hardening — 2026-12-27

A second backup was created immediately before the extractor-only change:

- `backup/pre-agah-extractor-fallback-2026-12-27`
- Verified identical to the prototype branch at `a0c45895391180ac22bdb860ba28676019c01920`.

The user-provided 0.7.3 capture showed visible portfolio text but zero structured tables. To improve extraction on mobile layouts that render holdings as flex/list rows rather than semantic HTML tables, the prototype extractor now also checks portfolio/holding/asset/position containers, list items and listitem roles, and uses visible direct row children as cells only when semantic cell selectors find fewer than two cells.

This is a best-effort DOM heuristic, not a verified mapping to Agah's live markup. It must be validated on the user's actual account page. If it captures unrelated rows or still returns zero tables, retain the raw page text and report structured portfolio coverage as unavailable/partial; do not infer missing columns or financial values.


## CI regression and correction — 2026-12-27

The first CI run after adding flex/list extraction failed an existing regression test because the new fallback filtered empty cells, shifting table columns. The implementation was corrected to preserve empty cell positions in both semantic-cell and direct-child fallback paths. This is specifically required so financial columns are never silently reindexed.

- Failed test evidence: `agah-data.test.ts` — `extractor should skip only rows that contain no cell values`.
- Correction commit: `1bc80a5474d22c1c9f59d685a3460e768e99a06b`.
- Updated 0.7.4 release notes to include the flex/list extraction improvement.
- New APK build run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52127524573
- New backend/mobile checks run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52127524527

A further backup was made before changing native smoke workflow triggers:

- `backup/pre-native-smoke-agah-paths-2026-12-27`
- Verified identical to the prototype at `edbb53e19354e41f05aec39e31f6ccb9ec5e0ba0`.

The Android native smoke workflow now also triggers for Agah browser, extractor, data, portfolio, and related test changes. This prevents those Android-specific changes from bypassing the native compile check.


## Latest verification snapshot — 2026-12-27

Prototype branch head at this snapshot: `41e62e06dd5dba7dc45081d051d3f4c756f8692a`.

- Latest Backend tests + Mobile TypeScript verification: run 52127600991 — both jobs succeeded.
- Release APK workflow run 52127524573 includes the corrected extractor and 0.7.4 release notes. Dependency install, TypeScript verification, mobile verification tests, build-info generation, build identity verification, and Expo Android prebuild succeeded. Gradle release APK compilation was still running at the last check; no artifact was yet available.
- Android native smoke run 52127578051 includes the updated smoke trigger paths and Agah code. Dependency installation completed and Gradle debug APK compilation was still running at the last check.
- PR #11 remains open, Draft, and unmerged.
- No APK download link should be shown until the release workflow uploads a real artifact.


## نسخه ۰٫۷٫۴ — نتیجه نهایی ساخت و اعتبارسنجی CI، 2026-12-28

- نسخه برنامه: `0.7.4`; Android versionCode: `26`; package version و release notes نیز با همین نسخه همسان‌اند.
- Release APK workflow: run [52127524573](https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52127524573), نتیجه نهایی `success`.
- مراحل موفق شامل typecheck و mobile verification tests پیش از بسته‌بندی، تولید و بررسی build identity، Expo Android prebuild، Gradle release APK build، تأیید وجود APK و بارگذاری artifact است.
- Android native smoke: run [52127578051](https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52127578051), نتیجه نهایی `success`; تولید پروژه native، کامپایل debug APK و بررسی وجود آن موفق‌اند.
- Backend tests و mobile typecheck: run [52127600991](https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52127600991), هر دو موفق.
- Artifact: `sadi-trader-ai-standalone-apk`, ID `17984445978`, حجم ZIP برابر 92,591,020 bytes، انقضا 2027-01-10.
- Artifact از commit `edbb53e19354e41f05aec39e31f6ccb9ec5e0ba0) ساخته شده است. مقایسه با head فعلی PR، `3ce4c0f192945c0c1b03780099bea210e3b0599f)، سه commit جلوتر را نشان می‌دهد که فقط `.github/workflows/android-native-smoke.yml` و همین سند پروژه را تغییر داده‌اند؛ فایل‌های اپ، نسخه و extractor در این سه commit تغییر نکرده‌اند.
- فایل APK پس از دریافت در محیط بررسی باز و صحت ZIP تأیید شد. حجم فایل `app-release.apk` برابر 210,265,536 bytes است. SHA-256: `e041e7dbd32a6c71dfb90c2f523952a6b070790fe2911536c2313238d0e69888`. ABIهای موجود در APK: `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`.
- شاخه پشتیبان پیش از ثبت این نتیجه: `backup/pre-0.7.4-build-verification-2026-12-28`، دقیقاً برابر با head شاخه توسعه در commit `3ce4c0f192945c0c1b03780099bea210e3b0599f).
- SHA شاخه `main` هنگام بررسی: `fb4a35a5812cd8643dd4a0d11e91599c4c560d94`; تغییری در main انجام نشده است.
- PR #11 همچنان Draft و ادغام‌نشده است.
- محدودیت: موفقیت CI و Native smoke به‌معنی اجرای واقعی روی گوشی کاربر نیست. نصب، بازشدن برنامه، ورود آگاه و پیمایش/استخراج واقعی صفحات هنوز باید روی دستگاه آزمایش شود. اسکن کامل حساب یا تازگی داده‌ها تأیید نشده است.
