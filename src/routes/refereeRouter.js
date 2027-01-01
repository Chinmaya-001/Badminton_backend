const express = require("express");

const {
    getRefereeDashboard,
    getRefereeProfile,
    startMatch,
    startDoublesMatch,
    updateScore,
    undoSinglesScore,
    getMyMatches,
    getMyDoublesMatches,
    updateDoublesScore,
    undoDoublesScore,
    updateRefereeAvailability
} = require("../controllers/refereeController");

const {
    authenticate,
    requireReferee
} = require("../middleware/authMiddleware");

const {
    updateProfile,
    updatePassword
} = require("../controllers/accountController");

const {
    handlePhotoUpload
} = require("../middleware/uploadMiddleware");

const router = express.Router();

router.use(authenticate);
router.use(requireReferee);


router.get("/dashboard", getRefereeDashboard);

router.get("/me/profile",getRefereeProfile);

router.patch("/me/profile", handlePhotoUpload, updateProfile);

router.patch("/me/password",updatePassword);

router.patch("/update-availability", updateRefereeAvailability)

router.get("/matches", getMyMatches);

router.post("/matches/:matchId/start", startMatch);

router.post("/matches/:matchId/score", updateScore);

router.post("/matches/:matchId/score", updateScore);

router.get("/matches/doubles", getMyDoublesMatches);

router.post("/matches/doubles/:matchId/score", updateDoublesScore);

router.post("/matches/doubles/:matchId/undo", undoDoublesScore);

router.post("/matches/doubles/:matchId/start", startDoublesMatch);


module.exports = router;
