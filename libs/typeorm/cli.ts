import 'dotenv/config';
import { createSystemDataSource } from '@/libs/typeorm';

// Used by the TypeORM CLI only (npm run migration:*).
const cliDataSource = createSystemDataSource(['migrations/*.ts']);

export default cliDataSource;
