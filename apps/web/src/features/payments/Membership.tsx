import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import offer from "../../../../../payments.json";
import {
  membershipOutput,
  priceLabel,
  type Membership as View,
} from "../../../../../packages/contracts/src";
import { privateRequest } from "../../lib/client";
import { Notice } from "../../ui/primitives";

const read = async (path: string, method = "GET") =>
  membershipOutput.parse(
    await (await privateRequest("/payments/" + path, { method })).json(),
  );
const onDate = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const straightAway = offer.stopping === "straight away";

function words({ status, periodEnd, stops, price, overdue }: View) {
  const paying = price ? `You pay ${priceLabel(price)}. ` : "";
  if (overdue)
    return "Your last payment didn’t go through, so the members’ part is closed. Stripe may try your card again.";
  if (status === "ended") return "You’re not a member at the moment.";
  if (!periodEnd)
    return `${price ? `You paid ${priceLabel(price)} once. ` : ""}It has no end date, and nothing more will be taken.`;
  if (stops)
    return `You’ve stopped. It stays open until ${onDate(periodEnd)}, and nothing more will be taken.`;
  return `${paying}Your next payment is on ${onDate(periodEnd)}.`;
}

export const useMembership = () =>
  useQuery({
    queryKey: ["membership"],
    queryFn: () => read("membership"),
  });

// In My account: what they pay, when it runs to, and how to stop. It is on the closed screen too,
// where there is nothing to buy.
export function Membership({ shut = false }) {
  const queries = useQueryClient();
  const membership = useMembership();
  const [asking, setAsking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (asking && element) {
      element.showModal();
      return () => element.close();
    }
  }, [asking]);
  const stop = useMutation({
    mutationFn: () => read("stop", "POST"),
    onSuccess: (now) => {
      queries.setQueryData(["membership"], now);
      setAsking(false);
    },
  });
  const now = membership.data;
  const canStop =
    now &&
    (now.overdue || (now.status === "active" && now.periodEnd && !now.stops));
  return (
    <section className="panel password-panel">
      <div className="panel-heading">
        <Lock size={21} />
        <h2>Your membership</h2>
      </div>
      {membership.isPending && <p role="status">Checking…</p>}
      {membership.isError && (
        <Notice error>
          We could not check your membership.{" "}
          <button
            className="text-button"
            onClick={() => void membership.refetch()}
          >
            Try again
          </button>
        </Notice>
      )}
      {now && <p>{words(now)}</p>}
      {now?.status === "ended" && !shut && (
        <Link className="secondary" to="/members">
          See what members get
        </Link>
      )}
      {canStop && (
        <button className="secondary" onClick={() => setAsking(true)}>
          Stop my membership
        </button>
      )}
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby="stop-heading"
        onCancel={() => setAsking(false)}
      >
        <h2 id="stop-heading">Stop your membership?</h2>
        <p>
          Nothing more will be taken.{" "}
          {now?.overdue
            ? "Stripe won’t try your card again."
            : straightAway
              ? "The members’ part closes today."
              : now?.periodEnd &&
                `The members’ part stays open until ${onDate(now.periodEnd)}.`}
        </p>
        {stop.isError && (
          <Notice error>
            It hasn’t stopped. Try again in a minute. If it still fails, tell
            the person who runs this app.
          </Notice>
        )}
        <div className="modal-actions">
          <button className="secondary" onClick={() => setAsking(false)}>
            Keep it
          </button>
          <button
            className="danger"
            disabled={stop.isPending}
            onClick={() => stop.mutate()}
          >
            {stop.isPending ? "Stopping…" : "Stop it"}
          </button>
        </div>
      </dialog>
    </section>
  );
}
