import { OpenAIProvider } from "./openai.js";

export class CheaperInferenceProvider extends OpenAIProvider {
    get name() {
        return "cheaper-inference";
    }

    get api() {
        return {
            label: "Cheaper Inference",
            keyEnv: "CHEAPER_INFERENCE_API_KEY",
            strictResponse: true,
            url: "https://api.cheaperinference.com/v1/chat/completions",
        };
    }
}
