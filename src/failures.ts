// Why Draw couldn't start on its saved boards. What a call can fail with is
// in `service.ts`, the contract.
import { CodedError } from "@matter/sdk";
import * as Schema from "effect/Schema";

export class StoreUnreadable extends CodedError<StoreUnreadable>()("STORE_UNREADABLE", {
  fields: { cause: Schema.Defect() },
  message: "Draw couldn't open its boards.",
  agentGuidance: "draw.db in Draw's data folder didn't open; the log has SQLite's reason.",
}) {}

export class StoreFormatUnknown extends CodedError<StoreFormatUnknown>()("STORE_FORMAT_UNKNOWN", {
  fields: { format: Schema.Int },
  message: "Draw's saved boards are from another version and aren't converted.",
  guidance:
    "Remove Draw with “Also delete its data” selected, then install it again to start with no boards.",
}) {}
