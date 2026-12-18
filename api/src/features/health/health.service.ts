import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
@Injectable()
export class HealthService {
  constructor(private readonly db: DatabaseService) {}
  async health() {
    await this.db.query('SELECT 1');
    return {
      status: 'ok',
    };
  }
}
