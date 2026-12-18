// Legacy entry point disabled: never silently elevate a tenant account.
console.error('Utilisez : docker compose --profile admin run --rm --build superowner');
process.exitCode = 1;
