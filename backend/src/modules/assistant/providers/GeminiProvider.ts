import { NvidiaNimProvider } from "./NvidiaNimProvider";
import geminiClient from "../clients/GeminiClient";
import nvidiaNimClient from "../clients/NvidiaNimClient";
import AIConfig from "../config/AIConfig";
import { coreLog } from "../logging/coreLog";

/** Gemini first; the NVIDIA (Nemotron) models take over when Gemini is slow, down, or out of allowance. */
export async function generateWithFallback(prompt: string, timeoutMs?: number): Promise<string> {
  return geminiThenNvidia(prompt, timeoutMs);
}

async function geminiThenNvidia(prompt: string, timeoutMs?: number): Promise<string> {
  const nvidiaReady = Boolean(AIConfig.nvidiaApiKey && AIConfig.nvidiaModel);
  if (geminiClient.isConfigured()) {
    try {
      return await geminiClient.generate(prompt, nvidiaReady ? Math.min(timeoutMs ?? AIConfig.geminiTimeout, AIConfig.geminiTimeout) : timeoutMs);
    } catch (error) {
      if (!nvidiaReady) throw error;
      coreLog.warn(`[GeminiProvider] Gemini failed (${error instanceof Error ? error.message : error}); using NVIDIA.`);
    }
  }
  return nvidiaNimClient.generate(prompt, timeoutMs);
}

/** Same prompts, parsing and tracing as the NVIDIA provider: only the model behind it differs. */
export class GeminiProvider extends NvidiaNimProvider {
  constructor() {
    super(geminiThenNvidia);
  }
}
