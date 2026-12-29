const pool = require("../config/database");

const {
    hashPassword,
    comparePassword
} = require("../utils/password");


// --------------------------------------------------
// Get table based on JWT role
// --------------------------------------------------

const getAccountInfo = (role) => {

    const accounts = {
        ADMIN: {
            table: "admins",
            role: "ADMIN"
        },

        REFEREE: {
            table: "referees",
            role: "REFEREE"
        },

        PLAYER: {
            table: "players",
            role: "PLAYER"
        }
    };

    return accounts[role];
};


// --------------------------------------------------
// UPDATE PROFILE
// --------------------------------------------------

const {
    validateAndNormalizeGender
} = require("../utils/gender");

const {
    uploadPlayerPhoto,
    uploadRefereePhoto,
    deletePlayerPhoto,
    deleteRefereePhoto,
    getPhotoSignedUrl
} = require("../config/supabase");



const updateProfile = async (req, res) => {


    console.log("Content-Type:", req.headers["content-type"]);
console.log("Received fields:", Object.keys(req.body || {}));
console.log("Photo received:", Boolean(req.file));
console.log("User role:", req.user.role);


    let newPhotoPath = null;
    let oldPhotoPath = null;
    let profileUpdated = false;

    try {
        const userId = req.user.id;
        const role = req.user.role;

        const account = getAccountInfo(role);

        if (!account) {
            return res.status(403).json({
                success: false,
                message: "Invalid account role"
            });
        }

        const isPlayer = role === "PLAYER";
        const isReferee = role === "REFEREE";
        const supportsPhoto = isPlayer || isReferee;
        const supportsGender = isPlayer || isReferee;

        const {
            name,
            email,
            phone,
            gender
        } = req.body || {};

        const hasPhoto = !!req.file;

        // --------------------------------------------
        // Validate provided fields
        // --------------------------------------------

        if (
            name === undefined &&
            email === undefined &&
            phone === undefined &&
            gender === undefined &&
            !hasPhoto
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one field is required"
            });
        }

        if (
            name !== undefined &&
            (typeof name !== "string" || !name.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid name"
            });
        }

        if (
            email !== undefined &&
            (
                typeof email !== "string" ||
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid email address"
            });
        }

        if (
            phone !== undefined &&
            (
                typeof phone !== "string" ||
                !/^[6-9]\d{9}$/.test(phone.trim())
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid phone number"
            });
        }

        if (hasPhoto && !supportsPhoto) {
            return res.status(400).json({
                success: false,
                message: "Profile photo is not supported for this role"
            });
        }

        // --------------------------------------------
        // Get referee club information
        // --------------------------------------------

        let clubId = null;

        if (isReferee) {

            const refereeResult = await pool.query(
                `SELECT
                    r.club_id,
                    r.is_active,
                    c.status AS club_status
                 FROM public.referees r
                 JOIN public.clubs c ON c.id = r.club_id
                 WHERE r.id = $1`,
                [userId]
            );

            if (refereeResult.rows.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Referee not found"
                });
            }

            const referee = refereeResult.rows[0];

            if (
                !referee.is_active ||
                referee.club_status !== "ACTIVE"
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Referee account or club is inactive"
                });
            }

            clubId = referee.club_id;
        }

        // --------------------------------------------
        // Validate gender
        // --------------------------------------------

        let normalizedGender = null;

        if (gender !== undefined) {

            if (!supportsGender) {
                return res.status(400).json({
                    success: false,
                    message: "Gender update is not supported"
                });
            }

            const genderCheck =
                validateAndNormalizeGender(gender, false);

            if (!genderCheck.valid) {
                return res.status(400).json({
                    success: false,
                    message: genderCheck.message
                });
            }

            normalizedGender = genderCheck.value;
        }

        // --------------------------------------------
        // Check duplicate email
        // --------------------------------------------

        if (email !== undefined) {

            const emailQuery = `
                SELECT id
                FROM ${account.table}
                WHERE LOWER(email) = LOWER($1)
                AND id <> $2
                ${isReferee ? "AND club_id = $3" : ""}
            `;

            const emailParams = [
                email.trim(),
                userId
            ];

            if (isReferee) {
                emailParams.push(clubId);
            }

            const emailResult = await pool.query(
                emailQuery,
                emailParams
            );

            if (emailResult.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Email is already in use"
                });
            }
        }

        // --------------------------------------------
        // Check duplicate phone
        // --------------------------------------------

        if (phone !== undefined) {

            const phoneQuery = `
                SELECT id
                FROM ${account.table}
                WHERE phone = $1
                AND id <> $2
                ${isReferee ? "AND club_id = $3" : ""}
            `;

            const phoneParams = [
                phone.trim(),
                userId
            ];

            if (isReferee) {
                phoneParams.push(clubId);
            }

            const phoneResult = await pool.query(
                phoneQuery,
                phoneParams
            );

            if (phoneResult.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Phone number is already in use"
                });
            }
        }

        // --------------------------------------------
        // Upload profile photo
        // --------------------------------------------

        if (hasPhoto && supportsPhoto) {

            const photoResult = await pool.query(
                `SELECT photo_url
                 FROM ${account.table}
                 WHERE id = $1`,
                [userId]
            );

            if (photoResult.rows.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Account not found"
                });
            }

            oldPhotoPath =
                photoResult.rows[0].photo_url;

            const uploadPhoto = isPlayer
                ? uploadPlayerPhoto
                : uploadRefereePhoto;

            newPhotoPath = await uploadPhoto(
                userId,
                req.file.buffer,
                req.file.mimetype,
                req.file.originalname
            );
        }

        // --------------------------------------------
        // Build dynamic UPDATE
        // --------------------------------------------

        const fields = [];
        const values = [];

        let parameterIndex = 1;

        if (name !== undefined) {
            fields.push(`name = $${parameterIndex++}`);
            values.push(name.trim());
        }

        if (email !== undefined) {
            fields.push(`email = $${parameterIndex++}`);
            values.push(email.trim().toLowerCase());
        }

        if (phone !== undefined) {
            fields.push(`phone = $${parameterIndex++}`);
            values.push(phone.trim());
        }

        if (gender !== undefined && supportsGender) {
            fields.push(`gender = $${parameterIndex++}`);
            values.push(normalizedGender);
        }

        if (newPhotoPath !== null && supportsPhoto) {
            fields.push(`photo_url = $${parameterIndex++}`);
            values.push(newPhotoPath);
        }

        if (fields.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No valid fields to update"
            });
        }

        if (isReferee) {
            fields.push(
                "updated_at = CURRENT_TIMESTAMP"
            );
        }

        values.push(userId);

        let whereClause = `id = $${parameterIndex++}`;

        if (isReferee) {
            whereClause += `
                AND club_id = $${parameterIndex++}
                AND is_active = TRUE
                AND EXISTS (
                    SELECT 1
                    FROM public.clubs c
                    WHERE c.id = referees.club_id
                    AND c.status = 'ACTIVE'
                )
            `;

            values.push(clubId);
        }

        let returningFields = "id, name, email, phone";

        if (supportsPhoto) {
            returningFields += ", gender, photo_url";
        }

        if (isReferee) {
            returningFields += `,
                club_id,
                is_active,
                is_available,
                updated_at
            `;
        }

        // --------------------------------------------
        // Update database
        // --------------------------------------------

        const result = await pool.query(
            `UPDATE ${account.table}
             SET ${fields.join(", ")}
             WHERE ${whereClause}
             RETURNING ${returningFields}`,
            values
        );

        if (result.rows.length === 0) {

            return res.status(isReferee ? 403 : 404).json({
                success: false,
                message: isReferee
                    ? "Referee account or club is inactive"
                    : "Account not found"
            });
        }

        profileUpdated = true;

        const updatedAccount = result.rows[0];

        // --------------------------------------------
        // Delete previous profile photo
        // --------------------------------------------

        if (
            newPhotoPath &&
            oldPhotoPath &&
            oldPhotoPath !== newPhotoPath
        ) {
            const deletePhoto = isPlayer
                ? deletePlayerPhoto
                : deleteRefereePhoto;

            const expectedPrefix = isPlayer
                ? `players/${userId}/`
                : `referees/${userId}/`;

            if (oldPhotoPath.startsWith(expectedPrefix)) {
                deletePhoto(oldPhotoPath).catch(error => {
                    console.error(
                        "Failed to delete old photo:",
                        error
                    );
                });
            }
        }

        // --------------------------------------------
        // Generate signed photo URL
        // --------------------------------------------

        let photoUrl = null;

        if (supportsPhoto) {
            photoUrl = await getPhotoSignedUrl(
                updatedAccount.photo_url
            );
        }

        // --------------------------------------------
        // Response
        // --------------------------------------------

        return res.status(200).json({
            success: true,
            message: "Profile updated successfully",

            account: {
                id: updatedAccount.id,
                name: updatedAccount.name,
                email: updatedAccount.email,
                phone: updatedAccount.phone,

                ...(supportsPhoto && {
                    gender: updatedAccount.gender || null,
                    photoUrl
                }),

                ...(isReferee && {
                    clubId: Number(updatedAccount.club_id),
                    isActive: updatedAccount.is_active,
                    isAvailable: updatedAccount.is_available,
                    updatedAt: updatedAccount.updated_at
                }),

                role
            }
        });

    } catch (error) {

        console.error("Update profile error:", error);

        if (error.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "Email or phone is already in use"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to update profile"
        });

    } finally {

        // Remove newly uploaded photo if database update failed
        if (newPhotoPath && !profileUpdated) {

            const deletePhoto = req.user.role === "PLAYER"
                ? deletePlayerPhoto
                : deleteRefereePhoto;

            await deletePhoto(newPhotoPath);
        }
    }
};


