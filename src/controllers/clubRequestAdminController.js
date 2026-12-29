const pool = require("../config/database");

const allowedStatuses = new Set([
    "PENDING",
    "REVIEWED",
    "APPROVED",
    "REJECTED"
]);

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
    getLatestClubRequests
};
