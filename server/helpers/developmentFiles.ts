import { env } from '../config/env.js';
import { ensure } from './authorPortal.js';

export function assertDevelopmentFileOmission() {
  ensure(env.NODE_ENV !== 'production', 'Omitir archivos solo está disponible en desarrollo', 403);
}
