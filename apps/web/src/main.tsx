import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { applyBrand } from "./brand";
applyBrand();
async function firstScreen() {
  const { config } = await import("./lib/config");
  if (config.stage === "setup") {
    const { Setup } = await import("./features/setup/Setup");
    return <Setup missing={config.missing} change={config.change} />;
  }
  const { App } = await import("./App");
  return <App />;
}
function show(screen: React.ReactNode) {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>{screen}</StrictMode>,
  );
}
firstScreen().then(show, () =>
  show(
    <main className="startup">
      <h1>We cannot connect right now.</h1>
      <p>Your work has not been changed. Try again in a moment.</p>
      <button className="primary" onClick={() => location.reload()}>
        Try again
      </button>
    </main>,
  ),
);
