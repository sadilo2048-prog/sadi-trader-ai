import React, { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Text, TouchableOpacity, View } from "react-native";
import { fetchInstrumentIntelligence, type InstrumentIntelligence } from "./instrument-intelligence";
import { assessTsetmcTradeEvidence, formatTsetmcTradeEvidenceAssessment } from "./trade-evidence-bridge";

type Props = {
  symbol: string;
  insCode: string | null;
  expectedInstrumentId?: string | null;
  onEvidence?: (evidence: InstrumentIntelligence | null) => void;
};

export default function InstrumentIntelligencePanel({
  symbol,
  insCode,
  expectedInstrumentId,
  onEvidence,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [evidence, setEvidence] = useState<InstrumentIntelligence | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setEvidence(null);
    setError("");
    onEvidence?.(null);
  }, [symbol, insCode, expectedInstrumentId]);

  const load = async () => {
    if (!insCode || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await fetchInstrumentIntelligence(insCode, symbol, { expectedInstrumentId });
      setEvidence(result);
      onEvidence?.(result);
      if (result.status === "blocked") setError("ناسازگاری شناسه ابزار شناسایی شد؛ تحلیل این ابزار مسدود است.");
      else if (result.status !== "ready") setError("بخشی از منابع در دسترس نیست یا هویت هنوز کامل تأیید نشده است.");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "دریافت اطلاعات نماد ناموفق بود.";
      setError(message);
      setEvidence(null);
      onEvidence?.(null);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = evidence?.status === "ready" ? "هویت تطبیق‌شده · شواهد اولیه"
    : evidence?.status === "blocked" ? "ناسازگاری هویت · مسدود"
      : evidence?.status === "unavailable" ? "منابع ناموجود" : "شواهد ناقص";
  const identityLabel = evidence?.identityStatus === "matched" ? "تطبیق‌شده"
    : evidence?.identityStatus === "mismatch" ? "ناسازگار" : "تأییدنشده";
  const tradeEvidenceAssessment = evidence?.quoteEvidence
    ? assessTsetmcTradeEvidence(evidence.quoteEvidence, insCode ?? "")
    : null;

  return (
    <View style={{ backgroundColor: "#151515", borderWidth: 1, borderColor: "#66552b", borderRadius: 16, padding: 15, gap: 9 }}>
      <Text style={{ color: "#f0d47a", fontSize: 15, fontWeight: "800", textAlign: "right" }}>پرونده یکپارچه نماد · TSETMC + کدال</Text>
      <Text style={{ color: "#c9c2ad", fontSize: 12, textAlign: "right" }}>{symbol || "نماد انتخاب نشده"} · InsCode: {insCode || "در MarketWatch موجود نیست"}</Text>
      <Text style={{ color: "#aaa69b", fontSize: 11, textAlign: "right" }}>شناسه ابزار از MarketWatch گرفته می‌شود؛ برای دریافت، InsCode معتبر لازم است.</Text>
      <TouchableOpacity accessibilityRole="button" disabled={!insCode || busy} onPress={() => { void load(); }} style={{ backgroundColor: "#d4af37", borderRadius: 11, padding: 13, alignItems: "center", opacity: !insCode || busy ? 0.6 : 1 }}>
        {busy ? <ActivityIndicator color="#111" /> : <Text style={{ color: "#111", fontWeight: "800" }}>دریافت و تجمیع پرونده نماد</Text>}
      </TouchableOpacity>
      {evidence ? (
        <View style={{ gap: 7 }}>
          <Text style={{ color: "#e5c76c", textAlign: "right", fontWeight: "700" }}>{statusLabel} · هویت: {identityLabel}</Text>
          <Text style={{ color: "#eee7d5", textAlign: "right" }}>{evidence.identity.companyName || "نام شرکت ناموجود"} · {evidence.identity.symbol || symbol}</Text>
          <Text style={{ color: "#c9c2ad", textAlign: "right", fontSize: 12 }}>ISIN ابزار: {evidence.identity.instrumentId || "ناموجود"} · ISIN شرکت: {evidence.identity.companyIsin || "ناموجود"}</Text>
          <Text style={{ color: "#c9c2ad", textAlign: "right", fontSize: 12 }}>صنعت: {evidence.identity.sector || "نامشخص"} · EPS برآوردی: {evidence.identity.eps?.toLocaleString("fa-IR") ?? "—"} · P/E نماد: {evidence.identity.pe?.toLocaleString("fa-IR") ?? "—"} · P/E صنعت: {evidence.identity.sectorPe?.toLocaleString("fa-IR") ?? "—"}</Text>
          <Text style={{ color: "#c9c2ad", textAlign: "right", fontSize: 12 }}>اطلاعیه‌های وابسته به InsCode: {evidence.announcements.length} · پیام‌های ناظر: {evidence.messages.length}</Text>
          {evidence.announcements.slice(0, 5).map((item, index) => (
            <TouchableOpacity key={item.tracingNo ?? index} disabled={!item.url} onPress={() => { if (item.url) void Linking.openURL(item.url); }} style={{ paddingVertical: 7, borderTopWidth: 1, borderTopColor: "#302d26" }}>
              <Text style={{ color: "#eee7d5", textAlign: "right", fontSize: 12 }}>{item.title}</Text>
              <Text style={{ color: "#8e8a80", textAlign: "right", fontSize: 10 }}>{item.sentAt || "تاریخ ناموجود"} · پیگیری {item.tracingNo ?? "—"}</Text>
            </TouchableOpacity>
          ))}
          {evidence.messages.slice(0, 3).map((item, index) => (
            <View key={index} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#302d26" }}>
              <Text style={{ color: "#e5c76c", textAlign: "right", fontSize: 11 }}>{item.title}</Text>
              <Text style={{ color: "#c9c2ad", textAlign: "right", fontSize: 11 }}>{item.text}</Text>
            </View>
          ))}
          <Text style={{ color: "#8e8a80", textAlign: "right", fontSize: 10 }}>زمان دریافت: {evidence.receivedAt} · زمان منبع: فقط نامزد/نامشخص، تأییدنشده</Text>
          {tradeEvidenceAssessment ? (
            <View style={{ backgroundColor: "#211d14", borderWidth: 1, borderColor: "#66552b", borderRadius: 10, padding: 10, gap: 5 }}>
              <Text style={{ color: "#f0d47a", textAlign: "right", fontWeight: "800" }}>ارزیابی شواهد معاملاتی · تصمیم فعلی: انتظار (WAIT)</Text>
              <Text style={{ color: "#eee7d5", textAlign: "right", fontSize: 11 }}>{`پوشش تأییدشده: ${tradeEvidenceAssessment.verifiedCoverage.available}/${tradeEvidenceAssessment.verifiedCoverage.required} · موجود اما تأییدنشده: ${tradeEvidenceAssessment.presentUnverified} · مفقود: ${tradeEvidenceAssessment.missing} · نامعتبر: ${tradeEvidenceAssessment.invalid} · متعارض: ${tradeEvidenceAssessment.conflicting}`}</Text>
              <Text style={{ color: "#c9c2ad", textAlign: "right", fontSize: 10 }}>{formatTsetmcTradeEvidenceAssessment(tradeEvidenceAssessment)}</Text>
            </View>
          ) : null}
          {evidence.notes.map((note, index) => <Text key={index} style={{ color: "#aaa69b", textAlign: "right", fontSize: 10 }}>• {note}</Text>)}
        </View>
      ) : null}
      {error ? <Text style={{ color: "#e28b79", textAlign: "right", fontSize: 12 }}>{error}</Text> : null}
      <Text style={{ color: "#d4b96d", textAlign: "right", fontSize: 11 }}>این پنل فقط‌خواندنی است؛ نبود اطلاعیه یا پیام در پاسخ، نبود رویداد واقعی را ثابت نمی‌کند.</Text>
    </View>
  );
}
