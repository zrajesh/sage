/** The transaction handle repositories receive, so modules never import the driver themselves. */
import type { TransactionSql } from "postgres";

export type Tx = TransactionSql;
