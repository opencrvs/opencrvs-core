-- Up Migration
-- `source` tells who manages a system client:
--   'api'    integrations.create made it. Usually a National System Admin
--            made it on the Integrations page. A script can also call the
--            API, and the country config can call it through
--            /trigger/system/ready. #14241 removes that route. Its
--            secret_hash is a bcrypt hash.
--   'config' The deployment declared it through the country configuration.
--            Its secret_hash is the SHA-256 hash of the secret, in hex, and it
--            has no salt.
ALTER TABLE system_clients ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'api';

ALTER TABLE system_clients DROP CONSTRAINT IF EXISTS system_clients_source_check;
ALTER TABLE system_clients
  ADD CONSTRAINT system_clients_source_check CHECK (source IN ('api', 'config'));

COMMENT ON COLUMN system_clients.source IS 'Who manages the system client: ''api'' (made by integrations.create, bcrypt secret hash) or ''config'' (the country configuration, SHA-256 secret hash).';

-- A SHA-256 hash has no salt. A bcrypt hash keeps its salt inside the hash.
ALTER TABLE system_clients ALTER COLUMN salt DROP NOT NULL;

-- Down Migration
-- Fails if a row has no salt. Remove the rows with source = 'config' first.
ALTER TABLE system_clients ALTER COLUMN salt SET NOT NULL;
ALTER TABLE system_clients DROP CONSTRAINT IF EXISTS system_clients_source_check;
ALTER TABLE system_clients DROP COLUMN IF EXISTS source;
