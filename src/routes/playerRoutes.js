const express = require("express");

const {
    getMyDashboard,
    getPlayerById,
    getPlayerRank,
    getMyProfile,
    getMyMatches,
    getMyMatchDetails,
    getMyUpcomingMatches,
    getMyRatingHistory,
    getPlayerRatingHistory
} = require("../controllers/playerController");

const {
    authenticate, 
    requirePlayer   
} = require("../middleware/authMiddleware");

const {
    updateProfile,
    updatePassword,
    deleteMyPlayer,
    deletePlayerById
} = require("../controllers/accountController");

const {
    handlePhotoUpload
} = require("../middleware/uploadMiddleware");

const router = express.Router();

router.delete("/delete/:playerId", deletePlayerById);

router.use(authenticate);
router.use(requirePlayer)

router.patch("/me/profile",handlePhotoUpload,updateProfile);
router.patch("/me/password",updatePassword);
router.delete("/me",deleteMyPlayer);
router.get("/me", getMyProfile);
router.get("/me/matches", getMyMatches);
router.get("/me/upcoming-matches", getMyUpcomingMatches);
router.get("/me/matches/:matchId", getMyMatchDetails);
router.get("/me/rating-history", getMyRatingHistory);
router.get("/rating-history/:id", getPlayerRatingHistory);
router.get("/:id", getPlayerById);
router.get("/:id/rank", getPlayerRank);

module.exports = router;