import { checkVariables, type VariableGroup } from "~/lib/variables";

// Amber warnings for unknown variables or unsupported date formats in the
// given texts. `where` completes the message ("... for <where>").
export function VariableWarnings({
  groups,
  texts,
  where,
}: {
  groups: VariableGroup[];
  texts: string[];
  where: string;
}) {
  return checkVariables(groups, texts, where).map((problem) => (
    <p
      key={problem}
      className="mt-1 text-xs text-amber-700 dark:text-amber-400"
    >
      Warning: {problem}.
    </p>
  ));
}
