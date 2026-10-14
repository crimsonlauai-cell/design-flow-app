import mysql from 'mysql2/promise';

// Thin wrapper so routes depend on { query, one, tx } rather than on mysql2.
// query() returns rows for SELECT and the result header for INSERT/UPDATE/DELETE.
export function createDb(dbConfig) {
  const pool = mysql.createPool({
    ...dbConfig,
    waitForConnections: true,
    connectionLimit: 10,
    timezone: 'Z',
    dateStrings: ['DATE'],
    charset: 'utf8mb4',
  });

  pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });

  const wrap = (runner) => ({
    async query(sql, params) {
      const [result] = await runner.query(sql, params);
      return result;
    },
    async one(sql, params) {
      const [rows] = await runner.query(sql, params);
      return rows[0] || null;
    },
  });

  return {
    ...wrap(pool),
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const out = await fn(wrap(conn));
        await conn.commit();
        return out;
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}
