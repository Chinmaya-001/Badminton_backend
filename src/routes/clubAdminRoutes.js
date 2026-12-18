
const express = require("express");

const {
    authenticate,
    requireClubAdmin
} = require("../middleware/authMiddleware");

const {
    getClubAdminProfile,
    getClubAdminDashboard,
    getAllClubPlayers,
    getClubPlayerById,
    getPendingClubPlayers,
    approveClubPlayer,
    approveRejectedClubPlayer,
    rejectClubPlayer,
    getRejectedClubPlayers,
    searchClubPlayers
} = require("../controllers/clubAdminController");

const router = express.Router();

// Club Admin authentication
router.use(authenticate);
router.use(requireClubAdmin);

// Club Admin profile
router.get("/me", getClubAdminProfile);
router.get("/dashboard", getClubAdminDashboard);

//Players
router.get("/players", getAllClubPlayers);
router.get("/players/:playerId", getClubPlayerById);
router.get("/players/pending", getPendingClubPlayers);
router.patch("/players/:playerId/approve", approveClubPlayer);
router.patch("/players/:playerId/reject", rejectClubPlayer);
router.patch("/players/:playerId/approve-rejected", approveRejectedClubPlayer);
router.get("/players/rejected", getRejectedClubPlayers);
router.get("/players/:playerId", getClubPlayerById);
router.get("/players/search", searchClubPlayers);


module.exports = router;
