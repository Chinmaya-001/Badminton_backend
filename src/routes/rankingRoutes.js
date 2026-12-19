
const express = require("express");

const {
    authenticate,
    requireRole
} = require("../middleware/authMiddleware");

const {
    getLeaderboard,
    getClubLeaderboard,
    getPlayerRanking,
    getPlayerRank
} = require("../controllers/rankingController");

const router = express.Router();

// Public global leaderboard (existing Player App API)
router.get("/", getLeaderboard);

// Authenticated club leaderboard
router.get("/club",authenticate,
    requireRole("PLAYER", "REFEREE", "CLUB_ADMIN", "SUPER_ADMIN"),
    getClubLeaderboard
);

// Existing player ranking APIs
router.get("/player/:playerId/rank", getPlayerRank);
router.get("/player/:playerId", getPlayerRanking);
router.get("/:playerId/rank", getPlayerRank);
router.get("/:playerId", getPlayerRanking);

module.exports = router;
