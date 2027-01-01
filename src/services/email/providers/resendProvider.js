const { Resend } = require("resend");
const emailConfig = require("../../../config/email");

// ---------------------------------------
// INITIALIZE RESEND CLIENT
// ---------------------------------------

let resendClient = null;

const getClient = () => {

    if (!emailConfig.enabled) {
        throw new Error("Email service is disabled");
    }

    if (!emailConfig.providers.resend.apiKey) {
        throw new Error("Resend API key is missing");
    }

    if (!resendClient) {
        resendClient = new Resend(
            emailConfig.providers.resend.apiKey
        );
    }

    return resendClient;
};

// ---------------------------------------
// SEND EMAIL
// ---------------------------------------

const send = async ({
    from,
    to,
    subject,
    html,
    text,
    replyTo,
    cc,
    bcc,
    attachments,
    idempotencyKey
}) => {

    try {

        const client = getClient();

        const payload = {
            from,
            to,
            subject
        };

        // ---------------------------------------
        // OPTIONAL EMAIL CONTENT
        // ---------------------------------------

        if (html) {
            payload.html = html;
        }

        if (text) {
            payload.text = text;
        }

        if (replyTo) {
            payload.replyTo = replyTo;
        }

        if (cc && cc.length > 0) {
            payload.cc = cc;
        }

        if (bcc && bcc.length > 0) {
            payload.bcc = bcc;
        }

        if (attachments && attachments.length > 0) {
            payload.attachments = attachments;
        }

        // ---------------------------------------
        // SEND EMAIL THROUGH RESEND
        // ---------------------------------------

        const { data, error } = await client.emails.send(
            payload,
            idempotencyKey
                ? { idempotencyKey }
                : undefined
        );

        // ---------------------------------------
        // HANDLE PROVIDER ERROR
        // ---------------------------------------

        if (error) {

            const providerError = new Error(
                error.message || "Email provider rejected request"
            );

            providerError.code =
                error.name || "RESEND_ERROR";

            providerError.statusCode =
                error.statusCode || null;

            throw providerError;
        }

        if (!data?.id) {
            throw new Error(
                "Email provider did not return a message ID"
            );
        }

        // ---------------------------------------
        // NORMALIZED SUCCESS RESPONSE
        // ---------------------------------------

        return {
            success: true,
            provider: "resend",
            messageId: data.id,
            status: "ACCEPTED"
        };

    } catch (error) {

        // Never log email contents, OTPs or API keys

        console.error("Resend email error:", {
            code: error.code || "EMAIL_SEND_FAILED",
            statusCode: error.statusCode || null
        });

        return {
            success: false,
            provider: "resend",
            messageId: null,
            status: "FAILED",
            error: {
                code: error.code || "EMAIL_SEND_FAILED",
                statusCode: error.statusCode || null
            }
        };
    }
};

// ---------------------------------------
// EXPORT PROVIDER
// ---------------------------------------

module.exports = {
    name: "resend",
    send
};