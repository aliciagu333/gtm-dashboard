/**
 * The single proof permission function (contract CT-W/proof-policy, home BP-06; DATA_MODEL
 * proof_permission, CC-09). named shows everything; logo never names the customer in text;
 * anonymized shows only the quote and the metric; none shows nothing. BP-18 wires the proof
 * library into it.
 */
import type { ProofPolicy } from "../contracts/draft-input";

export const proofPolicy: ProofPolicy = {
  allows(permission, use) {
    switch (permission) {
      case "named":
        return true;
      case "logo":
        return use !== "name";
      case "anonymized":
        return use === "quote" || use === "metric";
      default:
        return false;
    }
  },
};
