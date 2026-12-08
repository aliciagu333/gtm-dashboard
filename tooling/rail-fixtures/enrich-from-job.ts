// Planted violation (BP-30, D630): a job importing the enrichment adapter, which only the ENRICH.run
// action may import (so nothing can re-run enrichment automatically). Nothing imports this file.
import { enrichAccounts } from "@/lib/enrich/adapter";

export async function nightlyRefresh() {
  return enrichAccounts;
}
