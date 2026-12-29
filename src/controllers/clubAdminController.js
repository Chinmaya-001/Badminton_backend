const pool = require("../config/database");

const { hashPassword } = require("../utils/password");
const { decryptClubCode } = require("../utils/clubCodeEncryption");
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

        const admin = result.rows[0];

        return res.status(200).json({
            success: true,
            admin: {
                ...admin
            }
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
                clubId: Number(clubId),
                clubName: req.user.clubName || null,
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
                clubId: Number(clubId),
                clubName: req.user.clubName || null,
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
                approvalStatus: player.approval_status,
                clubId: Number(clubId),
                clubName: req.user.clubName || null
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

const setClubPlayerPending = async (req, res) => {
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
             SET approval_status = 'PENDING'
             WHERE id = $1
               AND club_id = $2
               AND approval_status = 'APPROVED'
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
                message: "Approved player not found in your club"
            });
        }

        const player = result.rows[0];

        return res.status(200).json({
            success: true,
            message: "Player status changed to pending",
            player: {
                id: player.id,
                name: player.name,
                email: player.email,
                phone: player.phone,
                gender: player.gender || null,
                photoUrl: await getPhotoSignedUrl(player.photo_url),
                approvalStatus: player.approval_status,
                clubId: Number(clubId),
                clubName: req.user.clubName || null
            }
        });

    } catch (error) {
        console.error("Set club player pending error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to change player status to pending"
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
                approvalStatus: player.approval_status,
                clubId: Number(clubId),
                clubName: req.user.clubName || null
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
                approvalStatus: player.approval_status,
                clubId: Number(clubId),
                clubName: req.user.clubName || null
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
                winPercentage: Number(player.win_percentage),
                clubId: Number(clubId),
                clubName: req.user.clubName || null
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



const getAllClubMatches = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const allowedStatuses = [
            "SCHEDULED",
            "LIVE",
            "COMPLETED",
            "CANCELLED"
        ];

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

        const params = status
            ? [clubId, status]
            : [clubId];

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

            FROM public.matches m

            JOIN public.players p1
                ON m.player1_id = p1.id

            JOIN public.players p2
                ON m.player2_id = p2.id

            LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

            LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

            LEFT JOIN public.referees r
                ON m.referee_id = r.id

            WHERE m.club_id = $1
            ${status ? "AND m.status = $2" : ""}

            ORDER BY m.scheduled_at DESC`,
            params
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
                rating: Number(match.player1_rating),
                rank: match.player1_rank === null
                    ? null
                    : Number(match.player1_rank),
                score: Number(match.current_player1_score)
            },

            player2: {
                id: match.player2_id,
                name: match.player2_name,
                rating: Number(match.player2_rating),
                rank: match.player2_rank === null
                    ? null
                    : Number(match.player2_rank),
                score: Number(match.current_player2_score)
            },

            referee_id: match.referee_id,
            referee_name: match.referee_name
        }));

        return res.status(200).json({
            success: true,
            count: matches.length,
            matches
        });

    } catch (error) {
        console.error("Get all club matches error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get club matches"
        });
    }
};


const getAllClubDoublesMatches = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const allowedStatuses = [
            "SCHEDULED",
            "LIVE",
            "COMPLETED",
            "CANCELLED"
        ];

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

        const params = status
            ? [clubId, status]
            : [clubId];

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
                dm.id,
                dm.status,
                dm.court,
                dm.scheduled_at,
                dm.started_at,
                dm.completed_at,
                dm.winning_team,
                dm.number_of_sets,
                dm.current_set,
                dm.current_team1_score,
                dm.current_team2_score,

                p1.id AS team1_player1_id,
                p1.name AS team1_player1_name,
                p1.rating AS team1_player1_rating,
                rp1.rank AS team1_player1_rank,

                p2.id AS team1_player2_id,
                p2.name AS team1_player2_name,
                p2.rating AS team1_player2_rating,
                rp2.rank AS team1_player2_rank,

                p3.id AS team2_player1_id,
                p3.name AS team2_player1_name,
                p3.rating AS team2_player1_rating,
                rp3.rank AS team2_player1_rank,

                p4.id AS team2_player2_id,
                p4.name AS team2_player2_name,
                p4.rating AS team2_player2_rating,
                rp4.rank AS team2_player2_rank,

                r.id AS referee_id,
                r.name AS referee_name

            FROM public.doubles_matches dm

            JOIN public.players p1
                ON dm.team1_player1_id = p1.id

            JOIN public.players p2
                ON dm.team1_player2_id = p2.id

            JOIN public.players p3
                ON dm.team2_player1_id = p3.id

            JOIN public.players p4
                ON dm.team2_player2_id = p4.id

            LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

            LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

            LEFT JOIN ranked_players rp3
                ON p3.id = rp3.id

            LEFT JOIN ranked_players rp4
                ON p4.id = rp4.id

            LEFT JOIN public.referees r
                ON dm.referee_id = r.id

            WHERE dm.club_id = $1
            ${status ? "AND dm.status = $2" : ""}

            ORDER BY dm.scheduled_at DESC`,
            params
        );

        const matches = result.rows.map(match => ({
            id: match.id,
            status: match.status,
            court: match.court,
            scheduled_at: match.scheduled_at,
            started_at: match.started_at,
            completed_at: match.completed_at,
            winning_team: match.winning_team,
            number_of_sets: Number(match.number_of_sets),
            currentSet: Number(match.current_set),

            team1: {
                player1: {
                    id: match.team1_player1_id,
                    name: match.team1_player1_name,
                    rating: Number(match.team1_player1_rating),
                    rank: match.team1_player1_rank === null
                        ? null
                        : Number(match.team1_player1_rank)
                },
                player2: {
                    id: match.team1_player2_id,
                    name: match.team1_player2_name,
                    rating: Number(match.team1_player2_rating),
                    rank: match.team1_player2_rank === null
                        ? null
                        : Number(match.team1_player2_rank)
                },
                score: Number(match.current_team1_score)
            },

            team2: {
                player1: {
                    id: match.team2_player1_id,
                    name: match.team2_player1_name,
                    rating: Number(match.team2_player1_rating),
                    rank: match.team2_player1_rank === null
                        ? null
                        : Number(match.team2_player1_rank)
                },
                player2: {
                    id: match.team2_player2_id,
                    name: match.team2_player2_name,
                    rating: Number(match.team2_player2_rating),
                    rank: match.team2_player2_rank === null
                        ? null
                        : Number(match.team2_player2_rank)
                },
                score: Number(match.current_team2_score)
            },

            referee_id: match.referee_id,
            referee_name: match.referee_name
        }));

        return res.status(200).json({
            success: true,
            count: matches.length,
            matches
        });

    } catch (error) {
        console.error("Get all club doubles matches error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get club doubles matches"
        });
    }
};


