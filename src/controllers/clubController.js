
const pool = require("../config/database");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const generateClubCode = async (req, res) => {
    try {
        const { clubId } = req.params;

        if (!/^\d+$/.test(clubId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid club ID"
            });
        }

        // Check whether the club exists and is active.
        const clubResult = await pool.query(
            `SELECT id, name, status
             FROM public.clubs
             WHERE id = $1`,
            [clubId]
        );

        if (clubResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Club not found"
            });
        }

        const club = clubResult.rows[0];

        if (club.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: "Cannot generate a code for an inactive club"
            });
        }

        // Generate a unique code prefix.
        let clubCode;
        let codePrefix;
        let prefixAvailable = false;

        for (let attempt = 0; attempt < 10; attempt++) {
            const randomPart = crypto
                .randomBytes(10)
                .toString("hex")
                .toUpperCase();

            clubCode = `SX-${randomPart}`;
            codePrefix = clubCode.substring(0, 10);

            const prefixResult = await pool.query(
                `SELECT id
                 FROM public.clubs
                 WHERE club_code_prefix = $1
                 AND id <> $2`,
                [codePrefix, clubId]
            );

            if (prefixResult.rows.length === 0) {
                prefixAvailable = true;
                break;
            }
        }

        if (!prefixAvailable) {
            return res.status(500).json({
                success: false,
                message: "Could not generate a unique club code"
            });
        }

        // Hash the registration code.
        const clubCodeHash = await bcrypt.hash(clubCode, 12);

        // Save only the hash and lookup prefix.
        await pool.query(
            `UPDATE public.clubs
             SET club_code_hash = $1,
                 club_code_prefix = $2,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $3`,
            [clubCodeHash, codePrefix, clubId]
        );

        return res.status(200).json({
            success: true,
            message: "Club registration code generated successfully",
            club: {
                id: club.id,
                name: club.name
            },
            clubCode
        });

    } catch (error) {
        console.error("Generate club code error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to generate club code"
        });
    }
};

module.exports = {
    generateClubCode
};
