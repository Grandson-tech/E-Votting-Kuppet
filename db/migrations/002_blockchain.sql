-- Blockchain-style vote ledger (per election)

create table if not exists vote_blocks (
  id uuid primary key,
  election_id uuid not null references elections(id) on delete cascade,
  ballot_id uuid not null references ballots(id) on delete cascade unique,
  block_index bigint not null,
  prev_hash text not null,
  block_hash text not null unique,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (election_id, block_index)
);

create index if not exists idx_vote_blocks_election_index
  on vote_blocks (election_id, block_index desc);

create or replace function prevent_vote_blocks_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'vote_blocks are immutable';
end;
$$;

drop trigger if exists trg_vote_blocks_no_update on vote_blocks;
create trigger trg_vote_blocks_no_update
before update on vote_blocks
for each row
execute function prevent_vote_blocks_mutation();

drop trigger if exists trg_vote_blocks_no_delete on vote_blocks;
create trigger trg_vote_blocks_no_delete
before delete on vote_blocks
for each row
execute function prevent_vote_blocks_mutation();
