import { Controller, Delete, Get, Param } from '@nestjs/common';
import { RECORD_DELETE_KINDS } from '@crew/contracts';
import { Doc } from '../../platform/openapi/openapi';
import { RecordDeletesService } from './record-deletes.service';

/**
 * Delete anything (2026-11-28): one route for every record that has no delete of its own. Like every delete it needs
 * the delete area from the level above and the person's own password, typed just before (AuthGuard).
 */
@Controller('records')
export class RecordDeletesController {
  constructor(private readonly records: RecordDeletesService) {}

  @Get('kinds')
  @Doc({ summary: 'The kinds of record DELETE /records/{kind}/{id} deletes, with their delete area and what goes with them' })
  kinds() {
    return RECORD_DELETE_KINDS;
  }

  @Delete(':kind/:id')
  @Doc({ summary: 'Delete one record of any kind, with what only exists because of it (needs the password and the delete area)' })
  remove(@Param('kind') kind: string, @Param('id') id: string) {
    return this.records.remove(kind, id);
  }
}
