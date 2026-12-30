import test from "node:test";
import assert from "node:assert/strict";
import { createProvider } from "../src/providers/registry.js";

const providers = [
  ["openai", "OPENAI_API_KEY", "https://api.openai.com/v1/chat/completions"],
  ["cheaper-inference", "CHEAPER_INFERENCE_API_KEY", "https://api.cheaperinference.com/v1/chat/completions"],
  ["freeai", "FREEAI_API_KEY", "https://www.freeai.com/api/v1/chat/completions"],
];

for (const [name, key, url] of providers) {
  test(`${name} uses only its own credentials for regular and streaming requests`, async () => {
    const originalEnv = process.env;
    const originalFetch = globalThis.fetch;
    const requests = [];
    try {
      process.env = Object.fromEntries(providers.map(([id, env]) => [env, id]));
      globalThis.fetch = async (endpoint, options) => {
        const body = JSON.parse(options.body);
        requests.push({ endpoint, options, body });
        if (body.stream) {
          return new Response('data: {"choices":[{"delta":{"content":"chunk"}}]}\n\ndata: [DONE]\n\n');
        }
        return new Response('{"choices":[{"message":{"content":"reply"}}]}');
      };

      const client = createProvider(name, { model: "custom", host: "https://example.org" });
      const prompt = { system: "system", user: "diff" };
      delete process.env[key];
      await assert.rejects(client.generate(prompt), new RegExp(key));
      await assert.rejects(client.stream(prompt), new RegExp(key));
      assert.equal(requests.length, 0);

      process.env[key] = name;
      assert.equal(await client.generate(prompt), "reply");
      const tokens = [];
      assert.equal(await client.stream({ ...prompt, onToken: (t) => tokens.push(t) }), "chunk");
      assert.deepEqual(tokens, ["chunk"]);
      assert.deepEqual(requests.map(({ body }) => body.stream), [undefined, true]);
      for (const { endpoint, options, body } of requests) {
        assert.equal(endpoint, url);
        assert.equal(options.method, "POST");
        assert.equal(options.redirect, name === "openai" ? "follow" : "error");
        assert.equal(options.headers.authorization, `Bearer ${name}`);
        assert.equal(body.model, "custom");
        assert.equal(body.temperature, name === "openai" ? 0.2 : undefined);
        assert.equal(body.max_tokens, name === "freeai" ? 2048 : 512);
        assert.deepEqual(body.messages, [
          { role: "system", content: "system" },
          { role: "user", content: "diff" },
        ]);
      }

      globalThis.fetch = async () => new Response("error details", { status: 401 });
      await assert.rejects(client.generate(prompt), (error) => {
        assert.match(error.message, /API error: 401/);
        assert.equal(error.message.includes("error details"), name === "openai");
        return true;
      });
    } finally {
      process.env = originalEnv;
      globalThis.fetch = originalFetch;
    }
  });
}

for (const [name, key] of providers.slice(1)) {
  test(`${name} rejects partial replies without exposing upstream error text`, async (t) => {
    const client = createProvider(name, { model: "custom" });
    const prompt = { system: "system", user: "diff", onToken() {} };
    const saved = process.env[key];
    process.env[key] = "fixture";
    t.after(() => {
      if (saved === undefined) delete process.env[key];
      else process.env[key] = saved;
    });
    const partial = 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n';
    let body;
    t.mock.method(globalThis, "fetch", async () => new Response(body));
    for (const failure of [
      '{"error":{"message":"private details"}}',
      '{"choices":[{"finish_reason":"length","message":{"content":"partial"}}]}',
      '{"choices":[{"finish_reason":"content_filter"}]}',
    ]) {
      body = failure;
      const safeError = (e) => /API error/.test(e.message) && !e.message.includes("private details");
      await assert.rejects(client.generate(prompt), safeError);
      body = partial + `data: ${failure}\n\ndata: [DONE]\n\n`;
      await assert.rejects(client.stream(prompt), safeError);
    }
    body = "private details";
    await assert.rejects(client.generate(prompt), /invalid response/);
    body = partial + "data: {broken\n\ndata: [DONE]\n\n";
    await assert.rejects(client.stream(prompt), /invalid stream/);
    body = partial;
    await assert.rejects(client.stream(prompt), /incomplete stream/);
    body = partial + 'data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: {"choices":[]}\n\n';
    assert.equal(await client.stream(prompt), "partial");
    body = partial + 'data: [DONE]\n\ndata: {"error":"ignored"}\n\n';
    assert.equal(await client.stream(prompt), "partial");
  });
}
