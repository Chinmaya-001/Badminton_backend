const express = require("express");

const {
    adminLogin,
    refereeLogin,
    refereeRegister,
    playerRegister,
    playerLogin
} = require("../controllers/authController");

const {
    forgotPassword,
    verifyOtp,
    resetPassword
} = require("../controllers/passwordResetController");

const {
    handlePhotoUpload
} = require("../middleware/uploadMiddleware");

const router = express.Router();

router.post("/admin/login", adminLogin);
router.post("/referee/login", refereeLogin);
router.post("/referee/register", refereeRegister);

router.post("/player/register", handlePhotoUpload, playerRegister);
router.post("/player/login", playerLogin);


router.post("/forgot-password", forgotPassword);

router.post("/verify-otp", verifyOtp);

router.post("/reset-password", resetPassword);

module.exports = router;