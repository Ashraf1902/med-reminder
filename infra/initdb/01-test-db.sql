-- Runs once, when the compose volume is first created.
-- The API test suite refuses to run unless the database name contains "test".
CREATE DATABASE med_test OWNER med;
