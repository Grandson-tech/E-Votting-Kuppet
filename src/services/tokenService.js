import { newId } from '../utils/uuid.js';

const insertTokenIfMissing = async (client, voterId, electionId) => {
  const result = await client.query(
    `insert into ballot_tokens (id, voter_id, election_id)
     values ($1,$2,$3)
     on conflict (voter_id, election_id) do nothing`,
    [newId(), voterId, electionId]
  );
  return result.rowCount;
};

export const autoIssueTokensForOpenElection = async (client, electionId) => {
  const voters = await client.query('select id from voters');
  let issued = 0;
  for (const voter of voters.rows) {
    issued += await insertTokenIfMissing(client, voter.id, electionId);
  }
  return {
    election_id: electionId,
    voters_checked: voters.rowCount,
    tokens_issued: issued,
  };
};

export const autoIssueTokensForVoterOpenElections = async (client, voterId) => {
  const elections = await client.query(
    `select id
     from elections
     where status = 'open'
       and archived = false`
  );

  let issued = 0;
  for (const election of elections.rows) {
    issued += await insertTokenIfMissing(client, voterId, election.id);
  }

  return {
    voter_id: voterId,
    elections_checked: elections.rowCount,
    tokens_issued: issued,
  };
};
