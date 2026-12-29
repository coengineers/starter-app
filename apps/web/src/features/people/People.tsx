import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { DoorClosed, DoorOpen, UserPlus } from "lucide-react";
import {
  peopleOutput,
  removedOutput,
} from "../../../../../packages/contracts/src";
import { privateRequest } from "../../lib/client";
import { useMe } from "../../lib/me";
import { NotFound } from "../../ui/NotFound";
import { Notice, PageHeading } from "../../ui/primitives";
const standing = {
  invited: "Invited",
  ended: "Invited. Their link has run out.",
  in: "In",
};
const stillThere = {
  records:
    "They can't sign in any more, but some of what they saved is still here. Ask your assistant to remove it.",
  account:
    "Their link won't work now. They already had an account before you sent it, and it's still there. You can delete it in Supabase.",
};
const send = (method: string, path: string, body?: object) =>
  privateRequest("/people" + path, {
    method,
    ...(body && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
async function makeLink(email: string) {
  const answer = await (await send("POST", "", { email })).json();
  return z.object({ link: z.url() }).parse(answer).link;
}
// Safari lets a page copy only while the button is being pressed, so it is handed a promise.
async function copy(link: Promise<string>) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": link.then(
          (text) => new Blob([text], { type: "text/plain" }),
        ),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}
// Only a coach's live app has a door, and only the person who runs it sees this page.
export function People() {
  const { data, isPending } = useMe();
  if (isPending) return <p role="status">Opening your app…</p>;
  return data && !(data.owner && data.door !== null) ? (
    <NotFound />
  ) : (
    <TheirPeople />
  );
}
function TheirPeople() {
  const qc = useQueryClient();
  const me = useMe();
  const open = me.data?.door === true;
  const people = useQuery({
    queryKey: ["people"],
    queryFn: async () =>
      peopleOutput.parse(await (await send("GET", "")).json()),
  });
  const door = useMutation({
    mutationFn: (open: boolean) => send("PUT", "/door", { open }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
  const [made, setMade] = useState<{
    email: string;
    link: string;
    copied: boolean;
  } | null>(null);
  const invite = useMutation({
    mutationFn: async (email: string) => {
      const link = makeLink(email);
      const copied = await copy(link);
      return { email, link: await link, copied };
    },
    onMutate: () => setMade(null),
    onSuccess: (result) => {
      setMade(result);
      return qc.invalidateQueries({ queryKey: ["people"] });
    },
  });
  const [leaving, setLeaving] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: async (id: string) =>
      removedOutput.parse(await (await send("DELETE", "/" + id)).json()).left,
    onSuccess: () => {
      setLeaving(null);
      setMade(null);
      return qc.invalidateQueries({ queryKey: ["people"] });
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    invite.mutate(String(new FormData(form).get("email")), {
      onSuccess: () => form.reset(),
    });
  }
  return (
    <>
      <PageHeading eyebrow="ONLY YOU SEE THIS" title="People">
        Choose who gets in, and when.
      </PageHeading>
      <section className="panel people-panel">
        <div className="panel-heading">
          {open ? <DoorOpen size={21} /> : <DoorClosed size={21} />}
          <h2>{open ? "The door is open" : "The door is shut"}</h2>
        </div>
        <p>
          {open
            ? "Everyone in the list below who has joined can use the app."
            : "Only you can use the app."}
        </p>
        <button
          className={open ? "secondary" : "primary"}
          disabled={door.isPending || !me.data}
          onClick={() => door.mutate(!open)}
        >
          {open ? "Shut the door" : "Let people in"}
        </button>
        {door.isError && <Notice error>{door.error.message}</Notice>}
      </section>
      <section className="panel people-panel">
        <div className="panel-heading">
          <UserPlus size={21} />
          <h2>Invite someone</h2>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="invite-email">Their email address</label>
          <input id="invite-email" name="email" type="email" required />
          <div className="form-footer">
            <button className="primary" disabled={invite.isPending}>
              {invite.isPending ? "One moment…" : "Copy their link"}
            </button>
          </div>
        </form>
        <p className="field-hint">
          If someone forgets their password, make them a new link.
        </p>
        {invite.isError && <Notice error>{invite.error.message}</Notice>}
        {made && (
          <Notice>
            {made.copied ? "Copied. " : "Copy this link. "}
            Send it to {made.email} yourself. It works once, for seven days.
            <code className="people-link">{made.link}</code>
          </Notice>
        )}
      </section>
      <section className="panel people-panel">
        <div className="files-toolbar">
          <h2>
            Your people{" "}
            <span className="count">{people.data?.length ?? 0}</span>
          </h2>
        </div>
        {people.isPending ? (
          <p role="status">Loading your people…</p>
        ) : people.isError ? (
          <Notice error>
            We cannot load your people right now.{" "}
            <button
              className="text-button"
              onClick={() => void people.refetch()}
            >
              Try again
            </button>
          </Notice>
        ) : people.data.length === 0 ? (
          <p>Nobody yet.</p>
        ) : (
          <ul className="file-list">
            {people.data.map((person) => (
              <li key={person.id} className="person">
                <div className="file-description">
                  <strong>{person.email}</strong>
                  <small>{standing[person.status]}</small>
                </div>
                {leaving === person.id ? (
                  <div className="person-leaving">
                    <p>
                      {person.status === "in"
                        ? "If their link made their account, it goes, with everything they saved."
                        : "Their link will stop working. If it made them an account, that goes too."}
                    </p>
                    <button
                      className="danger"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(person.id)}
                    >
                      {remove.isPending ? "Removing…" : "Yes, remove"}
                    </button>
                    <button
                      className="secondary"
                      disabled={remove.isPending}
                      onClick={() => setLeaving(null)}
                    >
                      Keep them
                    </button>
                  </div>
                ) : (
                  <button
                    className="secondary"
                    aria-label={"Remove " + person.email}
                    onClick={() => setLeaving(person.id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {remove.isError && <Notice error>{remove.error.message}</Notice>}
        {remove.data && <Notice error>{stillThere[remove.data]}</Notice>}
      </section>
    </>
  );
}
