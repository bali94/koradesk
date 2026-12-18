import { BeforeApplicationShutdown, Injectable, OnModuleInit } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { Client } from 'pg';
/** Dedicated connection: LISTEN must not occupy the request pool. */
@Injectable()
export class NotificationBus
  extends EventEmitter
  implements OnModuleInit, BeforeApplicationShutdown
{
  private readonly listener = new Client({
    connectionString: process.env.DATABASE_URL,
  });
  constructor() {
    super();
    this.setMaxListeners(0);
  }
  async onModuleInit() {
    this.listener.on('notification', (notification) => {
      try {
        const payload = JSON.parse(notification.payload ?? '{}');
        if (typeof payload.org === 'string' && typeof payload.user === 'string') {
          this.emit(`${payload.org}:${payload.user}`);
        }
      } catch {
        /* Ignore malformed notifications, never log payloads. */
      }
    });
    this.listener.on('error', () => {
      console.error('Notification listener disconnected; restarting is required.');
      process.kill(process.pid, 'SIGTERM');
    });
    await this.listener.connect();
    await this.listener.query('LISTEN kora_notifications');
  }
  async beforeApplicationShutdown() {
    this.emit('shutdown');
    this.removeAllListeners();
    await this.listener.end();
  }
}
