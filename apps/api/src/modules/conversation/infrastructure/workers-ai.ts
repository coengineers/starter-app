import type { Answering } from "../application/service";
// Cloudflare's own AI. It needs no key.
const model = "@cf/google/gemma-4-26b-a4b-it";
export function workersAi(ai: Ai): Answering["ask"] {
  return async (instructions, turns) => {
    const answer = await ai.run(
      model,
      {
        messages: [
          { role: "system", content: instructions },
          ...turns.map(({ who, text }) =>
            who === "me"
              ? { role: "user" as const, content: text }
              : { role: "assistant" as const, content: text },
          ),
        ],
        max_completion_tokens: 200,
        temperature: 0.7,
        chat_template_kwargs: { enable_thinking: false },
      },
      { signal: AbortSignal.timeout(15000) },
    );
    return answer.choices[0]?.message.content ?? "";
  };
}
