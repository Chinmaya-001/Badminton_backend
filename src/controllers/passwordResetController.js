const pool = require("../config/database");

const passwordResetConfig = require("../config/passwordReset");

const rateLimitConfig = require("../config/rateLimit");

const {
    normalizeEmail,
    normalizeRole,
    isValidId,
    findAccountByEmail
} = require("../services/accountLookupService");

const {
    hashPassword,
    comparePassword
} = require("../utils/password");


const {
    generateOtp,
    hashOtp,
    isValidOtp,
    verifyOtp: verifyOtpHash,
    generateResetToken,
    hashResetToken,
    isValidResetToken,
    validateNewPassword
} = require("../utils/passwordReset");


const {
    consume,
    RATE_LIMIT_ACTIONS
} = require("../services/rateLimitService");

const emailService = require("../services/email/emailService");

const {
    EMAIL_TYPES
} = require("../services/email/emailTypes");

// ---------------------------------------
// GENERIC RESPONSE
// ---------------------------------------

const genericResponse = (res) => {

    return res.status(200).json({

        success: true,

        message:
            "If an eligible account exists, a verification code will be sent to the registered email address."

    });
};

// ---------------------------------------
// FORGOT PASSWORD
// ---------------------------------------

const forgotPassword = async (req, res) => {

    let client = null;

    let transactionStarted = false;

    let requestId = null;

    try {

        // ---------------------------------------
        // VALIDATE REQUEST
        // ---------------------------------------

        const {
            email,
            role,
            clubId = null
        } = req.body || {};

        const normalizedEmail = normalizeEmail(email);

        const normalizedRole = normalizeRole(role);

        if (!normalizedEmail || !normalizedRole) {

            return res.status(400).json({
                success: false,
                message: "Valid email and account role are required"
            });
        }

        if (clubId !== null && !isValidId(clubId)) {

            return res.status(400).json({
                success: false,
                message: "Invalid club ID"
            });
        }

        if (
            normalizedRole === "SUPER_ADMIN" &&
            clubId !== null
        ) {

            return res.status(400).json({
                success: false,
                message: "Club ID is not required for Super Admin"
            });
        }

        // ---------------------------------------
        // IP RATE LIMITING
        // ---------------------------------------

        const requestIp = req.ip;

        if (!requestIp) {
            throw new Error("Unable to identify request IP");
        }

        const ipLimit = await consume({

            action:
                RATE_LIMIT_ACTIONS.PASSWORD_RESET_REQUEST_IP,

            identifier: requestIp,

            maxRequests:
                rateLimitConfig.passwordReset.requestIp.maxRequests,

            windowSeconds:
                rateLimitConfig.passwordReset.requestIp.windowSeconds
        });

        if (!ipLimit.allowed) {

            res.set(
                "Retry-After",
                String(ipLimit.retryAfterSeconds)
            );

            return res.status(429).json({

                success: false,

                message:
                    "Too many requests. Please try again later.",

                retryAfterSeconds:
                    ipLimit.retryAfterSeconds
            });
        }

        // ---------------------------------------
        // FIND ACCOUNT
        // ---------------------------------------

        const account = await findAccountByEmail({

            email: normalizedEmail,

            role: normalizedRole,

            clubId
        });

        if (!account) {

            return genericResponse(res);
        }

        // ---------------------------------------
        // START DATABASE TRANSACTION
        // ---------------------------------------

        client = await pool.connect();

        await client.query("BEGIN");

        transactionStarted = true;

        // ---------------------------------------
        // LOCK PASSWORD RESET OPERATIONS
        // FOR THIS ACCOUNT
        // ---------------------------------------

        const lockKey =
            `password-reset:${account.role}:${account.id}`;

        await client.query(
            `SELECT pg_advisory_xact_lock(
                hashtextextended($1::text, 0)
            )`,
            [lockKey]
        );

        // ---------------------------------------
        // CHECK ACCOUNT REQUEST LIMIT
        // ---------------------------------------

        const requestStats = await client.query(
            `SELECT

                COUNT(*)::integer AS request_count,

                MAX(created_at) AS last_requested_at,

                COALESCE(
                    MAX(created_at) >
                    CLOCK_TIMESTAMP() -
                    ($3::integer * INTERVAL '1 second'),
                    FALSE
                ) AS cooldown_active

             FROM public.password_reset_requests

             WHERE account_id = $1

             AND account_role = $2

             AND created_at >
                 CLOCK_TIMESTAMP() - INTERVAL '1 hour'`,
            [
                account.id,

                account.role,

                passwordResetConfig
                    .rateLimit
                    .resendCooldownSeconds
            ]
        );

        const stats = requestStats.rows[0];

        // ---------------------------------------
        // ENFORCE HOURLY ACCOUNT LIMIT
        // ---------------------------------------

        if (
            Number(stats.request_count) >=
            passwordResetConfig.rateLimit.maxRequestsPerHour
        ) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return genericResponse(res);
        }

        // ---------------------------------------
        // ENFORCE RESEND COOLDOWN
        // ---------------------------------------

        if (stats.cooldown_active) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return genericResponse(res);
        }

        // ---------------------------------------
        // INVALIDATE PREVIOUS RESET REQUESTS
        // ---------------------------------------

        await client.query(
            `UPDATE public.password_reset_requests

             SET

                status = 'INVALIDATED',

                invalidated_at = CURRENT_TIMESTAMP,

                updated_at = CURRENT_TIMESTAMP

             WHERE account_id = $1

             AND account_role = $2

             AND status IN ('PENDING', 'VERIFIED')`,
            [
                account.id,
                account.role
            ]
        );

        // ---------------------------------------
        // RESERVE PASSWORD RESET REQUEST ID
        // ---------------------------------------

        const idResult = await client.query(
            `SELECT nextval(
                pg_get_serial_sequence(
                    'public.password_reset_requests',
                    'id'
                )
            ) AS id`
        );

        requestId = String(idResult.rows[0].id);

        // ---------------------------------------
        // GENERATE SECURE OTP
        // ---------------------------------------

        const otp = generateOtp();

        // ---------------------------------------
        // HASH OTP
        // ---------------------------------------

        const otpHash = hashOtp({

            otp,

            requestId,

            accountId: account.id,

            accountRole: account.role
        });

        // ---------------------------------------
        // STORE PASSWORD RESET REQUEST
        // ---------------------------------------

        await client.query(
            `INSERT INTO public.password_reset_requests
            (
                id,

                account_id,

                account_role,

                club_id,

                email,

                otp_hash,

                otp_expires_at,

                otp_attempts,

                max_attempts,

                status,

                request_ip
            )

            OVERRIDING SYSTEM VALUE

            VALUES
            (
                $1,

                $2,

                $3,

                $4,

                $5,

                $6,

                CURRENT_TIMESTAMP +
                    ($7::integer * INTERVAL '1 minute'),

                0,

                $8,

                'PENDING',

                $9
            )`,
            [
                requestId,

                account.id,

                account.role,

                account.clubId,

                account.email,

                otpHash,

                passwordResetConfig.otp.expiryMinutes,

                passwordResetConfig.otp.maxAttempts,

                requestIp
            ]
        );

        // ---------------------------------------
        // COMMIT TRANSACTION
        // ---------------------------------------

        await client.query("COMMIT");

        transactionStarted = false;

        client.release();

        client = null;

        // ---------------------------------------
        // SEND OTP EMAIL
        // ---------------------------------------

        const emailResult = await emailService.send({

            to: account.email,

            type: EMAIL_TYPES.PASSWORD_RESET,

            data: {

                name: account.name,

                otp,

                expiresIn:
                    passwordResetConfig.otp.expiryMinutes
            },

            recipientRole: account.role,

            recipientId: account.id,

            clubId: account.clubId,

            idempotencyKey:
                `password-reset-${requestId}`
        });

        // ---------------------------------------
        // HANDLE EMAIL FAILURE
        // ---------------------------------------

        if (!emailResult.success) {

            await pool.query(
                `UPDATE public.password_reset_requests

                 SET

                    status = 'FAILED',

                    updated_at = CURRENT_TIMESTAMP

                 WHERE id = $1

                 AND status = 'PENDING'`,
                [requestId]
            );

            console.error(
                "Password reset email sending failed",
                {
                    requestId,

                    code:
                        emailResult.error?.code ||
                        "EMAIL_SEND_FAILED"
                }
            );
        }

        // ---------------------------------------
        // RETURN GENERIC RESPONSE
        // ---------------------------------------

        return genericResponse(res);

    } catch (error) {

        if (client && transactionStarted) {

            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error(
                    "Password reset rollback failed"
                );
            }
        }

        console.error("Forgot password error:", {

            code: error.code || "PASSWORD_RESET_ERROR"
        });

        return res.status(503).json({

            success: false,

            message:
                "Unable to process the request. Please try again later."
        });

    } finally {

        if (client) {

            client.release();
        }
    }
};


