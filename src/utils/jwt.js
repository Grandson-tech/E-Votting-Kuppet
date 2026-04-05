import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const ACCESS_TTL = '1h';

export const signAccess = (payload) =>
  jwt.sign(payload, env.jwtSecret, { expiresIn: ACCESS_TTL });

export const verifyAccess = (token) => jwt.verify(token, env.jwtSecret);
