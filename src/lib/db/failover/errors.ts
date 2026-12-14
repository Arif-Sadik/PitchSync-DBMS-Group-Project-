export class OperationTimeoutError extends Error {
  constructor(label: string, timeoutMs: number) {
    super(`${label} timed out after ${timeoutMs} ms.`);
    this.name = "OperationTimeoutError";
  }
}

export class NoDatabaseAvailableError extends Error {
  constructor() {
    super("Neither Oracle 19c nor MongoDB is reachable.");
    this.name = "NoDatabaseAvailableError";
  }
}

export class WriteValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WriteValidationError";
  }
}

/** A patch targeted a row that does not exist in the database it was applied to. */
export class MissingRowError extends Error {
  constructor(table: string, key: string) {
    super(`No row in ${table} matches ${key}.`);
    this.name = "MissingRowError";
  }
}

/** The active database refused the write for a data reason (constraint, validation...). */
export class WriteRejectedError extends Error {
  constructor(message: string, readonly cause: unknown) {
    super(message);
    this.name = "WriteRejectedError";
  }
}

const CONNECTIVITY_CODES =
  /ORA-(12541|12170|12514|12505|12154|12537|12545|12560|12547|12571|03113|03114|03135|01033|01034|01089|01090|01012|25408|28547|17002)|NJS-(040|500|503|510|511|515)|DPY-(1001|4011|6000|6001|6003|6005)|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|EPIPE|EAI_AGAIN/;

const MONGO_CONNECTIVITY_NAMES =
  /^(MongoServerSelectionError|MongoNetworkError|MongoNetworkTimeoutError|MongoNotConnectedError|MongoTopologyClosedError|MongoPoolClearedError|MongoPoolClosedError|MongoClientClosedError)$/;

/**
 * "connectivity": the database could not be reached or dropped the connection; the write may be
 * queued and replayed later. "data": the database was reached and refused the operation; replaying
 * it would fail again, so it must be reported to the caller instead of queued.
 */
export function classifyError(error: unknown): "connectivity" | "data" {
  if (error instanceof OperationTimeoutError) return "connectivity";
  if (!(error instanceof Error)) return "data";
  if (MONGO_CONNECTIVITY_NAMES.test(error.name)) return "connectivity";
  const code = (error as { code?: unknown }).code;
  const text = `${error.message} ${typeof code === "string" ? code : ""}`;
  return CONNECTIVITY_CODES.test(text) ? "connectivity" : "data";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
