const pool = require("../config/database");

const { encryptClubCode } = require("../utils/clubCodeEncryption");

const crypto = require("crypto");
const bcrypt = require("bcryptjs");


const {
    comparePassword,
    hashPassword
} = require("../utils/password");

const {
    cancelExpiredMatches
} = require("../utils/matchStatus");

const getAdminProfile = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                id,
                name,
                email,
                is_active,
                role
             FROM admins
             WHERE id = $1`,
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Admin not found"
            });
        }

        const admin = result.rows[0];

        return res.status(200).json({
            success: true,
            admin: {
                id: admin.id,
                name: admin.name,
                email: admin.email,
                role: admin.role,
                isActive: admin.is_active
            }
        });
    } catch (error) {
        console.error("Get admin profile error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get admin profile"
        });
    }
};

const getAdminDashboard = async (req, res) => {
    try {

        // Cancel matches that are more than 15 minutes late
        await cancelExpiredMatches();

        // --------------------------------------------
        // Player statistics
        // --------------------------------------------

        const playerStatsResult = await pool.query(
            `SELECT
                COUNT(*) AS total_players,

                COUNT(*) FILTER (
                    WHERE approval_status = 'PENDING'
                ) AS pending_players,

                COUNT(*) FILTER (
                    WHERE approval_status = 'APPROVED'
                ) AS approved_players,

                COUNT(*) FILTER (
                    WHERE approval_status = 'REJECTED'
                ) AS rejected_players

             FROM players`
        );

        // --------------------------------------------
        // Referee statistics
        // --------------------------------------------

        const refereeStatsResult = await pool.query(
            `SELECT
                COUNT(*) AS total_referees,

                COUNT(*) FILTER (
                    WHERE is_active = TRUE
                ) AS active_referees

             FROM referees`
        );

        // --------------------------------------------
        // Match statistics
        // --------------------------------------------

        const matchStatsResult = await pool.query(
            `SELECT
                COUNT(*) FILTER (
                    WHERE status = 'SCHEDULED'
                ) AS scheduled_matches,

                COUNT(*) FILTER (
                    WHERE status = 'LIVE'
                ) AS live_matches,

                COUNT(*) FILTER (
                    WHERE status = 'COMPLETED'
                ) AS completed_matches,

                COUNT(*) FILTER (
                    WHERE status = 'CANCELLED'
                ) AS cancelled_matches

             FROM matches`
        );

        const playerStats =
            playerStatsResult.rows[0];

        const refereeStats =
            refereeStatsResult.rows[0];

        const matchStats =
            matchStatsResult.rows[0];

        // --------------------------------------------
        // Upcoming matches
        // --------------------------------------------

        const upcomingResult = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY rating DESC, wins DESC, losses ASC, created_at ASC, id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
            )
            SELECT
                m.id,
                m.court,
                m.scheduled_at,
                m.status,

                p1.id AS player1_id,
                p1.name AS player1_name,
                rp1.rank AS player1_rank,

                p2.id AS player2_id,
                p2.name AS player2_name,
                rp2.rank AS player2_rank,

                r.id AS referee_id,
                r.name AS referee_name

             FROM matches m

             JOIN players p1
                ON m.player1_id = p1.id

             JOIN players p2
                ON m.player2_id = p2.id

             LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

             LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

             LEFT JOIN referees r
                ON m.referee_id = r.id

             WHERE m.status = 'SCHEDULED'

             AND m.scheduled_at > CURRENT_TIMESTAMP

             ORDER BY m.scheduled_at ASC

             LIMIT 10`
        );

        const upcomingMatches =
            upcomingResult.rows.map(match => ({
                id: match.id,

                court: match.court,

                scheduledAt:
                    match.scheduled_at,

                status: match.status,

                player1: {
                    id: match.player1_id,
                    name: match.player1_name,
                    rank: match.player1_rank === null ? null : Number(match.player1_rank)
                },

                player2: {
                    id: match.player2_id,
                    name: match.player2_name,
                    rank: match.player2_rank === null ? null : Number(match.player2_rank)
                },

                referee: match.referee_id
                    ? {
                        id: match.referee_id,
                        name: match.referee_name
                    }
                    : null
            }));

        // --------------------------------------------
        // Live matches
        // --------------------------------------------

        const liveResult = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY rating DESC, wins DESC, losses ASC, created_at ASC, id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
            )
            SELECT
                m.id,
                m.court,
                m.started_at,
                m.current_set,
                m.current_player1_score,
                m.current_player2_score,

                p1.id AS player1_id,
                p1.name AS player1_name,
                rp1.rank AS player1_rank,

                p2.id AS player2_id,
                p2.name AS player2_name,
                rp2.rank AS player2_rank,

                r.id AS referee_id,
                r.name AS referee_name

             FROM matches m

             JOIN players p1
                ON m.player1_id = p1.id

             JOIN players p2
                ON m.player2_id = p2.id

             LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

             LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

             LEFT JOIN referees r
                ON m.referee_id = r.id

             WHERE m.status = 'LIVE'

             ORDER BY m.started_at ASC`
        );

        const liveMatches =
            liveResult.rows.map(match => ({
                id: match.id,

                court: match.court,

                startedAt:
                    match.started_at,

                currentSet:
                    Number(match.current_set),

                score: {
                    player1:
                        Number(
                            match.current_player1_score
                        ),

                    player2:
                        Number(
                            match.current_player2_score
                        )
                },

                player1: {
                    id: match.player1_id,
                    name: match.player1_name,
                    rank: match.player1_rank === null ? null : Number(match.player1_rank)
                },

                player2: {
                    id: match.player2_id,
                    name: match.player2_name,
                    rank: match.player2_rank === null ? null : Number(match.player2_rank)
                },

                referee: match.referee_id
                    ? {
                        id: match.referee_id,
                        name: match.referee_name
                    }
                    : null
            }));

        // --------------------------------------------
        // Recent completed matches
        // --------------------------------------------

        const recentResult = await pool.query(
            `SELECT
                m.id,
                m.completed_at,
                m.winner_id,

                p1.id AS player1_id,
                p1.name AS player1_name,

                p2.id AS player2_id,
                p2.name AS player2_name

             FROM matches m

             JOIN players p1
                ON m.player1_id = p1.id

             JOIN players p2
                ON m.player2_id = p2.id

             WHERE m.status = 'COMPLETED'

             ORDER BY m.completed_at DESC

             LIMIT 10`
        );

        const recentMatches =
            recentResult.rows.map(match => ({
                id: match.id,

                completedAt:
                    match.completed_at,

                winnerId:
                    match.winner_id,

                player1: {
                    id: match.player1_id,
                    name: match.player1_name
                },

                player2: {
                    id: match.player2_id,
                    name: match.player2_name
                }
            }));

        // --------------------------------------------
        // Response
        // --------------------------------------------

        res.status(200).json({
            success: true,

            stats: {
                players: {
                    total:
                        Number(
                            playerStats.total_players
                        ),

                    pending:
                        Number(
                            playerStats.pending_players
                        ),

                    approved:
                        Number(
                            playerStats.approved_players
                        ),

                    rejected:
                        Number(
                            playerStats.rejected_players
                        )
                },

                referees: {
                    total:
                        Number(
                            refereeStats.total_referees
                        ),

                    active:
                        Number(
                            refereeStats.active_referees
                        )
                },

                matches: {
                    scheduled:
                        Number(
                            matchStats.scheduled_matches
                        ),

                    live:
                        Number(
                            matchStats.live_matches
                        ),

                    completed:
                        Number(
                            matchStats.completed_matches
                        ),

                    cancelled:
                        Number(
                            matchStats.cancelled_matches
                        )
                }
            },

            upcomingMatches,

            liveMatches,

            recentMatches
        });

    } catch (error) {

        console.error(
            "Admin dashboard error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to load admin dashboard"
        });
    }
};

const createMatch = async (req, res) => {
    try {

        const adminId = req.user.id;

        const {
            player1Id,
            player2Id,
            refereeId,
            court,
            scheduledAt,
            numberOfSets
        } = req.body;

        if (!player1Id || !player2Id || !scheduledAt) {
            return res.status(400).json({
                success: false,
                message: "player1Id, player2Id and scheduledAt are required"
            });
        }

        // Validate numberOfSets (defaults to 3)
        const setsToPlay = numberOfSets ? Number(numberOfSets) : 3;

        if (![1, 3, 5].includes(setsToPlay)) {
            return res.status(400).json({
                success: false,
                message: "numberOfSets must be 1, 3, or 5"
            });
        }

        if (Number(player1Id) === Number(player2Id)) {
            return res.status(400).json({
                success: false,
                message: "A player cannot play against themselves"
            });
        }

        // Check players
        const playersResult = await pool.query(
            `SELECT id, name, rating
             FROM players
             WHERE id IN ($1, $2)
             AND approval_status = 'APPROVED'`,
            [player1Id, player2Id]
        );

        if (playersResult.rows.length !== 2) {
            return res.status(404).json({
                success: false,
                message: "One or both players not found"
            });
        }

        const adminResult = await pool.query(
            `SELECT id, name
     FROM admins
     WHERE id = $1
     AND is_active = TRUE`,
            [adminId]
        );

        if (adminResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Admin not found or inactive"
            });
        }

        // Check referee
        if (refereeId) {
            const refereeResult = await pool.query(
                `SELECT id, name
                 FROM referees
                 WHERE id = $1
                 AND is_active = TRUE`,
                [refereeId]
            );

            if (refereeResult.rows.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Referee not found or inactive"
                });
            }
        }

        const result = await pool.query(
            `INSERT INTO matches
            (
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                created_by_admin_id,
                number_of_sets
            )
            VALUES ($1, $2, $3, $4, $5, 'SCHEDULED', $6, $7)
            RETURNING
                id,
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                created_by_admin_id,
                number_of_sets,
                created_at`,
            [
                player1Id,
                player2Id,
                refereeId || null,
                court || null,
                scheduledAt,
                adminId,
                setsToPlay
            ]
        );

        res.status(201).json({
            success: true,
            message: "Match scheduled successfully",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Create admin match error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to create match"
        });
    }
};


const getAllMatches = async (req, res) => {
    try {
        const allowedStatuses = ["SCHEDULED", "LIVE", "COMPLETED", "CANCELLED"];
        const requestedStatus = req.query.status;
        let status;

        if (requestedStatus !== undefined) {
            if (typeof requestedStatus !== "string") {
                return res.status(400).json({
                    success: false,
                    message: `Status must be one of: ${allowedStatuses.join(", ")}`
                });
            }

            status = requestedStatus.trim().toUpperCase();
            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Status must be one of: ${allowedStatuses.join(", ")}`
                });
            }
        }

        const result = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
             )
             SELECT
                m.id,
                m.status,
                m.court,
                m.scheduled_at,
                m.started_at,
                m.completed_at,
                m.winner_id,
                m.current_set,
                m.current_player1_score,
                m.current_player2_score,

                p1.id AS player1_id,
                p1.name AS player1_name,
                p1.rating AS player1_rating,
                rp1.rank AS player1_rank,

                p2.id AS player2_id,
                p2.name AS player2_name,
                p2.rating AS player2_rating,
                rp2.rank AS player2_rank,

                r.id AS referee_id,
                r.name AS referee_name

             FROM matches m

             JOIN players p1
                ON m.player1_id = p1.id

             JOIN players p2
                ON m.player2_id = p2.id

             LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

             LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

             LEFT JOIN referees r
                ON m.referee_id = r.id

             ${status ? "WHERE m.status = $1" : ""}
             ORDER BY m.scheduled_at DESC`,
            status ? [status] : []
        );

        const matches = result.rows.map(match => ({
            id: match.id,
            status: match.status,
            court: match.court,
            scheduled_at: match.scheduled_at,
            started_at: match.started_at,
            completed_at: match.completed_at,
            winner_id: match.winner_id,
            currentSet: Number(match.current_set),
            player1: {
                id: match.player1_id,
                name: match.player1_name,
                rating: match.player1_rating,
                rank: match.player1_rank,
                score: Number(match.current_player1_score)
            },
            player2: {
                id: match.player2_id,
                name: match.player2_name,
                rating: match.player2_rating,
                rank: match.player2_rank,
                score: Number(match.current_player2_score)
            },
            referee_id: match.referee_id,
            referee_name: match.referee_name
        }));

        res.status(200).json({
            success: true,
            count: matches.length,
            matches
        });

    } catch (error) {
        console.error("Get all matches error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to get matches"
        });
    }
};


const updateMatch = async (req, res) => {
    try {
        const { matchId } = req.params;
        const { refereeId, court, scheduledAt } = req.body;

        const fieldsToUpdate = {};
        const queryParams = [];
        let paramIndex = 1;

        if (refereeId !== undefined) {
            fieldsToUpdate.referee_id = refereeId;
        }
        if (court !== undefined) {
            fieldsToUpdate.court = court;
        }
        if (scheduledAt !== undefined) {
            fieldsToUpdate.scheduled_at = scheduledAt;
        }

        if (Object.keys(fieldsToUpdate).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No fields to update"
            });
        }

        const setClauses = Object.keys(fieldsToUpdate).map((key) => {
            queryParams.push(fieldsToUpdate[key]);
            return `${key} = $${paramIndex++}`;
        });

        queryParams.push(matchId);

        const result = await pool.query(
            `UPDATE matches
             SET ${setClauses.join(", ")}
             WHERE id = $${paramIndex}
             AND status = 'SCHEDULED'
             RETURNING
                id,
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status`,
            queryParams
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Match cannot be updated"
            });
        }

        res.status(200).json({
            success: true,
            message: "Match updated successfully",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Update admin match error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update match"
        });
    }
};

const getAllReferees = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                r.id,
                r.name,
                r.email,
                r.phone,
                r.is_active,
                r.created_at,
                r.club_id AS "clubId",
                c.name AS "clubName"
             FROM referees r
             LEFT JOIN clubs c ON c.id = r.club_id
             ORDER BY created_at DESC`
        );

        res.status(200).json({
            success: true,
            count: result.rows.length,
            referees: result.rows
        });

    } catch (error) {
        console.error("Get all referees error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to get referees"
        });
    }
};

