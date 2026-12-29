import { useState } from "react";
import { config } from "../../lib/config";
// On a live app the reader may be a member, who has no Supabase to open.
const words =
  config.stage === "live"
    ? [
        "This app isn't answering just now.",
        "Wait two minutes, then try again.",
      ]
    : [
        "Your practice database may be asleep.",
        "Open Supabase, choose your project and press Resume project. Wait two minutes.",
      ];
export function Asleep({ retry }: { retry: () => Promise<boolean> }) {
  const [pending, setPending] = useState(false);
  return (
    <main className="startup">
      <h1>{words[0]}</h1>
      <p role="status">{words[1]}</p>
      <button
        className="primary"
        disabled={pending}
        onClick={() => {
          setPending(true);
          void retry().finally(() => setPending(false));
        }}
      >
        {pending ? "One moment…" : "Try again"}
      </button>
    </main>
  );
}
