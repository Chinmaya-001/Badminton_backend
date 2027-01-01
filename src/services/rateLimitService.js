const crypto = require("node:crypto");

const pool = require("../config/database");

const config = require("../config/rateLimit");

// ---------------------------------------
// RATE LIMIT ACTIONS
// ---------------------------------------

const RATE_LIMIT_ACTIONS = Object.freeze({

    PASSWORD_RESET_REQUEST_IP:
        "PASSWORD_RESET_REQUEST_IP",

    PASSWORD_RESET_VERIFY_IP:
        "PASSWORD_RESET_VERIFY_IP",

    PASSWORD_RESET_SUBMIT_IP:
        "PASSWORD_RESET_SUBMIT_IP",

    PASSWORD_RESET_ACCOUNT:
        "PASSWORD_RESET_ACCOUNT",

    LOGIN_IP:
        "LOGIN_IP",

    LOGIN_ACCOUNT:
        "LOGIN_ACCOUNT",

    REGISTRATION_IP:
        "REGISTRATION_IP",

    EMAIL_VERIFICATION:
        "EMAIL_VERIFICATION"
});

// ---------------------------------------
// HASH IDENTIFIER
// ---------------------------------------

const hashIdentifier = (action, identifier) => {

    return crypto
        .createHmac(
            "sha256",
            Buffer.from(config.secret, "hex")
        )
        .update(
            JSON.stringify([
                action,
                identifier
            ])
        )
        .digest("hex");
};

// ---------------------------------------
// CONSUME RATE LIMIT
// ---------------------------------------

const consume = async ({
    action,
    identifier,
    maxRequests,
    windowSeconds
} = {}) => {

    if (
        !Object.values(RATE_LIMIT_ACTIONS)
            .includes(action)
    ) {
        throw new Error("Invalid rate limit action");
    }

    if (
        typeof identifier !== "string" ||
        identifier.trim() === "" ||
        identifier.length > 512
    ) {
        throw new Error("Invalid rate limit identifier");
    }

    if (
        !Number.isInteger(maxRequests) ||
        maxRequests < 1 ||
        maxRequests > 1000000
    ) {
        throw new Error("Invalid maximum requests");
    }

    if (
        !Number.isInteger(windowSeconds) ||
        windowSeconds < 1 ||
        windowSeconds > 86400
    ) {
        throw new Error("Invalid rate limit window");
    }

    const identifierHash = hashIdentifier(
        action,
        identifier
    );

    // ---------------------------------------
    // ATOMIC INSERT OR UPDATE
    // ---------------------------------------

    const result = await pool.query(
        `INSERT INTO public.rate_limits AS rl
        (
            action,
            identifier_hash,
            request_count,
            window_started_at,
            window_expires_at
        )
        VALUES (
            $1,
            $2,
            1,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP +
                ($3::integer * INTERVAL '1 second')
        )

        ON CONFLICT (action, identifier_hash)

        DO UPDATE SET

            request_count = CASE

                WHEN rl.window_expires_at
                    <= CURRENT_TIMESTAMP

                THEN 1

                ELSE LEAST(
                    rl.request_count + 1,
                    $4::integer + 1
                )

            END,

            window_started_at = CASE

                WHEN rl.window_expires_at
                    <= CURRENT_TIMESTAMP

                THEN CURRENT_TIMESTAMP

                ELSE rl.window_started_at

            END,

            window_expires_at = CASE

                WHEN rl.window_expires_at
                    <= CURRENT_TIMESTAMP

                THEN CURRENT_TIMESTAMP +
                    ($3::integer * INTERVAL '1 second')

                ELSE rl.window_expires_at

            END,

            updated_at = CURRENT_TIMESTAMP

        RETURNING

            request_count,

            window_expires_at,

            GREATEST(
                0,
                CEIL(
                    EXTRACT(
                        EPOCH FROM (
                            window_expires_at -
                            CLOCK_TIMESTAMP()
                        )
                    )
                )
            )::integer AS retry_after_seconds`,

        [
            action,
            identifierHash,
            windowSeconds,
            maxRequests
        ]
    );

    const record = result.rows[0];

    const requestCount = Number(
        record.request_count
    );

    const allowed = requestCount <= maxRequests;

    return {

        allowed,

        limit: maxRequests,

        remaining: Math.max(
            0,
            maxRequests - requestCount
        ),

        resetAt: record.window_expires_at,

        retryAfterSeconds: allowed
            ? 0
            : Math.max(
                1,
                Number(record.retry_after_seconds)
            )
    };
};

// ---------------------------------------
// CLEAN UP EXPIRED RATE LIMITS
// ---------------------------------------

const cleanupExpired = async () => {

    const result = await pool.query(
        `DELETE FROM public.rate_limits
         WHERE window_expires_at <= CURRENT_TIMESTAMP`
    );

    return result.rowCount;
};

// ---------------------------------------
// EXPORT
// ---------------------------------------

module.exports = {

    RATE_LIMIT_ACTIONS,

    consume,

    cleanupExpired
};