const getRefereeByName = async (req, res) => {
    try {
        const name = typeof req.query.name === "string"
            ? req.query.name.trim()
            : "";

        if (!name) {
            return res.status(400).json({
                success: false,
                message: "name query parameter is required"
            });
        }

        const result = await pool.query(
            `SELECT
                r.id,
                r.name,
                r.email,
                r.phone,
                r.is_active,
                r.created_at,
                r.club_id AS "clubId",
                c.name AS "clubName"
             FROM referees r
             LEFT JOIN clubs c ON c.id = r.club_id
             WHERE r.name ILIKE $1
             ORDER BY r.name ASC, r.created_at DESC`,
            [`%${name}%`]
        );

        return res.status(200).json({
            success: true,
            count: result.rows.length,
            referees: result.rows
        });
    } catch (error) {
        console.error("Get referee by name error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get referee by name"
        });
    }
};

const getMatchDetails = async (req, res) => {
    try {
        const { matchId } = req.params;

        const matchResult = await pool.query(
            `SELECT
                m.id,
                m.status,
                m.court,
                m.scheduled_at,
                m.started_at,
                m.completed_at,
                m.winner_id,

                p1.id AS player1_id,
                p1.name AS player1_name,
                p1.rating AS player1_rating,

                p2.id AS player2_id,
                p2.name AS player2_name,
                p2.rating AS player2_rating,

                r.id AS referee_id,
                r.name AS referee_name

             FROM matches m

             JOIN players p1
                ON m.player1_id = p1.id

             JOIN players p2
                ON m.player2_id = p2.id

             LEFT JOIN referees r
                ON m.referee_id = r.id

             WHERE m.id = $1`,
            [matchId]
        );

        if (matchResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Match not found"
            });
        }

        const setsResult = await pool.query(
            `SELECT
                set_number,
                player1_score,
                player2_score
             FROM match_sets
             WHERE match_id = $1
             ORDER BY set_number`,
            [matchId]
        );

        res.status(200).json({
            success: true,
            match: matchResult.rows[0],
            sets: setsResult.rows
        });

    } catch (error) {
        console.error("Get match details error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to get match details"
        });
    }
};

