export type DecryptStatus = "pending" | "decrypted" | "cleartext" | "not_entitled";

export type EventType =
  | "ConfidentialTransfer"
  | "Wrapped"
  | "UnwrapRequested"
  | "UnwrapFinalized";

export interface TransferRow {
  id: string;
  tx_hash: string;
  log_index: number;
  block_number: string;
  event_type: EventType;
  from_address: string | null;
  to_address: string | null;
  encrypted_handle: string | null;
  cleartext_amount: string | null;
  decrypt_status: DecryptStatus;
  created_at: Date;
}

export interface IndexerStateRow {
  singleton_key: number;
  last_indexed_block: string;
  updated_at: Date;
}
