const express = require("express");

const {
    getRefereeProfile,
    startMatch,
    updateScore,
    getMyMatches,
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



router.get("/me/profile",getRefereeProfile);

router.patch("/me/profile", handlePhotoUpload, updateProfile);

router.patch("/me/password",updatePassword);

router.patch("/update-avalibility", updateRefereeAvailability)

router.get("/matches", getMyMatches);

router.post("/matches/:matchId/start", startMatch);

router.post("/matches/:matchId/score", updateScore);

module.exports = router;
