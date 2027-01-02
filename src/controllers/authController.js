const pool = require("../config/database");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const {
    comparePassword,
    hashPassword
} = require("../utils/password");

const {
    uploadPlayerPhoto,
    uploadRefereePhoto,
    deletePlayerPhoto,
    deleteRefereePhoto,
    getPhotoSignedUrl
} = require("../config/supabase");


const adminLogin = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        const result = await pool.query(
            `SELECT
                id,
                name,
                email,
                password_hash,
                is_active,
                 role,
                 (
                    SELECT c.id
                    FROM club_admins ca
                    JOIN clubs c ON c.id = ca.club_id
                    WHERE ca.admin_id = admins.id
                    LIMIT 1
                 ) AS club_id,
                 (
                    SELECT c.name
                    FROM club_admins ca
                    JOIN clubs c ON c.id = ca.club_id
                    WHERE ca.admin_id = admins.id
                    LIMIT 1
                 ) AS club_name
             FROM admins
             WHERE LOWER(email) = LOWER($1)`,
            [email.trim()]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const admin = result.rows[0];

        if (!admin.is_active) {
            return res.status(403).json({
                success: false,
                message: "Admin account is inactive"
            });
        }

        if (!["SUPER_ADMIN", "CLUB_ADMIN"].includes(admin.role)) {
            return res.status(403).json({
                success: false,
                message: "Invalid admin role"
            });
        }

        const passwordMatch = await comparePassword(
            password,
            admin.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const token = jwt.sign(
            {
                id: admin.id,
                role: admin.role
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d"
            }
        );

        return res.status(200).json({
            success: true,
            message: "Login successful",
            token,
            admin: {
                id: admin.id,
                name: admin.name,
                email: admin.email,
                 role: admin.role,
                 ...(admin.role === "CLUB_ADMIN"
                     ? {
                         clubId: admin.club_id ? Number(admin.club_id) : null,
                         clubName: admin.club_name || null
                     }
                     : {})
            }
        });

    } catch (error) {
        console.error("Admin login error:", error);

        return res.status(500).json({
            success: false,
            message: "Login failed"
        });
    }
};

const refereeLogin = async (req, res) => {
    try {
        const { email, password, clubId } = req.body || {};

        // Validate credentials
        if (
            typeof email !== "string" ||
            !email.trim() ||
            typeof password !== "string" ||
            !password.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // Validate email format
        if (
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid email address"
            });
        }

        // Validate optional club ID
        if (
            clubId != null &&
            (
                !/^[1-9]\d{0,18}$/.test(String(clubId)) ||
                BigInt(String(clubId)) > 9223372036854775807n
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid club ID"
            });
        }

        // Fetch referee and club information
        const result = await pool.query(
            `SELECT
                r.id,
                r.name,
                r.email,
                r.phone,
                r.gender,
                r.photo_url,
                r.password_hash,
                r.is_active,
                r.is_available,
                r.club_id,
                r.created_at,
                r.updated_at,
                r.last_login_at,

                c.name AS club_name,
                c.status AS club_status

             FROM public.referees r

             JOIN public.clubs c
                ON c.id = r.club_id

             WHERE LOWER(r.email) = $1
             AND ($2::bigint IS NULL OR r.club_id = $2)`,
            [normalizedEmail, clubId ?? null]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Verify password against matching accounts
        const matchingReferees = [];

        for (const account of result.rows) {
            if (!account.password_hash) {
                continue;
            }

            const passwordMatch = await comparePassword(
                password,
                account.password_hash
            );

            if (passwordMatch) {
                matchingReferees.push(account);
            }
        }

        if (matchingReferees.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Handle duplicate credentials across clubs
        if (matchingReferees.length > 1) {
            return res.status(409).json({
                success: false,
                message: "Multiple referee accounts found. Please select your club.",
                requiresClubSelection: true,

                clubs: matchingReferees.map(account => ({
                    clubId: Number(account.club_id),
                    clubName: account.club_name
                }))
            });
        }

        const referee = matchingReferees[0];

        // Check account status
        if (!referee.is_active) {
            return res.status(403).json({
                success: false,
                message: "Referee account is inactive"
            });
        }

        // Check club status
        if (referee.club_status !== "ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "Your club is currently inactive or suspended"
            });
        }

        // Generate profile photo URL
        const photoUrl = referee.photo_url
            ? await getPhotoSignedUrl(referee.photo_url)
            : null;

        // Generate JWT
        const token = jwt.sign(
            {
                id: referee.id,
                role: "REFEREE"
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d"
            }
        );

        // Update last login timestamp
        const loginResult = await pool.query(
            `UPDATE public.referees
             SET last_login_at = CURRENT_TIMESTAMP
             WHERE id = $1
             AND club_id = $2
             AND is_active = TRUE
             RETURNING last_login_at`,
            [referee.id, referee.club_id]
        );

        if (loginResult.rows.length === 0) {
            return res.status(403).json({
                success: false,
                message: "Referee account is inactive"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Login successful",
            token,

            referee: {
                id: referee.id,
                name: referee.name,
                email: referee.email,
                phone: referee.phone,
                gender: referee.gender || null,
                photoUrl,

                role: "REFEREE",

                isActive: referee.is_active,
                isAvailable: referee.is_available,

                clubId: Number(referee.club_id),
                clubName: referee.club_name,

                createdAt: referee.created_at,
                updatedAt: referee.updated_at,

                lastLoginAt:
                    loginResult.rows[0].last_login_at
            }
        });

    } catch (error) {
        console.error("Referee login error:", error);

        return res.status(500).json({
            success: false,
            message: "Login failed"
        });
    }
};



