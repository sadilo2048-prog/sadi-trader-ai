import React from "react";
import { Text, View } from "react-native";
import {
  compareOrderFlowSnapshots,
  formatOrderFlowNumber,
  summarizeOrderFlowPressure,
  type OrderFlowSnapshot,
} from "./order-flow";

type Props = { snapshots: OrderFlowSnapshot[] };

export default function OrderFlowPanel({ snapshots }: Props) {
  const ordered = [...snapshots].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const latest = ordered[ordered.length - 1];
  const previous = latest
    ? [...ordered.slice(0, -1)].reverse().find((item) => item.symbol === latest.symbol && item.instrumentId === latest.instrumentId) ?? null
    : null;
  const pressure = latest ? summarizeOrderFlowPressure(latest) : null;
  const changes = latest ? compareOrderFlowSnapshots(previous, latest) : [];
  const visibleChanges = changes.filter((item) => item.status !== "unchanged").slice(0, 5);
  const topLevels = latest ? [...latest.levels].sort((a, b) => b.volume - a.volume).slice(0, 4) : [];

  return (
    <View style={{ backgroundColor: "#101010", borderColor: "#66552b", borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 }}>
      <Text style={{ color: "#f0d47a", textAlign: "right", fontWeight: "900", fontSize: 14 }}>پایش جریان سفارش‌ها · Order Flow</Text>
      {!latest ? (
        <Text style={{ color: "#b8b2a3", textAlign: "right", fontSize: 11, lineHeight: 18 }}>
          هنوز snapshot عمق بازار از صفحه جزئیات نماد دریافت نشده است. هنگام بازدید از جزئیات نماد در آساتریدر، داده قابل مشاهده به‌صورت خودکار ثبت می‌شود.
        </Text>
      ) : (
        <>
          <Text style={{ color: "#eee7d5", textAlign: "right", fontSize: 12 }}>{latest.symbol} · {latest.instrumentId || "شناسه ناموجود"} · {ordered.filter((item) => item.symbol === latest.symbol).length} snapshot</Text>
          <Text style={{ color: "#aaa69b", textAlign: "right", fontSize: 10 }}>آخرین دریافت گوشی: {new Date(latest.capturedAt).toLocaleString("fa-IR")} · آخرین معامله: {formatOrderFlowNumber(latest.lastTrade)} ریال</Text>
          <View style={{ flexDirection: "row-reverse", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flex: 1, backgroundColor: "#191919", borderRadius: 8, padding: 8 }}>
              <Text style={{ color: "#b8b2a3", textAlign: "right", fontSize: 10 }}>حجم خرید تخمینی</Text>
              <Text style={{ color: "#75c69a", textAlign: "right", fontWeight: "800" }}>{formatOrderFlowNumber(pressure?.bidVolume ?? 0)}</Text>
            </View>
            <View style={{ flex: 1, backgroundColor: "#191919", borderRadius: 8, padding: 8 }}>
              <Text style={{ color: "#b8b2a3", textAlign: "right", fontSize: 10 }}>حجم فروش تخمینی</Text>
              <Text style={{ color: "#e58b7e", textAlign: "right", fontWeight: "800" }}>{formatOrderFlowNumber(pressure?.askVolume ?? 0)}</Text>
            </View>
          </View>
          <Text style={{ color: "#d6cfbd", textAlign: "right", fontSize: 10 }}>
            {pressure && pressure.bidToAskRatio !== null ? "نسبت خرید به فروش تخمینی: " + pressure.bidToAskRatio.toFixed(2) : "نسبت فشار خرید به فروش قابل محاسبه نیست؛ هر دو سمت باید هم‌زمان در داده باشند."}
          </Text>
          <Text style={{ color: "#f0d47a", textAlign: "right", fontWeight: "700", fontSize: 11 }}>بزرگ‌ترین سطح‌های قابل مشاهده</Text>
          {topLevels.map((level) => (
            <View key={String(level.price)} style={{ flexDirection: "row-reverse", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#29251b", paddingVertical: 4 }}>
              <Text style={{ color: "#eee7d5", fontSize: 11 }}>{formatOrderFlowNumber(level.price)} ریال · {level.side === "ask" ? "فروش تخمینی" : level.side === "bid" ? "خرید تخمینی" : "سمت نامشخص"}</Text>
              <Text style={{ color: "#d6cfbd", fontSize: 11 }}>{formatOrderFlowNumber(level.volume)} · {formatOrderFlowNumber(level.orderCount)} سفارش</Text>
            </View>
          ))}
          <Text style={{ color: "#f0d47a", textAlign: "right", fontWeight: "700", fontSize: 11 }}>تغییر نسبت به snapshot قبلی</Text>
          {previous ? visibleChanges.map((item) => (
            <Text key={String(item.price)} style={{ color: item.status === "increased" ? "#e58b7e" : item.status === "decreased" ? "#75c69a" : "#d6cfbd", textAlign: "right", fontSize: 10 }}>
              {formatOrderFlowNumber(item.price)}: {item.status === "new" ? "سطح جدید" : item.status === "increased" ? "افزایش حجم " + formatOrderFlowNumber(item.deltaVolume) : item.status === "decreased" ? "کاهش حجم " + formatOrderFlowNumber(Math.abs(item.deltaVolume ?? 0)) : "در snapshot جدید دیده نشد"}
            </Text>
          )) : <Text style={{ color: "#aaa69b", textAlign: "right", fontSize: 10 }}>برای مقایسه، snapshot بعدی لازم است.</Text>}
          <Text style={{ color: "#e6b56c", textAlign: "right", fontSize: 10, lineHeight: 17 }}>
            هشدار: سمت خرید/فروش از مقایسه با آخرین معامله تخمین زده شده است. ناپدیدشدن سطح به معنی لغو یا اجرای قطعی سفارش نیست. زمان ثبت گوشی، زمان مستقل منبع نیست.
          </Text>
        </>
      )}
    </View>
  );
}
