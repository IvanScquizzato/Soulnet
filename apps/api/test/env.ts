// Los tests usan una base y un bucket aparte (los crea docker-compose / el servidor), nunca los de desarrollo.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://soulnet:soulnet@localhost:5432/soulnet_test';
process.env.S3_BUCKET = 'soulnet-test';
process.env.PUBLIC_URL = 'http://api.test';
process.env.CORS_ORIGIN = 'http://app.test';
process.env.BETTER_AUTH_SECRET = 'secreto-de-los-tests-0123456789-abcdefghij';
process.env.SMTP_URL = 'smtp://localhost:1025'; // los tests reemplazan el envío: no sale ningún email
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_SECRET = process.env.APPLE_CLIENT_ID = process.env.APPLE_CLIENT_SECRET = '';
process.env.JOBS = 'false'; // el proceso programado de las feeds lo llama cada test
process.env.OTEL_EXPORTER_OTLP_ENDPOINT = ''; // no se exporta nada
process.env.TRUST_PROXY = '1'; // así cada test puede tener su propia IP (X-Forwarded-For)
process.env.S3_ENDPOINT ??= 'http://localhost:9000';
process.env.S3_ACCESS_KEY ??= 'soulnet';
process.env.S3_SECRET_KEY ??= 'soulnet-dev-secret';
