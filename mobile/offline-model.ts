import * as FileSystem from "expo-file-system/legacy";
import { initLlama, type LlamaContext } from "llama.rn";
import { buildMarketAssistantMessages, type AssistantEvidence } from "./ai-assistant-prompt";

export const OFFLINE_MODEL = {
  repository: "ggml-org/Qwen3-1.7B-GGUF",
  filename: "Qwen3-1.7B-Q4_K_M.gguf",
  url: "https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/daeb8e2d528a760970442092f6bf1e55c3b659eb/Qwen3-1.7B-Q4_K_M.gguf",
  sizeLabel: "1.28 GB",
  minimumBytes: 1_200_000_000,
  sha256: "d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5",
  license: "Apache-2.0",
} as const;

export type OfflineModelStatus = {
  downloaded: boolean;
  sizeBytes: number | null;
  loaded: boolean;
  checksumVerified: false;
  note: string;
};

let modelContext: LlamaContext | null = null;
let loadingPromise: Promise<void> | null = null;
let downloadPromise: Promise<string> | null = null;

function modelUri(): string {
  const root = FileSystem.documentDirectory;
  if (!root) throw new Error("فضای ذخیره‌سازی خصوصی برنامه در دسترس نیست.");
  return `${root}models/${OFFLINE_MODEL.filename}`;
}

export async function getOfflineModelStatus(): Promise<OfflineModelStatus> {
  const uri = modelUri();
  const info = await FileSystem.getInfoAsync(uri);
  const sizeBytes = info.exists && "size" in info ? info.size ?? null : null;
  return {
    downloaded: Boolean(info.exists && sizeBytes !== null && sizeBytes >= OFFLINE_MODEL.minimumBytes),
    sizeBytes,
    loaded: modelContext !== null,
    checksumVerified: false,
    note: "فایل مدل در زمان دانلود با SHA-256 محلی بررسی نمی‌شود؛ اندازه فایل و بارگذاری llama.cpp کنترل می‌شود.",
  };
}

/** Copies a user-selected GGUF from Downloads into the app-private model directory. */
export async function importOfflineModelFile(sourceUri: string, sourceName: string): Promise<string> {
  if (modelContext) throw new Error("ابتدا مدلِ در حال اجرا را آزاد کنید، سپس فایل جدید را وارد کنید.");
  if (sourceName.toLowerCase() !== OFFLINE_MODEL.filename.toLowerCase()) {
    throw new Error(`نام فایل باید دقیقاً ${OFFLINE_MODEL.filename} باشد.`);
  }
  const sourceInfo = await FileSystem.getInfoAsync(sourceUri);
  const sourceSize = sourceInfo.exists && "size" in sourceInfo ? sourceInfo.size ?? 0 : 0;
  if (sourceSize < OFFLINE_MODEL.minimumBytes) {
    throw new Error(`فایل انتخاب‌شده ناقص یا اشتباه است (حجم: ${sourceSize.toLocaleString("en-US")} بایت). فایل کامل مدل حدود ۱٫۲۸ گیگابایت است.`);
  }
  const target = modelUri();
  const directory = target.slice(0, target.lastIndexOf("/") + 1);
  const temporary = `${target}.importing`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  await FileSystem.deleteAsync(temporary, { idempotent: true });
  try {
    await FileSystem.copyAsync({ from: sourceUri, to: temporary });
    const copied = await FileSystem.getInfoAsync(temporary);
    const copiedSize = copied.exists && "size" in copied ? copied.size ?? 0 : 0;
    if (copiedSize < OFFLINE_MODEL.minimumBytes || copiedSize !== sourceSize) {
      throw new Error("کپی فایل مدل کامل نشد؛ فضای خالی گوشی را بررسی و دوباره تلاش کنید.");
    }
    await FileSystem.deleteAsync(target, { idempotent: true });
    await FileSystem.moveAsync({ from: temporary, to: target });
    return target;
  } catch (error) {
    await FileSystem.deleteAsync(temporary, { idempotent: true });
    throw error;
  }
}

