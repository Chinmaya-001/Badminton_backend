const pool = require("../config/database");

const { getPhotoSignedUrl } = require("../config/supabase");

// Get Club Admin profile
const getClubAdminProfile = async (req, res) => {
    try {
        const adminId = req.user.id;

        const result = await pool.query(
            `SELECT
                a.id,
                a.name,
                a.email,
                a.phone,
                a.role,
                ca.club_id,
                c.name AS club_name,
                c.city AS club_city
             FROM public.admins a
             JOIN public.club_admins ca
                ON ca.admin_id = a.id
             JOIN public.clubs c
                ON c.id = ca.club_id
             WHERE a.id = $1
               AND a.role = 'CLUB_ADMIN'
               AND a.is_active = true
               AND c.status = 'ACTIVE'
             LIMIT 1`,
            [adminId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Club Admin profile not found"
            });
        }

        return res.status(200).json({
            success: true,
            admin: result.rows[0]
        });

    } catch (error) {
        console.error("Get Club Admin Profile Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};


const getClubAdminDashboard = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club assignment not found"
            });
        }

        const result = await pool.query(
            `SELECT
                (SELECT COUNT(*)
                 FROM public.players
                 WHERE club_id = $1) AS total_players,

                (SELECT COUNT(*)
                 FROM public.players
                 WHERE club_id = $1
                   AND approval_status = 'APPROVED') AS approved_players,

                (SELECT COUNT(*)
                 FROM public.players
                 WHERE club_id = $1
                   AND approval_status = 'PENDING') AS pending_players,

                (SELECT COUNT(*)
                 FROM public.players
                 WHERE club_id = $1
                   AND approval_status = 'REJECTED') AS rejected_players,

                (SELECT COUNT(*)
                 FROM public.matches
                 WHERE club_id = $1) AS singles_matches,

                (SELECT COUNT(*)
                 FROM public.doubles_matches
                 WHERE club_id = $1) AS doubles_matches,

                (SELECT COUNT(*)
                 FROM public.matches
                 WHERE club_id = $1
                   AND status = 'LIVE') +
                (SELECT COUNT(*)
                 FROM public.doubles_matches
                 WHERE club_id = $1
                   AND status = 'LIVE') AS live_matches,

                (SELECT COUNT(*)
                 FROM public.matches
                 WHERE club_id = $1
                   AND status = 'SCHEDULED') +
                (SELECT COUNT(*)
                 FROM public.doubles_matches
                 WHERE club_id = $1
                   AND status = 'SCHEDULED') AS scheduled_matches,

                (SELECT COUNT(*)
                 FROM public.matches
                 WHERE club_id = $1
                   AND status = 'COMPLETED') +
                (SELECT COUNT(*)
                 FROM public.doubles_matches
                 WHERE club_id = $1
                   AND status = 'COMPLETED') AS completed_matches
            `,
            [clubId]
        );

        const stats = result.rows[0];

        return res.status(200).json({
            success: true,
            dashboard: {
                players: {
                    total: Number(stats.total_players),
                    approved: Number(stats.approved_players),
                    pending: Number(stats.pending_players),
                    rejected: Number(stats.rejected_players)
                },
                matches: {
                    total:
                        Number(stats.singles_matches) +
                        Number(stats.doubles_matches),
                    singles: Number(stats.singles_matches),
                    doubles: Number(stats.doubles_matches),
                    live: Number(stats.live_matches),
                    scheduled: Number(stats.scheduled_matches),
                    completed: Number(stats.completed_matches)
                }
            }
        });

    } catch (error) {
        console.error("Club Admin Dashboard Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load club dashboard"
        });
    }
};