// ---------------------------------------
// VERIFY PASSWORD RESET OTP
// ---------------------------------------

const verifyOtp = async (req, res) => {

    let client = null;

    let transactionStarted = false;

    const invalidOtpResponse = () => {

        return res.status(400).json({

            success: false,

            message:
                "Invalid or expired verification code. Please try again."

        });
    };

    try {

        // ---------------------------------------
        // VALIDATE REQUEST
        // ---------------------------------------

        const {
            email,
            role,
            otp,
            clubId = null
        } = req.body || {};

        const normalizedEmail = normalizeEmail(email);

        const normalizedRole = normalizeRole(role);

        if (
            !normalizedEmail ||
            !normalizedRole ||
            !isValidOtp(otp)
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Valid email, account role and OTP are required"

            });
        }

        if (clubId !== null && !isValidId(clubId)) {

            return res.status(400).json({

                success: false,

                message: "Invalid club ID"

            });
        }

        if (
            normalizedRole === "SUPER_ADMIN" &&
            clubId !== null
        ) {

            return res.status(400).json({

                success: false,

                message: "Club ID is not required for Super Admin"

            });
        }

        // ---------------------------------------
        // IP RATE LIMITING
        // ---------------------------------------

        const requestIp = req.ip;

        if (!requestIp) {
            throw new Error("Unable to identify request IP");
        }

        const ipLimit = await consume({

            action:
                RATE_LIMIT_ACTIONS.PASSWORD_RESET_VERIFY_IP,

            identifier: requestIp,

            maxRequests:
                rateLimitConfig.passwordReset.verifyIp.maxRequests,

            windowSeconds:
                rateLimitConfig.passwordReset.verifyIp.windowSeconds
        });

        if (!ipLimit.allowed) {

            res.set(
                "Retry-After",
                String(ipLimit.retryAfterSeconds)
            );

            return res.status(429).json({

                success: false,

                message:
                    "Too many verification attempts. Please try again later.",

                retryAfterSeconds:
                    ipLimit.retryAfterSeconds
            });
        }

        // ---------------------------------------
        // FIND ACCOUNT
        // ---------------------------------------

        const account = await findAccountByEmail({

            email: normalizedEmail,

            role: normalizedRole,

            clubId
        });

        if (!account) {

            return invalidOtpResponse();
        }

        // ---------------------------------------
        // START TRANSACTION
        // ---------------------------------------

        client = await pool.connect();

        await client.query("BEGIN");

        transactionStarted = true;

        // ---------------------------------------
        // LOCK ACCOUNT RESET OPERATIONS
        // ---------------------------------------

        const lockKey =
            `password-reset:${account.role}:${account.id}`;

        await client.query(
            `SELECT pg_advisory_xact_lock(
                hashtextextended($1::text, 0)
            )`,
            [lockKey]
        );

        // ---------------------------------------
        // RECHECK ACCOUNT ELIGIBILITY
        // ---------------------------------------

        const currentAccount = await findAccountByEmail({

            email: normalizedEmail,

            role: normalizedRole,

            clubId,

            db: client
        });

        if (
            !currentAccount ||
            currentAccount.id !== account.id ||
            currentAccount.clubId !== account.clubId
        ) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidOtpResponse();
        }

        // ---------------------------------------
        // GET ACTIVE RESET REQUEST
        // ---------------------------------------

        const result = await client.query(
            `SELECT

                id,

                account_id,

                account_role,

                club_id,

                otp_hash,

                otp_attempts,

                max_attempts,

                otp_expires_at <= CLOCK_TIMESTAMP()
                    AS is_expired

             FROM public.password_reset_requests

             WHERE account_id = $1

             AND account_role = $2

             AND LOWER(email) = $3

             AND club_id IS NOT DISTINCT FROM $4::bigint

             AND status = 'PENDING'

             ORDER BY id DESC

             LIMIT 1

             FOR UPDATE`,
            [
                account.id,

                account.role,

                normalizedEmail,

                account.clubId
            ]
        );

        if (result.rows.length === 0) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidOtpResponse();
        }

        const resetRequest = result.rows[0];

        // ---------------------------------------
        // CHECK OTP EXPIRY
        // ---------------------------------------

        if (resetRequest.is_expired) {

            await client.query(
                `UPDATE public.password_reset_requests

                 SET

                    status = 'EXPIRED',

                    updated_at = CURRENT_TIMESTAMP

                 WHERE id = $1`,
                [resetRequest.id]
            );

            await client.query("COMMIT");

            transactionStarted = false;

            return invalidOtpResponse();
        }

        // ---------------------------------------
        // CHECK MAXIMUM ATTEMPTS
        // ---------------------------------------

        if (
            resetRequest.otp_attempts >=
            resetRequest.max_attempts
        ) {

            await client.query(
                `UPDATE public.password_reset_requests

                 SET

                    status = 'LOCKED',

                    updated_at = CURRENT_TIMESTAMP

                 WHERE id = $1`,
                [resetRequest.id]
            );

            await client.query("COMMIT");

            transactionStarted = false;

            return invalidOtpResponse();
        }

        // ---------------------------------------
        // VERIFY OTP HASH
        // ---------------------------------------

        const isOtpCorrect = verifyOtpHash({

            otp,

            storedHash: resetRequest.otp_hash,

            requestId: resetRequest.id,

            accountId: account.id,

            accountRole: account.role
        });

        // ---------------------------------------
        // HANDLE INCORRECT OTP
        // ---------------------------------------

        if (!isOtpCorrect) {

            await client.query(
                `UPDATE public.password_reset_requests

                 SET

                    otp_attempts = otp_attempts + 1,

                    status = CASE

                        WHEN otp_attempts + 1 >= max_attempts

                        THEN 'LOCKED'

                        ELSE 'PENDING'

                    END,

                    updated_at = CURRENT_TIMESTAMP

                 WHERE id = $1`,
                [resetRequest.id]
            );

            await client.query("COMMIT");

            transactionStarted = false;

            return invalidOtpResponse();
        }

        // ---------------------------------------
        // GENERATE SECURE RESET TOKEN
        // ---------------------------------------

        const resetToken = generateResetToken();

        const resetTokenHash =
            hashResetToken(resetToken);

        // ---------------------------------------
        // MARK OTP AS VERIFIED
        // ---------------------------------------

        const verifiedResult = await client.query(
            `UPDATE public.password_reset_requests

             SET

                status = 'VERIFIED',

                otp_verified_at = CLOCK_TIMESTAMP(),

                reset_token_hash = $1,

                reset_token_expires_at =
                    CLOCK_TIMESTAMP() +
                    ($2::integer * INTERVAL '1 minute'),

                updated_at = CURRENT_TIMESTAMP

             WHERE id = $3

             AND status = 'PENDING'

             AND otp_expires_at > CLOCK_TIMESTAMP()

             RETURNING id`,
            [
                resetTokenHash,

                passwordResetConfig.resetToken.expiryMinutes,

                resetRequest.id
            ]
        );

        if (verifiedResult.rows.length === 0) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidOtpResponse();
        }

        // ---------------------------------------
        // COMMIT TRANSACTION
        // ---------------------------------------

        await client.query("COMMIT");

        transactionStarted = false;

        // ---------------------------------------
        // RETURN RESET TOKEN
        // ---------------------------------------

        res.set("Cache-Control", "no-store");

        return res.status(200).json({

            success: true,

            message: "OTP verified successfully",

            resetToken,

            expiresIn:
                passwordResetConfig.resetToken.expiryMinutes * 60

        });

    } catch (error) {

        if (client && transactionStarted) {

            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error("OTP verification rollback failed");
            }
        }

        console.error("OTP verification error:", {

            code: error.code || "OTP_VERIFICATION_ERROR"

        });

        return res.status(503).json({

            success: false,

            message:
                "Unable to verify OTP. Please try again later."

        });

    } finally {

        if (client) {

            client.release();
        }
    }
};

