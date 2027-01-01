const crypto = require("node:crypto");

const config = require("../config/passwordReset");

// ---------------------------------------
// GENERATE SECURE OTP
// ---------------------------------------

const generateOtp = () => {

    const length = config.otp.length;

    const max = Math.pow(10, length);

    return crypto
        .randomInt(0, max)
        .toString()
        .padStart(length, "0");
};

// ---------------------------------------
// VALIDATE OTP FORMAT
// ---------------------------------------

const isValidOtp = (otp) => {

    if (typeof otp !== "string") {
        return false;
    }

    const pattern = new RegExp(
        `^\\d{${config.otp.length}}$`
    );

    return pattern.test(otp);
};

// ---------------------------------------
// HASH OTP
// ---------------------------------------

const hashOtp = ({
    otp,
    requestId,
    accountId,
    accountRole
}) => {

    if (!isValidOtp(otp)) {
        throw new Error("Invalid OTP format");
    }

    if (
        !requestId ||
        !accountId ||
        !accountRole
    ) {
        throw new Error("Missing OTP context");
    }

    const payload = JSON.stringify([
        "SHUTTLEX_PASSWORD_RESET",
        String(requestId),
        String(accountId),
        accountRole,
        otp
    ]);

    return crypto
        .createHmac(
            "sha256",
            Buffer.from(config.otp.secret, "hex")
        )
        .update(payload)
        .digest("hex");
};

// ---------------------------------------
// VERIFY OTP
// ---------------------------------------

const verifyOtp = ({
    otp,
    storedHash,
    requestId,
    accountId,
    accountRole
}) => {

    if (!isValidOtp(otp)) {
        return false;
    }

    if (
        typeof storedHash !== "string" ||
        !/^[a-fA-F0-9]{64}$/.test(storedHash)
    ) {
        return false;
    }

    const calculatedHash = hashOtp({
        otp,
        requestId,
        accountId,
        accountRole
    });

    return crypto.timingSafeEqual(
        Buffer.from(calculatedHash, "hex"),
        Buffer.from(storedHash, "hex")
    );
};

// ---------------------------------------
// GENERATE PASSWORD RESET TOKEN
// ---------------------------------------

const generateResetToken = () => {

    return crypto
        .randomBytes(config.resetToken.bytes)
        .toString("hex");
};

// ---------------------------------------
// VALIDATE RESET TOKEN FORMAT
// ---------------------------------------

const isValidResetToken = (token) => {

    return (
        typeof token === "string" &&
        /^[a-f0-9]{64}$/.test(token)
    );
};

// ---------------------------------------
// HASH RESET TOKEN
// ---------------------------------------

const hashResetToken = (token) => {

    if (!isValidResetToken(token)) {
        throw new Error("Invalid reset token");
    }

    return crypto
        .createHash("sha256")
        .update(token)
        .digest("hex");
};

// ---------------------------------------
// GET OTP EXPIRY
// ---------------------------------------

const getOtpExpiry = () => {

    return new Date(
        Date.now() +
        config.otp.expiryMinutes * 60 * 1000
    );
};

// ---------------------------------------
// GET RESET TOKEN EXPIRY
// ---------------------------------------

const getResetTokenExpiry = () => {

    return new Date(
        Date.now() +
        config.resetToken.expiryMinutes * 60 * 1000
    );
};

// ---------------------------------------
// VALIDATE NEW PASSWORD
// ---------------------------------------

const validateNewPassword = (password) => {

    if (typeof password !== "string") {

        return {
            valid: false,
            message: "Password is required"
        };
    }

    if (password.length < config.password.minLength) {

        return {
            valid: false,
            message:
                `Password must contain at least ` +
                `${config.password.minLength} characters`
        };
    }

    if (
        Buffer.byteLength(password, "utf8") >
        config.password.maxBytes
    ) {

        return {
            valid: false,
            message: "Password exceeds the maximum allowed length"
        };
    }

    return {
        valid: true
    };
};

// ---------------------------------------
// EXPORT
// ---------------------------------------

module.exports = {

    generateOtp,
    isValidOtp,
    hashOtp,
    verifyOtp,

    generateResetToken,
    isValidResetToken,
    hashResetToken,

    getOtpExpiry,
    getResetTokenExpiry,

    validateNewPassword
};