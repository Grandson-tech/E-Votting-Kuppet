import express from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/uuid.js';
import { buildVoteBlockHash } from '../utils/hash.js';

const router = express.Router();

router.post('/cast', requireAuth, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { election_id, candidate_id, ciphertext, signature } = req.body || {};
    if (!election_id || !candidate_id) {
      return res.status(400).json({ ok: false, message: 'election_id and candidate_id required' });
    }

    await client.query('BEGIN');

    const elect = await client.query('select status from elections where id = $1', [election_id]);
    if (!elect.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }
    if (elect.rows[0].status !== 'open') {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, message: 'Election not open' });
    }

    const token = await client.query(
      'select id, spent from ballot_tokens where voter_id = $1 and election_id = $2 for update',
      [req.user.sub, election_id]
    );
    if (!token.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, message: 'No ballot token for voter' });
    }
    if (token.rows[0].spent) {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, message: 'Vote already cast' });
    }

    const ballotId = newId();
    const ballotInsert = await client.query(
      `insert into ballots (id, election_id, candidate_id, token_id, ciphertext, signature)
       values ($1,$2,$3,$4,$5,$6)
       returning cast_at`,
      [ballotId, election_id, candidate_id, token.rows[0].id, ciphertext || null, signature || null]
    );
    await client.query('update ballot_tokens set spent = true, spent_at = now() where id = $1', [token.rows[0].id]);

    // Serialize block creation per election so block_index stays strictly ordered.
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [election_id]);
    const lastBlock = await client.query(
      `select block_index, block_hash
       from vote_blocks
       where election_id = $1
       order by block_index desc
       limit 1
       for update`,
      [election_id]
    );

    const blockIndex = lastBlock.rowCount ? Number(lastBlock.rows[0].block_index) + 1 : 0;
    const prevHash = lastBlock.rowCount
      ? lastBlock.rows[0].block_hash
      : 'GENESIS';
    const castAtIso = new Date(ballotInsert.rows[0].cast_at).toISOString();
    const blockHash = buildVoteBlockHash({
      electionId: election_id,
      blockIndex,
      prevHash,
      ballotId,
      candidateId: candidate_id,
      castAtIso,
    });

    await client.query(
      `insert into vote_blocks (id, election_id, ballot_id, block_index, prev_hash, block_hash, payload)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        newId(),
        election_id,
        ballotId,
        blockIndex,
        prevHash,
        blockHash,
        {
          ballot_id: ballotId,
          candidate_id,
          cast_at: castAtIso,
        },
      ]
    );

    await client.query(
      'insert into audit_log (actor, action, meta, hash, prev_hash) values ($1,$2,$3,$4,$5)',
      [req.user.sub, 'vote_cast', { election_id, candidate_id, block_index: blockIndex, block_hash: blockHash }, null, null]
    );

    await client.query('COMMIT');
    return res.json({ ok: true, ballot_id: ballotId, block_index: blockIndex, block_hash: blockHash });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.get('/blockchain/:electionId', requireAuth, async (req, res, next) => {
  try {
    const { electionId } = req.params;
    const { rows } = await pool.query(
      `select block_index, prev_hash, block_hash, payload, created_at
       from vote_blocks
       where election_id = $1
       order by block_index asc`,
      [electionId]
    );

    let valid = true;
    let reason = null;
    for (let i = 0; i < rows.length; i += 1) {
      const block = rows[i];
      const expectedPrev = i === 0 ? 'GENESIS' : rows[i - 1].block_hash;
      if (block.prev_hash !== expectedPrev) {
        valid = false;
        reason = `Broken prev_hash link at block_index ${block.block_index}`;
        break;
      }

      const payload = block.payload || {};
      const expectedHash = buildVoteBlockHash({
        electionId,
        blockIndex: Number(block.block_index),
        prevHash: block.prev_hash,
        ballotId: payload.ballot_id,
        candidateId: payload.candidate_id,
        castAtIso: payload.cast_at,
      });

      if (block.block_hash !== expectedHash) {
        valid = false;
        reason = `Hash mismatch at block_index ${block.block_index}`;
        break;
      }
    }

    return res.json({
      ok: true,
      election_id: electionId,
      total_blocks: rows.length,
      valid,
      reason,
      tip_hash: rows.length ? rows[rows.length - 1].block_hash : null,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/results/:electionId', requireAuth, async (req, res, next) => {
  try {
    const { electionId } = req.params;
    const election = await pool.query(
      'select id, name, status, starts_at, ends_at, archived, finalized_at from elections where id = $1',
      [electionId]
    );
    if (!election.rowCount) {
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }
    const { rows } = await pool.query(
      `select c.id as candidate_id, c.name, coalesce(r.votes,0) as votes
       from candidates c
       left join election_results r on r.candidate_id = c.id
       where c.election_id = $1`,
      [electionId]
    );
    return res.json({ ok: true, election: election.rows[0], results: rows });
  } catch (err) {
    return next(err);
  }
});

// List elections
router.get('/elections', requireAuth, async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `select id, name, status, starts_at, ends_at, archived, finalized_at
       from elections
       where archived = false
       order by created_at desc`
    );
    return res.json({ ok: true, elections: rows });
  } catch (err) {
    return next(err);
  }
});

// Candidates for an election
router.get('/elections/:id/candidates', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      'select id, name, manifesto from candidates where election_id = $1 order by created_at',
      [id]
    );
    return res.json({ ok: true, candidates: rows });
  } catch (err) {
    return next(err);
  }
});

export default router;
