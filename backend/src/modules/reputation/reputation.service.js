import sql from 'mssql';
import { getPool } from '../../core/config/db.js';
import { AppError } from '../../core/errors/AppError.js';

export const REPUTATION_RULES = {
  BOOKING_COMPLETED: 0.1,
  LATE_CANCEL: -0.5,
  NO_SHOW: -1.0,
  PEER_REVIEW_POSITIVE: 0.1,
  AUTO_PENALTY_REPORT: -0.5,
};

export function computeTier(score) {
  if (score >= 4.5) return 'EXCELLENT';
  if (score >= 3.5) return 'GOOD';
  if (score >= 2.0) return 'WARNING';
  return 'RESTRICTED';
}

/**
 * Điều chỉnh điểm uy tín của người dùng trong transaction và ghi lịch sử.
 */
export async function adjustReputation({
  userId,
  delta,
  reasonCode,
  description = '',
  referenceType = null,
  referenceId = null,
  transaction = null,
}) {
  const pool = await getPool();
  const ownsTx = !transaction;
  const tx = transaction || new sql.Transaction(pool);

  if (ownsTx) {
    await tx.begin();
  }

  try {
    const userRes = await new sql.Request(tx)
      .input('userId', sql.Int, userId)
      .query(`
        SELECT user_id, ISNULL(reputation_score, 5.0) AS reputation_score
        FROM [dbo].[users]
        WHERE user_id = @userId
      `);

    if (!userRes.recordset.length) {
      throw new AppError('Không tìm thấy người dùng.', 404);
    }

    const currentScore = Number(userRes.recordset[0].reputation_score);
    const newScore = Math.max(0, Math.min(5, Number((currentScore + delta).toFixed(1))));
    const actualDelta = Number((newScore - currentScore).toFixed(1));
    const tier = computeTier(newScore);

    await new sql.Request(tx)
      .input('userId', sql.Int, userId)
      .input('newScore', sql.Decimal(3, 1), newScore)
      .input('tier', sql.VarChar(20), tier)
      .input('shouldRestrict', sql.Bit, newScore < 2.0 ? 1 : 0)
      .query(`
        UPDATE [dbo].[users]
        SET
          reputation_score = @newScore,
          reputation_tier = @tier,
          restricted_until = CASE
            WHEN @shouldRestrict = 1 THEN DATEADD(day, 7, GETDATE())
            WHEN @newScore >= 2.0 THEN NULL
            ELSE restricted_until
          END
        WHERE user_id = @userId;

        IF OBJECT_ID('dbo.customers', 'U') IS NOT NULL
        BEGIN
          UPDATE [dbo].[customers]
          SET reputation_score = @newScore, updated_at = GETDATE()
          WHERE user_id = @userId;
        END
      `);

    await new sql.Request(tx)
      .input('userId', sql.Int, userId)
      .input('delta', sql.Decimal(3, 1), actualDelta)
      .input('scoreAfter', sql.Decimal(3, 1), newScore)
      .input('reasonCode', sql.VarChar(50), reasonCode)
      .input('description', sql.NVarChar(500), description)
      .input('referenceType', sql.VarChar(50), referenceType)
      .input('referenceId', sql.Int, referenceId)
      .query(`
        INSERT INTO [dbo].[reputation_history]
          (user_id, delta, score_after, reason_code, description, reference_type, reference_id)
        VALUES
          (@userId, @delta, @scoreAfter, @reasonCode, @description, @referenceType, @referenceId)
      `);

    if (ownsTx) {
      await tx.commit();
    }

    return { userId, score: newScore, delta: actualDelta, tier };
  } catch (err) {
    if (ownsTx) {
      await tx.rollback();
    }
    throw err;
  }
}

/**
 * Lấy thông tin uy tín và lịch sử biến động điểm của người dùng.
 */
