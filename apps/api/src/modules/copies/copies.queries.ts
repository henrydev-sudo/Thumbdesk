import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { DesignDocument } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { projectInOrg } from '../../db/org-scope.js';
import { designEvents } from '../../db/schema.js';

/** The option's document as it was at one version, from the history (the approved version may be older than the current one). */
export async function findOptionDocumentAtVersion(db: DbOrTx, optionId: string, documentVersion: number): Promise<DesignDocument | undefined> {
  const [row] = await db
    .select({ documentAfter: designEvents.documentAfter })
    .from(designEvents)
    .where(and(eq(designEvents.optionId, optionId), eq(designEvents.documentVersion, documentVersion), isNotNull(designEvents.documentAfter), projectInOrg(designEvents.projectId)))
    .orderBy(desc(designEvents.seq))
    .limit(1);
  return row?.documentAfter ?? undefined;
}