/** Downloads the 1.28 GB model only after an explicit user action. */
export async function downloadOfflineModel(
  onProgress?: (progress: number) => void,
): Promise<string> {
  if (downloadPromise) return downloadPromise;
  downloadPromise = (async () => {
    const uri = modelUri();
    const directory = uri.slice(0, uri.lastIndexOf("/") + 1);
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    const existing = await FileSystem.getInfoAsync(uri);
    if (existing.exists && "size" in existing && (existing.size ?? 0) >= OFFLINE_MODEL.minimumBytes) {
      onProgress?.(100);
      return uri;
    }
    if (existing.exists) await FileSystem.deleteAsync(uri, { idempotent: true });

    const task = FileSystem.createDownloadResumable(
      OFFLINE_MODEL.url,
      uri,
      { headers: { "User-Agent": "SADI-TRADER-AI/0.6.0" } },
      (progress) => {
        if (progress.totalBytesExpectedToWrite > 0) {
          onProgress?.(Math.min(100, Math.round(
            (progress.totalBytesWritten / progress.totalBytesExpectedToWrite) * 100,
          )));
        }
      },
    );
    try {
      const result = await task.downloadAsync();
      if (!result || result.status < 200 || result.status >= 300) {
        throw new Error(`دریافت مدل ناموفق بود؛ HTTP ${result?.status ?? "نامشخص"}`);
      }
      const info = await FileSystem.getInfoAsync(uri);
      const size = info.exists && "size" in info ? info.size ?? 0 : 0;
      if (size < OFFLINE_MODEL.minimumBytes) {
        await FileSystem.deleteAsync(uri, { idempotent: true });
        throw new Error("حجم فایل مدل کامل نیست؛ فایل ناقص حذف شد. دوباره دانلود کنید.");
      }
      onProgress?.(100);
      return uri;
    } catch (error) {
      const partial = await FileSystem.getInfoAsync(uri);
      if (partial.exists) await FileSystem.deleteAsync(uri, { idempotent: true });
      throw error;
    }
  })();
  try {
    return await downloadPromise;
  } finally {
    downloadPromise = null;
  }
}

/** Loads the model into RAM on demand; no model is loaded at app startup. */
export async function loadOfflineModel(
  onProgress?: (progress: number) => void,
): Promise<void> {
  if (modelContext) return;
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    const status = await getOfflineModelStatus();
    if (!status.downloaded) {
      throw new Error("ابتدا باید مدل آفلاین را با اجازه خودتان دانلود کنید.");
    }
    modelContext = await initLlama({
      model: modelUri(),
      n_ctx: 4096,
      n_batch: 256,
      n_threads: 4,
      n_gpu_layers: 0,
      use_mmap: true,
      use_mlock: false,
      ctx_shift: true,
    }, onProgress);
  })();
  try {
    await loadingPromise;
  } catch (error) {
    modelContext = null;
    throw error;
  } finally {
    loadingPromise = null;
  }
}

export async function askOfflineAssistant(
  question: string,
  evidence: AssistantEvidence,
  onToken?: (token: string) => void,
): Promise<string> {
  if (!modelContext) throw new Error("مدل آفلاین بارگذاری نشده است.");
  const messages = buildMarketAssistantMessages(question, evidence);
  const result = await modelContext.completion({
    messages,
    n_predict: 384,
    temperature: 0.2,
    top_p: 0.85,
    top_k: 30,
    penalty_repeat: 1.08,
    enable_thinking: false,
    reasoning_format: "none",
    jinja: true,
  }, (data) => onToken?.(data.token));
  return result.text.trim();
}

export async function unloadOfflineModel(): Promise<void> {
  if (!modelContext) return;
  const current = modelContext;
  modelContext = null;
  await current.release();
}
