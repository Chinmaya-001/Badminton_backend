
const express = require("express");

const {
    getAllClubs,
    generateClubCode
} = require("../controllers/clubController");

const {
    authenticate,
    requireSuperAdmin
} = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authenticate);
router.use(requireSuperAdmin);

router.get("/", getAllClubs);
router.post("/:clubId/generate-code", generateClubCode);

module.exports = router;
