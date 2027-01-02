// ---------------------------------------
// EMAIL CATEGORIES
// ---------------------------------------

const EMAIL_CATEGORIES = Object.freeze({
    SECURITY: "SECURITY",
    ACCOUNT: "ACCOUNT",
    MATCH: "MATCH",
    CLUB: "CLUB",
    SYSTEM: "SYSTEM",
    MARKETING: "MARKETING"
});

// ---------------------------------------
// EMAIL TYPES
// ---------------------------------------

const EMAIL_TYPES = Object.freeze({
    PASSWORD_RESET: "PASSWORD_RESET",
    EMAIL_VERIFICATION: "EMAIL_VERIFICATION",
    PASSWORD_CHANGED: "PASSWORD_CHANGED",

    WELCOME: "WELCOME",
    ACCOUNT_APPROVED: "ACCOUNT_APPROVED",
    ACCOUNT_REJECTED: "ACCOUNT_REJECTED",

    MATCH_SCHEDULED: "MATCH_SCHEDULED",
    MATCH_REMINDER: "MATCH_REMINDER",
    MATCH_CANCELLED: "MATCH_CANCELLED",
    MATCH_RESULT: "MATCH_RESULT",

    REFEREE_ASSIGNMENT: "REFEREE_ASSIGNMENT",

    CLUB_REGISTERED: "CLUB_REGISTERED",
    CLUB_APPROVED: "CLUB_APPROVED",
    CLUB_REJECTED: "CLUB_REJECTED",

    ANNOUNCEMENT: "ANNOUNCEMENT"
});

// ---------------------------------------
// EMAIL TEMPLATE REGISTRY
// ---------------------------------------

const EMAIL_DEFINITIONS = Object.freeze({

    [EMAIL_TYPES.PASSWORD_RESET]: {
        category: EMAIL_CATEGORIES.SECURITY,

        subject: "Reset your ShuttleX password",

        template: "passwordReset",

        requiredFields: [
            "name",
            "otp",
            "expiresIn"
        ],

        priority: "HIGH",

        sensitive: true

    },

    [EMAIL_TYPES.CLUB_APPROVED]: {
        category: EMAIL_CATEGORIES.CLUB,
        subject: "Your ShuttleX club has been approved",
        template: "clubApproved",
        requiredFields: [
            "name",
            "clubName",
            "email",
            "temporaryPassword"
        ],
        priority: "HIGH",
        sensitive: true

    },

    [EMAIL_TYPES.CLUB_REJECTED]: {
        category: EMAIL_CATEGORIES.CLUB,
        subject: "Update on your ShuttleX club request",
        template: "clubRejected",
        requiredFields: [
            "name",
            "clubName",
            "reason"
        ],
        priority: "NORMAL",
        sensitive: false
    }

});

// ---------------------------------------
// GET EMAIL DEFINITION
// ---------------------------------------

const getEmailDefinition = (type) => {

    if (
        typeof type !== "string" ||
        !Object.prototype.hasOwnProperty.call(
            EMAIL_DEFINITIONS,
            type
        )
    ) {
        throw new Error(
            "Unsupported or unconfigured email type"
        );
    }

    return EMAIL_DEFINITIONS[type];
};

// ---------------------------------------
// VALIDATE TEMPLATE DATA
// ---------------------------------------

const validateEmailData = (type, data) => {

    const definition = getEmailDefinition(type);

    if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data)
    ) {
        throw new Error("Invalid email template data");
    }

    const missingFields =
        definition.requiredFields.filter((field) => {

            if (
                !Object.prototype.hasOwnProperty.call(
                    data,
                    field
                )
            ) {
                return true;
            }

            const value = data[field];

            return (
                value === undefined ||
                value === null ||
                (
                    typeof value === "string" &&
                    value.trim() === ""
                )
            );
        });

    if (missingFields.length > 0) {
        throw new Error(
            `Missing required email fields: ${missingFields.join(", ")}`
        );
    }

    return true;
};

// ---------------------------------------
// EXPORT
// ---------------------------------------

module.exports = {
    EMAIL_CATEGORIES,
    EMAIL_TYPES,
    EMAIL_DEFINITIONS,
    getEmailDefinition,
    validateEmailData
};
