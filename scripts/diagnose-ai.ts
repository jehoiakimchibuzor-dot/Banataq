import { parseIntake } from "../lib/ai/agents";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

parseIntake("ok so for the site in Gwarinpa we need like 50 bags Dangote cement, 20 lengths 12mm rod, 10 buckets white emulsion paint and 4 packs 2x4 planks. need delivery by Friday, budget about 9k per bag of cement. send best price")
  .then((result) => console.log("OK", JSON.stringify(result)))
  .catch((error) => {
    console.error("FAILED", error?.message ?? error);
    console.error("STATUS", error?.status);
  });
