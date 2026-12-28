const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const secretsDir = '/run/secrets';

function readSecret(name) {
  const file = path.join(secretsDir, name);

  if (!fs.existsSync(file)) return undefined;

  return fs.readFileSync(file, 'utf8').replace(/\r?\n$/, '');
}

const dbPassword = readSecret('db_password');

if (dbPassword !== undefined && process.env.DATABASE_NAME) {
  const dbUrl = new URL(
    `postgres://${process.env.DATABASE_USER || 'app'}@${process.env.DATABASE_HOST || 'postgres'}:${process.env.DATABASE_PORT || 5432}`
  );

  dbUrl.password = dbPassword;
  dbUrl.pathname = `/${encodeURIComponent(process.env.DATABASE_NAME)}`;

  process.env.DATABASE_URL = dbUrl.toString();
}

const redisPassword = readSecret('redis_password');

if (redisPassword !== undefined) {
  const redisUrl = new URL(
    `redis://${process.env.REDIS_HOST || 'redis'}:${process.env.REDIS_PORT || 6379}`
  );

  redisUrl.password = redisPassword;
  process.env.REDIS_URL = redisUrl.toString();
}

for (const name of [
  'jwt_secret',
  'internal_token',
  'admin_password'
]) {
  const value = readSecret(name);

  if (value !== undefined) {
    process.env[
      name.toUpperCase()
    ] = value;
  }
}

import(pathToFileURL(path.resolve('src/index.js')).href).catch((error) => {
  console.error('Failed to start service:', error);
  process.exit(1);
});
