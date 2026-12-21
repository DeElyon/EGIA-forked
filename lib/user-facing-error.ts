const databaseDetailPatterns = [
  /failed query:/i,
  /sqlstate|pgrst\d{3}|postgres(?:ql)?|drizzle orm|queryfailederror/i,
  /\b(?:database|db) error\b/i,
  /(?:relation|column|table|schema).{0,100}(?:does not exist|not found|schema cache)/i,
  /(?:duplicate key value|violates .{0,80}constraint)/i,
  /invalid input syntax for type/i,
  /could not find .{0,100}schema cache/i,
  /\b(?:select|insert into|update\s+\S+\s+set|delete from)\b.{0,160}\b(?:from|where|values|returning)\b/i,
  /\b(?:DATABASE_URL|postgres(?:ql)?:\/\/|password authentication failed)\b/i,
  /\b(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND)\b/i,
]

/** Keep infrastructure and database diagnostics in server logs, never in user-facing copy. */
export function safeErrorMessage(error: unknown, fallbackMessage: string) {
  if (!(error instanceof Error) || !error.message.trim()) return fallbackMessage
  const message = error.message.trim()
  return databaseDetailPatterns.some((pattern) => pattern.test(message)) ? fallbackMessage : message
}
