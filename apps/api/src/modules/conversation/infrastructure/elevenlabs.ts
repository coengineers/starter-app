import { z } from "zod";
const answer = z.object({ signed_url: z.string().startsWith("wss://") });
// A link to one call. It opens that call and nothing else, so the key never leaves the server.
export async function linkToACall(key: string, agent: string) {
  const response = await fetch(
    "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?include_conversation_id=true&agent_id=" +
      encodeURIComponent(agent),
    { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(8000) },
  );
  if (!response.ok) throw new Error("DEPENDENCY_UNAVAILABLE");
  return answer.parse(await response.json()).signed_url;
}