const refereeRegister = async (req, res) => {
    try {
        const {
            name,
            email,
            phone,
            password,
            experience
        } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email, and password are required"
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters"
            });
        }

        // Check existing email
        const existingEmail = await pool.query(
            `SELECT id FROM referees WHERE LOWER(email) = LOWER($1)`,
            [email.trim()]
        );

        if (existingEmail.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Email is already registered"
            });
        }

        // Check existing phone if provided
        if (phone && phone.trim()) {
            const existingPhone = await pool.query(
                `SELECT id FROM referees WHERE phone = $1`,
                [phone.trim()]
            );

            if (existingPhone.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Phone number is already registered"
                });
            }
        }

        // Hash password
        const passwordHash = await hashPassword(password);

        const result = await pool.query(
            `INSERT INTO referees
            (
                name,
                email,
                phone,
                password_hash,
                is_active
            )
            VALUES ($1, $2, $3, $4, TRUE)
            RETURNING
                id,
                name,
                email,
                phone,
                is_active,
                created_at`,
            [
                name.trim(),
                email.trim(),
                phone ? phone.trim() : null,
                passwordHash
            ]
        );

        const referee = result.rows[0];

        res.status(201).json({
            success: true,
            message: "Referee registered successfully",
            referee: {
                id: referee.id,
                name: referee.name,
                email: referee.email,
                phone: referee.phone,
                isActive: referee.is_active,
                createdAt: referee.created_at
            }
        });

    } catch (error) {
        console.error("Referee registration error:", error);

        res.status(500).json({
            success: false,
            message: "Registration failed"
        });
    }
};

