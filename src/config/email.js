require("dotenv").config();

const emailConfig = {
    // ---------------------------------------
    // GENERAL CONFIGURATION
    // ---------------------------------------

    enabled:
        process.env.EMAIL_ENABLED?.toLowerCase() === "true",

    provider:
        (process.env.EMAIL_PROVIDER || "resend").toLowerCase(),

    // ---------------------------------------
    // DEFAULT SENDER
    // ---------------------------------------

    from: {
        name: process.env.EMAIL_FROM_NAME || "ShuttleX",
        address: process.env.EMAIL_FROM_ADDRESS
    },

    replyTo: process.env.EMAIL_REPLY_TO || undefined,

    // ---------------------------------------
    // APPLICATION BRANDING
    // ---------------------------------------

    app: {
        name: process.env.EMAIL_APP_NAME || "ShuttleX",
        url: process.env.EMAIL_APP_URL || "https://shuttlex.online",
        supportEmail: process.env.EMAIL_REPLY_TO
    },

    // ---------------------------------------
    // EMAIL PROVIDERS
    // ---------------------------------------

    providers: {
        resend: {
            apiKey: process.env.RESEND_API_KEY
        }
    }
};

// ---------------------------------------
// VALIDATE EMAIL CONFIGURATION
// ---------------------------------------

const validateEmailConfig = () => {

    if (!emailConfig.enabled) {
        return;
    }

    const supportedProviders = ["resend"];

    if (!supportedProviders.includes(emailConfig.provider)) {
        throw new Error(
            `Unsupported email provider: ${emailConfig.provider}`
        );
    }

    if (
        !emailConfig.from.address ||
        !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(
            emailConfig.from.address
        )
    ) {
        throw new Error(
            "EMAIL_FROM_ADDRESS is missing or invalid"
        );
    }

    if (
        emailConfig.provider === "resend" &&
        !emailConfig.providers.resend.apiKey
    ) {
        throw new Error(
            "RESEND_API_KEY is missing"
        );
    }
};

// Validate configuration when module is loaded
validateEmailConfig();

module.exports = emailConfig;