const cancelMatch = async (req, res) => {
    try {
        const { matchId } = req.params;

        const result = await pool.query(
            `UPDATE matches
             SET 
                status = 'CANCELLED',
                cancellation_reason = 'ADMIN_CANCELLED'
             WHERE id = $1
             AND status = 'SCHEDULED'
             RETURNING
                id,
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status`,
            [matchId]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Only scheduled matches can be cancelled"
            });
        }

        res.status(200).json({
            success: true,
            message: "Match cancelled successfully",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Cancel match error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to cancel match"
        });
    }
};


const { getPhotoSignedUrl } = require("../config/supabase");

const getPendingPlayers = async (req, res) => {
    try {

        const result = await pool.query(
            `SELECT
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status,
                created_at
             FROM players
             WHERE approval_status = 'PENDING'
             ORDER BY created_at ASC`
        );

        const players = await Promise.all(
            result.rows.map(async p => ({
                id: p.id,
                name: p.name,
                email: p.email,
                phone: p.phone,
                gender: p.gender || null,
                photoUrl: await getPhotoSignedUrl(p.photo_url),
                approvalStatus: p.approval_status,
                createdAt: p.created_at
            }))
        );

        res.status(200).json({
            success: true,
            count: players.length,
            players
        });

    } catch (error) {

        console.error(
            "Get pending players error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to get pending players"
        });
    }
};

