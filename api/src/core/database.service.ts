import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
@Injectable()
export class DatabaseService extends Pool implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      connectionString: process.env.DATABASE_URL,
      max: 10,
    });
  }
  async onModuleInit() {
    await this.query('SELECT 1');
  }
  async onModuleDestroy() {
    await this.end();
  }
}
