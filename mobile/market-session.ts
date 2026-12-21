export type IranMarketSessionAssessment = {
  timezone: "Asia/Tehran";
  weekday: string;
  tehran_time: string;
  status: "within_regular_hours_unverified_holiday" | "outside_regular_hours" | "unknown";
  status_label: string;
  official_holiday_status: "unknown";
  note: string;
};

export function assessIranMarketSession(now: Date): IranMarketSessionAssessment {
  if (!Number.isFinite(now.getTime())) {
    return {
      timezone: "Asia/Tehran",
      weekday: "نامشخص",
      tehran_time: "نامشخص",
      status: "unknown",
      status_label: "نامشخص",
      official_holiday_status: "unknown",
      note: "زمان معتبر در دسترس نیست.",
    };
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekday = values.weekday ?? "";
  const hour = Number(values.hour);
  const minute = Number(values.minute);
  const tehranTime = Number.isFinite(hour) && Number.isFinite(minute)
    ? String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0")
    : "نامشخص";
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || !weekday) {
    return {
      timezone: "Asia/Tehran",
      weekday: weekday || "نامشخص",
      tehran_time: tehranTime,
      status: "unknown",
      status_label: "نامشخص",
      official_holiday_status: "unknown",
      note: "تقویم رسمی تعطیلات و وضعیت لحظه‌ای بازار از این محاسبه قابل تأیید نیست.",
    };
  }
  const tradingWeekday = ["Sat", "Sun", "Mon", "Tue", "Wed"].includes(weekday);
  const minuteOfDay = hour * 60 + minute;
  const withinHours = minuteOfDay >= 9 * 60 && minuteOfDay <= 12 * 60 + 30;
  const status = tradingWeekday && withinHours
    ? "within_regular_hours_unverified_holiday"
    : "outside_regular_hours";
  return {
    timezone: "Asia/Tehran",
    weekday,
    tehran_time: tehranTime,
    status,
    status_label: status === "within_regular_hours_unverified_holiday"
      ? "داخل ساعت معمول معاملات؛ تعطیلی رسمی تأیید نشده"
      : "خارج از ساعت معمول معاملات",
    official_holiday_status: "unknown",
    note: "این فقط ارزیابی برنامه معمول شنبه تا چهارشنبه، ۰۹:۰۰ تا ۱۲:۳۰ است؛ تعطیلات رسمی و وضعیت لحظه‌ای بورس را تأیید نمی‌کند.",
  };
}