const approvePlayer = async (req, res) => {
    try {

        const { playerId } = req.params;

        const result = await pool.query(
            `UPDATE players
             SET approval_status = 'APPROVED'
             WHERE id = $1
             AND approval_status = 'PENDING'
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status`,
            [playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pending player not found"
            });
        }

        const player = result.rows[0];
        const photoUrl = await getPhotoSignedUrl(player.photo_url);

        res.status(200).json({
            success: true,
            message: "Player approved successfully",
            player: {
                id: player.id,
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || null,
                photoUrl,
                approvalStatus: player.approval_status
            }
        });

    } catch (error) {

        console.error(
            "Approve player error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to approve player"
        });
    }
};

const setPlayerPending = async (req, res) => {
    try {
        const { playerId } = req.params;

        const result = await pool.query(
            `WITH approved_ranks AS MATERIALIZED (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
             ),
             updated_player AS (
                UPDATE players
                SET approval_status = 'PENDING'
                WHERE id = $1
                AND approval_status = 'APPROVED'
                RETURNING
                    id,
                    name,
                    email,
                    phone,
                    gender,
                    photo_url,
                    approval_status
             )
             SELECT
                updated_player.*,
                approved_ranks.rank
             FROM updated_player
             JOIN approved_ranks ON approved_ranks.id = updated_player.id`,
            [playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Approved player not found"
            });
        }

        const player = result.rows[0];

        res.status(200).json({
            success: true,
            message: "Player status changed to pending",
            player: {
                rank: Number(player.rank),
                id: Number(player.id),
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || "",
                photoUrl: await getPhotoSignedUrl(player.photo_url) || "",
                approvalStatus: player.approval_status
            }
        });
    } catch (error) {
        console.error("Set player pending error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to change player status to pending"
        });
    }
};