export async function getUserReputation(userId, { page = 1, limit = 20 } = {}) {
  const pool = await getPool();
  const offset = (Math.max(1, Number(page)) - 1) * Math.max(1, Number(limit));
  const safeLimit = Math.min(50, Math.max(1, Number(limit)));

  const userRes = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`
      SELECT
        user_id,
        full_name,
        avatar_url,
        ISNULL(reputation_score, 5.0) AS reputation_score,
        ISNULL(reputation_tier, 'EXCELLENT') AS reputation_tier,
        restricted_until
      FROM [dbo].[users]
      WHERE user_id = @userId
    `);

  if (!userRes.recordset.length) {
    throw new AppError('Không tìm thấy người dùng.', 404);
  }

  const historyRes = await pool
    .request()
    .input('userId', sql.Int, userId)
    .input('offset', sql.Int, offset)
    .input('limit', sql.Int, safeLimit)
    .query(`
      SELECT
        history_id, delta, score_after, reason_code, description,
        reference_type, reference_id, created_at
      FROM [dbo].[reputation_history]
      WHERE user_id = @userId
      ORDER BY created_at DESC, history_id DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

  const countRes = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`SELECT COUNT(*) AS total FROM [dbo].[reputation_history] WHERE user_id = @userId`);

  return {
    user: userRes.recordset[0],
    history: historyRes.recordset,
    pagination: {
      page: Number(page),
      limit: safeLimit,
      total: countRes.recordset[0].total,
    },
  };
}

/**
 * Đánh giá người chơi cùng trận đấu.
 */
export async function createPlayerReview({
  matchId,
  reviewerId,
  targetUserId,
  rating,
  tags = [],
  comment = '',
}) {
  if (Number(reviewerId) === Number(targetUserId)) {
    throw new AppError('Bạn không thể tự đánh giá chính mình.', 400);
  }
  if (!rating || rating < 1 || rating > 5) {
    throw new AppError('Số sao đánh giá phải từ 1 đến 5.', 400);
  }

  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();

  try {
    const dupCheck = await new sql.Request(tx)
      .input('matchId', sql.Int, matchId)
      .input('reviewerId', sql.Int, reviewerId)
      .input('targetUserId', sql.Int, targetUserId)
      .query(`
        SELECT review_id FROM [dbo].[player_reviews]
        WHERE match_id = @matchId AND reviewer_id = @reviewerId AND target_user_id = @targetUserId
      `);

    if (dupCheck.recordset.length > 0) {
      throw new AppError('Bạn đã đánh giá người chơi này trong trận đấu này rồi.', 409);
    }

    const insertRes = await new sql.Request(tx)
      .input('matchId', sql.Int, matchId)
      .input('reviewerId', sql.Int, reviewerId)
      .input('targetUserId', sql.Int, targetUserId)
      .input('rating', sql.Int, rating)
      .input('tags', sql.NVarChar(500), JSON.stringify(tags || []))
      .input('comment', sql.NVarChar(1000), comment || '')
      .query(`
        INSERT INTO [dbo].[player_reviews] (match_id, reviewer_id, target_user_id, rating, tags, comment)
        OUTPUT INSERTED.*
        VALUES (@matchId, @reviewerId, @targetUserId, @rating, @tags, @comment)
      `);

    // Cộng điểm uy tín nếu đánh giá tích cực (>= 4 sao), giới hạn tối đa 3 lần/7 ngày
    if (rating >= 4) {
      const recentBonus = await new sql.Request(tx)
        .input('targetUserId', sql.Int, targetUserId)
        .query(`
          SELECT COUNT(*) AS cnt FROM [dbo].[reputation_history]
          WHERE user_id = @targetUserId
            AND reason_code = 'PEER_REVIEW_POSITIVE'
            AND created_at >= DATEADD(day, -7, GETDATE())
        `);

      if (recentBonus.recordset[0].cnt < 3) {
        await adjustReputation({
          userId: targetUserId,
          delta: REPUTATION_RULES.PEER_REVIEW_POSITIVE,
          reasonCode: 'PEER_REVIEW_POSITIVE',
          description: `Nhận đánh giá ${rating} sao từ đồng đội`,
          referenceType: 'MATCH',
          referenceId: matchId,
          transaction: tx,
        });
      }
    }

    await tx.commit();
    return insertRes.recordset[0];
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

/**
 * Lấy danh sách đánh giá của một người chơi.
 */
export async function getPlayerReviews(targetUserId, { page = 1, limit = 20 } = {}) {
  const pool = await getPool();
  const offset = (Math.max(1, Number(page)) - 1) * Math.max(1, Number(limit));
  const safeLimit = Math.min(50, Math.max(1, Number(limit)));

  const statsRes = await pool
    .request()
    .input('targetUserId', sql.Int, targetUserId)
    .query(`
      SELECT
        COUNT(*) AS total_reviews,
        ISNULL(AVG(CAST(rating AS DECIMAL(3,2))), 0) AS average_rating
      FROM [dbo].[player_reviews]
      WHERE target_user_id = @targetUserId
    `);

  const listRes = await pool
    .request()
    .input('targetUserId', sql.Int, targetUserId)
    .input('offset', sql.Int, offset)
    .input('limit', sql.Int, safeLimit)
    .query(`
      SELECT
        r.review_id, r.match_id, r.rating, r.tags, r.comment, r.created_at,
        u.user_id AS reviewer_id, u.full_name AS reviewer_name, u.avatar_url AS reviewer_avatar
      FROM [dbo].[player_reviews] r
      JOIN [dbo].[users] u ON r.reviewer_id = u.user_id
      WHERE r.target_user_id = @targetUserId
      ORDER BY r.created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

  return {
    stats: statsRes.recordset[0],
    reviews: listRes.recordset.map((row) => ({
      ...row,
      tags: row.tags ? JSON.parse(row.tags) : [],
    })),
  };
}

