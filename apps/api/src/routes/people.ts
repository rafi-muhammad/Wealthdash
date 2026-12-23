import { Router } from 'express';
import db from '../db/connection.js';
import { successResponse } from '../utils/helpers.js';

const router = Router();

// GET /api/people — Daftar nama orang yang pernah didaftarkan
router.get('/', (_req, res) => {
  const people = db.prepare('SELECT id, name FROM people ORDER BY name COLLATE NOCASE ASC').all();
  res.json(successResponse(people));
});

export default router;