const getAllClubPlayers = async (req, res) => {
    try {
        const clubId = req.user.clubId;
        const { status } = req.query;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club assignment not found"
            });
        }

        const allowedStatuses = [
            "PENDING",
            "APPROVED",
            "REJECTED"
        ];

        if (
            status &&
            !allowedStatuses.includes(status.toUpperCase())
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid approval status"
            });
        }

        let query = `
            SELECT
                id,
                name,
                email,
                phone,
                rating,
                wins,
                losses,
                gender,
                photo_url,
                approval_status,
                is_active,
                created_at
            FROM public.players
            WHERE club_id = $1
        `;

        const queryParams = [clubId];

        if (status) {
            query += ` AND approval_status = $2`;
            queryParams.push(status.toUpperCase());
        }

        query += ` ORDER BY created_at DESC`;

        const result = await pool.query(query, queryParams);

        const players = await Promise.all(
            result.rows.map(async player => ({
                id: player.id,
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || null,
                photoUrl: await getPhotoSignedUrl(player.photo_url),
                rating: Number(player.rating),
                wins: Number(player.wins),
                losses: Number(player.losses),
                approvalStatus: player.approval_status,
                isActive: player.is_active,
                createdAt: player.created_at
            }))
        );

        return res.status(200).json({
            success: true,
            count: players.length,
            players
        });

    } catch (error) {
        console.error("Get club players error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get club players"
        });
    }
};


const getPendingClubPlayers = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const result = await pool.query(
            `SELECT id, name, email, phone, gender, photo_url,
                    approval_status, created_at
             FROM public.players
             WHERE club_id = $1
             AND approval_status = 'PENDING'
             ORDER BY created_at DESC`,
            [clubId]
        );

        const players = await Promise.all(
            result.rows.map(async (player) => ({
                ...player,
                photo_url: await getPhotoSignedUrl(player.photo_url)
            }))
        );

        return res.status(200).json({
            success: true,
            count: players.length,
            players
        });

    } catch (error) {
        console.error("Get pending club players error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch pending players"
        });
    }
};

const approveClubPlayer = async (req, res) => {
    try {
        const { playerId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const result = await pool.query(
            `UPDATE public.players
             SET approval_status = 'APPROVED'
             WHERE id = $1
             AND club_id = $2
             AND approval_status = 'PENDING'
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status`,
            [playerId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pending player not found in your club"
            });
        }

        const player = result.rows[0];
        const photoUrl = await getPhotoSignedUrl(player.photo_url);

        return res.status(200).json({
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
        console.error("Approve club player error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to approve player"
        });
    }
};

const rejectClubPlayer = async (req, res) => {
    try {
        const { playerId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const result = await pool.query(
            `UPDATE public.players
             SET approval_status = 'REJECTED'
             WHERE id = $1
             AND club_id = $2
             AND approval_status = 'PENDING'
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status`,
            [playerId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Pending player not found in your club"
            });
        }

        const player = result.rows[0];
        const photoUrl = await getPhotoSignedUrl(player.photo_url);

        return res.status(200).json({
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
        console.error("Reject club player error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to reject player"
        });
    }
};

const approveRejectedClubPlayer = async (req, res) => {
    try {
        const { playerId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const result = await pool.query(
            `UPDATE public.players
             SET approval_status = 'APPROVED'
             WHERE id = $1
             AND club_id = $2
             AND approval_status = 'REJECTED'
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                approval_status`,
            [playerId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Rejected player not found in your club"
            });
        }

        const player = result.rows[0];

        const rankResult = await pool.query(
            `SELECT rank
             FROM (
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
                 FROM public.players
                 WHERE club_id = $1
                 AND approval_status = 'APPROVED'
             ) ranked_players
             WHERE id = $2`,
            [clubId, player.id]
        );

        return res.status(200).json({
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
        console.error("Approve rejected club player error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to approve rejected player"
        });
    }
};

const getRejectedClubPlayers = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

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
                    ELSE ROUND(
                        (wins::numeric / (wins + losses)) * 100,
                        2
                    )
                END AS win_percentage
             FROM public.players
             WHERE club_id = $1
             AND approval_status = 'REJECTED'
             ORDER BY created_at DESC`,
            [clubId]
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

        return res.status(200).json({
            success: true,
            count: players.length,
            players
        });

    } catch (error) {
        console.error("Get rejected club players error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get rejected players"
        });
    }
};

const searchClubPlayers = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        const name = typeof req.query.name === "string"
            ? req.query.name.trim()
            : "";

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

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
                FROM public.players
                WHERE club_id = $1
                AND approval_status = 'APPROVED'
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
                rp.rank
            FROM public.players p
            LEFT JOIN ranked_players rp ON rp.id = p.id
            WHERE p.club_id = $1
            AND p.approval_status = 'APPROVED'
            AND p.name ILIKE $2
            ORDER BY p.name ASC, p.created_at DESC`,
            [clubId, `%${name}%`]
        );

        const players = await Promise.all(
            result.rows.map(async player => {
                const wins = Number(player.wins);
                const losses = Number(player.losses);
                const matchesPlayed = wins + losses;

                return {
                    rank: player.rank === null
                        ? null
                        : Number(player.rank),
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
                        : Number(
                            ((wins / matchesPlayed) * 100).toFixed(2)
                        )
                };
            })
        );

        return res.status(200).json({
            success: true,
            count: players.length,
            players
        });

    } catch (error) {
        console.error("Search club players error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to search club players"
        });
    }
};

