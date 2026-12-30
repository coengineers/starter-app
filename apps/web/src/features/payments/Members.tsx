import { useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { z } from "zod";
import offer from "../../../../../payments.json";
import { priceLabel } from "../../../../../packages/contracts/src";
import { brand } from "../../brand";
import { config } from "../../lib/config";
import { privateRequest } from "../../lib/client";
import { Notice, PageHeading } from "../../ui/primitives";
import { useMembership } from "./Membership";

// How they came back from Stripe's page: with its number, or by turning back.
const search = z.object({
  session_id: z.string().optional().catch(undefined),
  stopped: z.boolean().optional().catch(undefined),
});
export const membersSearch = (value: unknown) => search.parse(value);
const comeBack = z.object({
  state: z.enum(["open", "waiting", "unpaid", "closed"]),
});
const paidPart = z.object({ heading: z.string(), words: z.array(z.string()) });

export function Members() {
  const { session_id, stopped } = useSearch({ from: "/members" });
  if (!config.payments)
    return (
      <PageHeading eyebrow={brand.membersEyebrow} title={brand.membersHeading}>
        {brand.membersNotOpen}
      </PageHeading>
    );
  if (session_id) return <Checking pageId={session_id} />;
  return <PaidPart stopped={Boolean(stopped)} />;
}

// They have just been to Stripe. Ask the server what happened, and never say "locked" while it finds out.
function Checking({ pageId }: { pageId: string }) {
  const navigate = useNavigate();
  const { data, error } = useQuery({
    queryKey: ["back-from-stripe", pageId],
    queryFn: async () =>
      comeBack.parse(
        await (
          await privateRequest(
            "/payments/return?session_id=" + encodeURIComponent(pageId),
          )
        ).json(),
      ),
    refetchInterval: 3000,
  });
  // Not their page, or not a page at all. Any other trouble is worth asking about again.
  const notTheirs = error?.cause === 404 || error?.cause === 400;
  const known = notTheirs || (data && data.state !== "waiting");
  const unpaid = data?.state === "unpaid";
  useEffect(() => {
    if (known)
      void navigate({
        to: "/members",
        search: unpaid ? { stopped: true } : {},
        replace: true,
      });
  }, [known, unpaid, navigate]);
  return (
    <div role="status">
      <PageHeading eyebrow={brand.membersEyebrow} title="Checking with Stripe…">
        This can take a minute. You don’t need to pay again.
      </PageHeading>
    </div>
  );
}

function PaidPart({ stopped }: { stopped: boolean }) {
  const inside = useQuery({
    queryKey: ["members"],
    // Gives nothing when this person hasn't paid. The lock is on the server.
    queryFn: async () => {
      try {
        return paidPart.parse(await (await privateRequest("/members")).json());
      } catch (error) {
        if (error instanceof Error && error.cause === 403) return null;
        throw error;
      }
    },
    // Ask each time, and never show an old answer.
    staleTime: 0,
    gcTime: 0,
  });
  if (inside.isPending) return <p role="status">Opening…</p>;
  if (inside.isError)
    return (
      <div role="alert">
        <PageHeading
          eyebrow={brand.membersEyebrow}
          title="We can’t open this right now."
        >
          <button className="text-button" onClick={() => void inside.refetch()}>
            Try again
          </button>
        </PageHeading>
      </div>
    );
  if (!inside.data) return <Locked stopped={stopped} />;
  const [first, ...rest] = inside.data.words;
  return (
    <>
      <PageHeading eyebrow={brand.membersEyebrow} title={inside.data.heading}>
        {first}
      </PageHeading>
      <section className="panel">
        {rest.map((words) => (
          <p key={words}>{words}</p>
        ))}
      </section>
    </>
  );
}

function Locked({ stopped }: { stopped: boolean }) {
  const navigate = useNavigate();
  const pay = useMutation({
    mutationFn: async () => {
      const answer = await privateRequest("/payments/checkout", {
        method: "POST",
      });
      return z.object({ url: z.string().url() }).parse(await answer.json()).url;
    },
    onSuccess: async (url) => {
      // If they press Back on Stripe's page, this is where they land.
      await navigate({
        to: "/members",
        search: { stopped: true },
        replace: true,
      });
      location.assign(url);
    },
  });
  // A phone can bring this page back exactly as they left it.
  useEffect(() => {
    const back = () => pay.reset();
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, [pay.reset]);
  const busy = pay.isPending || pay.isSuccess;
  const membership = useMembership();
  const overdue = membership.data?.overdue;
  return (
    <>
      <PageHeading eyebrow={brand.membersEyebrow} title={brand.membersHeading}>
        {brand.membersDescription}
      </PageHeading>
      <section className="panel" aria-label="What members get">
        {overdue && (
          <Notice>
            Your last payment didn’t go through, so this part is closed.
          </Notice>
        )}
        {stopped && !busy && !overdue && !membership.isPending && (
          <Notice>
            You haven’t been charged. Try again when you’re ready.
          </Notice>
        )}
        <ul className="inside-list">
          {brand.membersInside.map((line) => (
            <li key={line}>
              <Check size={18} aria-hidden /> {line}
            </li>
          ))}
        </ul>
        <button
          className="primary"
          disabled={busy}
          onClick={() => pay.mutate()}
        >
          {busy
            ? "Opening Stripe…"
            : overdue
              ? "Pay it now"
              : priceLabel(offer)}
        </button>
        <p className="field-hint">You pay on Stripe’s own page.</p>
        {pay.isError && (
          <Notice error>
            {pay.error.cause === 502
              ? "Payments are busy. Try again in an hour. You haven’t been charged."
              : "Stripe’s page didn’t open. You haven’t been charged. Try again in a minute."}
          </Notice>
        )}
      </section>
    </>
  );
}
