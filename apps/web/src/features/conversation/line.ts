import { z } from "zod";
import {
  callOutput,
  enoughToday,
  type Turn,
} from "../../../../../packages/contracts/src";
import { privateRequest } from "../../lib/client";
import microphone from "./microphone.js?url&no-inline";
// One call. The phone talks to ElevenLabs through a link the server asked for, so no key is here.
// However a call finishes, the microphone goes off first.
export type Over = "ended" | "failed" | "microphone" | "enough";
interface Listener {
  open(): void;
  said(turn: Turn): void;
  over(why: Over): void;
}
const message = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("conversation_initiation_metadata"),
    conversation_initiation_metadata_event: z.object({
      agent_output_audio_format: z.literal("pcm_16000"),
      user_input_audio_format: z.literal("pcm_16000"),
    }),
  }),
  z.object({
    type: z.literal("audio"),
    audio_event: z.object({ audio_base_64: z.string() }),
  }),
  z.object({
    type: z.literal("user_transcript"),
    user_transcription_event: z.object({ user_transcript: z.string() }),
  }),
  z.object({
    type: z.literal("agent_response"),
    agent_response_event: z.object({ agent_response: z.string() }),
  }),
  z.object({ type: z.literal("interruption") }),
  z.object({
    type: z.literal("ping"),
    ping_event: z.object({ event_id: z.number() }),
  }),
]);

// How long a call may take to begin. The microphone is already on, so it can't be left waiting.
const beginWithin = 20_000;

// Press Start talking, then this. It gives back what hangs up.
export function startCall(personId: string, listener: Listener) {
  // A phone only lets sound play if it starts while the button is being pressed.
  const context = new AudioContext();
  void context.resume();
  const playing = new Set<AudioBufferSourceNode>();
  let sound: MediaStream | undefined;
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let longest = 0;
  let next = 0;
  let done = false;

  function hangUp() {
    if (done) return;
    done = true;
    sound?.getTracks().forEach((track) => track.stop());
    clearTimeout(timer);
    window.removeEventListener("pagehide", closing);
    quiet();
    socket?.close();
    void context.close();
  }
  function over(why: Over) {
    if (done) return;
    hangUp();
    listener.over(why);
  }
  const closing = () => over("ended");
  function quiet() {
    playing.forEach((source) => source.stop());
    playing.clear();
    next = 0;
  }
  function play(base64: string) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    if (bytes.length < 2) return;
    const view = new DataView(bytes.buffer);
    const buffer = context.createBuffer(1, bytes.length >> 1, 16000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++)
      channel[i] = view.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => playing.delete(source);
    playing.add(source);
    next = Math.max(context.currentTime + 0.03, next);
    source.start(next);
    next += buffer.duration;
  }
  function listen(stream: MediaStream, line: WebSocket) {
    const heard = new AudioWorkletNode(context, "microphone");
    heard.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (line.readyState === WebSocket.OPEN)
        line.send(
          JSON.stringify({
            user_audio_chunk: btoa(
              String.fromCharCode(...new Uint8Array(data)),
            ),
          }),
        );
    };
    context.createMediaStreamSource(stream).connect(heard);
  }
  function receive(line: WebSocket, stream: MediaStream, data: unknown) {
    if (done) return;
    const event = message.safeParse(JSON.parse(String(data))).data;
    switch (event?.type) {
      case "conversation_initiation_metadata":
        listen(stream, line);
        clearTimeout(timer);
        timer = setTimeout(() => over("ended"), longest);
        return listener.open();
      case "audio":
        return play(event.audio_event.audio_base_64);
      case "interruption":
        return quiet();
      case "ping":
        return line.send(
          JSON.stringify({ type: "pong", event_id: event.ping_event.event_id }),
        );
      case "user_transcript":
        return listener.said({
          who: "me",
          text: event.user_transcription_event.user_transcript.trim(),
        });
      case "agent_response":
        return listener.said({
          who: "them",
          text: event.agent_response_event.agent_response.trim(),
        });
    }
  }
  async function connect() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      return over("microphone");
    }
    sound = stream;
    // They left while the phone was asking.
    if (done) return stream.getTracks().forEach((track) => track.stop());
    timer = setTimeout(() => over("failed"), beginWithin);
    for (const track of stream.getAudioTracks())
      track.onended = () => over("microphone");
    const answer = await privateRequest("/conversation/call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personId, agreed: true }),
    });
    const { signedUrl, maxSeconds } = callOutput.parse(await answer.json());
    await context.audioWorklet.addModule(microphone);
    if (done) return;
    const line = new WebSocket(signedUrl);
    socket = line;
    longest = maxSeconds * 1000;
    line.onopen = () =>
      line.send(
        JSON.stringify({ type: "conversation_initiation_client_data" }),
      );
    line.onmessage = ({ data }) => {
      try {
        receive(line, stream, data);
      } catch {
        over("failed");
      }
    };
    line.onclose = ({ code }) => over(code === 1000 ? "ended" : "failed");
  }
  window.addEventListener("pagehide", closing);
  connect().catch((error: unknown) =>
    over(
      error instanceof Error && error.message === enoughToday
        ? "enough"
        : "failed",
    ),
  );
  return hangUp;
}
