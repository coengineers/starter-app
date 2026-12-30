import { signOut } from "../../lib/client";
import { config } from "../../lib/config";
import { AskForHelp } from "../conversation/Stop";
import { Membership } from "../payments/Membership";
export function Shut() {
  return (
    <main className="startup">
      <h1>This app is closed for now.</h1>
      <p>Ask the person who runs it.</p>
      {config.payments && <Membership shut />}
      <div className="talk-buttons">
        {config.conversation && <AskForHelp />}
        <button className="secondary" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </main>
  );
}
