import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { practiceRow } from "../../../../../packages/contracts/src";
import { privateRequest } from "../../lib/client";
import { Notice, PageHeading } from "../../ui/primitives";
import { useMadeUpPeople } from "./people";
const day = (date: string) =>
  new Date(date + "T12:00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  });
// The server decides who sees this. Anybody else gets its refusal and no rows.
export function Count() {
  const rows = useQuery({
    queryKey: ["practice-count"],
    queryFn: async () =>
      practiceRow
        .array()
        .parse(await (await privateRequest("/conversation/count")).json()),
    retry: false,
    staleTime: 0,
  });
  const people = useMadeUpPeople().data;
  const nameOf = (id: string) =>
    people?.find((p) => p.id === id)?.name ?? "No longer here";
  if (rows.isPending) return <p role="status">One moment…</p>;
  if (rows.isError)
    return (
      <>
        <h1>Practices</h1>
        <Notice error>{rows.error.message}</Notice>
      </>
    );
  const minutes = rows.data.reduce((sum, row) => sum + row.minutes, 0);
  return (
    <>
      <PageHeading eyebrow="ONLY YOU SEE THIS" title="Practices">
        {rows.data.length
          ? `${rows.data.length === 1000 ? "The newest 1,000" : rows.data.length} ${rows.data.length === 1 ? "practice" : "practices"}, ${minutes} ${minutes === 1 ? "minute" : "minutes"}. Nobody’s words are kept.`
          : "Nobody has finished a practice yet."}
      </PageHeading>
      {rows.data.length > 0 && (
        <table className="count-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Date</th>
              <th>Who</th>
              <th>How</th>
              <th>Minutes</th>
            </tr>
          </thead>
          <tbody>
            {rows.data.map((row, i) => (
              <tr key={i}>
                <td>{row.member_code}</td>
                <td>{day(row.practised_on)}</td>
                <td>{nameOf(row.person)}</td>
                <td>{row.how}</td>
                <td>{row.minutes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
// On their own page, for them only.
export function YourCode() {
  const code = useQuery({
    queryKey: ["practice-code"],
    queryFn: async () =>
      z
        .object({ code: z.string() })
        .parse(await (await privateRequest("/conversation/code")).json()).code,
    staleTime: Infinity,
  });
  if (!code.data) return null;
  return (
    <section className="panel password-panel">
      <h2>Your code is {code.data}.</h2>
      <p>
        The person who runs this app sees this code beside each practice, not
        your name. They could still look up whose it is.
      </p>
    </section>
  );
}
