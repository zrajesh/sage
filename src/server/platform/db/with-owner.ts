/**
 * Runs work in one transaction with the row-level-security owner set (data model rule: the
 * application sets the user ID inside each transaction). Public: withOwner(sql, userId, work).
 */
import type { Sql, TransactionSql } from "postgres";

export async function withOwner<T>(
  sql: Sql,
  userId: string,
  work: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  return await sql.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${userId}, true)`;
    return await work(tx);
  });
}
