import axios from "axios";
import AIConfig from "../config/AIConfig";
import { AIProviderUnavailableError, AIQuotaError, isUnreachable } from "../runtime/errors/AIProviderUnavailableError";
import { coreLog } from "../logging/coreLog";

/** Gemini's REST API (generateContent). One call, no streaming; the key goes in a header, never in the URL. */
export class GeminiClient {
  isConfigured(): boolean {
    return Boolean(AIConfig.geminiApiKey);
  }

  /** Plain text out (the planner's JSON or an answer), like NvidiaNimClient.generate. */
  async generate(prompt: string, timeoutMs: number = AIConfig.geminiTimeout): Promise<string> {
    return this.call(prompt, timeoutMs);
  }

  private async call(prompt: string, timeoutMs: number): Promise<string> {
    const apiKey = AIConfig.geminiApiKey;
    if (!apiKey) throw new AIProviderUnavailableError("Gemini is not configured: GEMINI_API_KEY is not set.");
    const model = AIConfig.geminiModel;
    const started = Date.now();
    try {
      const response = await axios.post(
        `${AIConfig.geminiBaseUrl}/models/${encodeURIComponent(model)}:generateContent`,
        {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 2048,
            // 2.5 Flash "thinks" before answering unless told not to, which costs seconds the planner cannot afford.
            thinkingConfig: { thinkingBudget: 0 },
          },
        },
        { headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" }, timeout: timeoutMs },
      );
      const candidate = response.data?.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .map((p: { text?: unknown }) => (typeof p.text === "string" ? p.text : ""))
        .join("")
        .trim();
      if (!text) {
        const why = candidate?.finishReason ?? response.data?.promptFeedback?.blockReason ?? "no text";
        throw new Error(`Gemini returned no text (${why}).`);
      }
      if (process.env.NODE_ENV !== "production") {
        coreLog.debug(`[GeminiClient] ${model} ${Date.now() - started}ms, ${text.length} chars`);
      }
      return text;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        if (error.code === "ECONNABORTED") throw new AIProviderUnavailableError("Gemini request timed out.", error);
        if (isUnreachable(error)) throw new AIProviderUnavailableError(`Gemini is unreachable (${error.code}).`, error);
        const status = error.response?.status;
        if (status === 401 || status === 403 || status === 400) {
          // 400 is also what a bad key returns ("API key not valid"), and a model name Google no longer serves.
          throw new AIProviderUnavailableError(`Gemini rejected the request (${status}): check GEMINI_API_KEY and GEMINI_MODEL.`, error);
        }
        if (status === 429) throw new AIQuotaError("The AI model has used its allowance for now. Try again in a little while.", error);
        if (status) throw new Error(`Gemini returned HTTP ${status}.`);
        throw new Error(`Failed to communicate with Gemini: ${error.message}`);
      }
      throw error;
    }
  }
}

export default new GeminiClient();