// --------------------------------------------------
// UPDATE PASSWORD
// --------------------------------------------------

const updatePassword = async (req, res) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;

        const account = getAccountInfo(role);

        if (!account) {
            return res.status(403).json({
                success: false,
                message: "Invalid account role"
            });
        }

        const isReferee = role === "REFEREE";

        const {
            currentPassword,
            newPassword
        } = req.body || {};

        // --------------------------------------------
        // Validate passwords
        // --------------------------------------------

        if (
            typeof currentPassword !== "string" ||
            typeof newPassword !== "string" ||
            !currentPassword.trim() ||
            !newPassword.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Current password and new password are required"
            });
        }

        const minLength = isReferee ? 8 : 6;

        if (newPassword.length < minLength) {
            return res.status(400).json({
                success: false,
                message: `New password must be at least ${minLength} characters`
            });
        }

        if (Buffer.byteLength(newPassword, "utf8") > 72) {
            return res.status(400).json({
                success: false,
                message: "New password must not exceed 72 bytes"
            });
        }

        // --------------------------------------------
        // Get account information
        // --------------------------------------------

        let result;

        if (isReferee) {

            result = await pool.query(
                `SELECT
                    r.id,
                    r.password_hash,
                    r.is_active,
                    c.status AS club_status
                 FROM public.referees r
                 JOIN public.clubs c
                    ON c.id = r.club_id
                 WHERE r.id = $1`,
                [userId]
            );

        } else {

            result = await pool.query(
                `SELECT
                    id,
                    password_hash
                 FROM ${account.table}
                 WHERE id = $1`,
                [userId]
            );
        }

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Account not found"
            });
        }

        const accountData = result.rows[0];

        // --------------------------------------------
        // Check referee account and club status
        // --------------------------------------------

        if (
            isReferee &&
            (
                !accountData.is_active ||
                accountData.club_status !== "ACTIVE"
            )
        ) {
            return res.status(403).json({
                success: false,
                message: "Referee account or club is inactive"
            });
        }

        if (!accountData.password_hash) {
            return res.status(400).json({
                success: false,
                message: "Password is not configured for this account"
            });
        }

        // --------------------------------------------
        // Verify current password
        // --------------------------------------------

        const passwordMatch = await comparePassword(
            currentPassword,
            accountData.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Current password is incorrect"
            });
        }

        // --------------------------------------------
        // Prevent reuse of current password
        // --------------------------------------------

        const samePassword = await comparePassword(
            newPassword,
            accountData.password_hash
        );

        if (samePassword) {
            return res.status(400).json({
                success: false,
                message: "New password must be different from current password"
            });
        }

        // --------------------------------------------
        // Hash new password
        // --------------------------------------------

        const newPasswordHash =
            await hashPassword(newPassword);

        // --------------------------------------------
        // Build update query
        // --------------------------------------------

        const updateQuery = isReferee
            ? `UPDATE public.referees r
               SET
                    password_hash = $1,
                    updated_at = CURRENT_TIMESTAMP
               WHERE r.id = $2
               AND r.password_hash = $3
               AND r.is_active = TRUE
               AND EXISTS (
                    SELECT 1
                    FROM public.clubs c
                    WHERE c.id = r.club_id
                    AND c.status = 'ACTIVE'
               )
               RETURNING r.id`

            : `UPDATE ${account.table}
               SET password_hash = $1
               WHERE id = $2
               AND password_hash = $3
               RETURNING id`;

        const updateResult = await pool.query(
            updateQuery,
            [
                newPasswordHash,
                userId,
                accountData.password_hash
            ]
        );

        if (updateResult.rows.length === 0) {
            return res.status(409).json({
                success: false,
                message: "Account status or password has changed. Please try again"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Password updated successfully"
        });

    } catch (error) {

        console.error(
            "Update password error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to update password"
        });
    }
};


