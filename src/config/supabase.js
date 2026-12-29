const { createClient } = require("@supabase/supabase-js");
const { randomUUID } = require("node:crypto");

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const BUCKET_NAME =
    process.env.SUPABASE_STORAGE_BUCKET || "player-photos";

let supabase = null;

if (supabaseUrl && supabaseKey) {
    supabase = createClient(supabaseUrl, supabaseKey);
} else {
    console.warn("Supabase credentials not set in environment.");
}

// --------------------------------------------
// Common profile photo upload
// --------------------------------------------

const uploadProfilePhoto = async (
    role,
    userId,
    fileBuffer,
    mimeType,
    originalName
) => {
    if (!supabase) {
        throw new Error("Supabase client is not initialized");
    }

    const folders = {
        PLAYER: "players",
        REFEREE: "referees"
    };

    const folder = folders[role];

    if (!folder) {
        throw new Error("Invalid account role for photo upload");
    }

    const extMap = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/heic": "heic"
    };

    const ext = extMap[mimeType];

    if (!ext) {
        throw new Error("Unsupported image format");
    }

    if (!Buffer.isBuffer(fileBuffer) || !fileBuffer.length) {
        throw new Error("Invalid image file");
    }

    const filePath =
        `${folder}/${userId}/profile_${Date.now()}_${randomUUID()}.${ext}`;

    const { error } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(filePath, fileBuffer, {
            contentType: mimeType,
            upsert: false
        });

    if (error) {
        console.error("Supabase upload error:", error);
        throw error;
    }

    return filePath;
};

// --------------------------------------------
// Upload player photo
// --------------------------------------------

const uploadPlayerPhoto = async (
    playerId,
    fileBuffer,
    mimeType,
    originalName
) => {
    return uploadProfilePhoto(
        "PLAYER",
        playerId,
        fileBuffer,
        mimeType,
        originalName
    );
};

// --------------------------------------------
// Upload referee photo
// --------------------------------------------

const uploadRefereePhoto = async (
    refereeId,
    fileBuffer,
    mimeType,
    originalName
) => {
    return uploadProfilePhoto(
        "REFEREE",
        refereeId,
        fileBuffer,
        mimeType,
        originalName
    );
};

// --------------------------------------------
// Generate signed photo URL
// --------------------------------------------

const getPhotoSignedUrl = async (photoPath) => {
    if (!photoPath) return null;

    if (
        photoPath.startsWith("http://") ||
        photoPath.startsWith("https://")
    ) {
        return photoPath;
    }

    if (!supabase) return null;

    try {
        const { data, error } = await supabase.storage
            .from(BUCKET_NAME)
            .createSignedUrl(photoPath, 604800);

        if (error || !data) {
            console.error("Error generating signed URL:", error);
            return null;
        }

        return data.signedUrl;

    } catch (error) {
        console.error("Signed URL exception:", error);
        return null;
    }
};

// --------------------------------------------
// Common profile photo deletion
// --------------------------------------------

const deleteProfilePhoto = async (photoPath) => {
    if (
        !photoPath ||
        photoPath.startsWith("http://") ||
        photoPath.startsWith("https://")
    ) {
        return;
    }

    if (!supabase) return;

    try {
        const { error } = await supabase.storage
            .from(BUCKET_NAME)
            .remove([photoPath]);

        if (error) {
            console.error("Failed to delete profile photo:", error);
        }

    } catch (error) {
        console.error("Profile photo deletion error:", error);
    }
};

// --------------------------------------------
// Delete player photo
// --------------------------------------------

const deletePlayerPhoto = async (photoPath) => {
    return deleteProfilePhoto(photoPath);
};

// --------------------------------------------
// Delete referee photo
// --------------------------------------------

const deleteRefereePhoto = async (photoPath) => {
    return deleteProfilePhoto(photoPath);
};

// --------------------------------------------
// Exports
// --------------------------------------------

module.exports = {
    supabase,

    uploadProfilePhoto,
    uploadPlayerPhoto,
    uploadRefereePhoto,

    getPhotoSignedUrl,

    deleteProfilePhoto,
    deletePlayerPhoto,
    deleteRefereePhoto,

    BUCKET_NAME
};