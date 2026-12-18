
const jwt = require("jsonwebtoken");

const authenticate = (req, res, next) => {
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

        const decoded = jwt.verify(
            parts[1],
            process.env.JWT_SECRET
        );

        req.user = decoded;

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token"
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

// Existing platform-wide admin routes remain
// restricted to Super Admin for now.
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
