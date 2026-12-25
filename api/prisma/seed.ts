/** What "npm run db:seed" and docker-compose.yml run. */
import 'dotenv/config';
import { addStartingData } from '../src/starting-data';

addStartingData().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
