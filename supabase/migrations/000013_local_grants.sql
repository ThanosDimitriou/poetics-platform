-- Grant usage on public schema to standard Supabase roles
grant usage on schema public to postgres, anon, authenticated, service_role;

-- Grant permissions on all existing tables, sequences, and functions in public schema to standard roles
grant all privileges on all tables in schema public to postgres, anon, authenticated, service_role;
grant all privileges on all sequences in schema public to postgres, anon, authenticated, service_role;
grant all privileges on all functions in schema public to postgres, anon, authenticated, service_role;

-- Alter default privileges so future tables/sequences/functions inherit these grants automatically
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
