import { eq, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { currentOrganizationId } from '../lib/request-context.js';
import { projects } from './schema.js';

/**
 * `column = <the organisation of this request>`. Every read and change of a table that has
 * organization_id goes through this in the *.queries.ts files (docs/09 section 2). It throws
 * when there is no request context, so a forgotten context fails instead of reading everything.
 */
export function inOrg(column: PgColumn): SQL {
  return eq(column, currentOrganizationId());
}

/**
 * `column` is the id of a project of this organisation. For rows that belong to a project and
 * are looked up by their own id (an option, a source image, a run), so an id from another
 * organisation finds nothing.
 */
export function projectInOrg(projectIdColumn: PgColumn): SQL {
  return sql`${projectIdColumn} IN (SELECT ${projects.id} FROM ${projects} WHERE ${projects.organizationId} = ${currentOrganizationId()})`;
}
