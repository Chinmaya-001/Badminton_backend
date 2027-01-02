const pool = require("../../config/database");
const emailService = require("./emailService");

const enqueueEmail = async ({
    db = pool,
    type,
    to,
    data,
    idempotencyKey
}) => {
    const result = await db.query(
        `INSERT INTO public.email_outbox
            (email_type, recipient_email, payload, idempotency_key)
         VALUES ($1, $2, $3::jsonb, $4)
         RETURNING id`,
        [type, to, JSON.stringify(data), idempotencyKey]
    );

    return result.rows[0];
};

const processPendingEmails = async (limit = 10) => {
    const result = await pool.query(
        `WITH picked AS (
            SELECT id
            FROM public.email_outbox
            WHERE status IN ('PENDING', 'FAILED')
            ORDER BY created_at, id
            FOR UPDATE SKIP LOCKED
            LIMIT $1
        )
        UPDATE public.email_outbox o
        SET status = 'PROCESSING',
            attempts = o.attempts + 1
        FROM picked
        WHERE o.id = picked.id
        RETURNING o.id, o.email_type, o.recipient_email, o.payload,
                  o.attempts`,
        [limit]
    );

    for (const email of result.rows) {
        try {
            const sendResult = await emailService.send({
                to: email.recipient_email,
                type: email.email_type,
                data: email.payload,
                recipientRole: email.payload.recipientRole || null,
                recipientId: email.payload.recipientId || null,
                clubId: email.payload.clubId || null,
                idempotencyKey: email.payload.emailLogIdempotencyKey || null
            });

            if (!sendResult.success) {
                throw new Error(sendResult.error?.code || "EMAIL_SEND_FAILED");
            }

            await pool.query(
                `UPDATE public.email_outbox
                 SET status = 'SENT',
                     processed_at = CURRENT_TIMESTAMP,
                     last_error = NULL,
                     payload = '{}'::jsonb
                 WHERE id = $1`,
                [email.id]
            );
        } catch (error) {
            await pool.query(
                `UPDATE public.email_outbox
                 SET status = 'FAILED',
                     last_error = $2
                 WHERE id = $1`,
                [email.id, error.message || "Email delivery failed"]
            );
        }
    }

    return result.rows.length;
};

module.exports = {
    enqueueEmail,
    processPendingEmails
};