const getClubPlayerById = async (req, res) => {
    try {
        const { playerId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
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
                FROM public.players
                WHERE club_id = $1
                AND approval_status = 'APPROVED'
            )
            SELECT
                p.id,
                p.name,
                p.email,
                p.phone,
                p.gender,
                p.photo_url,
                p.rating,
                p.wins,
                p.losses,
                p.approval_status,
                p.is_active,
                p.created_at,
                rp.rank
            FROM public.players p
            LEFT JOIN ranked_players rp ON rp.id = p.id
            WHERE p.id = $2
            AND p.club_id = $1`,
            [clubId, playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Player not found in your club"
            });
        }

        const player = result.rows[0];

        // Singles match history
        const singlesResult = await pool.query(
            `SELECT
                m.id,
                m.player1_id,
                m.player2_id,
                m.winner_id,
                m.status,
                m.court,
                m.scheduled_at,
                m.completed_at,

                CASE
                    WHEN m.player1_id = $1 THEN p2.name
                    ELSE p1.name
                END AS opponent_name,

                CASE
                    WHEN m.player1_id = $1 THEN m.player2_id
                    ELSE m.player1_id
                END AS opponent_id,

                CASE
                    WHEN m.winner_id = $1 THEN 'WON'
                    WHEN m.winner_id IS NOT NULL THEN 'LOST'
                    ELSE NULL
                END AS result,

                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'setNumber', ms.set_number,
                                'player1Score', ms.player1_score,
                                'player2Score', ms.player2_score
                            )
                            ORDER BY ms.set_number
                        )
                        FROM public.match_sets ms
                        WHERE ms.match_id = m.id
                    ),
                    '[]'::json
                ) AS sets

            FROM public.matches m
            JOIN public.players p1 ON p1.id = m.player1_id
            JOIN public.players p2 ON p2.id = m.player2_id

            WHERE m.club_id = $2
            AND (m.player1_id = $1 OR m.player2_id = $1)

            ORDER BY m.scheduled_at DESC`,
            [player.id, clubId]
        );

        // Doubles match history
        const doublesResult = await pool.query(
            `SELECT
                dm.id,
                dm.team1_player1_id,
                dm.team1_player2_id,
                dm.team2_player1_id,
                dm.team2_player2_id,
                dm.winning_team,
                dm.status,
                dm.court,
                dm.scheduled_at,
                dm.completed_at,

                CASE
                    WHEN $1 IN (
                        dm.team1_player1_id,
                        dm.team1_player2_id
                    ) THEN 1
                    ELSE 2
                END AS player_team,

                CASE
                    WHEN dm.winning_team IS NULL THEN NULL

                    WHEN $1 IN (
                        dm.team1_player1_id,
                        dm.team1_player2_id
                    ) AND dm.winning_team = 1 THEN 'WON'

                    WHEN $1 IN (
                        dm.team2_player1_id,
                        dm.team2_player2_id
                    ) AND dm.winning_team = 2 THEN 'WON'

                    ELSE 'LOST'
                END AS match_result,

                json_build_object(
                    'player1Id', dm.team1_player1_id,
                    'player1Name', t1p1.name,
                    'player2Id', dm.team1_player2_id,
                    'player2Name', t1p2.name
                ) AS team1,

                json_build_object(
                    'player1Id', dm.team2_player1_id,
                    'player1Name', t2p1.name,
                    'player2Id', dm.team2_player2_id,
                    'player2Name', t2p2.name
                ) AS team2,

                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object(
                                'setNumber', dms.set_number,
                                'team1Score', dms.team1_score,
                                'team2Score', dms.team2_score
                            )
                            ORDER BY dms.set_number
                        )
                        FROM public.doubles_match_sets dms
                        WHERE dms.doubles_match_id = dm.id
                    ),
                    '[]'::json
                ) AS sets

            FROM public.doubles_matches dm

            JOIN public.players t1p1
                ON t1p1.id = dm.team1_player1_id

            JOIN public.players t1p2
                ON t1p2.id = dm.team1_player2_id

            JOIN public.players t2p1
                ON t2p1.id = dm.team2_player1_id

            JOIN public.players t2p2
                ON t2p2.id = dm.team2_player2_id

            WHERE dm.club_id = $2
            AND $1 IN (
                dm.team1_player1_id,
                dm.team1_player2_id,
                dm.team2_player1_id,
                dm.team2_player2_id
            )

            ORDER BY dm.scheduled_at DESC`,
            [player.id, clubId]
        );

        // Rating history
        const ratingResult = await pool.query(
            `SELECT
                rh.id,
                rh.match_id,
                rh.doubles_match_id,
                rh.old_rating,
                rh.new_rating,
                rh.rating_change,
                rh.created_at,

                CASE
                    WHEN rh.match_id IS NOT NULL THEN 'SINGLES'
                    ELSE 'DOUBLES'
                END AS match_type,

                CASE
                    WHEN rh.match_id IS NOT NULL THEN (
                        SELECT p2.name
                        FROM public.matches m
                        JOIN public.players p2
                            ON p2.id = CASE
                                WHEN m.player1_id = $1 THEN m.player2_id
                                ELSE m.player1_id
                            END
                        WHERE m.id = rh.match_id
                        AND m.club_id = $2
                    )

                    ELSE (
                        SELECT string_agg(
                            op.name,
                            ', '
                            ORDER BY op.name
                        )
                        FROM public.doubles_matches dm

                        JOIN public.players op ON (
                            (
                                (
                                    dm.team1_player1_id = $1
                                    OR dm.team1_player2_id = $1
                                )
                                AND op.id IN (
                                    dm.team2_player1_id,
                                    dm.team2_player2_id
                                )
                            )
                            OR
                            (
                                (
                                    dm.team2_player1_id = $1
                                    OR dm.team2_player2_id = $1
                                )
                                AND op.id IN (
                                    dm.team1_player1_id,
                                    dm.team1_player2_id
                                )
                            )
                        )

                        WHERE dm.id = rh.doubles_match_id
                        AND dm.club_id = $2
                    )
                END AS opponents

            FROM public.rating_history rh

            WHERE rh.player_id = $1

            AND (
                (
                    rh.match_id IS NOT NULL
                    AND EXISTS (
                        SELECT 1
                        FROM public.matches m
                        WHERE m.id = rh.match_id
                        AND m.club_id = $2
                    )
                )

                OR

                (
                    rh.doubles_match_id IS NOT NULL
                    AND EXISTS (
                        SELECT 1
                        FROM public.doubles_matches dm
                        WHERE dm.id = rh.doubles_match_id
                        AND dm.club_id = $2
                    )
                )
            )

            ORDER BY rh.created_at DESC`,
            [player.id, clubId]
        );

        const wins = Number(player.wins);
        const losses = Number(player.losses);
        const matchesPlayed = wins + losses;

        return res.status(200).json({
            success: true,
            player: {
                id: String(player.id),
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || null,
                photoUrl: await getPhotoSignedUrl(player.photo_url),

                rating: Number(player.rating),
                wins,
                losses,
                matchesPlayed,

                winPercentage: matchesPlayed === 0
                    ? 0
                    : Number(
                        ((wins / matchesPlayed) * 100).toFixed(2)
                    ),

                rank: player.rank === null
                    ? null
                    : Number(player.rank),

                approvalStatus: player.approval_status,
                isActive: player.is_active,
                createdAt: player.created_at,

                singlesMatchHistory: singlesResult.rows,
                doublesMatchHistory: doublesResult.rows,
                ratingHistory: ratingResult.rows
            }
        });

    } catch (error) {
        console.error("Get club player by ID error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get player details"
        });
    }
};


module.exports = {
    getClubAdminProfile,
    getClubAdminDashboard,
    getAllClubPlayers,
    getPendingClubPlayers,
    approveClubPlayer,
    approveRejectedClubPlayer,
    rejectClubPlayer,
    getRejectedClubPlayers,
    searchClubPlayers,
    getClubPlayerById
};
