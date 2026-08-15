import {createProjectStore} from '../project-store.js';

// Deployment-facing storage boundary. The first Containers release keeps the
// proven JSON driver; a future R2/D1 driver can implement the same interface
// without changing routes or the editor API.
export function createProjectStorage(root) {
  const driver = process.env.PROJECT_STORAGE_DRIVER || 'filesystem';
  if (driver === 'filesystem') return createProjectStore(root);
  throw new Error(`Unsupported project storage driver: ${driver}`);
}
