import express from 'express';
import { pool } from '../db/pool.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { newId } from '../utils/uuid.js';
import {
  autoIssueTokensForOpenElection,
  autoIssueTokensForVoterOpenElections,
} from '../services/tokenService.js';

const router = express.Router();

// Create election
router.post('/elections', requireAuth, requireAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { name, starts_at, ends_at, status } = req.body || {};
    if (!name) return res.status(400).json({ ok: false, message: 'Name required' });

    await client.query('BEGIN');

    const id = newId();
    await client.query(
      'insert into elections (id, name, starts_at, ends_at, status) values ($1,$2,$3,$4,$5)',
      [id, name, starts_at || null, ends_at || null, status || 'draft']
    );

    let tokenStats = { tokens_issued: 0 };
    if ((status || 'draft') === 'open') {
      tokenStats = await autoIssueTokensForOpenElection(client, id);
    }

    await client.query('COMMIT');

    return res.json({
      ok: true,
      id,
      auto_tokens_issued: tokenStats.tokens_issued,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Create candidate
router.post('/candidates', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { election_id, name, manifesto } = req.body || {};
    if (!election_id || !name) return res.status(400).json({ ok: false, message: 'election_id and name required' });
    const id = newId();
    await pool.query(
      'insert into candidates (id, election_id, name, manifesto) values ($1,$2,$3,$4)',
      [id, election_id, name, manifesto || null]
    );
    return res.json({ ok: true, id });
  } catch (err) {
    return next(err);
  }
});

// Delete candidate (blocked once votes exist)
router.delete('/candidates/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const used = await pool.query(
      'select count(*)::int as cnt from ballots where candidate_id = $1',
      [id]
    );
    if (used.rows[0].cnt > 0) {
      return res.status(409).json({ ok: false, message: 'Candidate already has votes and cannot be deleted' });
    }

    const deleted = await pool.query(
      'delete from candidates where id = $1 returning id, election_id',
      [id]
    );
    if (!deleted.rowCount) {
      return res.status(404).json({ ok: false, message: 'Candidate not found' });
    }
    return res.json({ ok: true, candidate: deleted.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// Create voter
router.post('/voters', requireAuth, requireAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kuppet_id, name, email, phone, is_admin } = req.body || {};
    if (!kuppet_id || !name || !email) {
      return res.status(400).json({ ok: false, message: 'kuppet_id, name, email required' });
    }

    await client.query('BEGIN');

    const id = newId();
    await client.query(
      'insert into voters (id, kuppet_id, name, email, phone, is_admin) values ($1,$2,$3,$4,$5,$6)',
      [id, kuppet_id, name, email, phone || null, Boolean(is_admin)]
    );

    const tokenStats = await autoIssueTokensForVoterOpenElections(client, id);

    await client.query('COMMIT');

    return res.json({
      ok: true,
      id,
      auto_tokens_issued: tokenStats.tokens_issued,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ ok: false, message: 'Duplicate kuppet_id or email' });
    }
    return next(err);
  } finally {
    client.release();
  }
});

// Issue ballot token for a voter/election
router.post('/tokens', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { voter_id, election_id } = req.body || {};
    if (!voter_id || !election_id) {
      return res.status(400).json({ ok: false, message: 'voter_id and election_id required' });
    }
    const id = newId();
    await pool.query(
      `insert into ballot_tokens (id, voter_id, election_id)
       values ($1,$2,$3)
       on conflict (voter_id, election_id) do update set issued_at = now()
       returning id`,
      [id, voter_id, election_id]
    );
    return res.json({ ok: true, id });
  } catch (err) {
    return next(err);
  }
});

// Set election status
router.post('/elections/:id/status', requireAuth, requireAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { status } = req.body || {};
    if (!['draft', 'open', 'closed'].includes(status)) {
      return res.status(400).json({ ok: false, message: 'status must be draft|open|closed' });
    }

    await client.query('BEGIN');

    const election = await client.query(
      'select id, archived from elections where id = $1 for update',
      [id]
    );
    if (!election.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }
    if (status === 'open' && election.rows[0].archived) {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, message: 'Cannot open an archived election' });
    }

    await client.query('update elections set status = $1 where id = $2', [status, id]);

    let tokenStats = { tokens_issued: 0 };
    if (status === 'open') {
      tokenStats = await autoIssueTokensForOpenElection(client, id);
    }

    await client.query('COMMIT');
    return res.json({
      ok: true,
      auto_tokens_issued: tokenStats.tokens_issued,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Update election metadata (name/period/status)
router.patch('/elections/:id', requireAuth, requireAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { name, starts_at, ends_at, status, archived } = req.body || {};
    const hasStartsAt = Object.prototype.hasOwnProperty.call(req.body || {}, 'starts_at');
    const hasEndsAt = Object.prototype.hasOwnProperty.call(req.body || {}, 'ends_at');

    await client.query('BEGIN');

    const existing = await client.query('select id from elections where id = $1 for update', [id]);
    if (!existing.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }

    if (status && !['draft', 'open', 'closed'].includes(status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, message: 'status must be draft|open|closed' });
    }

    await client.query(
      `update elections
       set name = coalesce($1, name),
           starts_at = case when $2::boolean then $3::timestamptz else starts_at end,
           ends_at = case when $4::boolean then $5::timestamptz else ends_at end,
           status = coalesce($6, status),
           archived = case when $7::boolean is not null then $7 else archived end
       where id = $8`,
      [
        name || null,
        hasStartsAt,
        starts_at || null,
        hasEndsAt,
        ends_at || null,
        status || null,
        typeof archived === 'boolean' ? archived : null,
        id,
      ]
    );

    const { rows } = await client.query(
      'select id, name, status, starts_at, ends_at, archived, finalized_at from elections where id = $1',
      [id]
    );

    let tokenStats = { tokens_issued: 0 };
    if (rows[0].status === 'open' && !rows[0].archived) {
      tokenStats = await autoIssueTokensForOpenElection(client, id);
    }

    await client.query('COMMIT');

    return res.json({
      ok: true,
      election: rows[0],
      auto_tokens_issued: tokenStats.tokens_issued,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Delete election
router.delete('/elections/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const withVotes = await pool.query(
      'select count(*)::int as cnt from ballots where election_id = $1',
      [id]
    );
    if (withVotes.rows[0].cnt > 0) {
      return res.status(409).json({
        ok: false,
        message: 'Election has recorded votes. Close/archive it instead of deleting.',
      });
    }
    const deleted = await pool.query('delete from elections where id = $1 returning id', [id]);
    if (!deleted.rowCount) {
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }
    return res.json({ ok: true, id: deleted.rows[0].id });
  } catch (err) {
    return next(err);
  }
});

// List voters for admin UI helpers
router.get('/voters', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      'select id, name, email, kuppet_id from voters order by created_at desc'
    );
    return res.json({ ok: true, voters: rows });
  } catch (err) {
    return next(err);
  }
});

