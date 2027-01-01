require("dotenv").config();

// ---------------------------------------
// VALIDATE NUMERIC CONFIGURATION
// ---------------------------------------

const getInteger = (key, defaultValue, min, max) => {

    const value = Number(
        process.env[key] ?? defaultValue
    );

    if (
        !Number.isInteger(value) ||
        value < min ||
        value > max
    ) {
        throw new Error(`Invalid configuration: ${key}`);
    }

    return value;
};

// ---------------------------------------
// VALIDATE OTP SECRET
// ---------------------------------------

const otpSecret = process.env.PASSWORD_RESET_OTP_SECRET;

if (
    !otpSecret ||
    !/^[a-fA-F0-9]{64}$/.test(otpSecret)
) {
    throw new Error(
        "PASSWORD_RESET_OTP_SECRET must be a 64-character hexadecimal key"
    );
}

// ---------------------------------------
// PASSWORD RESET CONFIGURATION
// ---------------------------------------

const passwordResetConfig = {

    otp: {

        secret: otpSecret,

        length: getInteger(
            "PASSWORD_RESET_OTP_LENGTH",
            6,
            6,
            8
        ),

        expiryMinutes: getInteger(
            "PASSWORD_RESET_OTP_EXPIRY_MINUTES",
            5,
            1,
            15
        ),

        maxAttempts: getInteger(
            "PASSWORD_RESET_MAX_ATTEMPTS",
            5,
            1,
            10
        )
    },

    rateLimit: {

        resendCooldownSeconds: getInteger(
            "PASSWORD_RESET_RESEND_COOLDOWN_SECONDS",
            60,
            30,
            600
        ),

        maxRequestsPerHour: getInteger(
            "PASSWORD_RESET_MAX_REQUESTS_PER_HOUR",
            5,
            1,
            20
        )
    },

    resetToken: {

        expiryMinutes: getInteger(
            "PASSWORD_RESET_TOKEN_EXPIRY_MINUTES",
            10,
            1,
            30
        ),

        bytes: 32
    },

    password: {

        minLength: getInteger(
            "PASSWORD_RESET_MIN_PASSWORD_LENGTH",
            8,
            8,
            64
        ),

        maxBytes: 72
    }
};

module.exports = passwordResetConfig;