const playerRegister = async (req, res) => {
    try {
        const {
            name,
            email,
            phone,
            password,
            gender,
            clubCode
        } = req.body;

        if (!name || !email || !phone || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email, phone and password are required"
            });
        }

        if (!clubCode || !clubCode.trim()) {
            return res.status(400).json({
                success: false,
                message: "Club registration code is required"
            });
        }

        const normalizedClubCode = clubCode.trim().toUpperCase();
        const clubCodePrefix = normalizedClubCode.substring(0, 10);

        const clubResult = await pool.query(
            `SELECT id, 
            name, 
            status, 
            club_code_hash
     FROM public.clubs
     WHERE club_code_prefix = $1`,
            [clubCodePrefix]
        );

        if (clubResult.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid club registration code"
            });
        }

        const club = clubResult.rows[0];

        if (club.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: "Invalid club registration code"
            });
        }

        const isValidClubCode = await bcrypt.compare(
            normalizedClubCode,
            club.club_code_hash
        );

        if (!isValidClubCode) {
            return res.status(400).json({
                success: false,
                message: "Invalid club registration code"
            });
        }

        const genderCheck = validateAndNormalizeGender(gender, true);
        if (!genderCheck.valid) {
            return res.status(400).json({
                success: false,
                message: genderCheck.message
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Player photo is required"
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters"
            });
        }

        // Check existing email
        const existingEmail = await pool.query(
            `SELECT id
             FROM players
             WHERE LOWER(email) = LOWER($1)`,
            [email.trim()]
        );

        if (existingEmail.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Email already registered"
            });
        }

        // Check existing phone
        const existingPhone = await pool.query(
            `SELECT id
             FROM players
             WHERE phone = $1`,
            [phone.trim()]
        );

        if (existingPhone.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Phone number already registered"
            });
        }

        // Hash password
        const passwordHash = await hashPassword(password);

        // Create player in database
        const insertResult = await pool.query(
            `INSERT INTO players
                (
                    name,
                    email,
                    phone,
                    password_hash,
                    gender,
                    rating,
                    wins,
                    losses,
                    approval_status,
                    club_id,
                    club_joined_at
                )
                VALUES
                (
                    $1,
                    $2,
                    $3,
                    $4,
                    $5,
                    1000,
                    0,
                    0,
                    'PENDING',
                    $6,
                    CURRENT_TIMESTAMP
                )
                RETURNING
                    id,
                    name,
                    email,
                    phone,
                    gender,
                    approval_status,
                    club_id,
                    created_at`,
            [
                name.trim(),
                email.trim(),
                phone.trim(),
                passwordHash,
                genderCheck.value,
                club.id
            ]
        );

        const newPlayer = insertResult.rows[0];

        // Upload photo to Supabase Storage
        let photoPath = null;
        try {
            photoPath = await uploadPlayerPhoto(
                newPlayer.id,
                req.file.buffer,
                req.file.mimetype,
                req.file.originalname
            );
        } catch (uploadErr) {
            console.error("Player photo upload failed, rolling back player creation:", uploadErr);
            await pool.query(`DELETE FROM players WHERE id = $1`, [newPlayer.id]);
            return res.status(500).json({
                success: false,
                message: "Failed to upload player photo. Registration rolled back."
            });
        }

        // Save photo path in DB
        await pool.query(
            `UPDATE players SET photo_url = $1 WHERE id = $2`,
            [photoPath, newPlayer.id]
        );

        // Generate signed URL
        const photoUrl = await getPhotoSignedUrl(photoPath);

        res.status(201).json({
            success: true,
            message: "Registration submitted. Please wait for admin approval.",
            player: {
                id: newPlayer.id,
                name: newPlayer.name,
                email: newPlayer.email,
                phone: newPlayer.phone,
                gender: newPlayer.gender,
                photoUrl,
                approvalStatus: newPlayer.approval_status,
                club: {
                    id: club.id,
                    name: club.name
                }
        }
        });

    } catch (error) {

        console.error(
            "Player registration error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Registration failed"
        });
    }
};

const playerLogin = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        const result = await pool.query(
            `SELECT
                id,
                name,
                email,
                phone,
                gender,
                club_id,
                 (
                    SELECT name
                    FROM clubs
                    WHERE clubs.id = players.club_id
                 ) AS club_name,
                photo_url,
                password_hash,
                approval_status,
                is_active
             FROM players
             WHERE email = $1`,
            [email]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const player = result.rows[0];

        // Check approval first
        if (player.approval_status === "PENDING") {
            return res.status(403).json({
                success: false,
                message: "Your registration is waiting for admin approval"
            });
        }

        if (player.approval_status === "REJECTED") {
            return res.status(403).json({
                success: false,
                message: "Your registration has been rejected"
            });
        }

        if (player.approval_status !== "APPROVED") {
            return res.status(403).json({
                success: false,
                message: "Your account is not approved"
            });
        }

        if (player.is_active === false) {
            return res.status(403).json({
                success: false,
                message: "Your account is inactive"
            });
        }

        if (!player.password_hash) {
            return res.status(401).json({
                success: false,
                message: "Player account is not configured for login"
            });
        }

        const passwordMatch = await comparePassword(
            password,
            player.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const token = jwt.sign(
            {
                id: player.id,
                role: "PLAYER"
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d"
            }
        );

        const photoUrl = await getPhotoSignedUrl(player.photo_url);

        res.status(200).json({
            success: true,
            message: "Login successful",

            token,

            player: {
                id: player.id,
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || null,
                photoUrl,
                role: "PLAYER",
                 approvalStatus: player.approval_status,
                 clubId: player.club_id ? Number(player.club_id) : null,
                 clubName: player.club_name || null
            }
        });

    } catch (error) {

        console.error(
            "Player login error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Login failed"
        });
    }
};

module.exports = {
    adminLogin,
    refereeLogin,
    refereeRegister,
    playerRegister,
    playerLogin
};
