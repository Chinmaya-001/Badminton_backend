const pool = require("../config/database");

// ---------------------------------------
// SUPPORTED ACCOUNT ROLES
// ---------------------------------------

const ACCOUNT_ROLES = Object.freeze({
    PLAYER: "PLAYER",
    REFEREE: "REFEREE",
    CLUB_ADMIN: "CLUB_ADMIN",
    SUPER_ADMIN: "SUPER_ADMIN"
});

// ---------------------------------------
// NORMALIZE EMAIL
// ---------------------------------------

const normalizeEmail = (email) => {

    if (typeof email !== "string") {
        return null;
    }

    const normalized = email.trim().toLowerCase();

    if (
        normalized.length > 254 ||
        !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(normalized)
    ) {
        return null;
    }

    return normalized;
};

// ---------------------------------------
// NORMALIZE ROLE
// ---------------------------------------

const normalizeRole = (role) => {

    if (typeof role !== "string") {
        return null;
    }

    const normalized = role.trim().toUpperCase();

    return Object.values(ACCOUNT_ROLES).includes(normalized)
        ? normalized
        : null;
};

// ---------------------------------------
// VALIDATE ACCOUNT OR CLUB ID
// ---------------------------------------

const isValidId = (id) => {

    if (
        typeof id !== "string" &&
        typeof id !== "number"
    ) {
        return false;
    }

    if (
        typeof id === "number" &&
        !Number.isSafeInteger(id)
    ) {
        return false;
    }

    const value = String(id);

    return (
        /^[1-9]\d{0,18}$/.test(value) &&
        BigInt(value) <= 9223372036854775807n
    );
};

// ---------------------------------------
// FORMAT ACCOUNT RESPONSE
// ---------------------------------------

const formatAccount = (account, role) => {

    return {
        id: String(account.id),

        name: account.name,

        email: account.email,

        role,

        isActive: account.is_active,

        clubId: account.club_id
            ? String(account.club_id)
            : null,

        clubName: account.club_name || null,

        clubStatus: account.club_status || null
    };
};

// ---------------------------------------
// FIND ACCOUNT BY EMAIL
// ---------------------------------------

const findAccountByEmail = async ({
    email,
    role,
    clubId = null,
    db = pool
} = {}) => {

    const normalizedEmail = normalizeEmail(email);

    const normalizedRole = normalizeRole(role);

    if (!normalizedEmail || !normalizedRole) {
        return null;
    }

    if (clubId !== null && !isValidId(clubId)) {
        return null;
    }

    if (
        normalizedRole === ACCOUNT_ROLES.SUPER_ADMIN &&
        clubId !== null
    ) {
        return null;
    }

    let result;

    switch (normalizedRole) {

        // ---------------------------------------
        // PLAYER
        // ---------------------------------------

        case ACCOUNT_ROLES.PLAYER:

            result = await db.query(
                `SELECT
                    p.id,
                    p.name,
                    p.email,
                    p.is_active,
                    p.club_id,
                    c.name AS club_name,
                    c.status AS club_status
                 FROM public.players p
                 LEFT JOIN public.clubs c
                    ON c.id = p.club_id
                 WHERE LOWER(p.email) = $1
                 AND p.is_active = TRUE
                 AND p.approval_status = 'APPROVED'
                 AND (
                    p.club_id IS NULL
                    OR c.status = 'ACTIVE'
                 )
                 AND (
                    $2::bigint IS NULL
                    OR p.club_id = $2
                 )
                 LIMIT 2`,
                [
                    normalizedEmail,
                    clubId
                ]
            );

            break;

        // ---------------------------------------
        // REFEREE
        // ---------------------------------------

        case ACCOUNT_ROLES.REFEREE:

            result = await db.query(
                `SELECT
                    r.id,
                    r.name,
                    r.email,
                    r.is_active,
                    r.club_id,
                    c.name AS club_name,
                    c.status AS club_status
                 FROM public.referees r
                 INNER JOIN public.clubs c
                    ON c.id = r.club_id
                 WHERE LOWER(r.email) = $1
                 AND r.is_active = TRUE
                 AND c.status = 'ACTIVE'
                 AND (
                    $2::bigint IS NULL
                    OR r.club_id = $2
                 )
                 LIMIT 2`,
                [
                    normalizedEmail,
                    clubId
                ]
            );

            break;

        // ---------------------------------------
        // CLUB ADMIN
        // ---------------------------------------

        case ACCOUNT_ROLES.CLUB_ADMIN:

            result = await db.query(
                `SELECT
                    a.id,
                    a.name,
                    a.email,
                    a.is_active,
                    ca.club_id,
                    c.name AS club_name,
                    c.status AS club_status
                 FROM public.admins a
                 INNER JOIN public.club_admins ca
                    ON ca.admin_id = a.id
                 INNER JOIN public.clubs c
                    ON c.id = ca.club_id
                 WHERE LOWER(a.email) = $1
                 AND a.role = 'CLUB_ADMIN'
                 AND a.is_active = TRUE
                 AND c.status = 'ACTIVE'
                 AND (
                    $2::bigint IS NULL
                    OR ca.club_id = $2
                 )
                 LIMIT 2`,
                [
                    normalizedEmail,
                    clubId
                ]
            );

            break;

        // ---------------------------------------
        // SUPER ADMIN
        // ---------------------------------------

        case ACCOUNT_ROLES.SUPER_ADMIN:

            result = await db.query(
                `SELECT
                    a.id,
                    a.name,
                    a.email,
                    a.is_active,
                    NULL::bigint AS club_id,
                    NULL::text AS club_name,
                    NULL::text AS club_status
                 FROM public.admins a
                 WHERE LOWER(a.email) = $1
                 AND a.role = 'SUPER_ADMIN'
                 AND a.is_active = TRUE
                 LIMIT 2`,
                [normalizedEmail]
            );

            break;

        default:

            return null;
    }

    // Reject missing or ambiguous accounts.

    if (result.rows.length !== 1) {
        return null;
    }

    return formatAccount(
        result.rows[0],
        normalizedRole
    );
};

// ---------------------------------------
// EXPORT
// ---------------------------------------

module.exports = {
    ACCOUNT_ROLES,
    normalizeEmail,
    normalizeRole,
    isValidId,
    findAccountByEmail
};