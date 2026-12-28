
const express = require("express");

const {
    authenticate,
    requireClubAdmin
} = require("../middleware/authMiddleware");

const {
    getClubAdminProfile,
    getClubAdminDashboard,
    getClubRegistrationCode,
    getAllClubPlayers,
    getClubPlayerById,
    getPendingClubPlayers,
    setClubPlayerPending,
    approveClubPlayer,
    approveRejectedClubPlayer,
    rejectClubPlayer,
    getRejectedClubPlayers,
    searchClubPlayers,

    getAllClubMatches,
    getAllClubDoublesMatches,
    getClubMatchDetails,
    getClubDoublesMatchDetails,

    createClubMatch,
    createClubDoublesMatch,

    updateClubMatch,
    cancelClubMatch,

    updateClubDoublesMatch,
    cancelClubDoublesMatch,


    getAllClubReferees,
    createClubReferee,
    getClubRefereeById,
    updateClubReferee,
    updateClubRefereeStatus

} = require("../controllers/clubAdminController");

const router = express.Router();

// Club Admin authentication
router.use(authenticate);
router.use(requireClubAdmin);

// Club Admin profile
router.get("/me", getClubAdminProfile);
router.get("/dashboard", getClubAdminDashboard);

// Club Registration
router.get("/registration-code", getClubRegistrationCode);

//Players
router.get("/players", getAllClubPlayers);
router.get("/players/pending", getPendingClubPlayers);
router.get("/players/rejected", getRejectedClubPlayers);
router.get("/players/search", searchClubPlayers);
router.get("/players/:playerId", getClubPlayerById);
router.patch("/players/:playerId/approve", approveClubPlayer);
router.patch("/players/:playerId/pending", setClubPlayerPending);
router.patch("/players/:playerId/reject", rejectClubPlayer);
router.patch("/players/:playerId/approve-rejected", approveRejectedClubPlayer);

//Matches
router.get("/matches", getAllClubMatches);
router.get("/doubles-matches", getAllClubDoublesMatches);
router.get("/matches/:matchId", getClubMatchDetails);
router.get("/doubles-matches/:matchId", getClubDoublesMatchDetails);

router.post("/matches", createClubMatch);
router.post("/doubles-matches", createClubDoublesMatch);

router.patch("/matches/:matchId", updateClubMatch);
router.delete("/matches/:matchId", cancelClubMatch);

router.patch("/doubles-matches/:matchId", updateClubDoublesMatch);
router.delete("/doubles-matches/:matchId", cancelClubDoublesMatch);

// Referees
router.get("/referees", getAllClubReferees);
router.post("/referees", createClubReferee);
router.get("/referees/:refereeId", getClubRefereeById);
router.patch("/referees/:refereeId", updateClubReferee);
router.patch("/referees/:refereeId/status", updateClubRefereeStatus);

module.exports = router;
