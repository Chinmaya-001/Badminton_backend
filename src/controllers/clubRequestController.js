const pool = require("../config/database");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clubTypes = new Set([
    "BADMINTON_CLUB",
    "ACADEMY",
    "STADIUM",
    "INSTITUTION",
    "PRIVATE_COURT",
    "OTHER"
]);
const designations = new Set([
    "OWNER",
    "MANAGER",
    "ADMINISTRATOR",
    "COACH",
    "SECRETARY",
    "OTHER"
]);

const requiredTextFields = [
    "clubName",
    "address",
    "city",
    "state",
    "postalCode",
    "country",
    "adminName",
    "adminEmail",
    "adminPhone"
];

const cleanOptionalText = value => {
    if (value === undefined || value === null) return null;
    const cleaned = String(value).trim();
    return cleaned || null;
};

const createClubRequest = async (req, res) => {
    try {
        const body = req.body || {};

        const missingField = requiredTextFields.find(field => {
            return typeof body[field] !== "string" || !body[field].trim();
        });

        if (missingField) {
            return res.status(400).json({
                success: false,
                message: `${missingField} is required`
            });
        }

        if (!clubTypes.has(body.clubType)) {
            return res.status(400).json({
                success: false,
                message: "Invalid club type"
            });
        }

        if (!designations.has(body.designation)) {
            return res.status(400).json({
                success: false,
                message: "Invalid designation"
            });
        }

        const courtCount = Number(body.courtCount);
        const playerCount = Number(body.playerCount);

        if (!Number.isInteger(courtCount) || courtCount < 1) {
            return res.status(400).json({
                success: false,
                message: "courtCount must be a positive integer"
            });
        }

        if (!Number.isInteger(playerCount) || playerCount < 0) {
            return res.status(400).json({
                success: false,
                message: "playerCount must be a non-negative integer"
            });
        }

        const adminEmail = body.adminEmail.trim().toLowerCase();
        const clubEmail = cleanOptionalText(body.clubEmail);

        if (!emailPattern.test(adminEmail)) {
            return res.status(400).json({
                success: false,
                message: "Invalid administrator email"
            });
        }

        if (clubEmail && !emailPattern.test(clubEmail.toLowerCase())) {
            return res.status(400).json({
                success: false,
                message: "Invalid club email"
            });
        }

        const website = cleanOptionalText(body.website);
        if (website) {
            try {
                new URL(website);
            } catch (_error) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid website URL"
                });
            }
        }

        if (body.agreement !== true) {
            return res.status(400).json({
                success: false,
                message: "Agreement is required"
            });
        }

        const result = await pool.query(
            `INSERT INTO public.club_requests (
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
                agreement
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9,
                $10, $11, $12, $13, $14, $15, $16, $17, $18
            )
            RETURNING id, status, created_at`,
            [
                body.clubName.trim(),
                body.clubType,
                clubEmail ? clubEmail.toLowerCase() : null,
                courtCount,
                playerCount,
                cleanOptionalText(body.description),
                website,
                body.address.trim(),
                body.city.trim(),
                body.state.trim(),
                body.postalCode.trim(),
                body.country.trim(),
                body.adminName.trim(),
                adminEmail,
                body.adminPhone.trim(),
                body.designation,
                cleanOptionalText(body.message),
                true
            ]
        );

        return res.status(201).json({
            success: true,
            message: "Club request submitted successfully",
            request: result.rows[0]
        });
    } catch (error) {
        console.error("Create club request error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to submit club request"
        });
    }
};

module.exports = {
    createClubRequest
};
