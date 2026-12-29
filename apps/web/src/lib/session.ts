import { createContext } from "react";
import type { Session } from "@supabase/supabase-js";
import { QueryClient } from "@tanstack/react-query";
export const SessionContext = createContext<Session | null>(null);
// What the sign-in page needs to know from the app around it.
export const DoorContext = createContext({
  ended: false,
  checkAsleep: async () => false,
});
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15000 } },
});
