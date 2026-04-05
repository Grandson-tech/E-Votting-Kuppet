alter table elections
  add column if not exists archived boolean not null default false,
  add column if not exists finalized_at timestamptz;

create table if not exists election_winners (
  id uuid primary key,
  election_id uuid not null references elections(id) on delete cascade,
  candidate_id uuid not null references candidates(id) on delete cascade,
  votes bigint not null,
  rank int not null,
  is_winner boolean not null default false,
  decided_at timestamptz not null default now(),
  unique (election_id, candidate_id)
);

create index if not exists idx_election_winners_election
  on election_winners (election_id, rank, votes desc);