/**
 * Gửi báo cáo vi phạm và tự động xử lý nếu đủ ngưỡng (>= 3 báo cáo khác nhau trong 7 ngày).
 */
export async function createViolationReport({
  reporterId,
  reportedUserId,
  referenceType = null,
  referenceId = null,
  category,
  description = '',
}) {
  if (Number(reporterId) === Number(reportedUserId)) {
    throw new AppError('Bạn không thể tự báo cáo chính mình.', 400);
  }
  if (!category) {
    throw new AppError('Vui lòng chọn loại vi phạm.', 400);
  }

  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();

  try {
    const insertRes = await new sql.Request(tx)
      .input('reporterId', sql.Int, reporterId)
      .input('reportedUserId', sql.Int, reportedUserId)
      .input('referenceType', sql.VarChar(50), referenceType)
      .input('referenceId', sql.Int, referenceId)
      .input('category', sql.VarChar(50), category)
      .input('description', sql.NVarChar(1000), description || '')
      .query(`
        INSERT INTO [dbo].[violation_reports]
          (reporter_id, reported_user_id, reference_type, reference_id, category, description, status)
        OUTPUT INSERTED.*
        VALUES
          (@reporterId, @reportedUserId, @referenceType, @referenceId, @category, @description, 'RECORDED')
      `);

    const countRes = await new sql.Request(tx)
      .input('reportedUserId', sql.Int, reportedUserId)
      .query(`
        SELECT COUNT(DISTINCT reporter_id) AS distinct_reporters
        FROM [dbo].[violation_reports]
        WHERE reported_user_id = @reportedUserId
          AND status = 'RECORDED'
          AND created_at >= DATEADD(day, -7, GETDATE())
      `);

    let autoPenalized = false;
    if (countRes.recordset[0].distinct_reporters >= 3) {
      await adjustReputation({
        userId: reportedUserId,
        delta: REPUTATION_RULES.AUTO_PENALTY_REPORT,
        reasonCode: 'AUTO_PENALTY_REPORT',
        description: 'Tự động trừ điểm do nhận nhiều báo cáo vi phạm từ cộng đồng',
        referenceType: 'REPORT',
        referenceId: insertRes.recordset[0].report_id,
        transaction: tx,
      });

      await new sql.Request(tx)
        .input('reportedUserId', sql.Int, reportedUserId)
        .query(`
          UPDATE [dbo].[violation_reports]
          SET status = 'AUTO_PENALIZED'
          WHERE reported_user_id = @reportedUserId AND status = 'RECORDED'
        `);
      autoPenalized = true;
    }

    await tx.commit();
    return { report: insertRes.recordset[0], autoPenalized };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

/**
 * Đánh giá cơ sở sân. Mỗi người chơi chỉ có một đánh giá cho mỗi cơ sở,
 * gửi lại sẽ cập nhật đánh giá cũ.
 */
export async function createFacilityReview({ facilityId, reviewerId, rating, tags = [], comment = '' }) {
  if (!facilityId) {
    throw new AppError('Thiếu thông tin cơ sở sân cần đánh giá.', 400);
  }
  if (!rating || rating < 1 || rating > 5) {
    throw new AppError('Số sao đánh giá phải từ 1 đến 5.', 400);
  }

  const pool = await getPool();

  const facilityRes = await pool
    .request()
    .input('facilityId', sql.Int, facilityId)
    .query('SELECT facility_id FROM [dbo].[facilities] WHERE facility_id = @facilityId');

  if (facilityRes.recordset.length === 0) {
    throw new AppError('Không tìm thấy cơ sở sân cần đánh giá.', 404);
  }

  const tagsJson = JSON.stringify(tags || []);

  const existingRes = await pool
    .request()
    .input('facilityId', sql.Int, facilityId)
    .input('reviewerId', sql.Int, reviewerId)
    .query(`
      SELECT review_id FROM [dbo].[facility_reviews]
      WHERE facility_id = @facilityId AND reviewer_id = @reviewerId
    `);

  if (existingRes.recordset.length > 0) {
    const updatedRes = await pool
      .request()
      .input('reviewId', sql.Int, existingRes.recordset[0].review_id)
      .input('rating', sql.Int, rating)
      .input('tags', sql.NVarChar(500), tagsJson)
      .input('comment', sql.NVarChar(1000), comment || '')
      .query(`
        UPDATE [dbo].[facility_reviews]
        SET rating = @rating, tags = @tags, comment = @comment, updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE review_id = @reviewId
      `);

    return { ...updatedRes.recordset[0], updated: true };
  }

  const insertedRes = await pool
    .request()
    .input('facilityId', sql.Int, facilityId)
    .input('reviewerId', sql.Int, reviewerId)
    .input('rating', sql.Int, rating)
    .input('tags', sql.NVarChar(500), tagsJson)
    .input('comment', sql.NVarChar(1000), comment || '')
    .query(`
      INSERT INTO [dbo].[facility_reviews] (facility_id, reviewer_id, rating, tags, comment)
      OUTPUT INSERTED.*
      VALUES (@facilityId, @reviewerId, @rating, @tags, @comment)
    `);

  return { ...insertedRes.recordset[0], updated: false };
}

/**
 * Điểm đánh giá trung bình và danh sách đánh giá của một cơ sở sân.
 */
export async function getFacilityReviews(facilityId, { page = 1, limit = 20 } = {}) {
  const pool = await getPool();
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;

  const statsRes = await pool
    .request()
    .input('facilityId', sql.Int, facilityId)
    .query(`
      SELECT
        COUNT(*) AS total_reviews,
        ISNULL(AVG(CAST(rating AS DECIMAL(3,2))), 0) AS average_rating
      FROM [dbo].[facility_reviews]
      WHERE facility_id = @facilityId
    `);

  const listRes = await pool
    .request()
    .input('facilityId', sql.Int, facilityId)
    .input('offset', sql.Int, offset)
    .input('limit', sql.Int, safeLimit)
    .query(`
      SELECT
        r.review_id, r.rating, r.tags, r.comment, r.created_at, r.updated_at,
        u.user_id AS reviewer_id, u.full_name AS reviewer_name, u.avatar_url AS reviewer_avatar
      FROM [dbo].[facility_reviews] r
      JOIN [dbo].[users] u ON r.reviewer_id = u.user_id
      WHERE r.facility_id = @facilityId
      ORDER BY r.created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

  return {
    stats: {
      total_reviews: statsRes.recordset[0]?.total_reviews || 0,
      average_rating: Number(statsRes.recordset[0]?.average_rating || 0),
    },
    reviews: listRes.recordset.map((row) => ({
      ...row,
      tags: row.tags ? JSON.parse(row.tags) : [],
    })),
    pagination: { page: safePage, limit: safeLimit, total: statsRes.recordset[0]?.total_reviews || 0 },
  };
}
