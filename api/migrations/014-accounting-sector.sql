ALTER TABLE organisations DROP CONSTRAINT IF EXISTS organisations_sector_check;
ALTER TABLE organisations ADD CONSTRAINT organisations_sector_check
  CHECK (sector IN ('general','business','it','industry','nonprofit','property','education','accounting'));
