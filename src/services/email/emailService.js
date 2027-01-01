const emailConfig = require("../../config/email");

const {
    renderEmail
} = require("./emailRenderer");

const {
    getEmailDefinition
} = require("./emailTypes");

const emailLogService = require("./emailLogService");

const resendProvider = require("./providers/resendProvider");

// ---------------------------------------
// REGISTER EMAIL PROVIDERS
// ---------------------------------------

const providers = Object.freeze({
    resend: resendProvider
});

// ---------------------------------------
// GET ACTIVE PROVIDER
// ---------------------------------------

const getProvider = () => {

    if (
        !Object.prototype.hasOwnProperty.call(
            providers,
            emailConfig.provider
        )
    ) {
        throw new Error("Unsupported email provider");
    }

    return providers[emailConfig.provider];
};

// ---------------------------------------
// VALIDATE EMAIL ADDRESS
// ---------------------------------------

const isValidEmail = (email) => {

    return (
        typeof email === "string" &&
        email.length <= 254 &&
        /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)
    );
};

// ---------------------------------------
// NORMALIZE RECIPIENTS
// ---------------------------------------

const normalizeRecipients = (
    recipients,
    required = false
) => {

    if (recipients === undefined || recipients === null) {

        if (required) {
            throw new Error("Recipient email is required");
        }

        return [];
    }

    const addresses = Array.isArray(recipients)
        ? recipients
        : [recipients];

    if (required && addresses.length === 0) {
        throw new Error("Recipient email is required");
    }

    const normalized = addresses.map((address) => {

        if (typeof address !== "string") {
            throw new Error("Invalid recipient email");
        }

        const email = address.trim();

        if (!isValidEmail(email)) {
            throw new Error("Invalid recipient email");
        }

        return email;
    });

    return [...new Set(normalized)];
};

// ---------------------------------------
// SAFELY UPDATE EMAIL LOGS
// ---------------------------------------

const safeUpdateLogs = async (operation) => {

    try {

        await operation();

        return true;

    } catch (error) {

        console.error("Email log update failed");

        return false;
    }
};

// ---------------------------------------
// CENTRAL EMAIL SENDING FUNCTION
// ---------------------------------------

