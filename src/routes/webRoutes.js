const express = require("express");
const path = require("path");

const router = express.Router();

router.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "../view/index/index.html"));
});

const joinClubPage = path.join(
    __dirname,
    "../view/club/join club/join-club.html"
);

router.get(["/join-club", "/join-club.html"], (req, res) => {
    res.sendFile(
        joinClubPage
    );
});

module.exports = router;
