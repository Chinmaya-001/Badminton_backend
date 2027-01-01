const assert = require("node:assert/strict");

const crypto = require("node:crypto");

const pool = require("./src/config/database");

const {
    consume,
    RATE_LIMIT_ACTIONS
} = require("./src/services/rateLimitService");

const test = async () => {

    try {

        const identifier =
            `test-${crypto.randomUUID()}`;

        for (let i = 1; i <= 6; i++) {

            const result = await consume({

                action:
                    RATE_LIMIT_ACTIONS.PASSWORD_RESET_ACCOUNT,

                identifier,

                maxRequests: 5,

                windowSeconds: 60
            });

            assert.equal(
                result.allowed,
                i <= 5
            );

            console.log(`Request ${i}:`, result);
        }

        console.log(
            "\nAll rate limiting tests passed!"
        );

    } catch (error) {

        console.error(
            "Rate limit test failed:",
            error.message
        );

        process.exitCode = 1;

    } finally {

        await pool.end();
    }
};

test();