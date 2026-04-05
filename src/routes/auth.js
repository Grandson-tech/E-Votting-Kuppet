import express from 'express';
import { randomInt } from 'crypto';
import { pool } from '../db/pool.js';
import { signAccess } from '../utils/jwt.js';
import { newId } from '../utils/uuid.js';
import { autoIssueTokensForVoterOpenElections } from '../services/tokenService.js';

const router = express.Router();

// Simple in-memory OTP store (dev use)
const otpStore = new Map(); // key: email, value: { code, expires, sentAt, typing_pattern }

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;

const generateCode = () => randomInt(100000, 999999).toString();

router.post('/request-otp', async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ ok: false, message: 'Email required' });

    const { rows } = await pool.query('select id, name, is_admin from voters where email = $1', [email]);
    if (!rows.length) return res.status(404).json({ ok: false, message: 'Voter not found' });

    const now = Date.now();
    const existing = otpStore.get(email);

    if (existing && existing.expires > now) {
      const elapsed = now - existing.sentAt;
      if (elapsed < OTP_COOLDOWN_MS) {
        const retryAfterMs = OTP_COOLDOWN_MS - elapsed;
        const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
        return res.status(429).json({
          ok: false,
          message: 'Please wait 60 seconds before requesting a new code.',
          retry_after_seconds: retryAfterSeconds,
        });
      }

      // Resend the same valid OTP to avoid in-flight code mismatches.
      existing.sentAt = now;
      otpStore.set(email, existing);
      return res.json({ ok: true, message: 'OTP resent (dev mode)', code: existing.code });
    }

    const code = generateCode();
    const expires = now + OTP_TTL_MS;
    otpStore.set(email, {
      code,
      expires,
      sentAt: now,
      typing_pattern: null,
    });

    // Dev: return code in response; in production send via email/SMS
    return res.json({ ok: true, message: 'OTP generated (dev mode)', code });
  } catch (err) {
    return next(err);
  }
});

router.post('/verify-otp', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { email, code } = req.body || {};
    if (!email || !code) return res.status(400).json({ ok: false, message: 'Email and code required' });

    const entry = otpStore.get(email);
    if (!entry || entry.expires < Date.now() || entry.code !== code) {
      return res.status(401).json({ ok: false, message: 'Invalid or expired code' });
    }

    await client.query('BEGIN');

    const { rows } = await client.query('select id, name, is_admin from voters where email = $1', [email]);
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, message: 'Voter not found' });
    }

    const voter = rows[0];
    otpStore.delete(email);

    // Auto-token logic: when a teacher logs in, make sure they have tokens
    // for all currently open elections they are eligible for.
    const tokenStats = await autoIssueTokensForVoterOpenElections(client, voter.id);

    await client.query('COMMIT');

    const token = signAccess({
      sub: voter.id,
      name: voter.name,
      is_admin: voter.is_admin,
    });

    return res.json({
      ok: true,
      token,
      auto_tokens_issued: tokenStats.tokens_issued,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// Dev helper: create voter quickly
router.post('/dev/create-voter', async (req, res, next) => {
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
      return res.status(409).json({ ok: false, message: 'Voter already exists' });
    }
    return next(err);
  } finally {
    client.release();
  }
});

export default router;
