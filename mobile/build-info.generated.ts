export type BuildInfo = {
  version: string;
  versionCode: number;
  commit: string;
  runId: string;
  runAttempt: string;
  branch: string;
  builtAt: string;
  ciChecks: "passed" | "not-run" | "failed";
  features: string[];
};

// Replaced by scripts/generate-build-info.mjs in every APK build.
export const BUILD_INFO: BuildInfo = {
  version: "0.5.0", versionCode: 17, commit: "not-embedded", runId: "not-run",
  runAttempt: "0", branch: "development", builtAt: "not-built", ciChecks: "not-run",
  features: [
  "صفحه اختصاصی نمادها با جست‌وجوی نماد و شرح ابزار",
  "نمایش قیمت‌ها، دامنه روز و آمار معاملات از snapshot موجود",
  "محاسبه تغییر نسبت به قیمت روز قبل فقط در صورت وجود داده معتبر",
  "حفظ برچسب تازگی داده به‌صورت نامشخص تا زمان اثبات مستقل",
  "اتصال نماد انتخاب‌شده به واچ‌لیست محلی",
  "گزارش‌گیر نسخه، شناسه ساخت و آزمون‌های داخلی"
],
};
