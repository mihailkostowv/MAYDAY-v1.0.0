import { config } from '../config';
import { createPostgresDatabase } from './postgres';

export const db = createPostgresDatabase(config.DATABASE_URL, config.DATABASE_POOL_MAX);
