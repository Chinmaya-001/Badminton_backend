const pool = require("../config/database");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");

const { encryptClubCode } = require("../utils/clubCodeEncryption");
const { EMAIL_TYPES } = require("../services/email/emailTypes");
const {
    enqueueEmail,
    processPendingEmails
} = require("../services/email/emailOutboxService");

const allowedStatuses = new Set([
    "PENDING",
    "REVIEWED",
    "APPROVED",
    "REJECTED"
]);

const isValidRequestId = value => /^[1-9]\d{0,18}$/.test(String(value));

const getRequestId = req => {
    const { requestId } = req.params;

    return isValidRequestId(requestId) ? requestId : null;
};

const approveClubRequest = async (req, res) => {
    const requestId = getRequestId(req);

    if (!requestId) {
        return res.status(400).json({
            success: false,
            message: "Invalid club request ID"
        });
    }

    let client;

    try {
        client = await pool.connect();
        await client.query("BEGIN");

        const requestResult = await client.query(
            `SELECT *
             FROM public.club_requests
             WHERE id = $1
             FOR UPDATE`,
            [requestId]
        );

        if (requestResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                success: false,
                message: "Club request not found"
            });
        }

        const request = requestResult.rows[0];

        if (request.status !== "PENDING") {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: `Club request is already ${request.status.toLowerCase()}`
            });
        }

        const existingAdmin = await client.query(
            `SELECT id
             FROM public.admins
             WHERE LOWER(email) = LOWER($1)
             LIMIT 1`,
            [request.admin_email]
        );

        if (existingAdmin.rows.length > 0) {
            await client.query("ROLLBACK");
            return res.status(409).json({
                success: false,
                message: "An account with the administrator email already exists"
            });
        }

        const clubCode = `SHX-${crypto.randomBytes(16).toString("hex").toUpperCase()}`;
        const clubCodePrefix = clubCode.substring(0, 10);
        const clubCodeHash = await bcrypt.hash(clubCode, 12);
        const clubCodeEncrypted = JSON.stringify(encryptClubCode(clubCode));

        const clubResult = await client.query(
            `INSERT INTO public.clubs
            (
                name,
                description,
                address,
                city,
                club_code_hash,
                club_code_prefix,
                club_code_encrypted,
                status
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')
            RETURNING id, name, status`,
            [
                request.club_name,
                request.description,
                request.address,
                request.city,
                clubCodeHash,
                clubCodePrefix,
                clubCodeEncrypted
            ]
        );

        const club = clubResult.rows[0];
        const temporaryPassword = `SX-${crypto.randomBytes(12).toString("base64url")}`;
        const passwordHash = await bcrypt.hash(temporaryPassword, 12);

        const adminResult = await client.query(
            `INSERT INTO public.admins
            (name, email, password_hash, role, is_active)
            VALUES ($1, $2, $3, 'CLUB_ADMIN', TRUE)
            RETURNING id, name, email`,
            [request.admin_name, request.admin_email.toLowerCase(), passwordHash]
        );

        const admin = adminResult.rows[0];

        await client.query(
            `INSERT INTO public.club_admins (club_id, admin_id)
             VALUES ($1, $2)`,
            [club.id, admin.id]
        );

        await client.query(
            `UPDATE public.club_requests
             SET status = 'APPROVED', updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND status = 'PENDING'`,
            [requestId]
        );

        await enqueueEmail({
            db: client,
            type: EMAIL_TYPES.CLUB_APPROVED,
            to: admin.email,
            data: {
                name: request.admin_name,
                clubName: club.name,
                email: admin.email,
                temporaryPassword,
                recipientRole: "CLUB_ADMIN",
                recipientId: admin.id,
                clubId: club.id,
                emailLogIdempotencyKey: `club-approved-${requestId}`
            },
            idempotencyKey: `club-request-approved-${requestId}`
        });

        await client.query("COMMIT");

        try {
            await processPendingEmails(1);
        } catch (error) {
            console.error("Club approval email processing error:", {
                requestId,
                code: error.code || "EMAIL_OUTBOX_ERROR"
            });
        }

        const emailStatus = await pool.query(
            `SELECT status FROM public.email_outbox
             WHERE idempotency_key = $1`,
            [`club-request-approved-${requestId}`]
        );

        return res.status(200).json({
            success: true,
            message: "Club request approved successfully",
            emailSent: emailStatus.rows[0]?.status === "SENT",
            emailQueued: true,
            club: {
                id: club.id,
                name: club.name,
                status: club.status
            },
            admin: {
                id: admin.id,
                name: admin.name,
                email: admin.email,
                role: "CLUB_ADMIN"
            }
        });
    } catch (error) {
        if (client) {
            try {
                await client.query("ROLLBACK");
            } catch (_rollbackError) {
                // The original error is more useful to the caller/logs.
            }
        }

        console.error("Approve club request error:", error);

        return res.status(error.code === "23505" ? 409 : 500).json({
            success: false,
            message: error.code === "23505"
                ? "Club or administrator details already exist"
                : "Failed to approve club request"
        });
    } finally {
        if (client) client.release();
    }
};

