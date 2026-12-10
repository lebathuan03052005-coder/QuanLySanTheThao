import sql from 'mssql';
import dotenv from 'dotenv';

dotenv.config();

/** @type {sql.config} */
const dbConfig = {
  server: process.env.DB_SERVER,
  port: parseInt(process.env.DB_PORT || '1433'),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: {
    encrypt: true,
    trustServerCertificate: true,
    // Toàn bộ cột DATETIME được ghi/đọc theo giờ địa phương của SQL Server
    // (GETDATE()). Nếu để mặc định useUTC = true, các giá trị Date do Node gửi
    // xuống bị quy đổi sang UTC trong khi GETDATE() vẫn trả giờ địa phương
    // -> lệch 7 tiếng: kèo vừa tạo bị coi là đã qua giờ và tự động EXPIRED.
    useUTC: false,
  },
  pool: {
    max: 50,
    min: 0,
    idleTimeoutMillis: 30000,
  },
};

/** @type {sql.ConnectionPool | null} */
let pool = null;

/**
 * Lấy hoặc khởi tạo connection pool đến SQL Server.
 * Không tự động chạy DDL/DML khi khởi động server (đã tách sang `npm run db:migrate`).
 * @returns {Promise<sql.ConnectionPool>}
 */
export async function getPool() {
  if (!pool) {
    pool = await sql.connect(dbConfig);
    console.log('Kết nối SQL Server thành công.');
  }
  return pool;
}

export default sql;