// List elections for admin pages
router.get('/elections', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      'select id, name, status, starts_at, ends_at, archived, finalized_at, created_at from elections order by created_at desc'
    );
    return res.json({ ok: true, elections: rows });
  } catch (err) {
    return next(err);
  }
});

// Live results for all elections in one call
router.get('/results/all', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `select
         e.id as election_id,
         e.name as election_name,
         e.status,
         e.starts_at,
         e.ends_at,
         e.archived,
         e.finalized_at,
         c.id as candidate_id,
         c.name as candidate_name,
         coalesce(er.votes, 0) as votes
       from elections e
       left join candidates c on c.election_id = e.id
       left join election_results er on er.election_id = e.id and er.candidate_id = c.id
       order by e.created_at desc, c.created_at asc`
    );
    return res.json({ ok: true, rows });
  } catch (err) {
    return next(err);
  }
});

// Finalize election: close it and snapshot winners ranked by votes.
router.post('/elections/:id/finalize', requireAuth, requireAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');

    const election = await client.query(
      'select id, status from elections where id = $1 for update',
      [id]
    );
    if (!election.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }

    const { rows: candidateRows } = await client.query(
      `select
         c.id as candidate_id,
         c.name as candidate_name,
         coalesce(er.votes, 0)::bigint as votes
       from candidates c
       left join election_results er on er.election_id = c.election_id and er.candidate_id = c.id
       where c.election_id = $1
       order by coalesce(er.votes, 0) desc, c.created_at asc`,
      [id]
    );

    if (!candidateRows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, message: 'No candidates in this election' });
    }

    await client.query('delete from election_winners where election_id = $1', [id]);

    const topVotes = Number(candidateRows[0].votes);
    let currentRank = 1;
    let previousVotes = Number(candidateRows[0].votes);

    for (let i = 0; i < candidateRows.length; i += 1) {
      const row = candidateRows[i];
      const votes = Number(row.votes);
      if (i > 0 && votes < previousVotes) {
        currentRank += 1;
      }
      previousVotes = votes;

      await client.query(
        `insert into election_winners (id, election_id, candidate_id, votes, rank, is_winner)
         values ($1,$2,$3,$4,$5,$6)`,
        [newId(), id, row.candidate_id, votes, currentRank, votes === topVotes]
      );
    }

    await client.query(
      `update elections
       set status = 'closed',
           finalized_at = now()
       where id = $1`,
      [id]
    );

    await client.query('COMMIT');

    const { rows: winners } = await pool.query(
      `select ew.candidate_id, c.name as candidate_name, ew.votes, ew.rank, ew.is_winner, ew.decided_at
       from election_winners ew
       join candidates c on c.id = ew.candidate_id
       where ew.election_id = $1
       order by ew.rank asc, ew.votes desc, c.name asc`,
      [id]
    );

    return res.json({ ok: true, election_id: id, winners });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

router.get('/elections/:id/winners', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `select ew.candidate_id, c.name as candidate_name, ew.votes, ew.rank, ew.is_winner, ew.decided_at
       from election_winners ew
       join candidates c on c.id = ew.candidate_id
       where ew.election_id = $1
       order by ew.rank asc, ew.votes desc, c.name asc`,
      [id]
    );
    return res.json({ ok: true, election_id: id, winners: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/elections/:id/archive', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;
    const updated = await pool.query(
      `update elections
       set archived = true,
           status = 'closed'
       where id = $1
       returning id, name, status, archived, finalized_at`,
      [id]
    );
    if (!updated.rowCount) {
      return res.status(404).json({ ok: false, message: 'Election not found' });
    }
    return res.json({ ok: true, election: updated.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// Audit log fetch
router.get('/audit', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const { rows } = await pool.query('select id, actor, action, meta, created_at from audit_log order by id desc limit 100');
    return res.json({ ok: true, audit: rows });
  } catch (err) {
    return next(err);
  }
});

export default router;
