export function Setup({ missing }: { missing: string[] }) {
  return (
    <main className="startup">
      <h1>Your app is online.</h1>
      <p>Add these settings in Cloudflare, then press Retry build.</p>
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
