import { fileURLToPath } from "node:url";
import { loadRulesDocument } from "../rules/tools/src/rules";
import { validateSchema } from "../rules/tools/src/schema-validation";
import type { ClassName, RulesDocument } from "../rules/tools/src/types";
import { explorerData, type ExplorerRule, type ProviderProfile } from "./explorer-data";

const exporter = fileURLToPath(new URL("../rules/tools/export-profile.ts", import.meta.url));

// Use the upstream CLI unchanged. It validates the schema and control lists,
// then emits just the applicable rules with complete effective field values.
export function loadProfiles(document: RulesDocument): ProviderProfile[] {
  const profiles = Object.entries(document.info.meta.profiles).flatMap(([type, keys]) =>
    keys.map((key) => {
      const className = key.toUpperCase() as ClassName;
      const id = `${type}-${className}`;
      const result = Bun.spawnSync([process.execPath, exporter, type, className], {
        stdout: "pipe",
        stderr: "pipe",
      });
      if (result.exitCode !== 0) {
        throw new Error(`Exporting ${id} failed: ${result.stderr.toString().trim()}`);
      }
      const { FRR } = JSON.parse(result.stdout.toString()) as Pick<RulesDocument, "FRR">;
      return { type, key, className, id, rules: FRR };
    }),
  );
  if (!profiles.length) throw new Error("No supported certification profiles in the rules source");
  return profiles;
}

export function loadData(): { document: RulesDocument; rules: ExplorerRule[] } {
  const document = loadRulesDocument();
  const result = validateSchema(document);
  if (!result.valid) throw new Error(result.humanReadableErrors.join("\n"));
  return { document, rules: explorerData(document, loadProfiles(document)) };
}
