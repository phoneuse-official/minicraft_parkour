import { runDiscoveryScan } from "@/lib/discovery/scan";
import type { DiscoveryPlatform } from "@/lib/discovery/types";

function parseProviders(argv: string[]): DiscoveryPlatform[] | undefined {
  const value = argv.find((arg) => arg.startsWith("--providers="))?.split("=")[1];
  if (!value) {
    return undefined;
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item): item is DiscoveryPlatform =>
      item === "reddit" || item === "x" || item === "linkedin",
    );
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const summary = await runDiscoveryScan({
    providers: parseProviders(process.argv.slice(2)),
    dryRun,
  });
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.locked ? 2 : 0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