const rejectPlayer = async (req, res) => {
    try {

        const { playerId } = req.params;

        const result = await pool.query(
            `UPDATE players
             SET approval_status = 'REJECTED'
             WHERE id = $1
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status`,
            [playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pending player not found"
            });
        }

        const player = result.rows[0];
        const photoUrl = await getPhotoSignedUrl(player.photo_url);

        res.status(200).json({
            success: true,
            message: "Player rejected",
            player: {
                id: player.id,
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || null,
                photoUrl,
                approvalStatus: player.approval_status
            }
        });

    } catch (error) {

        console.error(
            "Reject player error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to reject player"
        });
    }
};

const getRejectedPlayers = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                id,
                name,
                gender,
                photo_url,
                rating,
                wins,
                losses,
                (wins + losses) AS matches_played,
                CASE
                    WHEN (wins + losses) = 0 THEN 0
                    ELSE ROUND((wins::numeric / (wins + losses)) * 100, 2)
                END AS win_percentage
             FROM players
             WHERE approval_status = 'REJECTED'
             ORDER BY created_at DESC`
        );

        const players = await Promise.all(
            result.rows.map(async player => ({
                rank: null,
                id: String(player.id),
                name: player.name,
                gender: player.gender || null,
                photoUrl: await getPhotoSignedUrl(player.photo_url),
                rating: Number(player.rating),
                wins: Number(player.wins),
                losses: Number(player.losses),
                matchesPlayed: Number(player.matches_played),
                winPercentage: Number(player.win_percentage)
            }))
        );

        res.status(200).json({
            success: true,
            count: players.length,
            players
        });
    } catch (error) {
        console.error("Get rejected players error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get rejected players"
        });
    }
};

const approveRejectedPlayer = async (req, res) => {
    try {
        const { playerId } = req.params;

        const result = await pool.query(
            `UPDATE players
             SET approval_status = 'APPROVED'
             WHERE id = $1
             AND approval_status = 'REJECTED'
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status`,
            [playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Rejected player not found"
            });
        }

        const player = result.rows[0];

        const rankResult = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
            )
            SELECT rank FROM ranked_players WHERE id = $1`,
            [player.id]
        );

        res.status(200).json({
            success: true,
            message: "Rejected player approved successfully",
            player: {
                rank: Number(rankResult.rows[0].rank),
                id: Number(player.id),
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || "",
                photoUrl: await getPhotoSignedUrl(player.photo_url) || "",
                approvalStatus: player.approval_status
            }
        });
    } catch (error) {
        console.error("Approve rejected player error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to approve rejected player"
        });
    }
};

