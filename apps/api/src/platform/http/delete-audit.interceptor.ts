import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { from, mergeMap, type Observable } from 'rxjs';
import { AuditService } from '../audit/audit.service';
import { requestContext } from '../context/request-context';
import { MongoService as DatabaseService } from '../database/mongo.service';

/** Set by AuthGuard on a request that is a delete action and passed the permission and password checks. */
export interface CrewDelete {
  realm: 'workspace' | 'console';
  area: string;
  label: string;
}

/**
 * Writes every delete that ran to the audit trail (delete.performed): what was deleted, which area, the route and
 * its ids, and that the person confirmed with their password. Modules keep their own detailed audit entries too; this
 * one is the same for every delete, so the trail can be filtered for deletes alone. A failure to record never changes
 * the answer the person gets.
 */
@Injectable()
export class DeleteAuditInterceptor implements NestInterceptor {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request & { crewDelete?: CrewDelete }>();
    return next.handle().pipe(mergeMap((body) => from(this.record(req).then(() => body))));
  }

  private async record(req: Request & { crewDelete?: CrewDelete }) {
    const del = req.crewDelete;
    if (!del) return;
    await this.keepFiles().catch(() => undefined);
    const batch = requestContext.get()?.deleteBatch;
    const params = Object.fromEntries(Object.entries(req.params ?? {}).map(([k, v]) => [k, String(v).slice(0, 100)]));
    const ids = Object.values(params);
    const entry = {
      action: 'delete.performed', resourceType: del.area, resourceId: ids.length ? ids[ids.length - 1]! : null,
      metadata: { what: del.label, area: del.area, method: req.method, route: req.route?.path ?? req.path, params, reauthenticated: true, ...(batch?.items ? { restorable: batch.id } : {}) },
    };
    const write = del.realm === 'console'
      ? this.db.platform((tx) => this.audit.record(tx, { ...entry, tenantId: null }))
      : this.db.tenant((tx) => this.audit.record(tx, entry));
    await write.catch(() => undefined);
  }

  /**
   * Recently deleted: the files the delete removed are named on its batch (they stay on disk until it is purged). A
   * delete that copied no rows but removed files (a signature logo) still gets a batch, so the file can come back.
   */
  private async keepFiles() {
    const batch = requestContext.get()?.deleteBatch;
    if (!batch?.files.length) return;
    await this.db.tenant(async (tx) => {
      const t = tx.collection('delete_batches');
      if (await t.exists({ id: batch.id })) await t.updateOne({ id: batch.id }, { $addToSet: { files: { $each: batch.files } } });
      else await t.insert({ id: batch.id, label: batch.label, area: batch.area, kind: batch.kind ?? null, source: batch.source, level: batch.level ?? null, deleted_by_membership_id: requestContext.tenantActor().membershipId, deleted_by_name: requestContext.tenantActor().label, expires_at: batch.expiresAt, files: batch.files });
    });
  }
}
