import file from "../../../../../../conversation/people.json";
import { peopleFile } from "../../../../../../packages/contracts/src";
export const { shown, counted, people } = peopleFile.parse(file);
