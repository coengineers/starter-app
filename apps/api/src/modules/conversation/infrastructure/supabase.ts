import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  practiceRow,
  type PracticeRow,
} from "../../../../../../packages/contracts/src";
import type { PracticeStore } from "../application/service";
export function practiceStore(
  client: SupabaseClient,
): PracticeStore<PracticeRow> {
  async function call(name: string, values?: object): Promise<unknown> {
    const { data, error } = await client.rpc(name, values);
    if (error) throw new Error("DEPENDENCY_UNAVAILABLE");
    return data;
  }
  return {
    takeAnswers: async (howMany) =>
      (await call("take_answers", { how_many: howMany })) === true,
    takeLine: async (mark) =>
      z
        .enum(["taken", "enough", "tried"])
        .parse(await call("take_line", { this_line: mark })),
    code: async () => String(await call("my_practice_code")),
    async finish({ personId, how, minutes }) {
      await call("finish_practice", {
        with_person: personId,
        how_said: how,
        minutes_long: minutes,
      });
    },
    isOwner: async () => (await call("is_owner")) === true,
    async rows() {
      const { data, error } = await client
        .from("practice_counts")
        .select("member_code, practised_on, person, how, minutes")
        .order("practised_on", { ascending: false })
        .limit(1000);
      if (error) throw new Error("DEPENDENCY_UNAVAILABLE");
      return practiceRow.array().parse(data);
    },
  };
}
