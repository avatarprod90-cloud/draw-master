-- DRAWMASTER Dedicated PostgreSQL Database Setup (pgAdmin 4 / psql)
-- Run this script while connected to the maintenance 'postgres' database.
-- IMPORTANT: This creates a completely separate 'drawmaster' database and
-- leaves any existing databases (such as Red Hot Games) completely untouched.

CREATE DATABASE drawmaster
  WITH ENCODING = 'UTF8'
       TEMPLATE = template0;

COMMENT ON DATABASE drawmaster IS 'Dedicated production PostgreSQL database for DRAWMASTER';