// --------------------------------------------------
// DELETE PLAYER ACCOUNT
// --------------------------------------------------

const deleteMyPlayer = async (req, res) => {
    let client;
    let transactionStarted = false;
    let photoPath = null;

    try {
        client = await pool.connect();
        await client.query("BEGIN");
        transactionStarted = true;

        const playerResult = await client.query(
            `SELECT photo_url
             FROM players
             WHERE id = $1
             FOR UPDATE`,
            [req.user.id]
        );

        if (playerResult.rows.length === 0) {
            await client.query("ROLLBACK");
            transactionStarted = false;
            return res.status(404).json({
                success: false,
                message: "Player not found"
            });
        }

        photoPath = playerResult.rows[0].photo_url;

        const matchesResult = await client.query(
            `SELECT id
             FROM matches
             WHERE player1_id = $1 OR player2_id = $1`,
            [req.user.id]
        );
        const matchIds = matchesResult.rows.map(match => match.id);

        await client.query(
            `UPDATE rating_history
             SET match_id = NULL
             WHERE match_id = ANY($1::int[]) AND player_id <> $2`,
            [matchIds, req.user.id]
        );

        await client.query(
            `DELETE FROM rating_history
             WHERE player_id = $1`,
            [req.user.id]
        );

        await client.query(
            `DELETE FROM doubles_matches
             WHERE team1_player1_id = $1
                OR team1_player2_id = $1
                OR team2_player1_id = $1
                OR team2_player2_id = $1`,
            [req.user.id]
        );

        await client.query(
            `DELETE FROM matches
             WHERE player1_id = $1 OR player2_id = $1`,
            [req.user.id]
        );

        await client.query(
            `DELETE FROM players
             WHERE id = $1`,
            [req.user.id]
        );

        await client.query("COMMIT");
        transactionStarted = false;
        await deletePlayerPhoto(photoPath);

        return res.status(200).json({
            success: true,
            message: "Player account and related data deleted successfully"
        });
    } catch (error) {
        if (client && transactionStarted) {
            try {
                await client.query("ROLLBACK");
            } catch (rollbackError) {
                console.error("Rollback player deletion failed:", rollbackError);
            }
        }
        console.error("Delete player account error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to delete player account"
        });
    } finally {
        if (client) {
            client.release();
        }
    }
};

const deletePlayerById = async (req, res) => {
    const playerId = Number(req.params.playerId);
    const { password } = req.body || {};

    if (!Number.isInteger(playerId) || playerId <= 0) {
        return res.status(400).json({
            success: false,
            message: "A valid player ID is required"
        });
    }

    if (!password) {
        return res.status(400).json({
            success: false,
            message: "Player password is required"
        });
    }

    try {
        const result = await pool.query(
            `SELECT password_hash
             FROM players
             WHERE id = $1`,
            [playerId]
        );

        if (
            result.rows.length === 0 ||
            !result.rows[0].password_hash ||
            !(await comparePassword(password, result.rows[0].password_hash))
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid player ID or password"
            });
        }

        return deleteMyPlayer({
            user: { id: playerId }
        }, res);
    } catch (error) {
        console.error("Verify player deletion error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to verify player account"
        });
    }
};


module.exports = {
    updateProfile,
    updatePassword,
    deleteMyPlayer,
    deletePlayerById
};