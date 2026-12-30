import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  parseConfiguration,
  parseOpenConfiguration,
} from "../../../packages/config/src";
import {
  fileName,
  maxFileBytes,
  mimeTypes,
} from "../../../packages/contracts/src";
import { services } from "./composition";
import { paymentKeys } from "./modules/payments/infrastructure/keys";
import {
  ownMembership,
  paidRoutes,
  stripeMessages,
} from "./modules/payments/transport/routes";
import type { AppContext } from "./transport/context";
import {
  conversation,
  conversationIsOn,
  stopFirst,
} from "./transport/conversation";
import { door, join, me, people } from "./transport/people";
import { appRouter } from "./transport/router";

const app = new Hono<AppContext>();
app.use("*", secureHeaders());
app.use("/api/*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);
  c.header("X-Request-Id", requestId);
  c.header("Cache-Control", "no-store");
  const started = Date.now();
  await next();
  c.header("X-Request-Id", requestId);
  c.header("Cache-Control", "no-store");
  // Never record paths, bodies, identifiers, tokens or provider exception messages.
  console.log(
    JSON.stringify({
      event: "request",
      requestId,
      method: c.req.method,
      status: c.res.status,
      durationMs: Date.now() - started,
    }),
  );
});
// Answers even before the app has its settings, so a new copy can be seen to be online.
app.get("/api/health", (c) => c.json({ status: "ok", version: "0.1.0" }));
app.use(
  "/api/*",
  bodyLimit({
    maxSize: maxFileBytes,
    onError: (c) =>
      c.json({ error: "This file is too large. Choose one under 2 MB." }, 413),
  }),
);
app.use("/api/*", async (c, next) => {
  const config = parseConfiguration(c.env);
  const address = new URL(c.req.url);
  if (
    config.APP_ENV === "local" &&
    !["127.0.0.1", "localhost"].includes(address.hostname)
  ) {
    return c.json(
      { error: "Local configuration cannot serve a hosted application." },
      503,
    );
  }
  // Without an address of its own, the page and the request must match.
  const allowed =
    ("APP_ORIGIN" in config && config.APP_ORIGIN) || address.origin;
  const origin = c.req.header("Origin");
  if (origin && origin !== allowed)
    return c.json({ error: "Origin not allowed." }, 403);
  await next();
});
app.get("/api/config", (c) => {
  const config = parseConfiguration(c.env);
  const open = config.APP_ENV === "setup" ? null : config;
  return c.json({
    stage: config.APP_ENV,
    change: config.APP_CHANGE,
    url: open?.SUPABASE_URL ?? null,
    publishableKey: open?.SUPABASE_PUBLISHABLE_KEY ?? null,
    signUp: config.APP_SIGN_UP,
    // Built in, and off until the app has their keys.
    payments: Boolean(open && paymentKeys(c.env, open)),
    ...conversationIsOn(c.env),
    missing: config.APP_MISSING,
  });
});
app.use("/api/*", async (c, next) => {
  if (parseConfiguration(c.env).APP_ENV === "setup")
    return c.json({ error: "This app is waiting for its settings." }, 503);
  await next();
});
app.get("/api/ready", async (c) => {
  const config = parseOpenConfiguration(c.env);
  try {
    const response = await fetch(config.SUPABASE_URL + "/auth/v1/health", {
      headers: { apikey: config.SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return c.json({ status: "ok" });
  } catch {
    // A sleeping database does not answer at all.
  }
  return c.json({ status: "asleep" }, 503);
});
app.route("/api/stripe", stripeMessages);
app.post("/api/people/join", join);
// Somebody in trouble is always answered, so this is ahead of sign-in and the door.
app.post("/api/conversation/reply", stopFirst);
app.use("/api/*", async (c, next) => {
  const auth = c.req.header("Authorization");
  if (!auth?.startsWith("Bearer "))
    return c.json({ error: "Please sign in to continue." }, 401);
  try {
    c.set(
      "services",
      await services(parseOpenConfiguration(c.env), auth.slice(7)),
    );
  } catch (error) {
    const unauthorised =
      error instanceof Error && error.message === "UNAUTHENTICATED";
    return c.json(
      {
        error: unauthorised
          ? "Your session has ended. Please sign in again."
          : "We cannot connect right now. Please try again.",
      },
      unauthorised ? 401 : 503,
    );
  }
  await next();
});
app.get("/api/me", me);
// Shutting the door stops nobody's payments, so a member can always see and stop their own.
app.route("/api/payments", ownMembership);
app.use("/api/*", door);
app.route("/api/people", people);
app.route("/api/conversation", conversation);
app.all("/api/trpc/*", (c) =>
  fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext: () => ({ services: c.get("services") }),
  }),
);
app.route("/api", paidRoutes);
app.get("/api/files", async (c) =>
  c.json(await c.get("services").files.list()),
);
app.put("/api/files/:name", async (c) => {
  const name = fileName.parse(c.req.param("name"));
  const contentType = c.req.header("Content-Type") ?? "";
  if (!mimeTypes.includes(contentType))
    return c.json({ error: "Choose a PNG, JPG, WebP, PDF or text file." }, 415);
  await c
    .get("services")
    .files.upload(name, await c.req.arrayBuffer(), contentType);
  return c.json({ saved: true }, 201);
});
app.get("/api/files/:name", async (c) => {
  const name = fileName.parse(c.req.param("name"));
  const blob = await c.get("services").files.download(name);
  return new Response(blob, {
    headers: {
      "Content-Type": blob.type,
      "Content-Disposition": 'attachment; filename="' + name + '"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Request-Id": c.get("requestId"),
    },
  });
});
app.delete("/api/files/:name", async (c) => {
  await c.get("services").files.remove(fileName.parse(c.req.param("name")));
  return c.json({ removed: true });
});
app.post("/api/mcp", async (c) => {
  const server = new McpServer({ name: "app-base", version: "0.1.0" });
  server.registerTool(
    "system_status",
    {
      description:
        "Read the base version and confirm the current authenticated account boundary.",
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({ version: "0.1.0", authenticated: true }),
        },
      ],
    }),
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});
app.onError((error, c) => {
  const conflict = error.message === "FILE_EXISTS";
  const invalid = error.name === "ZodError";
  return c.json(
    {
      error: conflict
        ? "A file with that name already exists. Rename your file and try again."
        : invalid
          ? "Check the information and try again."
          : "We cannot complete this right now. Please try again.",
      requestId: c.get("requestId"),
    },
    conflict ? 409 : invalid ? 400 : 503,
  );
});
app.notFound((c) => c.json({ error: "Not found." }, 404));
export default app;
