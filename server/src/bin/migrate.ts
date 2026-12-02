import { db } from '../db/connection';
import { migrate } from '../db/migrate';

migrate(db)
  .then(() => db.close())
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    await db.close();
    process.exit(1);
  });
