import type { Services } from "../composition";
export type AppContext = {
  Bindings: Env;
  Variables: { requestId: string; services: Services };
};
