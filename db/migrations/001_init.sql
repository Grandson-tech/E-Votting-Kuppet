-- Core tables for minimal e-voting prototype

create table if not exists voters (
  id uuid primary key,
  kuppet_id text unique not null,
  name text not null,
  email text not null,
  phone text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists elections (
  id uuid primary key,
  name text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft','open','closed')),
  created_at timestamptz not null default now()
);

create table if not exists candidates (
  id uuid primary key,
  election_id uuid not null references elections(id) on delete cascade,
  name text not null,
  manifesto text,
  created_at timestamptz not null default now()
);

create table if not exists ballot_tokens (
  id uuid primary key,
  voter_id uuid not null references voters(id) on delete cascade,
  election_id uuid not null references elections(id) on delete cascade,
  spent boolean not null default false,
  issued_at timestamptz not null default now(),
  spent_at timestamptz,
  unique (voter_id, election_id)
);

create table if not exists ballots (
  id uuid primary key,
  election_id uuid not null references elections(id) on delete cascade,
  candidate_id uuid not null references candidates(id) on delete cascade,
  cast_at timestamptz not null default now(),
  token_id uuid not null references ballot_tokens(id) on delete restrict unique,
  ciphertext jsonb,
  signature text
);

create table if not exists audit_log (
  id bigserial primary key,
  actor text not null,
  action text not null,
  meta jsonb,
  created_at timestamptz not null default now(),
  hash text,
  prev_hash text
);

-- simple view for counting results
create or replace view election_results as
select election_id, candidate_id, count(*) as votes
from ballots
group by election_id, candidate_id;
