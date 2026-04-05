import { pool } from '../src/db/pool.js';
import { newId } from '../src/utils/uuid.js';

async function up() {
  const adminEmail = 'admin@example.com';
  const voterEmail = 'voter@example.com';
  const electionName = 'KUPPET Demo Election';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // admin voter
    const admin =
      await client.query('select id from voters where email=$1', [adminEmail]);
    const adminId = admin.rowCount
      ? admin.rows[0].id
      : newId();
    if (!admin.rowCount) {
      await client.query(
        'insert into voters (id, kuppet_id, name, email, is_admin) values ($1,$2,$3,$4,true)',
        [adminId, 'KUPPET-ADMIN', 'Admin User', adminEmail]
      );
    }

    // regular voter
    const voter =
      await client.query('select id from voters where email=$1', [voterEmail]);
    const voterId = voter.rowCount
      ? voter.rows[0].id
      : newId();
    if (!voter.rowCount) {
      await client.query(
        'insert into voters (id, kuppet_id, name, email, is_admin) values ($1,$2,$3,$4,false)',
        [voterId, 'KUPPET-001', 'Demo Voter', voterEmail]
      );
    }

    // election
    const election =
      await client.query('select id from elections where name=$1', [electionName]);
    const electionId = election.rowCount
      ? election.rows[0].id
      : newId();
    if (!election.rowCount) {
      await client.query(
        'insert into elections (id, name, status) values ($1,$2,$3)',
        [electionId, electionName, 'open']
      );
    }

    // candidates
    const candidates = [
      { name: 'Alice Candidate' },
      { name: 'Bob Candidate' },
    ];

    for (const c of candidates) {
      const existing = await client.query(
        'select id from candidates where election_id=$1 and name=$2',
        [electionId, c.name]
      );
      if (!existing.rowCount) {
        await client.query(
          'insert into candidates (id, election_id, name) values ($1,$2,$3)',
          [newId(), electionId, c.name]
        );
      }
    }

    // ballot tokens
    const ensureToken = async (vId) => {
      await client.query(
        `insert into ballot_tokens (id, voter_id, election_id)
         values ($1,$2,$3)
         on conflict (voter_id, election_id) do nothing`,
        [newId(), vId, electionId]
      );
    };
    await ensureToken(adminId);
    await ensureToken(voterId);

    await client.query('COMMIT');
    console.log('Seed complete.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

up();