const send = async ({
    to,
    type,
    data,
    cc,
    bcc,
    replyTo,
    attachments,
    idempotencyKey,
    recipientRole = null,
    recipientId = null,
    clubId = null
} = {}) => {

    let logIds = [];

    let providerResult = null;

    try {

        // ---------------------------------------
        // GET EMAIL DEFINITION
        // ---------------------------------------

        const definition = getEmailDefinition(type);

        // ---------------------------------------
        // VALIDATE RECIPIENTS
        // ---------------------------------------

        const recipients = normalizeRecipients(to, true);

        const ccRecipients = normalizeRecipients(cc);

        const bccRecipients = normalizeRecipients(bcc);

        const allRecipients = [
            ...new Set([
                ...recipients,
                ...ccRecipients,
                ...bccRecipients
            ])
        ];

        // ---------------------------------------
        // PROTECT SENSITIVE EMAILS
        // ---------------------------------------

        if (
            definition.sensitive &&
            (
                recipients.length !== 1 ||
                ccRecipients.length > 0 ||
                bccRecipients.length > 0 ||
                attachments !== undefined
            )
        ) {
            throw new Error(
                "Sensitive emails require a single recipient"
            );
        }

        // ---------------------------------------
        // VALIDATE REPLY-TO
        // ---------------------------------------

        const replyToAddress =
            replyTo || emailConfig.replyTo;

        if (
            replyToAddress &&
            !isValidEmail(replyToAddress)
        ) {
            throw new Error("Invalid reply-to email");
        }

        // ---------------------------------------
        // VALIDATE ATTACHMENTS
        // ---------------------------------------

        if (
            attachments !== undefined &&
            !Array.isArray(attachments)
        ) {
            throw new Error("Attachments must be an array");
        }

        // ---------------------------------------
        // VALIDATE IDEMPOTENCY KEY
        // ---------------------------------------

        if (
            idempotencyKey !== undefined &&
            (
                typeof idempotencyKey !== "string" ||
                idempotencyKey.trim() === "" ||
                idempotencyKey.length > 256
            )
        ) {
            throw new Error("Invalid idempotency key");
        }

        // ---------------------------------------
        // CREATE EMAIL LOGS
        // ---------------------------------------

        const logs = await emailLogService.createLogs({
            type,

            category: definition.category,

            priority: definition.priority,

            recipients: allRecipients,

            recipientRole:
                allRecipients.length === 1
                    ? recipientRole
                    : null,

            recipientId:
                allRecipients.length === 1
                    ? recipientId
                    : null,

            clubId,

            provider: emailConfig.provider,

            idempotencyKey: idempotencyKey || null
        });

        logIds = logs.map((log) => log.id);

        // ---------------------------------------
        // CHECK EMAIL SERVICE STATUS
        // ---------------------------------------

        if (!emailConfig.enabled) {

            const logUpdated = await safeUpdateLogs(
                () => emailLogService.markDisabled(logIds)
            );

            return {
                success: false,

                provider: emailConfig.provider,

                messageId: null,

                status: "DISABLED",

                logIds,

                logUpdated,

                error: {
                    code: "EMAIL_DISABLED"
                }
            };
        }

        // ---------------------------------------
        // RENDER EMAIL
        // ---------------------------------------

        const email = await renderEmail({
            type,
            data
        });

        // ---------------------------------------
        // PREPARE SENDER
        // ---------------------------------------

        const from =
            `${emailConfig.from.name} ` +
            `<${emailConfig.from.address}>`;

        // ---------------------------------------
        // GET EMAIL PROVIDER
        // ---------------------------------------

        const provider = getProvider();

        // ---------------------------------------
        // SEND EMAIL
        // ---------------------------------------

        providerResult = await provider.send({
            from,

            to: recipients,

            subject: email.subject,

            html: email.html,

            text: email.text,

            replyTo: replyToAddress,

            cc: ccRecipients,

            bcc: bccRecipients,

            attachments,

            idempotencyKey
        });

        // ---------------------------------------
        // UPDATE EMAIL LOG STATUS
        // ---------------------------------------

        let logUpdated;

        if (providerResult.success) {

            logUpdated = await safeUpdateLogs(
                () => emailLogService.markAccepted({
                    logIds,

                    messageId: providerResult.messageId
                })
            );

        } else {

            logUpdated = await safeUpdateLogs(
                () => emailLogService.markFailed({
                    logIds,

                    errorCode:
                        providerResult.error?.code ||
                        "EMAIL_SEND_FAILED",

                    errorStatusCode:
                        providerResult.error?.statusCode ||
                        null
                })
            );
        }

        // ---------------------------------------
        // RETURN NORMALIZED RESPONSE
        // ---------------------------------------

        return {
            ...providerResult,

            type: email.type,

            category: email.category,

            priority: email.priority,

            recipientCount: allRecipients.length,

            logIds,

            logUpdated
        };

    } catch (error) {

        console.error("Email service error:", {
            code: "EMAIL_SERVICE_ERROR"
        });

        // ---------------------------------------
        // PRESERVE KNOWN PROVIDER RESULT
        // ---------------------------------------

        if (providerResult?.success) {

            return {
                ...providerResult,

                type,

                logIds,

                logUpdated: false
            };
        }

        // ---------------------------------------
        // MARK PENDING LOGS AS FAILED
        // ---------------------------------------

        let logUpdated = false;

        if (logIds.length > 0) {

            logUpdated = await safeUpdateLogs(
                () => emailLogService.markFailed({
                    logIds,

                    errorCode: "EMAIL_SERVICE_ERROR"
                })
            );
        }

        return {
            success: false,

            provider: emailConfig.provider,

            messageId: null,

            status: "FAILED",

            logIds,

            logUpdated,

            error: {
                code: "EMAIL_SERVICE_ERROR"
            }
        };
    }
};

// ---------------------------------------
// EXPORT EMAIL SERVICE
// ---------------------------------------

module.exports = {
    send
};