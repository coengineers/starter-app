// Makes or updates one talking agent in ElevenLabs for each made-up person, with recording off and
// nothing kept. If anything goes wrong the app is still built, without the call.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

// The same words the typed conversation gives the AI. Cloudflare's Node can't be counted on to read
// TypeScript, so it is turned into plain JavaScript here.
const words = new URL(
  "../../apps/api/src/modules/conversation/domain/person.ts",
  import.meta.url,
);
const readWords = () =>
  import(
    "data:text/javascript," +
      encodeURIComponent(
        ts.transpile(readFileSync(words, "utf8"), {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        }),
      )
  );

const address = "https://api.elevenlabs.io/v1/convai/agents";

const settings = (name, person, prompt) => ({
  name,
  conversation_config: {
    agent: {
      // The learner speaks first.
      first_message: "",
      language: "en",
      prompt: { prompt },
    },
    asr: { user_input_audio_format: "pcm_16000" },
    tts: {
      agent_output_audio_format: "pcm_16000",
      ...(person.voice && { voice_id: person.voice }),
    },
    conversation: {
      max_duration_seconds: 300,
      client_events: [
        "conversation_initiation_metadata",
        "audio",
        "user_transcript",
        "agent_response",
        "interruption",
        "ping",
      ],
    },
  },
  platform_settings: {
    // Only a link from the app's server can start a call.
    auth: { enable_auth: true },
    privacy: {
      record_voice: false,
      retention_days: 0,
      delete_audio: true,
      delete_transcript_and_pii: true,
    },
    // Thirty calls a day at most, whoever makes them, so nobody can run up a bill.
    call_limits: { daily_limit: 30, bursting_enabled: false },
  },
});
const keepsNothing = ({ platform_settings: has }) =>
  has?.privacy?.record_voice === false &&
  has.privacy.retention_days === 0 &&
  has.auth?.enable_auth === true;

export async function makeAgents({ root, app, change, key, say }) {
  if (!key) return {};
  async function ask(path, method = "GET", body) {
    const response = await fetch(address + path, {
      method,
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 401 || response.status === 403)
      throw new Error("refused");
    if (!response.ok) throw new Error("no answer");
    return response.json();
  }
  try {
    const { shown, people } = JSON.parse(
      readFileSync(join(root, "conversation/people.json"), "utf8"),
    );
    if (!shown) return {};
    const { instructions } = await readWords();
    const agents = {};
    for (const person of people) {
      // A change has its own, so trying one never changes who answers at the main address.
      const name = `${app}: ${person.id}${change ? " (a change)" : ""}`;
      const made = settings(name, person, instructions(person, "spoken"));
      const search = new URLSearchParams({ search: name, page_size: "100" });
      const found = (await ask("?" + search)).agents.find(
        (agent) => agent.name === name,
      );
      const id =
        found?.agent_id ?? (await ask("/create", "POST", made)).agent_id;
      if (found) await ask("/" + id, "PATCH", made);
      // Read back, so a setting ElevenLabs didn't take can't pass unseen.
      if (!keepsNothing(await ask("/" + id))) throw new Error("keeps");
      agents[person.id] = id;
    }
    say("Talking out loud is ready. Recording is off, and nothing is kept.");
    return agents;
  } catch (error) {
    say(
      {
        refused:
          "ElevenLabs refused ELEVENLABS_API_KEY, so talking out loud is off. Everything else works.",
        keeps:
          "ElevenLabs didn't turn recording off, so talking out loud is off. Everything else works.",
      }[error.message] ??
        "ElevenLabs didn't answer, so talking out loud is off. Everything else works. Press Retry build to try again.",
    );
    return {};
  }
}
