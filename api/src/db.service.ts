import { Injectable, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';

// BIGINT (population) comes back as a string by default; every value we store fits in a JS number.
pg.types.setTypeParser(20, (v) => Number(v));

@Injectable()
export class DbService implements OnModuleDestroy {
  // Reads PGHOST/PGUSER/PGPASSWORD/PGDATABASE from the environment (set by docker-compose).
  private readonly pool = new pg.Pool({ max: 10 });

  async query<T extends pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query<T>(text, params)).rows;
  }

  onModuleDestroy() {
    return this.pool.end();
  }
}
