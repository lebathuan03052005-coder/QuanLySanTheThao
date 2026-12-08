/**
 * ĐỒNG BỘ ẢNH SÂN VỀ MỘT NGUỒN DUY NHẤT: cột [courts].[images] trong DB.
 *
 * - Sân đã có ảnh thật sự tồn tại (ví dụ ảnh chủ sân tải lên trong /uploads/...) thì GIỮ NGUYÊN.
 * - Sân chưa có ảnh hoặc ảnh hỏng thì gán ảnh riêng đã tạo sẵn: /courts/court-<court_id>.jpg
 *   (chỉ gán khi file thật sự tồn tại trong app/public/courts).
 * - Sân không có file ảnh riêng thì để NULL.
 *
 * Cách chạy:
 *   node --env-file=.env src/scripts/sync_court_images.js          (chạy thử)
 *   node --env-file=.env src/scripts/sync_court_images.js --apply  (ghi thật)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool } from '../core/config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../..');
const APP_PUBLIC_DIR = path.resolve(BACKEND_DIR, '../app/public');
const UPLOADS_DIR = path.resolve(BACKEND_DIR, 'uploads');

const APPLY = process.argv.includes('--apply');

function parseImages(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  const trimmed = String(raw).trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch {
      // thử tách theo dấu phẩy bên dưới
    }
  }
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function imageExists(url) {
  const p = String(url || '').trim();
  if (!p) return false;
  if (/^(https?:|data:|blob:)/i.test(p)) return true;
  if (p.startsWith('/uploads/')) {
    return fs.existsSync(path.join(UPLOADS_DIR, p.slice('/uploads/'.length)));
  }
  if (p.startsWith('/')) {
    return fs.existsSync(path.join(APP_PUBLIC_DIR, p.slice(1)));
  }
  return false;
}

async function main() {
  const pool = await getPool();
  const res = await pool.request().query(`
    SELECT [court_id], [court_name], [images]
    FROM [dbo].[courts]
    ORDER BY [court_id] ASC
  `);

  const plan = [];
  for (const court of res.recordset) {
    const current = parseImages(court.images);
    const hasValidCurrent = current.length > 0 && current.every(imageExists);
    const ownUrl = `/courts/court-${court.court_id}.jpg`;
    const hasOwnFile = fs.existsSync(path.join(APP_PUBLIC_DIR, ownUrl.slice(1)));

    if (hasValidCurrent) {
      plan.push({ ...court, action: 'keep', after: court.images });
    } else if (hasOwnFile) {
      plan.push({ ...court, action: 'set', after: ownUrl });
    } else {
      plan.push({ ...court, action: 'null', after: null });
    }
  }

  const keep = plan.filter((p) => p.action === 'keep');
  const set = plan.filter((p) => p.action === 'set');
  const nul = plan.filter((p) => p.action === 'null');
  const changed = plan.filter((p) => p.action !== 'keep');

  console.log('================ ĐỒNG BỘ ẢNH SÂN VÀO DB ================');
  console.log(`Chế độ: ${APPLY ? 'GHI THẬT (--apply)' : 'CHẠY THỬ (dry-run)'}`);
  console.log(`Tổng số sân: ${plan.length}`);
  console.log(`Giữ ảnh hiện có (hợp lệ): ${keep.length}`);
  console.log(`Gán ảnh riêng /courts/court-<id>.jpg: ${set.length}`);
  console.log(`Không có ảnh (NULL): ${nul.length}`);
  console.log('');

  if (changed.length > 0) {
    for (const p of changed) {
      console.log(`#${p.court_id} ${p.court_name}: ${p.images || '(trống)'} → ${p.after || 'NULL'}`);
    }
    console.log('');
  }

  if (!APPLY) {
    console.log('Chưa ghi gì vào DB. Chạy lại với --apply để áp dụng.');
    return;
  }
  if (changed.length === 0) {
    console.log('DB đã ở trạng thái mong muốn, không cần cập nhật.');
    return;
  }

  const backupPath = path.join(
    os.tmpdir(),
    `court_images_sync_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  );
  fs.writeFileSync(
    backupPath,
    JSON.stringify(changed.map(({ court_id, court_name, images }) => ({ court_id, court_name, images })), null, 2)
  );
  console.log(`Đã sao lưu giá trị cũ: ${backupPath}`);

  for (const p of changed) {
    await pool.request()
      .input('courtId', p.court_id)
      .input('images', p.after)
      .query('UPDATE [dbo].[courts] SET [images] = @images, [updated_at] = GETDATE() WHERE [court_id] = @courtId');
  }
  console.log(`Đã cập nhật ${changed.length} sân.`);

  const verify = await pool.request().query(`
    SELECT [court_id], [images] FROM [dbo].[courts]
  `);
  const broken = verify.recordset.filter((r) =>
    parseImages(r.images).some((img) => !imageExists(img))
  );
  const withImage = verify.recordset.filter((r) => parseImages(r.images).length > 0);
  console.log(`Sau khi đồng bộ: ${withImage.length}/${verify.recordset.length} sân có ảnh, ${broken.length} sân còn ảnh hỏng.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('LỖI:', err);
    process.exit(1);
  });