const getAllPlayers = async (req, res) => {
    try {
        const { status } = req.query;

        let query = `
            SELECT
                p.id,
                p.name,
                p.email,
                p.phone,
                p.rating,
                p.wins,
                p.losses,
                p.gender,
                p.photo_url,
                p.approval_status,
                p.is_active,
                p.created_at,
                p.club_id,
                c.name AS club_name
            FROM players p
            LEFT JOIN clubs c ON c.id = p.club_id
        `;

        const queryParams = [];

        if (status) {
            query += ` WHERE approval_status = $1`;
            queryParams.push(status.toUpperCase());
        }

        query += ` ORDER BY created_at DESC`;

        const result = await pool.query(query, queryParams);

        const players = await Promise.all(
            result.rows.map(async p => ({
                id: p.id,
                name: p.name,
                email: p.email,
                phone: p.phone,
                gender: p.gender || null,
                photoUrl: await getPhotoSignedUrl(p.photo_url),
                rating: Number(p.rating),
                wins: Number(p.wins),
                losses: Number(p.losses),
                approvalStatus: p.approval_status,
                clubId: p.club_id ? Number(p.club_id) : null,
                clubName: p.club_name || null,
                isActive: p.is_active,
                createdAt: p.created_at
            }))
        );

        res.status(200).json({
            success: true,
            count: players.length,
            players
        });

    } catch (error) {
        console.error("Get all players admin error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to get players"
        });
    }
};

