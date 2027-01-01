const fs = require("node:fs/promises");
const path = require("node:path");
const Handlebars = require("handlebars");

const emailConfig = require("../../config/email");

const {
    getEmailDefinition,
    validateEmailData
} = require("./emailTypes");

// ---------------------------------------
// TEMPLATE CONFIGURATION
// ---------------------------------------

const TEMPLATE_DIRECTORY = path.join(
    __dirname,
    "templates"
);

const handlebars = Handlebars.create();

const templateCache = new Map();

// ---------------------------------------
// LOAD AND COMPILE TEMPLATE
// ---------------------------------------

const loadTemplate = async (
    relativePath,
    escapeHtml = true
) => {

    const cacheKey = `${relativePath}:${escapeHtml}`;

    if (templateCache.has(cacheKey)) {
        return templateCache.get(cacheKey);
    }

    const templatePath = path.join(
        TEMPLATE_DIRECTORY,
        relativePath
    );

    const source = await fs.readFile(
        templatePath,
        "utf8"
    );

    const compiledTemplate = handlebars.compile(
        source,
        {
            strict: true,
            noEscape: !escapeHtml
        }
    );

    templateCache.set(
        cacheKey,
        compiledTemplate
    );

    return compiledTemplate;
};

// ---------------------------------------
// RENDER EMAIL
// ---------------------------------------

const renderEmail = async ({
    type,
    data
}) => {

    // Get email definition

    const definition = getEmailDefinition(type);

    // Validate required template variables

    validateEmailData(type, data);

    // ---------------------------------------
    // PREPARE TEMPLATE CONTEXT
    // ---------------------------------------

    const context = {
        ...data,

        subject: definition.subject,

        app: {
            name: emailConfig.app.name,
            url: emailConfig.app.url,
            supportEmail:
                emailConfig.app.supportEmail || ""
        },

        year: new Date().getFullYear()
    };

    // ---------------------------------------
    // LOAD EMAIL TEMPLATES
    // ---------------------------------------

    const [
        contentTemplate,
        layoutTemplate,
        textTemplate
    ] = await Promise.all([

        loadTemplate(
            `${definition.template}.hbs`
        ),

        loadTemplate(
            "layouts/base.hbs"
        ),

        loadTemplate(
            `${definition.template}.txt.hbs`,
            false
        )
    ]);

    // ---------------------------------------
    // RENDER EMAIL CONTENT
    // ---------------------------------------

    const content = contentTemplate(context);

    // ---------------------------------------
    // APPLY COMMON EMAIL LAYOUT
    // ---------------------------------------

    const html = layoutTemplate({
        ...context,

        content: new handlebars.SafeString(content)
    });

    // ---------------------------------------
    // GENERATE PLAIN-TEXT EMAIL
    // ---------------------------------------

    const text = textTemplate(context);

    // ---------------------------------------
    // RETURN RENDERED EMAIL
    // ---------------------------------------

    return {
        type,

        category: definition.category,

        subject: definition.subject,

        priority: definition.priority,

        sensitive: definition.sensitive,

        html,

        text
    };
};

// ---------------------------------------
// CLEAR TEMPLATE CACHE
// ---------------------------------------

const clearTemplateCache = () => {

    templateCache.clear();
};

// ---------------------------------------
// EXPORT
// ---------------------------------------

module.exports = {
    renderEmail,
    clearTemplateCache
};