const rejectClubRequest = async (req, res) => {
    const requestId = getRequestId(req);
    const requestedReason = req.body?.reason;
    const reason = typeof requestedReason === "string"
        ? requestedReason.trim().slice(0, 1000)
        : "";

    if (!requestId) {
        return res.status(400).json({
            success: false,
            message: "Invalid club request ID"
        });
    }

    if (!reason) {
        return res.status(400).json({
            success: false,
            message: "A rejection reason is required"
        });
    }

    let client;

    try {
        client = await pool.connect();
        await client.query("BEGIN");

        const result = await client.query(
            `UPDATE public.club_requests
             SET status = 'REJECTED',
                 rejection_reason = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND status = 'PENDING'
             RETURNING id, club_name, admin_name, admin_email`,
            [requestId, reason]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");

            const existing = await pool.query(
                "SELECT status FROM public.club_requests WHERE id = $1",
                [requestId]
            );

            return res.status(existing.rows.length === 0 ? 404 : 409).json({
                success: false,
                message: existing.rows.length === 0
                    ? "Club request not found"
                    : `Club request is already ${existing.rows[0].status.toLowerCase()}`
            });
        }

        const request = result.rows[0];
        await enqueueEmail({
            db: client,
            type: EMAIL_TYPES.CLUB_REJECTED,
            to: request.admin_email,
            data: {
                name: request.admin_name,
                clubName: request.club_name,
                reason,
                emailLogIdempotencyKey: `club-rejected-${requestId}`
            },
            idempotencyKey: `club-request-rejected-${requestId}`
        });

        await client.query("COMMIT");
        try {
            await processPendingEmails(1);
        } catch (error) {
            console.error("Club rejection email processing error:", {
                requestId,
                code: error.code || "EMAIL_OUTBOX_ERROR"
            });
        }

        const emailStatus = await pool.query(
            `SELECT status FROM public.email_outbox
             WHERE idempotency_key = $1`,
            [`club-request-rejected-${requestId}`]
        );

        return res.status(200).json({
            success: true,
            message: "Club request rejected successfully",
            emailSent: emailStatus.rows[0]?.status === "SENT",
            emailQueued: true,
            requestId: Number(request.id)
        });
    } catch (error) {
        if (client) {
            try {
                await client.query("ROLLBACK");
            } catch (_rollbackError) {
                // The original error is more useful to the caller/logs.
            }
        }

        console.error("Reject club request error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to reject club request"
        });
    } finally {
        if (client) client.release();
    }
};

const getLatestClubRequests = async (req, res) => {
    try {
        const parsedLimit = Number(req.query.limit ?? 20);
        const limit = Number.isInteger(parsedLimit)
            ? Math.min(Math.max(parsedLimit, 1), 100)
            : 20;

        const requestedStatus = req.query.status
            ? String(req.query.status).trim().toUpperCase()
            : null;

        if (requestedStatus && !allowedStatuses.has(requestedStatus)) {
            return res.status(400).json({
                success: false,
                message: "Invalid request status"
            });
        }

        const values = [];
        let statusClause = "";

        if (requestedStatus) {
            values.push(requestedStatus);
            statusClause = `WHERE status = $${values.length}`;
        }

        values.push(limit);

        const result = await pool.query(
            `SELECT
                id,
                club_name,
                club_type,
                club_email,
                court_count,
                player_count,
                description,
                website,
                address,
                city,
                state,
                postal_code,
                country,
                admin_name,
                admin_email,
                admin_phone,
                designation,
                message,
                agreement,
                status,
                rejection_reason,
                created_at,
                updated_at
             FROM public.club_requests
             ${statusClause}
             ORDER BY created_at DESC, id DESC
             LIMIT $${values.length}`,
            values
        );

        const countResult = await pool.query(
            `SELECT COUNT(*)::INTEGER AS total
             FROM public.club_requests
             ${statusClause}`,
            requestedStatus ? [requestedStatus] : []
        );

        return res.status(200).json({
            success: true,
            count: result.rows.length,
            total: countResult.rows[0].total,
            requests: result.rows.map(request => ({
                id: request.id,
                clubName: request.club_name,
                clubType: request.club_type,
                clubEmail: request.club_email,
                courtCount: request.court_count,
                playerCount: request.player_count,
                description: request.description,
                website: request.website,
                address: request.address,
                city: request.city,
                state: request.state,
                postalCode: request.postal_code,
                country: request.country,
                adminName: request.admin_name,
                adminEmail: request.admin_email,
                adminPhone: request.admin_phone,
                designation: request.designation,
                message: request.message,
                agreement: request.agreement,
                status: request.status,
                rejectionReason: request.rejection_reason,
                createdAt: request.created_at,
                updatedAt: request.updated_at
            }))
        });
    } catch (error) {
        console.error("Get latest club requests error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get club requests"
        });
    }
};

module.exports = {
    getLatestClubRequests,
    approveClubRequest,
    rejectClubRequest
};