const getPlayerByName = async (req, res) => {
    try {
        const name = typeof req.query.name === "string"
            ? req.query.name.trim()
            : "";

        if (!name) {
            return res.status(400).json({
                success: false,
                message: "name query parameter is required"
            });
        }

        const result = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
            )
            SELECT
                p.id,
                p.name,
                p.email,
                p.phone,
                p.rating,
                p.wins,
                p.losses,
                p.gender,
                p.photo_url,
                p.approval_status,
                p.is_active,
                p.created_at,
                p.club_id,
                c.name AS club_name,
                rp.rank
            FROM players p
            LEFT JOIN ranked_players rp ON rp.id = p.id
            LEFT JOIN clubs c ON c.id = p.club_id
            WHERE p.approval_status = 'APPROVED'
              AND p.name ILIKE $1
            ORDER BY p.name ASC, p.created_at DESC`,
            [`%${name}%`]
        );

        const players = await Promise.all(
            result.rows.map(async player => {
                const wins = Number(player.wins);
                const losses = Number(player.losses);
                const matchesPlayed = wins + losses;

                return {
                    rank: player.rank === null ? null : Number(player.rank),
                    id: player.id,
                    name: player.name,
                    gender: player.gender || null,
                    photoUrl: await getPhotoSignedUrl(player.photo_url),
                    rating: Number(player.rating),
                    wins,
                    losses,
                    matchesPlayed,
                    winPercentage: matchesPlayed === 0
                        ? 0
                        : Number(((wins / matchesPlayed) * 100).toFixed(2)),
                    clubId: player.club_id ? Number(player.club_id) : null,
                    clubName: player.club_name || null
                };
            })
        );

        return res.status(200).json({
            success: true,
            count: players.length,
            players
        });
    } catch (error) {
        console.error("Get player by name admin error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get player by name"
        });
    }
};

const createReferee = async (req, res) => {
    try {
        const {
            name,
            email,
            phone,
            password
        } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "name, email and password are required"
            });
        }

        // Check if email already exists
        const existingReferee = await pool.query(
            `SELECT id
             FROM referees
             WHERE LOWER(email) = LOWER($1)`,
            [email.trim()]
        );

        if (existingReferee.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Email is already registered"
            });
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

        res.status(201).json({
            success: true,
            message: "Referee created successfully",
            referee: result.rows[0]
        });

    } catch (error) {
        console.error(
            "Create referee error:",
            error
        );

        res.status(500).json({
            success: false,
            message: "Failed to create referee"
        });
    }
};




const createClub = async (req, res) => {
    try {
        const {
            name,
            description,
            address,
            city
        } = req.body;

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Club name is required"
            });
        }

        if (name.trim().length > 150) {
            return res.status(400).json({
                success: false,
                message: "Club name cannot exceed 150 characters"
            });
        }

        let club = null;
        let clubCode = null;

        for (let attempt = 0; attempt < 5; attempt++) {
            clubCode = `SHX-${crypto.randomBytes(16).toString("hex").toUpperCase()}`;

            const clubCodePrefix = clubCode.substring(0, 10);

            const clubCodeHash = await bcrypt.hash(clubCode, 12);

            const encryptedData = encryptClubCode(clubCode);

            const clubCodeEncrypted = JSON.stringify(encryptedData);

            try {
                const result = await pool.query(
                    `INSERT INTO public.clubs
                    (
                        name,
                        description,
                        address,
                        city,
                        club_code_hash,
                        club_code_prefix,
                        club_code_encrypted,
                        status
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')
                    RETURNING
                        id,
                        name,
                        description,
                        address,
                        city,
                        status,
                        created_at`,
                    [
                        name.trim(),
                        typeof description === "string" ? description.trim() || null : null,
                        typeof address === "string" ? address.trim() || null : null,
                        typeof city === "string" ? city.trim() || null : null,
                        clubCodeHash,
                        clubCodePrefix,
                        clubCodeEncrypted
                    ]
                );

                club = result.rows[0];
                break;

            } catch (error) {
                if (error.code === "23505" && attempt < 4) {
                    continue;
                }

                throw error;
            }
        }

        if (!club) {
            return res.status(500).json({
                success: false,
                message: "Unable to generate a unique club registration code"
            });
        }

        return res.status(201).json({
            success: true,
            message: "Club created successfully",
            club: {
                id: club.id,
                name: club.name,
                description: club.description,
                address: club.address,
                city: club.city,
                status: club.status,
                createdAt: club.created_at
            },
            registrationCode: clubCode
        });

    } catch (error) {
        console.error("Create club error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create club"
        });
    }
};


const encryptExistingClubCode = async (req, res) => {
    try {
        const { clubId, registrationCode } = req.body;

        if (!clubId || !registrationCode) {
            return res.status(400).json({
                success: false,
                message: "Club ID and registration code are required"
            });
        }

        const result = await pool.query(
            "SELECT id, name, club_code_hash, club_code_encrypted FROM public.clubs WHERE id = $1",
            [clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Club not found"
            });
        }

        const club = result.rows[0];
        const isValidCode = await bcrypt.compare(registrationCode, club.club_code_hash);

        if (!isValidCode) {
            return res.status(400).json({
                success: false,
                message: "Invalid club registration code"
            });
        }

        if (club.club_code_encrypted) {
            return res.status(409).json({
                success: false,
                message: "Club registration code is already encrypted"
            });
        }

        const encryptedData = encryptClubCode(registrationCode);

        await pool.query(
            `UPDATE public.clubs
             SET club_code_encrypted = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $2`,
            [JSON.stringify(encryptedData), clubId]
        );

        return res.status(200).json({
            success: true,
            message: "Existing club registration code encrypted successfully",
            club: {
                id: club.id,
                name: club.name
            }
        });
    } catch (error) {
        console.error("Encrypt existing club code error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to encrypt existing club registration code"
        });
    }
};




module.exports = {
    getAdminProfile,
    getAdminDashboard,
    createMatch,
    getAllMatches,
    getMatchDetails,
    updateMatch,
    cancelMatch,
    getAllPlayers,
    getPlayerByName,
    getPendingPlayers,
    approvePlayer,
    setPlayerPending,
    rejectPlayer,
    getRejectedPlayers,
    approveRejectedPlayer,
    getAllReferees,
    getRefereeByName,
    createReferee,

    createClub,
    encryptExistingClubCode
};
