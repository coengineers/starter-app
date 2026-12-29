import { useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { meOutput } from "../../../../packages/contracts/src";
import { privateRequest } from "./client";
import { SessionContext } from "./session";
// Who is signed in: the person who runs this app or not, and whether it is open to them. This only
// decides what to show. The server decides what they may do.
export function useMe() {
  const session = useContext(SessionContext);
  return useQuery({
    queryKey: ["me"],
    queryFn: async () =>
      meOutput.parse(await (await privateRequest("/me")).json()),
    enabled: Boolean(session),
  });
}
