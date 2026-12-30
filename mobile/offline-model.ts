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

export const OFFLINE_INFERENCE_TIMEOUT_MS = 180_000;

export type OfflineInferenceDiagnostics = {
  status: "not_run" | "running" | "success" | "empty_output" | "error";
  startedAt: string | null;
  elapsedMs: number | null;
  promptChars: number;
  callbackTokenCount: number;
  promptTokenCount: number | null;
  generatedTokenCount: number | null;
  tokensPerSecond: number | null;
  resultTextChars: number;
  resultContentChars: number;
  contextFull: boolean | null;
  interrupted: boolean | null;
  stoppedEos: boolean | null;
  stoppedLimit: number | null;
  error: string | null;
};

let lastInferenceDiagnostics: OfflineInferenceDiagnostics = {
  status: "not_run", startedAt: null, elapsedMs: null, promptChars: 0,
  callbackTokenCount: 0, promptTokenCount: null, generatedTokenCount: null,
  tokensPerSecond: null, resultTextChars: 0, resultContentChars: 0,
  contextFull: null, interrupted: null,
  stoppedEos: null, stoppedLimit: null, error: null,
};

export function getOfflineInferenceDiagnostics(): OfflineInferenceDiagnostics {
  return { ...lastInferenceDiagnostics };
}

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
let inferenceInProgress = false;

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

/** Loads the already-downloaded model into RAM. App startup invokes this automatically. */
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
  if (inferenceInProgress) throw new Error("یک درخواست تحلیل آفلاین دیگر در حال اجراست؛ پس از پایان آن دوباره تلاش کنید.");

  inferenceInProgress = true;
  const context = modelContext;
  const messages = buildMarketAssistantMessages(question, evidence);
  const promptChars = messages.reduce((total, message) => total + message.content.length, 0);
  const started = Date.now();
  let callbackTokenCount = 0;
  let streamedText = "";
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  lastInferenceDiagnostics = {
    status: "running", startedAt: new Date(started).toISOString(), elapsedMs: null,
    promptChars, callbackTokenCount: 0, promptTokenCount: null, generatedTokenCount: null,
    tokensPerSecond: null, resultTextChars: 0, resultContentChars: 0,
    contextFull: null, interrupted: null, stoppedEos: null, stoppedLimit: null, error: null,
  };

  try {
    // Preflight the evidence payload before generation. Never silently truncate financial evidence.
    const tokenizedPrompt = await context.tokenize(
      messages.map((message) => "<" + message.role + ">\n" + message.content).join("\n"),
    );
    const promptTokenCount = tokenizedPrompt.tokens.length;
    const MAX_SAFE_PROMPT_TOKENS = 2800;
    lastInferenceDiagnostics = { ...lastInferenceDiagnostics, promptTokenCount };
    if (promptTokenCount > MAX_SAFE_PROMPT_TOKENS) {
      throw new Error(
        "حجم شواهد ورودی زیاد است (" + promptTokenCount + " توکن تخمینی؛ سقف امن " + MAX_SAFE_PROMPT_TOKENS + "). برای جلوگیری از حذف یا فشرده‌سازی خطرناک داده‌های مالی، تحلیل اجرا نشد. گزارش را برای تعداد کمتری نماد یا بازه کوتاه‌تری بسازید.",
      );
    }

    const completionPromise = context.completion({
      messages, n_predict: 512, temperature: 0.2, top_p: 0.85, top_k: 30,
      penalty_repeat: 1.08, enable_thinking: false,
      chat_template_kwargs: { enable_thinking: false }, reasoning_format: "none",
      force_pure_content: true, jinja: true,
    }, (data) => {
      const token = typeof data.token === "string" ? data.token : "";
      if (token) { callbackTokenCount += 1; streamedText += token; onToken?.(token); }
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(async () => {
        try {
          await context.stopCompletion();
        } catch {
          // Keep the timeout as the primary diagnostic if native stop also fails.
        }
        reject(new Error("تحلیل آفلاین پس از ۱۸۰ ثانیه متوقف شد. گزارش محاسباتی و داده‌های اصلی حفظ شده‌اند؛ ورودی را کوتاه‌تر کنید یا دوباره تلاش کنید."));
      }, OFFLINE_INFERENCE_TIMEOUT_MS);
    });
    const result = await Promise.race([completionPromise, timeoutPromise]);
    const answer = (result.text || streamedText).trim();
    const elapsedMs = Date.now() - started;
    const generatedTokenCount = Number.isFinite(result.timings?.predicted_n)
      ? result.timings.predicted_n
      : null;
    const measuredTokensPerSecond = Number.isFinite(result.timings?.predicted_per_second)
      ? result.timings.predicted_per_second
      : null;
    lastInferenceDiagnostics = {
      status: answer ? "success" : "empty_output",
      startedAt: new Date(started).toISOString(), elapsedMs, promptChars,
      callbackTokenCount,
      promptTokenCount: Number.isFinite(result.timings?.prompt_n)
        ? result.timings.prompt_n
        : promptTokenCount,
      generatedTokenCount,
      tokensPerSecond: measuredTokensPerSecond !== null
        ? Number(measuredTokensPerSecond.toFixed(2))
        : generatedTokenCount !== null && elapsedMs > 0
          ? Number((generatedTokenCount / (elapsedMs / 1000)).toFixed(2))
          : null,
      resultTextChars: result.text?.length ?? 0, resultContentChars: 0,
      contextFull: result.context_full, interrupted: result.interrupted,
      stoppedEos: null, stoppedLimit: null,
      error: answer ? null : "موتور completion اجرا شد اما text/callback خروجی قابل‌نمایش نداشت.",
    };
    if (!answer) {
      throw new Error("استنتاج اجرا شد اما پاسخ خالی بود؛ callback=" + callbackTokenCount + "، tokens_predicted=" + (generatedTokenCount ?? "نامشخص") + "، context_full=" + result.context_full + "، interrupted=" + result.interrupted + ".");
    }
    return answer;
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطای نامشخص در موتور llama.cpp.";
    lastInferenceDiagnostics = {
      ...lastInferenceDiagnostics, status: "error", elapsedMs: Date.now() - started,
      callbackTokenCount, error: message,
    };
    throw error;
  } finally {
    if (timeoutHandle !== null) clearTimeout(timeoutHandle);
    inferenceInProgress = false;
  }
}
export async function unloadOfflineModel(): Promise<void> {
  if (inferenceInProgress) {
    throw new Error("تا پایان تحلیل جاری نمی‌توان حافظه مدل را آزاد کرد.");
  }
  if (!modelContext) return;
  const current = modelContext;
  modelContext = null;
  await current.release();
}
