const pool = require("../../config/database");

const createLogs = async ({
    type,
    category,
    priority = "NORMAL",
    recipients,
    recipientRole = null,
    recipientId = null,
    clubId = null,
    provider,
    idempotencyKey = null
}) => {
    if (!Array.isArray(recipients) || recipients.length === 0) {
        throw new Error("Email log recipients are required");
    }

    const result = await pool.query(
        `INSERT INTO public.email_logs
        (
            email_type,
            category,
            priority,
            recipient_email,
            recipient_role,
            recipient_id,
            club_id,
            provider,
            idempotency_key,
            status
        )
        SELECT
            $1,
            $2,
            $3,
            recipient,
            $5,
            $6,
            $7,
            $8,
            $9,
            'PENDING'
        FROM UNNEST($4::text[]) AS r(recipient)
        RETURNING id, recipient_email`,
        [
            type,
            category,
            priority,
            recipients,
            recipientRole,
            recipientId,
            clubId,
            provider,
            idempotencyKey
        ]
    );

    return result.rows;
};

const markAccepted = async ({ logIds, messageId }) => {
    if (!Array.isArray(logIds) || logIds.length === 0) return [];

    const result = await pool.query(
        `UPDATE public.email_logs
         SET status = 'ACCEPTED',
             provider_message_id = $1,
             accepted_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP,
             error_code = NULL,
             error_status_code = NULL
         WHERE id = ANY($2::bigint[])
           AND status = 'PENDING'
         RETURNING id, status, provider_message_id`,
        [messageId, logIds]
    );

    return result.rows;
};

const markFailed = async ({
    logIds,
    errorCode = "EMAIL_SEND_FAILED",
    errorStatusCode = null
}) => {
    if (!Array.isArray(logIds) || logIds.length === 0) return [];

    const safeErrorCode =
        typeof errorCode === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(errorCode)
            ? errorCode
            : "EMAIL_SEND_FAILED";
    const safeStatusCode =
        Number.isInteger(errorStatusCode) && errorStatusCode >= 100 && errorStatusCode <= 599
            ? errorStatusCode
            : null;

    const result = await pool.query(
        `UPDATE public.email_logs
         SET status = 'FAILED',
             error_code = $1,
             error_status_code = $2,
             failed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ANY($3::bigint[])
           AND status = 'PENDING'
         RETURNING id, status, error_code`,
        [safeErrorCode, safeStatusCode, logIds]
    );

    return result.rows;
};

const markDisabled = async (logIds) => {
    if (!Array.isArray(logIds) || logIds.length === 0) return [];

    const result = await pool.query(
        `UPDATE public.email_logs
         SET status = 'DISABLED',
             error_code = 'EMAIL_DISABLED',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ANY($1::bigint[])
           AND status = 'PENDING'
         RETURNING id, status`,
        [logIds]
    );

    return result.rows;
};

module.exports = {
    createLogs,
    markAccepted,
    markFailed,
    markDisabled
};
