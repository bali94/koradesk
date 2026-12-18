import 'reflect-metadata';
import { bootstrap } from './src/bootstrap';
bootstrap().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
