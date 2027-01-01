require("dotenv").config();

const secret = process.env.RATE_LIMIT_SECRET;

if (
    !secret ||
    !/^[a-fA-F0-9]{64}$/.test(secret)
) {
    throw new Error(
        "RATE_LIMIT_SECRET must be a 64-character hexadecimal key"
    );
}

const getInteger = (
    key,
    defaultValue,
    min,
    max
) => {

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

const rateLimitConfig = {

    secret,

    passwordReset: {

        requestIp: {

            maxRequests: getInteger(
                "PASSWORD_RESET_IP_MAX_REQUESTS",
                20,
                1,
                1000
            ),

            windowSeconds: getInteger(
                "PASSWORD_RESET_IP_WINDOW_SECONDS",
                3600,
                60,
                86400
            )
        },

        verifyIp: {

            maxRequests: getInteger(
                "PASSWORD_RESET_VERIFY_IP_MAX_REQUESTS",
                30,
                1,
                1000
            ),

            windowSeconds: getInteger(
                "PASSWORD_RESET_VERIFY_IP_WINDOW_SECONDS",
                900,
                60,
                86400
            )
        },

        submitIp: {

            maxRequests: getInteger(
                "PASSWORD_RESET_SUBMIT_IP_MAX_REQUESTS",
                10,
                1,
                1000
            ),

            windowSeconds: getInteger(
                "PASSWORD_RESET_SUBMIT_IP_WINDOW_SECONDS",
                900,
                60,
                86400
            )
        }
    }
};

module.exports = rateLimitConfig;