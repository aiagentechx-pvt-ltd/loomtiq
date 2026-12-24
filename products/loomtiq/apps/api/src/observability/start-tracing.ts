import { loadDotEnv } from '../dot-env';
import { createLogger } from './logger';
import { startTracing } from './tracing';

loadDotEnv();
startTracing(process.env, createLogger());
