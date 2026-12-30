import { OpenAIProvider } from "./openai.js";

export class FreeAIProvider extends OpenAIProvider {
    get name() {
        return "freeai";
    }

    get api() {
        return {
            label: "FreeAI",
            keyEnv: "FREEAI_API_KEY",
            strictResponse: true,
            url: "https://www.freeai.com/api/v1/chat/completions",
            // Auto-selected models may spend part of the output budget on reasoning.
            maxTokens: 2048,
        };
    }
}
