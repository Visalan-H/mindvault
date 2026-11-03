# Plan to migrate the database to Postgres 17

Migrate the production database during the Sunday maintenance window. Steps: dump with pg_dump, restore into the new cluster, run the test suite against it, then switch the connection string. Keep the old cluster read-only for one week in case we need to migrate back. Estimated downtime is twenty minutes.
