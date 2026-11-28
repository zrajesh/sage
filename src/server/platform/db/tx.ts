/** The transaction handle repositories receive, so modules never import the driver themselves. */
import type { Sql, TransactionSql } from "postgres";

export type Tx = TransactionSql;

/** The connection handle services receive. */
export type Db = Sql;
