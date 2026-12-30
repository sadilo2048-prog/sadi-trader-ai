# SADI TRADER AI — پرونده یکپارچه نماد بر پایه InsCode

تاریخ: 2026-12-30

## هدف
لینک رسمی صفحه ابزار TSETMC مانند `/instInfo/{InsCode}` نقطه ورود به یک پرونده نماد است. شناسه عددی InsCode کلید اصلی اتصال است؛ نام نماد به‌تنهایی کلید یکتا نیست.

## پیاده‌سازی
- `mobile/instrument-intelligence.ts` دریافت چهار منبع تک‌نماد را اضافه می‌کند:
  - `Instrument/GetInstrumentInfo/{InsCode}`
  - `Instrument/GetInstrumentIdentity/{InsCode}`
  - `Codal/GetPreparedDataByInsCode/30/{InsCode}`
  - `Msg/GetMsgByInsCode/{InsCode}`
- برای قیمت، دفتر سفارش، تاریخچه روزانه و حقیقی/حقوقی، از `TsetmcClient.fetchEvidence` موجود استفاده می‌شود تا منطق تکراری ساخته نشود.
- هویت از InsCode برگشتی و/یا ISIN ابزار مقایسه می‌شود. اختلاف صریح، پرونده را `blocked` می‌کند؛ پاسخ بدون شناسه، `not_echoed` می‌ماند و تأییدشده فرض نمی‌شود.
- پنل `InstrumentIntelligencePanel` در رادار از نماد انتخاب‌شده یا اولین نماد واچ‌لیست، InsCode و ISIN ابزار را از MarketWatch می‌گیرد.
- شواهد پرونده در `AssistantEvidence.marketFeatures` و `sourceObservations` وارد می‌شود تا دستیار آفلاین هنگام پرسش کاربر بتواند آن‌ها را بررسی کند.
- لینک اطلاعیه فقط در صورت تعلق به دامنه رسمی Codal نمایش داده می‌شود.

## قرارداد کیفیت داده
- زمان دریافت گوشی فقط `receivedAt` است و هرگز به‌عنوان زمان منبع استفاده نمی‌شود.
- ساعت/تاریخ نامزد TSETMC همچنان `candidate_unverified` است؛ این تغییر ادعای تازگی زنده ایجاد نمی‌کند.
- نبود اطلاعیه یا پیام در پاسخ، نبود رویداد واقعی را ثابت نمی‌کند.
- اگر InsCode یا ISIN ابزار با داده مورد انتظار ناسازگار باشد، ادغام و تحلیل مسدود می‌شود.
- همه endpointها عمومی و فقط‌خواندنی‌اند؛ هیچ ورود به کارگزاری یا سفارش خرید/فروش اضافه نشده است.

## آزمون
از پوشه `mobile`:
- `npx tsc --noEmit`
- اجرای `instrument-intelligence.test.ts` با همان runner مورد استفاده workflow پروژه.

## محدودیت باقی‌مانده
قرارداد فیلدهای پاسخ TSETMC در این پیاده‌سازی بر اساس نمونه‌های ساختاری موجود و wrapperهای شناخته‌شده است؛ آزمون شبکه واقعی و تأیید payload روی گوشی لازم است. CI به‌تنهایی جای آزمون واقعی دستگاه و دسترسی منطقه‌ای به TSETMC/Codal را نمی‌گیرد.


## نتیجه اعتبارسنجی CI — 2026-12-30

آخرین commit این پیاده‌سازی: `4d9a1c729a682981bd6ab893224ba307bc8bff96`.

- Backend tests: موفق — run [52693827197](https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52693827197).
- Mobile `npx tsc --noEmit`: موفق — همان run.
- تست‌های موجود بازار، داده، رادار و دستیار: موفق — همان run.
- تست مستقل InsCode، هویت و تجمیع: موفق — run [52693827118](https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52693827118).
- Build identity: موفق — run 52693827197.
- PR آزمایشی Draft شماره [#18](https://github.com/sadilo2048-prog/sadi-trader-ai/pull/18)، ادغام‌نشده است.
- شاخه پشتیبان `backup/pre-instrument-resolver-2026-12-30` از SHA مبنا ساخته شده است.
- APK و آزمون شبکه واقعی روی Android هنوز انجام نشده‌اند؛ تا آن مرحله، صحت دسترسی endpointها و فیلدهای زنده روی دستگاه تأییدشده محسوب نمی‌شود.
