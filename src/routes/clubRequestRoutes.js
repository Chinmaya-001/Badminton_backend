const express = require("express");

const {
    createClubRequest
} = require("../controllers/clubRequestController");

const router = express.Router();

router.post("/", createClubRequest);

module.exports = router;
