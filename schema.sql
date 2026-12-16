create schema if not exists di;
create table if not exists di.jobs(
 id uuid primary key default gen_random_uuid(), created timestamptz default now(),
 request jsonb not null, idem text unique, state text default 'queued', result jsonb, digest text);
create index if not exists by_company on di.jobs((request->>'external_id'),created desc);
create table if not exists di.monitors(id text primary key, request jsonb not null);
create table if not exists di.events(id text primary key, company text not null, happened date not null, service text not null, cents bigint not null);
create table if not exists di.costs(id uuid primary key, created timestamptz default now(), tokens integer);
create table if not exists di.tenders(id text primary key, payload jsonb not null);
create table if not exists di.match_cache(
 kind text not null,
 query_key text not null,
 payload jsonb not null,
 created timestamptz default now(),
 primary key (kind, query_key));
create index if not exists match_cache_created on di.match_cache(created);
