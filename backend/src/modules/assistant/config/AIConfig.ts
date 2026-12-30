import { coreLog } from "../logging/coreLog";
// Gemini leads when its key is set; NVIDIA (Nemotron) is the default otherwise, and the fallback behind Gemini.
const aiProvider = (process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? "gemini" : "nvidia")).toLowerCase();

// This file is imported at server startup (well before any request exists),
// so it must never throw -- an installation with no AI provider configured
// at all (e.g. a fresh packaged install before the user has set anything
// up) still needs auth/library/launcher/etc. to work. Missing config is
// logged here and surfaced as a normal, catchable error only when an actual
// chat request tries to use the misconfigured provider (see OllamaClient /
// NvidiaNimClient), the same lazy-validation pattern used elsewhere
// (steamWebApiService.getApiKey(), atlasConnection.getAtlasConnection()).
// Whether AI_PROVIDER names a registered provider is checked where the provider is
// created (providers/ProviderRegistry.ts), since apps can register their own.
if (aiProvider === "ollama") {
  if (!process.env.OLLAMA_BASE_URL || !process.env.OLLAMA_MODEL) {
    coreLog.warn(
      "[AIConfig] OLLAMA_BASE_URL/OLLAMA_MODEL are not set -- AI chat will fail until they're configured.",
    );
  }
}

if (aiProvider === "gemini" && !process.env.GEMINI_API_KEY) {
  coreLog.warn("[AIConfig] GEMINI_API_KEY is not set -- the assistant falls back to NVIDIA until it is.");
}

if (aiProvider === "nvidia") {
  if (!process.env.NVIDIA_API_KEY || !process.env.NVIDIA_MODEL) {
    coreLog.warn(
      "[AIConfig] NVIDIA_API_KEY/NVIDIA_MODEL are not set -- AI chat will fail until they're configured.",
    );
  }
}

export const AIConfig = {
  aiProvider,

  geminiApiKey: process.env.GEMINI_API_KEY as string | undefined,
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite",
  geminiBaseUrl: process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta",
  /** A plan or an answer: Gemini answers in 1-4 s; past this, Nemotron takes over. */
  geminiTimeout: process.env.GEMINI_TIMEOUT ? parseInt(process.env.GEMINI_TIMEOUT, 10) : 15000,
  /** A web-grounded search runs several Google queries: it is given longer. */
  geminiSearchTimeout: process.env.GEMINI_SEARCH_TIMEOUT ? parseInt(process.env.GEMINI_SEARCH_TIMEOUT, 10) : 12000,

  ollamaBaseUrl: process.env.OLLAMA_BASE_URL as string,
  ollamaModel: process.env.OLLAMA_MODEL as string,
  ollamaTimeout: process.env.OLLAMA_TIMEOUT
    ? parseInt(process.env.OLLAMA_TIMEOUT, 10)
    : 90000,

  nvidiaApiKey: process.env.NVIDIA_API_KEY as string,
  nvidiaModel: process.env.NVIDIA_MODEL as string,
  nvidiaBaseUrl: process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1",
  // 30s: the packaged app has no .env, and a 60s default once left a tester waiting a full minute.
  nvidiaTimeout: process.env.NVIDIA_TIMEOUT
    ? parseInt(process.env.NVIDIA_TIMEOUT, 10)
    : 30000,
  /**
   * The plain-text answer call. There's already a short reply from the planner to fall back on,
   * so it isn't worth a long wait.
   */
  nvidiaAnswerTimeout: process.env.NVIDIA_ANSWER_TIMEOUT ? parseInt(process.env.NVIDIA_ANSWER_TIMEOUT, 10) : 20000,
  /** Tried in order when the main model is slow or failing (same key and endpoint). */
  nvidiaFallbackModels: (process.env.NVIDIA_FALLBACK_MODELS ?? "nvidia/nemotron-3-super-120b-a12b,openai/gpt-oss-20b")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean),
  /** How long the first model gets before the next one is tried (healthy replies take 1-5s). */
  nvidiaPrimaryTimeout: process.env.NVIDIA_PRIMARY_TIMEOUT ? parseInt(process.env.NVIDIA_PRIMARY_TIMEOUT, 10) : 6000,
};

/**
 * Whether the assistant chat (this module, NVIDIA/Ollama/mock) has what it needs to
 * answer -- distinct from modules/ai's aiConfigured(), which only looks at the separate
 * ai-service process (semantic search, summaries, translation -- also NVIDIA-backed as
 * of T-106/T-107, but configured independently, so either can be up while the other
 * isn't). Settings bundles "Assistant and book summaries" under one toggle, so its
 * availability notice needs both checks or it calls the assistant unset-up while it's
 * demonstrably answering (R5-09).
 */
export function isAssistantConfigured(): boolean {
  if (aiProvider === "gemini") return Boolean(process.env.GEMINI_API_KEY || process.env.NVIDIA_API_KEY);
  if (aiProvider === "nvidia") return Boolean(process.env.NVIDIA_API_KEY);
  if (aiProvider === "ollama") return Boolean(process.env.OLLAMA_BASE_URL && process.env.OLLAMA_MODEL);
  return aiProvider === "mock";
}

export default AIConfig;