// ---------------------------------------
// RESET PASSWORD
// ---------------------------------------

const resetPassword = async (req, res) => {

    let client = null;

    let transactionStarted = false;

    const invalidTokenResponse = () => {

        return res.status(400).json({
            success: false,
            message:
                "Invalid or expired reset token. Please request a new OTP."
        });
    };

    try {

        // ---------------------------------------
        // VALIDATE REQUEST
        // ---------------------------------------

        const {
            resetToken,
            newPassword,
            confirmPassword
        } = req.body || {};

        if (!isValidResetToken(resetToken)) {

            return invalidTokenResponse();
        }

        const passwordValidation =
            validateNewPassword(newPassword);

        if (!passwordValidation.valid) {

            return res.status(400).json({
                success: false,
                message: passwordValidation.message
            });
        }

        if (newPassword !== confirmPassword) {

            return res.status(400).json({
                success: false,
                message: "Passwords do not match"
            });
        }

        // ---------------------------------------
        // IP RATE LIMITING
        // ---------------------------------------

        const requestIp = req.ip;

        if (!requestIp) {
            throw new Error("Unable to identify request IP");
        }

        const ipLimit = await consume({

            action:
                RATE_LIMIT_ACTIONS.PASSWORD_RESET_SUBMIT_IP,

            identifier: requestIp,

            maxRequests:
                rateLimitConfig.passwordReset.submitIp.maxRequests,

            windowSeconds:
                rateLimitConfig.passwordReset.submitIp.windowSeconds
        });

        if (!ipLimit.allowed) {

            res.set(
                "Retry-After",
                String(ipLimit.retryAfterSeconds)
            );

            return res.status(429).json({
                success: false,
                message:
                    "Too many password reset attempts. Please try again later.",
                retryAfterSeconds:
                    ipLimit.retryAfterSeconds
            });
        }

        // ---------------------------------------
        // HASH RESET TOKEN
        // ---------------------------------------

        const tokenHash = hashResetToken(resetToken);

        // ---------------------------------------
        // IDENTIFY RESET REQUEST
        // ---------------------------------------

        const initialResult = await pool.query(
            `SELECT
                id,
                account_id,
                account_role

             FROM public.password_reset_requests

             WHERE reset_token_hash = $1

             AND status = 'VERIFIED'

             AND reset_token_expires_at > CLOCK_TIMESTAMP()

             LIMIT 1`,
            [tokenHash]
        );

        if (initialResult.rows.length === 0) {

            return invalidTokenResponse();
        }

        const initialRequest = initialResult.rows[0];

        // ---------------------------------------
        // START TRANSACTION
        // ---------------------------------------

        client = await pool.connect();

        await client.query("BEGIN");

        transactionStarted = true;

        // ---------------------------------------
        // LOCK ACCOUNT RESET OPERATIONS
        // ---------------------------------------

        const lockKey =
            `password-reset:${initialRequest.account_role}:${initialRequest.account_id}`;

        await client.query(
            `SELECT pg_advisory_xact_lock(
                hashtextextended($1::text, 0)
            )`,
            [lockKey]
        );

        // ---------------------------------------
        // RECHECK AND LOCK RESET REQUEST
        // ---------------------------------------

        const requestResult = await client.query(
            `SELECT
                id,
                account_id,
                account_role,
                club_id,
                email,
                reset_token_expires_at <= CLOCK_TIMESTAMP()
                    AS is_expired

             FROM public.password_reset_requests

             WHERE id = $1

             AND reset_token_hash = $2

             AND status = 'VERIFIED'

             FOR UPDATE`,
            [
                initialRequest.id,
                tokenHash
            ]
        );

        if (requestResult.rows.length === 0) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidTokenResponse();
        }

        const resetRequest = requestResult.rows[0];

        // ---------------------------------------
        // CHECK TOKEN EXPIRY
        // ---------------------------------------

        if (resetRequest.is_expired) {

            await client.query(
                `UPDATE public.password_reset_requests

                 SET
                    status = 'EXPIRED',
                    reset_token_hash = NULL,
                    reset_token_expires_at = NULL,
                    updated_at = CURRENT_TIMESTAMP

                 WHERE id = $1`,
                [resetRequest.id]
            );

            await client.query("COMMIT");

            transactionStarted = false;

            return invalidTokenResponse();
        }

        // ---------------------------------------
        // SELECT ACCOUNT TABLE
        // ---------------------------------------

        let accountTable;

        switch (resetRequest.account_role) {

            case "PLAYER":

                accountTable = "players";

                break;

            case "REFEREE":

                accountTable = "referees";

                break;

            case "CLUB_ADMIN":
            case "SUPER_ADMIN":

                accountTable = "admins";

                break;

            default:

                throw new Error("Unsupported account role");
        }

        // ---------------------------------------
        // LOCK ACCOUNT ROW
        // ---------------------------------------

        const accountResult = await client.query(
            `SELECT
                id,
                password_hash

             FROM public.${accountTable}

             WHERE id = $1

             FOR UPDATE`,
            [resetRequest.account_id]
        );

        if (accountResult.rows.length === 0) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidTokenResponse();
        }

        const existingAccount = accountResult.rows[0];

        // ---------------------------------------
        // RECHECK ACCOUNT ELIGIBILITY
        // ---------------------------------------

        const account = await findAccountByEmail({

            email: resetRequest.email,

            role: resetRequest.account_role,

            clubId: resetRequest.club_id
                ? String(resetRequest.club_id)
                : null,

            db: client
        });

        if (
            !account ||
            account.id !== String(resetRequest.account_id) ||
            account.clubId !== (
                resetRequest.club_id
                    ? String(resetRequest.club_id)
                    : null
            )
        ) {

            await client.query(
                `UPDATE public.password_reset_requests

                 SET
                    status = 'INVALIDATED',
                    reset_token_hash = NULL,
                    reset_token_expires_at = NULL,
                    invalidated_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP

                 WHERE id = $1`,
                [resetRequest.id]
            );

            await client.query("COMMIT");

            transactionStarted = false;

            return invalidTokenResponse();
        }

        // ---------------------------------------
        // PREVENT CURRENT PASSWORD REUSE
        // ---------------------------------------

        if (existingAccount.password_hash) {

            const samePassword = await comparePassword(
                newPassword,
                existingAccount.password_hash
            );

            if (samePassword) {

                await client.query("ROLLBACK");

                transactionStarted = false;

                return res.status(400).json({
                    success: false,
                    message:
                        "New password must be different from your current password"
                });
            }
        }

        // ---------------------------------------
        // HASH NEW PASSWORD
        // ---------------------------------------

        const newPasswordHash =
            await hashPassword(newPassword);

        // ---------------------------------------
        // PREPARE ACCOUNT UPDATE
        // ---------------------------------------

        let updateQuery;

        let updateValues;

        if (resetRequest.account_role === "PLAYER") {

            updateQuery = `
                UPDATE public.players p

                SET password_hash = $1

                WHERE p.id = $2

                AND LOWER(p.email) = LOWER($3)

                AND p.is_active = TRUE

                AND p.approval_status = 'APPROVED'

                AND p.club_id IS NOT DISTINCT FROM $4::bigint

                AND (
                    p.club_id IS NULL
                    OR EXISTS (
                        SELECT 1
                        FROM public.clubs c
                        WHERE c.id = p.club_id
                        AND c.status = 'ACTIVE'
                    )
                )

                RETURNING p.id
            `;

            updateValues = [
                newPasswordHash,
                account.id,
                account.email,
                account.clubId
            ];

        } else if (resetRequest.account_role === "REFEREE") {

            updateQuery = `
                UPDATE public.referees r

                SET
                    password_hash = $1,
                    updated_at = CURRENT_TIMESTAMP

                WHERE r.id = $2

                AND LOWER(r.email) = LOWER($3)

                AND r.club_id = $4

                AND r.is_active = TRUE

                AND EXISTS (
                    SELECT 1
                    FROM public.clubs c
                    WHERE c.id = r.club_id
                    AND c.status = 'ACTIVE'
                )

                RETURNING r.id
            `;

            updateValues = [
                newPasswordHash,
                account.id,
                account.email,
                account.clubId
            ];

        } else if (resetRequest.account_role === "CLUB_ADMIN") {

            updateQuery = `
                UPDATE public.admins a

                SET password_hash = $1

                WHERE a.id = $2

                AND LOWER(a.email) = LOWER($3)

                AND a.role = 'CLUB_ADMIN'

                AND a.is_active = TRUE

                AND EXISTS (
                    SELECT 1

                    FROM public.club_admins ca

                    INNER JOIN public.clubs c
                        ON c.id = ca.club_id

                    WHERE ca.admin_id = a.id

                    AND ca.club_id = $4

                    AND c.status = 'ACTIVE'
                )

                RETURNING a.id
            `;

            updateValues = [
                newPasswordHash,
                account.id,
                account.email,
                account.clubId
            ];

        } else {

            updateQuery = `
                UPDATE public.admins

                SET password_hash = $1

                WHERE id = $2

                AND LOWER(email) = LOWER($3)

                AND role = 'SUPER_ADMIN'

                AND is_active = TRUE

                RETURNING id
            `;

            updateValues = [
                newPasswordHash,
                account.id,
                account.email
            ];
        }

        // ---------------------------------------
        // UPDATE ACCOUNT PASSWORD
        // ---------------------------------------

        const updateResult = await client.query(
            updateQuery,
            updateValues
        );

        if (updateResult.rows.length !== 1) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidTokenResponse();
        }

        // ---------------------------------------
        // MARK RESET TOKEN AS USED
        // ---------------------------------------

        const usedResult = await client.query(
            `UPDATE public.password_reset_requests

             SET
                status = 'USED',

                reset_token_hash = NULL,

                reset_token_expires_at = NULL,

                used_at = CLOCK_TIMESTAMP(),

                updated_at = CURRENT_TIMESTAMP

             WHERE id = $1

             AND status = 'VERIFIED'

             AND reset_token_hash = $2

             AND reset_token_expires_at > CLOCK_TIMESTAMP()

             RETURNING id`,
            [
                resetRequest.id,
                tokenHash
            ]
        );

        if (usedResult.rows.length !== 1) {

            await client.query("ROLLBACK");

            transactionStarted = false;

            return invalidTokenResponse();
        }

        // ---------------------------------------
        // INVALIDATE OTHER RESET REQUESTS
        // ---------------------------------------

        await client.query(
            `UPDATE public.password_reset_requests

             SET
                status = 'INVALIDATED',

                reset_token_hash = NULL,

                reset_token_expires_at = NULL,

                invalidated_at = CURRENT_TIMESTAMP,

                updated_at = CURRENT_TIMESTAMP

             WHERE account_id = $1

             AND account_role = $2

             AND id <> $3

             AND status IN ('PENDING', 'VERIFIED')`,
            [
                account.id,
                account.role,
                resetRequest.id
            ]
        );

        // ---------------------------------------
        // COMMIT TRANSACTION
        // ---------------------------------------

        await client.query("COMMIT");

        transactionStarted = false;

        // ---------------------------------------
        // RETURN SUCCESS
        // ---------------------------------------

        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message:
                "Password reset successfully. Please login with your new password."
        });

    } catch (error) {

        if (client && transactionStarted) {

            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error("Password reset rollback failed");
            }
        }

        console.error("Reset password error:", {
            code: error.code || "PASSWORD_RESET_ERROR"
        });

        return res.status(503).json({
            success: false,
            message:
                "Unable to reset password. Please try again later."
        });

    } finally {

        if (client) {

            client.release();
        }
    }
};
// ---------------------------------------
// EXPORT
// ---------------------------------------
module.exports = {
    forgotPassword,
    verifyOtp,
    resetPassword
};