const getClubMatchDetails = async (req, res) => {
    try {
        const { matchId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const matchResult = await pool.query(
            `SELECT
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
                m.number_of_sets,

                p1.id AS player1_id,
                p1.name AS player1_name,
                p1.rating AS player1_rating,

                p2.id AS player2_id,
                p2.name AS player2_name,
                p2.rating AS player2_rating,

                r.id AS referee_id,
                r.name AS referee_name

            FROM public.matches m

            JOIN public.players p1
                ON m.player1_id = p1.id

            JOIN public.players p2
                ON m.player2_id = p2.id

            LEFT JOIN public.referees r
                ON m.referee_id = r.id

            WHERE m.id = $1
            AND m.club_id = $2`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Match not found in your club"
            });
        }

        const setsResult = await pool.query(
            `SELECT
                set_number,
                player1_score,
                player2_score
            FROM public.match_sets
            WHERE match_id = $1
            ORDER BY set_number`,
            [matchId]
        );

        return res.status(200).json({
            success: true,
            match: matchResult.rows[0],
            sets: setsResult.rows
        });

    } catch (error) {
        console.error("Get club match details error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get match details"
        });
    }
};


const getClubDoublesMatchDetails = async (req, res) => {
    try {
        const { matchId } = req.params;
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
                    name,
                    rating,
                    photo_url,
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
                  AND club_id = $2
            )
            SELECT
                dm.id,
                dm.status,
                dm.court,
                dm.number_of_sets,
                dm.winning_team,
                dm.current_set,
                dm.current_team1_score,
                dm.current_team2_score,
                dm.scheduled_at,
                dm.started_at,
                dm.completed_at,
                dm.created_at,

                t1p1.id AS team1_player1_id,
                t1p1.name AS team1_player1_name,
                t1p1.rating AS team1_player1_rating,
                t1p1.photo_url AS team1_player1_photo_url,
                t1p1.rank AS team1_player1_rank,

                t1p2.id AS team1_player2_id,
                t1p2.name AS team1_player2_name,
                t1p2.rating AS team1_player2_rating,
                t1p2.photo_url AS team1_player2_photo_url,
                t1p2.rank AS team1_player2_rank,

                t2p1.id AS team2_player1_id,
                t2p1.name AS team2_player1_name,
                t2p1.rating AS team2_player1_rating,
                t2p1.photo_url AS team2_player1_photo_url,
                t2p1.rank AS team2_player1_rank,

                t2p2.id AS team2_player2_id,
                t2p2.name AS team2_player2_name,
                t2p2.rating AS team2_player2_rating,
                t2p2.photo_url AS team2_player2_photo_url,
                t2p2.rank AS team2_player2_rank,

                r.id AS referee_id,
                r.name AS referee_name

            FROM doubles_matches dm

            JOIN ranked_players t1p1
                ON dm.team1_player1_id = t1p1.id

            JOIN ranked_players t1p2
                ON dm.team1_player2_id = t1p2.id

            JOIN ranked_players t2p1
                ON dm.team2_player1_id = t2p1.id

            JOIN ranked_players t2p2
                ON dm.team2_player2_id = t2p2.id

            LEFT JOIN referees r
                ON dm.referee_id = r.id

            WHERE dm.id = $1
              AND dm.club_id = $2`,
            [matchId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Doubles match not found in your club"
            });
        }

        const matchRow = result.rows[0];

        const setsResult = await pool.query(
            `SELECT
                set_number,
                team1_score,
                team2_score
             FROM doubles_match_sets
             WHERE doubles_match_id = $1
             ORDER BY set_number ASC`,
            [matchId]
        );

        const sets = setsResult.rows.map(s => ({
            setNumber: Number(s.set_number),
            team1Score: Number(s.team1_score),
            team2Score: Number(s.team2_score)
        }));

        const [
            team1Player1PhotoUrl,
            team1Player2PhotoUrl,
            team2Player1PhotoUrl,
            team2Player2PhotoUrl
        ] = await Promise.all([
            getPhotoSignedUrl(matchRow.team1_player1_photo_url),
            getPhotoSignedUrl(matchRow.team1_player2_photo_url),
            getPhotoSignedUrl(matchRow.team2_player1_photo_url),
            getPhotoSignedUrl(matchRow.team2_player2_photo_url)
        ]);

        const match = formatDoublesMatch(matchRow, sets);

        match.team1.player1.photoUrl = team1Player1PhotoUrl;
        match.team1.player2.photoUrl = team1Player2PhotoUrl;
        match.team2.player1.photoUrl = team2Player1PhotoUrl;
        match.team2.player2.photoUrl = team2Player2PhotoUrl;

        return res.status(200).json({
            success: true,
            match
        });

    } catch (error) {
        console.error("Get club doubles match details error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get doubles match details"
        });
    }
};



const createClubMatch = async (req, res) => {
    try {
        const adminId = req.user.id;
        const clubId = req.user.clubId;

        const {
            player1Id,
            player2Id,
            refereeId,
            court,
            scheduledAt,
            numberOfSets
        } = req.body;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        if (!player1Id || !player2Id || !scheduledAt) {
            return res.status(400).json({
                success: false,
                message: "player1Id, player2Id and scheduledAt are required"
            });
        }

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

        // Check that both players belong to this club
        const playersResult = await pool.query(
            `SELECT id, name, rating
             FROM players
             WHERE id IN ($1, $2)
             AND club_id = $3
             AND approval_status = 'APPROVED'`,
            [player1Id, player2Id, clubId]
        );

        if (playersResult.rows.length !== 2) {
            return res.status(404).json({
                success: false,
                message: "One or both players not found in your club"
            });
        }

        // Check admin
        const adminResult = await pool.query(
            `SELECT id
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

      // Check referee belongs to this club and is available
if (refereeId) {
    const refereeResult = await pool.query(
        `SELECT
            id,
            is_active,
            is_available
         FROM public.referees
         WHERE id = $1
         AND club_id = $2`,
        [refereeId, clubId]
    );

    if (refereeResult.rows.length === 0) {
        return res.status(404).json({
            success: false,
            message: "Referee not found in your club"
        });
    }

    const referee = refereeResult.rows[0];

    // Check account status
    if (!referee.is_active) {
        return res.status(409).json({
            success: false,
            message: "Referee account is inactive"
        });
    }

    // Check availability
    if (!referee.is_available) {
        return res.status(409).json({
            success: false,
            message: "Referee is currently unavailable for matches"
        });
    }
}

        // Create match with club_id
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
                number_of_sets,
                club_id
            )
            VALUES ($1, $2, $3, $4, $5, 'SCHEDULED', $6, $7, $8)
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
                club_id,
                created_at`,
            [
                player1Id,
                player2Id,
                refereeId || null,
                court || null,
                scheduledAt,
                adminId,
                setsToPlay,
                clubId
            ]
        );

        return res.status(201).json({
            success: true,
            message: "Match scheduled successfully",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Create club match error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create match"
        });
    }
};


const createClubDoublesMatch = async (req, res) => {
    try {
        const adminId = req.user.id;
        const clubId = req.user.clubId;

        const {
            team1Player1Id,
            team1Player2Id,
            team2Player1Id,
            team2Player2Id,
            refereeId,
            court,
            scheduledAt,
            numberOfSets
        } = req.body;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        if (
            !team1Player1Id ||
            !team1Player2Id ||
            !team2Player1Id ||
            !team2Player2Id ||
            !scheduledAt
        ) {
            return res.status(400).json({
                success: false,
                message: "All four player IDs and scheduledAt are required"
            });
        }

        const setsToPlay = numberOfSets ? Number(numberOfSets) : 3;

        if (![1, 3, 5].includes(setsToPlay)) {
            return res.status(400).json({
                success: false,
                message: "numberOfSets must be 1, 3, or 5"
            });
        }

        const playerIds = [
            Number(team1Player1Id),
            Number(team1Player2Id),
            Number(team2Player1Id),
            Number(team2Player2Id)
        ];

        if (
            playerIds.some(id => !Number.isSafeInteger(id) || id <= 0)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid player ID"
            });
        }

        const uniqueIds = new Set(playerIds);

        if (uniqueIds.size !== 4) {
            return res.status(400).json({
                success: false,
                message: "All 4 players must be different"
            });
        }

        // Validate all four approved players belong to this club
        const playersResult = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    name,
                    rating,
                    photo_url,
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
                AND club_id = $5
            )
            SELECT id, name, rating, photo_url, rank
            FROM ranked_players
            WHERE id IN ($1, $2, $3, $4)`,
            [
                team1Player1Id,
                team1Player2Id,
                team2Player1Id,
                team2Player2Id,
                clubId
            ]
        );

        if (playersResult.rows.length !== 4) {
            return res.status(404).json({
                success: false,
                message: "One or more players not found in your club"
            });
        }

        // Validate admin
        const adminResult = await pool.query(
            `SELECT id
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

       // Validate referee belongs to this club
// Validate referee belongs to this club and is available
let refereeName = null;

if (refereeId) {
    const refereeResult = await pool.query(
        `SELECT
            id,
            name,
            is_active,
            is_available
         FROM public.referees
         WHERE id = $1
         AND club_id = $2`,
        [refereeId, clubId]
    );

    if (refereeResult.rows.length === 0) {
        return res.status(404).json({
            success: false,
            message: "Referee not found in your club"
        });
    }

    const referee = refereeResult.rows[0];

    // Check referee account status
    if (!referee.is_active) {
        return res.status(409).json({
            success: false,
            message: "Referee account is inactive"
        });
    }

    // Check referee availability
    if (!referee.is_available) {
        return res.status(409).json({
            success: false,
            message: "Referee is currently unavailable for matches"
        });
    }

    refereeName = referee.name;
}

        // Create doubles match with club_id
        const result = await pool.query(
            `INSERT INTO doubles_matches
            (
                team1_player1_id,
                team1_player2_id,
                team2_player1_id,
                team2_player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                created_by_admin_id,
                number_of_sets,
                club_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'SCHEDULED', $8, $9, $10)
            RETURNING *`,
            [
                team1Player1Id,
                team1Player2Id,
                team2Player1Id,
                team2Player2Id,
                refereeId || null,
                court || null,
                scheduledAt,
                adminId,
                setsToPlay,
                clubId
            ]
        );

        const playerMap = {};

        playersResult.rows.forEach(p => {
            playerMap[Number(p.id)] = p;
        });

        const createdMatch = result.rows[0];

        const matchResponse = formatDoublesMatch({
            ...createdMatch,
            referee_name: refereeName,

            team1_player1_name: playerMap[Number(team1Player1Id)].name,
            team1_player1_rating: playerMap[Number(team1Player1Id)].rating,
            team1_player1_rank: playerMap[Number(team1Player1Id)].rank,

            team1_player2_name: playerMap[Number(team1Player2Id)].name,
            team1_player2_rating: playerMap[Number(team1Player2Id)].rating,
            team1_player2_rank: playerMap[Number(team1Player2Id)].rank,

            team2_player1_name: playerMap[Number(team2Player1Id)].name,
            team2_player1_rating: playerMap[Number(team2Player1Id)].rating,
            team2_player1_rank: playerMap[Number(team2Player1Id)].rank,

            team2_player2_name: playerMap[Number(team2Player2Id)].name,
            team2_player2_rating: playerMap[Number(team2Player2Id)].rating,
            team2_player2_rank: playerMap[Number(team2Player2Id)].rank
        });

        return res.status(201).json({
            success: true,
            message: "Doubles match scheduled successfully",
            match: matchResponse
        });

    } catch (error) {
        console.error("Create club doubles match error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create doubles match"
        });
    }
};


const updateClubMatch = async (req, res) => {
    try {
        const { matchId } = req.params;
        const clubId = req.user.clubId;

        const {
            refereeId,
            court,
            scheduledAt
        } = req.body || {};

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // --------------------------------------------
        // Get existing match
        // --------------------------------------------

        const matchResult = await pool.query(
            `SELECT
                id,
                referee_id,
                status
             FROM public.matches
             WHERE id = $1
             AND club_id = $2`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Match not found in your club"
            });
        }

        const existingMatch = matchResult.rows[0];

        // Only scheduled matches can be updated
        if (existingMatch.status !== "SCHEDULED") {
            return res.status(400).json({
                success: false,
                message: "Only scheduled matches can be updated"
            });
        }

        const fieldsToUpdate = {};

        // --------------------------------------------
        // Validate referee assignment
        // --------------------------------------------

        if (refereeId !== undefined) {

            if (refereeId !== null) {

                if (
                    !/^[1-9]\d{0,18}$/.test(String(refereeId)) ||
                    BigInt(String(refereeId)) > 9223372036854775807n
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid referee ID"
                    });
                }

                const isNewReferee =
                    String(refereeId) !==
                    String(existingMatch.referee_id);

                // Validate only when assigning a new referee
                if (isNewReferee) {

                    const refereeResult = await pool.query(
                        `SELECT
                            id,
                            is_active,
                            is_available
                         FROM public.referees
                         WHERE id = $1
                         AND club_id = $2`,
                        [refereeId, clubId]
                    );

                    if (refereeResult.rows.length === 0) {
                        return res.status(404).json({
                            success: false,
                            message: "Referee not found in your club"
                        });
                    }

                    const referee = refereeResult.rows[0];

                    if (!referee.is_active) {
                        return res.status(409).json({
                            success: false,
                            message: "Referee account is inactive"
                        });
                    }

                    if (!referee.is_available) {
                        return res.status(409).json({
                            success: false,
                            message: "Referee is currently unavailable for matches"
                        });
                    }
                }
            }

            fieldsToUpdate.referee_id = refereeId;
        }

        // --------------------------------------------
        // Update court
        // --------------------------------------------

        if (court !== undefined) {
            fieldsToUpdate.court = court;
        }

        // --------------------------------------------
        // Update scheduled date and time
        // --------------------------------------------

        if (scheduledAt !== undefined) {
            fieldsToUpdate.scheduled_at = scheduledAt;
        }

        // --------------------------------------------
        // Check update fields
        // --------------------------------------------

        if (Object.keys(fieldsToUpdate).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No fields to update"
            });
        }

        // --------------------------------------------
        // Build dynamic UPDATE query
        // --------------------------------------------

        const queryParams = [];
        let paramIndex = 1;

        const setClauses = Object.keys(fieldsToUpdate)
            .map(key => {
                queryParams.push(fieldsToUpdate[key]);
                return `${key} = $${paramIndex++}`;
            });

        queryParams.push(matchId);
        const matchIdParam = paramIndex++;

        queryParams.push(clubId);
        const clubIdParam = paramIndex++;

        // Prevent overwriting a concurrent referee change
        let refereeCondition = "";

        if (refereeId !== undefined) {
            queryParams.push(existingMatch.referee_id);

            refereeCondition = `
                AND referee_id IS NOT DISTINCT FROM
                    $${paramIndex++}::bigint
            `;
        }

        // --------------------------------------------
        // Update match
        // --------------------------------------------

        const result = await pool.query(
            `UPDATE public.matches
             SET ${setClauses.join(", ")}
             WHERE id = $${matchIdParam}
             AND club_id = $${clubIdParam}
             AND status = 'SCHEDULED'
             ${refereeCondition}
             RETURNING
                id,
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                club_id`,
            queryParams
        );

        if (result.rows.length === 0) {
            return res.status(409).json({
                success: false,
                message: "Match has changed or cannot be updated"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Match updated successfully",
            match: result.rows[0]
        });

    } catch (error) {

        console.error("Update club match error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update match"
        });
    }
};



const cancelClubMatch = async (req, res) => {
    try {
        const { matchId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const result = await pool.query(
            `UPDATE matches
             SET
                status = 'CANCELLED',
                cancellation_reason = 'ADMIN_CANCELLED'
             WHERE id = $1
             AND club_id = $2
             AND status = 'SCHEDULED'
             RETURNING
                id,
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                cancellation_reason,
                club_id`,
            [matchId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Only scheduled matches belonging to your club can be cancelled"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Match cancelled successfully",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Cancel club match error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to cancel match"
        });
    }
};


const updateClubDoublesMatch = async (req, res) => {
    try {
        const { matchId } = req.params;
        const clubId = req.user.clubId;

        const {
            refereeId,
            court,
            scheduledAt
        } = req.body || {};

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // --------------------------------------------
        // Get existing doubles match
        // --------------------------------------------

        const matchResult = await pool.query(
            `SELECT
                id,
                referee_id,
                status
             FROM public.doubles_matches
             WHERE id = $1
             AND club_id = $2`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Doubles match not found in your club"
            });
        }

        const existingMatch = matchResult.rows[0];

        // Only scheduled matches can be updated
        if (existingMatch.status !== "SCHEDULED") {
            return res.status(400).json({
                success: false,
                message: "Only scheduled matches can be updated"
            });
        }

        const fieldsToUpdate = {};

        // --------------------------------------------
        // Validate referee assignment
        // --------------------------------------------

        if (refereeId !== undefined) {

            if (refereeId !== null) {

                if (
                    !/^[1-9]\d{0,18}$/.test(String(refereeId)) ||
                    BigInt(String(refereeId)) > 9223372036854775807n
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid referee ID"
                    });
                }

                const isNewReferee =
                    String(refereeId) !==
                    String(existingMatch.referee_id);

                // Validate only when assigning a new referee
                if (isNewReferee) {

                    const refereeResult = await pool.query(
                        `SELECT
                            id,
                            is_active,
                            is_available
                         FROM public.referees
                         WHERE id = $1
                         AND club_id = $2`,
                        [refereeId, clubId]
                    );

                    if (refereeResult.rows.length === 0) {
                        return res.status(404).json({
                            success: false,
                            message: "Referee not found in your club"
                        });
                    }

                    const referee = refereeResult.rows[0];

                    // Check account status
                    if (!referee.is_active) {
                        return res.status(409).json({
                            success: false,
                            message: "Referee account is inactive"
                        });
                    }

                    // Check availability
                    if (!referee.is_available) {
                        return res.status(409).json({
                            success: false,
                            message: "Referee is currently unavailable for matches"
                        });
                    }
                }
            }

            fieldsToUpdate.referee_id = refereeId;
        }

        // --------------------------------------------
        // Update court
        // --------------------------------------------

        if (court !== undefined) {
            fieldsToUpdate.court = court;
        }

        // --------------------------------------------
        // Update scheduled date and time
        // --------------------------------------------

        if (scheduledAt !== undefined) {
            fieldsToUpdate.scheduled_at = scheduledAt;
        }

        // --------------------------------------------
        // Check update fields
        // --------------------------------------------

        if (Object.keys(fieldsToUpdate).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No fields to update"
            });
        }

        // --------------------------------------------
        // Build dynamic UPDATE query
        // --------------------------------------------

        const queryParams = [];
        let paramIndex = 1;

        const setClauses = Object.keys(fieldsToUpdate)
            .map(key => {
                queryParams.push(fieldsToUpdate[key]);
                return `${key} = $${paramIndex++}`;
            });

        queryParams.push(matchId);
        const matchIdParam = paramIndex++;

        queryParams.push(clubId);
        const clubIdParam = paramIndex++;

        // Prevent overwriting concurrent referee changes
        let refereeCondition = "";

        if (refereeId !== undefined) {

            queryParams.push(existingMatch.referee_id);

            refereeCondition = `
                AND referee_id IS NOT DISTINCT FROM
                    $${paramIndex++}::bigint
            `;
        }

        // --------------------------------------------
        // Update doubles match
        // --------------------------------------------

        const result = await pool.query(
            `UPDATE public.doubles_matches
             SET ${setClauses.join(", ")}
             WHERE id = $${matchIdParam}
             AND club_id = $${clubIdParam}
             AND status = 'SCHEDULED'
             ${refereeCondition}
             RETURNING
                id,
                team1_player1_id,
                team1_player2_id,
                team2_player1_id,
                team2_player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                club_id`,
            queryParams
        );

        if (result.rows.length === 0) {
            return res.status(409).json({
                success: false,
                message: "Doubles match has changed or cannot be updated"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Doubles match updated successfully",
            match: result.rows[0]
        });

    } catch (error) {

        console.error(
            "Update club doubles match error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to update doubles match"
        });
    }
};


const cancelClubDoublesMatch = async (req, res) => {
    try {
        const { matchId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const result = await pool.query(
            `UPDATE doubles_matches
             SET status = 'CANCELLED'
             WHERE id = $1
             AND club_id = $2
             AND status = 'SCHEDULED'
             RETURNING
                id,
                team1_player1_id,
                team1_player2_id,
                team2_player1_id,
                team2_player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                club_id`,
            [matchId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Only scheduled doubles matches belonging to your club can be cancelled"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Doubles match cancelled successfully",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Cancel club doubles match error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to cancel doubles match"
        });
    }
};
const getAllClubReferees = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const { status, available } = req.query;

        const refereeStatus =
            typeof status === "string"
                ? status.toUpperCase()
                : status;

        const params = [clubId];

        let filters = "WHERE r.club_id = $1";

        // Filter by account status
        if (refereeStatus === "ACTIVE") {
            filters += " AND r.is_active = TRUE";
        } else if (refereeStatus === "INACTIVE") {
            filters += " AND r.is_active = FALSE";
        } else if (
            status !== undefined &&
            refereeStatus !== "ALL"
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid referee status"
            });
        }

        // Filter by availability
        if (available === "true") {
            filters += `
                AND r.is_available = TRUE
                AND r.is_active = TRUE
            `;
        } else if (available === "false") {
            filters += " AND r.is_available = FALSE";
        } else if (available !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Invalid availability filter"
            });
        }

        const result = await pool.query(
            `WITH all_matches AS (
                SELECT
                    referee_id,
                    status
                FROM public.matches
                WHERE club_id = $1
                AND referee_id IS NOT NULL

                UNION ALL

                SELECT
                    referee_id,
                    status
                FROM public.doubles_matches
                WHERE club_id = $1
                AND referee_id IS NOT NULL
            ),

            referee_stats AS (
                SELECT
                    referee_id,

                    COUNT(*) AS total_matches,

                    COUNT(*) FILTER (
                        WHERE status = 'COMPLETED'
                    ) AS completed_matches,

                    COUNT(*) FILTER (
                        WHERE status = 'SCHEDULED'
                    ) AS upcoming_matches,

                    COUNT(*) FILTER (
                        WHERE status = 'LIVE'
                    ) AS live_matches,

                    COUNT(*) FILTER (
                        WHERE status = 'CANCELLED'
                    ) AS cancelled_matches

                FROM all_matches
                GROUP BY referee_id
            )

            SELECT
                r.id,
                r.name,
                r.email,
                r.phone,
                r.gender,
                r.photo_url,
                r.is_active,
                r.is_available,
                r.club_id,
                r.created_at,
                r.updated_at,
                r.last_login_at,

                COALESCE(
                    rs.total_matches, 0
                ) AS total_matches,

                COALESCE(
                    rs.completed_matches, 0
                ) AS completed_matches,

                COALESCE(
                    rs.upcoming_matches, 0
                ) AS upcoming_matches,

                COALESCE(
                    rs.live_matches, 0
                ) AS live_matches,

                COALESCE(
                    rs.cancelled_matches, 0
                ) AS cancelled_matches

            FROM public.referees r

            LEFT JOIN referee_stats rs
                ON rs.referee_id = r.id

            ${filters}

            ORDER BY r.created_at DESC`,
            params
        );

        const referees = await Promise.all(
            result.rows.map(async (referee) => ({
                id: referee.id,
                name: referee.name,
                email: referee.email,
                phone: referee.phone,
                gender: referee.gender || null,

                photoUrl: referee.photo_url
                    ? await getPhotoSignedUrl(referee.photo_url)
                    : null,

                // Existing fields for Android compatibility
                is_active: referee.is_active,
                created_at: referee.created_at,

                // Account information
                isActive: referee.is_active,
                isAvailable: referee.is_available,

                clubId: Number(clubId),
                clubName: req.user.clubName || null,

                // Match statistics
                totalMatches: Number(
                    referee.total_matches
                ),

                completedMatches: Number(
                    referee.completed_matches
                ),

                upcomingMatches: Number(
                    referee.upcoming_matches
                ),

                liveMatches: Number(
                    referee.live_matches
                ),

                cancelledMatches: Number(
                    referee.cancelled_matches
                ),

                createdAt: referee.created_at,
                updatedAt: referee.updated_at,
                lastLoginAt: referee.last_login_at
            }))
        );

        return res.status(200).json({
            success: true,
            count: referees.length,
            referees
        });

    } catch (error) {
        console.error("Get club referees error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get referees"
        });
    }
};


const createClubReferee = async (req, res) => {
    try {
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        const { name, email, phone, password, gender } = req.body;

        // Validate required fields
        if (
            typeof name !== "string" ||
            !name.trim() ||
            typeof phone !== "string" ||
            !phone.trim() ||
            typeof password !== "string" ||
            !password.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Name, phone and password are required"
            });
        }

        // Validate optional fields
        if (
            (email != null && typeof email !== "string") ||
            (gender != null && typeof gender !== "string")
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid email or gender"
            });
        }

        // Normalize input
        const refereeName = name.trim();
        const refereePhone = phone.trim();
        const refereeEmail = email?.trim().toLowerCase() || null;
        const refereeGender = gender?.trim().toUpperCase() || null;

        // Validate phone number
        if (!/^[6-9]\d{9}$/.test(refereePhone)) {
            return res.status(400).json({
                success: false,
                message: "Invalid phone number"
            });
        }

        // Validate email
        if (
            refereeEmail &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(refereeEmail)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid email address"
            });
        }

        // Validate password
        if (
            password.length < 8 ||
            Buffer.byteLength(password, "utf8") > 72
        ) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 8 characters and at most 72 bytes"
            });
        }

        // Validate gender
        if (
            refereeGender &&
            !["MALE", "FEMALE", "OTHER"].includes(refereeGender)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid gender"
            });
        }

        // Check duplicate referee within the club
        const existingReferee = await pool.query(
            `SELECT id
             FROM public.referees
             WHERE club_id = $1
             AND (
                phone = $2
                OR (
                    $3::varchar IS NOT NULL
                    AND LOWER(email) = $3
                )
             )`,
            [
                clubId,
                refereePhone,
                refereeEmail
            ]
        );

        if (existingReferee.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "A referee with this phone or email already exists in your club"
            });
        }

        // Hash password
        const hashedPassword = await hashPassword(password);

        // Create referee
        const result = await pool.query(
            `INSERT INTO public.referees (
                name,
                email,
                phone,
                password_hash,
                gender,
                club_id,
                is_active,
                is_available,
                updated_at
            )
            VALUES (
                $1, $2, $3, $4, $5, $6,
                TRUE,
                TRUE,
                CURRENT_TIMESTAMP
            )
            RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                is_active,
                is_available,
                club_id,
                created_at,
                updated_at,
                last_login_at`,
            [
                refereeName,
                refereeEmail,
                refereePhone,
                hashedPassword,
                refereeGender,
                clubId
            ]
        );

        const referee = result.rows[0];

        return res.status(201).json({
            success: true,
            message: "Referee created successfully",
            referee: {
                ...referee,
                clubId: Number(clubId),
                clubName: req.user.clubName || null
            }
        });

    } catch (error) {
        console.error("Create club referee error:", error);

        // Handle database duplicate constraint
        if (error.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "A referee with this phone or email already exists in your club"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to create referee"
        });
    }
};
const getClubRefereeById = async (req, res) => {
    try {
        const { refereeId } = req.params;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        if (
            !/^[1-9]\d{0,18}$/.test(refereeId) ||
            BigInt(refereeId) > 9223372036854775807n
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid referee ID"
            });
        }

        const result = await pool.query(
            `SELECT
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                is_active,
                is_available,
                club_id,
                created_at,
                updated_at,
                last_login_at
             FROM public.referees
             WHERE id = $1
             AND club_id = $2`,
            [refereeId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found in your club"
            });
        }

        const referee = result.rows[0];

        return res.status(200).json({
            success: true,
            referee: {
                id: referee.id,
                name: referee.name,
                email: referee.email,
                phone: referee.phone,
                gender: referee.gender || null,

                photoUrl: referee.photo_url
                    ? await getPhotoSignedUrl(referee.photo_url)
                    : null,

                is_active: referee.is_active,
                created_at: referee.created_at,

                isActive: referee.is_active,
                isAvailable: referee.is_available,

                clubId: Number(clubId),
                clubName: req.user.clubName || null,

                createdAt: referee.created_at,
                updatedAt: referee.updated_at,
                lastLoginAt: referee.last_login_at
            }
        });

    } catch (error) {
        console.error("Get club referee by ID error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get referee details"
        });
    }
};
const updateClubReferee = async (req, res) => {
    try {
        const { refereeId } = req.params;
        const clubId = req.user.clubId;

        const { name, email, phone, gender } = req.body;

        // Validate club access
        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // Validate referee ID
        if (
            !/^[1-9]\d{0,18}$/.test(refereeId) ||
            BigInt(refereeId) > 9223372036854775807n
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid referee ID"
            });
        }

        // Check referee belongs to the club
        const existingReferee = await pool.query(
            `SELECT id
             FROM public.referees
             WHERE id = $1
             AND club_id = $2`,
            [refereeId, clubId]
        );

        if (existingReferee.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found in your club"
            });
        }

        const fieldsToUpdate = {};

        // Validate name
        if (name !== undefined) {
            if (
                typeof name !== "string" ||
                !name.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Name cannot be empty"
                });
            }

            fieldsToUpdate.name = name.trim();
        }

        // Validate email
        if (email !== undefined) {
            if (
                email !== null &&
                typeof email !== "string"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid email address"
                });
            }

            const normalizedEmail =
                email?.trim().toLowerCase() || null;

            if (
                normalizedEmail &&
                !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                    normalizedEmail
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid email address"
                });
            }

            fieldsToUpdate.email = normalizedEmail;
        }

        // Validate phone
        if (phone !== undefined) {
            if (
                typeof phone !== "string" ||
                !/^[6-9]\d{9}$/.test(phone.trim())
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid phone number"
                });
            }

            fieldsToUpdate.phone = phone.trim();
        }

        // Validate gender
        if (gender !== undefined) {
            if (
                gender !== null &&
                typeof gender !== "string"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid gender"
                });
            }

            const normalizedGender =
                gender?.trim().toUpperCase() || null;

            if (
                normalizedGender &&
                !["MALE", "FEMALE", "OTHER"].includes(
                    normalizedGender
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid gender"
                });
            }

            fieldsToUpdate.gender = normalizedGender;
        }

        // Check if there are fields to update
        if (Object.keys(fieldsToUpdate).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No fields to update"
            });
        }

        // Check duplicate phone or email
        if (
            fieldsToUpdate.phone !== undefined ||
            fieldsToUpdate.email !== undefined
        ) {
            const duplicateResult = await pool.query(
                `SELECT id
                 FROM public.referees
                 WHERE club_id = $1
                 AND id <> $2
                 AND (
                    ($3::varchar IS NOT NULL AND phone = $3)
                    OR
                    ($4::varchar IS NOT NULL AND LOWER(email) = $4)
                 )`,
                [
                    clubId,
                    refereeId,
                    fieldsToUpdate.phone || null,
                    fieldsToUpdate.email || null
                ]
            );

            if (duplicateResult.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "A referee with this email or phone already exists in your club"
                });
            }
        }

        // Build dynamic update query
        const queryParams = [];
        let paramIndex = 1;

        const setClauses = Object.keys(
            fieldsToUpdate
        ).map(key => {
            queryParams.push(fieldsToUpdate[key]);
            return `${key} = $${paramIndex++}`;
        });

        // Update modification timestamp
        setClauses.push(
            "updated_at = CURRENT_TIMESTAMP"
        );

        queryParams.push(refereeId);
        const refereeIdParam = paramIndex++;

        queryParams.push(clubId);
        const clubIdParam = paramIndex;

        // Update referee
        const result = await pool.query(
            `UPDATE public.referees
             SET ${setClauses.join(", ")}
             WHERE id = $${refereeIdParam}
             AND club_id = $${clubIdParam}
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                is_active,
                is_available,
                club_id,
                created_at,
                updated_at,
                last_login_at`,
            queryParams
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found in your club"
            });
        }

        const referee = result.rows[0];

        // Return updated referee details
        return res.status(200).json({
            success: true,
            message: "Referee updated successfully",

            referee: {
                ...referee,

                photoUrl: referee.photo_url
                    ? await getPhotoSignedUrl(referee.photo_url)
                    : null,

                isActive: referee.is_active,
                isAvailable: referee.is_available,

                clubId: Number(clubId),
                clubName: req.user.clubName || null,

                createdAt: referee.created_at,
                updatedAt: referee.updated_at,
                lastLoginAt: referee.last_login_at
            }
        });

    } catch (error) {
        console.error(
            "Update club referee error:",
            error
        );

        if (error.code === "23505") {
            return res.status(409).json({
                success: false,
                message: "A referee with this email or phone already exists in your club"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to update referee"
        });
    }
};
const updateClubRefereeStatus = async (req, res) => {
    try {
        const { refereeId } = req.params;
        const { isActive } = req.body || {};
        const clubId = req.user.clubId;

        // Validate club access
        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // Validate referee ID
        if (
            !/^[1-9]\d{0,18}$/.test(refereeId) ||
            BigInt(refereeId) > 9223372036854775807n
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid referee ID"
            });
        }

        // Validate account status
        if (typeof isActive !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isActive must be true or false"
            });
        }

        // Check referee belongs to the club
        const existingReferee = await pool.query(
            `SELECT id, is_active
             FROM public.referees
             WHERE id = $1
             AND club_id = $2`,
            [refereeId, clubId]
        );

        if (existingReferee.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found in your club"
            });
        }

        // Prevent deactivation during a live match
        if (!isActive) {
            const liveMatches = await pool.query(
                `SELECT EXISTS (
                    SELECT 1
                    FROM public.matches
                    WHERE referee_id = $1
                    AND club_id = $2
                    AND status = 'LIVE'

                    UNION ALL

                    SELECT 1
                    FROM public.doubles_matches
                    WHERE referee_id = $1
                    AND club_id = $2
                    AND status = 'LIVE'
                ) AS has_live_match`,
                [refereeId, clubId]
            );

            if (liveMatches.rows[0].has_live_match) {
                return res.status(409).json({
                    success: false,
                    message: "Cannot deactivate a referee during a live match"
                });
            }
        }

        // Update account status
        const result = await pool.query(
            `UPDATE public.referees
             SET
                is_active = $1,
                updated_at = CURRENT_TIMESTAMP
             WHERE id = $2
             AND club_id = $3
             RETURNING
                id,
                name,
                email,
                phone,
                gender,
                photo_url,
                is_active,
                is_available,
                club_id,
                created_at,
                updated_at,
                last_login_at`,
            [isActive, refereeId, clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found in your club"
            });
        }

        const referee = result.rows[0];

        return res.status(200).json({
            success: true,

            message: isActive
                ? "Referee activated successfully"
                : "Referee deactivated successfully",

            referee: {
                ...referee,

                photoUrl: referee.photo_url
                    ? await getPhotoSignedUrl(referee.photo_url)
                    : null,

                isActive: referee.is_active,
                isAvailable: referee.is_available,

                clubId: Number(clubId),
                clubName: req.user.clubName || null,

                createdAt: referee.created_at,
                updatedAt: referee.updated_at,
                lastLoginAt: referee.last_login_at
            }
        });

    } catch (error) {
        console.error(
            "Update club referee status error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to update referee status"
        });
    }
};

const getClubRegistrationCode = async (req, res) => {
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
                club_code_encrypted
             FROM public.clubs
             WHERE id = $1`,
            [clubId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Club not found"
            });
        }

        const club = result.rows[0];

        if (!club.club_code_encrypted) {
            return res.status(404).json({
                success: false,
                message: "Club registration code is unavailable"
            });
        }

        const encryptedData = JSON.parse(
            club.club_code_encrypted
        );

        const registrationCode = decryptClubCode(encryptedData);

        return res.status(200).json({
            success: true,
            club: {
                id: club.id,
                name: club.name
            },
            registrationCode
        });

    } catch (error) {
        console.error("Get club registration code error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve club registration code"
        });
    }
};


module.exports = {
    getClubAdminProfile,
    getClubAdminDashboard,

    getAllClubPlayers,
    getPendingClubPlayers,
    setClubPlayerPending,
    approveClubPlayer,
    approveRejectedClubPlayer,
    rejectClubPlayer,
    getRejectedClubPlayers,
    searchClubPlayers,
    getClubPlayerById,

    getAllClubMatches,
    getAllClubDoublesMatches,
    getClubMatchDetails,
    getClubDoublesMatchDetails,

    createClubMatch,
    createClubDoublesMatch,

    updateClubMatch,
    cancelClubMatch,

    updateClubDoublesMatch,
    cancelClubDoublesMatch,


    getAllClubReferees,
    createClubReferee,
    getClubRefereeById,
    updateClubReferee,
    updateClubRefereeStatus,

    getClubRegistrationCode
};
