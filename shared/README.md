# shared

This package (`@lms/shared`) is supposed to define things that the frontend and backend will be sharing.

This incldues:
- common constants and enums
- the API contract (`@lms/shared/spec`)
- the db definition
- tbd

## db-defn
The initial schema that the db was made with is `schema-2026-05-29.psql`.
To track changes, we will be making `migration-<date>_<n>.psql` files which NEED to be a single transaction:
```sql
BEGIN
ALTER TABLE x 
	ALTER COLUMN y SET NOT NULL;
...etc.;
COMMIT
``` 

After making the migration file, also update the `effective-schema.psql` file to represent what the DB will look like after those changes have been applied.
Make sure to not mess up here - double check every single line in your migration.