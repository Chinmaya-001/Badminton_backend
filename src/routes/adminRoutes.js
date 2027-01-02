
const express = require("express");
const {
    getAdminProfile,
    getAdminDashboard,
    createMatch,
    getAllMatches,
    getMatchDetails,
    cancelMatch,
    updateMatch,
    getAllReferees,
    getRefereeByName,
    getAllPlayers,
    getPlayerByName,
    getPendingPlayers,
    approvePlayer,
    setPlayerPending,
    rejectPlayer,
    getRejectedPlayers,
    approveRejectedPlayer,
    createReferee,
    createClub,
    encryptExistingClubCode
} = require("../controllers/adminController");


const {
    updateProfile,
    updatePassword
} = require("../controllers/accountController");

const {
    authenticate,
    requireSuperAdmin
} = require("../middleware/authMiddleware");

const { getPlayerById } = require("../controllers/playerController");

const {
    getLatestClubRequests,
    approveClubRequest,
    rejectClubRequest
} = require("../controllers/clubRequestAdminController");

const router = express.Router();

// Only authenticated Super Admins can access these routes.
router.use(authenticate);
router.use(requireSuperAdmin);

// Admin profile
router.get("/me", getAdminProfile);
router.patch("/me/update", updateProfile);
router.patch("/me/password", updatePassword);

// Dashboard
router.get("/dashboard", getAdminDashboard);

// Club management
router.post("/clubs", createClub);
router.post("/clubs/encrypt-existing-code", encryptExistingClubCode);
router.get("/club-requests/latest", getLatestClubRequests);
router.patch("/club-requests/:requestId/approve", approveClubRequest);
router.patch("/club-requests/:requestId/reject", rejectClubRequest);



// Match management
router.post("/matches", createMatch);
router.get("/matches", getAllMatches);
router.get("/matches/:matchId", getMatchDetails);
router.patch("/matches/:matchId", updateMatch);
router.patch("/matches/:matchId/cancel", cancelMatch);

// Player management
router.get("/players/all", getAllPlayers);
router.get("/players/search", getPlayerByName);
router.get("/players/pending", getPendingPlayers);
router.patch("/players/:playerId/approve", approvePlayer);
router.patch("/players/:playerId/pending", setPlayerPending);
router.get("/player/:id", getPlayerById);
router.patch("/players/:playerId/reject", rejectPlayer);
router.get("/players/rejected", getRejectedPlayers);
router.patch("/players/:playerId/approve-rejected", approveRejectedPlayer);

// Referee management
router.get("/referees/search", getRefereeByName);
router.get("/referees", getAllReferees);
router.post("/referee/add", createReferee);

module.exports = router;
