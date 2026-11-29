// Los tests usan una base y un bucket aparte (los crea docker-compose / el servidor), nunca los de desarrollo.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://soulnet:soulnet@localhost:5432/soulnet_test';
process.env.S3_BUCKET = 'soulnet-test';
process.env.PUBLIC_URL = 'http://api.test';
process.env.S3_ENDPOINT ??= 'http://localhost:9000';
process.env.S3_ACCESS_KEY ??= 'soulnet';
process.env.S3_SECRET_KEY ??= 'soulnet-dev-secret';
