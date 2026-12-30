export function Setup({
  missing,
  change,
}: {
  missing: string[];
  change: string | null;
}) {
  return (
    <main className="startup">
      <h1>Your app is online.</h1>
      <p>
        {change
          ? "Add these settings in Cloudflare, under Previews Base, then start a new branch."
          : "Add these settings in Cloudflare, then press Retry build."}
      </p>
      <ul className="setup-rows">
        {missing.map((name) => (
          <li key={name}>
            <code>{name}</code>
          </li>
        ))}
      </ul>
    </main>
  );
}
