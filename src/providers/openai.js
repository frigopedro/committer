import { BaseProvider } from "./base.js";
import { COMMIT_TYPES } from "../constants.js";

export class OpenAIProvider extends BaseProvider {
    get name() {
        return "openai";
    }

    get supportsStreaming() {
        return true;
    }

    buildSystemPrompt() {
        return "You are a senior developer assistant that writes clear, conventional commit messages.";
    }

  buildPrompt(diff, { truncated, appendText, customInstructions }) {
    const types = COMMIT_TYPES.join(", ");
    if (customInstructions) {
      return this.buildCustomPrompt(customInstructions, { diff, truncated, appendText });
    }
    return [
      "Write a professional git commit message from this diff.",
      "Return only the commit message.",
      "No preface, no commentary, no markdown.",
      "",
      "Format:",
      "<type>(optional-scope)!: <description>",
      "",
      "<body paragraph>",
      "",
      `Allowed types: ${types}.`,
      "Use conventional commits.",
      "Use imperative mood.",
      "Use lower-case description.",
      "No trailing period in the subject.",
      "Subject under 72 characters.",
      "Body required, 2 to 4 sentences.",
      "No footer.",
      appendText?.trim() || "",
      truncated ? "The diff is truncated. Only describe visible changes." : "",
      "",
      `<diff>\n${diff}\n</diff>`,
    ]
      .filter(Boolean)
      .join("\n");
  }

    get api() {
        return {
            label: "OpenAI",
            keyEnv: "OPENAI_API_KEY",
            url: "https://api.openai.com/v1/chat/completions",
            temperature: 0.2,
            redirect: "follow",
            includeErrorDetails: true,
        };
    }

    async request({ system, user }, stream = false) {
        const { label, keyEnv, url, temperature, maxTokens = 512, redirect = "error", includeErrorDetails } = this.api;
        const apiKey = process.env[keyEnv]?.trim();
        if (!apiKey) {
            throw new Error(`Missing ${keyEnv} for ${label} provider.`);
        }

        const response = await fetch(url, {
            method: "POST",
            redirect,
            headers: {
                "content-type": "application/json",
                authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: this.model,
                temperature,
                max_tokens: maxTokens,
                ...(stream && { stream: true }),
                messages: [
                    { role: "system", content: system },
                    { role: "user", content: user },
                ],
            }),
        });

        if (!response.ok) {
            const detail = includeErrorDetails ? ` ${(await response.text()).slice(0, 200)}` : "";
            throw new Error(`${label} API error: ${response.status}${detail}`);
        }

        return response;
    }

    // A gateway can report an error or hit its output limit after HTTP 200.
    readChoice(payload) {
        const choice = payload?.choices?.[0];
        const reason = choice?.finish_reason;
        if (this.api.strictResponse && (payload?.error || (reason && reason !== "stop"))) {
            throw new Error(`${this.api.label} API error: incomplete reply.`);
        }
        return choice;
    }

    async generate({ system, user }) {
        const response = await this.request({ system, user });
        const data = await response.json().catch((error) => {
            if (!this.api.strictResponse) throw error;
            throw new Error(`${this.api.label} API error: invalid response.`);
        });
        return this.readChoice(data)?.message?.content ?? "";
    }

    async stream({ system, user, onToken }) {
        const response = await this.request({ system, user }, true);
        if (!response.body) {
            throw new Error(`${this.api.label} API error: missing response body.`);
        }

        const decoder = new TextDecoder();
        let buffer = "";
        let full = "";
        let stopped = false;

        for await (const chunk of response.body) {
            buffer += decoder.decode(chunk, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const data = trimmed.slice(5).trim();
                if (!data) continue;
                if (data === "[DONE]") return full;

                let payload;
                try {
                    payload = JSON.parse(data);
                } catch {
                    if (this.api.strictResponse) {
                        throw new Error(`${this.api.label} API error: invalid stream.`);
                    }
                    continue;
                }
                const choice = this.readChoice(payload);
                if (choice?.finish_reason === "stop") stopped = true;
                const content = choice?.delta?.content;
                if (content) {
                    full += content;
                    onToken(content);
                }
            }
        }

        if (this.api.strictResponse && !stopped) {
            throw new Error(`${this.api.label} API error: incomplete stream.`);
        }
        return full;
    }

    static async listModels() {
        return [];
    }
}
