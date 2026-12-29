import { useQuery } from "@tanstack/react-query";
import { madeUpPeople } from "../../../../../packages/contracts/src";
import { privateRequest } from "../../lib/client";
export const useMadeUpPeople = () =>
  useQuery({
    queryKey: ["made-up-people"],
    queryFn: async () =>
      madeUpPeople.parse(
        await (await privateRequest("/conversation/people")).json(),
      ),
    staleTime: Infinity,
  });
