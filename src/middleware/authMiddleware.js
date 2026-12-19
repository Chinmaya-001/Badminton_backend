
const jwt = require("jsonwebtoken");
const pool = require("../config/database");

const authenticate = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader) {
            return res.status(401).json({
                success: false,
                message: "Authorization token is required"
            });
        }

        const parts = authHeader.split(" ");

        if (parts.length !== 2 || parts[0] !== "Bearer") {
            return res.status(401).json({
                success: false,
                message: "Invalid authorization format"
            });
        }

        let decoded;

        try {
            decoded = jwt.verify(
                parts[1],
                process.env.JWT_SECRET
            );
        } catch (error) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        req.user = decoded;

        if (decoded.role === "CLUB_ADMIN") {
            const result = await pool.query(
                `SELECT
                    ca.club_id,
                    c.name AS club_name,
                    c.status AS club_status
                 FROM public.club_admins ca
                 JOIN public.clubs c ON c.id = ca.club_id
                 JOIN public.admins a ON a.id = ca.admin_id
                 WHERE ca.admin_id = $1
                   AND a.is_active = true
                   AND a.role = 'CLUB_ADMIN'
                 LIMIT 1`,
                [decoded.id]
            );

            if (result.rows.length === 0) {
                return res.status(403).json({
                    success: false,
                    message: "No active club assignment found"
                });
            }

            const club = result.rows[0];

            if (club.club_status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Your club is currently inactive or suspended"
                });
            }

            req.user.clubId = club.club_id;
            req.user.clubName = club.club_name;
        }

        if (decoded.role === "PLAYER") {
            const allowPendingPlayerDetails =
                req.method === "GET" &&
                req.baseUrl === "/api/players" &&
                (
                    /^\/\d+$/.test(req.path) ||
                    req.path === "/me/rating-history" ||
                    (
                        /^\/rating-history\/\d+$/.test(req.path) &&
                        Number(req.path.split("/").pop()) === Number(decoded.id)
                    )
                );

            const result = await pool.query(
                `SELECT
                    p.club_id,
                    c.name AS club_name,
                    c.status AS club_status,
                    p.approval_status
                 FROM public.players p
                 LEFT JOIN public.clubs c ON c.id = p.club_id
                 WHERE p.id = $1
                   AND p.is_active = true`,
                [decoded.id]
            );

            if (
                result.rows.length === 0 ||
                (result.rows[0].approval_status !== "APPROVED" &&
                    !allowPendingPlayerDetails)
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Player account is inactive or not approved"
                });
            }

            const player = result.rows[0];

            if (!player.club_id) {
                return res.status(403).json({
                    success: false,
                    message: "Player is not assigned to a club"
                });
            }

            if (player.club_status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Your club is currently inactive or suspended"
                });
            }

            req.user.clubId = player.club_id;
            req.user.clubName = player.club_name;
        }

        if (decoded.role === "REFEREE") {
            const result = await pool.query(
                `SELECT
                    r.club_id,
                    c.name AS club_name,
                    c.status AS club_status
                 FROM public.referees r
                 JOIN public.clubs c ON c.id = r.club_id
                 WHERE r.id = $1
                   AND r.is_active = true`,
                [decoded.id]
            );

            if (result.rows.length === 0) {
                return res.status(403).json({
                    success: false,
                    message: "Referee account is inactive or not assigned to a club"
                });
            }

            const referee = result.rows[0];

            if (referee.club_status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Your club is currently inactive or suspended"
                });
            }

            req.user.clubId = referee.club_id;
            req.user.clubName = referee.club_name;
        }

        next();

    } catch (error) {
        console.error("Authentication error:", error);

        return res.status(500).json({
            success: false,
            message: "Authentication failed"
        });
    }
};


const requireRole = (...roles) => {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to access this resource"
            });
        }

        next();
    };
};

const requireAdmin = requireRole("SUPER_ADMIN");

const requireSuperAdmin = requireRole("SUPER_ADMIN");
const requireClubAdmin = requireRole("CLUB_ADMIN");

const requireReferee = requireRole("REFEREE");
const requirePlayer = requireRole("PLAYER");

module.exports = {
    authenticate,
    requireRole,
    requireAdmin,
    requireSuperAdmin,
    requireClubAdmin,
    requireReferee,
    requirePlayer
};
