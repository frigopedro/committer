import { ClaudeProvider } from "./claude.js";
import { OpenAIProvider } from "./openai.js";
import { OllamaProvider } from "./ollama.js";
import { CheaperInferenceProvider } from "./cheaper-inference.js";
import { FreeAIProvider } from "./freeai.js";

const PROVIDERS = {
  claude: ClaudeProvider,
  openai: OpenAIProvider,
  ollama: OllamaProvider,
  "cheaper-inference": CheaperInferenceProvider,
  freeai: FreeAIProvider,
};

export function getProviderClass(name) {
  const key = (name ?? "").toLowerCase();
  return PROVIDERS[key];
}

export function createProvider(name, options) {
  const key = (name ?? "").toLowerCase();
  const Provider = PROVIDERS[key];
  if (!Provider) {
    throw new Error(`Unknown provider: ${name}`);
  }
  return new Provider(options);
}
